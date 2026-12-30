//! Trace a scan to outlines (SMO-541): a placed picture's dark shapes become paths in
//! font units. The edge is followed between pixels, cut at corners and at the leftmost,
//! rightmost, top and bottom points as a type designer would, and each piece is fitted
//! with a line or a curve.

use std::collections::HashMap;

use kurbo::{Affine, CubicBez, Line, ParamCurve, ParamCurveDeriv, Point, Vec2};

use crate::model::{Layer, Shape};
use crate::model::{LayerImage, Node, NodeKind, Path};
use crate::pathops;

/// More shapes than a glyph has: a photograph, or a page of letters.
const MOST_PATHS: usize = 200;

/// A decoded picture: 8-bit RGBA rows from the top.
pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// Brightness 0..=255, with see-through pixels read as white paper.
fn gray(p: &[u8]) -> u8 {
    let luma = (u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114) / 1000;
    let alpha = u32::from(p[3]);
    ((luma * alpha + 255 * (255 - alpha)) / 255) as u8
}

/// Otsu's threshold: the cut that best separates ink from paper, however grey the scan.
/// Pixels below it are ink. `None` for a picture of one shade.
fn threshold(values: &[u8]) -> Option<u8> {
    let mut count = [0f64; 256];
    for &v in values {
        count[usize::from(v)] += 1.0;
    }
    let total = values.len() as f64;
    let sum: f64 = (0..256).map(|i| i as f64 * count[i]).sum();
    let (mut below, mut below_sum) = (0.0, 0.0);
    let mut best: Option<(f64, usize, usize)> = None;
    for (i, &n) in count.iter().enumerate() {
        below += n;
        below_sum += i as f64 * n;
        let above = total - below;
        if below == 0.0 || above == 0.0 {
            continue;
        }
        let gap = below_sum / below - (sum - below_sum) / above;
        let score = below * above * gap * gap;
        match best {
            Some((s, _, ref mut last)) if score == s => *last = i,
            Some((s, ..)) if score < s => {}
            _ => best = Some((score, i, i)),
        }
    }
    // The middle of the flat stretch between the two shades.
    best.map(|(_, first, last)| ((first + last) / 2 + 1) as u8)
}

/// The edge between ink and paper as closed loops of points, in pixel coordinates
/// with the origin at the top left. Each loop keeps the ink on the same side.
fn contours(values: &[f64], w: usize, h: usize, cut: f64) -> Vec<Vec<Point>> {
    // A rim of paper closes shapes that run off the picture.
    let at = |x: usize, y: usize| {
        if x == 0 || y == 0 || x > w || y > h {
            255.0
        } else {
            values[(y - 1) * w + x - 1]
        }
    };
    // Marching squares. A crossing is named by its grid edge, so loops join exactly.
    type Edge = (usize, usize, bool);
    let mut next: HashMap<Edge, Edge> = HashMap::new();
    let mut order = Vec::new();
    for y in 0..=h {
        for x in 0..=w {
            // The cell's sides clockwise from the top, with each side's two corners.
            let corners = [(x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1)];
            let ink = corners.map(|(x, y)| at(x, y) < cut);
            let sides = [
                (x, y, false),
                (x + 1, y, true),
                (x, y + 1, false),
                (x, y, true),
            ];
            // Going round, the edge enters where ink begins and leaves where it ends.
            let starts: Vec<usize> = (0..4).filter(|&i| !ink[i] && ink[(i + 1) % 4]).collect();
            for &from in &starts {
                let to = (1..4)
                    .map(|k| (from + k) % 4)
                    .find(|&i| ink[i] && !ink[(i + 1) % 4]);
                if let Some(to) = to {
                    next.insert(sides[from], sides[to]);
                    order.push(sides[from]);
                }
            }
        }
    }
    let point = |(x, y, down): Edge| {
        let (x1, y1) = if down { (x, y + 1) } else { (x + 1, y) };
        let (a, b) = (at(x, y), at(x1, y1));
        let t = if (b - a).abs() < 1e-9 {
            0.5
        } else {
            ((cut - a) / (b - a)).clamp(0.0, 1.0)
        };
        // Grid point (1, 1) is the middle of the first pixel.
        Point::new(
            x as f64 - 0.5 + t * (x1 - x) as f64,
            y as f64 - 0.5 + t * (y1 - y) as f64,
        )
    };
    let mut loops = Vec::new();
    for start in order {
        let mut points = Vec::new();
        let mut edge = start;
        while let Some(to) = next.remove(&edge) {
            points.push(point(edge));
            edge = to;
        }
        if points.len() > 2 {
            loops.push(points);
        }
    }
    loops
}

