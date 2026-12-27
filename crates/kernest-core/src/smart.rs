//! Smart components: components with their own axes.
//!
//! A *smart glyph* has smart axes (such as "Width" from 0 to 100). Its master layer
//! is the shape at every axis' minimum, and *pole layers* give the shape at other
//! positions (such as Width 100). A component of a smart glyph stores a value per
//! axis, and is drawn as the glyph interpolated between its poles at those values,
//! so one design can serve many glyphs at different sizes.
//!
//! Export turns smart components into outlines first ([`flatten_font`]), so the font
//! compiler only ever sees plain outlines and components.

use std::collections::BTreeMap;

use crate::designspace::{Location, VariationModel};
use crate::interpolate::{compare, rebuild, values, Interpolator};
use crate::model::{Font, Layer, Node, Path, Shape, SmartAxis};

type R<T> = Result<T, String>;

/// Smart-axis values as a normalised location: each axis' minimum is 0, maximum 1.
fn normalise(axes: &[SmartAxis], values: &BTreeMap<String, f64>) -> Location {
    axes.iter()
        .filter_map(|a| {
            let span = a.max - a.min;
            if span <= 0.0 {
                return None;
            }
            let v = values.get(&a.name).copied().unwrap_or(a.min);
            let n = (v - a.min) / span;
            (n != 0.0).then(|| (a.name.clone(), n))
        })
        .collect()
}

/// Whether a pole's points pair up with its master layer's, so the two can be mixed.
pub fn pole_matches(master: &Layer, pole: &Layer) -> bool {
    compare("pole", master, "master", pole).is_empty()
}

/// A plain copy of a layer for drawing (no layer id or position).
fn plain(l: &Layer, master_id: &str) -> Layer {
    let mut out = l.clone();
    out.master_id = master_id.to_string();
    out.id = None;
    out.location = None;
    out.bracket.clear();
    out.smart = None;
    out.color = None;
    out
}

/// The smart glyph `base` for master `master_id` at these axis values, interpolated
/// between the master layer and that master's pole layers. A glyph that isn't smart
/// (or whose poles don't match its master layer) gives its master layer.
pub fn instance(
    font: &Font,
    base: &str,
    master_id: &str,
    smart: &BTreeMap<String, f64>,
) -> Option<Layer> {
    let g = font.glyph(base)?;
    let master = g.layer(master_id)?;
    let poles: Vec<&Layer> = std::iter::once(master)
        .chain(g.smart_layers().filter(|l| l.master_id == master_id))
        .collect();
    if !g.is_smart() || poles.len() == 1 {
        return Some(plain(master, master_id));
    }
    if poles[1..]
        .iter()
        .any(|p| !compare("pole", master, "master", p).is_empty())
    {
        return Some(plain(master, master_id));
    }
    let empty = BTreeMap::new();
    let locs: Vec<Location> = poles
        .iter()
        .map(|l| normalise(&g.smart_axes, l.smart.as_ref().unwrap_or(&empty)))
        .collect();
    let order: Vec<String> = g.smart_axes.iter().map(|a| a.name.clone()).collect();
    let model = VariationModel::new(&locs, &order).ok()?;
    let vals: Vec<Vec<f64>> = poles.iter().map(|l| values(l)).collect();
    // A value past an end of its property carries the change on (extrapolation).
    let here = normalise(&g.smart_axes, smart);
    let at = if here.values().all(|v| (0.0..=1.0).contains(v)) {
        model.interpolate(&vals, &here)
    } else {
        model.extrapolate(&vals, &here)
    };
    Some(plain(&rebuild(master, &at), master_id))
}

/// The smart glyph `base` as used inside `owner` (a layer of another glyph): for a
/// master or alternate layer, that master's instance; for an intermediate layer, the
/// instances of all masters interpolated at its location.
pub fn instance_for(
    font: &Font,
    base: &str,
    owner: &Layer,
    smart: &BTreeMap<String, f64>,
) -> Option<Layer> {
    let Some(loc) = &owner.location else {
        return instance(font, base, &owner.master_id, smart);
    };
    let per_master: Vec<Layer> = font
        .masters
        .iter()
        .map(|m| instance(font, base, &m.id, smart))
        .collect::<Option<_>>()?;
    let template = &per_master[0];
    if per_master[1..]
        .iter()
        .any(|l| !compare("master", template, "master", l).is_empty())
    {
        return Some(template.clone());
    }
    let interp = Interpolator::new(font, loc).ok()?;
    let vals: Vec<Vec<f64>> = per_master.iter().map(values).collect();
    Some(plain(
        &rebuild(template, &interp.values(&vals)),
        &owner.master_id,
    ))
}

