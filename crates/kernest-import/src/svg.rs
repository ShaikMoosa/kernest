//! Importing outlines from SVG: a file per glyph, or SVG text pasted from a vector
//! editor (Figma "Copy as SVG", Illustrator).
//!
//! SVG is parsed with `usvg` and its filled paths become Kernest contours. SVG space
//! is y-down; font space is y-up, so the y axis is flipped. The placement choice sets
//! the scale and offset applied on top of that flip:
//!
//! - [`Placement::FitCapHeight`] scales the outline so its height matches the master's
//!   cap height and sits its bottom-left on the baseline at the origin.
//! - [`Placement::KeepSizeAtOrigin`] keeps the SVG's size (one SVG unit = one font
//!   unit) and moves its bottom-left to the origin.
//! - [`Placement::KeepAsIs`] keeps the SVG's own coordinates, flipped only.
//! - [`Placement::Pasted`] keeps the size and sits the bottom on the baseline.
//!
//! Strokes, text and images can't become outlines here; they are left out and listed
//! in the returned warnings.

use kernest_core::{Node, NodeKind, Path as KPath, Shape};
use usvg::tiny_skia_path::{PathSegment, Point};

/// Where imported SVG outlines land in font space.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placement {
    FitCapHeight,
    KeepSizeAtOrigin,
    KeepAsIs,
    /// Plain paste: another app's SVG starts at its top-left corner, which would put
    /// it below the baseline, so its bottom goes on the baseline. Kernest's own SVG
    /// goes back where it was.
    Pasted,
}

impl Placement {
    /// Parses the placement name sent by the frontend.
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "fit-cap-height" => Some(Self::FitCapHeight),
            "keep-size" => Some(Self::KeepSizeAtOrigin),
            "keep-as-is" => Some(Self::KeepAsIs),
            _ => None,
        }
    }
}

/// One segment of an SVG contour: its off-curve controls, end point and kind, in
/// SVG canvas coordinates (y-down).
#[derive(Clone)]
struct Seg {
    offs: Vec<Point>,
    end: Point,
    kind: NodeKind,
}

/// A whole contour: its start point and the segments leaving it, in order.
struct Contour {
    start: Point,
    segs: Vec<Seg>,
}

/// The combined tight bounds of the filled paths, as `[left, top, right, bottom]`.
type Bounds = [f32; 4];

/// Parses SVG text into Kernest outlines placed in font units.
///
/// `cap_height` is the target master's cap height, used by [`Placement::FitCapHeight`].
/// Returns the shapes plus warnings about anything that couldn't be brought over.
pub fn svg_shapes(
    svg: &str,
    placement: Placement,
    cap_height: f64,
) -> Result<(Vec<Shape>, Vec<String>), String> {
    shapes(svg, placement, cap_height, false)
}

