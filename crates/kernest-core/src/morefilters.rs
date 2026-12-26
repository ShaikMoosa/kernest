//! SMO-70: Extrude, Hatch Outline, Roughen, Rounded Font, Transform Metrics and
//! Interpolate with Background (Glyphs Handbook 11.2). Like the other filters they
//! work on a layer's unlocked paths; components and anchors stay as they are, except
//! that Transform Metrics moves everything with the sidebearings.
//!
//! The outline filters rebuild the drawing with booleans, so they usually change the
//! node structure; the command layer then applies them to one master only unless
//! every master comes out the same.

use kurbo::{Affine, BezPath, Cap, Join, PathEl, Point, Shape as _, Stroke, StrokeOpts, Vec2};
use linesweeper::BinaryOp;

use crate::filters::{boolean, subpaths};
use crate::model::{Layer, Node, NodeKind, Path, Shape};
use crate::overlap::{from_bez, to_bez};

/// Kurbo accuracy in font units.
const TOLERANCE: f64 = 0.1;

/// The unlocked closed paths of a layer as one kurbo path, and their shape indices.
fn closed_outline(layer: &Layer) -> (BezPath, Vec<usize>) {
    let mut bez = BezPath::new();
    let mut used = Vec::new();
    for (i, s) in layer.shapes.iter().enumerate() {
        if let Shape::Path(p) = s {
            // Stroked paths and masks aren't filled outlines; they stay as they are.
            if p.closed && !p.locked && p.stroke.is_none() && !p.mask && p.nodes.len() >= 2 {
                if let Some(b) = to_bez(p) {
                    bez.extend(b.elements().iter().copied());
                    if !matches!(bez.elements().last(), Some(PathEl::ClosePath)) {
                        bez.close_path();
                    }
                    used.push(i);
                }
            }
        }
    }
    (bez, used)
}

/// Replaces the shapes at `used` with the closed contours of `result`, cleaned of
/// points that sit on a straight line between their neighbours. With `keep_names`,
/// each replaced shape's name goes to the contour that now lies where it did.
fn replace_outline(layer: &mut Layer, used: &[usize], result: &BezPath, keep_names: bool) {
    let mut contours: Vec<Path> = subpaths(result)
        .into_iter()
        .filter_map(|(b, _)| from_bez(&b, true))
        .map(|mut p| {
            drop_collinear(&mut p);
            p
        })
        .filter(|p| p.nodes.len() >= 3)
        .collect();
    if keep_names {
        let sources: Vec<&Path> = used
            .iter()
            .filter_map(|&i| match &layer.shapes[i] {
                Shape::Path(p) if !p.name.is_empty() => Some(p),
                _ => None,
            })
            .collect();
        name_by_place(&sources, &mut contours);
    }
    let mut new_paths: Vec<Shape> = contours.into_iter().map(Shape::Path).collect();
    let mut out = Vec::with_capacity(layer.shapes.len() + new_paths.len());
    let first = used.first().copied();
    for (i, s) in layer.shapes.drain(..).enumerate() {
        if Some(i) == first {
            out.append(&mut new_paths);
        }
        if !used.contains(&i) {
            out.push(s);
        }
    }
    layer.shapes = out;
}

/// Gives each source's name to the result whose bounds are nearest its own. Where two
/// shapes merged into one, the first keeps its name and the other's goes.
fn name_by_place(sources: &[&Path], results: &mut [Path]) {
    let bounds = |p: &Path| {
        p.nodes.iter().fold(
            [f64::MAX, f64::MAX, f64::MIN, f64::MIN],
            |[left, bottom, right, top], n| {
                [left.min(n.x), bottom.min(n.y), right.max(n.x), top.max(n.y)]
            },
        )
    };
    for source in sources {
        let at = bounds(source);
        let distance =
            |p: &Path| -> f64 { bounds(p).iter().zip(at).map(|(a, b)| (a - b).abs()).sum() };
        if let Some(best) = results
            .iter_mut()
            .min_by(|a, b| distance(a).total_cmp(&distance(b)))
            .filter(|p| p.name.is_empty())
        {
            best.name.clone_from(&source.name);
        }
    }
}

