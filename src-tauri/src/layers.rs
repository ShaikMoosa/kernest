//! Commands for brace (intermediate) and bracket (alternate) layers. Each edit is one
//! undoable font-wide change.

use std::collections::BTreeMap;

use kernest_core::color::ColorStroke;
use kernest_core::color::{self, Paint};
use kernest_core::model::Shape;
use kernest_core::{geometry, layers, smart, AxisRange, Font, SmartAxis};
use serde::Serialize;

use crate::commands::{
    css_palette_at, doc_mut, ensure_glyph_unlocked, lock, status, AppState, CmdResult, DocStatus,
};
use crate::docs::Doc;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerInfo {
    /// What Edit View and the other layer commands use to address this layer.
    key: String,
    /// "master" | "brace" | "bracket" | "smart" | "color"
    kind: &'static str,
    /// e.g. "Regular", "{wght 550}", "[wght 600–]"
    label: String,
    master_id: String,
    master_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<BTreeMap<String, f64>>,
    /// A smart pole's position on the glyph's properties.
    #[serde(skip_serializing_if = "Option::is_none")]
    pole: Option<BTreeMap<String, f64>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    bracket: Vec<AxisRange>,
    /// A colour layer's paint.
    #[serde(skip_serializing_if = "Option::is_none")]
    paint: Option<Paint>,
    /// The layer's colour label as RGBA (SMO-52).
    #[serde(skip_serializing_if = "Option::is_none")]
    label_color: Option<[u8; 4]>,
}

/// Every layer of a glyph: master layers in master order, then brace and bracket layers.
#[tauri::command]
pub fn glyph_layers(state: Doc, glyph: String) -> CmdResult<Vec<LayerInfo>> {
    let mut guard = lock(&state)?;
    let font = &doc_mut(&mut guard)?.font;
    let g = font
        .glyph(&glyph)
        .ok_or_else(|| format!("No glyph named \"{glyph}\""))?;
    let master_name = |id: &str| font.master(id).map(|m| m.name.clone()).unwrap_or_default();
    let mut out: Vec<LayerInfo> = font
        .masters
        .iter()
        .filter_map(|m| g.layer(&m.id))
        .map(|l| LayerInfo {
            key: l.key().to_string(),
            kind: "master",
            label: master_name(&l.master_id),
            master_id: l.master_id.clone(),
            master_name: master_name(&l.master_id),
            location: None,
            pole: None,
            bracket: Vec::new(),
            paint: None,
            label_color: l.color_label.map(|c| c.rgba()),
        })
        .collect();
    out.extend(g.layers.iter().filter(|l| !l.is_master()).map(|l| {
        LayerInfo {
            key: l.key().to_string(),
            kind: if l.location.is_some() {
                "brace"
            } else if l.backup.is_some() {
                "backup"
            } else if l.smart.is_some() {
                "smart"
            } else if l.color.is_some() {
                "color"
            } else {
                "bracket"
            },
            // Colour layers are numbered from the bottom of their master's stack.
            label: match &l.color {
                Some(_) => g
                    .color_layers(&l.master_id)
                    .position(|x| x.key() == l.key())
                    .map(|i| (i + 1).to_string())
                    .unwrap_or_default(),
                None => l.backup.clone().or_else(|| l.label()).unwrap_or_default(),
            },
            master_id: l.master_id.clone(),
            master_name: master_name(&l.master_id),
            location: l.location.clone(),
            pole: l.smart.clone(),
            bracket: l.bracket.clone(),
            paint: l.color.as_ref().map(|c| c.paint.clone()),
            label_color: l.color_label.map(|c| c.rgba()),
        }
    }));
    Ok(out)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerAdded {
    key: String,
    status: DocStatus,
}

fn apply(
    state: &AppState,
    glyph: &str,
    f: impl FnOnce(&Font) -> Result<(Font, String), String>,
) -> CmdResult<LayerAdded> {
    let mut guard = lock(state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let (next, key) = f(&doc.font)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(LayerAdded {
        key,
        status: status(doc),
    })
}

/// Adds a brace layer at `location` (design units by axis tag), shown with `master_id`.
#[tauri::command]
pub fn add_brace_layer(
    state: Doc,
    glyph: String,
    master_id: String,
    location: BTreeMap<String, f64>,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        layers::add_brace_layer(f, &glyph, &master_id, &location)
    })
}

