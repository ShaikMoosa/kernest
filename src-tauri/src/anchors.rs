//! Anchor and component-alignment commands. Each edit is composed with the
//! alignment it triggers, so one undo step restores both the edit and the
//! components that moved because of it.

use kernest_core::anchors;
use kernest_core::model::{Anchor, Font, Layer, Shape};
use serde::{Deserialize, Serialize};

use crate::commands::{
    doc_mut, ensure_glyph_unlocked, layer_view_of, lock, status, CmdResult, DocStatus, Document,
    LayerView,
};
use crate::docs::Doc;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnchorMove {
    name: String,
    dx: f64,
    dy: f64,
}

/// A mark in the cloud around a selected anchor: its outlines, placed on that anchor.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudMarkView {
    glyph: String,
    svg: String,
    dx: f64,
    dy: f64,
}

/// A glyph made to be reused, with its picture for the Parts tab (SMO-538).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartView {
    name: String,
    /// `accents`, `blocks`, `ends` or `brushes`.
    group: &'static str,
    svg: String,
    /// min x, min y, max x, max y; absent while nothing is drawn.
    bounds: Option<[f64; 4]>,
    /// Smart parts take values that stretch them.
    stretches: bool,
    /// The anchors it attaches by, without their underscore.
    attaches: Vec<String>,
}

/// Which group of the Parts tab a glyph belongs to; `None` when it isn't a part.
fn part_group(g: &kernest_core::model::Glyph) -> Option<&'static str> {
    let starts = |p: &str| g.name.starts_with(p);
    if starts("_corner") || starts("_cap") || starts("_segment") {
        Some("ends")
    } else if starts("_brush") {
        Some("brushes")
    } else if starts("_") || g.is_smart() {
        Some("blocks")
    } else if g.category() == kernest_core::glyphdata::Category::Mark {
        Some("accents")
    } else {
        None
    }
}

fn part_views(font: &Font, master_id: &str) -> Vec<PartView> {
    font.glyphs
        .iter()
        .filter_map(|g| {
            let group = part_group(g)?;
            let layer = g.layer(master_id)?;
            Some(PartView {
                name: g.name.clone(),
                group,
                svg: kernest_core::geometry::svg_path(font, layer),
                bounds: kernest_core::geometry::bounds(font, layer)
                    .map(|r| [r.min_x, r.min_y, r.max_x, r.max_y]),
                stretches: g.is_smart(),
                attaches: layer
                    .anchors
                    .iter()
                    .filter_map(|a| a.name.strip_prefix('_').map(str::to_string))
                    .collect(),
            })
        })
        .collect()
}

#[tauri::command]
pub fn part_previews(state: Doc, master_id: String) -> CmdResult<Vec<PartView>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    Ok(part_views(&doc.font, &master_id))
}

#[derive(Serialize)]
pub struct PartSuggestion {
    name: String,
    character: char,
}

/// Accented glyphs the mark in `glyph` could also build.
#[tauri::command]
pub fn part_suggestions(state: Doc, glyph: String, mark: String) -> CmdResult<Vec<PartSuggestion>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    Ok(anchors::mark_suggestions(&doc.font, &mark, &glyph, 4)
        .into_iter()
        .map(|(name, character)| PartSuggestion { name, character })
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultAnchorsResult {
    /// How many of the named glyphs received anchors.
    updated: usize,
    status: DocStatus,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompositesResult {
    built: Vec<String>,
    skipped: Vec<String>,
    status: DocStatus,
}

/// The single layer that differs between two fonts, if exactly one does and
/// nothing else changed. Such edits undo as a layer change, not a font change.
fn lone_layer(before: &Font, after: &Font) -> Option<(String, String, Layer)> {
    let mut probe = after.clone();
    probe.glyphs = before.glyphs.clone();
    if probe != *before || before.glyphs.len() != after.glyphs.len() {
        return None;
    }
    let mut hit: Option<(String, String, Layer)> = None;
    for (b, a) in before.glyphs.iter().zip(&after.glyphs) {
        if b == a {
            continue;
        }
        if b.name != a.name || b.layers.len() != a.layers.len() || hit.is_some() {
            return None;
        }
        for (bl, al) in b.layers.iter().zip(&a.layers) {
            if bl == al {
                continue;
            }
            if hit.is_some() {
                return None;
            }
            hit = Some((a.name.clone(), al.key().to_string(), al.clone()));
        }
    }
    hit
}

/// Records an edit as one undo step and returns the addressed layer's view.
fn apply_edit(doc: &mut Document, next: Font, glyph: &str, key: &str) -> CmdResult<LayerView> {
    let changed = match lone_layer(&doc.font, &next) {
        Some((g, k, layer)) if g == glyph && k == key => doc
            .history
            .apply(&mut doc.font, &g, &k, layer)
            .map_err(|e| e.to_string())?,
        _ => doc
            .history
            .apply_font(&mut doc.font, next)
            .map_err(|e| e.to_string())?,
    };
    if changed {
        doc.revision += 1;
    }
    layer_view_of(doc, glyph, key)
}

fn finite(values: &[f64]) -> CmdResult<()> {
    if values.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err("An anchor has an invalid coordinate.".into())
    }
}

fn add_anchor_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    anchor: &Anchor,
    all_masters: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    finite(&[anchor.x, anchor.y])?;
    let next = anchors::add_anchor(&doc.font, glyph, key, anchor, all_masters)?;
    let next = anchors::align_dependents(&next, glyph)?;
    apply_edit(doc, next, glyph, key)
}

