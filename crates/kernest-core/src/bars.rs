//! Changing flat bars on many glyphs at once (SMO-541): crossbars, arms and
//! slab serifs.
//!
//! A bar is a pair of straight flat edges with ink between them and none just
//! outside. Heights must stay, so a bar on the baseline grows upwards, one at
//! the x-height or cap height grows downwards, and any other grows both ways.
//! Widths and spacing are not touched.
//!
//! In the other masters the same points move, so the same bar changes everywhere.

use std::collections::BTreeMap;

use crate::model::{Font, Layer, Master, Path, Shape};
use crate::stems::{slant, spans, summary, Plan, Span};

/// The glyph turned on its side, slant taken out, so a flat bar reads as a stem.
fn turned(layer: &Layer, tan: f64) -> Layer {
    let mut out = layer.clone();
    for shape in &mut out.shapes {
        if let Shape::Path(path) = shape {
            for node in &mut path.nodes {
                (node.x, node.y) = (node.y, node.x - node.y * tan);
            }
        }
    }
    out
}

/// Every pair of flat edges with ink between: `left` and `right` are the bottom
/// and top, `low` and `high` how far they reach across.
fn edge_pairs(font: &Font, master: &Master, layer: &Layer) -> Vec<Span> {
    let tan = slant(font, &master.id);
    let x_height = master.metrics.x_height;
    // Serifs stick out from a stem by little, so their edges are short.
    let mut out = spans(
        font,
        &turned(layer, tan),
        0.0,
        x_height * 0.08,
        x_height * 0.05,
    );
    // Its two edges run side by side for a good part of its thickness. Those of
    // an arm's beak, the foot of the arm and the beak's short end, do not.
    out.retain(|s| s.shared > s.width * 0.5);
    out
}

/// One bar: the pairs of edges that make it up.
struct Bar {
    pairs: Vec<Span>,
    width: f64,
}

/// Pairs that touch are pieces of one bar.
fn group(pairs: Vec<Span>) -> Vec<Bar> {
    let touch = |a: &Span, b: &Span| {
        a.left < b.right && b.left < a.right && a.low < b.high && b.low < a.high
    };
    let mut out: Vec<Vec<Span>> = Vec::new();
    for s in pairs {
        let (near, rest): (Vec<_>, Vec<_>) = out
            .into_iter()
            .partition(|bar| bar.iter().any(|p| touch(p, &s)));
        out = rest;
        let mut bar: Vec<Span> = near.into_iter().flatten().collect();
        bar.push(s);
        out.push(bar);
    }
    out.into_iter()
        .map(|pairs| Bar {
            width: pairs.iter().map(|p| p.width).sum::<f64>() / pairs.len() as f64,
            pairs,
        })
        .collect()
}

struct Found {
    /// Thicknesses and how many bars have each, the commonest first.
    choices: Vec<(f64, usize)>,
    current: Option<f64>,
    /// Each glyph's bars of the current thickness.
    bars: BTreeMap<String, Vec<Bar>>,
}

/// The bars of one master. Each belongs to exactly one thickness; `pick` asks
/// for the one closest to it in place of the commonest.
fn found(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    pick: Option<f64>,
) -> Result<Found, String> {
    let master = font
        .masters
        .iter()
        .find(|m| m.id == master_id)
        .ok_or("That master doesn't exist.")?;
    let mut all = BTreeMap::new();
    for name in glyphs {
        let glyph = font
            .glyph(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        if let Some(layer) = glyph.layer(master_id) {
            all.insert(name.clone(), group(edge_pairs(font, master, layer)));
        }
    }
    let widths: Vec<f64> = all.values().flatten().map(|b| b.width).collect();
    let upm = f64::from(font.info.units_per_em.max(1));
    let centres: Vec<f64> = crate::hinting::ranked(widths.clone(), upm)
        .into_iter()
        .map(|(_, width)| width)
        .collect();
    let closest = |width: f64| {
        centres
            .iter()
            .copied()
            .min_by(|a, b| (a - width).abs().total_cmp(&(b - width).abs()))
    };
    let mut choices: Vec<(f64, usize)> = centres
        .iter()
        .map(|&c| (c, widths.iter().filter(|&&w| closest(w) == Some(c)).count()))
        .filter(|&(_, n)| n > 0)
        .collect();
    choices.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.total_cmp(&b.0)));
    let current = match pick {
        Some(pick) => closest(pick),
        None => choices.first().map(|c| c.0),
    };
    for bars in all.values_mut() {
        bars.retain(|b| closest(b.width) == current);
    }
    Ok(Found {
        choices,
        current,
        bars: all,
    })
}