fn area(points: &[Point]) -> f64 {
    (0..points.len())
        .map(|i| {
            points[i]
                .to_vec2()
                .cross(points[(i + 1) % points.len()].to_vec2())
        })
        .sum::<f64>()
        / 2.0
}

/// Evens out the grain of a scan along a closed loop; the points at `pinned` stay put.
fn smooth(points: &[Point], passes: usize, pinned: &[usize]) -> Vec<Point> {
    let n = points.len();
    let mut out = points.to_vec();
    for _ in 0..passes {
        out = (0..n)
            .map(|i| {
                let (a, b, c) = (out[(i + n - 1) % n], out[i], out[(i + 1) % n]);
                if pinned.contains(&i) {
                    return b;
                }
                Point::new((a.x + 2.0 * b.x + c.x) / 4.0, (a.y + 2.0 * b.y + c.y) / 4.0)
            })
            .collect();
    }
    out
}

/// Where the loop turns sharply: more than 40° between the stretches of `reach` points
/// before and after, taking the sharpest of each neighbourhood.
fn corners(points: &[Point], reach: usize) -> Vec<usize> {
    let n = points.len();
    if n < reach * 3 {
        return Vec::new();
    }
    let turn: Vec<f64> = (0..n)
        .map(|i| {
            let before = points[i] - points[(i + n - reach) % n];
            let after = points[(i + reach) % n] - points[i];
            before.cross(after).atan2(before.dot(after)).abs()
        })
        .collect();
    (0..n)
        .filter(|&i| {
            turn[i] > 40f64.to_radians()
                && (1..=reach)
                    .all(|k| turn[i] > turn[(i + n - k) % n] && turn[i] >= turn[(i + k) % n])
        })
        .collect()
}

/// The indices along `run` where one coordinate peaks and comes back by more than
/// `depth`, so grain along a stem doesn't count.
fn peaks(run: &[Point], value: impl Fn(Point) -> f64, depth: f64) -> Vec<usize> {
    let mut found = Vec::new();
    let (mut low, mut high) = (0usize, 0usize);
    let mut rising: Option<bool> = None;
    for i in 1..run.len() {
        let v = value(run[i]);
        if v > value(run[high]) {
            high = i;
        }
        if v < value(run[low]) {
            low = i;
        }
        if rising != Some(false) && value(run[high]) - v > depth {
            if rising.is_some() {
                found.push(high);
            }
            (rising, low) = (Some(false), i);
        } else if rising != Some(true) && v - value(run[low]) > depth {
            if rising.is_some() {
                found.push(low);
            }
            (rising, high) = (Some(true), i);
        }
    }
    found
}

/// The middle of the flat top or side around `i`, where a peak is cut.
fn middle(points: &[Point], i: usize, value: impl Fn(Point) -> f64, within: f64) -> usize {
    let n = points.len();
    let near = |j: usize| (value(points[j % n]) - value(points[i])).abs() <= within;
    let back = (1..n / 4).take_while(|&k| near(i + n - k)).count();
    let on = (1..n / 4).take_while(|&k| near(i + k)).count();
    (i + n + (back + on) / 2 - back) % n
}

/// One fitted piece; `None` handles make a straight line.
struct Piece {
    handles: Option<(Point, Point)>,
    end: Point,
    /// Whether the outline runs on smoothly into the next piece.
    smooth: bool,
}

/// The direction of travel at `i`, from the points within `reach` of it.
fn heading(run: &[Point], i: usize, reach: usize) -> Vec2 {
    let v = run[(i + reach).min(run.len() - 1)] - run[i.saturating_sub(reach)];
    if v.hypot() < 1e-9 {
        Vec2::new(1.0, 0.0)
    } else {
        v.normalize()
    }
}