fn compose(o: &[f64; 6], i: &[f64; 6]) -> [f64; 6] {
    [
        o[0] * i[0] + o[2] * i[1],
        o[1] * i[0] + o[3] * i[1],
        o[0] * i[2] + o[2] * i[3],
        o[1] * i[2] + o[3] * i[3],
        o[0] * i[4] + o[2] * i[5] + o[4],
        o[1] * i[4] + o[3] * i[5] + o[5],
    ]
}

fn push_flat(
    font: &Font,
    owner: &Layer,
    shapes: &[Shape],
    t: [f64; 6],
    depth: usize,
    out: &mut Vec<Shape>,
) {
    for s in shapes {
        match s {
            Shape::Path(p) => out.push(Shape::Path(Path {
                name: p.name.clone(),
                locked: false,
                stroke: p.stroke.clone(),
                mask: p.mask,
                closed: p.closed,
                nodes: p
                    .nodes
                    .iter()
                    .map(|n| Node {
                        x: t[0] * n.x + t[2] * n.y + t[4],
                        y: t[1] * n.x + t[3] * n.y + t[5],
                        ..*n
                    })
                    .collect(),
            })),
            Shape::Component {
                base,
                transform,
                smart,
                align,
                anchor,
                locked,
            } => {
                let ct = compose(&t, transform);
                let is_smart = font.glyph(base).is_some_and(|g| g.is_smart());
                match (is_smart && depth < 16)
                    .then(|| instance_for(font, base, owner, smart))
                    .flatten()
                {
                    Some(inst) => push_flat(font, owner, &inst.shapes, ct, depth + 1, out),
                    None => out.push(Shape::Component {
                        base: base.clone(),
                        transform: ct,
                        smart: BTreeMap::new(),
                        align: *align,
                        anchor: anchor.clone(),
                        locked: *locked,
                    }),
                }
            }
        }
    }
}

/// The layer with every smart component replaced by its outlines (other components
/// are kept).
pub fn flatten_layer(font: &Font, layer: &Layer) -> Layer {
    let mut out = layer.clone();
    let mut shapes = Vec::with_capacity(layer.shapes.len());
    push_flat(
        font,
        layer,
        &layer.shapes,
        crate::model::IDENTITY,
        0,
        &mut shapes,
    );
    out.shapes = shapes;
    out
}

/// The layer with every component — smart or ordinary — replaced by its outlines,
/// transforms composed. Smart components resolve at the layer's own smart values
/// first; ordinary components recurse into the base glyph's layer for this master.
pub fn decompose_layer(font: &Font, layer: &Layer) -> Layer {
    let mut out = layer.clone();
    let mut shapes = Vec::with_capacity(layer.shapes.len());
    push_decomposed(
        font,
        layer,
        &layer.shapes,
        crate::model::IDENTITY,
        0,
        &mut shapes,
    );
    out.shapes = shapes;
    out
}

fn push_decomposed(
    font: &Font,
    owner: &Layer,
    shapes: &[Shape],
    t: [f64; 6],
    depth: usize,
    out: &mut Vec<Shape>,
) {
    for s in shapes {
        match s {
            Shape::Path(p) => out.push(Shape::Path(Path {
                name: p.name.clone(),
                locked: false,
                stroke: p.stroke.clone(),
                mask: p.mask,
                closed: p.closed,
                nodes: p
                    .nodes
                    .iter()
                    .map(|n| Node {
                        x: t[0] * n.x + t[2] * n.y + t[4],
                        y: t[1] * n.x + t[3] * n.y + t[5],
                        ..*n
                    })
                    .collect(),
            })),
            Shape::Component {
                base,
                transform,
                smart,
                ..
            } => {
                if depth > 32 {
                    continue;
                }
                let ct = compose(&t, transform);
                let is_smart = font.glyph(base).is_some_and(|g| g.is_smart());
                match (is_smart && depth < 16)
                    .then(|| instance_for(font, base, owner, smart))
                    .flatten()
                {
                    Some(inst) => push_decomposed(font, owner, &inst.shapes, ct, depth + 1, out),
                    None => {
                        if let Some(bl) = font.glyph(base).and_then(|g| g.layer(&owner.master_id)) {
                            push_decomposed(font, owner, &bl.shapes, ct, depth + 1, out);
                        }
                    }
                }
            }
        }
    }
}

/// The font with every smart component turned into outlines, as exported. Smart
/// glyphs themselves keep their master layers; their pole layers are dropped.
pub fn flatten_font(font: &Font) -> Font {
    let uses_smart = |l: &Layer| {
        l.shapes.iter().any(|s| {
            matches!(s, Shape::Component { base, .. } if font.glyph(base).is_some_and(|g| g.is_smart()))
        })
    };
    let mut f = font.clone();
    for g in &mut f.glyphs {
        for l in &mut g.layers {
            if uses_smart(l) {
                *l = flatten_layer(font, l);
            }
        }
        g.layers.retain(|l| l.smart.is_none());
        g.smart_axes.clear();
    }
    f
}