/// Removes line points that lie on the straight line between two line neighbours.
fn drop_collinear(p: &mut Path) {
    loop {
        let n = p.nodes.len();
        if n < 4 {
            return;
        }
        let found = (0..n).find(|&i| {
            let (a, b, c) = (p.nodes[(i + n - 1) % n], p.nodes[i], p.nodes[(i + 1) % n]);
            b.kind == NodeKind::Line
                && a.on_curve()
                && c.on_curve()
                && c.kind == NodeKind::Line
                && ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)).abs() < 1e-6
                && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) >= 0.0
        });
        match found {
            Some(i) => {
                p.nodes.remove(i);
            }
            None => return,
        }
    }
}

/// The straight edges of a flattened outline, as point pairs.
fn edges(bez: &BezPath, tolerance: f64) -> Vec<(Point, Point)> {
    let mut out = Vec::new();
    let mut start: Option<Point> = None;
    let mut last: Option<Point> = None;
    kurbo::flatten(bez.elements().iter().copied(), tolerance, |el| match el {
        PathEl::MoveTo(p) => {
            start = Some(p);
            last = Some(p);
        }
        PathEl::LineTo(p) => {
            if let Some(l) = last {
                out.push((l, p));
            }
            last = Some(p);
        }
        PathEl::ClosePath => {
            if let (Some(l), Some(s)) = (last, start) {
                if (l - s).hypot() > 1e-9 {
                    out.push((l, s));
                }
            }
            last = start;
        }
        _ => {}
    });
    out
}

/// A closed quad as a kurbo path, wound counter-clockwise.
fn quad(a: Point, b: Point, c: Point, d: Point) -> BezPath {
    let area = (b - a).cross(d - a) + (c - b).cross(d - b);
    let mut q = BezPath::new();
    let pts = if area >= 0.0 {
        [a, b, c, d]
    } else {
        [a, d, c, b]
    };
    q.move_to(pts[0]);
    for p in &pts[1..] {
        q.line_to(*p);
    }
    q.close_path();
    q
}

/// Extrude (Handbook 11.2.1): the outline swept `offset` units at `angle` degrees,
/// as one merged shape — the drawing, its shifted copy and the sides between them.
/// Unless `keep_original`, the drawing itself is then taken away, leaving the side
/// of the block ("Don't Subtract" in Glyphs turns that off).
pub fn extrude(layer: &mut Layer, angle: f64, offset: f64, keep_original: bool) -> bool {
    if !angle.is_finite() || !offset.is_finite() || offset.abs() < 1e-9 {
        return false;
    }
    let (bez, used) = closed_outline(layer);
    if used.is_empty() {
        return false;
    }
    let v = Vec2::from_angle(angle.to_radians()) * offset;
    let shifted = Affine::translate(v) * bez.clone();
    let mut sides = BezPath::new();
    for (a, b) in edges(&bez, 0.5) {
        if (b - a).cross(v).abs() > 1e-6 {
            sides.extend(quad(a, b, b + v, a + v).elements().iter().copied());
        }
    }
    let both = boolean(bez, shifted, BinaryOp::Union);
    let result = if sides.elements().is_empty() {
        both
    } else {
        boolean(both, sides, BinaryOp::Union)
    };
    let result = if keep_original {
        result
    } else {
        boolean(result, closed_outline(layer).0, BinaryOp::Difference)
    };
    replace_outline(layer, &used, &result, true);
    true
}

/// The most bars Hatch Outline draws in one layer; more would take too long.
pub const MAX_HATCH_BARS: usize = 4000;