#[tauri::command]
pub fn add_anchor(
    state: Doc,
    glyph: String,
    master_id: String,
    name: String,
    x: f64,
    y: f64,
    all_masters: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    add_anchor_in(doc, &glyph, &master_id, &Anchor { name, x, y }, all_masters)
}

fn move_anchors_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    moves: &[AnchorMove],
    all_masters: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    for m in moves {
        finite(&[m.dx, m.dy])?;
    }
    let moves: Vec<(String, f64, f64)> =
        moves.iter().map(|m| (m.name.clone(), m.dx, m.dy)).collect();
    let next = anchors::move_anchors(&doc.font, glyph, key, &moves, all_masters)?;
    let next = anchors::align_dependents(&next, glyph)?;
    apply_edit(doc, next, glyph, key)
}

#[tauri::command]
pub fn move_anchors(
    state: Doc,
    glyph: String,
    master_id: String,
    moves: Vec<AnchorMove>,
    all_masters: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    move_anchors_in(doc, &glyph, &master_id, &moves, all_masters)
}

fn set_anchor_context_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    name: &str,
    context: Option<&str>,
    all_masters: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let next = anchors::set_anchor_context(&doc.font, glyph, key, name, context, all_masters)?;
    apply_edit(doc, next, glyph, key)
}

/// Sets (or with an empty context removes) a contextual anchor's context (SMO-50).
#[tauri::command]
pub fn set_anchor_context(
    state: Doc,
    glyph: String,
    master_id: String,
    name: String,
    context: Option<String>,
    all_masters: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    set_anchor_context_in(
        doc,
        &glyph,
        &master_id,
        &name,
        context.as_deref(),
        all_masters,
    )
}

fn rename_anchor_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    old: &str,
    new: &str,
    all_masters: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let next = anchors::rename_anchor(&doc.font, glyph, key, old, new, all_masters)?;
    let next = anchors::align_dependents(&next, glyph)?;
    apply_edit(doc, next, glyph, key)
}

#[tauri::command]
pub fn rename_anchor(
    state: Doc,
    glyph: String,
    master_id: String,
    old_name: String,
    new_name: String,
    all_masters: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    rename_anchor_in(doc, &glyph, &master_id, &old_name, &new_name, all_masters)
}

fn remove_anchors_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    names: &[String],
    all_masters: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let next = anchors::remove_anchors(&doc.font, glyph, key, names, all_masters)?;
    let next = anchors::align_dependents(&next, glyph)?;
    apply_edit(doc, next, glyph, key)
}

#[tauri::command]
pub fn remove_anchors(
    state: Doc,
    glyph: String,
    master_id: String,
    names: Vec<String>,
    all_masters: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    remove_anchors_in(doc, &glyph, &master_id, &names, all_masters)
}

fn reset_anchors_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    all_masters: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let next = anchors::reset_anchors(&doc.font, glyph, key, all_masters)?;
    let next = anchors::align_dependents(&next, glyph)?;
    apply_edit(doc, next, glyph, key)
}

#[tauri::command]
pub fn reset_anchors(
    state: Doc,
    glyph: String,
    master_id: String,
    all_masters: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    reset_anchors_in(doc, &glyph, &master_id, all_masters)
}