/// Gives `glyph` smart axes (replacing any). Pole positions and component values on
/// axes that no longer exist are dropped.
pub fn set_smart_axes(font: &Font, glyph: &str, axes: Vec<SmartAxis>) -> R<Font> {
    let mut seen = std::collections::HashSet::new();
    for a in &axes {
        if a.name.trim().is_empty() {
            return Err("Every smart axis needs a name.".into());
        }
        if !seen.insert(a.name.as_str()) {
            return Err(format!("The smart axis \"{}\" is used twice.", a.name));
        }
        if !(a.min.is_finite() && a.max.is_finite()) || a.min >= a.max {
            return Err(format!(
                "{}: the minimum must be below the maximum.",
                a.name
            ));
        }
    }
    let mut f = font.clone();
    let names: Vec<String> = axes.iter().map(|a| a.name.clone()).collect();
    let g = f
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    g.smart_axes = axes;
    for l in &mut g.layers {
        if let Some(p) = &mut l.smart {
            p.retain(|k, _| names.contains(k));
        }
    }
    // Poles left with no position (or all axes gone) are removed.
    g.layers.retain(|l| {
        l.smart
            .as_ref()
            .is_none_or(|p| !p.is_empty() && !names.is_empty())
    });
    for other in &mut f.glyphs {
        for l in &mut other.layers {
            for s in &mut l.shapes {
                if let Shape::Component { base, smart, .. } = s {
                    if base == glyph {
                        smart.retain(|k, _| names.contains(k));
                    }
                }
            }
        }
    }
    Ok(f)
}

/// Saves a smart glyph's settings in one step: its properties (axes), where
/// `renames` maps an old name to the new one, and the positions of its pole layers
/// by layer key. Poles at an end of a property follow that end when the range
/// changes, and renamed properties keep their poles, values and handle anchors.
pub fn set_smart_settings(
    font: &Font,
    glyph: &str,
    axes: Vec<SmartAxis>,
    renames: &BTreeMap<String, String>,
    poles: &BTreeMap<String, BTreeMap<String, f64>>,
) -> R<Font> {
    let before = font
        .glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?
        .smart_axes
        .clone();
    let mut f = font.clone();
    let new_name = |old: &str| renames.get(old).cloned().unwrap_or_else(|| old.into());
    let renamed = |map: &BTreeMap<String, f64>| -> BTreeMap<String, f64> {
        map.iter().map(|(k, v)| (new_name(k), *v)).collect()
    };
    let g = f.glyph_mut(glyph).expect("checked");
    for a in &mut g.smart_axes {
        a.name = new_name(&a.name);
    }
    for l in &mut g.layers {
        if let Some(pole) = &mut l.smart {
            *pole = renamed(pole);
            // A pole at an end stays at that end.
            for old in &before {
                let name = new_name(&old.name);
                let Some(new) = axes.iter().find(|a| a.name == name) else {
                    continue;
                };
                if let Some(v) = pole.get_mut(&name) {
                    if *v == old.max {
                        *v = new.max;
                    } else if *v == old.min {
                        *v = new.min;
                    }
                }
            }
        }
        for a in &mut l.anchors {
            if before.iter().any(|old| old.name == a.name) {
                a.name = new_name(&a.name);
            }
        }
    }
    for other in &mut f.glyphs {
        for l in &mut other.layers {
            for s in &mut l.shapes {
                if let Shape::Component { base, smart, .. } = s {
                    if base == glyph {
                        *smart = renamed(smart);
                    }
                }
            }
        }
    }
    let mut f = set_smart_axes(&f, glyph, axes)?;
    let g = f.glyph_mut(glyph).expect("checked");
    let axes = g.smart_axes.clone();
    for (key, pole) in poles {
        // A pole that lost its last property above is gone already.
        if let Some(p) = g.layer_mut(key).and_then(|l| l.smart.as_mut()) {
            *p = axes
                .iter()
                .map(|a| (a.name.clone(), pole.get(&a.name).copied().unwrap_or(a.min)))
                .collect();
        }
    }
    let mut taken: Vec<(String, Vec<f64>)> = Vec::new();
    for l in g.smart_layers() {
        let pole = l.smart.as_ref().expect("a smart layer");
        let mut at = Vec::with_capacity(axes.len());
        for a in &axes {
            let v = pole.get(&a.name).copied().unwrap_or(a.min);
            if !(a.min..=a.max).contains(&v) {
                return Err(format!(
                    "{} must be between {} and {}.",
                    a.name, a.min, a.max
                ));
            }
            at.push(v);
        }
        if axes.iter().zip(&at).all(|(a, v)| *v == a.min) {
            return Err("The master layer is already the pole at every axis' minimum.".into());
        }
        let here = (l.master_id.clone(), at);
        if taken.contains(&here) {
            return Err("This glyph already has a pole there.".into());
        }
        taken.push(here);
    }
    Ok(f)
}