/// Hatch Outline (Handbook 11.2.2): the drawing filled with parallel bars `thickness`
/// thick (at least 1 unit), one every `spacing` units, at `angle` degrees. A layer
/// that would need more than [`MAX_HATCH_BARS`] bars is left as it is.
pub fn hatch(layer: &mut Layer, angle: f64, spacing: f64, thickness: f64) -> bool {
    if !angle.is_finite()
        || !(spacing.is_finite() && thickness.is_finite())
        || thickness < 1.0
        || spacing <= thickness
    {
        return false;
    }
    let (bez, used) = closed_outline(layer);
    if used.is_empty() {
        return false;
    }
    let bb = bez.bounding_box();
    let centre = bb.center();
    let reach = (bb.width().hypot(bb.height())) / 2.0 + spacing;
    if (2.0 * reach / spacing).ceil() as usize > MAX_HATCH_BARS {
        return false;
    }
    // Bars along the x axis around the origin, then turned and moved over the drawing.
    let mut bars = BezPath::new();
    let mut y = -reach;
    while y < reach {
        let r = kurbo::Rect::new(-reach, y, reach, y + thickness);
        bars.extend(r.path_elements(TOLERANCE));
        y += spacing;
    }
    let place = Affine::translate(centre.to_vec2()) * Affine::rotate(angle.to_radians());
    let result = boolean(bez, place * bars, BinaryOp::Intersection);
    replace_outline(layer, &used, &result, false);
    true
}

/// A small deterministic random number generator (xorshift), so the preview and the
/// applied filter jiggle a glyph the same way.
struct Jitter(u64);

impl Jitter {
    fn next(&mut self) -> f64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        // In -1..1.
        (x >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
}

/// A seed for Roughen from a glyph name, so each glyph gets its own pattern.
pub fn seed_for(name: &str) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in name.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h | 1
}

/// Roughen (Handbook 11.2.4): each unlocked closed path redrawn as straight segments
/// about `segment` units long, every point moved at random by up to `h` across and `v`
/// up or down.
pub fn roughen(layer: &mut Layer, segment: f64, h: f64, v: f64, seed: u64) -> bool {
    if !(segment.is_finite() && h.is_finite() && v.is_finite())
        || segment < 1.0
        || h < 0.0
        || v < 0.0
    {
        return false;
    }
    let mut rng = Jitter(seed | 1);
    let mut changed = false;
    for s in &mut layer.shapes {
        let Shape::Path(p) = s else { continue };
        if !p.closed || p.locked || p.stroke.is_some() || p.mask {
            continue;
        }
        let Some(bez) = to_bez(p) else { continue };
        let mut nodes: Vec<Node> = Vec::new();
        for (a, b) in edges(&bez, 0.25) {
            let len = (b - a).hypot();
            let steps = (len / segment).ceil().max(1.0) as usize;
            for k in 0..steps {
                let q = a.lerp(b, k as f64 / steps as f64);
                nodes.push(Node::new(
                    (q.x + rng.next() * h).round(),
                    (q.y + rng.next() * v).round(),
                    NodeKind::Line,
                ));
            }
        }
        nodes.dedup_by(|x, y| x.x == y.x && x.y == y.y);
        if nodes.len() >= 3 {
            p.nodes = nodes;
            changed = true;
        }
    }
    changed
}

/// The band a round pen `2 * r` wide leaves along a path.
fn round_band(bez: &BezPath, r: f64) -> BezPath {
    kurbo::stroke(
        bez.elements().iter().copied(),
        &Stroke::new(2.0 * r)
            .with_join(Join::Round)
            .with_caps(Cap::Round),
        &StrokeOpts::default(),
        TOLERANCE,
    )
}

/// Rounded Font (Handbook 11.2.6): every corner rounded with `radius`, outer and
/// inner: the drawing shrunk and grown again with a round pen (rounding outer
/// corners), then grown and shrunk (rounding inner ones). Parts thinner than twice
/// the radius disappear, as with a real round pen.
pub fn rounded_font(layer: &mut Layer, radius: f64) -> bool {
    if !radius.is_finite() || radius < 0.5 {
        return false;
    }
    let (bez, used) = closed_outline(layer);
    if used.is_empty() {
        return false;
    }
    let shrink = |b: BezPath| {
        let band = round_band(&b, radius);
        boolean(b, band, BinaryOp::Difference)
    };
    let grow = |b: BezPath| {
        let band = round_band(&b, radius);
        boolean(b, band, BinaryOp::Union)
    };
    let opened = grow(shrink(bez));
    let result = shrink(grow(opened));
    replace_outline(layer, &used, &result, true);
    true
}