/// Fits `run` with a line, or a curve leaving along `out` and arriving along `into`,
/// splitting where it can't stay within `within`.
fn fit(run: &[Point], out: Vec2, into: Vec2, within: f64, reach: usize, pieces: &mut Vec<Piece>) {
    let (p0, p3) = (run[0], run[run.len() - 1]);
    let chord = Line::new(p0, p3);
    // A line's grain falls on both sides of it; a shallow curve's points lean to one.
    let along = (p3 - p0).normalize();
    let offsets = || run.iter().map(|&p| along.cross(p - p0));
    let lean = offsets().sum::<f64>() / run.len() as f64;
    let straight =
        chord.length() > 0.0 && offsets().all(|d| d.abs() <= within) && lean.abs() <= within * 0.3;
    if straight || run.len() < 4 {
        pieces.push(Piece {
            handles: None,
            end: p3,
            smooth: false,
        });
        return;
    }
    // Where each point falls along the curve, first by distance, then refined.
    let mut at: Vec<f64> = vec![0.0];
    for w in run.windows(2) {
        at.push(at[at.len() - 1] + w[0].distance(w[1]));
    }
    let length = at[at.len() - 1].max(1e-9);
    at.iter_mut().for_each(|t| *t /= length);
    let mut worst = (0.0, run.len() / 2);
    let mut curve = CubicBez::new(p0, p0, p3, p3);
    for _ in 0..5 {
        // Least squares for the two handle lengths.
        let (mut c, mut x) = ([0.0f64; 3], [0.0f64; 2]);
        for (&p, &t) in run.iter().zip(&at) {
            let u = 1.0 - t;
            let a0 = out * (3.0 * u * u * t);
            let a1 = into * (-3.0 * u * t * t);
            let base = p0.to_vec2() * (u * u * u + 3.0 * u * u * t)
                + p3.to_vec2() * (3.0 * u * t * t + t * t * t);
            let rest = p.to_vec2() - base;
            c[0] += a0.dot(a0);
            c[1] += a0.dot(a1);
            c[2] += a1.dot(a1);
            x[0] += a0.dot(rest);
            x[1] += a1.dot(rest);
        }
        let det = c[0] * c[2] - c[1] * c[1];
        let third = p0.distance(p3) / 3.0;
        let (mut a, mut b) = if det.abs() < 1e-12 {
            (third, third)
        } else {
            (
                (x[0] * c[2] - x[1] * c[1]) / det,
                (c[0] * x[1] - c[1] * x[0]) / det,
            )
        };
        if a <= 0.0 || b <= 0.0 || a > length || b > length {
            (a, b) = (third, third);
        }
        curve = CubicBez::new(p0, p0 + out * a, p3 - into * b, p3);
        // One Newton step per point towards its nearest place on the curve.
        let speed = curve.deriv();
        let turn = speed.deriv();
        worst = (0.0, run.len() / 2);
        for (i, (&p, t)) in run.iter().zip(at.iter_mut()).enumerate() {
            let d = curve.eval(*t) - p;
            let v = speed.eval(*t).to_vec2();
            let down = v.dot(v) + d.dot(turn.eval(*t).to_vec2());
            if down.abs() > 1e-12 {
                *t = (*t - d.dot(v) / down).clamp(0.0, 1.0);
            }
            let miss = curve.eval(*t).distance(p);
            if miss > worst.0 {
                worst = (miss, i);
            }
        }
        if worst.0 <= within {
            break;
        }
    }
    if worst.0 <= within || run.len() <= reach * 2 {
        pieces.push(Piece {
            handles: Some((curve.p1, curve.p2)),
            end: p3,
            smooth: false,
        });
        return;
    }
    let split = worst.1.clamp(reach, run.len() - 1 - reach);
    let through = heading(run, split, reach);
    fit(&run[..=split], out, through, within, reach, pieces);
    if let Some(last) = pieces.last_mut() {
        last.smooth = true;
    }
    fit(&run[split..], through, into, within, reach, pieces);
}

/// Makes one line of two that run straight on.
fn join_lines(pieces: &mut Vec<Piece>, within: f64) {
    let mut i = 0;
    while pieces.len() > 3 && i < pieces.len() {
        let n = pieces.len();
        let next = (i + 1) % n;
        let (from, joint, to) = (pieces[(i + n - 1) % n].end, pieces[i].end, pieces[next].end);
        let along = to - from;
        if pieces[i].handles.is_none()
            && pieces[next].handles.is_none()
            && along.hypot() > 0.0
            && along.normalize().cross(joint - from).abs() <= within * 0.6
            && along.dot(joint - from) > 0.0
            && along.dot(to - joint) > 0.0
        {
            pieces.remove(i);
        } else {
            i += 1;
        }
    }
}

