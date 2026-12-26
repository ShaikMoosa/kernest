//! Fit Curve over whole layers, for a Font View selection (SMO-482). The Edit View
//! does the same to the selected segments in `src/lib/fitTension.ts`; the two must
//! agree on the numbers.

use crate::model::{CustomParameter, Layer, NodeKind, Shape};

/// A corner further than this many times the segment's chord from either end point
/// is no real corner (see `MAX_CORNER_REACH` in `fitTension.ts`).
const MAX_CORNER_REACH: f64 = 2.0;

/// The custom parameter that sets a font's own Fit Curve range.
pub const PANEL_SETTINGS: &str = "Fit Curve Panel Settings";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Fit {
    /// Both handles to this percentage of the way to where they would meet.
    Tension(f64),
    /// Both handles longer (or, below 0, shorter) by this many of those percent.
    Step(f64),
    /// Both handles to their mean.
    Balance,
}

impl Fit {
    /// `fit-curve:tension:70`, `fit-curve:step:-4` or `fit-curve:balance`.
    pub fn parse(operation: &str) -> Option<Fit> {
        let rest = operation.strip_prefix("fit-curve:")?;
        if rest == "balance" {
            return Some(Fit::Balance);
        }
        let (kind, value) = rest.split_once(':')?;
        let v: f64 = value.parse().ok().filter(|v: &f64| v.is_finite())?;
        match kind {
            "tension" if (1.0..=150.0).contains(&v) => Some(Fit::Tension(v)),
            "step" if v != 0.0 && v.abs() <= 150.0 => Some(Fit::Step(v)),
            _ => None,
        }
    }

    /// The new percentages for handles now at `a` and `b` percent.
    fn percents(self, a: f64, b: f64) -> (f64, f64) {
        match self {
            Fit::Tension(v) => (v, v),
            Fit::Step(d) => {
                let step = |p: f64| (p + d).clamp(1.0, p.max(150.0));
                (step(a), step(b))
            }
            Fit::Balance => ((a + b) / 2.0, (a + b) / 2.0),
        }
    }
}