/// Adds an alternate: bracket layers with `ranges` for every master.
#[tauri::command]
pub fn add_bracket_layers(
    state: Doc,
    glyph: String,
    master_id: String,
    ranges: Vec<AxisRange>,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        layers::add_bracket_layers(f, &glyph, &master_id, &ranges)
    })
}

/// Moves a brace layer (`location`) or changes an alternate's ranges (`ranges`).
#[tauri::command]
pub fn update_layer_position(
    state: Doc,
    glyph: String,
    key: String,
    location: Option<BTreeMap<String, f64>>,
    ranges: Option<Vec<AxisRange>>,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        let next =
            layers::update_layer_position(f, &glyph, &key, location.as_ref(), ranges.as_deref())?;
        Ok((next, key.clone()))
    })
}

/// Gives a glyph smart axes (an empty list makes it an ordinary glyph again),
/// renames them and moves its poles, as one step.
#[tauri::command]
pub fn set_smart_axes(
    state: Doc,
    glyph: String,
    axes: Vec<SmartAxis>,
    renames: Option<BTreeMap<String, String>>,
    poles: Option<BTreeMap<String, BTreeMap<String, f64>>>,
) -> CmdResult<DocStatus> {
    let r = apply(&state, &glyph, |f| {
        let next = smart::set_smart_settings(
            f,
            &glyph,
            axes,
            &renames.unwrap_or_default(),
            &poles.unwrap_or_default(),
        )?;
        Ok((next, String::new()))
    })?;
    Ok(r.status)
}

/// The smart glyph drawn at one set of property values.
#[derive(Serialize)]
pub struct SmartShape {
    svg: String,
    anchors: Vec<[f64; 2]>,
}

#[derive(Serialize)]
pub struct SmartPoleView {
    key: String,
    values: BTreeMap<String, f64>,
    /// Its points pair up with the master layer's, so the two can be mixed.
    matches: bool,
}

#[derive(Serialize)]
pub struct SmartUse {
    name: String,
    character: Option<char>,
}

/// Everything the stretch screen shows (SMO-538).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartStretchView {
    axes: Vec<SmartAxis>,
    poles: Vec<SmartPoleView>,
    /// One per entry asked for.
    shapes: Vec<SmartShape>,
    /// min x, min y, max x, max y over every shape, so they share a scale.
    bounds: Option<[f64; 4]>,
    used_in: Vec<SmartUse>,
}

fn smart_view_of(
    font: &Font,
    glyph: &str,
    master_id: &str,
    values: &[BTreeMap<String, f64>],
) -> CmdResult<SmartStretchView> {
    let g = font
        .glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    let master = g
        .layer(master_id)
        .ok_or_else(|| format!("There is no master \"{master_id}\"."))?;
    let poles = g
        .smart_layers()
        .filter(|l| l.master_id == master_id)
        .map(|l| SmartPoleView {
            key: l.key().to_string(),
            values: l.smart.clone().unwrap_or_default(),
            matches: smart::pole_matches(master, l),
        })
        .collect();
    let mut bounds: Option<[f64; 4]> = None;
    let shapes = values
        .iter()
        .filter_map(|v| smart::instance(font, glyph, master_id, v))
        .map(|layer| {
            if let Some(r) = geometry::bounds(font, &layer) {
                let b = bounds.get_or_insert([r.min_x, r.min_y, r.max_x, r.max_y]);
                *b = [
                    b[0].min(r.min_x),
                    b[1].min(r.min_y),
                    b[2].max(r.max_x),
                    b[3].max(r.max_y),
                ];
            }
            SmartShape {
                svg: geometry::svg_path(font, &layer),
                anchors: layer.anchors.iter().map(|a| [a.x, a.y]).collect(),
            }
        })
        .collect();
    let used_in = font
        .glyphs
        .iter()
        .filter(|other| {
            other.layers.iter().any(|l| {
                l.shapes
                    .iter()
                    .any(|s| matches!(s, Shape::Component { base, .. } if base == glyph))
            })
        })
        .map(|other| SmartUse {
            name: other.name.clone(),
            character: other.unicodes.first().and_then(|u| char::from_u32(u.0)),
        })
        .collect();
    Ok(SmartStretchView {
        axes: g.smart_axes.clone(),
        poles,
        shapes,
        bounds,
        used_in,
    })
}