/// [`svg_shapes`]; with `keep_strokes`, stroked-only paths become stroked paths.
pub(crate) fn shapes(
    svg: &str,
    placement: Placement,
    cap_height: f64,
    keep_strokes: bool,
) -> Result<(Vec<Shape>, Vec<String>), String> {
    let tree = usvg::Tree::from_str(svg, &usvg::Options::default())
        .map_err(|e| format!("the SVG couldn't be read: {e}"))?;

    let mut contours: Vec<Contour> = Vec::new();
    let mut bounds: Option<Bounds> = None;
    let mut stroked = 0usize;
    let text = text_elements(svg);
    let mut images = 0usize;
    let mut even_odd = false;
    let mut strokes: Vec<(Contour, f64, bool)> = Vec::new();
    walk(
        tree.root(),
        &mut contours,
        &mut bounds,
        &mut stroked,
        &mut images,
        &mut even_odd,
        keep_strokes.then_some(&mut strokes),
    );

    let Some(b) = bounds else {
        return Err("the SVG has no filled outlines to import.".into());
    };
    let mut warnings = Vec::new();
    if stroked > 0 {
        warnings.push(format!(
            "{stroked} stroked path{} left out; convert strokes to outlines in your vector editor first.",
            crate::plural(stroked)
        ));
    }
    if text > 0 {
        warnings
            .push("Text was left out; convert it to outlines in your vector editor first.".into());
    }
    if images > 0 {
        warnings.push("Images were left out; only vector outlines can be imported.".into());
    }

    let (s, dx, mut dy) = placement_transform(placement, b, cap_height, &mut warnings);
    match placement {
        Placement::KeepAsIs => dy += own_offset(svg),
        Placement::Pasted if svg.contains(OWN_MARK) => dy = own_offset(svg),
        _ => {}
    }
    let mut shapes: Vec<Shape> = Vec::new();
    for c in &contours {
        if let Some(path) = contour_path(c, s, dx, dy) {
            shapes.push(Shape::Path(path));
        }
    }
    for (c, width, closed) in &strokes {
        if let Some(path) = stroke_path(c, *closed, width * s, s, dx, dy) {
            shapes.push(Shape::Path(path));
        }
    }
    if shapes.is_empty() {
        return Err("the SVG has no filled outlines to import.".into());
    }
    // Fonts fill by winding, so an even-odd compound path (Illustrator's usual kind)
    // would lose its counters where they run the same way as the outline: put the
    // directions right (SMO-79).
    if even_odd {
        let mut layer = kernest_core::Layer::new("svg", 0.0);
        layer.shapes = shapes;
        kernest_core::pathops::correct_direction(&mut layer);
        shapes = layer.shapes;
    }
    Ok((shapes, warnings))
}

/// Marks SVG that Kernest wrote, whose coordinates are font units.
const OWN_MARK: &str = "data-kernest=\"outline\"";

/// One layer's outline as SVG (Copy as SVG). `d` is in font units (y up); the view box
/// runs from the ascender down to the descender.
pub fn outline_svg(width: f64, top: f64, bottom: f64, d: &str) -> String {
    // A zero-width SVG (combining marks) can't be read back.
    let w = width.max(1.0);
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" {OWN_MARK} width=\"{w}\" height=\"{h}\" viewBox=\"0 {y} {w} {h}\"><path transform=\"scale(1 -1)\" d=\"{d}\"/></svg>",
        h = top - bottom,
        y = -top,
    )
}

/// usvg moves the view box's corner to the canvas origin. In Kernest's own SVG that
/// corner is at the ascender, so pasting it back has to add the move again.
fn own_offset(svg: &str) -> f64 {
    let Some(head) = svg.find("<svg").and_then(|i| svg[i..].split('>').next()) else {
        return 0.0;
    };
    if !head.contains(OWN_MARK) {
        return 0.0;
    }
    head.split_once("viewBox=\"")
        .and_then(|(_, rest)| rest.split_whitespace().nth(1))
        .and_then(|y| y.parse::<f64>().ok())
        .map_or(0.0, |y| -y)
}

/// The scale and offset mapping SVG canvas coordinates to font space:
/// `font_x = s*x + dx`, `font_y = -s*y + dy`.
fn placement_transform(
    placement: Placement,
    b: Bounds,
    cap_height: f64,
    warnings: &mut Vec<String>,
) -> (f64, f64, f64) {
    let (l, t, bo) = (b[0] as f64, b[1] as f64, b[3] as f64);
    match placement {
        Placement::KeepAsIs => (1.0, 0.0, 0.0),
        Placement::KeepSizeAtOrigin => (1.0, -l, bo),
        Placement::Pasted => (1.0, 0.0, bo),
        Placement::FitCapHeight => {
            let h = bo - t;
            let cap = if cap_height > 0.0 { cap_height } else { 700.0 };
            if h <= 1e-6 {
                warnings.push(
                    "The SVG has no height, so its size was kept instead of fitting the cap height."
                        .into(),
                );
                return (1.0, -l, bo);
            }
            let s = cap / h;
            (s, -s * l, s * bo)
        }
    }
}