/// A closed loop of edge points as a path.
fn outline(points: &[Point], corners: &[usize], within: f64, reach: usize) -> Option<Path> {
    let n = points.len();
    // Cuts: (index, the direction through it where it's an extreme).
    let start = corners.first().copied().unwrap_or_else(|| {
        let left = (0..n)
            .min_by(|&a, &b| points[a].x.total_cmp(&points[b].x))
            .unwrap_or(0);
        middle(points, left, |p| p.x, within / 2.0)
    });
    let round: Vec<Point> = (0..=n).map(|i| points[(start + i) % n]).collect();
    let mut cuts: Vec<(usize, Option<Vec2>)> = corners
        .iter()
        .map(|&c| ((c + n - start) % n, None))
        .collect();
    cuts.sort_by_key(|c| c.0);
    if cuts.is_empty() {
        let v = round[reach.min(n)] - round[n - reach.min(n)];
        cuts.push((0, Some(Vec2::new(0.0, v.y.signum()))));
    }
    let extremes = |across: bool| {
        let round = &round;
        let value = move |p: Point| if across { p.x } else { p.y };
        // Looked for past the start as well, so a peak just after it isn't missed.
        let twice: Vec<Point> = round.iter().chain(&round[1..]).copied().collect();
        peaks(&twice, value, within * 2.0)
            .into_iter()
            .map(move |i| middle(&round[..n], i % n, value, within / 2.0))
            .collect::<Vec<_>>()
    };
    for (across, list) in [(true, extremes(true)), (false, extremes(false))] {
        for i in list {
            let apart = cuts.iter().all(|&(c, _)| {
                let d = c.abs_diff(i);
                d.min(n - d) > reach * 2
            });
            if apart {
                let v = round[(i + reach) % n] - round[(i + n - reach) % n];
                let through = if across {
                    Vec2::new(0.0, v.y.signum())
                } else {
                    Vec2::new(v.x.signum(), 0.0)
                };
                cuts.push((i, Some(through)));
            }
        }
    }
    cuts.sort_by_key(|c| c.0);

    let mut pieces = Vec::new();
    for (k, &(from, out)) in cuts.iter().enumerate() {
        let (to, into) = cuts.get(k + 1).map_or((n, cuts[0].1), |&c| c);
        let run = &round[from..=to];
        if run.len() < 2 {
            continue;
        }
        let out = out.unwrap_or_else(|| heading(run, 0, reach));
        let into = into.unwrap_or_else(|| heading(run, run.len() - 1, reach));
        fit(run, out, into, within, reach, &mut pieces);
        if let Some(last) = pieces.last_mut() {
            last.smooth = cuts[(k + 1) % cuts.len()].1.is_some();
        }
    }
    join_lines(&mut pieces, within);
    let node = |p: Point, kind| Node::new(p.x.round(), p.y.round(), kind);
    let mut nodes = Vec::new();
    for (i, piece) in pieces.iter().enumerate() {
        if let Some((a, b)) = piece.handles {
            nodes.push(node(a, NodeKind::OffCurve));
            nodes.push(node(b, NodeKind::OffCurve));
        }
        let kind = if piece.handles.is_some() {
            NodeKind::Curve
        } else {
            NodeKind::Line
        };
        let mut end = node(piece.end, kind);
        // Smooth only where a curve meets the join, on a smooth cut.
        let after = &pieces[(i + 1) % pieces.len()];
        end.smooth = piece.smooth && (piece.handles.is_some() || after.handles.is_some());
        nodes.push(end);
    }
    (pieces.len() > 1).then(|| Path {
        closed: true,
        nodes,
        locked: false,
        stroke: None,
        mask: false,
        name: String::new(),
    })
}