/// Adds a pole layer to a smart glyph for `master_id` at `pole` (axis name → value),
/// starting as a copy of the master layer. Returns the font and the layer's key.
pub fn add_pole(
    font: &Font,
    glyph: &str,
    master_id: &str,
    pole: &BTreeMap<String, f64>,
) -> R<(Font, String)> {
    let mut f = font.clone();
    let g = f
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    if !g.is_smart() {
        return Err("Give the glyph smart axes first.".into());
    }
    let mut pos = BTreeMap::new();
    for a in &g.smart_axes {
        let v = pole.get(&a.name).copied().unwrap_or(a.min);
        if !v.is_finite() || v < a.min || v > a.max {
            return Err(format!(
                "{} must be between {} and {}.",
                a.name, a.min, a.max
            ));
        }
        pos.insert(a.name.clone(), v);
    }
    if g.smart_axes.iter().all(|a| pos[&a.name] == a.min) {
        return Err("The master layer is already the pole at every axis' minimum.".into());
    }
    if g.smart_layers()
        .any(|l| l.master_id == master_id && l.smart.as_ref() == Some(&pos))
    {
        return Err("This glyph already has a pole there.".into());
    }
    let mut l = g
        .layer(master_id)
        .ok_or_else(|| format!("\"{glyph}\" has no layer for that master."))?
        .clone();
    let id = g.new_layer_id(master_id);
    l.id = Some(id.clone());
    l.smart = Some(pos);
    l.location = None;
    l.bracket.clear();
    g.layers.push(l);
    Ok((f, id))
}

/// Sets a component's smart values (component `index` among the layer's components).
pub fn set_component_values(
    font: &Font,
    glyph: &str,
    key: &str,
    index: usize,
    smart: &BTreeMap<String, f64>,
) -> R<Layer> {
    let layer = font
        .glyph(glyph)
        .and_then(|g| g.layer(key))
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{key}\"."))?;
    let mut out = layer.clone();
    let comp = out
        .shapes
        .iter_mut()
        .filter(|s| matches!(s, Shape::Component { .. }))
        .nth(index)
        .ok_or("There is no such component.")?;
    let Shape::Component {
        base,
        smart: values,
        ..
    } = comp
    else {
        unreachable!()
    };
    let g = font
        .glyph(base)
        .ok_or_else(|| format!("There is no glyph named \"{base}\"."))?;
    let mut clean = BTreeMap::new();
    for a in &g.smart_axes {
        if let Some(v) = smart.get(&a.name) {
            if !v.is_finite() {
                return Err(format!("{}: enter a number.", a.name));
            }
            clean.insert(a.name.clone(), *v);
        }
    }
    *values = clean;
    Ok(out)
}

/// A handle for setting a smart axis on the canvas (S57): the smart glyph's anchor
/// named after the axis, where it sits at the current value and at the axis' ends,
/// in the coordinates of the glyph that uses the component.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartHandle {
    pub axis: String,
    pub at: [f64; 2],
    pub at_min: [f64; 2],
    pub at_max: [f64; 2],
    pub min: f64,
    pub max: f64,
    pub value: f64,
    /// A Width or Height handle on the component's bounding box (SMO-90): which edge
    /// it moves. `None` for a handle placed by an anchor.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub edge: Option<BoxEdge>,
    /// For a box handle: (axis value, edge position) at evenly spaced values, so a
    /// dragged edge gives the value even when the poles aren't spaced linearly.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub samples: Vec<[f64; 2]>,
}

/// The bounding box edge a Width or Height handle moves: the side that grows with
/// the value (the left or bottom one in a flipped component).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BoxEdge {
    Left,
    Right,
    Bottom,
    Top,
}

/// Evenly spaced values per box handle.
const BOX_SAMPLES: usize = 32;

