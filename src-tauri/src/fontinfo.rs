//! Commands for Font Info (family, axes, masters, instances) and compatibility.

use kernest_core::ttparams::{TtStem, TtZone};
use std::collections::BTreeMap;

use kernest_core::interpolate::{check_glyph, default_master};
use kernest_core::{
    structure, Axis, Font, Grid, Guide, Hinting, Instance, Metrics, PsHinting, Stem,
    VariableFontSetting, Zone,
};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::commands::{
    doc_mut, lock, replace_dirty, status, AppState, CmdResult, DocStatus, Document, FontView,
};
use crate::docs::Doc;

/// The naming fields edited on the General tab. Empty strings clear a field.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FontNames {
    pub designer: String,
    pub designer_url: String,
    pub manufacturer: String,
    pub manufacturer_url: String,
    pub copyright: String,
    pub vendor_id: String,
    pub license: String,
    pub license_url: String,
    pub description: String,
    pub trademark: String,
    pub sample_text: String,
}

fn opt(s: &str) -> Option<String> {
    let t = s.trim();
    (!t.is_empty()).then(|| t.to_string())
}

impl FontNames {
    fn from_info(i: &kernest_core::FontInfo) -> Self {
        let get = |v: &Option<String>| v.clone().unwrap_or_default();
        FontNames {
            designer: get(&i.designer),
            designer_url: get(&i.designer_url),
            manufacturer: get(&i.manufacturer),
            manufacturer_url: get(&i.manufacturer_url),
            copyright: get(&i.copyright),
            vendor_id: get(&i.vendor_id),
            license: get(&i.license),
            license_url: get(&i.license_url),
            description: get(&i.description),
            trademark: get(&i.trademark),
            sample_text: get(&i.sample_text),
        }
    }