/// The range from the font's `Fit Curve Panel Settings` parameter, written as two
/// numbers such as `55, 85`, lowest first; `None` when it is absent or unreadable.
pub fn panel_range(params: &[CustomParameter]) -> Option<(u32, u32)> {
    let p = params
        .iter()
        .find(|p| !p.disabled && p.name == PANEL_SETTINGS)?;
    let numbers: Vec<f64> = p
        .value
        .split(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-'))
        .filter(|s| !s.is_empty())
        .map(|s| s.parse().ok())
        .collect::<Option<_>>()?;
    let [a, b] = numbers[..] else { return None };
    let clamp = |v: f64| v.round().clamp(1.0, 150.0) as u32;
    Some((clamp(a.min(b)), clamp(a.max(b))))
}

/// Fits every cubic segment of the layer's unlocked paths. True when a handle moved.
pub fn apply(layer: &mut Layer, fit: Fit) -> bool {
    let mut changed = false;
    for shape in &mut layer.shapes {
        let Shape::Path(path) = shape else { continue };
        if path.locked {
            continue;
        }
        let n = path.nodes.len();
        for b in 0..n {
            if path.nodes[b].kind != NodeKind::Curve || (!path.closed && b < 3) || n < 4 {
                continue;
            }
            let (h2, h1, a) = ((b + n - 1) % n, (b + n - 2) % n, (b + n - 3) % n);
            let (pa, p1, p2, pb) = (path.nodes[a], path.nodes[h1], path.nodes[h2], path.nodes[b]);
            if p1.kind != NodeKind::OffCurve
                || p2.kind != NodeKind::OffCurve
                || pa.kind == NodeKind::OffCurve
            {
                continue;
            }
            let (d1x, d1y) = (p1.x - pa.x, p1.y - pa.y);
            let (d2x, d2y) = (p2.x - pb.x, p2.y - pb.y);
            let den = d1x * d2y - d1y * d2x;
            let scale = d1x.hypot(d1y) * d2x.hypot(d2y);
            if scale == 0.0 || den.abs() < 1e-6 * scale {
                continue;
            }
            let (wx, wy) = (pb.x - pa.x, pb.y - pa.y);
            let s = (wx * d2y - wy * d2x) / den;
            let t = (wx * d1y - wy * d1x) / den;
            let chord = wx.hypot(wy);
            let reach = (s * d1x.hypot(d1y)).max(t * d2x.hypot(d2y));
            if !(s > 0.0 && t > 0.0) || chord == 0.0 || reach > MAX_CORNER_REACH * chord {
                continue;
            }
            let (cx, cy) = (pa.x + d1x * s, pa.y + d1y * s);
            let (f1, f2) = fit.percents(100.0 / s, 100.0 / t);
            // Rounded as JavaScript's Math.round does, so both views agree.
            let round = |v: f64| (v + 0.5).floor();
            for (h, from, f) in [(h1, pa, f1 / 100.0), (h2, pb, f2 / 100.0)] {
                let x = round(from.x + (cx - from.x) * f);
                let y = round(from.y + (cy - from.y) * f);
                let node = &mut path.nodes[h];
                changed |= node.x != x || node.y != y;
                (node.x, node.y) = (x, y);
            }
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Node, Path};

    /// A quarter circle from (100, 0) to (0, 100) with uneven handles: 40 % and 60 %.
    fn quarter(locked: bool) -> Layer {
        let node = |x: f64, y: f64, kind| Node {
            x,
            y,
            kind,
            smooth: false,
            g2: false,
        };
        let mut layer = Layer::new("m".to_string(), 500.0);
        layer.shapes.push(Shape::Path(Path {
            name: String::new(),
            closed: false,
            nodes: vec![
                node(100.0, 0.0, NodeKind::Line),
                node(100.0, 40.0, NodeKind::OffCurve),
                node(60.0, 100.0, NodeKind::OffCurve),
                node(0.0, 100.0, NodeKind::Curve),
            ],
            locked,
            stroke: None,
            mask: false,
        }));
        layer
    }

    fn handles(layer: &Layer) -> [(f64, f64); 2] {
        let Shape::Path(p) = &layer.shapes[0] else {
            unreachable!()
        };
        [(p.nodes[1].x, p.nodes[1].y), (p.nodes[2].x, p.nodes[2].y)]
    }

    #[test]
    fn tension_step_and_balance() {
        let mut l = quarter(false);
        assert!(apply(&mut l, Fit::Balance));
        assert_eq!(handles(&l), [(100.0, 50.0), (50.0, 100.0)]);
        assert!(!apply(&mut l, Fit::Balance));
        assert!(apply(&mut l, Fit::Step(10.0)));
        assert_eq!(handles(&l), [(100.0, 60.0), (60.0, 100.0)]);
        assert!(apply(&mut l, Fit::Tension(75.0)));
        assert_eq!(handles(&l), [(100.0, 75.0), (75.0, 100.0)]);

        // A step keeps the handles' difference, and never goes below 1 %.
        let mut l = quarter(false);
        apply(&mut l, Fit::Step(-50.0));
        assert_eq!(handles(&l), [(100.0, 1.0), (10.0, 100.0)]);

        let mut l = quarter(true);
        assert!(!apply(&mut l, Fit::Tension(75.0)));
    }

    #[test]
    fn reads_operations_and_the_panel_parameter() {
        assert_eq!(Fit::parse("fit-curve:tension:70"), Some(Fit::Tension(70.0)));
        assert_eq!(Fit::parse("fit-curve:step:-4"), Some(Fit::Step(-4.0)));
        assert_eq!(Fit::parse("fit-curve:balance"), Some(Fit::Balance));
        for bad in [
            "tidy-up",
            "fit-curve:tension:0",
            "fit-curve:step:0",
            "fit-curve:x",
        ] {
            assert_eq!(Fit::parse(bad), None, "{bad}");
        }
        let param = |value: &str, disabled| {
            vec![CustomParameter {
                name: PANEL_SETTINGS.into(),
                value: value.into(),
                disabled,
            }]
        };
        for text in ["\"55, 85\"", "(55,85)", "85, 55", "{55, 85}"] {
            assert_eq!(panel_range(&param(text, false)), Some((55, 85)), "{text}");
        }
        assert_eq!(panel_range(&param("55", false)), None);
        assert_eq!(panel_range(&param("\"55, 85\"", true)), None);
    }
}