/// The handles of a smart component: one per smart axis whose name is also the name
/// of an anchor in the smart glyph. `owner` is the layer using the component (for
/// its master and location), `transform` the component's own.
pub fn handles(
    font: &Font,
    base: &str,
    owner: &Layer,
    smart: &BTreeMap<String, f64>,
    transform: &[f64; 6],
) -> Vec<SmartHandle> {
    let Some(g) = font.glyph(base) else {
        return Vec::new();
    };
    let place = |vals: &BTreeMap<String, f64>, name: &str| -> Option<[f64; 2]> {
        let l = instance_for(font, base, owner, vals)?;
        let a = l.anchors.iter().find(|a| a.name == name)?;
        let t = transform;
        Some([
            t[0] * a.x + t[2] * a.y + t[4],
            t[1] * a.x + t[3] * a.y + t[5],
        ])
    };
    let mut out: Vec<SmartHandle> = g
        .smart_axes
        .iter()
        .filter_map(|axis| {
            let value = smart.get(&axis.name).copied().unwrap_or(axis.min);
            let mut lo = smart.clone();
            lo.insert(axis.name.clone(), axis.min);
            let mut hi = smart.clone();
            hi.insert(axis.name.clone(), axis.max);
            let at_min = place(&lo, &axis.name)?;
            let at_max = place(&hi, &axis.name)?;
            let at = place(smart, &axis.name)?;
            Some(SmartHandle {
                axis: axis.name.clone(),
                at,
                at_min,
                at_max,
                min: axis.min,
                max: axis.max,
                value,
                edge: None,
                samples: Vec::new(),
            })
        })
        .collect();
    out.extend(box_handles(font, base, owner, smart, transform, &out));
    out
}

/// Width and Height properties (SMO-90, Handbook 9.2.3): a smart axis named exactly
/// "Width" or "Height" (and with no anchor handle of its own) gets a handle on the
/// right or top edge of the component's bounding box. Dragging the edge sets the
/// value that makes the box reach it.
fn box_handles(
    font: &Font,
    base: &str,
    owner: &Layer,
    smart: &BTreeMap<String, f64>,
    transform: &[f64; 6],
    anchored: &[SmartHandle],
) -> Vec<SmartHandle> {
    let Some(g) = font.glyph(base) else {
        return Vec::new();
    };
    // The component's bounds in the using glyph, at the given values.
    let bounds_at = |vals: &BTreeMap<String, f64>| -> Option<[f64; 4]> {
        let l = instance_for(font, base, owner, vals)?;
        let b = crate::geometry::bounds(font, &l)?;
        let t = transform;
        let pts = [
            (b.min_x, b.min_y),
            (b.max_x, b.min_y),
            (b.min_x, b.max_y),
            (b.max_x, b.max_y),
        ]
        .map(|(x, y)| (t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]));
        let xs = pts.map(|p| p.0);
        let ys = pts.map(|p| p.1);
        Some([
            xs.iter().copied().fold(f64::INFINITY, f64::min),
            ys.iter().copied().fold(f64::INFINITY, f64::min),
            xs.iter().copied().fold(f64::NEG_INFINITY, f64::max),
            ys.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        ])
    };
    g.smart_axes
        .iter()
        .filter(|a| !anchored.iter().any(|h| h.axis == a.name))
        .filter_map(|axis| {
            let horizontal = match axis.name.as_str() {
                "Width" => true,
                "Height" => false,
                _ => return None,
            };
            let value = smart.get(&axis.name).copied().unwrap_or(axis.min);
            let at_value = |v: f64| {
                let mut vals = smart.clone();
                vals.insert(axis.name.clone(), v);
                bounds_at(&vals)
            };
            // The side that moves between the axis' ends.
            let (lo, hi) = (at_value(axis.min)?, at_value(axis.max)?);
            let edge = if horizontal {
                if (hi[2] - lo[2]).abs() >= (hi[0] - lo[0]).abs() {
                    BoxEdge::Right
                } else {
                    BoxEdge::Left
                }
            } else if (hi[3] - lo[3]).abs() >= (hi[1] - lo[1]).abs() {
                BoxEdge::Top
            } else {
                BoxEdge::Bottom
            };
            let point = |v: f64| -> Option<[f64; 2]> {
                let b = at_value(v)?;
                Some(match edge {
                    BoxEdge::Right => [b[2], (b[1] + b[3]) / 2.0],
                    BoxEdge::Left => [b[0], (b[1] + b[3]) / 2.0],
                    BoxEdge::Top => [(b[0] + b[2]) / 2.0, b[3]],
                    BoxEdge::Bottom => [(b[0] + b[2]) / 2.0, b[1]],
                })
            };
            let samples: Vec<[f64; 2]> = (0..=BOX_SAMPLES)
                .map(|k| {
                    let v = axis.min + (axis.max - axis.min) * k as f64 / BOX_SAMPLES as f64;
                    let p = point(v)?;
                    Some([v, if horizontal { p[0] } else { p[1] }])
                })
                .collect::<Option<_>>()?;
            Some(SmartHandle {
                axis: axis.name.clone(),
                at: point(value)?,
                at_min: point(axis.min)?,
                at_max: point(axis.max)?,
                min: axis.min,
                max: axis.max,
                value,
                edge: Some(edge),
                samples,
            })
        })
        .collect()
}