    fn apply(&self, i: &mut kernest_core::FontInfo) {
        i.designer = opt(&self.designer);
        i.designer_url = opt(&self.designer_url);
        i.manufacturer = opt(&self.manufacturer);
        i.manufacturer_url = opt(&self.manufacturer_url);
        i.copyright = opt(&self.copyright);
        i.vendor_id = opt(&self.vendor_id);
        i.license = opt(&self.license);
        i.license_url = opt(&self.license_url);
        i.description = opt(&self.description);
        i.trademark = opt(&self.trademark);
        i.sample_text = opt(&self.sample_text);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterView {
    id: String,
    name: String,
    location: BTreeMap<String, f64>,
    metrics: Metrics,
    alignment_zones: Vec<Zone>,
    stems: Vec<Stem>,
    vertical: kernest_core::VerticalMetrics,
    custom_parameters: Vec<kernest_core::CustomParameter>,
    /// Glyphs' stock icon name, kept for Save As .glyphs (SMO-68).
    icon_name: Option<String>,
    /// The `TTFZones` and `TTFStems` parameters, read (SMO-498).
    tt_zones: Option<Vec<TtZone>>,
    tt_stems: Option<Vec<TtStem>>,
    /// The name TrueType deltas file this master's column under.
    delta_key: String,
    /// The glyph the master's icon is drawn from, if it is in the font.
    icon_glyph: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontInfoView {
    named_metrics: Vec<kernest_core::NamedMetric>,
    stem_filters: BTreeMap<String, String>,
    /// The master whose TrueType zones and stems carry the deltas and filters.
    delta_master_id: Option<String>,
    /// The font's own `TTFZones`: its family zones.
    tt_family_zones: Option<Vec<TtZone>>,
    family_name: String,
    localized_family_names: BTreeMap<String, String>,
    units_per_em: u16,
    version_major: u16,
    version_minor: u16,
    names: FontNames,
    /// When the font was made, in UTC (`2026-01-01T00:00:00Z`); `None`: the export time.
    date: Option<String>,
    /// Designer notes, saved with the font but never exported.
    notes: String,
    axes: Vec<Axis>,
    masters: Vec<MasterView>,
    instances: Vec<Instance>,
    /// Several variable fonts cut from this family; empty means one at full range.
    variable_fonts: Vec<VariableFontSetting>,
    export_presets: Vec<kernest_core::presets::ExportPreset>,
    /// TrueType autohinting settings (the defaults if the font has none).
    hinting: Hinting,
    /// TTFAutohint control instructions, applied to TrueType exports.
    control_instructions: String,
    /// PostScript blue zone controls (the defaults if the font has none).
    ps_hinting: PsHinting,
    gasp: Vec<kernest_core::GaspRange>,
    export_kern_table: bool,
    /// CID-keyed font settings (SMO-59), without the mapping itself.
    cid: Option<CidView>,
    /// The collections offered in Font Info, such as Adobe-Japan1-7.
    cid_presets: Vec<String>,
    /// The edit view's snap grid, if set.
    grid: Option<Grid>,
    /// Arrow-key steps: plain, Shift and Ctrl (SMO-68).
    keyboard_increments: kernest_core::KeyboardIncrements,
    disables_automatic_alignment: bool,
    disables_nice_names: bool,
    /// The format version `.glyphs` files are written in (SMO-464).
    glyphs_version: u8,
    /// OS/2 fsSelection bit 7: applications use the typo metrics for line spacing.
    use_typo_metrics: bool,
    custom_parameters: Vec<kernest_core::CustomParameter>,
    /// Problems with the OS/2 and post parameters that export would report (SMO-27).
    os2_warnings: Vec<String>,
    virtual_masters: Vec<kernest_core::VirtualMaster>,
    /// Number values for feature tokens: by name, then by master id.
    numbers: std::collections::BTreeMap<String, std::collections::BTreeMap<String, f64>>,
    /// Colour palettes (CSS colours `#rrggbbaa`), all the same length.
    palettes: Vec<Vec<kernest_core::color::Color>>,
    /// Per-master palette overrides, keyed by master id; empty means none.
    master_palettes: BTreeMap<String, Vec<Vec<kernest_core::color::Color>>>,
    default_master_id: String,
    /// The working glyph order; export follows it (`.notdef` always first).
    glyph_order: Vec<String>,
    /// Design-space problems that block interpolation or export.
    warnings: Vec<String>,
    /// Number of glyphs whose masters can't be interpolated.
    incompatible: usize,
    status: DocStatus,
}

fn info_view(doc: &Document) -> FontInfoView {
    let f = &doc.font;
    FontInfoView {
        named_metrics: f.info.named_metrics.clone(),
        stem_filters: f.info.stem_filters.clone(),
        tt_family_zones: kernest_core::ttparams::zones(&f.info.custom_parameters),
        delta_master_id: kernest_core::ttparams::delta_master(f).map(|m| m.id.clone()),
        family_name: f.info.family_name.clone(),
        localized_family_names: f.info.localized_family_names.clone(),
        units_per_em: f.info.units_per_em,
        version_major: f.info.version_major,
        version_minor: f.info.version_minor,
        names: FontNames::from_info(&f.info),
        date: f.info.date.clone(),
        notes: f.notes.clone(),
        axes: f.axes.clone(),
        masters: f
            .masters
            .iter()
            .map(|m| MasterView {
                id: m.id.clone(),
                name: m.name.clone(),
                location: m.location.clone(),
                metrics: m.metrics,
                alignment_zones: m.alignment_zones.clone(),
                stems: m.stems.clone(),
                vertical: m.vertical,
                custom_parameters: m.custom_parameters.clone(),
                icon_name: m.icon_name.clone(),
                tt_zones: kernest_core::ttparams::zones(&m.custom_parameters),
                tt_stems: kernest_core::ttparams::stems(&m.custom_parameters),
                delta_key: kernest_core::ttparams::location_key(f, &m.location),
                icon_glyph: structure::master_icon_glyph(f, m).map(str::to_string),
            })
            .collect(),
        instances: f.instances.clone(),
        variable_fonts: f.variable_fonts.clone(),
        export_presets: f.export_presets.clone(),
        hinting: f.info.hinting.clone().unwrap_or_default(),
        control_instructions: f.info.control_instructions.clone(),
        ps_hinting: f.info.ps_hinting.clone().unwrap_or_default(),
        gasp: f.info.gasp.clone(),
        export_kern_table: f.info.export_kern_table,
        cid: f.info.cid.as_ref().map(|c| CidView {
            registry: c.registry.clone(),
            ordering: c.ordering.clone(),
            supplement: c.supplement,
            mapped: c.map.len(),
            identity: kernest_core::cid::is_identity(c),
        }),
        cid_presets: kernest_core::cid::PRESETS
            .iter()
            .map(|s| s.to_string())
            .collect(),
        grid: f.info.grid,
        keyboard_increments: f.info.keyboard_increments.unwrap_or_default(),
        disables_automatic_alignment: f.info.disables_automatic_alignment,
        disables_nice_names: f.info.disables_nice_names,
        glyphs_version: f.info.glyphs_version.unwrap_or(3),
        use_typo_metrics: f.info.use_typo_metrics,
        custom_parameters: f.info.custom_parameters.clone(),
        os2_warnings: kernest_core::os2params::check(f),
        virtual_masters: f.info.virtual_masters.clone(),
        numbers: f.info.numbers.clone(),
        palettes: f.palettes.clone(),
        master_palettes: f.master_palettes.clone(),
        default_master_id: default_master(f).id.clone(),
        glyph_order: f.glyphs.iter().map(|g| g.name.clone()).collect(),
        warnings: structure::warnings(f),
        incompatible: f
            .glyphs
            .iter()
            .filter(|g| !check_glyph(f, &g.name).is_empty())
            .count(),
        status: status(doc),
    }
}

/// Applies a structural edit as one undoable step and returns the new Font Info.
fn edit(
    state: &AppState,
    f: impl FnOnce(&Font) -> Result<Font, String>,
) -> CmdResult<FontInfoView> {
    let mut guard = lock(state)?;
    let doc = doc_mut(&mut guard)?;
    let next = f(&doc.font)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(info_view(doc))
}

#[tauri::command]
pub fn font_info(state: Doc) -> CmdResult<FontInfoView> {
    let mut guard = lock(&state)?;
    Ok(info_view(doc_mut(&mut guard)?))
}

#[tauri::command]
pub fn set_font_info(
    state: Doc,
    family_name: String,
    units_per_em: u16,
    version_major: u16,
    version_minor: u16,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_info(f, &family_name, units_per_em, version_major, version_minor)
    })
}

#[tauri::command]
pub fn set_font_names(state: Doc, names: FontNames) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        let mut next = f.clone();
        names.apply(&mut next.info);
        Ok(next)
    })
}

/// Font Info › Date (SMO-32): when the font was made, written to `head.created`.
/// Any date form the sources use is accepted and kept in UTC; empty clears it.
#[tauri::command]
pub fn set_font_date(state: Doc, date: Option<String>) -> CmdResult<FontInfoView> {
    let date = match date.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
        Some(d) => Some(kernest_core::fontdate::parse(d)?),
        None => None,
    };
    edit(&state, |f| {
        let mut next = f.clone();
        next.info.date = date.clone();
        Ok(next)
    })
}

#[tauri::command]
pub fn set_notes(state: Doc, text: String) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        let mut next = f.clone();
        next.notes = text;
        Ok(next)
    })
}

#[tauri::command]
pub fn set_hinting(state: Doc, hinting: Hinting) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_hinting(f, hinting))
}

/// Replaces a master's alignment zones (Font Info › Masters).
#[tauri::command]
pub fn set_alignment_zones(
    state: Doc,
    master_id: String,
    zones: Vec<Zone>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::hinting::set_alignment_zones(f, &master_id, zones)
    })
}

/// Replaces a master's standard stems (Font Info › Masters).
#[tauri::command]
pub fn set_stems(state: Doc, master_id: String, stems: Vec<Stem>) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::hinting::set_stems(f, &master_id, stems)
    })
}