/// Which bars a change to these glyphs would move.
pub fn plan(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    pick: Option<f64>,
) -> Result<Plan, String> {
    let shown = found(font, glyphs, master_id, pick)?;
    Ok(summary(
        font,
        glyphs,
        shown.current,
        shown.choices.clone(),
        shown
            .bars
            .values()
            .flatten()
            .flat_map(|b| &b.pairs)
            .map(|s| s.width),
        |n| shown.bars.get(n).map_or(0, Vec::len),
        // Other masters change the same glyphs, never more.
        |_| false,
    ))
}

/// A point on one of the edges being moved.
struct Point {
    shape: usize,
    node: usize,
    /// Which pair of edges, counting through the glyph's bars.
    pair: usize,
    top: bool,
}

/// The points on the bars' edges, their handles with them.
fn points(layer: &Layer, tan: f64, pairs: &[&Span]) -> Vec<Point> {
    let mut out = Vec::new();
    for (shape, s) in layer.shapes.iter().enumerate() {
        let Shape::Path(path) = s else { continue };
        let mut own: Vec<Option<(usize, bool)>> = path
            .nodes
            .iter()
            .map(|n| {
                let x = n.x - n.y * tan;
                pairs.iter().enumerate().find_map(|(i, s)| {
                    if x < s.low - 1.0 || x > s.high + 1.0 {
                        None
                    } else if (n.y - s.left).abs() <= 1.5 {
                        Some((i, false))
                    } else if (n.y - s.right).abs() <= 1.5 {
                        Some((i, true))
                    } else {
                        None
                    }
                })
            })
            .collect();
        follow_steps(path, &mut own);
        let len = path.nodes.len();
        for node in 0..len {
            let on = own[node].or_else(|| {
                if path.nodes[node].on_curve() {
                    return None;
                }
                [(node + len - 1) % len, (node + 1) % len]
                    .into_iter()
                    .find(|&j| path.nodes[j].on_curve())
                    .and_then(|j| own[j])
            });
            if let Some((pair, top)) = on {
                out.push(Point {
                    shape,
                    node,
                    pair,
                    top,
                });
            }
        }
    }
    out
}

/// An edge often ends in a tiny step into a curve (left by removing overlaps).
/// The point across the step moves with the edge, or a kink is left behind.
fn follow_steps(path: &Path, own: &mut [Option<(usize, bool)>]) {
    let on: Vec<usize> = (0..path.nodes.len())
        .filter(|&i| path.nodes[i].on_curve())
        .collect();
    let mut again = true;
    while again {
        again = false;
        for k in 0..on.len() {
            let (i, next) = (on[k], on[(k + 1) % on.len()]);
            let (a, b) = (&path.nodes[i], &path.nodes[next]);
            if own[i].is_some() == own[next].is_some()
                || (a.x - b.x).abs() > 6.0
                || (a.y - b.y).abs() > 3.0
            {
                continue;
            }
            own[i] = own[i].or(own[next]);
            own[next] = own[i];
            again = true;
        }
    }
}

/// How far the bottom and top edges move for a bar to get `by` thicker.
fn split(master: &Master, upm: f64, bottom: f64, top: f64, by: f64) -> (f64, f64) {
    let m = &master.metrics;
    // Room for an overshoot.
    let near = |a: f64, b: f64| (a - b).abs() <= upm * 0.025;
    // A bar can't be thinned away.
    let by = by.max(1.0 - (top - bottom));
    if near(bottom, 0.0) || near(bottom, m.descender) {
        (0.0, by)
    } else if [m.x_height, m.cap_height, m.ascender]
        .iter()
        .any(|&y| near(top, y))
    {
        (-by, 0.0)
    } else {
        let half = (by / 2.0).floor();
        (-half, by - half)
    }
}

