//! Path › Other › Convert to Cubic / Convert to Quadratic (SMO-477).
//!
//! Quadratic to cubic is exact. Cubic to quadratic approximates within a tolerance;
//! layers converted together get the same number of handles on each segment, so
//! compatible masters stay compatible.

use std::collections::HashMap;

use kurbo::{CubicBez, Point};

use crate::model::{Layer, Node, NodeKind, Path, Shape};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CurveKind {
    Cubic,
    Quadratic,
}

/// How far a converted curve may stray, for a font of `upm` units per em.
pub fn tolerance(upm: u16) -> f64 {
    f64::from(upm.max(1)) / 1000.0
}

/// One on-curve point and the off-curve points of the segment arriving at it.
struct Segment {
    end: usize,
    /// The off-curves, in path order.
    offs: Vec<usize>,
    start: usize,
}

/// The curve segments of `path` of the kind that converting to `to` changes.
fn segments(path: &Path, to: CurveKind) -> Vec<Segment> {
    let n = path.nodes.len();
    let want = match to {
        CurveKind::Cubic => NodeKind::QCurve,
        CurveKind::Quadratic => NodeKind::Curve,
    };
    let mut out = Vec::new();
    if path.locked {
        return out;
    }
    for end in 0..n {
        if path.nodes[end].kind != want {
            continue;
        }
        let mut offs = Vec::new();
        let mut at = end;
        let start = loop {
            if at == 0 && !path.closed {
                break None;
            }
            at = (at + n - 1) % n;
            if path.nodes[at].kind != NodeKind::OffCurve {
                break Some(at);
            }
            offs.push(at);
        };
        let Some(start) = start else { continue };
        offs.reverse();
        // A cubic segment has two handles; anything else is left as it is.
        if offs.is_empty() || (to == CurveKind::Quadratic && offs.len() != 2) {
            continue;
        }
        out.push(Segment { end, offs, start });
    }
    out
}

fn point(path: &Path, i: usize) -> Point {
    Point::new(path.nodes[i].x, path.nodes[i].y)
}

fn node(p: Point, kind: NodeKind, smooth: bool) -> Node {
    Node {
        x: p.x,
        y: p.y,
        kind,
        smooth,
        g2: false,
    }
}

/// The nodes that replace a quadratic segment (before its end point, which follows).
fn cubics(path: &Path, s: &Segment) -> Vec<Node> {
    let q: Vec<Point> = s.offs.iter().map(|&i| point(path, i)).collect();
    let mut from = point(path, s.start);
    let mut out = Vec::new();
    for (i, c) in q.iter().enumerate() {
        let to = match q.get(i + 1) {
            Some(next) => c.midpoint(*next),
            None => point(path, s.end),
        };
        out.push(node(from.lerp(*c, 2.0 / 3.0), NodeKind::OffCurve, false));
        out.push(node(to.lerp(*c, 2.0 / 3.0), NodeKind::OffCurve, false));
        if i + 1 < q.len() {
            out.push(node(to, NodeKind::Curve, true));
        }
        from = to;
    }
    out
}

fn cubic(path: &Path, s: &Segment) -> CubicBez {
    CubicBez::new(
        point(path, s.start),
        point(path, s.offs[0]),
        point(path, s.offs[1]),
        point(path, s.end),
    )
}

fn handles(points: &[Point]) -> Vec<Node> {
    points[1..points.len() - 1]
        .iter()
        .map(|&p| node(p, NodeKind::OffCurve, false))
        .collect()
}

/// Rebuilds `path` with `replaced` (by end node) and returns where each old on-curve
/// node went.
fn rebuild(
    path: &mut Path,
    segs: &[Segment],
    mut replaced: HashMap<usize, Vec<Node>>,
    to: CurveKind,
) -> HashMap<usize, usize> {
    let dropped: Vec<usize> = segs
        .iter()
        .filter(|s| replaced.contains_key(&s.end))
        .flat_map(|s| s.offs.iter().copied())
        .collect();
    // A closing segment's points stay at the end of the list, so node 0 stays first.
    let wrapping: Vec<usize> = segs
        .iter()
        .filter(|s| replaced.contains_key(&s.end) && s.offs.iter().any(|&o| o > s.end))
        .map(|s| s.end)
        .collect();
    // The on-curve nodes as they were, and how many pieces leave each one.
    let ons: Vec<usize> = (0..path.nodes.len())
        .filter(|&i| path.nodes[i].on_curve())
        .collect();
    let pieces: Vec<usize> = ons
        .iter()
        .map(|&i| {
            segs.iter()
                .find(|s| s.start == i && to == CurveKind::Cubic && replaced.contains_key(&s.end))
                .map_or(1, |s| s.offs.len())
        })
        .collect();
    let mut nodes = Vec::new();
    let mut tail = Vec::new();
    let mut moved = HashMap::new();
    for (i, old) in path.nodes.iter().enumerate() {
        if dropped.contains(&i) {
            continue;
        }
        let mut n = *old;
        if let Some(new) = replaced.remove(&i) {
            n.kind = match to {
                CurveKind::Cubic => NodeKind::Curve,
                CurveKind::Quadratic => NodeKind::QCurve,
            };
            if wrapping.contains(&i) {
                tail = new;
            } else {
                nodes.extend(new);
            }
        }
        if n.kind != NodeKind::OffCurve {
            moved.insert(i, nodes.len());
        }
        nodes.push(n);
    }
    nodes.extend(tail);
    path.nodes = nodes;
    renumber_pen(path, &ons, &pieces, &moved);
    moved
}