/// Counts `<text>` elements in the SVG source, skipping comments. usvg is given no
/// fonts, so it drops text while parsing and the tree never shows it; the source is
/// the only place left to notice it was there.
fn text_elements(svg: &str) -> usize {
    let b = svg.as_bytes();
    let mut i = 0;
    let mut n = 0;
    while i < b.len() {
        if b[i..].starts_with(b"<!--") {
            match svg[i + 4..].find("-->") {
                Some(end) => {
                    i += 4 + end + 3;
                    continue;
                }
                None => break,
            }
        }
        if b[i..].starts_with(b"<text")
            && b.get(i + 5)
                .is_some_and(|c| c.is_ascii_whitespace() || *c == b'>' || *c == b'/')
        {
            n += 1;
        }
        i += 1;
    }
    n
}

/// Collects filled paths from a usvg group, recursing into sub-groups.
fn walk(
    group: &usvg::Group,
    contours: &mut Vec<Contour>,
    bounds: &mut Option<Bounds>,
    stroked: &mut usize,
    images: &mut usize,
    even_odd: &mut bool,
    mut strokes: Option<&mut Vec<(Contour, f64, bool)>>,
) {
    for node in group.children() {
        match node {
            usvg::Node::Group(g) => walk(
                g,
                contours,
                bounds,
                stroked,
                images,
                even_odd,
                strokes.as_deref_mut(),
            ),
            usvg::Node::Path(p) => {
                let pen = match p.fill() {
                    Some(fill) => {
                        *even_odd |= fill.rule() == usvg::FillRule::EvenOdd;
                        None
                    }
                    None => match (p.stroke(), strokes.is_some()) {
                        (Some(st), true) => Some(f64::from(st.width().get())),
                        (Some(_), false) => {
                            *stroked += 1;
                            continue;
                        }
                        _ => continue,
                    },
                };
                if let Some(bb) = p.abs_bounding_box() {
                    let e = [bb.left(), bb.top(), bb.right(), bb.bottom()];
                    *bounds = Some(match *bounds {
                        Some(a) => [
                            a[0].min(e[0]),
                            a[1].min(e[1]),
                            a[2].max(e[2]),
                            a[3].max(e[3]),
                        ],
                        None => e,
                    });
                }
                let t = p.abs_transform();
                let mut current: Option<Contour> = None;
                let mut found: Vec<(Contour, bool)> = Vec::new();
                for seg in p.data().segments() {
                    match seg {
                        PathSegment::MoveTo(pt) => {
                            if let Some(c) = current.take() {
                                found.push((c, false));
                            }
                            current = Some(Contour {
                                start: map(t, pt),
                                segs: Vec::new(),
                            });
                        }
                        PathSegment::LineTo(pt) => {
                            push_seg(&mut current, &[], map(t, pt), NodeKind::Line)
                        }
                        PathSegment::QuadTo(c0, pt) => {
                            push_seg(&mut current, &[map(t, c0)], map(t, pt), NodeKind::QCurve)
                        }
                        PathSegment::CubicTo(c0, c1, pt) => push_seg(
                            &mut current,
                            &[map(t, c0), map(t, c1)],
                            map(t, pt),
                            NodeKind::Curve,
                        ),
                        PathSegment::Close => {
                            if let Some(c) = current.take() {
                                found.push((c, true));
                            }
                        }
                    }
                }
                if let Some(c) = current.take() {
                    found.push((c, false));
                }
                match (pen, strokes.as_deref_mut()) {
                    (Some(width), Some(list)) => {
                        let scale = f64::from((t.sx * t.sy - t.kx * t.ky).abs().sqrt());
                        list.extend(
                            found
                                .into_iter()
                                .map(|(c, closed)| (c, width * scale, closed)),
                        );
                    }
                    _ => contours.extend(found.into_iter().map(|(c, _)| c)),
                }
            }
            usvg::Node::Text(_) => {}
            usvg::Node::Image(_) => *images += 1,
        }
    }
}