#[tauri::command]
pub fn smart_view(
    state: Doc,
    glyph: String,
    master_id: String,
    values: Vec<BTreeMap<String, f64>>,
) -> CmdResult<SmartStretchView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    smart_view_of(&doc.font, &glyph, &master_id, &values)
}

/// Adds a smart pole layer for `master_id` at `pole` (axis name → value).
#[tauri::command]
pub fn add_smart_pole(
    state: Doc,
    glyph: String,
    master_id: String,
    pole: BTreeMap<String, f64>,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        smart::add_pole(f, &glyph, &master_id, &pole)
    })
}

/// Removes a brace layer, or a whole alternate.
#[tauri::command]
pub fn remove_layer(state: Doc, glyph: String, key: String) -> CmdResult<DocStatus> {
    let r = apply(&state, &glyph, |f| {
        Ok((layers::remove_layer(f, &glyph, &key)?, String::new()))
    })?;
    Ok(r.status)
}

/// Saves the master layer's drawing as a backup named `name`.
#[tauri::command]
pub fn add_backup_layer(
    state: Doc,
    glyph: String,
    master_id: String,
    name: String,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        layers::add_backup(f, &glyph, &master_id, &name)
    })
}

/// Renames a backup layer.
#[tauri::command]
pub fn rename_backup_layer(
    state: Doc,
    glyph: String,
    key: String,
    name: String,
) -> CmdResult<DocStatus> {
    let r = apply(&state, &glyph, |f| {
        Ok((
            layers::rename_backup(f, &glyph, &key, &name)?,
            String::new(),
        ))
    })?;
    Ok(r.status)
}

/// Moves an extra layer before another of its master (empty: to the end).
#[tauri::command]
pub fn reorder_layer(
    state: Doc,
    glyph: String,
    key: String,
    before: String,
) -> CmdResult<DocStatus> {
    let r = apply(&state, &glyph, |f| {
        Ok((
            layers::reorder_layer(f, &glyph, &key, &before)?,
            String::new(),
        ))
    })?;
    Ok(r.status)
}

/// Swaps a backup's drawing with its master's.
#[tauri::command]
pub fn use_backup_layer(state: Doc, glyph: String, key: String) -> CmdResult<DocStatus> {
    let r = apply(&state, &glyph, |f| {
        Ok((layers::use_backup(f, &glyph, &key)?, String::new()))
    })?;
    Ok(r.status)
}

/// Adds a colour layer on top of the glyph's others, in every master.
#[tauri::command]
pub fn add_color_layer(state: Doc, glyph: String, master_id: String) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        color::add_color_layer(f, &glyph, &master_id)
    })
}

/// Sets a colour layer's paint (in every master).
#[tauri::command]
pub fn set_color_paint(
    state: Doc,
    glyph: String,
    key: String,
    paint: Paint,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        Ok((color::set_paint(f, &glyph, &key, paint)?, key.clone()))
    })
}

/// Sets a colour layer's paint in one master only, so colours can differ between masters.
#[tauri::command]
pub fn set_master_paint(
    state: Doc,
    glyph: String,
    key: String,
    master_id: String,
    paint: Paint,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        Ok((
            color::set_master_paint(f, &glyph, &key, &master_id, paint)?,
            key.clone(),
        ))
    })
}