/// Sets the TTFAutohint control instructions (empty clears them).
#[tauri::command]
pub fn set_control_instructions(state: Doc, text: String) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::hinting::set_control_instructions(f, text)
    })
}

/// Replaces the gasp table (Font Info › Hinting); an empty list clears it.
#[tauri::command]
pub fn set_gasp(state: Doc, gasp: Vec<kernest_core::GaspRange>) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_gasp(f, gasp))
}

/// Sets or clears the PostScript blue zone controls (`None` restores defaults).
#[tauri::command]
pub fn set_ps_hinting(state: Doc, ps_hinting: Option<PsHinting>) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::hinting::set_ps_hinting(f, ps_hinting)
    })
}

/// Sets the arrow-key steps (Font Info › Other, SMO-68); the defaults clear them.
#[tauri::command]
pub fn set_keyboard_increments(
    state: Doc,
    increments: kernest_core::KeyboardIncrements,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_keyboard_increments(f, Some(increments))
    })
}

/// Disable Automatic Alignment and Disable Nice Names (Font Info › Other, SMO-68).
#[tauri::command]
pub fn set_other_switches(
    state: Doc,
    no_alignment: bool,
    no_nice_names: bool,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_other_switches(f, no_alignment, no_nice_names)
    })
}

/// The format version of `.glyphs` files (Font Info › Other, SMO-464).
#[tauri::command]
pub fn set_glyphs_version(state: Doc, version: u8) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_glyphs_version(f, version))
}

/// Sets or clears the glyph a master's icon is drawn from (SMO-68).
#[tauri::command]
pub fn set_master_icon(
    state: Doc,
    master_id: String,
    glyph: Option<String>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_master_icon(f, &master_id, glyph.as_deref())
    })
}

/// Sets or clears the edit view's snap grid (Font Info › General).
#[tauri::command]
pub fn set_grid(state: Doc, grid: Option<Grid>) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_grid(f, grid))
}

/// Sets one master's line spacing and underline values.
#[tauri::command]
pub fn set_vertical_metrics(
    state: Doc,
    master_id: String,
    vertical: kernest_core::VerticalMetrics,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_vertical_metrics(f, &master_id, vertical)
    })
}

/// Replaces the kept custom parameters; each value must be valid Glyphs syntax.
#[tauri::command]
pub fn set_custom_parameters(
    state: Doc,
    parameters: Vec<kernest_core::CustomParameter>,
) -> CmdResult<FontInfoView> {
    for p in &parameters {
        kernest_import::check_parameter_value(p.name.trim(), &p.value)?;
    }
    edit(&state, |f| structure::set_custom_parameters(f, parameters))
}

/// Replaces a master's TrueType zones (`None`: use its PostScript zones again).
#[tauri::command]
pub fn set_tt_zones(
    state: Doc,
    master_id: String,
    zones: Option<Vec<TtZone>>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::ttparams::set_zones(f, &master_id, zones.as_deref())
    })
}

#[tauri::command]
pub fn set_tt_stems(
    state: Doc,
    master_id: String,
    stems: Option<Vec<TtStem>>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::ttparams::set_stems(f, &master_id, stems.as_deref())
    })
}

/// "Get PostScript values": the master's zones or stems as TrueType ones.
#[tauri::command]
pub fn tt_from_postscript(state: Doc, master_id: String, stems: bool) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        let m = f
            .master(&master_id)
            .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
        let (zones, list) = kernest_core::ttparams::from_postscript(m);
        if stems && list.is_empty() {
            Err("This master has no PostScript stems to copy.".into())
        } else if !stems && zones.is_empty() {
            Err("This master has no PostScript zones to copy.".into())
        } else if stems {
            kernest_core::ttparams::set_stems(f, &master_id, Some(&list))
        } else {
            kernest_core::ttparams::set_zones(f, &master_id, Some(&zones))
        }
    })
}

/// Replaces one master's custom parameters; each value must be valid Glyphs syntax.
#[tauri::command]
pub fn set_master_custom_parameters(
    state: Doc,
    master_id: String,
    parameters: Vec<kernest_core::CustomParameter>,
) -> CmdResult<FontInfoView> {
    for p in &parameters {
        kernest_import::check_parameter_value(p.name.trim(), &p.value)?;
    }
    edit(&state, |f| {
        structure::set_master_custom_parameters(f, &master_id, parameters)
    })
}

/// Replaces the virtual masters.
#[tauri::command]
pub fn set_virtual_masters(
    state: Doc,
    virtual_masters: Vec<kernest_core::VirtualMaster>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_virtual_masters(f, virtual_masters)
    })
}

/// Replaces the number values used by feature tokens such as `$padding`.
#[tauri::command]
pub fn set_numbers(
    state: Doc,
    numbers: std::collections::BTreeMap<String, std::collections::BTreeMap<String, f64>>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_numbers(f, numbers))
}

/// What a feature token stands for (Alt+click in the feature editor).
#[tauri::command]
pub fn describe_feature_token(state: Doc, token: String) -> CmdResult<String> {
    let mut guard = crate::commands::lock(&state)?;
    let doc = crate::commands::doc_mut(&mut guard)?;
    kernest_core::featuretokens::describe(&doc.font, &token)
}

/// A CID-keyed font's collection and how many glyphs its mapping names.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CidView {
    registry: String,
    ordering: String,
    supplement: u32,
    /// Glyph names in the imported mapping (0: none imported).
    mapped: usize,
    /// Identity orderings number glyphs by glyph id, so they need no mapping.
    identity: bool,
}

/// Font Info › CID-keyed font (SMO-59): sets the Registry-Ordering-Supplement, or
/// with `None` exports a name-keyed CFF again (and drops the mapping).
#[tauri::command]
pub fn set_cid(
    state: Doc,
    registry: Option<String>,
    ordering: Option<String>,
    supplement: Option<u32>,
) -> CmdResult<FontInfoView> {
    let ros = match (registry, ordering, supplement) {
        (Some(r), Some(o), Some(s)) => Some((r, o, s)),
        _ => None,
    };
    edit(&state, |f| kernest_core::cid::set_ros(f, ros))
}