/// Moves each point by its pair's (bottom, top) distances.
fn shift(layer: &mut Layer, tan: f64, points: &[Point], by: &[(f64, f64)]) {
    for p in points {
        let by = if p.top { by[p.pair].1 } else { by[p.pair].0 };
        let Some(Shape::Path(path)) = layer.shapes.get_mut(p.shape) else {
            continue;
        };
        if by == 0.0 {
            continue;
        }
        let node = &mut path.nodes[p.node];
        // Whole-number points stay whole, and slanted edges stay straight.
        let x = node.x + by * tan;
        node.x = if node.x.fract() == 0.0 { x.round() } else { x };
        node.y += by;
    }
}

/// Whether two layers are drawn with the same points in the same order.
fn same_points(a: &Layer, b: &Layer) -> bool {
    a.shapes.len() == b.shapes.len()
        && a.shapes.iter().zip(&b.shapes).all(|pair| match pair {
            (Shape::Path(a), Shape::Path(b)) => {
                a.nodes.len() == b.nodes.len()
                    && a.nodes.iter().zip(&b.nodes).all(|(a, b)| a.kind == b.kind)
            }
            (Shape::Component { .. }, Shape::Component { .. }) => true,
            _ => false,
        })
}

/// A closed path as straight pieces, and which way round it goes.
fn flat(path: &Path) -> (Vec<kurbo::Line>, f64) {
    let p = |n: &crate::model::Node| kurbo::Point::new(n.x, n.y);
    let segments = crate::geometry::segments(path);
    let mut shape = kurbo::BezPath::new();
    let Some((first, _, _)) = segments.first() else {
        return (Vec::new(), 0.0);
    };
    shape.move_to(p(first));
    for (start, offs, end) in &segments {
        for seg in crate::measure::segs_of(start, offs, end, &crate::model::IDENTITY) {
            match seg {
                kurbo::PathSeg::Line(l) => shape.line_to(l.p1),
                kurbo::PathSeg::Quad(q) => shape.quad_to(q.p1, q.p2),
                kurbo::PathSeg::Cubic(c) => shape.curve_to(c.p1, c.p2, c.p3),
            }
        }
    }
    shape.close_path();
    let turn = kurbo::Shape::area(&shape).signum();
    let mut lines = Vec::new();
    let (mut start, mut last) = (kurbo::Point::ZERO, kurbo::Point::ZERO);
    kurbo::flatten(shape, 0.5, |el| match el {
        kurbo::PathEl::MoveTo(a) => (start, last) = (a, a),
        kurbo::PathEl::LineTo(a) => {
            if a != last {
                lines.push(kurbo::Line::new(last, a));
                last = a;
            }
        }
        kurbo::PathEl::ClosePath if start != last => lines.push(kurbo::Line::new(last, start)),
        _ => {}
    });
    (lines, turn)
}

/// How often outlines cross where they shouldn't: a contour itself, or an
/// outline and a hole. Shapes turning the same way may overlap.
fn crossings(paths: &[(Vec<kurbo::Line>, f64)]) -> usize {
    let side = |a: kurbo::Point, b: kurbo::Point, c: kurbo::Point| (b - a).cross(c - a);
    let cross = |a: &kurbo::Line, b: &kurbo::Line| {
        side(a.p0, a.p1, b.p0) * side(a.p0, a.p1, b.p1) < -1e-6
            && side(b.p0, b.p1, a.p0) * side(b.p0, b.p1, a.p1) < -1e-6
    };
    let mut count = 0;
    for (i, (a, turn)) in paths.iter().enumerate() {
        for (j, (b, other)) in paths.iter().enumerate().skip(i) {
            if i != j && turn == other {
                continue;
            }
            for (k, x) in a.iter().enumerate() {
                let from = if i == j { k + 1 } else { 0 };
                count += b.iter().skip(from).filter(|y| cross(x, y)).count();
            }
        }
    }
    count
}

