//! Master compatibility at a glance (SMO-63, Glyphs Handbook 10.5.4): every master and
//! intermediate layer of a glyph, shape by shape and segment by segment, marked
//! compatible, suspicious or incompatible against the layer being edited.
//!
//! - A segment is **incompatible** when another layer lacks it or draws it as a line
//!   where this one has a curve (or the other way round).
//! - It is **suspicious** when it points more than 20° away from the same segment in
//!   the reference layer, which usually means a node is missing or in the wrong place.
//! - A component is incompatible when another layer has another glyph (or nothing) in
//!   its place; an anchor when some layer doesn't have it.

use serde::Serialize;

use crate::model::{Font, Layer, NodeKind, Shape};

type R<T> = Result<T, String>;

/// How far apart, in degrees, a segment may point between layers before it's flagged.
pub const ANGLE_LIMIT: f64 = 20.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Ok,
    Suspicious,
    Incompatible,
}

/// One segment: from an on-curve point through its handles to the next.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub from: [f64; 2],
    pub handles: Vec<[f64; 2]>,
    pub to: [f64; 2],
    pub status: Status,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathView {
    /// Position among the layer's shapes (paths and components), as drawn.
    pub index: usize,
    /// The first on-curve point, where the path starts.
    pub start: [f64; 2],
    /// The middle of the path's points.
    pub center: [f64; 2],
    pub closed: bool,
    /// The on-curve points, as (node index, position): where the path can start.
    pub points: Vec<(usize, [f64; 2])>,
    pub segments: Vec<Segment>,
    /// The worst status of its segments (incompatible if other layers lack the path).
    pub status: Status,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentView {
    pub index: usize,
    pub base: String,
    /// Its origin, where it sits.
    pub at: [f64; 2],
    pub status: Status,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnchorView {
    pub name: String,
    pub at: [f64; 2],
    /// Some layer of the glyph doesn't have this anchor.
    pub missing_elsewhere: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerView {
    /// The layer key: a master id or an intermediate layer's id.
    pub key: String,
    /// The master's name, or the intermediate layer's label.
    pub name: String,
    pub master: bool,
    pub paths: Vec<PathView>,
    pub components: Vec<ComponentView>,
    pub anchors: Vec<AnchorView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Compatibility {
    /// Masters in font order, then intermediate layers.
    pub layers: Vec<LayerView>,
    /// Nothing is incompatible (suspicious segments still allow interpolation).
    pub compatible: bool,
}

/// A path's segments as (kind is curve, from, handles, to), starting at its first
/// on-curve point; a closed path ends with the segment back to it.
/// A raw segment: whether it is a curve, its start, its handles and its end.
type RawSegment = (bool, [f64; 2], Vec<[f64; 2]>, [f64; 2]);

fn segments_of(nodes: &[crate::model::Node], closed: bool) -> Vec<RawSegment> {
    let Some(start) = nodes.iter().position(|n| n.kind != NodeKind::OffCurve) else {
        return Vec::new();
    };
    let n = nodes.len();
    let pt = |i: usize| [nodes[i % n].x, nodes[i % n].y];
    let mut out = Vec::new();
    let mut from = pt(start);
    let mut handles = Vec::new();
    let end = if closed { start + n } else { n };
    for i in start + 1..=end {
        if !closed && i >= n {
            break;
        }
        let node = &nodes[i % n];
        if node.kind == NodeKind::OffCurve {
            handles.push(pt(i));
            continue;
        }
        let to = pt(i);
        out.push((!handles.is_empty(), from, std::mem::take(&mut handles), to));
        from = to;
    }
    out
}

fn angle_between(a: [f64; 2], b: [f64; 2], c: [f64; 2], d: [f64; 2]) -> Option<f64> {
    let (u, v) = ([b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]]);
    if u[0].hypot(u[1]) < 1e-9 || v[0].hypot(v[1]) < 1e-9 {
        return None;
    }
    let diff = (v[1].atan2(v[0]) - u[1].atan2(u[0]))
        .to_degrees()
        .rem_euclid(360.0);
    Some(diff.min(360.0 - diff))
}

/// Whether the font's "Enforce Compatibility Check" parameter is switched to 0, which
/// turns off the markers for glyphs whose masters don't interpolate (SMO-494).
pub fn markers_off(font: &Font) -> bool {
    font.info
        .custom_parameters
        .iter()
        .any(|p| p.name == "Enforce Compatibility Check" && !p.disabled && p.value.trim() == "0")
}

/// The compatibility of `glyph` across its masters and intermediate layers, judged
/// against the layer `reference` (the one being edited; a master id or layer id).
pub fn master_compatibility(font: &Font, glyph: &str, reference: &str) -> R<Compatibility> {
    let g = font
        .glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    let mut layers: Vec<(&Layer, String, bool)> = font
        .masters
        .iter()
        .filter_map(|m| g.layer(&m.id).map(|l| (l, m.name.clone(), true)))
        .collect();
    layers.extend(
        g.brace_layers()
            .map(|l| (l, l.label().unwrap_or_default(), false)),
    );
    let reference = layers
        .iter()
        .position(|(l, _, _)| l.key() == reference)
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{reference}\"."))?;

    type Segs = Vec<RawSegment>;
    // Per layer: (shape index, segments) for paths, (shape index, base) for components.
    let paths: Vec<Vec<(usize, Segs, bool)>> = layers
        .iter()
        .map(|(l, _, _)| {
            l.shapes
                .iter()
                .enumerate()
                .filter_map(|(i, s)| match s {
                    Shape::Path(p) => Some((i, segments_of(&p.nodes, p.closed), p.closed)),
                    _ => None,
                })
                .collect()
        })
        .collect();
    let comps: Vec<Vec<(usize, &str)>> = layers
        .iter()
        .map(|(l, _, _)| {
            l.shapes
                .iter()
                .enumerate()
                .filter_map(|(i, s)| match s {
                    Shape::Component { base, .. } => Some((i, base.as_str())),
                    _ => None,
                })
                .collect()
        })
        .collect();

    // Status of segment `j` of the `k`-th path, the same in every layer.
    let seg_status = |k: usize, j: usize| -> Status {
        let reference_seg = paths[reference].get(k).and_then(|p| p.1.get(j));
        let mut worst = Status::Ok;
        for layer in &paths {
            let Some(seg) = layer.get(k).and_then(|p| p.1.get(j)) else {
                return Status::Incompatible;
            };
            let Some(r) = reference_seg else {
                return Status::Incompatible;
            };
            if seg.0 != r.0 {
                return Status::Incompatible;
            }
            if angle_between(r.1, r.3, seg.1, seg.3).is_some_and(|a| a > ANGLE_LIMIT) {
                worst = Status::Suspicious;
            }
        }
        worst
    };
    let path_counts_match = paths.iter().all(|p| p.len() == paths[reference].len());
    let all_anchor_names: Vec<Vec<&str>> = layers
        .iter()
        .map(|(l, _, _)| l.anchors.iter().map(|a| a.name.as_str()).collect())
        .collect();

    let mut compatible = path_counts_match;
    let mut out = Vec::new();
    for (li, (layer, name, master)) in layers.iter().enumerate() {
        let mut pv = Vec::new();
        for (k, (index, segs, closed)) in paths[li].iter().enumerate() {
            let counts_match = paths
                .iter()
                .all(|p| p.get(k).is_some_and(|q| q.1.len() == segs.len()));
            let segments: Vec<Segment> = segs
                .iter()
                .enumerate()
                .map(|(j, (_, from, handles, to))| Segment {
                    from: *from,
                    handles: handles.clone(),
                    to: *to,
                    status: seg_status(k, j),
                })
                .collect();
            let mut status = segments
                .iter()
                .map(|s| s.status)
                .max()
                .unwrap_or(Status::Ok);
            if !counts_match || paths.iter().any(|p| p.get(k).is_none()) {
                status = Status::Incompatible;
            }
            if status == Status::Incompatible {
                compatible = false;
            }
            let pts: Vec<[f64; 2]> = segs.iter().flat_map(|s| [s.1, s.3]).collect();
            let (min, max) = pts.iter().fold(
                ([f64::MAX, f64::MAX], [f64::MIN, f64::MIN]),
                |(lo, hi), p| {
                    (
                        [lo[0].min(p[0]), lo[1].min(p[1])],
                        [hi[0].max(p[0]), hi[1].max(p[1])],
                    )
                },
            );
            pv.push(PathView {
                index: *index,
                start: segs.first().map(|s| s.1).unwrap_or([0.0, 0.0]),
                center: if pts.is_empty() {
                    [0.0, 0.0]
                } else {
                    [(min[0] + max[0]) / 2.0, (min[1] + max[1]) / 2.0]
                },
                closed: *closed,
                points: match layer.shapes.get(*index) {
                    Some(Shape::Path(p)) => p
                        .nodes
                        .iter()
                        .enumerate()
                        .filter(|(_, n)| n.kind != NodeKind::OffCurve)
                        .map(|(i, n)| (i, [n.x, n.y]))
                        .collect(),
                    _ => Vec::new(),
                },
                segments,
                status,
            });
        }
        let components = comps[li]
            .iter()
            .enumerate()
            .map(|(k, (index, base))| {
                let same = comps.iter().all(|c| c.get(k).is_some_and(|x| x.1 == *base))
                    && comps.iter().all(|c| c.len() == comps[li].len());
                if !same {
                    compatible = false;
                }
                let at = match &layer.shapes[*index] {
                    Shape::Component { transform, .. } => [transform[4], transform[5]],
                    _ => [0.0, 0.0],
                };
                ComponentView {
                    index: *index,
                    base: base.to_string(),
                    at,
                    status: if same {
                        Status::Ok
                    } else {
                        Status::Incompatible
                    },
                }
            })
            .collect();
        let anchors = layer
            .anchors
            .iter()
            .map(|a| AnchorView {
                name: a.name.clone(),
                at: [a.x, a.y],
                missing_elsewhere: !all_anchor_names
                    .iter()
                    .all(|n| n.contains(&a.name.as_str())),
            })
            .collect();
        out.push(LayerView {
            key: layer.key().to_string(),
            name: name.clone(),
            master: *master,
            paths: pv,
            components,
            anchors,
        });
    }
    Ok(Compatibility {
        layers: out,
        compatible,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Anchor, Axis, Node, Path};
    use std::collections::BTreeMap;

    fn triangle(top_x: f64) -> Shape {
        Shape::Path(Path {
            name: String::new(),
            closed: true,
            nodes: vec![
                Node::new(0.0, 0.0, NodeKind::Line),
                Node::new(100.0, 0.0, NodeKind::Line),
                Node::new(top_x, 300.0, NodeKind::Line),
            ],
            locked: false,
            stroke: None,
            mask: false,
        })
    }

    fn two_masters() -> Font {
        let mut f = crate::sample::sample_font();
        f = crate::structure::set_axes(
            &f,
            vec![Axis {
                name: "Weight".into(),
                tag: "wght".into(),
                min: 400.0,
                default: 400.0,
                max: 700.0,
                hidden: false,
                map: Vec::new(),
                labels: Vec::new(),
            }],
        )
        .unwrap();
        let (mut f, bold) = crate::structure::add_master(
            &f,
            "m01",
            "Bold",
            &BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        for (key, x) in [("m01", 50.0), (bold.as_str(), 60.0)] {
            let l = f.glyph_mut("H").unwrap().layer_mut(key).unwrap();
            l.shapes = vec![
                triangle(x),
                Shape::component("I", [1.0, 0.0, 0.0, 1.0, 200.0, 0.0]),
            ];
            l.anchors = vec![Anchor {
                name: "top".into(),
                x: 50.0,
                y: 300.0,
            }];
        }
        f
    }

    fn bold(f: &Font) -> String {
        f.masters[1].id.clone()
    }

    /// Handbook 10.5.4 (Master Compatibility): a compatible glyph is all green, with
    /// each master's start points, components and anchors.
    #[test]
    fn compatible_masters_are_all_ok() {
        let f = two_masters();
        let c = master_compatibility(&f, "H", "m01").unwrap();
        assert!(c.compatible);
        assert_eq!(
            c.layers.iter().map(|l| l.name.as_str()).collect::<Vec<_>>(),
            ["Regular", "Bold"]
        );
        let p = &c.layers[1].paths[0];
        assert_eq!((p.index, p.start, p.closed), (0, [0.0, 0.0], true));
        assert_eq!(p.segments.len(), 3, "two sides and the closing segment");
        assert!(p.segments.iter().all(|s| s.status == Status::Ok));
        assert_eq!(p.segments[1].to, [60.0, 300.0]);
        assert_eq!(c.layers[0].components[0].at, [200.0, 0.0]);
        assert!(!c.layers[0].anchors[0].missing_elsewhere);
    }

    /// A segment that turns more than 20° is suspicious; a curve against a line, or a
    /// missing node, is incompatible.
    #[test]
    fn turned_and_mismatched_segments_are_flagged() {
        let mut f = two_masters();
        let b = bold(&f);
        // Bold's top point swings far to the right: the sides turn by more than 20°.
        if let Shape::Path(p) = &mut f.glyph_mut("H").unwrap().layer_mut(&b).unwrap().shapes[0] {
            p.nodes[2].x = 400.0;
        }
        let c = master_compatibility(&f, "H", "m01").unwrap();
        assert!(c.compatible, "only suspicious");
        let segs = &c.layers[0].paths[0].segments;
        assert_eq!(
            segs.iter().map(|s| s.status).collect::<Vec<_>>(),
            [Status::Ok, Status::Suspicious, Status::Suspicious]
        );
        // A curve where Regular has a line.
        if let Shape::Path(p) = &mut f.glyph_mut("H").unwrap().layer_mut(&b).unwrap().shapes[0] {
            p.nodes[2].x = 60.0;
            p.nodes
                .insert(1, Node::new(50.0, -10.0, NodeKind::OffCurve));
            p.nodes
                .insert(2, Node::new(90.0, -10.0, NodeKind::OffCurve));
            p.nodes[3].kind = NodeKind::Curve;
        }
        let c = master_compatibility(&f, "H", "m01").unwrap();
        assert!(!c.compatible);
        assert_eq!(
            c.layers[1].paths[0].segments[0].status,
            Status::Incompatible
        );
        assert_eq!(c.layers[1].paths[0].segments[0].handles.len(), 2);
        assert_eq!(c.layers[0].paths[0].status, Status::Incompatible);
    }

    /// Different components, a missing path or a missing anchor are marked too.
    #[test]
    fn components_paths_and_anchors_must_match() {
        let mut f = two_masters();
        let b = bold(&f);
        let l = f.glyph_mut("H").unwrap().layer_mut(&b).unwrap();
        l.shapes[1] = Shape::component("O", [1.0, 0.0, 0.0, 1.0, 200.0, 0.0]);
        l.anchors.clear();
        let c = master_compatibility(&f, "H", &b).unwrap();
        assert!(!c.compatible);
        assert_eq!(c.layers[0].components[0].status, Status::Incompatible);
        assert!(c.layers[0].anchors[0].missing_elsewhere);
        // A path only one master has.
        let mut g = two_masters();
        g.glyph_mut("H")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes
            .push(triangle(10.0));
        let c = master_compatibility(&g, "H", "m01").unwrap();
        assert!(!c.compatible);
        assert_eq!(c.layers[0].paths[1].status, Status::Incompatible);
        assert!(master_compatibility(&g, "nope", "m01").is_err());
        assert!(master_compatibility(&g, "H", "nope").is_err());
    }
}

#[cfg(test)]
mod marker_tests {
    use super::*;

    #[test]
    fn the_check_can_be_switched_off() {
        let mut f = crate::sample::sample_font();
        assert!(!markers_off(&f));
        f.info
            .custom_parameters
            .push(crate::model::CustomParameter {
                name: "Enforce Compatibility Check".into(),
                value: "0".into(),
                disabled: false,
            });
        assert!(markers_off(&f));
        f.info.custom_parameters[0].disabled = true;
        assert!(!markers_off(&f));
    }
}