fn map(t: usvg::Transform, p: Point) -> Point {
    let mut p = p;
    t.map_point(&mut p);
    p
}

fn push_seg(current: &mut Option<Contour>, offs: &[Point], end: Point, kind: NodeKind) {
    if let Some(c) = current {
        c.segs.push(Seg {
            offs: offs.to_vec(),
            end,
            kind,
        });
    }
}

/// Builds a closed Kernest contour from an SVG contour, applying the placement
/// transform. The start node's kind describes the segment closing back into it, and
/// smooth flags are set where the handles on either side of a node are collinear.
fn contour_path(c: &Contour, s: f64, dx: f64, dy: f64) -> Option<KPath> {
    let fx = |p: Point| s * p.x as f64 + dx;
    let fy = |p: Point| -s * p.y as f64 + dy;

    // The closing segment is the last one if it returns to the start; otherwise the
    // contour is closed with a straight line back to the start.
    let mut segs = c.segs.clone();
    let (closing_offs, closing_kind) = match segs.last() {
        Some(last) if near(last.end, c.start) => {
            let last = segs.pop().unwrap();
            (last.offs, last.kind)
        }
        _ => (Vec::new(), NodeKind::Line),
    };

    let mut nodes = vec![Node::new(fx(c.start), fy(c.start), closing_kind)];
    for seg in &segs {
        for o in &seg.offs {
            nodes.push(Node::new(fx(*o), fy(*o), NodeKind::OffCurve));
        }
        nodes.push(Node::new(fx(seg.end), fy(seg.end), seg.kind));
    }
    for o in &closing_offs {
        nodes.push(Node::new(fx(*o), fy(*o), NodeKind::OffCurve));
    }

    // A contour has to enclose something: at least two nodes, and not all on one
    // line (a filled <line>, say, which would be an outline with no inside).
    let twice_area: f64 = nodes
        .iter()
        .zip(nodes.iter().cycle().skip(1))
        .map(|(a, b)| a.x * b.y - b.x * a.y)
        .sum();
    if nodes.len() < 2 || twice_area.abs() < 1e-9 {
        return None;
    }
    set_smooth(&mut nodes);
    Some(KPath {
        name: String::new(),
        locked: false,
        stroke: None,
        mask: false,
        closed: true,
        nodes,
    })
}

/// A path drawn with a pen: open unless the source closed it.
fn stroke_path(c: &Contour, closed: bool, width: f64, s: f64, dx: f64, dy: f64) -> Option<KPath> {
    let at = |p: Point, kind: NodeKind| Node::new(s * p.x as f64 + dx, -s * p.y as f64 + dy, kind);
    let mut segs = c.segs.clone();
    // An open path starts with a line node; a closed one with its closing segment.
    let mut first = NodeKind::Line;
    let mut closing = Vec::new();
    if closed && segs.last().is_some_and(|l| near(l.end, c.start)) {
        if let Some(last) = segs.pop() {
            first = last.kind;
            closing = last.offs;
        }
    }
    let mut nodes = vec![at(c.start, first)];
    for seg in &segs {
        nodes.extend(seg.offs.iter().map(|&o| at(o, NodeKind::OffCurve)));
        nodes.push(at(seg.end, seg.kind));
    }
    nodes.extend(closing.into_iter().map(|o| at(o, NodeKind::OffCurve)));
    if nodes.len() < 2 {
        return None;
    }
    set_smooth(&mut nodes);
    Some(KPath {
        name: String::new(),
        locked: false,
        stroke: Some(kernest_core::stroke::PathStroke {
            width,
            ..Default::default()
        }),
        mask: false,
        closed,
        nodes,
    })
}

fn near(a: Point, b: Point) -> bool {
    (a.x - b.x).abs() < 1e-3 && (a.y - b.y).abs() < 1e-3
}