/// Whether an edge between two points now runs the other way, up for down: two
/// arms that pass each other along one line cross nowhere else.
fn reverses(before: &Layer, after: &Layer) -> bool {
    before.shapes.iter().zip(&after.shapes).any(|pair| {
        let (Shape::Path(a), Shape::Path(b)) = pair else {
            return false;
        };
        let rise = |p: &Path| -> Vec<f64> {
            let on: Vec<f64> = p
                .nodes
                .iter()
                .filter(|n| n.on_curve())
                .map(|n| n.y)
                .collect();
            (0..on.len())
                .map(|i| on[(i + 1) % on.len()] - on[i])
                .collect()
        };
        rise(a)
            .iter()
            .zip(rise(b))
            .any(|(a, b)| a.abs() > 1.5 && b.abs() > 1.5 && (*a > 0.0) != (b > 0.0))
    })
}

/// Whether the change turned an outline inside out or made it cross over.
fn folds(before: &Layer, after: &Layer) -> bool {
    let outlines = |l: &Layer| -> Vec<(Vec<kurbo::Line>, f64)> {
        l.shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) if p.closed && p.stroke.is_none() => Some(flat(p)),
                _ => None,
            })
            .collect()
    };
    let (a, b) = (outlines(before), outlines(after));
    reverses(before, after)
        || a.iter().zip(&b).any(|(a, b)| a.1 != b.1)
        || crossings(&b) > crossings(&a)
}