/// Outlines of the dark shapes in the shown part of `picture`, placed where `image`
/// puts them. `points` is the picture's size in its own points, which the placement
/// is measured in. `detail` runs from 0 (smoothest) to 100 (closest to the scan).
pub fn trace(
    picture: &Picture,
    image: &LayerImage,
    points: (f64, f64),
    detail: u8,
) -> Result<Vec<Path>, String> {
    let (w, h) = (picture.width as usize, picture.height as usize);
    if w == 0 || h == 0 || picture.rgba.len() != w * h * 4 {
        return Err("The picture can't be read.".into());
    }
    // Pixels per point, and the shown part as pixel rows from the top.
    let (px, py) = (w as f64 / points.0, h as f64 / points.1);
    let [cx, cy, cw, ch] = image.crop.unwrap_or([0.0, 0.0, points.0, points.1]);
    let clamp = |v: f64, most: usize| (v.round().max(0.0) as usize).min(most);
    let (left, right) = (clamp(cx * px, w), clamp((cx + cw) * px, w));
    let (top, bottom) = (
        clamp(h as f64 - (cy + ch) * py, h),
        clamp(h as f64 - cy * py, h),
    );
    if right <= left || bottom <= top {
        return Err("The cropped picture is empty.".into());
    }
    let values: Vec<u8> = (top..bottom)
        .flat_map(|y| (left..right).map(move |x| (y * w + x) * 4))
        .map(|at| gray(&picture.rgba[at..at + 4]))
        .collect();
    let cut =
        threshold(&values).ok_or("The picture is a single shade: there is nothing to trace.")?;
    let (cw, ch) = (right - left, bottom - top);

    let rough = 1.0 - f64::from(detail.min(100)) / 100.0;
    // Smoothing follows the picture's size, so a large scan isn't traced grain by grain.
    let unit = (cw.max(ch) as f64 / 1000.0).max(0.5);
    let speckle = ((3.0 + 9.0 * rough) * unit).powi(2);
    let within = (1.6 + 3.0 * rough) * unit;
    let reach = ((7.0 * unit).round() as usize).max(4);

    // Pixel (from the shown part's top left) to image points (y up) to the canvas.
    let place = Affine::translate((image.x, image.y))
        * Affine::rotate(image.angle.to_radians())
        * Affine::scale_non_uniform(image.scale_x / px, image.scale_y / py)
        * Affine::new([1.0, 0.0, 0.0, -1.0, left as f64, (h - top) as f64]);
    // Fitting is done in font units, so that extremes are those of the glyph.
    let [a, b, c, d, ..] = place.as_coeffs();
    let size = (a * d - b * c).abs().sqrt();
    let values: Vec<f64> = values.into_iter().map(f64::from).collect();
    let loops: Vec<Vec<Point>> = contours(&values, cw, ch, f64::from(cut))
        .into_iter()
        // The shortest shapes have no stretch of edge to judge a corner or heading by.
        .filter(|points| points.len() > reach && area(points).abs() >= speckle)
        .collect();
    // Counted before fitting, so a busy photograph is refused at once.
    if loops.len() > MOST_PATHS {
        return Err(
            "The picture has too many small shapes to trace. Crop it to one letter.".into(),
        );
    }
    let mut paths: Vec<Path> = loops
        .into_iter()
        .filter_map(|points| {
            // Corners are judged over a longer stretch, so grain isn't taken for them.
            let light = smooth(&points, (6.0 * unit * unit).ceil().min(50.0) as usize, &[]);
            let corners = corners(&light, reach * 2);
            let passes = ((8.0 + 16.0 * rough) * unit * unit) as usize;
            let points: Vec<Point> = smooth(&light, passes.min(200), &corners)
                .into_iter()
                .map(|p| place * p)
                .collect();
            outline(&points, &corners, within * size, reach)
        })
        .collect();
    let mut layer = Layer::new("", 0.0);
    layer.shapes = paths.drain(..).map(Shape::Path).collect();
    pathops::correct_direction(&mut layer);
    Ok(layer
        .shapes
        .into_iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Grey paper with a darker ring and bar, as a 400 × 300 scan.
    fn scan() -> Picture {
        let (width, height) = (400u32, 300u32);
        let mut rgba = Vec::new();
        for y in 0..height {
            for x in 0..width {
                let d = (f64::from(x) - 125.0).hypot(f64::from(y) - 150.0);
                let ink = (60.0..100.0).contains(&d)
                    || ((260..300).contains(&x) && (50..250).contains(&y));
                let v = if ink { 90 } else { 200 };
                rgba.extend([v, v, v, 255]);
            }
        }
        Picture {
            width,
            height,
            rgba,
        }
    }

    fn placed() -> LayerImage {
        LayerImage {
            path: "scan.png".into(),
            x: 100.0,
            y: 0.0,
            scale_x: 2.0,
            scale_y: 2.0,
            angle: 0.0,
            crop: None,
            locked: false,
            fade: None,
        }
    }

    fn bounds(paths: &[Path]) -> (f64, f64, f64, f64) {
        paths
            .iter()
            .flat_map(|p| &p.nodes)
            .fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |b, n| {
                (b.0.min(n.x), b.1.min(n.y), b.2.max(n.x), b.3.max(n.y))
            })
    }

    #[test]
    fn a_scan_is_traced_where_the_picture_stands() {
        let paths = trace(&scan(), &placed(), (400.0, 300.0), 60).unwrap();
        // The ring's two edges and the bar.
        assert_eq!(paths.len(), 3, "{paths:?}");
        let (x0, y0, x1, y1) = bounds(&paths);
        assert!(
            (x0 - 150.0).abs() < 8.0 && (x1 - 700.0).abs() < 8.0,
            "{x0} {x1}"
        );
        assert!(
            (y0 - 100.0).abs() < 8.0 && (y1 - 500.0).abs() < 8.0,
            "{y0} {y1}"
        );
    }

    #[test]
    fn only_the_cropped_part_is_traced() {
        let mut image = placed();
        // The right half, where the bar is.
        image.crop = Some([230.0, 0.0, 170.0, 300.0]);
        let paths = trace(&scan(), &image, (400.0, 300.0), 60).unwrap();
        assert_eq!(paths.len(), 1, "{paths:?}");
        let (x0, _, x1, _) = bounds(&paths);
        assert!(
            (x0 - 620.0).abs() < 8.0 && (x1 - 700.0).abs() < 8.0,
            "{x0} {x1}"
        );
    }

    #[test]
    fn a_grainy_ring_gets_few_points() {
        let mut picture = scan();
        let mut seed = 5u32;
        for p in picture.rgba.chunks_mut(4) {
            seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
            let grain = (seed >> 24) as u8 % 30;
            p[..3].iter_mut().for_each(|v| *v = v.saturating_add(grain));
        }
        let paths = trace(&picture, &placed(), (400.0, 300.0), 60).unwrap();
        assert_eq!(paths.len(), 3, "{paths:?}");
        for path in &paths {
            let on = path
                .nodes
                .iter()
                .filter(|n| n.kind != NodeKind::OffCurve)
                .count();
            // Four extremes or four corners, with a little room.
            assert!(on <= 6, "{on} points: {path:?}");
        }
    }

    #[test]
    fn a_stretch_two_reaches_long_is_not_split() {
        // Too bent for one curve, and no longer than two reaches.
        let run: Vec<Point> = (0..8)
            .map(|i| Point::new(f64::from(i), if i % 2 == 0 { 0.0 } else { 9.0 }))
            .collect();
        let right = Vec2::new(1.0, 0.0);
        let mut pieces = Vec::new();
        fit(&run, right, right, 0.5, 4, &mut pieces);
        assert_eq!(pieces.len(), 1);
    }

    #[test]
    fn small_shapes_and_busy_pictures_are_handled() {
        let white = |side: u32| Picture {
            width: side,
            height: side,
            rgba: vec![255; (side * side * 4) as usize],
        };
        let fill = |p: &mut Picture, x0: u32, y0: u32, size: u32| {
            for y in y0..y0 + size {
                for x in x0..x0 + size {
                    let at = ((y * p.width + x) * 4) as usize;
                    p.rgba[at..at + 3].fill(0);
                }
            }
        };
        // Specks of every small size, at full detail.
        let mut specks = white(60);
        for size in 1..5 {
            fill(&mut specks, size * 10, 20, size);
        }
        assert!(trace(&specks, &placed(), (60.0, 60.0), 100).is_ok());

        let mut busy = white(600);
        for y in 0..20 {
            for x in 0..20 {
                fill(&mut busy, x * 30, y * 30, 20);
            }
        }
        let refused = trace(&busy, &placed(), (600.0, 600.0), 60);
        assert!(refused.unwrap_err().contains("too many"));
    }

    #[test]
    fn a_blank_picture_says_so() {
        let blank = Picture {
            width: 20,
            height: 20,
            rgba: vec![255; 1600],
        };
        assert!(trace(&blank, &placed(), (20.0, 20.0), 60).is_err());
    }
}