/// Stroke widths and pen points are counted in on-curve nodes, and a quadratic segment
/// of several handles becomes several segments, so they are counted again.
fn renumber_pen(path: &mut Path, ons: &[usize], pieces: &[usize], moved: &HashMap<usize, usize>) {
    let nodes = &path.nodes;
    let Some(stroke) = path.stroke.as_mut() else {
        return;
    };
    let ordinal = |old: usize| {
        let new = *moved.get(ons.get(old)?)?;
        Some(nodes[..new].iter().filter(|n| n.on_curve()).count())
    };
    stroke.widths = std::mem::take(&mut stroke.widths)
        .into_iter()
        .filter_map(|(at, w)| Some((ordinal(at)?, w)))
        .collect();
    stroke.points.retain_mut(|q| {
        let old = q.at.floor() as usize;
        let Some(new) = ordinal(old) else {
            return false;
        };
        let along = q.at.fract() * pieces[old] as f64;
        q.at = new as f64 + along;
        true
    });
}

/// Converts `layers` together, only the paths numbered in `paths` (counting paths, not
/// components) when given. Returns how many segments changed in the first layer.
///
/// Corner and cap components and higher-order interpolation follow their nodes; manual
/// TrueType hints of a converted layer are removed, as their points are gone.
pub fn convert(
    layers: &mut [&mut Layer],
    to: CurveKind,
    paths: Option<&[usize]>,
    tolerance: f64,
) -> usize {
    let mut changed = 0;
    let mut moved: Vec<HashMap<usize, HashMap<usize, usize>>> =
        layers.iter().map(|_| HashMap::new()).collect();
    let count = layers.iter().map(|l| path_count(l)).max().unwrap_or(0);
    for p in 0..count {
        if paths.is_some_and(|only| !only.contains(&p)) {
            continue;
        }
        let found: Vec<Vec<Segment>> = layers
            .iter()
            .map(|l| {
                nth_path(l, p)
                    .map(|path| segments(path, to))
                    .unwrap_or_default()
            })
            .collect();
        let mut new: Vec<HashMap<usize, Vec<Node>>> =
            layers.iter().map(|_| HashMap::new()).collect();
        match to {
            CurveKind::Cubic => {
                for (li, segs) in found.iter().enumerate() {
                    let Some(path) = nth_path(layers[li], p) else {
                        continue;
                    };
                    for s in segs {
                        new[li].insert(s.end, cubics(path, s));
                    }
                }
            }
            CurveKind::Quadratic => {
                // Layers that have a segment at the same node are converted jointly.
                let mut ends: Vec<usize> = found.iter().flatten().map(|s| s.end).collect();
                ends.sort_unstable();
                ends.dedup();
                for end in ends {
                    let here: Vec<(usize, CubicBez)> = found
                        .iter()
                        .enumerate()
                        .filter_map(|(li, segs)| {
                            let s = segs.iter().find(|s| s.end == end)?;
                            Some((li, cubic(nth_path(layers[li], p)?, s)))
                        })
                        .collect();
                    let curves: Vec<CubicBez> = here.iter().map(|(_, c)| *c).collect();
                    let Some(splines) = kurbo::cubics_to_quadratic_splines(&curves, tolerance)
                    else {
                        continue;
                    };
                    for ((li, _), spline) in here.iter().zip(&splines) {
                        new[*li].insert(end, handles(spline.points()));
                    }
                }
            }
        }
        for (li, layer) in layers.iter_mut().enumerate() {
            let replaced = std::mem::take(&mut new[li]);
            if replaced.is_empty() {
                continue;
            }
            if li == 0 {
                changed += replaced.len();
            }
            if let Some(path) = nth_path_mut(layer, p) {
                let map = rebuild(path, &found[li], replaced, to);
                moved[li].insert(p, map);
            }
        }
    }
    for (layer, moved) in layers.iter_mut().zip(&moved) {
        if moved.is_empty() {
            continue;
        }
        layer.tt_hints.clear();
        let at = |path: usize, node: usize| match moved.get(&path) {
            Some(map) => map.get(&node).copied(),
            None => Some(node),
        };
        layer.parts.retain_mut(|part| {
            let Some(node) = at(part.path, part.node) else {
                return false;
            };
            part.node = node;
            match part.crossing {
                Some([path, node]) => match at(path, node) {
                    Some(node) => {
                        part.crossing = Some([path, node]);
                        true
                    }
                    None => false,
                },
                None => true,
            }
        });
        layer.hoi.retain_mut(|h| match at(h.path, h.node) {
            Some(node) => {
                h.node = node;
                true
            }
            None => false,
        });
    }
    changed
}