/// Makes the matching bars `width` thick in `master_id`. With `all_masters`, the
/// same points move in the other masters, their bars changing by as much.
pub fn change(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    pick: Option<f64>,
    width: f64,
    all_masters: bool,
) -> Result<Font, String> {
    let upm = f64::from(font.info.units_per_em.max(1));
    if !width.is_finite() || width < 1.0 || width > upm * 0.5 {
        return Err("Type a thickness between 1 and half the font's size.".into());
    }
    let shown = found(font, glyphs, master_id, pick)?;
    let Some(current) = shown.current else {
        return Err("No flat bars were found in these glyphs.".into());
    };
    let difference = width - current;
    let Some(here) = font.masters.iter().find(|m| m.id == master_id) else {
        return Err("That master doesn't exist.".into());
    };
    let tan = slant(font, master_id);
    let mut next = font.clone();
    let mut changed: Vec<&str> = Vec::new();
    for name in glyphs {
        let Some(bars) = shown.bars.get(name).filter(|b| !b.is_empty()) else {
            continue;
        };
        let Some(glyph) = font.glyph(name) else {
            continue;
        };
        let Some(layer) = glyph.layer(master_id) else {
            continue;
        };
        let pairs: Vec<&Span> = bars.iter().flat_map(|b| &b.pairs).collect();
        let moving = points(layer, tan, &pairs);
        let mut apply = |id: &str, by: &[(f64, f64)]| -> Result<(), String> {
            let slanted = slant(font, id);
            let Some(before) = glyph.layer(id) else {
                return Ok(());
            };
            if let Some(after) = next.glyph_mut(name).and_then(|g| g.layer_mut(id)) {
                shift(after, slanted, &moving, by);
                if folds(before, after) {
                    return Err(format!(
                        "That thickness would fold the outline of \"{name}\" over itself. Try another."
                    ));
                }
                changed.push(name);
            }
            Ok(())
        };
        // Here each bar ends up exactly `width`.
        let by: Vec<(f64, f64)> = pairs
            .iter()
            .map(|s| split(here, upm, s.left, s.right, width - s.width))
            .collect();
        apply(master_id, &by)?;
        if !all_masters {
            continue;
        }
        for master in font.masters.iter().filter(|m| m.id != master_id) {
            let Some(there) = glyph.layer(&master.id) else {
                continue;
            };
            if !same_points(layer, there) {
                return Err(format!(
                    "\"{name}\" isn't drawn the same way in every master. Change this master only."
                ));
            }
            // Each bar's edges, read from the same points in this master.
            let mut by = Vec::new();
            let mut first = 0;
            for bar in bars {
                let of_bar = first..first + bar.pairs.len();
                first = of_bar.end;
                let height = |top: bool| {
                    let ys: Vec<f64> = moving
                        .iter()
                        .filter(|p| of_bar.contains(&p.pair) && p.top == top)
                        .filter_map(|p| match there.shapes.get(p.shape) {
                            Some(Shape::Path(path)) => path.nodes.get(p.node),
                            _ => None,
                        })
                        .filter(|n| n.on_curve())
                        .map(|n| n.y)
                        .collect();
                    ys.iter().sum::<f64>() / ys.len().max(1) as f64
                };
                let moved = split(master, upm, height(false), height(true), difference);
                by.extend(std::iter::repeat_n(moved, of_bar.len()));
            }
            apply(&master.id, &by)?;
        }
    }
    changed.sort();
    changed.dedup();
    // Accented letters and other composites follow their parts.
    crate::anchors::align_dependents_in_place(&mut next, &changed)?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Node, NodeKind, Path};
    use crate::sample::sample_font;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn box_at(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
        let nodes = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            .map(|(x, y)| Node {
                x,
                y,
                kind: NodeKind::Line,
                smooth: false,
                g2: false,
            })
            .to_vec();
        Shape::Path(Path {
            closed: true,
            nodes,
            locked: false,
            stroke: None,
            mask: false,
            name: String::new(),
        })
    }

    /// An H with slab serifs 70 thick and a crossbar 90 thick.
    fn slab() -> (Font, String) {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let top = font.masters[0].metrics.cap_height;
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.shapes = vec![
            box_at(100.0, 0.0, 190.0, top),
            box_at(410.0, 0.0, 500.0, top),
            box_at(190.0, 300.0, 410.0, 390.0),
            box_at(40.0, 0.0, 250.0, 70.0),
            box_at(350.0, 0.0, 560.0, 70.0),
            box_at(40.0, top - 70.0, 250.0, top),
            box_at(350.0, top - 70.0, 560.0, top),
        ];
        (font, id)
    }

    fn heights(font: &Font, id: &str) -> Vec<(f64, f64)> {
        let layer = font.glyph("H").unwrap().layer(id).unwrap();
        layer
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some((p.nodes[0].y, p.nodes[2].y)),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn serifs_and_the_crossbar_are_separate_choices() {
        let (font, id) = slab();
        let found = plan(&font, &names(&["H"]), &id, None).unwrap();
        assert_eq!(found.choices, vec![(70.0, 4), (90.0, 1)]);
        assert_eq!(found.current, 70.0);
        assert_eq!(found.matched, vec![("H".to_string(), 4)]);
        let bar = plan(&font, &names(&["H"]), &id, Some(90.0)).unwrap();
        assert_eq!((bar.current, bar.matched[0].1), (90.0, 1));
    }

    #[test]
    fn a_thicker_crossbar_grows_both_ways_and_nothing_else_moves() {
        let (font, id) = slab();
        let top = font.masters[0].metrics.cap_height;
        let next = change(&font, &names(&["H"]), &id, Some(90.0), 111.0, false).unwrap();
        let mut expected = heights(&font, &id);
        expected[2] = (290.0, 401.0);
        assert_eq!(heights(&next, &id), expected);
        assert_eq!(expected[0], (0.0, top));
        let width = |f: &Font| f.glyph("H").unwrap().layer(&id).unwrap().width;
        assert_eq!(width(&next), width(&font));
    }

    #[test]
    fn serifs_keep_the_baseline_and_the_cap_height() {
        let (font, id) = slab();
        let top = font.masters[0].metrics.cap_height;
        let next = change(&font, &names(&["H"]), &id, None, 100.0, false).unwrap();
        let h = heights(&next, &id);
        assert_eq!(h[3], (0.0, 100.0));
        assert_eq!(h[5], (top - 100.0, top));
        assert_eq!(h[0], (0.0, top));
        assert_eq!(h[2], (300.0, 390.0));
    }

    #[test]
    fn the_sample_h_crossbar_is_found_not_its_stems() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let found = plan(&font, &names(&["H"]), &id, None).unwrap();
        assert_eq!(found.matched, vec![("H".to_string(), 1)]);
        let next = change(
            &font,
            &names(&["H"]),
            &id,
            None,
            found.current + 20.0,
            false,
        )
        .unwrap();
        let again = plan(&next, &names(&["H"]), &id, None).unwrap();
        assert_eq!(again.current, found.current + 20.0);
    }

    #[test]
    fn a_glyph_without_bars_is_named_and_bad_values_refused() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let found = plan(&font, &names(&["H", "o"]), &id, None).unwrap();
        assert_eq!(found.unmatched, names(&["o"]));
        assert!(change(&font, &names(&["H"]), &id, None, 0.0, false).is_err());
        assert!(change(&font, &names(&["o"]), &id, None, 90.0, false).is_err());
    }

    #[test]
    fn a_short_thick_piece_is_not_a_bar() {
        let (mut font, id) = slab();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.shapes = vec![box_at(100.0, 200.0, 166.0, 400.0)];
        let found = plan(&font, &names(&["H"]), &id, None).unwrap();
        assert_eq!(found.unmatched, names(&["H"]));
    }

    #[test]
    fn all_masters_change_the_bar_that_was_picked_not_one_of_like_thickness() {
        let (font, id) = slab();
        let (font, bold) =
            crate::structure::add_master(&font, &id, "Bold", &Default::default()).unwrap();
        // In the second master the crossbar is 130; its serifs stay 70.
        let font = change(&font, &names(&["H"]), &bold, Some(90.0), 130.0, false).unwrap();
        let next = change(&font, &names(&["H"]), &id, Some(90.0), 108.0, true).unwrap();
        let (a, b) = (heights(&next, &id), heights(&next, &bold));
        assert_eq!(a[2], (291.0, 399.0));
        assert_eq!(b[2].1 - b[2].0, 148.0);
        assert_eq!(b[3], heights(&font, &bold)[3]);
    }

    #[test]
    fn a_master_drawn_differently_stops_an_all_masters_change() {
        let (font, id) = slab();
        let (mut font, bold) =
            crate::structure::add_master(&font, &id, "Bold", &Default::default()).unwrap();
        font.glyph_mut("H")
            .unwrap()
            .layer_mut(&bold)
            .unwrap()
            .shapes
            .pop();
        let error = change(&font, &names(&["H"]), &id, None, 80.0, true).unwrap_err();
        assert!(error.contains("every master"), "{error}");
        assert!(change(&font, &names(&["H"]), &id, None, 80.0, false).is_ok());
    }

    #[test]
    fn a_thickness_moves_exactly_the_bars_it_lists() {
        let (mut font, id) = slab();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        // Close enough to the serifs' 70 to be within a stem's tolerance.
        layer.shapes.push(box_at(600.0, 200.0, 800.0, 277.0));
        let all = plan(&font, &names(&["H"]), &id, None).unwrap();
        for (width, count) in all.choices {
            let one = plan(&font, &names(&["H"]), &id, Some(width)).unwrap();
            assert_eq!(one.matched[0].1, count, "{width}");
        }
    }

    #[test]
    fn a_bar_that_would_fold_the_outline_is_refused() {
        let (mut font, id) = slab();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        // A "C" in one contour: two arms with 300 between them.
        let points = [
            (100.0, 0.0),
            (400.0, 0.0),
            (400.0, 80.0),
            (180.0, 80.0),
            (180.0, 380.0),
            (400.0, 380.0),
            (400.0, 460.0),
            (100.0, 460.0),
        ];
        let Shape::Path(mut path) = box_at(0.0, 0.0, 1.0, 1.0) else {
            unreachable!()
        };
        let node = path.nodes[0];
        path.nodes = points.iter().map(|&(x, y)| Node { x, y, ..node }).collect();
        layer.shapes = vec![Shape::Path(path)];
        assert!(change(&font, &names(&["H"]), &id, None, 200.0, false).is_ok());
        let error = change(&font, &names(&["H"]), &id, None, 420.0, false).unwrap_err();
        assert!(error.contains("fold"), "{error}");
    }

    #[test]
    fn a_tiny_step_beside_an_edge_moves_with_it() {
        let (mut font, id) = slab();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        let Shape::Path(mut path) = box_at(100.0, 300.0, 400.0, 390.0) else {
            unreachable!()
        };
        // The right end of the lower edge steps down 2 units.
        let mut step = path.nodes[1];
        step.y = 298.0;
        path.nodes[1].x = 399.0;
        path.nodes.insert(2, step);
        layer.shapes = vec![Shape::Path(path)];
        let next = change(&font, &names(&["H"]), &id, None, 110.0, false).unwrap();
        let Shape::Path(p) = &next.glyph("H").unwrap().layer(&id).unwrap().shapes[0] else {
            unreachable!()
        };
        assert_eq!(p.nodes[2].y - p.nodes[1].y, -2.0);
    }
}