/// Mapping files above this size aren't read (Adobe-Japan1's is under 1 MB).
const MAX_MAPPING_BYTES: u64 = 20 * 1024 * 1024;

/// Font Info › CID-keyed font › Import Mapping…: reads a glyph-name-to-CID file. The
/// file is read before the font is locked.
#[tauri::command]
pub fn import_cid_mapping(state: Doc, path: String) -> CmdResult<FontInfoView> {
    let len = std::fs::metadata(&path)
        .map_err(|e| format!("Couldn't read the mapping file: {e}"))?
        .len();
    if len > MAX_MAPPING_BYTES {
        return Err("The mapping file is over 20 MB.".into());
    }
    let text = std::fs::read_to_string(&path)
        .map_err(|e| format!("Couldn't read the mapping file: {e}"))?;
    let map = kernest_core::cid::parse_mapping(&text)?;
    edit(&state, |f| kernest_core::cid::set_map(f, map))
}

/// Font Info › CID-keyed font › Clear Mapping.
#[tauri::command]
pub fn clear_cid_mapping(state: Doc) -> CmdResult<FontInfoView> {
    edit(&state, |f| kernest_core::cid::set_map(f, BTreeMap::new()))
}

/// Turns "Use Typo Metrics" on or off.
/// Turns the legacy kern table on or off ("Export kern Table").
#[tauri::command]
pub fn set_export_kern_table(state: Doc, on: bool) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_export_kern_table(f, on))
}

#[tauri::command]
pub fn set_use_typo_metrics(state: Doc, on: bool) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_use_typo_metrics(f, on))
}

/// Replaces a master's global guides.
#[tauri::command]
pub fn set_master_guides(
    state: Doc,
    master_id: String,
    guides: Vec<Guide>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_master_guides(f, &master_id, guides)
    })
}

#[tauri::command]
pub fn set_palettes(
    state: Doc,
    palettes: Vec<Vec<kernest_core::color::Color>>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| kernest_core::color::set_palettes(f, palettes))
}

/// Sets or clears one master's palette override (`None` clears it).
#[tauri::command]
pub fn set_master_palettes(
    state: Doc,
    master_id: String,
    palettes: Option<Vec<Vec<kernest_core::color::Color>>>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        kernest_core::color::set_master_palettes(f, &master_id, palettes)
    })
}

#[tauri::command]
pub fn set_axes(state: Doc, axes: Vec<Axis>) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_axes(f, axes))
}

/// A copy of `copy_from`, or an empty master when it is "".
fn empty_or_copy(
    f: &Font,
    copy_from: &str,
    name: &str,
    location: &BTreeMap<String, f64>,
) -> Result<(Font, String), String> {
    if copy_from.is_empty() {
        structure::add_empty_master(f, name, location)
    } else {
        structure::add_master(f, copy_from, name, location)
    }
}

#[tauri::command]
pub fn set_named_metrics(
    state: Doc,
    metrics: Vec<kernest_core::NamedMetric>,
) -> CmdResult<FontInfoView> {
    if metrics.iter().any(|m| m.name.trim().is_empty()) {
        return Err("Enter a metric name.".into());
    }
    edit(&state, |f| {
        let mut next = f.clone();
        next.info.named_metrics = metrics;
        Ok(next)
    })
}

/// The family name in other languages, by Glyphs language tag; an empty name keeps
/// the row while it is typed and is dropped at export.
#[tauri::command]
pub fn set_localized_family_names(
    state: Doc,
    names: BTreeMap<String, String>,
) -> CmdResult<FontInfoView> {
    if let Some(n) = names.values().find(|n| n.chars().count() > 63) {
        return Err(format!(
            "Family name \"{n}\" is too long; use at most 63 characters."
        ));
    }
    edit(&state, |f| {
        let mut next = f.clone();
        next.info.localized_family_names = names;
        Ok(next)
    })
}

/// Which glyphs a stem is for; an empty filter is every glyph.
#[tauri::command]
pub fn set_stem_filter(state: Doc, name: String, filter: String) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        let mut next = f.clone();
        if filter.trim().is_empty() {
            next.info.stem_filters.remove(&name);
        } else {
            next.info
                .stem_filters
                .insert(name, filter.trim().to_string());
        }
        Ok(next)
    })
}

/// What the Dimensions and Fit Curve palettes show (SMO-482), without the cost of
/// the whole Font Info view.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteInfo {
    masters: Vec<PaletteMaster>,
    dimensions: kernest_core::model::Dimensions,
    /// From the `Fit Curve Panel Settings` parameter, if the font has it.
    fit_range: Option<(u32, u32)>,
    status: DocStatus,
}

#[derive(serde::Serialize)]
pub struct PaletteMaster {
    id: String,
    name: String,
    stems: Vec<kernest_core::Stem>,
    /// "Master Color" and "Master Color Dark", for drawing the master filled.
    #[serde(skip_serializing_if = "Option::is_none")]
    color: Option<kernest_core::color::Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    color_dark: Option<kernest_core::color::Color>,
    /// "Master Stroke Color", for this master's outlines behind another's.
    #[serde(skip_serializing_if = "Option::is_none")]
    stroke: Option<kernest_core::color::Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stroke_dark: Option<kernest_core::color::Color>,
}

fn palette_view(doc: &Document) -> PaletteInfo {
    let f = &doc.font;
    PaletteInfo {
        masters: f
            .masters
            .iter()
            .map(|m| PaletteMaster {
                stroke: kernest_core::displayparams::stroke_colors(f, m).0,
                stroke_dark: kernest_core::displayparams::stroke_colors(f, m).1,
                id: m.id.clone(),
                name: m.name.clone(),
                stems: m.stems.clone(),
                color: kernest_core::layered::master_color(m),
                color_dark: kernest_core::layered::master_color_dark(m),
            })
            .collect(),
        dimensions: f.info.dimensions.clone(),
        fit_range: kernest_core::fitcurve::panel_range(&f.info.custom_parameters),
        status: status(doc),
    }
}

