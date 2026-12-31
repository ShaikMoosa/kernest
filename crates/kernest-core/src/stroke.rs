//! Strokes: paths drawn with a pen instead of filled, as on screen S28.
//!
//! A stroked path keeps its centre line editable; [`expand`] turns it into filled
//! outlines (on export, or with Expand Outline). The outline's structure depends
//! only on the path and the stroke settings, never on the width: each segment (cut
//! at the pen points on it) gives one curve (or line) on each side, joins and caps have fixed shapes, and nothing
//! is merged. Masters whose paths are compatible therefore expand to compatible
//! outlines, so strokes work in variable fonts. Overlaps at inner corners are left
//! in place; export removes them from static fonts, and variable fonts allow them.

use std::collections::BTreeMap;
use std::ops::Range;

use kurbo::{
    BezPath, CubicBez, CurveFitSample, ParamCurve, ParamCurveArclen, ParamCurveDeriv,
    ParamCurveFit, PathSeg, Point, Shape as _, Vec2,
};
use serde::{Deserialize, Serialize};

use crate::model::{Layer, Path, Shape};
use crate::overlap::{from_bez, to_bez};

/// How a stroked path is drawn.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathStroke {
    /// Pen width in font units: how thick upright strokes are.
    pub width: f64,
    /// Pen height: how thick level strokes are. `None` is the same as the width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    /// Where the path sits in the stroke: -100 on its left edge, 0 in the middle,
    /// 100 on its right edge (left and right as the path runs).
    #[serde(default)]
    pub position: f64,
    #[serde(default)]
    pub join: StrokeJoin,
    #[serde(default)]
    pub start_cap: StrokeCap,
    #[serde(default)]
    pub end_cap: StrokeCap,
    /// A closed path is also filled inside.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub fill: bool,
    /// Pen points as files before format 44 have them: a width at some on-curve
    /// nodes, every other node keeping the stroke's width. Read through
    /// [`PathStroke::pen_points`]; editing a pen point turns them into `points`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub widths: BTreeMap<usize, f64>,
    /// Pen points, on nodes or anywhere between them, in path order. The pen
    /// changes from one to the next; an open path's ends without a pen point of
    /// their own keep the stroke's settings.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub points: Vec<PenPoint>,
    /// A brush glyph (by convention named `_brush.something`) drawn along the path
    /// instead of a pen: its outline is stretched from its `start` anchor to its
    /// `end` anchor and bent to follow the path (S59).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brush: Option<String>,
}

/// The pen at one place on a stroked path. What it leaves out is the stroke's own.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PenPoint {
    /// The place, counted in on-curve nodes: 2 is the third node, 2.5 halfway
    /// along the segment that leaves it.
    pub at: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    /// The pen turned counter-clockwise, in degrees.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
    /// As [`PathStroke::position`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<f64>,
    /// How the pen changes on the way into this point and out of it: 0 evenly,
    /// towards -1 the change stays close to the point, towards 2 the point's own
    /// pen is held far along the segment.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub progression_in: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub progression_out: Option<f64>,
}

impl PenPoint {
    /// The segment a point is on and whether it is between two nodes; the
    /// outline has one more piece for each point that is.
    pub(crate) fn place(&self) -> (usize, bool) {
        (self.at.floor() as usize, self.at.fract() != 0.0)
    }

    /// Whether the point bends straight segments (they become curves).
    fn shapes(&self) -> bool {
        self.angle.is_some()
            || self.position.is_some()
            || self.progression_in.is_some()
            || self.progression_out.is_some()
    }
}

