//! Commands for adding and removing glyphs (undoable as one font-wide change each).

use kernest_core::anchors::{composite_parts, create_composites};
use kernest_core::edit::component_creates_cycle;
use kernest_core::glyphdata::{
    codepoint_for_name, codepoints_for, name_for, GLYPH_SETS, LANGUAGES,
};
use kernest_core::glyphset::{
    add_glyphs as add, missing_glyphs as missing, parse_glyph_list, valid_name, NewGlyph, Recipe,
};
use kernest_core::groupsuggest::{self, Suggestion};
use kernest_core::kerning::GroupSide;
use kernest_core::model::{Codepoint, Font, Glyph};
use kernest_core::rename;
use kernest_core::smartfilter::{self, Filter};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

use crate::commands::{doc_mut, ensure_glyph_unlocked, lock, status, CmdResult, DocStatus};
use crate::docs::Doc;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddGlyphsResult {
    added: Vec<String>,
    /// Already in the font (same name or code point).
    skipped: Vec<String>,
    /// Recipe targets that already had something in them and were left alone.
    kept: Vec<String>,
    /// Glyphs built from their parts on request.
    built: usize,
    status: DocStatus,
}

/// What `text` (names, characters, U+ code points, recipes) and the chosen glyph
/// sets ask for. The first number counts the glyphs that were typed.
fn wanted(text: &str, glyph_sets: &[String]) -> CmdResult<(Vec<NewGlyph>, usize, Vec<Recipe>)> {
    let (text, recipes) = kernest_core::glyphset::split_recipes(text)?;
    let mut list = parse_glyph_list(&text)?;
    let typed = list.len();
    let mut names: HashSet<String> = list.iter().map(|g| g.name.clone()).collect();
    let ids: Vec<&str> = glyph_sets.iter().map(String::as_str).collect();
    for cp in codepoints_for(&ids) {
        let name = name_for(cp);
        if names.insert(name.clone()) {
            list.push(NewGlyph {
                name,
                codepoint: Some(cp),
            });
        }
    }
    Ok((list, typed, recipes))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowseRow {
    name: String,
    codepoint: Option<u32>,
    /// Typed by hand (or a recipe), rather than part of a glyph set.
    typed: bool,
    /// Given as a recipe such as `A+acutecomb=Aacute`.
    recipe: bool,
    in_font: bool,
    /// In the font with no outlines or components in any master.
    empty: bool,
    category: &'static str,
    script: String,
    /// What it can be built from, when every part is in the font or in this list.
    parts: Option<Vec<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowseSet {
    id: &'static str,
    name: &'static str,
    count: usize,
    missing: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Browse {
    rows: Vec<BrowseRow>,
    sets: Vec<BrowseSet>,
}

fn browse(font: &Font, text: &str, glyph_sets: &[String]) -> CmdResult<Browse> {
    let (mut list, mut typed, recipes) = wanted(text, glyph_sets)?;
    for r in &recipes {
        if !list.iter().any(|g| g.name == r.name) {
            list.insert(
                typed,
                NewGlyph {
                    name: r.name.clone(),
                    codepoint: codepoint_for_name(&r.name),
                },
            );
            typed += 1;
        }
    }
    let after = add(font, &list)?.font;
    let encoded: HashSet<u32> = font
        .glyphs
        .iter()
        .flat_map(|g| g.unicodes.iter().map(|u| u.0))
        .collect();
    let rows = list
        .into_iter()
        .enumerate()
        .map(|(i, g)| {
            let existing = font.glyph(&g.name);
            let parts = recipes
                .iter()
                .find(|r| r.name == g.name)
                .map(|r| r.parts.clone())
                .or_else(|| composite_parts(&after, &g.name))
                .filter(|parts| {
                    parts.iter().all(|p| {
                        after.glyph(p).is_some() && !component_creates_cycle(&after, &g.name, p)
                    })
                });
            let info = Glyph::new(
                g.name.clone(),
                g.codepoint.map(Codepoint).into_iter().collect(),
            );
            BrowseRow {
                in_font: existing.is_some() || g.codepoint.is_some_and(|cp| encoded.contains(&cp)),
                empty: existing
                    .is_some_and(|e| !e.locked && e.layers.iter().all(|l| l.shapes.is_empty())),
                typed: i < typed,
                recipe: recipes.iter().any(|r| r.name == g.name),
                category: info.category().label(),
                script: info.script(),
                parts,
                codepoint: g.codepoint,
                name: g.name,
            }
        })
        .collect();
    let sets = GLYPH_SETS
        .iter()
        .map(|s| {
            let cps = codepoints_for(&[s.id]);
            BrowseSet {
                id: s.id,
                name: s.name,
                count: cps.len(),
                missing: cps.iter().filter(|cp| !encoded.contains(cp)).count(),
            }
        })
        .collect();
    Ok(Browse { rows, sets })
}

/// The Add glyphs screen: what would be added, before adding it. Read-only.
#[tauri::command]
pub fn browse_glyphs(state: Doc, text: String, glyph_sets: Vec<String>) -> CmdResult<Browse> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    browse(&doc.font, &text, &glyph_sets)
}

/// Accents to build in the same undo step as adding.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Compose {
    /// Build the glyphs that get added.
    added: bool,
    /// Glyphs already in the font to build from their parts.
    existing: Vec<String>,
    /// Whether building those replaces their outlines.
    replace: bool,
}

/// Builds what `compose` asks for on top of `font`; `added` are the new glyphs.
fn composed(font: Font, added: &[String], compose: &Compose) -> Result<(Font, usize), String> {
    let mut next = font;
    let mut built = 0;
    let new: &[String] = if compose.added { added } else { &[] };
    for (names, replace) in [(new, false), (&compose.existing[..], compose.replace)] {
        if names.is_empty() {
            continue;
        }
        let r = create_composites(&next, names, replace)?;
        built += r.built.len();
        next = r.font;
    }
    Ok((next, built))
}

/// Adds the glyphs typed in `text` (names, characters, U+ code points) plus every
/// code point of the chosen glyph sets, leaving out the names in `without`.
#[tauri::command]
pub fn add_glyphs(
    state: Doc,
    text: String,
    glyph_sets: Vec<String>,
    replace: Option<bool>,
    without: Option<Vec<String>>,
    compose: Option<Compose>,
) -> CmdResult<AddGlyphsResult> {
    let (mut list, _, mut recipes) = wanted(&text, &glyph_sets)?;
    let without: HashSet<String> = without.unwrap_or_default().into_iter().collect();
    list.retain(|g| !without.contains(&g.name));
    recipes.retain(|r| !without.contains(&r.name));
    let compose = compose.unwrap_or_default();
    if list.is_empty() && recipes.is_empty() && compose.existing.is_empty() {
        return Err("Type glyph names or characters, or choose a glyph set.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let r = add(&doc.font, &list)?;
    let (next, built, kept) =
        kernest_core::anchors::build_recipes(&r.font, &recipes, replace.unwrap_or(false))?;
    let mut added = r.added;
    added.extend(built.into_iter().filter(|n| doc.font.glyph(n).is_none()));
    let (next, built) = composed(next, &added, &compose)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(AddGlyphsResult {
        added,
        skipped: r.skipped,
        kept,
        built,
        status: status(doc),
    })
}

/// Glyph › Update Glyph Info: category, script, production name and code point
/// follow the name again.
#[tauri::command]
pub fn update_glyph_info(state: Doc, names: Vec<String>) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = kernest_core::glyphset::update_info(&doc.font, &names);
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphInfoRow {
    #[serde(flatten)]
    row: kernest_core::glyphdata::InfoRow,
    in_font: bool,
}

/// Window › Glyph Info: the glyph database, with what the font already has marked.
#[tauri::command]
pub fn search_glyph_info(state: Doc, query: String) -> CmdResult<Vec<GlyphInfoRow>> {
    let guard = lock(&state)?;
    let font = guard.as_ref().map(|d| &d.font);
    Ok(kernest_core::glyphdata::search(&query, 200)
        .into_iter()
        .map(|row| GlyphInfoRow {
            in_font: font.is_some_and(|f| {
                f.glyphs
                    .iter()
                    .any(|g| g.name == row.name || g.unicodes.iter().any(|u| u.0 == row.unicode))
            }),
            row,
        })
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageCoverage {
    language: &'static str,
    /// The glyph sets that cover it.
    sets: &'static [&'static str],
    present: usize,
    total: usize,
}

/// Per-language coverage for the Font View sidebar; read-only.
#[tauri::command]
pub fn language_coverage(state: Doc) -> CmdResult<Vec<LanguageCoverage>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    Ok(kernest_core::glyphset::coverage(&doc.font)
        .into_iter()
        .map(|c| LanguageCoverage {
            language: c.language,
            sets: LANGUAGES
                .iter()
                .find(|l| l.name == c.language)
                .map_or(&[], |l| l.set_ids),
            present: c.present,
            total: c.total,
        })
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingGlyph {
    name: String,
    unicode: String,
}

/// The glyphs a language still needs; read-only, loaded when its row is opened.
#[tauri::command]
pub fn missing_glyphs(state: Doc, language: String) -> CmdResult<Vec<MissingGlyph>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    Ok(missing(&doc.font, &language)?
        .into_iter()
        .map(|g| MissingGlyph {
            name: g.name,
            unicode: g
                .codepoint
                .map(|cp| format!("{cp:04X}"))
                .unwrap_or_default(),
        })
        .collect())
}

/// Adds every glyph a language is missing, as one undoable step.
#[tauri::command]
pub fn add_missing(state: Doc, language: String) -> CmdResult<AddGlyphsResult> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let list = missing(&doc.font, &language)?;
    if list.is_empty() {
        return Ok(AddGlyphsResult {
            added: Vec::new(),
            skipped: Vec::new(),
            kept: Vec::new(),
            built: 0,
            status: status(doc),
        });
    }
    let r = add(&doc.font, &list)?;
    if doc
        .history
        .apply_font(&mut doc.font, r.font)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(AddGlyphsResult {
        added: r.added,
        skipped: r.skipped,
        kept: Vec::new(),
        built: 0,
        status: status(doc),
    })
}

/// Sets whether glyphs are exported (unexported glyphs, such as parts used only as
/// components, are left out of compiled fonts). One undoable step.
#[tauri::command]
pub fn set_glyph_export(state: Doc, names: Vec<String>, export: bool) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    set_glyph_export_in(doc, &names, export)?;
    Ok(status(doc))
}

fn set_glyph_export_in(
    doc: &mut crate::commands::Document,
    names: &[String],
    export: bool,
) -> CmdResult<()> {
    let mut next = doc.font.clone();
    for n in names {
        next.glyph_mut(n)
            .ok_or_else(|| format!("There is no glyph named \"{n}\"."))?
            .export = export;
    }
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(())
}

/// Sets a glyph's tags, as typed comma-separated in the info box or the list view.
/// One undoable step.
#[tauri::command]
pub fn set_glyph_tags(state: Doc, glyph: String, tags: Vec<String>) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = with_tags(&doc.font, &glyph, &tags)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Tags for several glyphs at once, in one undo step.
#[tauri::command]
pub fn set_glyphs_tags(state: Doc, names: Vec<String>, tags: Vec<String>) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let mut next = doc.font.clone();
    for name in &names {
        next = with_tags(&next, name, &tags)?;
    }
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Kerning groups for several glyphs at once, in one undo step. A side left out is
/// kept; an empty one is cleared.
#[tauri::command]
pub fn set_glyphs_groups(
    state: Doc,
    names: Vec<String>,
    left_group: Option<String>,
    right_group: Option<String>,
) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = with_groups(&doc.font, &names, left_group, right_group)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Space › Groups › Suggest groups (SMO-541): letters whose sides look alike.
#[tauri::command]
pub fn suggest_groups(state: Doc, side: GroupSide) -> CmdResult<Vec<Suggestion>> {
    let mut guard = lock(&state)?;
    Ok(groupsuggest::suggest(&doc_mut(&mut guard)?.font, side))
}

/// Puts the accepted suggestions' glyphs in their groups (one undoable step).
#[tauri::command]
pub fn accept_group_suggestions(
    state: Doc,
    side: GroupSide,
    suggestions: Vec<Suggestion>,
) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = groupsuggest::accept(&doc.font, side, &suggestions)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

fn with_groups(
    font: &Font,
    names: &[String],
    left: Option<String>,
    right: Option<String>,
) -> Result<Font, String> {
    let clean = |s: String| {
        let s = s.trim().trim_start_matches('@').to_string();
        if s.chars().any(char::is_whitespace) {
            return Err(format!("group name \"{s}\" cannot contain spaces"));
        }
        Ok((!s.is_empty()).then_some(s))
    };
    let left = left.map(clean).transpose()?;
    let right = right.map(clean).transpose()?;
    let mut next = font.clone();
    for name in names {
        let g = next
            .glyph_mut(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        if let Some(left) = &left {
            g.left_group.clone_from(left);
        }
        if let Some(right) = &right {
            g.right_group.clone_from(right);
        }
    }
    Ok(next)
}

/// Sets a glyph's Unicode values, as typed in the info box or the list view (empty
/// leaves it unencoded). With `take`, values used by other glyphs move over.
/// One undoable step.
#[tauri::command]
pub fn set_glyph_unicodes(
    state: Doc,
    glyph: String,
    unicodes: String,
    take: bool,
) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = kernest_core::glyphset::set_unicodes(&doc.font, &glyph, &unicodes, take)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Tags are trimmed; empty ones and repeats (first spelling wins) are dropped.
fn with_tags(font: &Font, name: &str, tags: &[String]) -> Result<Font, String> {
    let mut next = font.clone();
    let g = next
        .glyph_mut(name)
        .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
    let mut clean: Vec<String> = Vec::new();
    for tag in tags {
        let tag = tag.trim();
        if !tag.is_empty() && !clean.iter().any(|c| c == tag) {
            clean.push(tag.to_string());
        }
    }
    g.tags = clean;
    Ok(next)
}

/// Sets a glyph's note, as typed in Font View's list (SMO-55; empty clears it).
/// One undoable step.
#[tauri::command]
pub fn set_glyph_note(state: Doc, glyph: String, note: String) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = with_note(&doc.font, &glyph, &note)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

fn with_note(font: &Font, name: &str, note: &str) -> Result<Font, String> {
    let mut next = font.clone();
    let g = next
        .glyph_mut(name)
        .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
    g.note = Some(note.trim_end().to_string()).filter(|n| !n.trim().is_empty());
    Ok(next)
}

/// Sets a glyph's production name, as typed in the info box (empty clears it).
/// One undoable step.
#[tauri::command]
pub fn set_production_name(state: Doc, glyph: String, name: String) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    let next = with_production_name(&doc.font, &glyph, &name)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Sets a glyph property override (category, subCategory, case, script or sortName)
/// on the given glyphs; an empty value goes back to automatic. One undoable step.
#[tauri::command]
pub fn set_glyph_property(
    state: Doc,
    glyphs: Vec<String>,
    property: String,
    value: String,
) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = kernest_core::glyphprops::set(&doc.font, &glyphs, &property, &value)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Sets the colour label of the given glyphs, or of their layer `layer` (a master id
/// or layer key); `None` clears it. One undoable step.
#[tauri::command]
pub fn set_color_label(
    state: Doc,
    glyphs: Vec<String>,
    layer: Option<String>,
    label: Option<kernest_core::ColorLabel>,
) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next =
        kernest_core::glyphprops::set_color_label(&doc.font, &glyphs, layer.as_deref(), label)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Sets a glyph's writing direction (`LTR`, `RTL`, `BIDI`; empty for automatic).
/// One undoable step.
#[tauri::command]
pub fn set_writing_direction(state: Doc, glyph: String, direction: String) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    let dir =
        match direction.trim() {
            "" => None,
            d => Some(kernest_core::WritingDirection::parse(d).ok_or_else(|| {
                format!("\"{d}\" isn't a writing direction; use LTR, RTL or BIDI.")
            })?),
        };
    let mut next = doc.font.clone();
    next.glyph_mut(&glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?
        .direction = dir;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Sets one vertical metric of a glyph in a master: `advance` (vertical width),
/// `origin` (the vertical origin's height), `tsb` (moves the vertical origin) or
/// `bsb` (changes the advance). `reset` clears
/// the layer's own values so the defaults apply. One undoable step.
#[tauri::command]
pub fn set_vertical_metric(
    state: Doc,
    glyph: String,
    master_id: String,
    which: String,
    value: Option<f64>,
) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    let master = doc
        .font
        .master(&master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?
        .clone();
    let mut next = doc.font.clone();
    let font = doc.font.clone();
    let layer = next
        .glyph_mut(&glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?
        .layer_mut(&master_id)
        .ok_or_else(|| format!("Glyph \"{glyph}\" has no layer for this master."))?;
    let need = |v: Option<f64>| -> Result<f64, String> {
        v.filter(|v| v.is_finite())
            .ok_or_else(|| "Enter a number.".to_string())
    };
    let empty =
        || format!("Glyph \"{glyph}\" has no outline, so it has no top or bottom sidebearing.");
    match which.as_str() {
        "advance" => {
            let v = need(value)?;
            if v < 0.0 {
                return Err("The vertical width can't be negative.".into());
            }
            layer.vert_width = Some(v);
        }
        "origin" => kernest_core::vertical::set_origin(&master, layer, need(value)?),
        "tsb" => kernest_core::vertical::set_tsb(&font, &master, layer, need(value)?)
            .ok_or_else(empty)?,
        "bsb" => kernest_core::vertical::set_bsb(&font, &master, layer, need(value)?)
            .ok_or_else(empty)?,
        "reset" => {
            layer.vert_width = None;
            layer.vert_origin = None;
        }
        other => return Err(format!("Unknown vertical metric \"{other}\".")),
    }
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Production names follow the glyph-name rules and must not clash with the name
/// any other glyph exports under (its production name, or its own name).
fn with_production_name(font: &Font, name: &str, production: &str) -> Result<Font, String> {
    let production = production.trim();
    if font.glyph(name).is_none() {
        return Err(format!("There is no glyph named \"{name}\"."));
    }
    if !production.is_empty() {
        if !valid_name(production) {
            return Err(format!(
                "\"{production}\" can't be used as a production name."
            ));
        }
        if font.glyphs.iter().any(|o| {
            o.name != name && o.production_name.as_deref().unwrap_or(&o.name) == production
        }) {
            return Err(format!(
                "\"{production}\" is already used as a glyph name or production name."
            ));
        }
    }
    let mut next = font.clone();
    if let Some(g) = next.glyph_mut(name) {
        g.production_name = (!production.is_empty()).then(|| production.to_string());
    }
    Ok(next)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateResult {
    added: Vec<String>,
    status: DocStatus,
}

/// Glyph › Duplicate Glyph: copies named `a.001` right after each glyph.
#[tauri::command]
pub fn duplicate_glyphs(state: Doc, names: Vec<String>) -> CmdResult<DuplicateResult> {
    if names.is_empty() {
        return Err("Select the glyphs to duplicate.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let (next, added) = kernest_core::clipboard::duplicate(&doc.font, &names)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(DuplicateResult {
        added,
        status: status(doc),
    })
}

/// Removes glyphs. Components using them are decomposed in the glyphs that remain,
/// unless `decompose` is false; with `unlink_keys`, metrics keys following them are
/// cleared.
#[tauri::command]
pub fn remove_glyphs(
    state: Doc,
    names: Vec<String>,
    decompose: Option<bool>,
    unlink_keys: Option<bool>,
) -> CmdResult<DocStatus> {
    if names.is_empty() {
        return Err("Select the glyphs to remove.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    for n in &names {
        ensure_glyph_unlocked(&doc.font, n)?;
    }
    let next = kernest_core::glyphset::remove_glyphs_with(
        &doc.font,
        &names,
        kernest_core::glyphset::RemoveOptions {
            decompose: decompose.unwrap_or(true),
            unlink_keys: unlink_keys.unwrap_or(false),
        },
    )?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// Replaces the font's saved smart and list filters. One undoable step.
#[tauri::command]
pub fn set_filters(state: Doc, filters: Vec<Filter>) -> CmdResult<DocStatus> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = smartfilter::set_filters(&doc.font, filters)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

/// The glyph names a filter matches, for the rule builder's live count. Read-only:
/// the filter being edited is passed in, not taken from the font.
#[tauri::command]
pub fn evaluate_filter(state: Doc, filter: Filter) -> CmdResult<Vec<String>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    smartfilter::check_predicates(&doc.font, &filter.rules)?;
    Ok(smartfilter::evaluate(&doc.font, &filter))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameResult {
    status: DocStatus,
    /// Feature-code lines the rename rewrote, shown as a warning so the designer
    /// can check them.
    changed_feature_lines: Vec<String>,
}

/// Renames glyphs from an old→new map (the find/replace pattern runs in the
/// frontend) and updates every reference. One undoable step.
#[tauri::command]
pub fn rename_glyphs(state: Doc, renames: BTreeMap<String, String>) -> CmdResult<RenameResult> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    for old in renames.keys() {
        ensure_glyph_unlocked(&doc.font, old)?;
    }
    let (mut next, changed) = rename::rename_glyphs(&doc.font, &renames)?;
    kernest_core::glyphset::follow_names(&mut next, &renames);
    // The glyphs' undo histories follow their new names (SMO-83).
    doc.history.rename_glyphs(&renames);
    // A UFO saved in place moves the glyphs' files to the new names.
    if let Some(ufo) = &mut doc.ufo {
        ufo.renamed(&renames);
    }
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(RenameResult {
        status: status(doc),
        changed_feature_lines: changed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;

    /// Handbook 5.3.4 (Exports): the export switch over a large selection is one
    /// undo step, and a bad name changes nothing.
    #[test]
    fn export_switch_over_a_large_selection_is_one_step() {
        let mut doc = crate::commands::Document::new(sample_font(), None);
        let original = doc.font.clone();
        let all: Vec<String> = doc.font.glyphs.iter().map(|g| g.name.clone()).collect();
        assert!(all.len() > 50);
        set_glyph_export_in(&mut doc, &all, false).unwrap();
        assert!(doc.font.glyphs.iter().all(|g| !g.export));
        assert!(doc.history.can_undo());
        // Switching it again to the same value records nothing.
        let rev = doc.revision;
        set_glyph_export_in(&mut doc, &all, false).unwrap();
        assert_eq!(doc.revision, rev);
        doc.history.undo(&mut doc.font);
        assert_eq!(
            crate::commands::plain(&doc.font),
            crate::commands::plain(&original)
        );
        assert!(!doc.history.can_undo());

        let bad = vec!["H".to_string(), "nope".to_string()];
        let err = set_glyph_export_in(&mut doc, &bad, false).unwrap_err();
        assert_eq!(err, "There is no glyph named \"nope\".");
        assert_eq!(
            crate::commands::plain(&doc.font),
            crate::commands::plain(&original)
        );
    }

    #[test]
    fn browse_lists_what_would_be_added() {
        let font = sample_font();
        let view = browse(&font, "H Aacute acutecomb", &[]).unwrap();
        let row = |name: &str| view.rows.iter().find(|r| r.name == name).unwrap();
        assert!(row("H").in_font && row("H").typed);
        assert!(!row("Aacute").in_font);
        assert_eq!(
            row("Aacute").parts.as_deref(),
            Some(&["A".to_string(), "acutecomb".to_string()][..])
        );
        // Without the accent in the font or the list, there is nothing to build from.
        let alone = browse(&font, "Aacute", &[]).unwrap();
        assert!(alone.rows[0].parts.is_none());

        let sets = vec!["latin-basic".to_string()];
        let view = browse(&font, "", &sets).unwrap();
        assert!(view.rows.iter().all(|r| !r.typed));
        let basic = view.sets.iter().find(|s| s.id == "latin-basic").unwrap();
        assert_eq!(basic.count, view.rows.len());
        assert_eq!(
            basic.missing,
            view.rows.iter().filter(|r| !r.in_font).count()
        );
    }

    #[test]
    fn groups_for_several_glyphs_keep_the_side_left_out() {
        let mut font = sample_font();
        font.glyph_mut("H").unwrap().right_group = Some("stem".into());
        let names = vec!["H".to_string(), "O".to_string()];
        let next = with_groups(&font, &names, Some(" @round ".into()), None).unwrap();
        for name in &names {
            assert_eq!(
                next.glyph(name).unwrap().left_group.as_deref(),
                Some("round")
            );
        }
        assert_eq!(
            next.glyph("H").unwrap().right_group.as_deref(),
            Some("stem")
        );
        let cleared = with_groups(&next, &names, Some(String::new()), None).unwrap();
        assert!(cleared.glyph("O").unwrap().left_group.is_none());
        assert!(with_groups(&font, &names, Some("a b".into()), None).is_err());
    }

    #[test]
    fn adding_and_building_accents_is_one_change() {
        let font = sample_font();
        let list = vec![
            NewGlyph {
                name: "acutecomb".into(),
                codepoint: Some(0x301),
            },
            NewGlyph {
                name: "Aacute".into(),
                codepoint: Some(0xC1),
            },
        ];
        let r = add(&font, &list).unwrap();
        let compose = Compose {
            added: true,
            ..Compose::default()
        };
        let (next, built) = composed(r.font, &r.added, &compose).unwrap();
        assert_eq!(built, 1);
        assert!(!next.glyph("Aacute").unwrap().layers[0].shapes.is_empty());
    }

    #[test]
    fn tags_are_trimmed_deduped_and_clearable() {
        let font = sample_font();
        let next = with_tags(
            &font,
            "H",
            &["  red ".into(), "red".into(), " ".into(), "blue".into()],
        )
        .unwrap();
        assert_eq!(next.glyph("H").unwrap().tags, ["red", "blue"]);
        assert!(with_tags(&font, "nope", &["x".into()]).is_err());
        let cleared = with_tags(&next, "H", &[]).unwrap();
        assert!(cleared.glyph("H").unwrap().tags.is_empty());
    }

    #[test]
    fn production_names_validate_and_clear() {
        let font = sample_font();
        let next = with_production_name(&font, "H", " Hprod ").unwrap();
        assert_eq!(
            next.glyph("H").unwrap().production_name.as_deref(),
            Some("Hprod")
        );
        assert!(with_production_name(&font, "H", "9bad").is_err());
        assert!(with_production_name(&font, "nope", "x").is_err());
        // Clashes with another glyph's name or production name are refused.
        assert!(with_production_name(&font, "H", "O").is_err());
        assert!(with_production_name(&next, "I", "Hprod").is_err());
        // A name another glyph exports under a different production name is free.
        let moved = with_production_name(&font, "O", "Oh").unwrap();
        assert!(with_production_name(&moved, "H", "O").is_ok());
        let cleared = with_production_name(&next, "H", "  ").unwrap();
        assert!(cleared.glyph("H").unwrap().production_name.is_none());
    }
}