/// Transform Metrics (Handbook 11.2.7): the advance width scaled to `width_percent`
/// with the drawing kept centred in it, then `lsb` and `rsb` units added to the
/// sidebearings. Everything on the layer moves together.
pub fn transform_metrics(layer: &mut Layer, width_percent: f64, lsb: f64, rsb: f64) -> bool {
    if !(width_percent.is_finite() && lsb.is_finite() && rsb.is_finite()) || width_percent <= 0.0 {
        return false;
    }
    let old = layer.width;
    let scaled = old * width_percent / 100.0;
    let dx = (scaled - old) / 2.0 + lsb;
    let width = (scaled + lsb + rsb).round();
    if width < 0.0 {
        return false;
    }
    let dx = dx.round();
    if dx == 0.0 && width == old {
        return false;
    }
    crate::edit::translate_x(layer, dx);
    layer.width = width;
    true
}

/// Whether a layer's background has the same paths (node for node) and components
/// as its outline, so the two can be blended.
pub fn background_matches(layer: &Layer) -> bool {
    let Some(bg) = &layer.background else {
        return false;
    };
    if bg.shapes.len() != layer.shapes.len() || bg.shapes.is_empty() {
        return false;
    }
    layer
        .shapes
        .iter()
        .zip(&bg.shapes)
        .all(|(a, b)| match (a, b) {
            (Shape::Path(p), Shape::Path(q)) => {
                p.closed == q.closed
                    && p.nodes.len() == q.nodes.len()
                    && p.nodes
                        .iter()
                        .zip(&q.nodes)
                        .all(|(m, n)| m.on_curve() == n.on_curve())
            }
            (Shape::Component { base: x, .. }, Shape::Component { base: y, .. }) => x == y,
            _ => false,
        })
}