impl Default for PathStroke {
    fn default() -> Self {
        Self {
            width: 40.0,
            height: None,
            position: 0.0,
            join: StrokeJoin::Round,
            start_cap: StrokeCap::Butt,
            end_cap: StrokeCap::Butt,
            fill: false,
            widths: BTreeMap::new(),
            points: Vec::new(),
            brush: None,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StrokeJoin {
    Miter,
    #[default]
    Round,
    Bevel,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StrokeCap {
    /// Cut square at the end point.
    #[default]
    Butt,
    Round,
    /// Cut square half the width beyond the end point.
    Square,
    /// Round, with the tip at the end point.
    RoundInset,
    /// Cut level or upright through the end point, whichever is nearer a square cut.
    Align,
    /// Cut level (along the x axis) through the end point.
    AlignX,
    /// Cut upright (along the y axis) through the end point.
    AlignY,
}

impl PathStroke {
    /// Checks the values a user can type.
    pub fn check(&self) -> Result<(), String> {
        let ok = |w: f64| w.is_finite() && w > 0.0 && w <= 10_000.0;
        let pos = |p: f64| p.is_finite() && p.abs() <= 100.0;
        let sizes = [Some(self.width), self.height]
            .into_iter()
            .chain(self.widths.values().map(|w| Some(*w)))
            .chain(self.points.iter().flat_map(|p| [p.width, p.height]));
        if sizes.flatten().any(|w| !ok(w)) {
            return Err("A stroke width must be a number above 0.".into());
        }
        if !pos(self.position)
            || self
                .points
                .iter()
                .filter_map(|p| p.position)
                .any(|p| !pos(p))
        {
            return Err("The stroke position must be between -100 and 100.".into());
        }
        for p in &self.points {
            if !p.at.is_finite() || p.at < 0.0 || p.angle.is_some_and(|a| !a.is_finite()) {
                return Err("A pen point must be on the path.".into());
            }
            let bad = |v: f64| !(-1.0..=2.0).contains(&v);
            if [p.progression_in, p.progression_out]
                .into_iter()
                .flatten()
                .any(bad)
            {
                return Err("The progression must be between -1 and 2.".into());
            }
        }
        if self.brush.as_deref().is_some_and(|b| b.trim().is_empty()) {
            return Err("Choose a brush glyph.".into());
        }
        Ok(())
    }

    /// The pen points of a path with `nodes` on-curve nodes: `points`, or the
    /// older node widths as a point on every node.
    pub fn pen_points(&self, nodes: usize) -> Vec<PenPoint> {
        if !self.points.is_empty() || self.widths.is_empty() {
            return self.points.clone();
        }
        (0..nodes)
            .map(|i| PenPoint {
                at: i as f64,
                width: Some(self.widths.get(&i).copied().unwrap_or(self.width)),
                ..Default::default()
            })
            .collect()
    }

    /// Whether pen points bend straight segments into curves.
    pub(crate) fn shaped(&self) -> bool {
        self.points.iter().any(PenPoint::shapes)
    }
}

/// A miter longer than this many stroke widths is cut short (at the limit).
const MITER_LIMIT: f64 = 2.0;

/// One piece of an offset side.
#[derive(Debug, Clone, Copy)]
enum Piece {
    Line(Point, Point),
    Cubic(CubicBez),
}

impl Piece {
    fn start(&self) -> Point {
        match self {
            Piece::Line(a, _) => *a,
            Piece::Cubic(c) => c.p0,
        }
    }
    fn end(&self) -> Point {
        match self {
            Piece::Line(_, b) => *b,
            Piece::Cubic(c) => c.p3,
        }
    }
    fn reversed(&self) -> Piece {
        match self {
            Piece::Line(a, b) => Piece::Line(*b, *a),
            Piece::Cubic(c) => Piece::Cubic(CubicBez::new(c.p3, c.p2, c.p1, c.p0)),
        }
    }
    /// Appends the piece; its start is taken to be the current point.
    fn push_to(&self, b: &mut BezPath) {
        match self {
            Piece::Line(_, e) => b.line_to(*e),
            Piece::Cubic(c) => b.curve_to(c.p1, c.p2, c.p3),
        }
    }
}

/// The pen at one place on the centre line.
#[derive(Debug, Clone, Copy)]
struct Pen {
    width: f64,
    height: f64,
    /// Radians.
    angle: f64,
    position: f64,
}

impl Pen {
    fn lerp(self, to: Pen, t: f64) -> Pen {
        let l = |a: f64, b: f64| a + (b - a) * t;
        Pen {
            // A progression can overshoot; the pen never turns inside out.
            width: l(self.width, to.width).max(0.01),
            height: l(self.height, to.height).max(0.01),
            angle: l(self.angle, to.angle),
            position: l(self.position, to.position).clamp(-100.0, 100.0),
        }
    }

    /// How far the pen's edge on one side (1 left, -1 right) lies from the centre
    /// line, as a share of the pen: positive to the left.
    fn share(&self, side: f64) -> f64 {
        let left = (1.0 + self.position / 100.0) / 2.0;
        if side > 0.0 {
            left
        } else {
            left - 1.0
        }
    }

    /// From a point of the centre line to the outline, where the line's left
    /// normal is `n`: the edge of an elliptical pen.
    fn offset(&self, n: Vec2, side: f64) -> Vec2 {
        let (s, c) = self.angle.sin_cos();
        let (x, y) = (n.x * c + n.y * s, n.y * c - n.x * s);
        let len = (self.width * x).hypot(self.height * y).max(1e-12);
        let p = Vec2::new(self.width * self.width * x, self.height * self.height * y) / len;
        Vec2::new(p.x * c - p.y * s, p.x * s + p.y * c) * self.share(side)
    }
}

/// How far the change from one pen point to the next has got at `u` (0 to 1) of
/// the way, with the progression out of the first and into the second.
fn ease(u: f64, out: f64, into: f64) -> f64 {
    if out == 0.0 && into == 0.0 {
        return u;
    }
    let (y1, y2) = ((1.0 - out) / 3.0, 1.0 - (1.0 - into) / 3.0);
    let v = 1.0 - u;
    3.0 * v * v * u * y1 + 3.0 * v * u * u * y2 + u * u * u
}

/// The stretch between two pen points that a piece of the centre line lies in.
#[derive(Debug, Clone, Copy)]
struct Change {
    from: Pen,
    to: Pen,
    out: f64,
    into: f64,
    /// Where the piece starts and ends, as shares of the stretch.
    u0: f64,
    u1: f64,
}

impl Change {
    fn still(pen: Pen) -> Self {
        Self {
            from: pen,
            to: pen,
            out: 0.0,
            into: 0.0,
            u0: 0.0,
            u1: 1.0,
        }
    }

    fn at(&self, t: f64) -> Pen {
        let u = self.u0 + (self.u1 - self.u0) * t;
        self.from.lerp(self.to, ease(u, self.out, self.into))
    }
}

/// A segment of the centre line with its pen and whether its end node is a smooth
/// one (no join needed there).
struct Seg {
    c: CubicBez,
    /// Its offsets stay straight lines.
    line: bool,
    pen: Change,
    smooth_end: bool,
}

/// The filled outlines a stroked path draws, with brushes looked up in `font` for
/// the master `master_id`. `None` when the path has no stroke or nothing to draw.
pub fn expand_in(font: &crate::model::Font, master_id: &str, p: &Path) -> Option<Vec<Path>> {
    if let Some(brush) = p.stroke.as_ref().and_then(|s| s.brush.as_deref()) {
        if let Some(out) = brush_along(font, master_id, brush, p) {
            return Some(out);
        }
    }
    expand(p)
}

/// The filled outlines a pen-stroked path draws (brushes need [`expand_in`]).
/// `None` when the path has no stroke or nothing to draw.
pub fn expand(p: &Path) -> Option<Vec<Path>> {
    let s = p.stroke.as_ref()?;
    let segs = centre_segments(p, s)?;
    // Right side forward and left side backward give a counter-clockwise outline.
    let mut rside = side(&segs, -1.0, s.join, p.closed);
    let mut lside = side(&segs, 1.0, s.join, p.closed);
    let mut contours: Vec<BezPath> = Vec::new();
    if p.closed {
        contours.push(close(&rside));
        let rev: Vec<Piece> = lside.iter().rev().map(Piece::reversed).collect();
        contours.push(close(&rev));
        // The larger loop is the outside: counter-clockwise; the other a counter.
        contours.sort_by(|a, b| b.area().abs().total_cmp(&a.area().abs()));
        for (i, c) in contours.iter_mut().enumerate() {
            let want_ccw = i == 0;
            if (c.area() > 0.0) != want_ccw {
                *c = c.reverse_subpaths();
            }
        }
        if s.fill {
            contours.truncate(1);
        }
    } else {
        let first = &segs[0];
        let last = &segs[segs.len() - 1];
        for sides in [&mut rside, &mut lside] {
            // The far end first: with one piece, each step works on what is left.
            if let Some(piece) = sides.last_mut() {
                *piece = end_piece(*piece, s.end_cap, last.c.p3, last.pen.at(1.0));
            }
            if let Some(piece) = sides.first_mut() {
                let turned =
                    end_piece(piece.reversed(), s.start_cap, first.c.p0, first.pen.at(0.0));
                *piece = turned.reversed();
            }
        }
        let mut all: Vec<Piece> = rside.clone();
        all.extend(cap(
            s.end_cap,
            rside.last()?.end(),
            lside.last()?.end(),
            tangent(&last.c, 1.0),
        ));
        all.extend(lside.iter().rev().map(Piece::reversed));
        all.extend(cap(
            s.start_cap,
            lside[0].start(),
            rside[0].start(),
            -tangent(&first.c, 0.0),
        ));
        let mut c = close(&all);
        if c.area() < 0.0 {
            c = c.reverse_subpaths();
        }
        contours.push(c);
    }
    let paths: Vec<Path> = contours
        .iter()
        .filter_map(|b| from_bez(b, true))
        .filter(|p| p.nodes.len() > 2)
        .collect();
    (!paths.is_empty()).then_some(paths)
}

/// The layer with every stroked path replaced by its outlines.
pub fn expand_layer(font: &crate::model::Font, layer: &Layer) -> Layer {
    if !has_strokes(layer) {
        return layer.clone();
    }
    let mut out = layer.clone();
    out.shapes = layer
        .shapes
        .iter()
        .flat_map(|s| match s {
            Shape::Path(p) if p.stroke.is_some() => expand_in(font, &layer.master_id, p)
                .unwrap_or_default()
                .into_iter()
                .map(Shape::Path)
                .collect(),
            other => vec![other.clone()],
        })
        .collect();
    out
}

/// Whether any path of the layer is stroked.
pub fn has_strokes(layer: &Layer) -> bool {
    layer
        .shapes
        .iter()
        .any(|s| matches!(s, Shape::Path(p) if p.stroke.is_some()))
}

/// The font with every stroke expanded, as export builds it.
/// Also applies corner, cap and segment components, which change the outline the
/// strokes follow.
pub fn expand_font(font: &crate::model::Font) -> crate::model::Font {
    // Interpolation curves become intermediate layers first, so they get
    // strokes, parts and masks like any other layer.
    let baked = crate::hoi::bake(font);
    let font = &baked;
    let mut f = font.clone();
    for g in &mut f.glyphs {
        for l in &mut g.layers {
            // What follows redraws the outline, so linked hints are settled first.
            if !l.parts.is_empty() || crate::masking::has_masks(l) || has_strokes(l) {
                l.hints = crate::hinting::settled_hints(font, &g.name, l);
            }
            if !l.parts.is_empty() {
                *l = crate::parts::apply(font, l);
            }
            if crate::masking::has_masks(l) {
                // Masks resolve strokes and components themselves.
                *l = crate::masking::apply(font, l);
            } else if has_strokes(l) {
                *l = expand_layer(font, l);
            }
        }
    }
    f
}

/// A pen point resolved against the stroke, with its distance along the path.
struct Stop {
    s: f64,
    pen: Pen,
    into: f64,
    out: f64,
}

/// The centre line as segments with their pens. Kernest segments (on-curve to
/// on-curve) that hold a quadratic chain become several segments, and every
/// segment is cut at the pen points on it.
fn centre_segments(p: &Path, s: &PathStroke) -> Option<Vec<Seg>> {
    let kseg = crate::geometry::segments(p);
    let bez = to_bez(p)?;
    let pieces: Vec<PathSeg> = bez.segments().collect();
    let spans = kseg.len();
    let nodes = if p.closed { spans } else { spans + 1 };
    let points = s.pen_points(nodes);
    let shaped = s.shaped();

    // Each Kernest segment's cubics, and where along the path each starts.
    let mut curves: Vec<Vec<(CubicBez, bool, f64, f64)>> = Vec::new();
    let mut k = 0;
    let mut length = 0.0;
    for (_, offs, end) in &kseg {
        let count =
            if offs.len() == 2 && end.kind == crate::model::NodeKind::Curve || offs.is_empty() {
                1
            } else {
                offs.len()
            };
        let mut span = Vec::new();
        for _ in 0..count {
            let seg = *pieces.get(k)?;
            k += 1;
            let (c, line) = match seg {
                PathSeg::Line(l) => (
                    CubicBez::new(
                        l.p0,
                        l.p0.lerp(l.p1, 1.0 / 3.0),
                        l.p0.lerp(l.p1, 2.0 / 3.0),
                        l.p1,
                    ),
                    true,
                ),
                PathSeg::Quad(q) => (q.raise(), false),
                PathSeg::Cubic(c) => (c, false),
            };
            let len = c.arclen(1e-6);
            span.push((c, line, length, len));
            length += len;
        }
        curves.push(span);
    }

    // The distance along the path of a place counted in nodes.
    let distance = |at: f64| -> f64 {
        let i = (at.floor() as usize).min(spans.saturating_sub(1));
        let Some(span) = curves.get(i) else {
            return 0.0;
        };
        let x = (at - i as f64).clamp(0.0, 1.0) * span.len() as f64;
        let j = (x.floor() as usize).min(span.len() - 1);
        let (c, _, start, len) = span[j];
        let t = x - j as f64;
        if t <= 0.0 {
            start
        } else if t >= 1.0 {
            start + len
        } else {
            start + c.subsegment(0.0..t).arclen(1e-6)
        }
    };

    let base = Pen {
        width: s.width,
        height: s.height.unwrap_or(s.width),
        angle: 0.0,
        position: s.position,
    };
    let end = spans as f64;
    let mut stops: Vec<Stop> = points
        .iter()
        .filter(|q| q.at < end || (!p.closed && q.at <= end))
        .map(|q| {
            let width = q.width.unwrap_or(s.width);
            Stop {
                s: distance(q.at),
                pen: Pen {
                    width,
                    height: q.height.or(s.height).unwrap_or(width),
                    angle: q.angle.unwrap_or(0.0).to_radians(),
                    position: q.position.unwrap_or(s.position),
                },
                into: q.progression_in.unwrap_or(0.0),
                out: q.progression_out.unwrap_or(0.0),
            }
        })
        .collect();
    stops.sort_by(|a, b| a.s.total_cmp(&b.s));
    if !p.closed && !stops.is_empty() {
        let plain = |s: f64| Stop {
            s,
            pen: base,
            into: 0.0,
            out: 0.0,
        };
        if stops[0].s > 1e-9 {
            stops.insert(0, plain(0.0));
        }
        if stops[stops.len() - 1].s < length - 1e-9 {
            stops.push(plain(length));
        }
    }

    // The change that covers the piece from `a` to `b` along the path.
    let change = |a: f64, b: f64| -> Change {
        let n = stops.len();
        if n < 2 {
            return Change::still(stops.first().map_or(base, |q| q.pen));
        }
        let mid = (a + b) / 2.0;
        // The last stop before the piece; on a closed path it can lie behind it.
        let found = stops.partition_point(|q| q.s <= mid);
        let (i, j) = match found {
            0 if p.closed => (n - 1, 0),
            0 => (0, 1),
            f if f == n && !p.closed => (n - 2, n - 1),
            f if f == n => (n - 1, 0),
            f => (f - 1, f),
        };
        let (from, to) = (&stops[i], &stops[j]);
        let mut start = from.s;
        let mut stop = to.s;
        if p.closed && j <= i {
            if found == 0 {
                start -= length;
            } else {
                stop += length;
            }
        }
        let len = (stop - start).max(1e-9);
        Change {
            from: from.pen,
            to: to.pen,
            out: from.out,
            into: to.into,
            u0: ((a - start) / len).clamp(0.0, 1.0),
            u1: ((b - start) / len).clamp(0.0, 1.0),
        }
    };

    let mut out = Vec::new();
    for (span, ((_, _, node), cubics)) in kseg.iter().zip(&curves).enumerate() {
        let count = cubics.len() as f64;
        // Where pen points cut this segment, as shares of it.
        let cuts: Vec<f64> = points
            .iter()
            .filter(|q| q.place() == (span, true))
            .map(|q| q.at.fract())
            .collect();
        for (i, &(c, line, start, len)) in cubics.iter().enumerate() {
            let mut at: Vec<f64> = cuts
                .iter()
                .map(|f| f * count - i as f64)
                .filter(|t| *t > 1e-9 && *t < 1.0 - 1e-9)
                .collect();
            at.sort_by(f64::total_cmp);
            at.push(1.0);
            let mut t0 = 0.0;
            let mut s0 = start;
            for (n, &t1) in at.iter().enumerate() {
                let part = if t0 == 0.0 && t1 == 1.0 {
                    c
                } else {
                    c.subsegment(t0..t1)
                };
                let s1 = if t1 == 1.0 {
                    start + len
                } else {
                    start + c.subsegment(0.0..t1).arclen(1e-6)
                };
                t0 = t1;
                let pen = change(s0, s1);
                s0 = s1;
                if (part.p3 - part.p0).hypot() < 1e-9 && line {
                    continue;
                }
                out.push(Seg {
                    c: part,
                    line: line && !shaped,
                    pen,
                    // Points inside a segment or a quadratic chain are smooth.
                    smooth_end: n + 1 < at.len() || i + 1 < cubics.len() || node.smooth,
                });
            }
        }
    }
    (!out.is_empty()).then_some(out)
}

/// One side of the stroke (1 left, -1 right), with joins at corners.
fn side(segs: &[Seg], which: f64, join: StrokeJoin, closed: bool) -> Vec<Piece> {
    let offs: Vec<Piece> = segs.iter().map(|g| offset_piece(g, which)).collect();
    let mut out: Vec<Piece> = Vec::new();
    let n = offs.len();
    for i in 0..n {
        let piece = match out.last() {
            // Start where the previous piece (or join) ended.
            Some(prev) => snap_start(offs[i], prev.end()),
            None => offs[i],
        };
        out.push(piece);
        let next = if i + 1 < n {
            Some(i + 1)
        } else if closed {
            Some(0)
        } else {
            None
        };
        let Some(j) = next else { break };
        let g = &segs[i];
        if g.smooth_end {
            continue;
        }
        let a = piece.end();
        let b = offs[j].start();
        let centre = g.c.p3;
        let t_in = tangent(&g.c, 1.0);
        let t_out = tangent(&segs[j].c, 0.0);
        // Turning left makes the left side the inner one.
        let turn = t_in.cross(t_out);
        let inner = (turn > 0.0) == (which > 0.0);
        if inner || g.pen.at(1.0).share(which).abs() < 1e-12 {
            // Straight edges meeting at an inner corner are cut where they cross,
            // so the outline doesn't fold back on itself there.
            if let (Piece::Line(p0, _), Piece::Line(_, q1)) = (piece, offs[j]) {
                if let Some(tip) = segment_cross(p0, a, b, q1) {
                    *out.last_mut().expect("just pushed") = Piece::Line(p0, tip);
                    if j == 0 {
                        out[0] = snap_start(out[0], tip);
                    }
                    continue;
                }
            }
            out.push(Piece::Line(a, b));
            continue;
        }
        match join {
            StrokeJoin::Bevel => out.push(Piece::Line(a, b)),
            StrokeJoin::Round => out.push(Piece::Cubic(arc(centre, a, b))),
            StrokeJoin::Miter => {
                let half = (a - centre).hypot();
                let tip = intersect(a, t_in, b, -t_out)
                    .filter(|tip| (*tip - centre).hypot() <= MITER_LIMIT * half.max(1e-9) * 2.0)
                    .unwrap_or_else(|| {
                        // Too sharp: cut the miter at the limit, keeping two lines.
                        let mid = t_in - t_out;
                        // No turn at all: there is no miter to point anywhere.
                        if mid.hypot() < 1e-9 {
                            return a;
                        }
                        centre + mid.normalize() * (MITER_LIMIT * half)
                    });
                out.push(Piece::Line(a, tip));
                out.push(Piece::Line(tip, b));
            }
        }
    }
    // A closed side ends where it began.
    if closed {
        if let (Some(first), Some(last)) = (out.first().copied(), out.last().copied()) {
            if (last.end() - first.start()).hypot() > 1e-9 {
                out.push(Piece::Line(last.end(), first.start()));
            }
        }
    }
    out
}

/// The last piece of a side as `cap` needs it: stopped short of a round inset
/// cap, or carried to the level or upright line through the path's end point.
/// `piece` runs towards the end; `tip` is the end point and `pen` the pen there.
fn end_piece(piece: Piece, kind: StrokeCap, tip: Point, pen: Pen) -> Piece {
    let tail = match piece {
        Piece::Line(a, b) => b - a,
        Piece::Cubic(c) => tangent(&c, 1.0),
    };
    if tail.hypot() < 1e-9 {
        return piece;
    }
    let dir = tail / tail.hypot();
    let level = match kind {
        StrokeCap::RoundInset => {
            // The radius of the cap: half the pen across the path.
            let n = Vec2::new(-dir.y, dir.x);
            let r = (pen.offset(n, 1.0) - pen.offset(n, -1.0)).hypot() / 2.0;
            return trim(piece, r);
        }
        StrokeCap::AlignX => true,
        StrokeCap::AlignY => false,
        StrokeCap::Align => dir.y.abs() >= dir.x.abs(),
        _ => return piece,
    };
    let along = if level {
        Vec2::new(1.0, 0.0)
    } else {
        Vec2::new(0.0, 1.0)
    };
    let end = piece.end();
    let reach = 4.0 * pen.width.max(pen.height);
    let Some(to) = intersect(end, dir, tip, along).filter(|q| (*q - end).hypot() <= reach) else {
        return piece;
    };
    match piece {
        Piece::Line(a, _) => Piece::Line(a, to),
        Piece::Cubic(c) => Piece::Cubic(CubicBez::new(c.p0, c.p1, c.p2 + (to - end), to)),
    }
}

/// A piece with `length` taken off its end (never more than nine tenths of it).
fn trim(piece: Piece, length: f64) -> Piece {
    match piece {
        Piece::Line(a, b) => {
            let len = (b - a).hypot().max(1e-12);
            Piece::Line(a, a.lerp(b, 1.0 - (length / len).min(0.9)))
        }
        Piece::Cubic(c) => {
            let len = c.arclen(1e-6);
            let keep = (len - length).max(len * 0.1);
            Piece::Cubic(c.subsegment(0.0..c.inv_arclen(keep, 1e-6)))
        }
    }
}

/// A piece with its start moved to `p` (the joins and smooth nodes meet exactly).
fn snap_start(piece: Piece, p: Point) -> Piece {
    match piece {
        Piece::Line(_, b) => Piece::Line(p, b),
        Piece::Cubic(c) => Piece::Cubic(CubicBez::new(p, c.p1 + (p - c.p0), c.p2, c.p3)),
    }
}

/// One side of a segment: a line stays a line (also when the width changes), a
/// curve becomes the one cubic that fits the offset best.
fn offset_piece(g: &Seg, which: f64) -> Piece {
    let src = VarOffset {
        c: g.c,
        pen: g.pen,
        which,
    };
    let (d0, d1) = (src.offset(0.0), src.offset(1.0));
    let a = g.c.p0 + d0;
    let b = g.c.p3 + d1;
    if g.line {
        return Piece::Line(a, b);
    }
    if d0.hypot() < 1e-12 && d1.hypot() < 1e-12 && src.offset(0.5).hypot() < 1e-12 {
        return Piece::Cubic(g.c);
    }
    // The best cubic, however far off, since the structure must not depend on the width.
    // The tolerance has to stay under the chord: at or over it, kurbo answers with a
    // straight line whatever the curve does.
    match kurbo::fit_to_cubic(&src, 0.0..1.0, 0.99 * a.distance(b)) {
        Some((c, _)) => Piece::Cubic(CubicBez::new(a, c.p1, c.p2, b)),
        // Fallback: move the handles with their nodes.
        None => Piece::Cubic(CubicBez::new(a, g.c.p1 + d0, g.c.p2 + d1, b)),
    }
}

/// The unit direction of travel at `t`, using the chord when a handle sits on its node.
fn tangent(c: &CubicBez, t: f64) -> Vec2 {
    let mut d = c.deriv().eval(t).to_vec2();
    if d.hypot() < 1e-9 {
        d = if t < 0.5 { c.p2 - c.p0 } else { c.p3 - c.p1 };
    }
    if d.hypot() < 1e-9 {
        d = c.p3 - c.p0;
    }
    d / d.hypot().max(1e-12)
}

/// The unit normal to the left of travel at `t`.
fn normal(c: &CubicBez, t: f64) -> Vec2 {
    let d = tangent(c, t);
    Vec2::new(-d.y, d.x)
}

/// A curve offset to one side by a changing pen, for kurbo's curve fitting.
struct VarOffset {
    c: CubicBez,
    pen: Change,
    which: f64,
}

impl VarOffset {
    fn offset(&self, t: f64) -> Vec2 {
        self.pen.at(t).offset(normal(&self.c, t), self.which)
    }
}

impl ParamCurveFit for VarOffset {
    fn sample_pt_tangent(&self, t: f64, _sign: f64) -> CurveFitSample {
        let (p, tangent) = self.sample_pt_deriv(t);
        CurveFitSample { p, tangent }
    }

    fn sample_pt_deriv(&self, t: f64) -> (Point, Vec2) {
        let d1 = self.c.deriv();
        let mut tv = d1.eval(t).to_vec2();
        if tv.hypot() < 1e-9 {
            // A handle on its node: the curve still leaves along its second derivative.
            tv = d1.deriv().eval(t).to_vec2() * if t < 0.5 { 1e-6 } else { -1e-6 };
        }
        // The offset changes too; its rate is measured just inside the ends.
        let h = 1e-5;
        let m = t.clamp(1e-4, 1.0 - 1e-4);
        let rate = (self.offset(m + h) - self.offset(m - h)) / (2.0 * h);
        (self.c.eval(t) + self.offset(t), tv + rate)
    }

    fn break_cusp(&self, _range: Range<f64>) -> Option<f64> {
        None
    }
}

/// A circular-ish arc from `a` to `b` around `c`, as one cubic.
fn arc(c: Point, a: Point, b: Point) -> CubicBez {
    let (va, vb) = (a - c, b - c);
    let angle = va.cross(vb).atan2(va.dot(vb));
    let k = 4.0 / 3.0 * (angle / 4.0).tan();
    let perp = |v: Vec2| Vec2::new(-v.y, v.x);
    CubicBez::new(a, a + perp(va) * k, b - perp(vb) * k, b)
}

/// Where segment `a0`–`a1` crosses segment `b0`–`b1`, strictly inside both.
fn segment_cross(a0: Point, a1: Point, b0: Point, b1: Point) -> Option<Point> {
    let (da, db) = (a1 - a0, b1 - b0);
    let cross = da.cross(db);
    if cross.abs() < 1e-9 {
        return None;
    }
    let t = (b0 - a0).cross(db) / cross;
    let u = (b0 - a0).cross(da) / cross;
    (t > 1e-9 && t < 1.0 - 1e-9 && u > 1e-9 && u < 1.0 - 1e-9).then(|| a0 + da * t)
}

/// Where the line through `a` along `da` meets the line through `b` along `db`.
fn intersect(a: Point, da: Vec2, b: Point, db: Vec2) -> Option<Point> {
    let cross = da.cross(db);
    if cross.abs() < 1e-9 {
        return None;
    }
    let t = (b - a).cross(db) / cross;
    Some(a + da * t)
}

/// The cap from `from` to `to` across an end of the stroke, bulging along `out`.
fn cap(kind: StrokeCap, from: Point, to: Point, out: Vec2) -> Vec<Piece> {
    match kind {
        // An aligned cap is straight too: `end_piece` has moved its corners.
        StrokeCap::Butt | StrokeCap::Align | StrokeCap::AlignX | StrokeCap::AlignY => {
            vec![Piece::Line(from, to)]
        }
        StrokeCap::Square => {
            let ext = out * ((to - from).hypot() / 2.0);
            vec![
                Piece::Line(from, from + ext),
                Piece::Line(from + ext, to + ext),
                Piece::Line(to + ext, to),
            ]
        }
        StrokeCap::Round | StrokeCap::RoundInset => {
            let mid = from.midpoint(to);
            let tip = mid + out * ((to - from).hypot() / 2.0);
            vec![
                Piece::Cubic(arc(mid, from, tip)),
                Piece::Cubic(arc(mid, tip, to)),
            ]
        }
    }
}

/// A closed kurbo path through the pieces.
fn close(pieces: &[Piece]) -> BezPath {
    let mut b = BezPath::new();
    let Some(first) = pieces.first() else {
        return b;
    };
    b.move_to(first.start());
    for p in pieces {
        p.push_to(&mut b);
    }
    b.close_path();
    b
}

type R<T> = Result<T, String>;

/// Brush curves are split this many times per segment before bending, so a long
/// straight edge follows a curved path. Fixed, so masters stay compatible.
const BRUSH_STEPS: usize = 8;

/// The brush glyph's outline bent along `p`: brush x from the `start` anchor to the
/// `end` anchor maps to distance along the path, brush y (from the anchors' line)
/// to distance to its left. Without anchors, the brush's left and right edges at
/// y = 0 stand in. `None` if the brush glyph has no outline.
fn brush_along(
    font: &crate::model::Font,
    master_id: &str,
    brush: &str,
    p: &Path,
) -> Option<Vec<Path>> {
    let g = font.glyph(brush)?;
    let layer = g
        .layer(master_id)
        .or_else(|| g.layer(&crate::interpolate::default_master(font).id))?;
    // Only the brush's own paths (expanded, components resolved) are bent.
    let mut shapes: Vec<Path> = Vec::new();
    crate::geometry::for_each_path(font, layer, &crate::IDENTITY, 0, &mut |q, t| {
        let mut q = q.clone();
        q.stroke = None;
        for n in &mut q.nodes {
            let (x, y) = (n.x, n.y);
            n.x = t[0] * x + t[2] * y + t[4];
            n.y = t[1] * x + t[3] * y + t[5];
        }
        shapes.push(q);
    });
    if shapes.is_empty() {
        return None;
    }
    let anchor = |name: &str| {
        layer
            .anchors
            .iter()
            .find(|a| a.name == name)
            .map(|a| (a.x, a.y))
    };
    let (start, end) = match (anchor("start"), anchor("end")) {
        (Some(a), Some(b)) if (b.0 - a.0).abs() > 1e-9 => (a, b),
        _ => {
            let (mut lo, mut hi) = (f64::MAX, f64::MIN);
            for q in &shapes {
                for n in &q.nodes {
                    lo = lo.min(n.x);
                    hi = hi.max(n.x);
                }
            }
            ((lo, 0.0), (hi, 0.0))
        }
    };
    let mut centre = to_bez(p)?;
    if p.closed {
        centre.close_path();
    }
    let track = Track::new(&centre)?;
    let span = end.0 - start.0;
    let warp = |x: f64, y: f64| -> Point {
        let u = (x - start.0) / span;
        let base_y = start.1 + (end.1 - start.1) * u;
        track.at(u * track.length, y - base_y)
    };
    let mut out = Vec::new();
    for q in &shapes {
        let Some(bez) = to_bez(q) else { continue };
        let mut b = BezPath::new();
        let mut first = true;
        for seg in bez.segments() {
            let c = match seg {
                PathSeg::Line(l) => CubicBez::new(
                    l.p0,
                    l.p0.lerp(l.p1, 1.0 / 3.0),
                    l.p0.lerp(l.p1, 2.0 / 3.0),
                    l.p1,
                ),
                PathSeg::Quad(qd) => qd.raise(),
                PathSeg::Cubic(c) => c,
            };
            for k in 0..BRUSH_STEPS {
                let part = c
                    .subsegment(k as f64 / BRUSH_STEPS as f64..(k + 1) as f64 / BRUSH_STEPS as f64);
                let [a, h1, h2, z] =
                    [part.p0, part.p1, part.p2, part.p3].map(|pt| warp(pt.x, pt.y));
                if first {
                    b.move_to(a);
                    first = false;
                }
                b.curve_to(h1, h2, z);
            }
        }
        b.close_path();
        if let Some(path) = from_bez(&b, true) {
            out.push(path);
        }
    }
    (!out.is_empty()).then_some(out)
}

/// A path measured by length, for placing points along it.
struct Track {
    /// Points along the path with the distance to each.
    points: Vec<(f64, Point)>,
    length: f64,
}

impl Track {
    fn new(b: &BezPath) -> Option<Self> {
        let mut points: Vec<(f64, Point)> = Vec::new();
        let mut dist = 0.0;
        let mut last: Option<Point> = None;
        kurbo::flatten(b.elements().iter().copied(), 0.05, |el| {
            let p = match el {
                kurbo::PathEl::MoveTo(p) | kurbo::PathEl::LineTo(p) => p,
                _ => return,
            };
            if let Some(q) = last {
                let d = (p - q).hypot();
                if d < 1e-9 {
                    return;
                }
                dist += d;
            }
            points.push((dist, p));
            last = Some(p);
        });
        (points.len() >= 2 && dist > 1e-9).then_some(Self {
            points,
            length: dist,
        })
    }

    /// The point `along` units along the path, moved `left` units to its left.
    /// Beyond either end the path continues straight.
    fn at(&self, along: f64, left: f64) -> Point {
        let i = self
            .points
            .partition_point(|(d, _)| *d < along)
            .clamp(1, self.points.len() - 1);
        let (d0, p0) = self.points[i - 1];
        let (d1, p1) = self.points[i];
        let dir = (p1 - p0) / (d1 - d0).max(1e-12);
        let base = p0 + dir * (along - d0);
        base + Vec2::new(-dir.y, dir.x) * left
    }
}

/// The `index`-th path of a layer (counting paths only).
fn nth_path(layer: &mut Layer, index: usize) -> Option<&mut Path> {
    layer
        .shapes
        .iter_mut()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .nth(index)
}

/// The layers that interpolate together with `key`: masters, intermediate and
/// alternate layers (colour layers and backups are drawn separately).
fn partner_keys(g: &crate::model::Glyph) -> Vec<String> {
    g.layers
        .iter()
        .filter(|l| l.color.is_none() && l.backup.is_none())
        .map(|l| l.key().to_string())
        .collect()
}

/// Strokes (or, with `None`, fills again) the `path`-th path of a layer. The same
/// path in the glyph's other masters and intermediate layers gets the same joins,
/// caps, fill and pen points, keeping its own sizes if it is already stroked, so
/// the masters stay compatible.
pub fn set_stroke(
    font: &crate::model::Font,
    glyph: &str,
    key: &str,
    path: usize,
    stroke: Option<PathStroke>,
) -> R<crate::model::Font> {
    if let Some(s) = &stroke {
        s.check()?;
    }
    let mut f = font.clone();
    let g = f
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    let target_len = {
        let l = g.layer_mut(key).ok_or("That layer doesn't exist.")?;
        let p = nth_path(l, path).ok_or("No path at that position.")?;
        p.stroke = stroke.clone();
        p.nodes.len()
    };
    for k in partner_keys(g) {
        if k == key {
            continue;
        }
        let Some(l) = g.layer_mut(&k) else { continue };
        let Some(p) = nth_path(l, path).filter(|p| p.nodes.len() == target_len) else {
            continue;
        };
        p.stroke = match (&stroke, &p.stroke) {
            (None, _) => None,
            (Some(new), Some(own)) => Some(PathStroke {
                width: own.width,
                height: new.height.map(|h| own.height.unwrap_or(h)),
                widths: new
                    .widths
                    .keys()
                    .map(|n| (*n, own.widths.get(n).copied().unwrap_or(own.width)))
                    .collect(),
                points: keep_sizes(&new.points, &own.points),
                ..new.clone()
            }),
            (Some(new), None) => Some(new.clone()),
        };
    }
    Ok(f)
}

/// The pen points of `new`, with the values and places a partner layer already has
/// for the same ones.
fn keep_sizes(new: &[PenPoint], own: &[PenPoint]) -> Vec<PenPoint> {
    new.iter()
        .enumerate()
        .map(|(i, n)| {
            let Some(o) = own
                .get(i)
                .filter(|o| own.len() == new.len() && o.place() == n.place())
            else {
                return *n;
            };
            keep_values(*n, o, o.at)
        })
        .collect()
}

/// `new` as a partner layer takes it: it has the same settings, at `at`, with the
/// values the layer already gives them.
fn keep_values(new: PenPoint, own: &PenPoint, at: f64) -> PenPoint {
    let keep = |n: Option<f64>, o: Option<f64>| n.map(|n| o.unwrap_or(n));
    PenPoint {
        at,
        width: keep(new.width, own.width),
        height: keep(new.height, own.height),
        angle: keep(new.angle, own.angle),
        position: keep(new.position, own.position),
        progression_in: keep(new.progression_in, own.progression_in),
        progression_out: keep(new.progression_out, own.progression_out),
    }
}

/// The pen points of a path as `points`, the older node widths turned into them.
fn upgrade(p: &mut Path) -> Option<&mut PathStroke> {
    let nodes = p.nodes.iter().filter(|n| n.on_curve()).count();
    let s = p.stroke.as_mut()?;
    s.points = s.pen_points(nodes);
    s.widths.clear();
    Some(s)
}

/// Removes the pen point at `from` (if given) and puts in `point` (if given).
fn replace_point(points: &mut Vec<PenPoint>, from: Option<f64>, point: Option<PenPoint>) {
    let same = |a: f64, b: f64| (a - b).abs() < 1e-6;
    points.retain(|q| {
        !from.is_some_and(|f| same(q.at, f)) && !point.is_some_and(|n| same(q.at, n.at))
    });
    if let Some(n) = point {
        points.push(n);
        points.sort_by(|a, b| a.at.total_cmp(&b.at));
    }
}

/// Changes a pen point of a stroked path: the one at `from` becomes `point` (which
/// may sit elsewhere). Without `from` a point is added, without `point` removed.
/// The partner layers get the same points, keeping their own sizes, so they stay
/// compatible.
pub fn set_pen_point(
    font: &crate::model::Font,
    glyph: &str,
    key: &str,
    path: usize,
    from: Option<f64>,
    point: Option<PenPoint>,
) -> R<crate::model::Font> {
    let mut f = font.clone();
    let g = f
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    let old = {
        let l = g.layer_mut(key).ok_or("That layer doesn't exist.")?;
        let p = nth_path(l, path).ok_or("No path at that position.")?;
        let on = p.nodes.iter().filter(|n| n.on_curve()).count();
        let end = if p.closed {
            on as f64
        } else {
            on.saturating_sub(1) as f64
        };
        if let Some(n) = point {
            if n.at > end || (p.closed && n.at >= end) {
                return Err("A pen point must be on the path.".into());
            }
        }
        let s = upgrade(p).ok_or("That path isn't stroked.")?;
        let old = from.and_then(|f| s.points.iter().find(|q| (q.at - f).abs() < 1e-6).copied());
        replace_point(&mut s.points, from, point);
        s.check()?;
        old
    };
    for k in partner_keys(g) {
        if k == key {
            continue;
        }
        let Some(l) = g.layer_mut(&k) else { continue };
        let Some(s) = nth_path(l, path).and_then(upgrade) else {
            continue;
        };
        let own = from.and_then(|f| s.points.iter().find(|q| (q.at - f).abs() < 1e-6).copied());
        let theirs = point.map(|n| {
            // A size set for the first time starts at the layer's own.
            let first = PenPoint {
                width: n.width.map(|_| s.width),
                height: n.height.map(|_| s.height.unwrap_or(s.width)),
                ..n
            };
            match own {
                // A layer that has it elsewhere keeps it there unless it moved.
                Some(o) => {
                    let still = old.is_some_and(|was| was.at == n.at);
                    keep_values(first, &o, if still { o.at } else { n.at })
                }
                None => first,
            }
        });
        replace_point(&mut s.points, from, theirs);
    }
    Ok(f)
}

/// Whether pen points bend straight segments has to agree between a glyph's
/// partner layers, or their outlines differ in structure: where one layer turns,
/// moves or eases the pen, the others' pen points get an angle of 0.
pub fn harmonize_pen_points(g: &mut crate::model::Glyph) {
    let keys = partner_keys(g);
    let paths = g
        .layers
        .iter()
        .map(|l| {
            l.shapes
                .iter()
                .filter(|s| matches!(s, Shape::Path(_)))
                .count()
        })
        .max()
        .unwrap_or(0);
    for path in 0..paths {
        let shaped = keys.iter().any(|k| {
            g.layer_mut(k)
                .and_then(|l| nth_path(l, path))
                .and_then(|p| p.stroke.as_ref())
                .is_some_and(PathStroke::shaped)
        });
        if !shaped {
            continue;
        }
        for k in &keys {
            let Some(s) = g
                .layer_mut(k)
                .and_then(|l| nth_path(l, path))
                .and_then(|p| p.stroke.as_mut())
            else {
                continue;
            };
            if !s.shaped() {
                for q in &mut s.points {
                    q.angle = Some(0.0);
                }
            }
        }
    }
}

/// Expand Outline: every stroked path of the glyph becomes the outlines it draws, in
/// all its layers at once (so masters stay compatible).
pub fn expand_glyph(font: &crate::model::Font, glyph: &str) -> R<crate::model::Font> {
    let mut f = font.clone();
    let g = f
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    if !g.layers.iter().any(has_strokes) {
        return Err("This glyph has no stroked paths.".into());
    }
    for l in &mut g.layers {
        *l = expand_layer(font, l);
    }
    Ok(f)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Node, NodeKind};

    fn line(x0: f64, y0: f64, x1: f64, y1: f64) -> Path {
        Path {
            name: String::new(),
            closed: false,
            nodes: vec![
                Node::new(x0, y0, NodeKind::Line),
                Node::new(x1, y1, NodeKind::Line),
            ],
            locked: false,
            stroke: None,
            mask: false,
        }
    }

    fn bbox(paths: &[Path]) -> (f64, f64, f64, f64) {
        let mut b = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for p in paths {
            for n in &p.nodes {
                b = (b.0.min(n.x), b.1.min(n.y), b.2.max(n.x), b.3.max(n.y));
            }
        }
        b
    }

    #[test]
    fn a_miter_join_where_the_path_does_not_turn_stays_finite() {
        // A point in the middle of an edge, not marked smooth.
        let mut p = line(0.0, 0.0, 50.0, 0.0);
        for (x, y) in [(100.0, 0.0), (100.0, 100.0), (0.0, 100.0)] {
            p.nodes.push(Node::new(x, y, NodeKind::Line));
        }
        p.closed = true;
        p.stroke = Some(PathStroke {
            width: 20.0,
            join: StrokeJoin::Miter,
            ..Default::default()
        });
        let out = expand(&p).unwrap();
        assert!(out
            .iter()
            .flat_map(|p| &p.nodes)
            .all(|n| n.x.is_finite() && n.y.is_finite()));
        assert_eq!(bbox(&out), (-10.0, -10.0, 110.0, 110.0));
    }

    #[test]
    fn a_line_becomes_a_band_with_caps() {
        let mut p = line(0.0, 0.0, 100.0, 0.0);
        p.stroke = Some(PathStroke {
            width: 20.0,
            ..Default::default()
        });
        let out = expand(&p).unwrap();
        assert_eq!(out.len(), 1);
        assert!(out[0].closed);
        assert_eq!(bbox(&out), (0.0, -10.0, 100.0, 10.0));
        p.stroke.as_mut().unwrap().end_cap = StrokeCap::Square;
        assert_eq!(bbox(&expand(&p).unwrap()).2, 110.0);
    }

    #[test]
    fn position_moves_the_stroke_to_one_side() {
        // A path running to the right: its left is up, its right is down.
        let at = |position: f64| {
            let mut p = line(0.0, 0.0, 100.0, 0.0);
            p.stroke = Some(PathStroke {
                width: 20.0,
                position,
                ..Default::default()
            });
            let b = bbox(&expand(&p).unwrap());
            ((b.1 * 10.0).round() / 10.0, (b.3 * 10.0).round() / 10.0)
        };
        // -100: the path is the stroke's left edge, so the stroke lies to its right.
        assert_eq!(at(-100.0), (-20.0, 0.0));
        assert_eq!(at(100.0), (0.0, 20.0));
        assert_eq!(at(0.0), (-10.0, 10.0));
    }

    #[test]
    fn pen_points_change_the_width() {
        let mut p = line(0.0, 0.0, 100.0, 0.0);
        let mut s = PathStroke {
            width: 20.0,
            ..Default::default()
        };
        s.widths.insert(1, 60.0);
        p.stroke = Some(s);
        let out = expand(&p).unwrap();
        let (_, y0, _, y1) = bbox(&out);
        assert!((y1 - y0 - 60.0).abs() < 1.0, "{y0} {y1}");
        // The start keeps the base width.
        let at_start: Vec<f64> = out[0]
            .nodes
            .iter()
            .filter(|n| n.x.abs() < 0.6)
            .map(|n| n.y)
            .collect();
        let spread = at_start.iter().cloned().fold(f64::MIN, f64::max)
            - at_start.iter().cloned().fold(f64::MAX, f64::min);
        assert!((spread - 20.0).abs() < 1.0, "{at_start:?}");
    }

    #[test]
    fn closed_paths_make_a_ring_or_a_filled_shape() {
        let sq = Path {
            name: String::new(),
            closed: true,
            nodes: vec![
                Node::new(0.0, 0.0, NodeKind::Line),
                Node::new(100.0, 0.0, NodeKind::Line),
                Node::new(100.0, 100.0, NodeKind::Line),
                Node::new(0.0, 100.0, NodeKind::Line),
            ],
            locked: false,
            mask: false,
            stroke: Some(PathStroke {
                width: 10.0,
                join: StrokeJoin::Miter,
                ..Default::default()
            }),
        };
        let ring = expand(&sq).unwrap();
        assert_eq!(ring.len(), 2, "outer and inner contour");
        let inner = ring
            .iter()
            .find(|p| p.nodes.iter().all(|n| n.x > 1.0 && n.x < 99.0))
            .unwrap();
        assert_eq!(
            inner.nodes.len(),
            4,
            "inner corners are cut cleanly: {:?}",
            inner.nodes
        );
        let mut filled = sq.clone();
        filled.stroke.as_mut().unwrap().fill = true;
        let out = expand(&filled).unwrap();
        assert_eq!(out.len(), 1);
        assert_eq!(bbox(&out), (-5.0, -5.0, 105.0, 105.0));
    }

    #[test]
    fn checks_values() {
        assert!(PathStroke::default().check().is_ok());
        assert!(PathStroke {
            width: 0.0,
            ..Default::default()
        }
        .check()
        .is_err());
        assert!(PathStroke {
            position: 150.0,
            ..Default::default()
        }
        .check()
        .is_err());
    }

    #[test]
    fn curved_sides_follow_the_curve() {
        let shapes = [
            // Both handles out.
            [(0.0, 0.0), (55.0, 0.0), (100.0, 45.0), (100.0, 100.0)],
            // A handle left on its node, as the pen makes by clicking and then dragging.
            [(0.0, 0.0), (0.0, 0.0), (90.0, 200.0), (250.0, 200.0)],
            [(0.0, 0.0), (160.0, 200.0), (250.0, 200.0), (250.0, 200.0)],
            // An S.
            [(0.0, 0.0), (150.0, 0.0), (150.0, 200.0), (300.0, 200.0)],
        ];
        for points in shapes {
            let [a, b, c, d] = points.map(|(x, y)| Point::new(x, y));
            let path = Path {
                name: String::new(),
                closed: false,
                nodes: vec![
                    Node::new(a.x, a.y, NodeKind::Line),
                    Node::new(b.x, b.y, NodeKind::OffCurve),
                    Node::new(c.x, c.y, NodeKind::OffCurve),
                    Node::new(d.x, d.y, NodeKind::Curve),
                ],
                locked: false,
                mask: false,
                stroke: Some(PathStroke {
                    width: 40.0,
                    ..Default::default()
                }),
            };
            let centre = CubicBez::new(a, b, c, d);
            let mut sides = 0;
            for seg in to_bez(&expand(&path).unwrap()[0]).unwrap().segments() {
                let PathSeg::Cubic(side) = seg else {
                    continue;
                };
                sides += 1;
                for i in 1..20 {
                    let at = side.eval(i as f64 / 20.0);
                    let gap = (0..=2000)
                        .map(|k| centre.eval(k as f64 / 2000.0).distance(at))
                        .fold(f64::MAX, f64::min);
                    assert!((gap - 20.0).abs() < 4.0, "{points:?}: {gap} from the curve");
                }
            }
            assert_eq!(sides, 2, "{points:?}");
        }
    }

    #[test]
    fn structure_does_not_depend_on_width() {
        let curve = |w: f64| Path {
            name: String::new(),
            closed: false,
            nodes: vec![
                Node::new(0.0, 0.0, NodeKind::Line),
                Node::new(0.0, 100.0, NodeKind::OffCurve),
                Node::new(100.0, 200.0, NodeKind::OffCurve),
                Node::new(200.0, 200.0, NodeKind::Curve),
                Node::new(200.0, 0.0, NodeKind::Line),
            ],
            locked: false,
            mask: false,
            stroke: Some(PathStroke {
                width: w,
                join: StrokeJoin::Round,
                end_cap: StrokeCap::Round,
                ..Default::default()
            }),
        };
        let kinds = |w: f64| -> Vec<Vec<NodeKind>> {
            expand(&curve(w))
                .unwrap()
                .iter()
                .map(|p| p.nodes.iter().map(|n| n.kind).collect())
                .collect()
        };
        assert_eq!(kinds(10.0), kinds(80.0));
    }

    #[test]
    fn stroke_settings_follow_the_path_into_every_master() {
        let mut f = crate::sample::sample_font();
        let mut m2 = f.masters[0].clone();
        m2.id = "m02".into();
        m2.name = "Bold".into();
        f.masters.push(m2);
        for g in &mut f.glyphs {
            let mut l = g.layers[0].clone();
            l.master_id = "m02".into();
            g.layers.push(l);
        }
        let s = PathStroke {
            width: 30.0,
            join: StrokeJoin::Bevel,
            ..Default::default()
        };
        let f = set_stroke(&f, "H", "m01", 0, Some(s)).unwrap();
        let stroke =
            |f: &crate::model::Font, k: &str| match &f.glyph("H").unwrap().layer(k).unwrap().shapes
                [0]
            {
                Shape::Path(p) => p.stroke.clone(),
                _ => None,
            };
        assert_eq!(stroke(&f, "m02").unwrap().join, StrokeJoin::Bevel);
        // A heavier master keeps its own width when the settings change.
        let mut f2 = f.clone();
        if let Shape::Path(p) = &mut f2.glyph_mut("H").unwrap().layer_mut("m02").unwrap().shapes[0]
        {
            p.stroke.as_mut().unwrap().width = 90.0;
        }
        let f3 = set_stroke(
            &f2,
            "H",
            "m01",
            0,
            Some(PathStroke {
                width: 30.0,
                end_cap: StrokeCap::Round,
                ..Default::default()
            }),
        )
        .unwrap();
        assert_eq!(stroke(&f3, "m02").unwrap().width, 90.0);
        assert_eq!(stroke(&f3, "m02").unwrap().end_cap, StrokeCap::Round);
        let point = PenPoint {
            at: 1.5,
            width: Some(50.0),
            ..Default::default()
        };
        let f4 = set_pen_point(&f3, "H", "m01", 0, None, Some(point)).unwrap();
        assert_eq!(stroke(&f4, "m02").unwrap().points[0].width, Some(90.0));
        assert_eq!(stroke(&f4, "m01").unwrap().points[0].width, Some(50.0));
        let gone = set_pen_point(&f4, "H", "m02", 0, Some(1.5), None).unwrap();
        assert!(stroke(&gone, "m01").unwrap().points.is_empty());
        assert!(crate::interpolate::check_glyph(&f4, "H").is_empty());
        let f5 = expand_glyph(&f4, "H").unwrap();
        assert!(!f5.glyph("H").unwrap().layers.iter().any(has_strokes));
        assert!(
            crate::interpolate::check_glyph(&f5, "H").is_empty(),
            "expanded masters stay compatible"
        );
        assert!(set_stroke(&f, "H", "m01", 0, None).is_ok());
    }

    fn stroked(p: &mut Path, s: PathStroke) -> (f64, f64, f64, f64) {
        p.stroke = Some(s);
        let b = bbox(&expand(p).unwrap());
        let r = |v: f64| (v * 10.0).round() / 10.0;
        (r(b.0), r(b.1), r(b.2), r(b.3))
    }

    #[test]
    fn width_and_height_are_apart() {
        let s = PathStroke {
            width: 40.0,
            height: Some(10.0),
            ..Default::default()
        };
        // A level path is as thick as the height, an upright one as the width.
        let level = stroked(&mut line(0.0, 0.0, 100.0, 0.0), s.clone());
        assert_eq!(level, (0.0, -5.0, 100.0, 5.0));
        let upright = stroked(&mut line(0.0, 0.0, 0.0, 100.0), s);
        assert_eq!(upright, (-20.0, 0.0, 20.0, 100.0));
    }

    #[test]
    fn inset_and_aligned_caps() {
        let cap = |p: &mut Path, cap: StrokeCap| {
            let s = PathStroke {
                width: 20.0,
                start_cap: cap,
                end_cap: cap,
                ..Default::default()
            };
            stroked(p, s)
        };
        let mut p = line(0.0, 0.0, 100.0, 0.0);
        assert_eq!(
            cap(&mut p, StrokeCap::RoundInset),
            (0.0, -10.0, 100.0, 10.0)
        );
        // A slanting path is cut level (or upright) through its end points.
        let mut p = line(0.0, 0.0, 100.0, 200.0);
        let level = cap(&mut p, StrokeCap::Align);
        assert_eq!((level.1, level.3), (0.0, 200.0));
        assert_eq!(cap(&mut p, StrokeCap::AlignX), level);
        let upright = cap(&mut p, StrokeCap::AlignY);
        assert_eq!((upright.0, upright.2), (0.0, 100.0));
    }

    #[test]
    fn pen_points_anywhere_on_a_segment() {
        let mut p = line(0.0, 0.0, 100.0, 0.0);
        let point = PenPoint {
            at: 0.25,
            width: Some(60.0),
            ..Default::default()
        };
        let s = PathStroke {
            width: 20.0,
            points: vec![point],
            ..Default::default()
        };
        p.stroke = Some(s.clone());
        let out = expand(&p).unwrap();
        let at = |x: f64| -> f64 {
            out[0]
                .nodes
                .iter()
                .filter(|n| n.on_curve() && (n.x - x).abs() < 0.1)
                .map(|n| n.y.abs())
                .fold(0.0, f64::max)
        };
        assert_eq!((at(0.0), at(25.0), at(100.0)), (10.0, 30.0, 10.0));
        // Height, angle and position at a point.
        let with = |q: PenPoint| {
            let mut s = s.clone();
            s.points = vec![q];
            stroked(&mut line(0.0, 0.0, 100.0, 0.0), s)
        };
        let tall = with(PenPoint {
            height: Some(100.0),
            ..point
        });
        assert_eq!((tall.1, tall.3), (-50.0, 50.0));
        let turned = with(PenPoint {
            height: Some(10.0),
            angle: Some(90.0),
            ..point
        });
        assert!((turned.3 - 30.0).abs() < 0.2, "{turned:?}");
        let aside = with(PenPoint {
            position: Some(100.0),
            ..point
        });
        assert!((aside.3 - 60.0).abs() < 0.2, "{aside:?}");
    }

    #[test]
    fn progression_holds_or_hurries_the_change() {
        assert_eq!(ease(0.25, 0.0, 0.0), 0.25);
        assert!(
            ease(0.25, 1.0, 0.0) < 0.25,
            "held by the point it comes from"
        );
        assert!(ease(0.25, -1.0, 0.0) > 0.25);
        assert!(ease(0.75, 0.0, 1.0) > 0.75, "held by the point it goes to");
        for (a, b) in [(-1.0, -1.0), (2.0, 2.0)] {
            assert_eq!((ease(0.0, a, b), ease(1.0, a, b)), (0.0, 1.0));
        }
    }

    #[test]
    fn a_closed_path_with_one_pen_point_has_one_pen() {
        let mut sq = line(0.0, 0.0, 100.0, 0.0);
        sq.nodes.push(Node::new(100.0, 100.0, NodeKind::Line));
        sq.nodes.push(Node::new(0.0, 100.0, NodeKind::Line));
        sq.closed = true;
        let s = PathStroke {
            width: 10.0,
            join: StrokeJoin::Miter,
            points: vec![PenPoint {
                at: 1.5,
                width: Some(20.0),
                ..Default::default()
            }],
            ..Default::default()
        };
        assert_eq!(stroked(&mut sq, s), (-10.0, -10.0, 110.0, 110.0));
    }

    #[test]
    fn older_node_widths_change_from_node_to_node() {
        let mut p = line(0.0, 0.0, 100.0, 0.0);
        p.nodes.push(Node::new(200.0, 0.0, NodeKind::Line));
        p.nodes.push(Node::new(300.0, 0.0, NodeKind::Line));
        let s = PathStroke {
            width: 20.0,
            widths: [(1, 60.0)].into(),
            ..Default::default()
        };
        p.stroke = Some(s);
        let out = expand(&p).unwrap();
        // Node 2 keeps the stroke's width, as before pen points moved off nodes.
        assert!(out[0]
            .nodes
            .iter()
            .any(|n| (n.x - 200.0).abs() < 0.1 && (n.y.abs() - 10.0).abs() < 0.1));
    }

    #[test]
    fn a_brush_bends_along_the_path() {
        let mut f = crate::sample::sample_font();
        // A 100 x 20 bar brush from (0,0) to (100,0).
        let mut brush = crate::model::Glyph::new("_brush.bar", vec![]);
        let mut l = Layer::new("m01", 100.0);
        l.shapes.push(Shape::Path(Path {
            name: String::new(),
            closed: true,
            nodes: vec![
                Node::new(0.0, -10.0, NodeKind::Line),
                Node::new(100.0, -10.0, NodeKind::Line),
                Node::new(100.0, 10.0, NodeKind::Line),
                Node::new(0.0, 10.0, NodeKind::Line),
            ],
            locked: false,
            stroke: None,
            mask: false,
        }));
        l.anchors = vec![
            crate::model::Anchor {
                name: "start".into(),
                x: 0.0,
                y: 0.0,
            },
            crate::model::Anchor {
                name: "end".into(),
                x: 100.0,
                y: 0.0,
            },
        ];
        brush.layers.push(l);
        f.glyphs.push(brush);
        // Along a 400-unit vertical line, the bar becomes 400 long and 20 wide.
        let mut p = line(50.0, 0.0, 50.0, 400.0);
        p.stroke = Some(PathStroke {
            brush: Some("_brush.bar".into()),
            ..Default::default()
        });
        let out = expand_in(&f, "m01", &p).unwrap();
        let b = bbox(&out);
        assert!(
            (b.0 - 40.0).abs() < 0.6 && (b.2 - 60.0).abs() < 0.6,
            "{b:?}"
        );
        assert!(b.1.abs() < 0.6 && (b.3 - 400.0).abs() < 0.6, "{b:?}");
        // A missing brush falls back on the pen.
        p.stroke.as_mut().unwrap().brush = Some("_brush.none".into());
        assert!(expand_in(&f, "m01", &p).is_some());
    }
}