fn set_default_anchors_in(
    doc: &mut Document,
    glyphs: &[String],
) -> CmdResult<DefaultAnchorsResult> {
    let mut next = anchors::set_default_anchors(&doc.font, glyphs)?;
    let mut updated = 0;
    for name in glyphs {
        if doc.font.glyph(name) != next.glyph(name) {
            updated += 1;
        }
        next = anchors::align_dependents(&next, name)?;
    }
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(DefaultAnchorsResult {
        updated,
        status: status(doc),
    })
}

#[tauri::command]
pub fn set_default_anchors(state: Doc, glyphs: Vec<String>) -> CmdResult<DefaultAnchorsResult> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    set_default_anchors_in(doc, &glyphs)
}

/// The place in the layer's shapes of its `index`th component, which is how the
/// editor counts them: outlines can come before.
fn shape_index(font: &Font, glyph: &str, key: &str, index: usize) -> CmdResult<usize> {
    font.glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?
        .layer(key)
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{key}\"."))?
        .shapes
        .iter()
        .enumerate()
        .filter(|(_, s)| matches!(s, Shape::Component { .. }))
        .nth(index)
        .map(|(i, _)| i)
        .ok_or_else(|| "There is no such component.".into())
}

fn set_component_align_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    indices: &[usize],
    align: bool,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let mut next = doc.font.clone();
    for &index in indices {
        let at = shape_index(&next, glyph, key, index)?;
        let layer = next.glyph_mut(glyph).and_then(|g| g.layer_mut(key));
        if let Some(Shape::Component { align: a, .. }) = layer.and_then(|l| l.shapes.get_mut(at)) {
            *a = align;
        }
    }
    let next = anchors::align_glyph(&next, glyph)?;
    let next = anchors::align_dependents(&next, glyph)?;
    apply_edit(doc, next, glyph, key)
}

/// Turns automatic alignment on or off for the chosen components, as one step.
#[tauri::command]
pub fn set_component_align(
    state: Doc,
    glyph: String,
    master_id: String,
    indices: Vec<usize>,
    align: bool,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    set_component_align_in(doc, &glyph, &master_id, &indices, align)
}

fn set_component_anchor_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    index: usize,
    anchor: Option<&str>,
) -> CmdResult<LayerView> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let at = shape_index(&doc.font, glyph, key, index)?;
    let next = anchors::set_component_anchor(&doc.font, glyph, key, at, anchor)?;
    apply_edit(doc, next, glyph, key)
}

/// Sets which anchor a component attaches to, such as `top_viet` (empty: its plain
/// one), in every master (SMO-89).
#[tauri::command]
pub fn set_component_anchor(
    state: Doc,
    glyph: String,
    master_id: String,
    index: usize,
    anchor: Option<String>,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    set_component_anchor_in(doc, &glyph, &master_id, index, anchor.as_deref())
}

fn create_composites_in(
    doc: &mut Document,
    names: &[String],
    replace: bool,
) -> CmdResult<CompositesResult> {
    let r = anchors::create_composites(&doc.font, names, replace)?;
    if doc
        .history
        .apply_font(&mut doc.font, r.font)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(CompositesResult {
        built: r.built,
        skipped: r.skipped,
        status: status(doc),
    })
}

#[tauri::command]
pub fn create_composites(
    state: Doc,
    names: Vec<String>,
    replace: Option<bool>,
) -> CmdResult<CompositesResult> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    create_composites_in(doc, &names, replace.unwrap_or(false))
}

/// Adds a component to every master of the glyph (SMO-496).
#[tauri::command]
pub fn add_component_to_all(
    state: Doc,
    glyph: String,
    master_id: String,
    base: String,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    let next = anchors::add_component_to_all(&doc.font, &glyph, &base)?;
    apply_edit(doc, next, &glyph, &master_id)
}

/// Turns the chosen components of the shown layer into outlines, as one step
/// (SMO-496).
#[tauri::command]
pub fn decompose_components(
    state: Doc,
    glyph: String,
    master_id: String,
    mut indices: Vec<usize>,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    // Last first: taking one out doesn't renumber those before it.
    indices.sort_unstable_by(|a, b| b.cmp(a));
    indices.dedup();
    let mut next = doc.font.clone();
    for index in indices {
        next = anchors::decompose_component(&next, &glyph, &master_id, index)?;
    }
    apply_edit(doc, next, &glyph, &master_id)
}