fn paths_of(layer: &Layer) -> impl Iterator<Item = &Path> {
    layer.shapes.iter().filter_map(|s| match s {
        Shape::Path(p) => Some(p),
        _ => None,
    })
}

fn path_count(layer: &Layer) -> usize {
    paths_of(layer).count()
}

fn nth_path(layer: &Layer, n: usize) -> Option<&Path> {
    paths_of(layer).nth(n)
}

fn nth_path_mut(layer: &mut Layer, n: usize) -> Option<&mut Path> {
    layer
        .shapes
        .iter_mut()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .nth(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layer(nodes: &[(f64, f64, NodeKind)]) -> Layer {
        let mut l = Layer::new("m01", 500.0);
        l.shapes.push(Shape::Path(Path {
            name: String::new(),
            closed: true,
            nodes: nodes.iter().map(|&(x, y, k)| Node::new(x, y, k)).collect(),
            locked: false,
            stroke: None,
            mask: false,
        }));
        l
    }

    fn kinds(l: &Layer) -> Vec<NodeKind> {
        nth_path(l, 0)
            .unwrap()
            .nodes
            .iter()
            .map(|n| n.kind)
            .collect()
    }

    use NodeKind::{Curve as C, Line as L, OffCurve as O, QCurve as Q};

    #[test]
    fn quadratic_to_cubic_is_exact_and_splits_implied_points() {
        // The closing segment has two handles, so one implied on-curve point.
        let mut l = layer(&[
            (0.0, 0.0, Q),
            (300.0, 0.0, L),
            (300.0, 300.0, O),
            (0.0, 300.0, O),
        ]);
        assert_eq!(convert(&mut [&mut l], CurveKind::Cubic, None, 1.0), 1);
        assert_eq!(kinds(&l), [C, L, O, O, C, O, O]);
        let n = &nth_path(&l, 0).unwrap().nodes;
        assert_eq!((n[2].x, n[2].y), (300.0, 200.0));
        assert_eq!((n[4].x, n[4].y, n[4].smooth), (150.0, 300.0, true));
    }

    #[test]
    fn cubic_to_quadratic_keeps_layers_compatible() {
        let shape = |h: f64| {
            layer(&[
                (0.0, 0.0, L),
                (0.0, h, O),
                (h / 4.0, h, O),
                (400.0, 400.0, C),
                (400.0, 0.0, L),
            ])
        };
        let (mut a, mut b) = (shape(100.0), shape(900.0));
        a.hoi.push(crate::hoi::HoiCurve {
            axis: "wght".into(),
            path: 0,
            node: 4,
            kind: crate::hoi::HoiKind::Through { x: 1.0, y: 1.0 },
        });
        convert(&mut [&mut a, &mut b], CurveKind::Quadratic, None, 1.0);
        assert_eq!(kinds(&a), kinds(&b));
        assert!(kinds(&a).contains(&Q) && !kinds(&a).contains(&C));
        let last = a.hoi[0].node;
        assert_eq!(nth_path(&a, 0).unwrap().nodes[last].x, 400.0);
        // And back to cubic, with no quadratics left.
        convert(&mut [&mut a], CurveKind::Cubic, None, 1.0);
        assert!(!kinds(&a).contains(&Q));
    }

    #[test]
    fn other_paths_are_left_alone() {
        let mut l = layer(&[(0.0, 0.0, Q), (10.0, 0.0, L), (5.0, 9.0, O)]);
        assert_eq!(convert(&mut [&mut l], CurveKind::Cubic, Some(&[1]), 1.0), 0);
        assert_eq!(kinds(&l), [Q, L, O]);
    }

    #[test]
    fn pen_points_stay_put_when_a_segment_becomes_two() {
        use NodeKind::{Line, OffCurve, QCurve};
        let mut l = layer(&[
            (0.0, 0.0, Line),
            (0.0, 100.0, OffCurve),
            (100.0, 100.0, OffCurve),
            (100.0, 0.0, QCurve),
        ]);
        let point = |at| crate::stroke::PenPoint {
            at,
            ..Default::default()
        };
        if let Some(Shape::Path(p)) = l.shapes.first_mut() {
            let mut s: crate::stroke::PathStroke =
                serde_json::from_value(serde_json::json!({ "width": 20.0 })).unwrap();
            // On the first piece, at the new node, on the second piece, and the end node.
            s.points = vec![point(0.25), point(0.5), point(0.75), point(1.0)];
            p.stroke = Some(s);
        }
        convert(&mut [&mut l], CurveKind::Cubic, None, 1.0);
        let at: Vec<f64> = nth_path(&l, 0)
            .and_then(|p| p.stroke.as_ref())
            .map(|s| s.points.iter().map(|q| q.at).collect())
            .unwrap();
        assert_eq!(at, [0.5, 1.0, 1.5, 2.0]);
    }
}