#[tauri::command]
pub fn palette_info(state: Doc) -> CmdResult<PaletteInfo> {
    let mut guard = lock(&state)?;
    Ok(palette_view(doc_mut(&mut guard)?))
}

/// One Dimensions note; see [`structure::set_dimension`].
#[tauri::command]
pub fn set_dimension(
    state: Doc,
    master_id: Option<String>,
    script: String,
    name: String,
    value: Option<String>,
) -> CmdResult<PaletteInfo> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let next = structure::set_dimension(
        &doc.font,
        master_id.as_deref(),
        &script,
        &name,
        value.as_deref(),
    )?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(palette_view(doc))
}

/// The named metrics that apply to a glyph in a master.
#[tauri::command]
pub fn glyph_metric_lines(
    state: Doc,
    glyph: String,
    master_id: String,
) -> CmdResult<Vec<(String, f64, f64)>> {
    let mut guard = lock(&state)?;
    let font = &doc_mut(&mut guard)?.font;
    let g = font
        .glyph(&glyph)
        .ok_or_else(|| format!("No glyph called {glyph}."))?;
    Ok(font
        .info
        .named_metrics
        .iter()
        .filter(|m| kernest_core::scope::applies(&m.filter, g))
        .filter_map(|m| {
            let v = m.values.get(&master_id)?;
            Some((m.name.clone(), v.position, v.size))
        })
        .collect())
}

/// Scales every length in the font to a new units per em (SMO-492).
#[tauri::command]
pub fn scale_upm(state: Doc, upm: u16) -> CmdResult<FontInfoView> {
    if !(16..=16384).contains(&upm) {
        return Err("Units per em must be between 16 and 16384.".into());
    }
    edit(&state, |f| {
        let mut next = f.clone();
        kernest_core::exportparams::scale(&mut next, upm);
        Ok(next)
    })
}

#[tauri::command]
pub fn move_master(state: Doc, id: String, to: usize) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::move_master(f, &id, to))
}

#[tauri::command]
pub fn set_metric_everywhere(state: Doc, field: String, value: f64) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::set_metric_everywhere(f, &field, value)
    })
}

#[tauri::command]
pub fn add_master(
    state: Doc,
    copy_from: String,
    name: String,
    location: BTreeMap<String, f64>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        empty_or_copy(f, &copy_from, &name, &location).map(|(f, _)| f)
    })
}

/// Adds a master at an instance's place: its outlines, metrics and kerning are what
/// the font interpolates there now (Handbook 13.2 "Instance as Master").
#[tauri::command]
pub fn add_master_at_instance(
    state: Doc,
    name: String,
    location: BTreeMap<String, f64>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        if name.trim().is_empty() {
            return Err("Enter a master name.".to_string());
        }
        kernest_core::interpolate::add_master_at(f, &location, name.trim())
    })
}

/// Compatibility of every master in another font against this one, before adding any.
#[tauri::command]
pub fn preview_foreign_masters(
    app: AppHandle,
    state: Doc,
    path: String,
) -> CmdResult<Vec<structure::ForeignMasterPreview>> {
    let source = crate::docs::source_font(&app, &path)?;
    let mut guard = lock(&state)?;
    let f = &doc_mut(&mut guard)?.font;
    source
        .masters
        .iter()
        .map(|m| structure::preview_foreign_master(f, &source, &m.id))
        .collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddMasterFromView {
    info: FontInfoView,
    /// Glyphs the source lacked, added as empty layers.
    missing: Vec<String>,
}

/// Adds a master copied from another font, returning the new Font Info and the glyphs
/// that had to be filled as empty layers.
#[tauri::command]
pub fn add_master_from(
    app: AppHandle,
    state: Doc,
    path: String,
    master_id: String,
    name: String,
    location: BTreeMap<String, f64>,
) -> CmdResult<AddMasterFromView> {
    let source = crate::docs::source_font(&app, &path)?;
    let mut missing = Vec::new();
    let info = edit(&state, |f| {
        let (next, filled) = structure::add_master_from(f, &source, &master_id, &name, &location)?;
        missing = filled;
        Ok(next)
    })?;
    Ok(AddMasterFromView { info, missing })
}

/// S42 · The compare report plus the other side's identity for the window header.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareView {
    /// The master each side's glyphs were read from; empty for another font's.
    current_id: String,
    other_id: String,
    file_name: String,
    family_name: String,
    /// "fonts" (the open font and a file) or "masters" (two masters of the open font).
    mode: &'static str,
    /// Column headings: "This font" / "Other font", or the two masters' names.
    current_label: String,
    other_label: String,
    #[serde(flatten)]
    comparison: kernest_core::compare::FontComparison,
}

/// What the last report compared, so a glyph in it can be shown side by side
/// (SMO-64) without reading the other font again. Shared, so a request can take a
/// copy and let go of the lock before it locks the document: the two locks are
/// never held together.
#[derive(Clone)]
pub(crate) enum CompareSource {
    /// The other font, read from a file.
    File(std::sync::Arc<Font>),
    /// Two master ids of the open font.
    Masters(String, String),
}

fn remember(state: &AppState, source: CompareSource) {
    if let Ok(mut last) = state.1.lock() {
        *last = Some(source);
    }
}