/// Appearance › Mark Cloud: the marks that attach to `anchor`, drawn on it.
#[tauri::command]
pub fn mark_cloud(
    state: Doc,
    glyph: String,
    master_id: String,
    anchor: String,
) -> CmdResult<Vec<CloudMarkView>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let font = &doc.font;
    Ok(anchors::mark_cloud(font, &glyph, &master_id, &anchor, 24)
        .into_iter()
        .filter_map(|m| {
            let layer = font.glyph(&m.glyph)?.layer(&master_id)?;
            Some(CloudMarkView {
                svg: kernest_core::geometry::svg_path(font, layer),
                glyph: m.glyph,
                dx: m.dx,
                dy: m.dy,
            })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::glyphset::{add_glyphs, parse_glyph_list};
    use kernest_core::sample::sample_font;

    fn doc_with_accents() -> Document {
        let mut doc = Document::new(sample_font(), None);
        let r = add_glyphs(&doc.font, &parse_glyph_list("acutecomb Aacute").unwrap()).unwrap();
        doc.font = r.font;
        let next =
            anchors::set_default_anchors(&doc.font, &["A".into(), "acutecomb".into()]).unwrap();
        doc.font = next;
        let r = anchors::create_composites(&doc.font, &["Aacute".into()], false).unwrap();
        doc.font = r.font;
        doc
    }

    #[test]
    fn parts_are_grouped_and_marks_suggest_accented_glyphs() {
        let doc = doc_with_accents();
        let views = part_views(&doc.font, "m01");
        let acute = views.iter().find(|p| p.name == "acutecomb").unwrap();
        assert_eq!(acute.group, "accents");
        assert!(views.iter().all(|p| p.name != "A"));
        let found = anchors::mark_suggestions(&doc.font, "acutecomb", "Aacute", 4);
        // Aacute is built already, and lowercase is not offered next to a capital.
        assert_eq!(found.len(), 4);
        assert!(found.iter().all(|f| f.0 != "Aacute" && f.1.is_uppercase()));
        assert!(found.iter().any(|f| f.1 == '\u{c9}'), "{found:?}");
    }

    fn anchor<'a>(view: &'a LayerView, name: &str) -> &'a kernest_core::Anchor {
        view.anchors.iter().find(|a| a.name == name).unwrap()
    }

    /// SMO-89: the layer view offers the acute an alternate anchor of the A, and
    /// picking it moves the acute there and shows it as chosen.
    #[test]
    fn components_offer_and_take_alternate_anchors() {
        let mut doc = doc_with_accents();
        let top = anchor(&layer_view_of(&doc, "A", "m01").unwrap(), "top").clone();
        let a = doc.font.glyph_mut("A").unwrap().layer_mut("m01").unwrap();
        a.anchors.push(Anchor {
            name: "top_alt".into(),
            x: top.x + 100.0,
            y: top.y + 40.0,
        });
        let before = layer_view_of(&doc, "Aacute", "m01").unwrap();
        assert_eq!(before.components[1].anchor_choices, ["top_alt"]);
        assert!(before.components[0].anchor_choices.is_empty());
        let at = |doc: &Document| match &doc
            .font
            .glyph("Aacute")
            .unwrap()
            .layer("m01")
            .unwrap()
            .shapes[1]
        {
            Shape::Component { transform, .. } => (transform[4], transform[5]),
            _ => panic!(),
        };
        let (x0, y0) = at(&doc);
        let after = set_component_anchor_in(&mut doc, "Aacute", "m01", 1, Some("top_alt")).unwrap();
        assert_eq!(after.components[1].anchor.as_deref(), Some("top_alt"));
        let (x, y) = at(&doc);
        assert_eq!((x - x0, y - y0), (100.0, 40.0));
    }

    #[test]
    fn anchor_edits_round_trip_with_undo() {
        let mut doc = Document::new(sample_font(), None);
        let a = Anchor {
            name: "top".into(),
            x: 340.0,
            y: 700.0,
        };
        let v = add_anchor_in(&mut doc, "H", "m01", &a, false).unwrap();
        assert_eq!(anchor(&v, "top").x, 340.0);
        assert!(v.status.dirty && v.status.can_undo);

        let moves = vec![AnchorMove {
            name: "top".into(),
            dx: 10.0,
            dy: -20.0,
        }];
        let v = move_anchors_in(&mut doc, "H", "m01", &moves, false).unwrap();
        assert_eq!((anchor(&v, "top").x, anchor(&v, "top").y), (350.0, 680.0));

        let v = rename_anchor_in(&mut doc, "H", "m01", "top", "top_1", false).unwrap();
        assert!(v.anchors.iter().all(|a| a.name != "top"));
        assert_eq!(anchor(&v, "top_1").x, 350.0);

        let v = remove_anchors_in(&mut doc, "H", "m01", &["top_1".into()], false).unwrap();
        assert!(v.anchors.is_empty());

        // Each edit is one undo step, back to the untouched layer.
        for _ in 0..4 {
            doc.history.undo(&mut doc.font);
        }
        assert!(doc
            .font
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .anchors
            .is_empty());
        assert!(!doc.history.can_undo());
    }

    #[test]
    fn moving_a_base_anchor_realigns_composites_in_one_step() {
        let mut doc = doc_with_accents();
        let a_before = doc.font.glyph("A").unwrap().layer("m01").unwrap().clone();
        let before = doc
            .font
            .glyph("Aacute")
            .unwrap()
            .layer("m01")
            .unwrap()
            .clone();
        let top_x = a_before.anchors.iter().find(|a| a.name == "top").unwrap().x;
        let moves = vec![AnchorMove {
            name: "top".into(),
            dx: 25.0,
            dy: 0.0,
        }];
        let v = move_anchors_in(&mut doc, "A", "m01", &moves, false).unwrap();
        assert_eq!(anchor(&v, "top").x, top_x + 25.0);
        let after = doc.font.glyph("Aacute").unwrap().layer("m01").unwrap();
        let dx = match (&before.shapes[1], &after.shapes[1]) {
            (Shape::Component { transform: b, .. }, Shape::Component { transform: a, .. }) => {
                a[4] - b[4]
            }
            _ => panic!("expected components"),
        };
        assert_eq!(dx, 25.0);
        // One undo restores both the anchor and the component position.
        doc.history.undo(&mut doc.font);
        assert_eq!(
            doc.font.glyph("Aacute").unwrap().layer("m01").unwrap(),
            &before
        );
        assert_eq!(
            doc.font.glyph("A").unwrap().layer("m01").unwrap(),
            &a_before
        );
    }

    #[test]
    fn component_align_toggle_moves_and_restores() {
        let mut doc = doc_with_accents();
        let aligned = doc
            .font
            .glyph("Aacute")
            .unwrap()
            .layer("m01")
            .unwrap()
            .clone();
        let v = set_component_align_in(&mut doc, "Aacute", "m01", &[1], false).unwrap();
        assert!(!v.components[1].align);
        // Manual placement keeps the position; only the flag changes.
        let transform = |l: &Layer| match &l.shapes[1] {
            Shape::Component { transform, .. } => *transform,
            _ => panic!("expected a component"),
        };
        let manual = doc.font.glyph("Aacute").unwrap().layer("m01").unwrap();
        assert_eq!(transform(manual), transform(&aligned));
        let v = set_component_align_in(&mut doc, "Aacute", "m01", &[1], true).unwrap();
        assert!(v.components[1].align);
        assert!(set_component_align_in(&mut doc, "Aacute", "m01", &[9], true).is_err());
    }

    #[test]
    fn default_anchors_and_composites_commands() {
        let mut doc = Document::new(sample_font(), None);
        let r = add_glyphs(&doc.font, &parse_glyph_list("acutecomb").unwrap()).unwrap();
        doc.font = r.font;
        let r = set_default_anchors_in(&mut doc, &["A".into(), "acutecomb".into()]).unwrap();
        assert_eq!(r.updated, 2);
        assert!(r.status.can_undo);
        let r = set_default_anchors_in(&mut doc, &["A".into()]).unwrap();
        assert_eq!(r.updated, 0);

        let r = create_composites_in(&mut doc, &["Aacute".into(), "H".into()], false).unwrap();
        assert_eq!(r.built, vec!["Aacute"]);
        assert_eq!(r.skipped, vec!["H"]);
        let g = doc.font.glyph("Aacute").unwrap();
        assert_eq!(g.unicodes, vec![kernest_core::Codepoint(0xC1)]);
        let l = g.layer("m01").unwrap();
        assert_eq!(l.shapes.len(), 2);
        assert!(l.anchors.iter().any(|a| a.name == "top"));
        // The acute sits on A's top anchor, not at the origin.
        let acute = match &l.shapes[1] {
            Shape::Component { transform, .. } => transform,
            _ => panic!("expected a component"),
        };
        assert_ne!(acute[5], 0.0);
    }
}