/// Interpolate with Background (Handbook 11.2.7): the outline moved `percent` of the
/// way towards a matching background (0 keeps it, 100 makes it the background).
/// Unlocked paths and components change; a background that doesn't match the outline
/// leaves the layer as it is.
pub fn interpolate_with_background(layer: &mut Layer, percent: f64) -> bool {
    if !percent.is_finite() || !background_matches(layer) {
        return false;
    }
    let t = percent / 100.0;
    let bg = layer.background.clone().expect("background checked");
    let mix = |a: f64, b: f64| (a + (b - a) * t).round();
    let mut changed = false;
    for (s, b) in layer.shapes.iter_mut().zip(&bg.shapes) {
        match (s, b) {
            (Shape::Path(p), Shape::Path(q)) if !p.locked => {
                for (m, n) in p.nodes.iter_mut().zip(&q.nodes) {
                    let (x, y) = (mix(m.x, n.x), mix(m.y, n.y));
                    changed |= x != m.x || y != m.y;
                    m.x = x;
                    m.y = y;
                }
            }
            (
                Shape::Component {
                    transform, locked, ..
                },
                Shape::Component { transform: bt, .. },
            ) if !*locked => {
                for (v, w) in transform.iter_mut().zip(bt) {
                    let next = *v + (w - *v) * t;
                    changed |= next != *v;
                    *v = next;
                }
            }
            _ => {}
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Background;

    fn rect(x: f64, y: f64, w: f64, h: f64) -> Path {
        Path {
            name: String::new(),
            closed: true,
            nodes: vec![
                Node::new(x, y, NodeKind::Line),
                Node::new(x + w, y, NodeKind::Line),
                Node::new(x + w, y + h, NodeKind::Line),
                Node::new(x, y + h, NodeKind::Line),
            ],
            locked: false,
            stroke: None,
            mask: false,
        }
    }

    fn layer_with(paths: Vec<Path>) -> Layer {
        let mut l = Layer::new("m01", 500.0);
        l.shapes = paths.into_iter().map(Shape::Path).collect();
        l
    }

    fn paths(l: &Layer) -> Vec<&Path> {
        l.shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some(p),
                _ => None,
            })
            .collect()
    }

    fn area(p: &Path) -> f64 {
        to_bez(p).unwrap().area().abs()
    }

    #[test]
    fn extruding_a_square_gives_a_hexagon() {
        let mut l = layer_with(vec![rect(0.0, 0.0, 100.0, 100.0)]);
        let mut side = l.clone();
        assert!(extrude(&mut side, 45.0, 30.0, false));
        assert_ne!(side.shapes, l.shapes);
        let whole = side.clone();
        assert!(extrude(&mut l, 45.0, 30.0, true));
        assert_ne!(whole.shapes, l.shapes);
        let ps = paths(&l);
        assert_eq!(ps.len(), 1);
        assert_eq!(ps[0].nodes.len(), 6, "{:?}", ps[0].nodes);
        // Square plus its sweep: 100² + 2 · 100 · 30·sin45 ≈ 14243 (the shift is
        // rounded to whole units, 21 each way, giving 14200).
        assert!((area(ps[0]) - 14243.0).abs() < 60.0, "{}", area(ps[0]));
    }

    #[test]
    fn hatching_leaves_bars_inside_the_outline() {
        let mut l = layer_with(vec![rect(0.0, 0.0, 100.0, 100.0)]);
        assert!(hatch(&mut l, 0.0, 20.0, 10.0));
        let ps = paths(&l);
        assert!(ps.len() >= 4, "{}", ps.len());
        let total: f64 = ps.iter().map(|p| area(p)).sum();
        // About half the square.
        assert!((total - 5000.0).abs() < 1100.0, "{total}");
        for p in ps {
            for n in &p.nodes {
                assert!((-0.5..=100.5).contains(&n.x) && (-0.5..=100.5).contains(&n.y));
            }
        }
        assert!(!hatch(
            &mut layer_with(vec![rect(0.0, 0.0, 10.0, 10.0)]),
            0.0,
            5.0,
            5.0
        ));
        // Bars thinner than a unit, or too many of them, are refused quickly.
        assert!(!hatch(
            &mut layer_with(vec![rect(0.0, 0.0, 10.0, 10.0)]),
            0.0,
            0.5,
            0.2
        ));
        let mut big = layer_with(vec![rect(0.0, 0.0, 9000.0, 9000.0)]);
        let before = big.clone();
        assert!(!hatch(&mut big, 0.0, 1.5, 1.0));
        assert_eq!(big, before);
    }

    #[test]
    fn roughen_is_repeatable_and_stays_near_the_outline() {
        let base = layer_with(vec![rect(0.0, 0.0, 200.0, 100.0)]);
        let (mut a, mut b) = (base.clone(), base.clone());
        assert!(roughen(&mut a, 20.0, 5.0, 5.0, seed_for("H")));
        roughen(&mut b, 20.0, 5.0, 5.0, seed_for("H"));
        assert_eq!(a, b);
        let p = paths(&a)[0];
        assert!(p.nodes.len() >= 25, "{}", p.nodes.len());
        assert!(p
            .nodes
            .iter()
            .all(|n| (-6.0..=206.0).contains(&n.x) && (-6.0..=106.0).contains(&n.y)));
        let mut c = base.clone();
        roughen(&mut c, 20.0, 5.0, 5.0, seed_for("O"));
        assert_ne!(a, c);
    }

    #[test]
    fn rounded_font_rounds_every_corner() {
        let mut l = layer_with(vec![rect(0.0, 0.0, 200.0, 200.0)]);
        assert!(rounded_font(&mut l, 20.0));
        let p = paths(&l)[0];
        assert!(p.nodes.iter().any(|n| n.kind == NodeKind::OffCurve));
        // No node is left at a sharp corner of the square.
        for (x, y) in [(0.0, 0.0), (200.0, 0.0), (200.0, 200.0), (0.0, 200.0)] {
            assert!(
                !p.nodes.iter().any(|n| n.x == x && n.y == y),
                "corner {x},{y}"
            );
        }
        // Rounding four corners of radius 20 removes 4 · (1 − π/4) · 20² ≈ 343.
        assert!((area(p) - (40000.0 - 343.0)).abs() < 40.0, "{}", area(p));
    }

    #[test]
    fn transform_metrics_scales_the_width_and_keeps_the_drawing_centred() {
        let mut l = layer_with(vec![rect(100.0, 0.0, 300.0, 100.0)]);
        assert!(transform_metrics(&mut l, 110.0, 0.0, 0.0));
        assert_eq!(l.width, 550.0);
        assert_eq!(paths(&l)[0].nodes[0].x, 125.0);
        assert!(transform_metrics(&mut l, 100.0, 10.0, -5.0));
        assert_eq!(l.width, 555.0);
        assert_eq!(paths(&l)[0].nodes[0].x, 135.0);
        assert!(!transform_metrics(&mut l, 100.0, 0.0, 0.0));
    }

    #[test]
    fn interpolating_with_a_matching_background() {
        let mut l = layer_with(vec![rect(0.0, 0.0, 100.0, 100.0)]);
        l.background = Some(Background {
            shapes: vec![Shape::Path(rect(0.0, 0.0, 200.0, 100.0))],
            anchors: Vec::new(),
        });
        assert!(background_matches(&l));
        assert!(interpolate_with_background(&mut l, 50.0));
        assert_eq!(paths(&l)[0].nodes[1].x, 150.0);
        // A background that doesn't match leaves the layer alone.
        let mut m = layer_with(vec![rect(0.0, 0.0, 100.0, 100.0)]);
        m.background = Some(Background {
            shapes: vec![
                Shape::Path(rect(0.0, 0.0, 10.0, 10.0)),
                Shape::Path(rect(0.0, 0.0, 5.0, 5.0)),
            ],
            anchors: Vec::new(),
        });
        assert!(!interpolate_with_background(&mut m, 50.0));
    }

    #[test]
    fn locked_and_open_paths_are_left_alone() {
        let mut locked = rect(0.0, 0.0, 100.0, 100.0);
        locked.locked = true;
        let mut l = layer_with(vec![locked.clone()]);
        assert!(!extrude(&mut l, 45.0, 30.0, true));
        assert!(!rounded_font(&mut l, 10.0));
        assert_eq!(paths(&l)[0], &locked);
    }

    #[test]
    fn rounding_the_font_keeps_shape_names() {
        let mut stem = rect(0.0, 0.0, 100.0, 700.0);
        stem.name = "Stem".into();
        let mut bar = rect(300.0, 0.0, 200.0, 100.0);
        bar.name = "Crossbar".into();
        let mut l = layer_with(vec![stem, bar]);
        assert!(rounded_font(&mut l, 20.0));
        let mut named: Vec<(String, bool)> = l
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some((p.name.clone(), p.nodes.iter().all(|n| n.x < 200.0))),
                _ => None,
            })
            .collect();
        named.sort();
        assert_eq!(
            named,
            [("Crossbar".to_string(), false), ("Stem".to_string(), true)]
        );
    }

    #[test]
    fn a_merged_shapes_name_does_not_move_to_another_contour() {
        let mut stem = rect(0.0, 0.0, 100.0, 700.0);
        stem.name = "Stem".into();
        let mut arm = rect(50.0, 0.0, 100.0, 700.0);
        arm.name = "Arm".into();
        let mut l = layer_with(vec![stem, arm, rect(600.0, 0.0, 100.0, 100.0)]);
        assert!(rounded_font(&mut l, 10.0));
        let named: Vec<String> = l
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) if !p.name.is_empty() => Some(p.name.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(named, ["Stem"]);
    }
}