/// Sets a colour layer's paint and stroke at once, in every master or (with
/// `master_id`) in one.
#[tauri::command]
pub fn set_color_style(
    state: Doc,
    glyph: String,
    key: String,
    master_id: Option<String>,
    paint: Paint,
    stroke: Option<ColorStroke>,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        let master = master_id.as_deref();
        let painted = match master {
            Some(m) => color::set_master_paint(f, &glyph, &key, m, paint)?,
            None => color::set_paint(f, &glyph, &key, paint)?,
        };
        let styled = color::set_stroke(&painted, &glyph, &key, master, stroke)?;
        Ok((styled, key.clone()))
    })
}

/// Names a colour layer, in every master.
#[tauri::command]
pub fn rename_color_layer(
    state: Doc,
    glyph: String,
    key: String,
    name: String,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        Ok((
            color::rename_color_layer(f, &glyph, &key, &name)?,
            key.clone(),
        ))
    })
}

/// Puts a copy of a colour layer just above it, in every master.
#[tauri::command]
pub fn duplicate_color_layer(state: Doc, glyph: String, key: String) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        color::duplicate_color_layer(f, &glyph, &key)
    })
}

/// Moves a colour layer to where another is in the stack (in every master).
#[tauri::command]
pub fn drag_color_layer(
    state: Doc,
    glyph: String,
    key: String,
    onto: String,
) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        Ok((
            color::drag_color_layer(f, &glyph, &key, &onto)?,
            key.clone(),
        ))
    })
}

/// Gives other glyphs this glyph's colours, as one undo step.
#[tauri::command]
pub fn copy_colors(state: Doc, glyph: String, targets: Vec<String>) -> CmdResult<ColorsCopied> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let (next, changed) = color::copy_colors(&doc.font, &glyph, &targets)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(ColorsCopied {
        changed,
        status: status(doc),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorsCopied {
    changed: usize,
    status: DocStatus,
}

/// A colour layer's paint in one master, with that master's effective palette.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterPaint {
    paint: Paint,
    stroke: Option<ColorStroke>,
    palette: Vec<String>,
}

/// Reads one master's paint for the colour layer at `key`'s stack position.
#[tauri::command]
pub fn master_color_paint(
    state: Doc,
    glyph: String,
    key: String,
    master_id: String,
) -> CmdResult<MasterPaint> {
    let mut guard = lock(&state)?;
    let font = &doc_mut(&mut guard)?.font;
    let info = color::master_info(font, &glyph, &key, &master_id)?;
    Ok(MasterPaint {
        paint: info.paint,
        stroke: info.stroke,
        palette: css_palette_at(font, &master_id),
    })
}

/// Moves a colour layer up or down the stack (in every master).
#[tauri::command]
pub fn move_color_layer(state: Doc, glyph: String, key: String, up: bool) -> CmdResult<LayerAdded> {
    apply(&state, &glyph, |f| {
        Ok((color::move_color_layer(f, &glyph, &key, up)?, key.clone()))
    })
}

#[cfg(test)]
mod stretch_tests {
    use super::*;
    use kernest_core::sample::sample_font;

    #[test]
    fn the_stretch_view_lists_poles_shapes_and_uses() {
        let axes = vec![SmartAxis {
            name: "Height".into(),
            min: 0.0,
            max: 100.0,
        }];
        let font = smart::set_smart_axes(&sample_font(), "H", axes).unwrap();
        let top = BTreeMap::from([("Height".to_string(), 100.0)]);
        let (font, key) = smart::add_pole(&font, "H", "m01", &top).unwrap();
        let view = smart_view_of(&font, "H", "m01", &[BTreeMap::new(), top]).unwrap();
        assert_eq!(view.poles.len(), 1);
        assert_eq!(view.poles[0].key, key);
        assert!(view.poles[0].matches);
        assert_eq!(view.shapes.len(), 2);
        assert!(view.bounds.is_some());
        assert!(view.used_in.is_empty());
    }
}