/// The axis value that puts a box handle's edge at `edge` (an x for Width, a y for
/// Height): read off the samples between their two nearest neighbours, so poles that
/// aren't spaced linearly still give the right value. Kept within the axis.
pub fn box_value(h: &SmartHandle, edge: f64) -> f64 {
    let s = &h.samples;
    if s.len() < 2 {
        return h.value;
    }
    let mut best: Option<(f64, f64)> = None; // (distance from the current value, value)
    for w in s.windows(2) {
        let ([v0, e0], [v1, e1]) = (w[0], w[1]);
        let (lo, hi) = if e0 <= e1 { (e0, e1) } else { (e1, e0) };
        if edge < lo || edge > hi {
            continue;
        }
        let v = if (e1 - e0).abs() < 1e-9 {
            v0
        } else {
            v0 + (edge - e0) / (e1 - e0) * (v1 - v0)
        };
        let d = (v - h.value).abs();
        if best.is_none_or(|(bd, _)| d < bd) {
            best = Some((d, v));
        }
    }
    let v = best.map(|(_, v)| v).unwrap_or_else(|| {
        // Past either end: the end whose edge is nearer.
        let first = s[0];
        let last = s[s.len() - 1];
        if (edge - first[1]).abs() <= (edge - last[1]).abs() {
            first[0]
        } else {
            last[0]
        }
    });
    v.clamp(h.min.min(h.max), h.max.max(h.min))
}