/// Reads another font and reports how it differs from the open one. Read-only:
/// neither font is changed, so there is nothing to undo.
#[tauri::command]
pub fn compare_fonts(app: AppHandle, state: Doc, path: String) -> CmdResult<CompareView> {
    let other = crate::docs::source_font(&app, &path)?;
    let comparison = {
        let mut guard = lock(&state)?;
        let f = &doc_mut(&mut guard)?.font;
        kernest_core::compare::compare_fonts(f, &other)
    };
    let file_name = crate::docs::source_name(&path, &other);
    let current_id = {
        let mut guard = lock(&state)?;
        default_master(&doc_mut(&mut guard)?.font).id.clone()
    };
    let view = CompareView {
        current_id,
        other_id: String::new(),
        file_name,
        family_name: other.info.family_name.clone(),
        mode: "fonts",
        current_label: "This font".into(),
        other_label: "Other font".into(),
        comparison,
    };
    remember(&state, CompareSource::File(std::sync::Arc::new(other)));
    Ok(view)
}

/// File › Compare Masters… (SMO-64): two masters of the open font, side by side.
/// How much differs between two masters, for Masters › Compare's list.
#[derive(Serialize, Debug, PartialEq)]
pub struct CompareCounts {
    /// Glyphs whose widths differ.
    spacing: usize,
    kerning: usize,
    /// Master metrics that differ.
    details: usize,
}

fn counts(f: &Font, a: &str, b: &str) -> CmdResult<CompareCounts> {
    let found = kernest_core::compare::compare_masters(f, a, b)?;
    Ok(CompareCounts {
        spacing: found
            .glyphs
            .iter()
            .filter(|g| g.width.is_some_and(|w| (w.0 - w.1).abs() > 0.01))
            .count(),
        kerning: found.kerning.len(),
        details: found.masters.iter().map(|m| m.metrics.len()).sum(),
    })
}

/// Unlike `compare_masters` this keeps nothing for the report's side by side view, so
/// counting can't disturb a report that is open. Off the main thread, on a copy.
#[tauri::command(async)]
pub fn compare_counts(state: Doc, a: String, b: String) -> CmdResult<CompareCounts> {
    let mut guard = lock(&state)?;
    let copy = doc_mut(&mut guard)?.font.clone();
    drop(guard);
    counts(&copy, &a, &b)
}

#[tauri::command]
pub fn compare_masters(state: Doc, a: String, b: String) -> CmdResult<CompareView> {
    if a == b {
        return Err("Pick two different masters.".into());
    }
    let view = {
        let mut guard = lock(&state)?;
        let f = &doc_mut(&mut guard)?.font;
        let comparison = kernest_core::compare::compare_masters(f, &a, &b)?;
        let name = |id: &str| {
            f.masters
                .iter()
                .find(|m| m.id == id)
                .map(|m| m.name.clone())
                .unwrap_or_default()
        };
        CompareView {
            current_id: a.clone(),
            other_id: b.clone(),
            file_name: String::new(),
            family_name: f.info.family_name.clone(),
            mode: "masters",
            current_label: name(&a),
            other_label: name(&b),
            comparison,
        }
    };
    // The document lock is released before the comparison's own is taken.
    remember(&state, CompareSource::Masters(a, b));
    Ok(view)
}

/// One side of a glyph shown in the compare report.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareSide {
    /// Outline as SVG path data in font units (y up), components resolved.
    svg: String,
    width: f64,
    ascender: f64,
    descender: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComparePair {
    current: Option<CompareSide>,
    other: Option<CompareSide>,
}

fn side(font: &Font, glyph: &str, master: &str) -> Option<CompareSide> {
    let layer = font.glyph(glyph)?.layer(master)?;
    let applied = kernest_core::parts::apply(font, layer);
    let m = font.masters.iter().find(|m| m.id == master)?;
    Some(CompareSide {
        svg: kernest_core::geometry::svg_path(font, &applied),
        width: layer.width,
        ascender: m.metrics.ascender,
        descender: m.metrics.descender,
    })
}

/// A glyph from both sides of the last comparison, to draw them side by side.
#[tauri::command]
pub fn compare_glyph(state: Doc, glyph: String) -> CmdResult<ComparePair> {
    // A copy of the source (the other font is shared, not copied), so the lock is
    // released before the document is locked.
    let last = state
        .1
        .lock()
        .map_err(|_| "Internal error: compare lock poisoned")?
        .clone();
    let mut guard = lock(&state)?;
    let f = &doc_mut(&mut guard)?.font;
    match last.as_ref() {
        Some(CompareSource::File(other)) => Ok(ComparePair {
            current: side(f, &glyph, &default_master(f).id),
            other: side(other, &glyph, &default_master(other).id),
        }),
        Some(CompareSource::Masters(a, b)) => Ok(ComparePair {
            current: side(f, &glyph, a),
            other: side(f, &glyph, b),
        }),
        None => Err("Compare two fonts or masters first.".into()),
    }
}

/// Generates one interpolated master per instance as a NEW unsaved document. The open
/// font is only read; the result replaces it in the session and stays dirty until Save As,
/// so generating writes nothing to disk.
#[tauri::command]
pub fn generate_instances(state: Doc) -> CmdResult<FontView> {
    let generated = {
        let mut guard = lock(&state)?;
        let f = &doc_mut(&mut guard)?.font;
        kernest_core::interpolate::generate_instances(f)?
    };
    replace_dirty(&state, generated)
}

#[tauri::command]
pub fn update_master(
    state: Doc,
    id: String,
    name: String,
    location: BTreeMap<String, f64>,
    metrics: Metrics,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| {
        structure::update_master(f, &id, &name, &location, metrics)
    })
}

#[tauri::command]
pub fn remove_master(state: Doc, id: String) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::remove_master(f, &id))
}

/// Reads name table entries written one per line in Glyphs' syntax
/// (`nameID; text`, `nameID platformID; text` or `nameID platformID encID langID; text`).
/// Blank lines are skipped; the first bad line is the error.
#[tauri::command]
pub fn parse_name_records(text: String) -> CmdResult<Vec<kernest_core::NameRecord>> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(kernest_core::NameRecord::parse)
        .collect()
}