/// Marks an on-curve node smooth when its incoming and outgoing handles lie on one
/// straight line through it, with the node between them.
fn set_smooth(nodes: &mut [Node]) {
    let n = nodes.len();
    for i in 0..n {
        if !nodes[i].on_curve() {
            continue;
        }
        let prev = nodes[(i + n - 1) % n];
        let next = nodes[(i + 1) % n];
        if prev.on_curve() || next.on_curve() {
            continue;
        }
        let (ax, ay) = (nodes[i].x - prev.x, nodes[i].y - prev.y);
        let (bx, by) = (next.x - nodes[i].x, next.y - nodes[i].y);
        let cross = ax * by - ay * bx;
        let dot = ax * bx + ay * by;
        let scale = (ax * ax + ay * ay).sqrt() * (bx * bx + by * by).sqrt();
        if scale > 1e-9 && cross.abs() < 1e-6 * scale && dot > 0.0 {
            nodes[i].smooth = true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::{geometry, Font, Layer};

    #[test]
    fn kernests_own_svg_pastes_back_where_it_was() {
        let d = "M 50 -20 L 150 -20 L 150 700 L 50 700 Z";
        for (width, placement) in [
            (300.0, Placement::KeepAsIs),
            (0.0, Placement::KeepAsIs),
            (300.0, Placement::Pasted),
        ] {
            let text = outline_svg(width, 800.0, -200.0, d);
            let (shapes, _) = svg_shapes(&text, placement, 700.0).unwrap();
            let Shape::Path(p) = &shapes[0] else {
                panic!("a path");
            };
            let ys: Vec<f64> = p.nodes.iter().map(|n| n.y).collect();
            let xs: Vec<f64> = p.nodes.iter().map(|n| n.x).collect();
            assert!(ys.contains(&-20.0) && ys.contains(&700.0), "{ys:?}");
            assert!(xs.contains(&50.0) && xs.contains(&150.0), "{xs:?}");
        }
    }

    fn bounds_of(shapes: Vec<Shape>) -> geometry::Rect {
        let f = Font::new("Test", Vec::<u32>::new());
        let mut l = Layer::new("m01", 1000.0);
        l.shapes = shapes;
        geometry::bounds(&f, &l).unwrap()
    }

    // A 100x200 rectangle in SVG space (y-down), top-left at (10, 20).
    const RECT: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
        <path d="M10 20 H110 V220 H10 Z" fill="#000"/>
    </svg>"##;

    #[test]
    fn fit_cap_height_scales_to_cap_and_sits_on_baseline() {
        let (shapes, w) = svg_shapes(RECT, Placement::FitCapHeight, 700.0).unwrap();
        assert!(w.is_empty(), "{w:?}");
        let b = bounds_of(shapes);
        // Height 200 scaled to 700 (x3.5); width 100 -> 350; bottom-left at origin.
        assert!(b.min_x.abs() < 0.01, "{b:?}");
        assert!(b.min_y.abs() < 0.01, "{b:?}");
        assert!((b.max_y - 700.0).abs() < 0.01, "{b:?}");
        assert!((b.max_x - 350.0).abs() < 0.01, "{b:?}");
    }

    #[test]
    fn keep_size_at_origin_preserves_size() {
        let (shapes, _) = svg_shapes(RECT, Placement::KeepSizeAtOrigin, 700.0).unwrap();
        let b = bounds_of(shapes);
        assert!(b.min_x.abs() < 0.01 && b.min_y.abs() < 0.01, "{b:?}");
        assert!((b.max_x - 100.0).abs() < 0.01, "{b:?}");
        assert!((b.max_y - 200.0).abs() < 0.01, "{b:?}");
    }

    #[test]
    fn pasted_svg_sits_on_the_baseline() {
        let (shapes, _) = svg_shapes(RECT, Placement::Pasted, 700.0).unwrap();
        let b = bounds_of(shapes);
        // x and size stay; the bottom edge goes to the baseline.
        assert!((b.min_x - 10.0).abs() < 0.01, "{b:?}");
        assert!(b.min_y.abs() < 0.01, "{b:?}");
        assert!((b.max_y - 200.0).abs() < 0.01, "{b:?}");
    }

    #[test]
    fn keep_as_is_flips_only() {
        let (shapes, _) = svg_shapes(RECT, Placement::KeepAsIs, 700.0).unwrap();
        let b = bounds_of(shapes);
        // SVG x stays; y is negated: top 20 -> -20, bottom 220 -> -220.
        assert!((b.min_x - 10.0).abs() < 0.01, "{b:?}");
        assert!((b.max_x - 110.0).abs() < 0.01, "{b:?}");
        assert!((b.min_y + 220.0).abs() < 0.01, "{b:?}");
        assert!((b.max_y + 20.0).abs() < 0.01, "{b:?}");
    }

    #[test]
    fn cubic_contour_keeps_curve_nodes() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
            <path d="M50 0 C77 0 100 22 100 50 C100 77 77 100 50 100 C22 100 0 77 0 50 C0 22 22 0 50 0 Z" fill="#000"/>
        </svg>"##;
        let (shapes, _) = svg_shapes(svg, Placement::KeepSizeAtOrigin, 700.0).unwrap();
        assert_eq!(shapes.len(), 1);
        let Shape::Path(p) = &shapes[0] else {
            panic!("path")
        };
        assert!(p.closed);
        // Four on-curve nodes, each a curve, with two off-curves between them.
        let on: Vec<_> = p.nodes.iter().filter(|n| n.on_curve()).collect();
        assert_eq!(on.len(), 4);
        assert!(on.iter().all(|n| n.kind == NodeKind::Curve));
        assert_eq!(p.nodes.iter().filter(|n| !n.on_curve()).count(), 8);
        // A circle's cardinal points are smooth.
        assert!(on.iter().all(|n| n.smooth));
    }

    #[test]
    fn quadratic_contour_keeps_qcurve_nodes() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
            <path d="M0 0 Q50 100 100 0 Z" fill="#000"/>
        </svg>"##;
        let (shapes, _) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
        let Shape::Path(p) = &shapes[0] else {
            panic!("path")
        };
        assert!(p.nodes.iter().any(|n| n.kind == NodeKind::QCurve));
        assert!(p.nodes.iter().any(|n| n.kind == NodeKind::OffCurve));
    }

    #[test]
    fn stroke_only_paths_are_left_out_with_a_warning() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
            <path d="M10 10 H90" stroke="#000" fill="none"/>
            <path d="M0 0 H50 V50 H0 Z" fill="#000"/>
        </svg>"##;
        let (shapes, w) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
        assert_eq!(shapes.len(), 1);
        assert!(w.iter().any(|x| x.contains("stroked")), "{w:?}");
    }

    #[test]
    fn text_is_left_out_with_a_warning() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
            <text x="0" y="50">Hi</text>
            <path d="M0 0 H50 V50 H0 Z" fill="#000"/>
        </svg>"##;
        let (shapes, w) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
        assert_eq!(shapes.len(), 1);
        assert!(w.iter().any(|x| x.contains("Text was left out")), "{w:?}");
    }

    #[test]
    fn text_in_a_comment_does_not_warn() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
            <!-- <text x="0" y="50">Hi</text> -->
            <path d="M0 0 H50 V50 H0 Z" fill="#000"/>
        </svg>"##;
        let (_, w) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
        assert!(w.is_empty(), "{w:?}");
    }

    #[test]
    fn empty_svg_is_an_error() {
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>"##;
        assert!(svg_shapes(svg, Placement::KeepAsIs, 700.0).is_err());
    }

    #[test]
    fn a_flat_svg_has_nothing_to_fill() {
        // A path with no height encloses nothing (SMO-79): refused, not pasted as an
        // outline with no inside.
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
            <path d="M0 50 H100 V50 Z" fill="#000"/>
        </svg>"##;
        let err = svg_shapes(svg, Placement::FitCapHeight, 700.0).unwrap_err();
        assert!(err.contains("no filled outlines"), "{err}");
    }
}