/// The axis value a handle dragged to `(x, y)` gives: the point projected onto the
/// line from the handle's minimum to its maximum position, kept within the axis.
pub fn handle_value(h: &SmartHandle, x: f64, y: f64) -> f64 {
    let (dx, dy) = (h.at_max[0] - h.at_min[0], h.at_max[1] - h.at_min[1]);
    let len2 = dx * dx + dy * dy;
    if len2 < 1e-12 {
        return h.value;
    }
    let t = (((x - h.at_min[0]) * dx + (y - h.at_min[1]) * dy) / len2).clamp(0.0, 1.0);
    h.min + t * (h.max - h.min)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::bounds;
    use crate::model::NodeKind;
    use crate::sample::sample_font;

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
        Shape::Path(Path {
            name: String::new(),
            locked: false,
            stroke: None,
            mask: false,
            closed: true,
            nodes: [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
                .into_iter()
                .map(|(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
        })
    }

    /// A smart "_stem": 80 wide, Height 0..100 → 300..700 units tall.
    fn with_stem() -> Font {
        use crate::glyphset::{add_glyphs, NewGlyph};
        let f = sample_font();
        let f = add_glyphs(
            &f,
            &[NewGlyph {
                name: "_stem".into(),
                codepoint: None,
            }],
        )
        .unwrap()
        .font;
        let axes = vec![SmartAxis {
            name: "Height".into(),
            min: 0.0,
            max: 100.0,
        }];
        let mut f = set_smart_axes(&f, "_stem", axes).unwrap();
        f.glyph_mut("_stem")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes = vec![rect(0.0, 0.0, 80.0, 300.0)];
        let (mut f, pole) = add_pole(
            &f,
            "_stem",
            "m01",
            &BTreeMap::from([("Height".into(), 100.0)]),
        )
        .unwrap();
        f.glyph_mut("_stem")
            .unwrap()
            .layer_mut(&pole)
            .unwrap()
            .shapes = vec![rect(0.0, 0.0, 80.0, 700.0)];
        f.validate().unwrap();
        f
    }

    #[test]
    fn components_take_their_shape_from_the_poles() {
        let mut f = with_stem();
        let i = f.glyph_mut("I").unwrap().layer_mut("m01").unwrap();
        i.shapes = vec![Shape::Component {
            base: "_stem".into(),
            transform: [1.0, 0.0, 0.0, 1.0, 85.0, 0.0],
            smart: BTreeMap::from([("Height".into(), 50.0)]),
            align: true,
            anchor: None,
            locked: false,
        }];
        // Height 50 → halfway between 300 and 700 tall.
        let b = bounds(&f, f.glyph("I").unwrap().layer("m01").unwrap()).unwrap();
        assert_eq!(
            (b.min_x, b.min_y, b.max_x, b.max_y),
            (85.0, 0.0, 165.0, 500.0)
        );
        // Changing the value through the edit function.
        let l = set_component_values(
            &f,
            "I",
            "m01",
            0,
            &BTreeMap::from([("Height".into(), 200.0)]),
        )
        .unwrap();
        f.glyph_mut("I").unwrap().layers[0] = l;
        let b = bounds(&f, f.glyph("I").unwrap().layer("m01").unwrap()).unwrap();
        assert_eq!(b.max_y, 1100.0, "a value past the end extrapolates");
        // Flattening for export gives the same outline as a plain path.
        let flat = flatten_font(&f);
        let l = flat.glyph("I").unwrap().layer("m01").unwrap();
        let Shape::Path(p) = &l.shapes[0] else {
            panic!("expected an outline")
        };
        let top = p.nodes.iter().map(|n| n.y).fold(f64::MIN, f64::max);
        assert_eq!(top, 1100.0);
        assert!(flat.glyph("_stem").unwrap().smart_layers().next().is_none());
        flat.validate().unwrap();
    }

    #[test]
    fn axes_and_poles_are_checked() {
        let f = with_stem();
        assert!(
            add_pole(
                &f,
                "_stem",
                "m01",
                &BTreeMap::from([("Height".into(), 100.0)])
            )
            .is_err(),
            "twice"
        );
        assert!(
            add_pole(&f, "_stem", "m01", &BTreeMap::new()).is_err(),
            "the master is the minimum pole"
        );
        assert!(
            add_pole(&f, "H", "m01", &BTreeMap::new()).is_err(),
            "not smart"
        );
        let bad = vec![SmartAxis {
            name: "W".into(),
            min: 5.0,
            max: 5.0,
        }];
        assert!(set_smart_axes(&f, "_stem", bad).is_err());
        // Removing the axis removes the pole.
        let f2 = set_smart_axes(&f, "_stem", vec![]).unwrap();
        assert_eq!(f2.glyph("_stem").unwrap().smart_layers().count(), 0);
        f2.validate().unwrap();
    }

    #[test]
    fn handles_follow_an_anchor_named_after_the_axis() {
        let mut f = with_stem();
        // An anchor "Height" on top of the stem in both poles.
        let g = f.glyph_mut("_stem").unwrap();
        for l in &mut g.layers {
            let top = match &l.shapes[0] {
                Shape::Path(p) => p.nodes.iter().map(|n| n.y).fold(f64::MIN, f64::max),
                _ => 0.0,
            };
            l.anchors = vec![crate::model::Anchor {
                name: "Height".into(),
                x: 40.0,
                y: top,
            }];
        }
        let owner = f.glyph("I").unwrap().layer("m01").unwrap().clone();
        let t = [1.0, 0.0, 0.0, 1.0, 85.0, 0.0];
        let hs = handles(
            &f,
            "_stem",
            &owner,
            &BTreeMap::from([("Height".into(), 50.0)]),
            &t,
        );
        assert_eq!(hs.len(), 1);
        let h = &hs[0];
        assert_eq!(
            (h.at, h.at_min, h.at_max),
            ([125.0, 500.0], [125.0, 300.0], [125.0, 700.0])
        );
        // Dragging to 600 high is three quarters of the way: Height 75.
        assert!((handle_value(h, 130.0, 600.0) - 75.0).abs() < 1e-9);
        assert_eq!(handle_value(h, 0.0, 9999.0), 100.0, "kept within the axis");
        // Without such an anchor, a "Height" axis gets a box handle instead (SMO-90).
        f.glyph_mut("_stem")
            .unwrap()
            .layers
            .iter_mut()
            .for_each(|l| l.anchors.clear());
        let hs = handles(&f, "_stem", &owner, &BTreeMap::new(), &t);
        assert_eq!(hs.len(), 1);
        assert_eq!(hs[0].edge, Some(BoxEdge::Top));
    }

    /// SMO-90 (Handbook 9.2.3): a smart axis named Height is set by dragging the top
    /// edge of the component's box, also with poles that aren't spaced linearly and in
    /// a flipped component. Other axis names get no box handle.
    #[test]
    fn width_and_height_follow_the_bounding_box() {
        let f = with_stem();
        let owner = f.glyph("I").unwrap().layer("m01").unwrap().clone();
        let t = [1.0, 0.0, 0.0, 1.0, 85.0, 0.0];
        let at50 = BTreeMap::from([("Height".into(), 50.0)]);
        let hs = handles(&f, "_stem", &owner, &at50, &t);
        assert_eq!(hs.len(), 1);
        let h = &hs[0];
        assert_eq!(h.edge, Some(BoxEdge::Top));
        assert_eq!(
            (h.at, h.at_min, h.at_max),
            ([125.0, 500.0], [125.0, 300.0], [125.0, 700.0])
        );
        assert_eq!(h.samples.len(), BOX_SAMPLES + 1);
        // Dragged to the pole's height: Height 100. Three quarters: 75. Past it: 100.
        assert!((box_value(h, 700.0) - 100.0).abs() < 1e-9);
        assert!((box_value(h, 600.0) - 75.0).abs() < 1e-9);
        assert_eq!(box_value(h, 9999.0), 100.0);
        assert_eq!(box_value(h, -50.0), 0.0);

        // A pole at Height 50 that is already 600 tall: 600 now means 50, not 75.
        let (mut g, mid) = add_pole(&f, "_stem", "m01", &at50).unwrap();
        g.glyph_mut("_stem")
            .unwrap()
            .layer_mut(&mid)
            .unwrap()
            .shapes = vec![rect(0.0, 0.0, 80.0, 600.0)];
        let h = &handles(&g, "_stem", &owner, &at50, &t)[0];
        assert!(
            (box_value(h, 600.0) - 50.0).abs() < 0.5,
            "{}",
            box_value(h, 600.0)
        );
        assert!(
            (box_value(h, 650.0) - 75.0).abs() < 0.5,
            "{}",
            box_value(h, 650.0)
        );

        // Flipped upside down: the bottom edge moves, and dragging it down grows it.
        let flipped = [1.0, 0.0, 0.0, -1.0, 85.0, 700.0];
        let h = &handles(&f, "_stem", &owner, &at50, &flipped)[0];
        assert_eq!(h.edge, Some(BoxEdge::Bottom));
        assert!((box_value(h, 0.0) - 100.0).abs() < 1e-9);

        // An axis with another name has no box handle.
        let mut other = f.clone();
        other.glyph_mut("_stem").unwrap().smart_axes[0].name = "Tall".into();
        for l in &mut other.glyph_mut("_stem").unwrap().layers {
            if let Some(s) = l.smart.as_mut() {
                if let Some(v) = s.remove("Height") {
                    s.insert("Tall".into(), v);
                }
            }
        }
        assert!(handles(&other, "_stem", &owner, &BTreeMap::new(), &t).is_empty());
    }

    fn height_of(f: &Font, values: &[(&str, f64)]) -> (f64, f64) {
        let smart = values.iter().map(|(n, v)| (n.to_string(), *v)).collect();
        let l = instance(f, "_stem", "m01", &smart).unwrap();
        let b = bounds(f, &l).unwrap();
        (b.max_x, b.max_y)
    }

    #[test]
    fn the_missing_corner_is_worked_out() {
        let mut axes = with_stem().glyph("_stem").unwrap().smart_axes.clone();
        axes.push(SmartAxis {
            name: "Width".into(),
            min: 0.0,
            max: 1.0,
        });
        let f = set_smart_axes(&with_stem(), "_stem", axes).unwrap();
        let pole = BTreeMap::from([("Width".into(), 1.0)]);
        let (mut f, key) = add_pole(&f, "_stem", "m01", &pole).unwrap();
        f.glyph_mut("_stem")
            .unwrap()
            .layer_mut(&key)
            .unwrap()
            .shapes = vec![rect(0.0, 0.0, 200.0, 300.0)];
        assert_eq!(
            height_of(&f, &[("Height", 100.0), ("Width", 1.0)]),
            (200.0, 700.0)
        );
    }

    #[test]
    fn settings_keep_poles_values_and_handles_through_changes() {
        let mut f = with_stem();
        // The handle anchor, in the master and the pole.
        for l in &mut f.glyph_mut("_stem").unwrap().layers {
            l.anchors = vec![crate::model::Anchor {
                name: "Height".into(),
                x: 0.0,
                y: 300.0,
            }];
        }
        let key = f
            .glyph("_stem")
            .unwrap()
            .smart_layers()
            .next()
            .unwrap()
            .key()
            .to_string();
        let tall = vec![SmartAxis {
            name: "Tall".into(),
            min: 0.0,
            max: 200.0,
        }];
        let renames = BTreeMap::from([("Height".into(), "Tall".into())]);
        let out = set_smart_settings(&f, "_stem", tall, &renames, &BTreeMap::new()).unwrap();
        out.validate().unwrap();
        // The pole at the old maximum is at the new one.
        assert_eq!(height_of(&out, &[("Tall", 200.0)]).1, 700.0);
        let g = out.glyph("_stem").unwrap();
        assert_eq!(g.layer("m01").unwrap().anchors[0].name, "Tall");

        // Moving the pole: positions must be inside the range and not the master's.
        let axes = g.smart_axes.clone();
        let move_to = |v: f64| {
            let poles = BTreeMap::from([(key.clone(), BTreeMap::from([("Tall".into(), v)]))]);
            set_smart_settings(&out, "_stem", axes.clone(), &BTreeMap::new(), &poles)
        };
        assert_eq!(
            height_of(&move_to(100.0).unwrap(), &[("Tall", 100.0)]).1,
            700.0
        );
        assert!(move_to(0.0).is_err());
        assert!(move_to(300.0).is_err());
    }
}