/// What an instance's or variable font's glyph processing would warn about
/// (SMO-28): renames of glyphs that don't exist, patterns that match no glyph and
/// filters that can't be read. Empty when everything applies.
#[tauri::command]
pub fn check_glyph_processing(
    app: tauri::AppHandle,
    state: Doc,
    rename_glyphs: Vec<[String; 2]>,
    remove_glyphs: Vec<String>,
    processing: kernest_core::GlyphProcessing,
) -> CmdResult<Vec<String>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    Ok(crate::plugins::with_plugin_filters(&app, &doc.font, || {
        kernest_core::processing::check(&doc.font, &rename_glyphs, &remove_glyphs, &processing)
    }))
}

#[tauri::command]
pub fn set_instances(state: Doc, instances: Vec<Instance>) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_instances(f, instances))
}

#[tauri::command]
pub fn set_variable_fonts(
    state: Doc,
    variable_fonts: Vec<VariableFontSetting>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| structure::set_variable_fonts(f, variable_fonts))
}

#[tauri::command]
pub fn set_export_presets(
    state: Doc,
    presets: Vec<kernest_core::presets::ExportPreset>,
) -> CmdResult<FontInfoView> {
    edit(&state, |f| kernest_core::presets::set_presets(f, presets))
}

/// Sets the working glyph order (Font View drag or the Font Info text); export follows it.
#[tauri::command]
pub fn set_glyph_order(state: Doc, order: Vec<String>) -> CmdResult<FontInfoView> {
    edit(&state, |f| kernest_core::order::set_order(f, &order))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphIssues {
    glyph: String,
    issues: Vec<String>,
}

/// Glyphs whose masters can't be interpolated, with the reasons.
#[tauri::command]
pub fn compatibility(state: Doc) -> CmdResult<Vec<GlyphIssues>> {
    let mut guard = lock(&state)?;
    let f = &doc_mut(&mut guard)?.font;
    Ok(f.glyphs
        .iter()
        .filter_map(|g| {
            let issues = check_glyph(f, &g.name);
            (!issues.is_empty()).then(|| GlyphIssues {
                glyph: g.name.clone(),
                issues,
            })
        })
        .collect())
}

/// One glyph whose masters don't match, for Masters › "Do the masters match?".
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mismatch {
    glyph: String,
    #[serde(flatten)]
    problem: kernest_core::interpolation_quality::Problem,
}

use kernest_core::interpolation_quality::ShapeMatch;

#[tauri::command]
pub fn shape_matches(
    state: Doc,
    glyph: String,
    from: String,
    to: String,
) -> CmdResult<Vec<ShapeMatch>> {
    let mut guard = lock(&state)?;
    let font = &doc_mut(&mut guard)?.font;
    Ok(kernest_core::interpolation_quality::shape_matches(
        font, &glyph, &from, &to,
    ))
}

/// A glyph's stem and width in one master, for Masters › "Stem and width".
#[derive(Serialize)]
pub struct MasterFigures {
    master: String,
    /// The usual upright stem measured from the outlines, if one can be told.
    stem: Option<f64>,
    width: f64,
}

fn figures(f: &Font, glyph: &str) -> Vec<MasterFigures> {
    let Some(g) = f.glyph(glyph) else {
        return Vec::new();
    };
    f.masters
        .iter()
        .filter_map(|m| {
            let layer = g.layer(&m.id)?;
            Some(MasterFigures {
                master: m.id.clone(),
                stem: kernest_core::hinting::upright_stem(f, glyph, layer),
                width: layer.width,
            })
        })
        .collect()
}

#[tauri::command]
pub fn master_figures(state: Doc, glyph: String) -> CmdResult<Vec<MasterFigures>> {
    let mut guard = lock(&state)?;
    Ok(figures(&doc_mut(&mut guard)?.font, &glyph))
}

/// The glyphs whose masters can't be interpolated, or interpolate badly.
fn mismatches(f: &Font, only: Option<&str>) -> Vec<Mismatch> {
    f.glyphs
        .iter()
        .filter(|g| only.is_none_or(|name| g.name == name))
        .filter_map(|g| {
            Some(Mismatch {
                glyph: g.name.clone(),
                problem: kernest_core::interpolation_quality::problem(f, &g.name)?,
            })
        })
        .collect()
}

/// `glyph` checks that one alone: looking through a large font takes a moment.
/// Off the main thread, and the whole font is copied first, so the window and
/// other commands don't wait for the check.
#[tauri::command(async)]
pub fn masters_match(state: Doc, glyph: Option<String>) -> CmdResult<Vec<Mismatch>> {
    let mut guard = lock(&state)?;
    let font = &doc_mut(&mut guard)?.font;
    if let Some(glyph) = glyph {
        return Ok(mismatches(font, Some(&glyph)));
    }
    let copy = font.clone();
    drop(guard);
    Ok(mismatches(&copy, None))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;

    #[test]
    fn compare_counts_what_differs_between_two_masters() {
        let (mut f, bold) =
            structure::add_master(&sample_font(), "m01", "Bold", &Default::default()).unwrap();
        let none = counts(&f, "m01", &bold).unwrap();
        assert_eq!((none.spacing, none.kerning, none.details), (0, 0, 0));
        f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap().width += 10.0;
        f.masters[1].metrics.x_height += 5.0;
        let some = counts(&f, "m01", &bold).unwrap();
        assert_eq!((some.spacing, some.details), (1, 1));
    }

    #[test]
    fn info_view_reports_warnings_and_compatibility() {
        let mut doc = Document::new(sample_font(), None);
        let wght = Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let next = structure::set_axes(&doc.font, vec![wght]).unwrap();
        doc.history.apply_font(&mut doc.font, next).unwrap();
        let (next, _) = structure::add_master(
            &doc.font,
            "m01",
            "Bold",
            &BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        doc.history.apply_font(&mut doc.font, next).unwrap();
        let v = info_view(&doc);
        assert_eq!(v.masters.len(), 2);
        assert_eq!(v.default_master_id, "m01");
        assert!(v.warnings.is_empty());
        assert_eq!(v.incompatible, 0);
    }

    #[test]
    fn hinting_edits_are_undoable_steps() {
        let mut doc = Document::new(sample_font(), None);
        let id = doc.font.masters[0].id.clone();
        let zones = vec![Zone {
            position: 700.0,
            size: 10.0,
        }];
        let f = kernest_core::hinting::set_alignment_zones(&doc.font, &id, zones.clone()).unwrap();
        doc.history.apply_font(&mut doc.font, f).unwrap();
        let stems = vec![Stem {
            name: "h".into(),
            horizontal: true,
            value: 80.0,
        }];
        let f = kernest_core::hinting::set_stems(&doc.font, &id, stems.clone()).unwrap();
        doc.history.apply_font(&mut doc.font, f).unwrap();
        let f = kernest_core::hinting::set_control_instructions(&doc.font, "H 10".into()).unwrap();
        doc.history.apply_font(&mut doc.font, f).unwrap();
        let v = info_view(&doc);
        assert_eq!(v.masters[0].alignment_zones, zones);
        assert_eq!(v.masters[0].stems, stems);
        assert_eq!(v.control_instructions, "H 10");
        assert_eq!(v.ps_hinting, PsHinting::default());
        assert!(v.status.can_undo);
        doc.history.undo(&mut doc.font).unwrap();
        assert!(info_view(&doc).control_instructions.is_empty());
        doc.history.undo(&mut doc.font).unwrap();
        let v = info_view(&doc);
        assert!(v.masters[0].stems.is_empty());
        assert_eq!(v.masters[0].alignment_zones, zones);
    }

    #[test]
    fn master_palette_override_is_one_undoable_step() {
        use kernest_core::color::{self, Color};
        let mut doc = Document::new(sample_font(), None);
        let wght = Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let f = structure::set_axes(&doc.font, vec![wght]).unwrap();
        let (f, bold) =
            structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
                .unwrap();
        doc.history.apply_font(&mut doc.font, f).unwrap();
        let f = color::set_palettes(
            &doc.font,
            vec![vec![
                Color::parse("#e63946").unwrap(),
                Color::parse("#1d3557").unwrap(),
            ]],
        )
        .unwrap();
        doc.history.apply_font(&mut doc.font, f).unwrap();
        assert!(info_view(&doc).master_palettes.is_empty());

        let override_palettes = vec![vec![
            Color::parse("#00ff00").unwrap(),
            Color::parse("#1d3557").unwrap(),
        ]];
        let f =
            color::set_master_palettes(&doc.font, &bold, Some(override_palettes.clone())).unwrap();
        doc.history.apply_font(&mut doc.font, f).unwrap();
        let v = info_view(&doc);
        assert_eq!(v.master_palettes.get(&bold), Some(&override_palettes));
        assert!(v.status.can_undo);

        // One undo removes the override; the shared palettes stay.
        doc.history.undo(&mut doc.font).unwrap();
        let v = info_view(&doc);
        assert!(v.master_palettes.is_empty());
        assert_eq!(v.palettes.len(), 1);
    }

    #[test]
    fn glyph_processing_is_checked_against_the_font() {
        // SMO-28: what the Exports editor shows under the processing fields.
        let font = kernest_core::sample::sample_font();
        let p = kernest_core::GlyphProcessing {
            keep_glyphs: vec!["H".into(), "nothing*".into()],
            filters: vec!["RoundCorner;20".into(), "Sparkle;3".into()],
            ..Default::default()
        };
        let w = kernest_core::processing::check(&font, &[], &["O".into()], &p);
        assert_eq!(w.len(), 2, "{w:?}");
        assert!(
            w[0].contains("nothing*") && w[1].contains("Sparkle"),
            "{w:?}"
        );
        let w = kernest_core::processing::check(
            &font,
            &[["H".into(), "zz".into()], ["nope".into(), "H".into()]],
            &[],
            &Default::default(),
        );
        assert_eq!(w, ["Rename Glyphs: there is no glyph named \"nope\"."]);
    }

    #[test]
    fn each_master_has_the_glyphs_stem_and_width() {
        let (f, bold) =
            structure::add_master(&sample_font(), "m01", "Bold", &BTreeMap::new()).unwrap();
        let found = figures(&f, "H");
        assert_eq!(found.len(), 2);
        assert_eq!(found[1].master, bold);
        assert_eq!(found[0].stem, Some(90.0));
        assert_eq!(found[0].stem, found[1].stem);
        assert_eq!(found[0].width, f.glyph("H").unwrap().layers[0].width);
        assert!(figures(&f, "no-such-glyph").is_empty());
    }

    #[test]
    fn matching_masters_report_nothing_and_a_lost_point_is_reported() {
        let (mut f, _) =
            structure::add_master(&sample_font(), "m01", "Bold", &BTreeMap::new()).unwrap();
        assert!(mismatches(&f, None).is_empty());
        let bold = f.masters[1].id.clone();
        let glyph = f.glyph_mut("H").unwrap();
        glyph.layer_mut(&bold).unwrap().shapes.pop();
        assert!(mismatches(&f, Some("I")).is_empty());
        let found = mismatches(&f, Some("H"));
        assert_eq!(mismatches(&f, None).len(), 1);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].glyph, "H");
        assert!(!found[0].problem.fixable && found[0].problem.blocks);
    }

    #[test]
    fn a_large_font_that_cannot_blend_is_checked_quickly() {
        let (mut f, bold) =
            structure::add_master(&sample_font(), "m01", "Bold", &BTreeMap::new()).unwrap();
        let mut h = f.glyph("H").unwrap().clone();
        h.layer_mut(&bold).unwrap().shapes.pop();
        f.glyphs = (0..1500)
            .map(|i| {
                let mut g = h.clone();
                g.name = format!("H.{i}");
                g.unicodes.clear();
                g
            })
            .collect();
        let start = std::time::Instant::now();
        assert_eq!(mismatches(&f, None).len(), 1500);
        assert!(start.elapsed().as_secs() < 3, "{:?}", start.elapsed());
    }
}
