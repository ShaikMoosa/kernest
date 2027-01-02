//! Font export for Kernest: TrueType static fonts and variable fonts.
//!
//! Each master (or interpolated instance) is written as a UFO with norad, and
//! compiled with [fontc](https://github.com/googlefonts/fontc). Variable fonts use
//! a designspace of all masters. Static instances that sit between masters are
//! interpolated by Kernest first (same variation model as the editor's previews).

pub mod afm;
pub mod bitmap;
pub mod cff;
pub mod cff2;
mod cffhint;
mod charstring;
mod colr;
pub mod cvar;
mod finish;
mod hint;
mod keep;
mod kern;
pub mod names;
mod stat;
mod tt;
pub mod ufo;
mod vorg;
pub mod woff;
pub mod woff2;

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use kernest_core::designspace::{normalize_unclamped, Location};
use kernest_core::exportparams;
use kernest_core::interpolate::{check_glyph, Interpolator};
use kernest_core::kerning::pair_value;
use kernest_core::{
    structure, Font, Instance, KernDirection, KernPair, Layer, Master, Metrics, Shape, Sharpness,
};
use serde::Serialize;

use ufo::{designspace, to_ufo, DsRule, DsSource, UfoSource};

/// What to build and where.
#[derive(Debug, Clone)]
pub struct ExportOptions {
    /// One variable font with all masters.
    pub variable: bool,
    /// One static font per exported instance (or per master if there are none).
    pub statics: bool,
    /// TrueType outlines (`.ttf`).
    pub ttf: bool,
    /// PostScript (CFF) outlines (`.otf`), for static fonts.
    pub otf: bool,
    /// Web fonts (`.woff2`, TrueType outlines inside).
    pub woff2: bool,
    /// WOFF 1.0 web fonts (`.woff`, TrueType outlines inside), for older browsers.
    pub woff: bool,
    /// Merge overlapping contours in static fonts (variable fonts keep them, as their
    /// masters must stay compatible).
    pub remove_overlaps: bool,
    /// Apply metrics keys (such as `=n`) to every glyph before building.
    pub apply_metrics_keys: bool,
    /// Add TrueType hinting instructions (TTF and WOFF2; OTF is unaffected), with the
    /// font's hinting settings.
    pub autohint: bool,
    /// Name glyphs in the compiled fonts by their production names.
    pub production_names: bool,
    /// Write an Adobe Font Metrics (`.afm`) file next to each static font (SMO-65).
    pub afm: bool,
    pub out_dir: PathBuf,
    /// The folder of the font file: sbix pictures and SVG files are found relative
    /// to it.
    pub assets_dir: Option<PathBuf>,
}

impl ExportOptions {
    /// TrueType files only, as in earlier versions.
    pub fn ttf(variable: bool, statics: bool, out_dir: impl Into<PathBuf>) -> Self {
        Self {
            variable,
            statics,
            ttf: true,
            otf: false,
            woff2: false,
            woff: false,
            remove_overlaps: false,
            apply_metrics_keys: true,
            autohint: false,
            production_names: false,
            afm: false,
            out_dir: out_dir.into(),
            assets_dir: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedFile {
    pub path: String,
    /// "variable" | "static"
    pub kind: &'static str,
    /// "ttf" | "otf" | "woff2" | "woff"
    pub format: &'static str,
    pub style: String,
    pub bytes: usize,
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub files: Vec<ExportedFile>,
    /// Targets that could not be built, with the reason.
    pub problems: Vec<String>,
    /// Things worth a look in fonts that were built (metrics keys that couldn't be
    /// applied, glyphs that may not interpolate cleanly).
    pub warnings: Vec<String>,
}

pub fn export_preset(
    font: &Font,
    name: &str,
    source_dir: &Path,
    out_dir: Option<&Path>,
) -> Result<ExportReport, String> {
    use kernest_core::presets::{self, ExportFormat};
    presets::validate(&font.export_presets)?;
    let preset = font
        .export_presets
        .iter()
        .find(|p| p.name == name)
        .ok_or_else(|| format!("There is no export preset named \"{name}\"."))?;
    let selected = presets::select_instances(font, &preset.instances)?;
    let destination = out_dir.map(Path::to_path_buf).unwrap_or_else(|| {
        source_dir.join(if preset.folder.is_empty() {
            "build"
        } else {
            &preset.folder
        })
    });
    let options = &preset.options;
    export(
        &selected,
        &ExportOptions {
            variable: options.variable,
            statics: options.statics,
            ttf: preset.formats.contains(&ExportFormat::Ttf),
            otf: preset.formats.contains(&ExportFormat::Otf),
            woff2: preset.formats.contains(&ExportFormat::Woff2),
            woff: preset.formats.contains(&ExportFormat::Woff),
            remove_overlaps: options.remove_overlaps,
            apply_metrics_keys: options.apply_metrics_keys,
            autohint: options.autohint,
            production_names: options.production_names,
            afm: false,
            out_dir: destination,
            assets_dir: Some(source_dir.to_path_buf()),
        },
    )
}

/// A file name part: no spaces or punctuation (e.g. "Kernest Sans" → "KernestSans").
/// Letters of other writing systems stay, with their marks: a Chinese family keeps
/// its name.
pub fn file_stem(s: &str) -> String {
    let out: String = s
        .chars()
        .filter(|&c| {
            c.is_ascii_alphanumeric()
                || c == '-'
                || !(c.is_ascii() || c.is_whitespace() || c.is_control())
        })
        .collect();
    if out.is_empty() {
        "Untitled".into()
    } else {
        out
    }
}

fn compile(input: &Path) -> Result<Vec<u8>, String> {
    let source = fontc::Input::new(input)
        .and_then(|i| i.create_source(&fontc::SourceOptions::default()))
        .map_err(|e| format!("could not read the generated sources: {e}"))?;
    fontc::generate_font(source, fontc::Options::default()).map_err(|e| {
        // fontc's own message only counts FEA errors; the verbose compiler error
        // names the offending lines. Transparent wrappers hide it from source(),
        // so match the variants directly.
        if let fontc::Error::Backend(fontbe::error::Error::FeaCompileError(fea)) = &e {
            return format!("the font compiler failed: {}", fea.display_verbose());
        }
        format!("the font compiler failed: {}", e.display_with_causes())
    })
}

/// A quick TrueType compile of the default master (or an interpolated location) for
/// the text view's feature preview, with the generated and hand-written features and
/// the kerning baked in. Returns the bytes and the glyph order they were built with,
/// so a shaper's glyph ids can be mapped back to names.
pub fn preview_ttf(
    font: &Font,
    master_id: &str,
    location: Option<&Location>,
) -> Result<(Vec<u8>, Vec<String>), String> {
    // Components on missing glyphs or in a cycle can't be compiled (SMO-88).
    let unbroken = kernest_core::badrefs::without_bad_components(font);
    let font = &unbroken;
    let src = match location {
        Some(l) => instance_source(font, "Preview", l)?,
        None => {
            let m = font
                .master(master_id)
                .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
            master_source(font, m, &m.name, true)
        }
    };
    // Mirrors to_ufo: .notdef is glyph id 0 even if the source order lists it later.
    let mut order: Vec<String> = vec![".notdef".into()];
    order.extend(
        src.layers
            .iter()
            .filter(|(n, _)| n != ".notdef")
            .map(|(n, _)| n.clone()),
    );
    let dir =
        tempfile::tempdir().map_err(|e| format!("could not create a temporary folder: {e}"))?;
    let path = dir.path().join("preview.ufo");
    let ufo = to_ufo(&src)?;
    ufo.save(&path)
        .map_err(|e| format!("could not write a UFO: {e}"))?;
    let bytes = compile(&path)?;
    // Glyphs that don't export are left out, so ids shift: the post table names the
    // glyphs as compiled (by production name, mapped back to the source names).
    let order = compiled_order(&bytes, font).unwrap_or(order);
    Ok((bytes, order))
}

/// The source glyph names of a compiled font, by glyph id, from its post table with
/// production names mapped back. `None` when the font has no glyph names.
fn compiled_order(bytes: &[u8], font: &Font) -> Option<Vec<String>> {
    use write_fonts::read::{FontRef, TableProvider};
    let source: HashMap<&str, &str> = font
        .glyphs
        .iter()
        .filter_map(|g| Some((g.production_name.as_deref()?, g.name.as_str())))
        .collect();
    let f = FontRef::new(bytes).ok()?;
    let post = f.post().ok()?;
    let count = f.maxp().ok()?.num_glyphs();
    (0..count)
        .map(|gid| {
            let name = post.glyph_name(write_fonts::types::GlyphId16::new(gid))?;
            Some(source.get(name).copied().unwrap_or(name).to_string())
        })
        .collect()
}

/// Whether TrueType exports are to be hinted at all ("Export TrueType Hints").
fn hints_wanted(font: &Font) -> bool {
    use kernest_core::ttparams;
    sharpness(font) != Some(Sharpness::Off)
        && ttparams::flag(&font.info.custom_parameters, ttparams::EXPORT_HINTS) != Some(false)
}

/// The font's own small-size sharpness, if it has chosen one.
fn sharpness(font: &Font) -> Option<Sharpness> {
    font.info.hinting.as_ref().and_then(|h| h.sharpness)
}

/// The preview compile with the font's TrueType hinting applied, for the edit
/// view's pixel preview. Uses the same settings and mappings as a TTF export, and
/// the glyphs' manual TrueType hints (`master_id`'s, or at `location`).
pub fn hint_preview(
    ttf: &[u8],
    font: &Font,
    master_id: &str,
    location: Option<&Location>,
) -> Result<Vec<u8>, String> {
    let tmp =
        tempfile::tempdir().map_err(|e| format!("could not create a temporary folder: {e}"))?;
    // "Export TrueType Hints" off: shown as it will export, unhinted.
    if !hints_wanted(font) {
        return Ok(ttf.to_vec());
    }
    // The font's own programs take the autohinter's place (SMO-477), and so do
    // manual hints, which an autohinted export leaves out (SMO-499).
    let auto = match keep::restore(ttf, font, false)? {
        Some(own) => own.bytes,
        None if tt::has_manual_hints(font) || sharpness(font) == Some(Sharpness::ByHand) => {
            ttf.to_vec()
        }
        None => hint::autohint(
            ttf,
            &font.info.hinting.clone().unwrap_or_default(),
            font,
            location,
            tmp.path(),
            "preview",
        )?,
    };
    let at = location
        .cloned()
        .or_else(|| font.master(master_id).map(|m| m.location.clone()));
    Ok(tt::add_manual_hints(&auto, font, at.as_ref(), None, false)?.map_or(auto, |h| h.bytes))
}

/// For each on-curve node of `glyph`'s layer, its point number in the compiled
/// `ttf`: `(path, node, point)`. Nodes removing overlaps took away have none.
pub fn point_indexes(
    ttf: &[u8],
    font: &Font,
    glyph: &str,
    master_id: &str,
) -> Result<Vec<(usize, usize, usize)>, String> {
    let layer = font
        .glyph(glyph)
        .and_then(|g| g.layer(master_id))
        .ok_or("That layer doesn't exist.")?;
    tt::node_points(ttf, font, glyph, layer)
}

/// One master as a UFO source. For a static font (`for_static`) each glyph uses the
/// layer that applies at the master's location (a bracket alternate if its ranges
/// include it); for the variable font, the master's own layers.
/// Hints take their numbers from their nodes here, before overlap removal,
/// filters or curve conversion renumber them.
fn settle_hints(source: &mut UfoSource) {
    for (name, layer) in &mut source.layers {
        layer.hints = kernest_core::hinting::settled_hints(source.font, name, layer);
    }
}

fn master_source<'a>(
    font: &'a Font,
    master: &Master,
    style: &'a str,
    for_static: bool,
) -> UfoSource<'a> {
    let mut source = UfoSource {
        font,
        style_name: style,
        metrics: master.metrics,
        layers: font
            .glyphs
            .iter()
            .filter_map(|g| {
                let l = if for_static {
                    font.static_layer(&g.name, &master.id)
                } else {
                    g.layer(&master.id)
                };
                l.map(|l| (g.name.clone(), l.clone()))
            })
            .collect(),
        kerning: font.kerning.get(&master.id).cloned().unwrap_or_default(),
        kerning_rtl: font
            .kerning_rtl
            .get(&master.id)
            .cloned()
            .unwrap_or_default(),
        kerning_vertical: font
            .kerning_vertical
            .get(&master.id)
            .cloned()
            .unwrap_or_default(),
        alternates: Vec::new(),
        location: master.location.clone(),
        instance: None,
        variable: !for_static,
    };
    settle_hints(&mut source);
    source
}

/// The generated glyph name for a glyph's `n`-th alternate (bracket layers).
pub fn alternate_name(glyph: &str, n: usize) -> String {
    format!("{glyph}.BRACKET.{}", n + 1)
}

/// Whether every outline point of the layer is a real place.
fn has_positions(layer: &Layer) -> bool {
    layer.shapes.iter().all(|s| match s {
        Shape::Path(p) => p.nodes.iter().all(|n| n.x.is_finite() && n.y.is_finite()),
        _ => true,
    })
}

/// The font at a design-space location, as one master's worth of data.
fn instance_source<'a>(
    font: &'a Font,
    style: &'a str,
    location: &Location,
) -> Result<UfoSource<'a>, String> {
    // On a master: use it directly (works even if other masters are incompatible).
    let norm = normalize_unclamped(font, location);
    if let Some(m) = font
        .masters
        .iter()
        .find(|m| normalize_unclamped(font, &m.location) == norm)
    {
        return Ok(master_source(font, m, style, true));
    }
    let interp = Interpolator::new(font, location)?;
    let mut layers: Vec<(String, Layer)> = Vec::with_capacity(font.glyphs.len());
    let mut failed: Vec<&str> = Vec::new();
    for g in &font.glyphs {
        match interp.layer(font, &g.name) {
            Ok(l) => layers.push((g.name.clone(), l)),
            Err(_) => failed.push(&g.name),
        }
    }
    if !failed.is_empty() {
        let shown: Vec<&str> = failed.iter().take(8).copied().collect();
        return Err(format!(
            "{style}: {} glyph{} can't be interpolated ({}{})",
            failed.len(),
            if failed.len() == 1 { "" } else { "s" },
            shown.join(", "),
            if failed.len() > 8 { ", …" } else { "" }
        ));
    }
    let per_master: Vec<Vec<f64>> = font
        .masters
        .iter()
        .map(|m| {
            vec![
                m.metrics.ascender,
                m.metrics.cap_height,
                m.metrics.x_height,
                m.metrics.descender,
                m.metrics.italic_angle,
            ]
        })
        .collect();
    let v = interp.values(&per_master);
    let metrics = Metrics {
        ascender: v[0],
        cap_height: v[1],
        x_height: v[2],
        descender: v[3],
        italic_angle: v[4],
    };

    let [kerning, kerning_rtl, kerning_vertical] =
        KernDirection::ALL.map(|d| interpolated_kerning(font, &interp, d));
    let mut source = UfoSource {
        font,
        style_name: style,
        metrics,
        layers,
        kerning,
        kerning_rtl,
        kerning_vertical,
        alternates: Vec::new(),
        location: location.clone(),
        instance: None,
        variable: false,
    };
    settle_hints(&mut source);
    Ok(source)
}

/// One direction's kerning at a location: every pair that exists in any master,
/// interpolated (missing = 0).
fn interpolated_kerning(
    font: &Font,
    interp: &Interpolator,
    direction: KernDirection,
) -> Vec<KernPair> {
    let table = font.kerning_in(direction);
    let keys: BTreeSet<(String, String)> = table
        .values()
        .flatten()
        .map(|p| (p.left.clone(), p.right.clone()))
        .collect();
    let keys: Vec<(String, String)> = keys.into_iter().collect();
    let per_master: Vec<Vec<f64>> = font
        .masters
        .iter()
        .map(|m| {
            let pairs: BTreeMap<(&str, &str), f64> = table
                .get(&m.id)
                .map(|ps| {
                    ps.iter()
                        .map(|p| ((p.left.as_str(), p.right.as_str()), p.value))
                        .collect()
                })
                .unwrap_or_default();
            keys.iter()
                .map(|(l, r)| {
                    pairs
                        .get(&(l.as_str(), r.as_str()))
                        .copied()
                        // A vertical exception this master lacks takes its group value,
                        // as in the variable font's `vkrn`.
                        .or_else(|| {
                            (direction == KernDirection::Vertical)
                                .then(|| pair_value(font, direction, &m.id, l, r))
                                .flatten()
                                .map(|p| p.0)
                        })
                        .unwrap_or(0.0)
                })
                .collect()
        })
        .collect();
    let values = interp.values(&per_master);
    keys.into_iter()
        .zip(values)
        .filter_map(|((left, right), v)| {
            let value = v.round();
            // A zero exception (a glyph on either side) still cancels group kerning.
            let exception = !left.starts_with('@') || !right.starts_with('@');
            (value != 0.0 || exception).then_some(KernPair { left, right, value })
        })
        .collect()
}

/// The glyphs an instance takes from somewhere else in the design space:
/// "Local Interpolation" whole glyphs, "InterpolationWeightY" their heights.
fn split_interpolation(
    font: &Font,
    src: &mut UfoSource,
    location: &Location,
    over: &exportparams::Overrides,
    warnings: &mut Vec<String>,
) -> Result<(), String> {
    for (values, glyphs) in &over.local {
        let mut at = location.clone();
        for (axis, v) in font.axes.iter().zip(values) {
            at.insert(axis.tag.clone(), *v);
        }
        let other = instance_source(font, src.style_name, &at)?;
        for name in glyphs {
            let found = other.layers.iter().find(|(n, _)| n == name);
            match (found, src.layers.iter_mut().find(|(n, _)| n == name)) {
                (Some((_, from)), Some((_, to))) => *to = from.clone(),
                _ => warnings.push(format!("Local Interpolation: there is no glyph {name}.")),
            }
        }
    }
    let Some(weight) = over.weight_y else {
        return Ok(());
    };
    let Some(axis) = font
        .axes
        .iter()
        .find(|a| a.tag == "wght")
        .or_else(|| font.axes.first())
    else {
        warnings.push("InterpolationWeightY: the font has no axis.".into());
        return Ok(());
    };
    let mut at = location.clone();
    at.insert(axis.tag.clone(), weight);
    let other = instance_source(font, src.style_name, &at)?;
    let tall: HashMap<&str, &Layer> = other.layers.iter().map(|(n, l)| (n.as_str(), l)).collect();
    for (name, layer) in &mut src.layers {
        if let Some(from) = tall.get(name.as_str()) {
            take_heights(layer, from);
        }
    }
    Ok(())
}

/// `from`'s y coordinates on `layer`'s points, anchors and components.
fn take_heights(layer: &mut Layer, from: &Layer) {
    for (to, from) in layer.shapes.iter_mut().zip(&from.shapes) {
        match (to, from) {
            (Shape::Path(to), Shape::Path(from)) if to.nodes.len() == from.nodes.len() => {
                for (n, f) in to.nodes.iter_mut().zip(&from.nodes) {
                    n.y = f.y;
                }
            }
            (
                Shape::Component { transform: to, .. },
                Shape::Component {
                    transform: from, ..
                },
            ) => to[5] = from[5],
            _ => {}
        }
    }
    for a in &mut layer.anchors {
        if let Some(f) = from.anchors.iter().find(|f| f.name == a.name) {
            a.y = f.y;
        }
    }
}

/// The font with scaled, turned or slanted components as outlines ("Keep
/// Transformed Components" off).
fn decompose_transformed(font: &Font) -> Result<Font, String> {
    let decompose_glyphs = font
        .glyphs
        .iter()
        .filter(|g| {
            g.layers.iter().flat_map(|l| &l.shapes).any(|s| {
                matches!(s, Shape::Component { transform, .. } if transform[..4] != [1.0, 0.0, 0.0, 1.0])
            })
        })
        .map(|g| g.name.clone())
        .collect();
    let processing = kernest_core::GlyphProcessing {
        decompose_glyphs,
        ..Default::default()
    };
    kernest_core::processing::prepare(font, &[], &[], &processing).map(|(f, _)| f)
}

/// The static fonts an export makes, as (style name, location, instance): the
/// exporting instances, or the masters when no instance exports.
fn static_targets(font: &Font) -> Vec<(String, Location, Option<&Instance>)> {
    if font.instances.iter().any(|i| i.export) {
        font.instances
            .iter()
            .filter(|i| i.export)
            .map(|i| (i.name.clone(), i.location.clone(), Some(i)))
            .collect()
    } else {
        font.masters
            .iter()
            .map(|m| (m.name.clone(), m.location.clone(), None))
            .collect()
    }
}

/// Whether `loc` lies inside the span of `font`'s masters on every axis, so it can
/// be interpolated without extrapolating.
pub(crate) fn within_masters(font: &Font, loc: &Location) -> bool {
    font.axes.iter().all(|a| {
        let df = kernest_core::designspace::design_bounds(a).1;
        let at = |l: &Location| l.get(&a.tag).copied().unwrap_or(df);
        let (lo, hi) = font
            .masters
            .iter()
            .map(|m| at(&m.location))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
                (lo.min(v), hi.max(v))
            });
        let v = at(loc);
        v >= lo - 1e-6 && v <= hi + 1e-6
    })
}

/// The font one variable-font setting exports: its masters ("Disable Masters"), axis
/// ranges and glyphs. Named instances outside the remaining masters are left out.
fn variable_subset(
    font: &Font,
    vf: &kernest_core::VariableFontSetting,
) -> Result<(Font, Vec<String>), String> {
    let font = kernest_core::designspace::with_axis_mappings(font, vf);
    let (base, ranges, mut warnings) =
        kernest_core::designspace::without_masters(&font, &vf.disabled_masters)?;
    let mut setting = vf.clone();
    for r in ranges {
        match setting.axes.iter_mut().find(|s| s.tag == r.tag) {
            Some(s) => {
                let lo = s
                    .min
                    .unwrap_or(f64::NEG_INFINITY)
                    .max(r.min.unwrap_or(f64::NEG_INFINITY));
                let hi = s
                    .max
                    .unwrap_or(f64::INFINITY)
                    .min(r.max.unwrap_or(f64::INFINITY));
                if lo > hi {
                    return Err(format!(
                        "the axis range for \"{}\" doesn't overlap the masters left after Disable Masters",
                        r.tag
                    ));
                }
                s.min = Some(lo);
                s.max = Some(hi);
            }
            None => setting.axes.push(r),
        }
    }
    let (mut reduced, processing) =
        kernest_core::designspace::reduce_for_variable_with_warnings(&base, &setting)?;
    warnings.extend(processing);
    if !vf.disabled_masters.is_empty() {
        let instances = std::mem::take(&mut reduced.instances);
        let (keep, drop): (Vec<_>, Vec<_>) = instances
            .into_iter()
            .partition(|i| kernest_core::designspace::inside_axes(&reduced, &i.location));
        if !drop.is_empty() {
            let names: Vec<String> = drop.iter().map(|i| format!("\"{}\"", i.name)).collect();
            warnings.push(format!(
                "{} can't be reached without the disabled masters and {} left out of the variable font.",
                names.join(", "),
                if drop.len() == 1 { "was" } else { "were" }
            ));
        }
        reduced.instances = keep;
    }
    Ok((reduced, warnings))
}

/// Writes family names in other languages into a font's name table.
fn localized_families(
    report: &mut ExportReport,
    label: &str,
    names_by_language: &BTreeMap<String, String>,
    bytes: Vec<u8>,
) -> Vec<u8> {
    match names::add_localized_families(&bytes, names_by_language) {
        Ok((b, skipped)) => {
            if !skipped.is_empty() {
                report.warnings.push(format!(
                    "{label}: no Windows language for {}; those family names were left out.",
                    skipped.join(", ")
                ));
            }
            b
        }
        Err(e) => {
            report.problems.push(format!(
                "{label}: {e}; exported without localized family names."
            ));
            bytes
        }
    }
}

/// The file stem of a static font: "<Family>-<Style>", using the instance's own family.
fn static_stem(font: &Font, style: &str, inst: Option<&Instance>) -> String {
    if let Some(f) = inst
        .and_then(|i| i.names.file_name.as_deref())
        .and_then(safe_file_name)
    {
        return f;
    }
    let family = inst.map_or(font.info.family_name.as_str(), |i| {
        i.family(&font.info.family_name)
    });
    format!("{}-{}", file_stem(family), file_stem(style))
}

/// A file name (without extension) Windows accepts: characters it forbids become
/// `_`, trailing dots and spaces go, and reserved device names get a `_` in front.
/// `None` when nothing is left.
pub fn safe_file_name(s: &str) -> Option<String> {
    let cleaned: String = s
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.trim_end_matches(['.', ' ']).to_string();
    if cleaned.is_empty() {
        return None;
    }
    let base = cleaned.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((base.starts_with("COM") || base.starts_with("LPT"))
            && base.len() == 4
            && base.as_bytes()[3].is_ascii_digit());
    Some(if reserved {
        format!("_{cleaned}")
    } else {
        cleaned
    })
}

/// The extensions an export writes.
fn extensions(opts: &ExportOptions) -> Vec<&'static str> {
    let mut exts: Vec<&'static str> = Vec::new();
    if opts.ttf {
        exts.push("ttf");
    }
    if opts.otf {
        exts.push("otf");
    }
    if opts.woff2 {
        exts.push("woff2");
    }
    if opts.woff {
        exts.push("woff");
    }
    exts
}

/// A file an export is going to write.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedFile {
    /// Its path inside the export folder, with `/` between folders.
    pub file: String,
    pub format: &'static str,
    pub variable: bool,
}

/// The files `export` would write with these options, without building anything.
/// It takes the same turns as `export`: layered colour fonts, and instances and
/// fonts with their own export parameters.
pub fn planned_files(font: &Font, opts: &ExportOptions) -> Vec<PlannedFile> {
    let (whole, over, _) = exportparams::apply(font, &font.info.custom_parameters);
    let inside = ExportOptions {
        out_dir: PathBuf::new(),
        ..opts.clone()
    };
    let opts = with_overrides(&inside, &over);
    let mut files = Vec::new();
    if kernest_core::layered::is_layered(&whole) {
        plan_layered(&whole, &opts, &mut files);
        return files;
    }
    let own = |i: &Instance| {
        i.export
            && i.custom_parameters
                .iter()
                .any(|p| !p.disabled && exportparams::handles(&p.name))
    };
    let mut rest = whole.clone();
    if over.skip_outside_masters {
        for i in &mut rest.instances {
            i.export &= within_masters(&whole, &i.location);
        }
    }
    if !opts.statics || !rest.instances.iter().any(own) {
        plan_build(&rest, &opts, &mut files);
        return files;
    }
    let special: Vec<Instance> = rest.instances.iter().filter(|i| own(i)).cloned().collect();
    for i in &mut rest.instances {
        i.export &= !own(i);
    }
    let mut common = opts.clone();
    common.statics = rest.instances.iter().any(|i| i.export);
    if common.statics || common.variable {
        plan_build(&rest, &common, &mut files);
    }
    for instance in special {
        let (mut one, own, _) = exportparams::apply(&whole, &instance.custom_parameters);
        if own.skip_outside_masters && !within_masters(&one, &instance.location) {
            continue;
        }
        let mut alone = with_overrides(&opts, &own);
        alone.variable = false;
        one.instances = vec![instance];
        plan_build(&one, &alone, &mut files);
    }
    files
}

/// The files one `build` writes.
fn plan_build(font: &Font, opts: &ExportOptions, files: &mut Vec<PlannedFile>) {
    for variable in [true, false] {
        let wanted = if variable {
            opts.variable && font.masters.len() > 1 && !font.axes.is_empty()
        } else {
            opts.statics
        };
        if !wanted {
            continue;
        }
        let only = ExportOptions {
            variable,
            statics: !variable,
            ..opts.clone()
        };
        for (stem, _) in planned_stems(font, &only) {
            let mut formats = extensions(opts);
            if opts.afm && !variable {
                formats.push("afm");
            }
            files.extend(formats.into_iter().map(|format| {
                let path = opts.out_dir.join(format!("{stem}.{format}"));
                PlannedFile {
                    file: path.to_string_lossy().replace('\\', "/"),
                    format,
                    variable,
                }
            }));
        }
    }
}

/// The files `export_layered` writes: one static font per instance, or per master.
fn plan_layered(whole: &Font, opts: &ExportOptions, files: &mut Vec<PlannedFile>) {
    use kernest_core::layered;
    let jobs: Vec<Option<&Instance>> = if whole.instances.iter().any(|i| i.export) {
        whole
            .instances
            .iter()
            .filter(|i| i.export)
            .map(Some)
            .collect()
    } else {
        whole.masters.iter().map(|_| None).collect()
    };
    let mut used = std::collections::HashSet::new();
    for (n, instance) in jobs.into_iter().enumerate() {
        let params = instance.map_or(&[][..], |i| &i.custom_parameters[..]);
        let label = instance.map_or_else(|| whole.masters[n].name.clone(), |i| i.name.clone());
        let family = instance
            .and_then(|i| i.family_name.clone())
            .unwrap_or_else(|| whole.info.family_name.clone());
        if !used.insert((family, label)) {
            continue;
        }
        let (one, own, _) = exportparams::apply(whole, params);
        let colour = instance.is_some()
            && params.iter().any(|p| {
                !p.disabled
                    && (p.name == "Color Layers to SVG" || p.name == "Color Layers to COLR")
                    && !matches!(p.value.trim(), "0" | "false" | "NO")
            });
        let font = if colour {
            layered::color_font(&one).ok()
        } else {
            match instance {
                Some(i) => layered::master_at(&one, &i.location).map(|m| m.id.clone()),
                None => Some(one.masters[n].id.clone()),
            }
            .map(|master| layered::only_master(&one, &master))
        };
        let Some(mut font) = font else { continue };
        font.instances = instance
            .map(|i| {
                let mut i = i.clone();
                i.location.clear();
                i.disabled_masters.clear();
                i
            })
            .into_iter()
            .collect();
        let mut alone = with_overrides(opts, &own);
        alone.variable = false;
        alone.statics = true;
        plan_build(&font, &alone, files);
    }
}

/// (file stem, what it is) for every font, variable and static, an export makes.
fn planned_stems(font: &Font, opts: &ExportOptions) -> Vec<(String, String)> {
    // (stem, who) for every font, variable and static.
    let mut planned: Vec<(String, String)> = Vec::new();
    if opts.variable {
        if font.variable_fonts.is_empty() {
            planned.push((
                format!("{}-VF", file_stem(&font.info.family_name)),
                "the variable font".into(),
            ));
        } else {
            for vf in &font.variable_fonts {
                planned.push((vf.file_name.clone(), format!("variable font '{}'", vf.name)));
            }
        }
    }
    if opts.statics {
        for (style, _, inst) in static_targets(font) {
            let who = match inst {
                Some(i) if i.has_own_family(&font.info.family_name) => {
                    format!("'{} {}'", i.family(&font.info.family_name), style)
                }
                _ => format!("'{style}'"),
            };
            planned.push((static_stem(font, &style, inst), who));
        }
    }
    planned
}

/// Says that a PostScript name had to be made up, for the first font it happens to.
fn stand_in_name_warning(font: &Font) -> Option<String> {
    static_targets(font).iter().find_map(|(style, _, inst)| {
        let family = inst.map_or(font.info.family_name.as_str(), |i| {
            i.family(&font.info.family_name)
        });
        let chosen = inst.is_some_and(|i| i.names.postscript_font_name.is_some());
        let part = [family, style.as_ref()]
            .into_iter()
            .find(|s| cff::lacks_latin(s))
            .filter(|_| !chosen)?;
        let name = cff::ps_font_name(family, style);
        Some(format!(
            "\"{part}\" has no Latin letters, and a PostScript name can hold no others, so it was written as \"{name}\". To choose that name, write the family and style names in Latin letters and add your own with the globe button beside Family name, or set the instance's PostScript name in Font settings › Exports."
        ))
    })
}

/// Checks that no two fonts of an export would be written to the same file (names
/// are compared ignoring case, as Windows does). The error names the clashing fonts.
fn check_file_clashes(font: &Font, opts: &ExportOptions) -> Result<(), String> {
    let exts = extensions(opts);
    let planned = planned_stems(font, opts);
    // Lower-cased file name → (who, file name as written).
    let mut seen: BTreeMap<String, (&str, String)> = BTreeMap::new();
    for (stem, who) in &planned {
        for ext in &exts {
            let file = format!("{stem}.{ext}");
            if let Some((first, written)) = seen.get(&file.to_lowercase()) {
                return Err(format!(
                    "{first} and {who} would both be exported as {written}. Give one of them another style or family name in Font settings › Exports. Nothing was exported."
                ));
            }
            seen.insert(file.to_lowercase(), (who, file));
        }
    }
    Ok(())
}

fn write_out(dir: &Path, file: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = dir.join(file);
    std::fs::write(&path, bytes).map_err(|e| format!("could not write {}: {e}", path.display()))?;
    Ok(path)
}

/// For OTF: masters without stems get them measured from their glyphs for the
/// PostScript hints (SMO-71). Says what was measured, for the export log.
fn measured_stems_notes(font: &Font) -> Vec<String> {
    let ps = font.info.ps_hinting.as_ref();
    let snap_h = ps.is_some_and(|p| !p.stem_snap_h.is_empty());
    let snap_v = ps.is_some_and(|p| !p.stem_snap_v.is_empty());
    let list = |v: &[f64]| {
        v.iter()
            .map(|x| x.to_string())
            .collect::<Vec<_>>()
            .join(", ")
    };
    let mut out = Vec::new();
    for m in &font.masters {
        let need_h = !snap_h && !m.stems.iter().any(|s| s.horizontal);
        let need_v = !snap_v && !m.stems.iter().any(|s| !s.horizontal);
        if !need_h && !need_v {
            continue;
        }
        let (h, v) = kernest_core::hinting::measure_master_stems(font, &m.id);
        let mut parts = Vec::new();
        if need_h && !h.is_empty() {
            parts.push(format!("horizontal {}", list(&h)));
        }
        if need_v && !v.is_empty() {
            parts.push(format!("vertical {}", list(&v)));
        }
        out.push(if parts.is_empty() {
            format!(
                "PostScript hints: master \"{}\" has no stems and none could be measured, so its glyphs have no stem hints.",
                m.name
            )
        } else {
            format!(
                "PostScript hints: master \"{}\" has no stems, so they were measured from the glyphs ({}).",
                m.name,
                parts.join("; ")
            )
        });
    }
    out
}

/// Exports several fonts into the same folder (SMO-465). Nothing is written when
/// two of them would go to the same file.
pub fn export_all(fonts: &[(Font, ExportOptions)]) -> Result<ExportReport, String> {
    // A font with one master has no variable font to ask for.
    let fonts: Vec<(&Font, ExportOptions)> = fonts
        .iter()
        .map(|(font, opts)| {
            let mut opts = opts.clone();
            opts.variable &= font.masters.len() > 1 && !font.axes.is_empty();
            (font, opts)
        })
        .collect();
    let mut seen: BTreeMap<String, String> = BTreeMap::new();
    for (font, opts) in &fonts {
        // The parameters may rename or move what is written.
        let (whole, over, _) = exportparams::apply(font, &font.info.custom_parameters);
        let opts = with_overrides(opts, &over);
        let mut own = std::collections::BTreeSet::new();
        for ext in extensions(&opts) {
            for (stem, _) in planned_stems(&whole, &opts) {
                let path = opts.out_dir.join(format!("{stem}.{ext}"));
                own.insert(path.display().to_string().to_lowercase());
            }
        }
        for file in own {
            if let Some(other) = seen.insert(file.clone(), font.info.family_name.clone()) {
                return Err(format!(
                    "\"{other}\" and \"{}\" would both be exported as {file}. Give one of them another family name. Nothing was exported.",
                    font.info.family_name
                ));
            }
        }
    }
    let mut all = ExportReport::default();
    for (font, opts) in &fonts {
        let family = &font.info.family_name;
        match export(font, opts) {
            Ok(report) => {
                all.files.extend(report.files);
                all.problems.extend(report.problems);
                all.warnings.extend(
                    report
                        .warnings
                        .into_iter()
                        .map(|w| format!("{family}: {w}")),
                );
            }
            Err(e) => all.warnings.push(format!("{family}: {e}")),
        }
    }
    Ok(all)
}

/// Builds the fonts, after the custom parameters that change what an export holds
/// (SMO-474). An instance with its own such parameters is built on its own, so they
/// reach no other file.
pub fn export(font: &Font, opts: &ExportOptions) -> Result<ExportReport, String> {
    let (mut whole, over, mut warnings) = exportparams::apply(font, &font.info.custom_parameters);
    // Linked masters export with their source's widths and kerning, edited or not.
    kernest_core::linkmetrics::sync(&mut whole);
    // Metrics keys move linked outlines, so apply them while every master is there.
    if !kernest_core::linkmetrics::links(&whole).is_empty() {
        whole = kernest_core::metricskeys::apply_all(&whole).0;
        kernest_core::linkmetrics::sync(&mut whole);
    }
    let opts = with_overrides(opts, &over);
    if let Some(id) = whole.info.vendor_id.as_deref() {
        if !ufo::is_vendor_tag(id) {
            warnings.push(format!(
                "Vendor ID \"{id}\" was left out: it can be up to four plain characters."
            ));
        }
    }
    if kernest_core::layered::is_layered(&whole) {
        return export_layered(&whole, &opts, &over, warnings);
    }
    let own = |i: &Instance| {
        i.export
            && i.custom_parameters
                .iter()
                .any(|p| !p.disabled && exportparams::handles(&p.name))
    };
    let mut rest = whole.clone();
    if over.skip_outside_masters {
        for i in &mut rest.instances {
            i.export &= within_masters(&whole, &i.location);
        }
    }
    if !opts.statics || !rest.instances.iter().any(own) {
        let mut report = build(&rest, &opts, &over)?;
        warnings.append(&mut report.warnings);
        report.warnings = warnings;
        return Ok(report);
    }
    let special: Vec<Instance> = rest.instances.iter().filter(|i| own(i)).cloned().collect();
    for i in &mut rest.instances {
        i.export &= !own(i);
    }
    // With no other instance left, static fonts would fall back to the masters.
    let mut common = opts.clone();
    common.statics = rest.instances.iter().any(|i| i.export);
    let mut report = if common.statics || common.variable {
        build(&rest, &common, &over)?
    } else {
        ExportReport::default()
    };
    warnings.append(&mut report.warnings);
    for instance in special {
        let (mut one, own, notes) = exportparams::apply(&whole, &instance.custom_parameters);
        warnings.extend(notes.into_iter().map(|w| format!("{}: {w}", instance.name)));
        if own.skip_outside_masters && !within_masters(&one, &instance.location) {
            continue;
        }
        let mut alone = with_overrides(&opts, &own);
        alone.variable = false;
        one.instances = vec![instance];
        let built = build(&one, &alone, &own.over(&over))?;
        report.files.extend(built.files);
        report.problems.extend(built.problems);
        warnings.extend(built.warnings);
    }
    warnings.dedup();
    report.warnings = warnings;
    Ok(report)
}

/// A layered colour font (Glyphs Handbook 15.2): every instance is one colour's
/// master as a font of its own, or all the layers in one SVG or COLR colour font.
fn export_layered(
    whole: &Font,
    opts: &ExportOptions,
    over: &exportparams::Overrides,
    mut warnings: Vec<String>,
) -> Result<ExportReport, String> {
    use kernest_core::layered;
    if opts.variable {
        warnings.push(
            "A layered colour font isn't interpolated, so no variable font was written.".into(),
        );
    }
    // Without instances, each master is exported under its own name.
    let jobs: Vec<Option<&Instance>> = if whole.instances.iter().any(|i| i.export) {
        whole
            .instances
            .iter()
            .filter(|i| i.export)
            .map(Some)
            .collect()
    } else {
        whole.masters.iter().map(|_| None).collect()
    };
    let mut report = ExportReport::default();
    let mut used = std::collections::HashSet::new();
    for (n, instance) in jobs.into_iter().enumerate() {
        let params = instance.map_or(&[][..], |i| &i.custom_parameters[..]);
        let label = instance.map_or_else(|| whole.masters[n].name.clone(), |i| i.name.clone());
        let family = instance
            .and_then(|i| i.family_name.clone())
            .unwrap_or_else(|| whole.info.family_name.clone());
        if !used.insert((family, label.clone())) {
            report.problems.push(format!(
                "{label}: another instance has this name, so only one of them was written."
            ));
            continue;
        }
        let (one, own, notes) = exportparams::apply(whole, params);
        warnings.extend(notes.into_iter().map(|w| format!("{label}: {w}")));
        let switch = |name: &str| {
            instance.is_some()
                && params.iter().any(|p| {
                    !p.disabled && p.name == name && !matches!(p.value.trim(), "0" | "false" | "NO")
                })
        };
        let (svg, colr) = (
            switch("Color Layers to SVG"),
            switch("Color Layers to COLR"),
        );
        let mut both = own.clone().over(over);
        let mut font = if svg || colr {
            match layered::color_font(&one) {
                Ok(font) => {
                    both.colr_table = Some(colr && both.colr_table != Some(false));
                    font
                }
                Err(e) => {
                    report.problems.push(format!("{label}: {e}"));
                    continue;
                }
            }
        } else {
            let master = match instance {
                Some(i) => layered::master_at(&one, &i.location).map(|m| m.id.clone()),
                None => Some(one.masters[n].id.clone()),
            };
            let Some(master) = master else {
                report.problems.push(format!(
                    "{label}: no master is at this place on the Color axis, so it was left out."
                ));
                continue;
            };
            layered::only_master(&one, &master)
        };
        font.info
            .custom_parameters
            .retain(|p| p.name != "Color Layers to SVG");
        if svg {
            font.info
                .custom_parameters
                .push(kernest_core::CustomParameter {
                    name: "Color Layers to SVG".into(),
                    value: "1".into(),
                    disabled: false,
                });
        }
        font.instances = instance
            .map(|i| {
                let mut i = i.clone();
                i.location.clear();
                i.disabled_masters.clear();
                i
            })
            .into_iter()
            .collect();
        let mut alone = with_overrides(opts, &own);
        alone.variable = false;
        alone.statics = true;
        let built = build(&font, &alone, &both)?;
        report.files.extend(built.files);
        report.problems.extend(built.problems);
        warnings.extend(built.warnings);
    }
    warnings.dedup();
    report.warnings = warnings;
    Ok(report)
}

fn with_overrides(opts: &ExportOptions, over: &exportparams::Overrides) -> ExportOptions {
    let mut o = opts.clone();
    if let Some(folder) = &over.folder {
        o.out_dir = o.out_dir.join(folder);
    }
    o.production_names &= !over.no_production_names;
    if over.truetype && o.otf {
        (o.ttf, o.otf) = (true, false);
    }
    o.woff = over.woff.unwrap_or(o.woff);
    o.woff2 = over.woff2.unwrap_or(o.woff2);
    if over.web_only {
        (o.ttf, o.otf) = (false, false);
        o.woff2 |= !o.woff;
    }
    o.autohint &= !over.manual;
    o
}

/// Builds the requested fonts into `opts.out_dir`. Targets that fail are listed in
/// `problems`; the others are still written.
fn build(
    font: &Font,
    opts: &ExportOptions,
    over: &exportparams::Overrides,
) -> Result<ExportReport, String> {
    // The font's choice wins over the export's tick; a "manual" parameter still wins over both.
    let mut opts = opts.clone();
    if let Some(s) = sharpness(font) {
        opts.autohint = s == Sharpness::Automatic && !over.manual;
    }
    let opts = &opts;
    std::fs::create_dir_all(&opts.out_dir)
        .map_err(|e| format!("could not create {}: {e}", opts.out_dir.display()))?;
    let tmp =
        tempfile::tempdir().map_err(|e| format!("could not create a temporary folder: {e}"))?;
    let family = file_stem(&font.info.family_name);
    let mut report = ExportReport::default();
    let flat;
    let font = if over.decompose_transformed == Some(true) {
        flat = decompose_transformed(font)?;
        &flat
    } else {
        font
    };

    if !opts.ttf && !opts.otf && !opts.woff2 && !opts.woff {
        return Err("Choose at least one format: TTF, OTF, WOFF2 or WOFF.".into());
    }
    // OS/2 and post parameters with values that can't be used (SMO-27).
    report.warnings.extend(kernest_core::os2params::check(font));
    report.warnings.extend(stand_in_name_warning(font));
    if opts.variable && font.masters.len() > 1 {
        let outside: Vec<String> = font
            .instances
            .iter()
            .filter(|i| i.export && !within_masters(font, &i.location))
            .map(|i| format!("\"{}\"", i.name))
            .collect();
        if !outside.is_empty() {
            report.warnings.push(format!(
                "Extrapolated instances are left out of variable fonts: {}.",
                outside.join(", ")
            ));
        }
    }
    if opts.variable
        && (over.curve_error.is_some() || over.weight_y.is_some() || !over.local.is_empty())
    {
        report.warnings.push(
            "TrueType Curve Error, InterpolationWeightY and Local Interpolation change static fonts only."
                .into(),
        );
    }
    // Manual hints name points of the outlines as fontc converts them.
    let hinted_by_hand = font
        .glyphs
        .iter()
        .any(|g| g.layers.iter().any(|l| !l.tt_hints.is_empty()));
    let curve_error = over.curve_error.filter(|_| !hinted_by_hand);
    if over.curve_error.is_some() && hinted_by_hand {
        report.warnings.push(
            "TrueType Curve Error isn't applied to a font with manual TrueType hints.".into(),
        );
    }
    // Webfonts without glyph names get a version 3 post table.
    let web = |tt: &[u8]| -> Result<Vec<u8>, String> {
        if over.no_web_glyph_names == Some(true) && over.post_type != Some(3) {
            hint::without_glyph_names(tt)
        } else {
            Ok(tt.to_vec())
        }
    };
    // Text tokens Kernest doesn't know stay as written (SMO-75).
    let unknown = kernest_core::tokens::unknown_in_font(font);
    if !unknown.is_empty() {
        let list: Vec<String> = unknown
            .iter()
            .map(|(field, t)| format!("{t} ({field})"))
            .collect();
        report.warnings.push(format!(
            "Unknown text tokens were left as they are: {}.",
            list.join(", ")
        ));
    }
    // Contextual anchors that can't be used (SMO-50).
    report.warnings.extend(
        kernest_core::contextual::check(font)
            .into_iter()
            .map(|p| format!("Contextual anchors: {p}")),
    );
    // Table switches kept as custom parameters that Kernest can't act on.
    for p in &font.info.custom_parameters {
        let on = !p.disabled && !matches!(p.value.trim(), "0" | "false" | "NO");
        if on
            && p.name.starts_with("Export ")
            && p.name.ends_with(" Table")
            && !exportparams::is_compiler_parameter(&p.name)
        {
            report.warnings.push(format!(
                "{} isn't supported; that table wasn't written.",
                p.name
            ));
        }
    }
    if opts.otf {
        report.warnings.extend(measured_stems_notes(font));
    }
    // CFF has no glyph name table other than version 3.
    if opts.otf && over.post_type == Some(2) {
        report
            .warnings
            .push(exportparams::unsupported("Post Table Type"));
    }
    if over.vmtx == Some(true) && !font.uses_vertical_metrics() {
        report
            .warnings
            .push(exportparams::unsupported("Export vmtx Table"));
    }
    // Components on missing glyphs or in a cycle are left out (SMO-88).
    report.warnings.extend(
        kernest_core::badrefs::messages(font)
            .into_iter()
            .map(|m| format!("Components: {m} It was left out of the export.")),
    );
    let unbroken = kernest_core::badrefs::without_bad_components(font);
    let font = &unbroken;
    check_file_clashes(font, opts)?;
    // Smart components become outlines; the compiler only sees plain shapes.
    let flat = kernest_core::smart::flatten_font(font);
    // Components sit where their anchors say, so exported positions are current.
    let mut aligned = kernest_core::anchors::align_all(&flat);
    // Composites take part in mark positioning with their components' anchors.
    kernest_core::anchors::propagate_all(&mut aligned);
    // "Disable Nice Names" (SMO-68): the glyph names are the final names.
    if !opts.production_names || font.info.disables_nice_names {
        let custom = kernest_core::customdata::current();
        for g in &mut aligned.glyphs {
            // Custom glyph data would otherwise supply a production name (SMO-57);
            // naming the glyph after itself keeps it.
            let from_data = custom
                .as_ref()
                .is_some_and(|d| d.entry(&g.name).is_some_and(|e| e.production.is_some()));
            g.production_name = from_data.then(|| g.name.clone());
        }
    }
    let font = &aligned;
    let keyed;
    let font = if opts.apply_metrics_keys {
        let (f, problems) = kernest_core::metricskeys::apply_all(font);
        report
            .warnings
            .extend(problems.into_iter().map(|p| format!("Metrics keys: {p}")));
        keyed = f;
        &keyed
    } else {
        font
    };
    // Stroked paths are drawn as the outlines they make.
    let stroked = kernest_core::stroke::expand_font(font);
    let font = &stroked;
    // Colour layers become ordinary glyphs; COLR and CPAL are added to each file.
    let (split, colored) = kernest_core::color::split_color_layers(font);
    let font = &split;
    // "Color Palette for CPAL" / "for SVG": the chosen palette goes first.
    let mut chosen = |name: &str, i: Option<usize>| {
        let Some(i) = i else { return font.clone() };
        kernest_core::color::with_default_palette(font, i).unwrap_or_else(|| {
            report.warnings.push(format!(
                "{name}: the font has no palette {i}; palettes are numbered from 0."
            ));
            font.clone()
        })
    };
    let colr_font = chosen("Color Palette for CPAL", over.cpal_palette);
    let svg_font = chosen("Color Palette for SVG", over.svg_palette);
    let colorize = |report: &mut ExportReport,
                    label: &str,
                    ids_from: &[u8],
                    bytes: Vec<u8>,
                    variable: bool,
                    location: Option<&kernest_core::designspace::Location>|
     -> Vec<u8> {
        // sbix bitmaps and SVG documents (S63), next to or instead of COLR.
        let master_id = location
            .and_then(|loc| font.masters.iter().find(|m| &m.location == loc))
            .or(font.masters.first())
            .map(|m| m.id.clone())
            .unwrap_or_default();
        let bytes = match bitmap::add_to(
            &svg_font,
            &colored,
            ids_from,
            bytes.clone(),
            &master_id,
            opts.assets_dir.as_deref(),
        ) {
            Ok(b) => b,
            Err(e) => {
                report
                    .problems
                    .push(format!("{label}: {e}; exported without bitmaps and SVG."));
                bytes
            }
        };
        // "Export COLR Table" off: only the fallback outlines, no colour tables.
        if colored.is_empty() || over.colr_table == Some(false) {
            return bytes;
        }
        let with = colr::glyph_ids(ids_from)
            .map(|mut ids| {
                // Colour glyphs are looked up by source name; with production
                // names the compiled font carries those instead.
                for g in &font.glyphs {
                    if let Some(p) = &g.production_name {
                        if let Some(&id) = ids.get(p) {
                            ids.insert(g.name.clone(), id);
                        }
                    }
                }
                ids
            })
            .and_then(|ids| {
                if variable {
                    colr::variable_tables(&colr_font, &colored, &ids)
                } else if let Some(m) =
                    location.and_then(|loc| font.masters.iter().find(|m| &m.location == loc))
                {
                    colr::tables_at(&colr_font, &colored, &ids, &m.id)
                } else {
                    colr::tables(&colored, &colr_font.palettes, &ids)
                }
            })
            .and_then(|(c, p)| colr::add_tables(&bytes, &c, &p));
        match with {
            Ok(b) => b,
            Err(e) => {
                report
                    .problems
                    .push(format!("{label}: {e}; exported without colour."));
                bytes
            }
        }
    };
    let hinting = font.info.hinting.clone().unwrap_or_default();
    // The TrueType bytes for TTF and WOFF2: hinted if asked (a failure is reported and
    // the unhinted font is used).
    let wanted = hints_wanted(font);
    let own_hinting = wanted && kernest_core::truetype::is_kept(&font.info);
    if wanted && opts.autohint && !own_hinting && (opts.ttf || opts.woff2 || opts.woff) {
        report.warnings.extend(hint::option_warnings(&hinting));
    }
    if own_hinting && (opts.ttf || opts.woff2 || opts.woff) {
        report.warnings.push(
            "The font keeps its own TrueType hinting, so it wasn't autohinted. Switch off the fpgm Table and prep Table parameters to autohint it."
                .into(),
        );
    }
    let hinted = |report: &mut ExportReport,
                  label: &str,
                  name: &str,
                  bytes: &[u8],
                  location: Option<&Location>,
                  autohint: bool|
     -> Vec<u8> {
        if !wanted
            || own_hinting
            || !opts.autohint
            || !autohint
            || !(opts.ttf || opts.woff2 || opts.woff)
        {
            return bytes.to_vec();
        }
        match hint::autohint(bytes, &hinting, font, location, tmp.path(), name) {
            // The autohinter's cvar can have empty variations (SMO-17).
            Ok(h) => match cvar::repair(&h) {
                Ok((fixed, repair)) => {
                    if let Some(w) = repair.warning() {
                        report.warnings.push(format!("{label}: {w}"));
                    }
                    fixed
                }
                Err(e) => {
                    report.problems.push(format!("{label} (cvar): {e}"));
                    h
                }
            },
            Err(e) => {
                report
                    .problems
                    .push(format!("{label}: {e}; exported without hinting."));
                bytes.to_vec()
            }
        }
    };
    // The font's own gasp table ("gasp Table") replaces the autohinter's.
    let gasp =
        (!font.info.gasp.is_empty()).then(|| kernest_core::hinting::gasp_table(&font.info.gasp));
    // `layers`: the outlines a static font was compiled from (`None` for a variable
    // font, which is compiled from the masters of `source`: the font, or the part of
    // it a variable-font setting exports).
    let truetype = |report: &mut ExportReport,
                    label: &str,
                    name: &str,
                    bytes: &[u8],
                    location: Option<&Location>,
                    autohint: bool,
                    layers: Option<&[(String, Layer)]>,
                    source: &Font|
     -> Vec<u8> {
        let tt = hinted(report, label, name, bytes, location, autohint);
        // The hinting the font was opened with goes back in (SMO-477).
        let tt = if wanted && (opts.ttf || opts.woff2 || opts.woff) {
            match keep::restore(&tt, source, layers.is_none()) {
                Ok(Some(h)) => {
                    report
                        .warnings
                        .extend(h.warnings.into_iter().map(|w| format!("{label}: {w}")));
                    h.bytes
                }
                Ok(None) => tt,
                Err(e) => {
                    report.problems.push(format!(
                        "{label}: {e}; exported without the font's own hinting."
                    ));
                    tt
                }
            }
        } else {
            tt
        };
        // An autohinted export leaves the manual hints out, as Glyphs does (SMO-499).
        let auto = wanted && !own_hinting && opts.autohint && autohint;
        if auto && tt::has_manual_hints(source) {
            let note = format!(
                "{label}: the manual TrueType hints were left out, because Autohint is on."
            );
            if (opts.ttf || opts.woff2 || opts.woff) && !report.warnings.contains(&note) {
                report.warnings.push(note);
            }
        }
        let tt = if wanted && !auto && (opts.ttf || opts.woff2 || opts.woff) {
            match tt::add_manual_hints(&tt, source, location, layers, layers.is_none()) {
                Ok(Some(h)) => {
                    report
                        .warnings
                        .extend(h.warnings.into_iter().map(|w| format!("{label}: {w}")));
                    h.bytes
                }
                Ok(None) => tt,
                Err(e) => {
                    report.problems.push(format!(
                        "{label}: {e}; exported without the manual TrueType hints."
                    ));
                    tt
                }
            }
        } else {
            tt
        };
        match &gasp {
            Some(g) => match hint::put_table(&tt, b"gasp", g) {
                Ok(b) => b,
                Err(e) => {
                    report.problems.push(format!("{label} (gasp): {e}"));
                    tt
                }
            },
            None => tt,
        }
    };
    // The naming and table parameters go in last (SMO-501).
    let finished =
        |report: &mut ExportReport, label: &str, bytes: Vec<u8>, variable: bool| -> Vec<u8> {
            let done = finish::apply(bytes.clone(), over, variable).and_then(|b| {
                if over.post_type == Some(3) {
                    hint::without_glyph_names(&b)
                } else {
                    Ok(b)
                }
            });
            done.unwrap_or_else(|e| {
                report.problems.push(format!(
                    "{label}: {e}; exported without the naming and table parameters."
                ));
                bytes
            })
        };
    let emit = |report: &mut ExportReport,
                kind: &'static str,
                format: &'static str,
                style: &str,
                file: String,
                bytes: &[u8]|
     -> Result<(), String> {
        let path = write_out(&opts.out_dir, &file, bytes)?;
        report.files.push(ExportedFile {
            path: path.display().to_string(),
            kind,
            format,
            style: style.to_string(),
            bytes: bytes.len(),
        });
        Ok(())
    };

    if opts.variable && font.masters.len() > 1 {
        let warned: Vec<&str> = font
            .glyphs
            .iter()
            .filter(|g| {
                g.export && kernest_core::interpolation_quality::has_warnings(font, &g.name)
            })
            .map(|g| g.name.as_str())
            .collect();
        if !warned.is_empty() {
            let shown: Vec<&str> = warned.iter().take(8).copied().collect();
            report.warnings.push(format!(
                "{} glyph{} may not interpolate cleanly ({}{}). See Interpolation warnings in the Glyphs tab.",
                warned.len(),
                if warned.len() == 1 { "" } else { "s" },
                shown.join(", "),
                if warned.len() > 8 { ", \u{2026}" } else { "" }
            ));
        }
    }
    if opts.variable {
        let emit_variable = |report: &mut ExportReport,
                             stat_font: &Font,
                             label: &str,
                             file_base: &str,
                             with_stat: bool,
                             bytes: Vec<u8>|
         -> Result<(), String> {
            // "Export STAT Table" off: no STAT, not even fontc's axis-only one.
            let add_stat = |b: &[u8]| {
                if with_stat {
                    stat::add_stat(stat_font, b)
                } else {
                    stat::remove_stat(b)
                }
            };
            let bytes = match add_stat(&bytes) {
                Ok(b) => b,
                Err(e) => {
                    report.problems.push(format!("{label} (STAT): {e}"));
                    bytes
                }
            };
            let bytes =
                localized_families(report, label, &stat_font.info.localized_family_names, bytes);
            let tt = truetype(
                report, label, file_base, &bytes, None, true, None, stat_font,
            );
            let tt = colorize(report, label, &bytes, tt, true, None);
            let tt = finished(report, label, tt, true);
            if opts.ttf {
                emit(
                    report,
                    "variable",
                    "ttf",
                    label,
                    format!("{file_base}.ttf"),
                    &tt,
                )?;
            }
            if opts.woff2 {
                match web(&tt).and_then(|tt| woff2::to_woff2(&tt)) {
                    Ok(w) => emit(
                        report,
                        "variable",
                        "woff2",
                        label,
                        format!("{file_base}.woff2"),
                        &w,
                    )?,
                    Err(e) => report.problems.push(format!("{label} (WOFF2): {e}")),
                }
            }
            if opts.woff {
                match web(&tt).and_then(|tt| woff::to_woff(&tt)) {
                    Ok(w) => emit(
                        report,
                        "variable",
                        "woff",
                        label,
                        format!("{file_base}.woff"),
                        &w,
                    )?,
                    Err(e) => report.problems.push(format!("{label} (WOFF): {e}")),
                }
            }
            if opts.otf {
                let subroutines = over.no_subroutines != Some(true);
                match variable_otf(stat_font, &bytes, subroutines)
                    .and_then(|o| vorg::add(&o, &bytes))
                    .map(|o| {
                        let o = colorize(report, &format!("{label} (OTF)"), &bytes, o, true, None);
                        match add_stat(&o) {
                            Ok(s) => s,
                            Err(e) => {
                                report.problems.push(format!("{label} (OTF, STAT): {e}"));
                                o
                            }
                        }
                    })
                    .map(|o| finished(report, &format!("{label} (OTF)"), o, true))
                {
                    Ok(o) => emit(
                        report,
                        "variable",
                        "otf",
                        label,
                        format!("{file_base}.otf"),
                        &o,
                    )?,
                    Err(e) => report.problems.push(format!("{label} (OTF): {e}")),
                }
            }
            Ok(())
        };
        if font.variable_fonts.is_empty() {
            match variable(font, tmp.path()) {
                Ok(bytes) => emit_variable(
                    &mut report,
                    font,
                    "Variable",
                    &format!("{family}-VF"),
                    true,
                    bytes,
                )?,
                Err(e) => report.problems.push(format!("Variable font: {e}")),
            }
        } else {
            for (i, vf) in font.variable_fonts.iter().enumerate() {
                let dir = tmp.path().join(format!("vf{i}"));
                std::fs::create_dir_all(&dir)
                    .map_err(|e| format!("could not create {}: {e}", dir.display()))?;
                let reduced = match variable_subset(font, vf) {
                    Ok((mut r, warnings)) => {
                        report
                            .warnings
                            .extend(warnings.into_iter().map(|w| format!("{}: {w}", vf.name)));
                        // The variable font's own family name and name table entries.
                        if let Some(f) = vf
                            .family_name
                            .as_deref()
                            .map(str::trim)
                            .filter(|f| !f.is_empty())
                        {
                            r.info.family_name = f.to_string();
                            // The font's other languages name another family.
                            r.info.localized_family_names.clear();
                        }
                        r.info
                            .custom_parameters
                            .extend(vf.name_records.iter().map(|n| {
                                kernest_core::CustomParameter {
                                    name: "Name Table Entry".into(),
                                    value: n.to_glyphs(),
                                    disabled: false,
                                }
                            }));
                        // Export-specific feature code for this variable font.
                        if !vf.feature_parameters.is_empty() {
                            let (f, warnings) =
                                kernest_core::featureedits::for_export(&r, &vf.feature_parameters);
                            report
                                .warnings
                                .extend(warnings.into_iter().map(|w| format!("{}: {w}", vf.name)));
                            r = f;
                        }
                        r
                    }
                    Err(e) => {
                        report.problems.push(format!("{}: {e}", vf.name));
                        continue;
                    }
                };
                match variable(&reduced, &dir) {
                    Ok(bytes) => emit_variable(
                        &mut report,
                        &reduced,
                        &vf.name,
                        &vf.file_name,
                        vf.export_stat,
                        bytes,
                    )?,
                    Err(e) => report.problems.push(format!("{}: {e}", vf.name)),
                }
            }
        }
    }

    // Compiled glyph names back to the source's, for the kern table.
    let production_to_name: HashMap<String, String> = font
        .glyphs
        .iter()
        .filter_map(|g| Some((g.production_name.clone()?, g.name.clone())))
        .collect();
    if opts.statics {
        let targets = static_targets(font);
        for (i, (style, location, inst)) in targets.iter().enumerate() {
            // Masters this instance is interpolated without.
            let thinned;
            let font = match inst.filter(|i| !i.disabled_masters.is_empty()) {
                Some(i) => {
                    match kernest_core::designspace::without_masters(font, &i.disabled_masters) {
                        Ok((f, _, warnings)) => {
                            report
                                .warnings
                                .extend(warnings.into_iter().map(|w| format!("{style}: {w}")));
                            if !within_masters(&f, location) {
                                report.problems.push(format!(
                                    "{style}: its location can't be reached without {}; skipped.",
                                    i.disabled_masters.join(", ")
                                ));
                                continue;
                            }
                            thinned = f;
                            &thinned
                        }
                        Err(e) => {
                            report.problems.push(format!("{style}: {e}"));
                            continue;
                        }
                    }
                }
                None => font,
            };
            // Glyph processing for this instance: renames and swaps, Remove/Keep
            // Glyphs, Decompose Glyphs (SMO-28).
            let swapped;
            let font = match inst.filter(|i| {
                !i.rename_glyphs.is_empty()
                    || !i.remove_glyphs.is_empty()
                    || !i.processing.keep_glyphs.is_empty()
                    || !i.processing.decompose_glyphs.is_empty()
                    || i.processing.decompose_components
            }) {
                Some(i) => match kernest_core::processing::prepare(
                    font,
                    &i.rename_glyphs,
                    &i.remove_glyphs,
                    &i.processing,
                ) {
                    Ok((f, warnings)) => {
                        report
                            .warnings
                            .extend(warnings.into_iter().map(|w| format!("{style}: {w}")));
                        swapped = f;
                        &swapped
                    }
                    Err(e) => {
                        report.problems.push(format!("{style}: {e}"));
                        continue;
                    }
                },
                None => font,
            };
            // Export-specific feature code (Replace Feature, Remove Features…).
            let edited;
            let font = match inst.filter(|i| !i.feature_parameters.is_empty()) {
                Some(i) => {
                    let (f, warnings) =
                        kernest_core::featureedits::for_export(font, &i.feature_parameters);
                    report
                        .warnings
                        .extend(warnings.into_iter().map(|w| format!("{style}: {w}")));
                    edited = f;
                    &edited
                }
                None => font,
            };
            let mut filter_warnings = Vec::new();
            let built = instance_source(font, style, location).and_then(|mut src| {
                src.instance = *inst;
                split_interpolation(font, &mut src, location, over, &mut filter_warnings)?;
                let processing = inst.map(|i| &i.processing);
                // Named here: the compiler and the union would only fail on it.
                if let Some((glyph, _)) = src.layers.iter().find(|(_, l)| !has_positions(l)) {
                    return Err(format!("{glyph}: an outline has a point with no position."));
                }
                // PreFilter runs before overlaps are removed, Filter after (SMO-28).
                if let Some(p) = processing {
                    kernest_core::processing::run_filters(
                        &mut src.layers,
                        &p.pre_filters,
                        "PreFilter",
                        &mut filter_warnings,
                    );
                }
                if opts.remove_overlaps && !processing.is_some_and(|p| p.keep_overlaps) {
                    for (_, layer) in &mut src.layers {
                        kernest_core::overlap::remove_overlaps(layer);
                    }
                }
                if let Some(p) = processing {
                    kernest_core::processing::run_filters(
                        &mut src.layers,
                        &p.filters,
                        "Filter",
                        &mut filter_warnings,
                    );
                }
                let path = tmp.path().join(format!("instance{i}.ufo"));
                let ufo = to_ufo(&src)?;
                // The TrueType outlines, when they aren't left to the compiler: the
                // cubic ones stay as they are for OTF.
                let quadratic = match curve_error {
                    Some(error) => {
                        let cubic = src.layers.clone();
                        for (_, layer) in &mut src.layers {
                            exportparams::to_quadratic(layer, error);
                        }
                        let q = to_ufo(&src);
                        src.layers = cubic;
                        Some(q?)
                    }
                    None => None,
                };
                quadratic
                    .as_ref()
                    .unwrap_or(&ufo)
                    .save(&path)
                    .map_err(|e| format!("could not write a UFO: {e}"))?;
                Ok((compile(&path)?, ufo, src))
            });
            report
                .warnings
                .extend(filter_warnings.into_iter().map(|w| format!("{style}: {w}")));
            match built {
                Ok((bytes, ufo, src)) => {
                    let stem = static_stem(font, style, *inst);
                    let inst_family = inst.map_or(font.info.family_name.as_str(), |i| {
                        i.family(&font.info.family_name)
                    });
                    // Family names in other languages: the instance's own, else the
                    // font's unless the instance is another family.
                    let none = BTreeMap::new();
                    let local = match inst {
                        Some(i) if !i.localized_family_names.is_empty() => {
                            &i.localized_family_names
                        }
                        Some(i) if i.has_own_family(&font.info.family_name) => &none,
                        _ => &font.info.localized_family_names,
                    };
                    let bytes = localized_families(&mut report, style, local, bytes);
                    // "Export kern Table": a legacy kern table next to GPOS.
                    let bytes = if font.info.export_kern_table
                        && !font.feature_settings.off.contains("kern")
                    {
                        match kern::kern_table(&bytes, &ufo, &production_to_name) {
                            Ok(Some((table, dropped))) => {
                                if dropped > 0 {
                                    report.warnings.push(format!(
                                        "{style}: the kern table holds at most 10920 pairs; {dropped} were left out."
                                    ));
                                }
                                match hint::put_table(&bytes, b"kern", &table) {
                                    Ok(b) => b,
                                    Err(e) => {
                                        report.problems.push(format!("{style} (kern): {e}"));
                                        bytes
                                    }
                                }
                            }
                            Ok(None) => bytes,
                            Err(e) => {
                                report.problems.push(format!("{style} (kern): {e}"));
                                bytes
                            }
                        }
                    } else {
                        bytes
                    };
                    let tt = truetype(
                        &mut report,
                        style,
                        &format!("instance{i}"),
                        &bytes,
                        Some(location),
                        inst.is_none_or(|i| i.autohint),
                        Some(&src.layers),
                        font,
                    );
                    let tt = colorize(&mut report, style, &bytes, tt, false, Some(location));
                    let tt = finished(&mut report, style, tt, false);
                    if opts.ttf {
                        emit(
                            &mut report,
                            "static",
                            "ttf",
                            style,
                            format!("{stem}.ttf"),
                            &tt,
                        )?;
                    }
                    if opts.otf {
                        let subroutines = over.no_subroutines != Some(true);
                        match cff::ttf_to_otf(&bytes, &ufo, inst_family, style, subroutines)
                            .map(|(o, notes)| {
                                for n in notes {
                                    report.warnings.push(format!("{style} (OTF): {n}"));
                                }
                                o
                            })
                            .and_then(|o| vorg::add(&o, &bytes))
                            .map(|o| {
                                colorize(
                                    &mut report,
                                    &format!("{style} (OTF)"),
                                    &bytes,
                                    o,
                                    false,
                                    Some(location),
                                )
                            })
                            .map(|o| finished(&mut report, &format!("{style} (OTF)"), o, false))
                        {
                            Ok(otf) => emit(
                                &mut report,
                                "static",
                                "otf",
                                style,
                                format!("{stem}.otf"),
                                &otf,
                            )?,
                            Err(e) => report.problems.push(format!("{style} (OTF): {e}")),
                        }
                    }
                    if opts.woff2 {
                        match web(&tt).and_then(|tt| woff2::to_woff2(&tt)) {
                            Ok(w) => emit(
                                &mut report,
                                "static",
                                "woff2",
                                style,
                                format!("{stem}.woff2"),
                                &w,
                            )?,
                            Err(e) => report.problems.push(format!("{style} (WOFF2): {e}")),
                        }
                    }
                    if opts.woff {
                        match web(&tt).and_then(|tt| woff::to_woff(&tt)) {
                            Ok(w) => emit(
                                &mut report,
                                "static",
                                "woff",
                                style,
                                format!("{stem}.woff"),
                                &w,
                            )?,
                            Err(e) => report.problems.push(format!("{style} (WOFF): {e}")),
                        }
                    }
                    // "Write AFM": metrics for legacy workflows (SMO-65).
                    if opts.afm {
                        // From the same source as the static: interpolated between
                        // masters, with the instance's filters applied.
                        let weight = inst
                            .and_then(|i| i.weight_class)
                            .map(u32::from)
                            .unwrap_or_else(|| ufo::weight_class(font, location, style));
                        // AFM names are PostScript names, which are ASCII only.
                        let font_name =
                            ufo.font_info
                                .postscript_font_name
                                .clone()
                                .unwrap_or_else(|| {
                                    format!("{}-{}", file_stem(inst_family), file_stem(style))
                                });
                        let name_of = |n: &str| {
                            font.glyph(n)
                                .and_then(|g| g.production_name.clone())
                                .unwrap_or_else(|| n.to_string())
                        };
                        let v = ufo::vertical_at(font, location);
                        let header = afm::AfmHeader {
                            font_name: &font_name,
                            style,
                            weight,
                            underline: (v.underline_position, v.underline_thickness),
                        };
                        let text = afm::afm(&src, &header, &name_of);
                        emit(
                            &mut report,
                            "static",
                            "afm",
                            style,
                            format!("{stem}.afm"),
                            text.as_bytes(),
                        )?;
                    }
                }
                Err(e) => report.problems.push(if e.starts_with(style.as_str()) {
                    e
                } else {
                    format!("{style}: {e}")
                }),
            }
        }
    }
    Ok(report)
}

/// The variable font with CFF2 outlines, made from the variable TrueType font.
fn variable_otf(font: &Font, vf_ttf: &[u8], subroutines: bool) -> Result<Vec<u8>, String> {
    let alternates: BTreeMap<String, (String, Vec<kernest_core::AxisRange>)> = font
        .glyphs
        .iter()
        .flat_map(|g| {
            g.bracket_groups()
                .into_iter()
                .enumerate()
                .map(|(n, r)| (alternate_name(&g.name, n), (g.name.clone(), r)))
        })
        .collect();
    let def = kernest_core::interpolate::default_master(font);
    let mut statics = norad::Font::new();
    statics
        .default_layer_mut()
        .insert_glyph(ufo::notdef(&def.metrics));
    cff2::vf_to_otf(vf_ttf, font, &alternates, &statics, subroutines)
}

fn variable(font: &Font, tmp: &Path) -> Result<Vec<u8>, String> {
    if font.masters.len() < 2 || font.axes.is_empty() {
        return Err(
            "needs at least two masters and an axis (Font settings › Axes and Masters).".into(),
        );
    }
    if let Some(w) = structure::warnings(font).into_iter().next() {
        return Err(w);
    }
    let incompatible: Vec<&str> = font
        .glyphs
        .iter()
        .filter(|g| !check_glyph(font, &g.name).is_empty())
        .map(|g| g.name.as_str())
        .collect();
    if !incompatible.is_empty() {
        let shown: Vec<&str> = incompatible.iter().take(8).copied().collect();
        return Err(format!(
            "{} glyph{} can't be interpolated ({}{}). Fix them or export static fonts only.",
            incompatible.len(),
            if incompatible.len() == 1 { "" } else { "s" },
            shown.join(", "),
            if incompatible.len() > 8 { ", …" } else { "" }
        ));
    }
    compile(&write_sources(font, tmp)?)
}

/// Writes every master as a UFO plus a designspace into `dir`, and returns the
/// designspace's path. This is the source set the variable font is compiled from.
///
/// - Bracket layers become alternate glyphs (`A.BRACKET.1`) in every master, swapped
///   in by designspace rules inside their axis ranges.
/// - Brace layers become sparse sources: one extra layer in the default master's UFO
///   per distinct location.
pub fn write_sources(font: &Font, dir: &Path) -> Result<PathBuf, String> {
    // Alternates: (glyph, alternate name, ranges).
    let mut rules = Vec::new();
    for g in &font.glyphs {
        for (n, ranges) in g.bracket_groups().into_iter().enumerate() {
            rules.push(DsRule {
                glyph: g.name.clone(),
                with: alternate_name(&g.name, n),
                ranges,
            });
        }
    }
    // Brace locations, each with the glyphs that have a brace layer there.
    let mut braces: Vec<(Location, Vec<(String, Layer)>)> = Vec::new();
    for g in &font.glyphs {
        for l in g.brace_layers() {
            let loc = l.location.clone().unwrap_or_default();
            let mut plain = l.clone();
            plain.id = None;
            plain.location = None;
            match braces.iter_mut().find(|(b, _)| *b == loc) {
                Some((_, list)) => list.push((g.name.clone(), plain)),
                None => braces.push((loc, vec![(g.name.clone(), plain)])),
            }
        }
    }
    let default_id = kernest_core::interpolate::default_master(font).id.clone();
    let mut sources = Vec::new();
    for (i, m) in font.masters.iter().enumerate() {
        let file = format!("master{i}.ufo");
        let mut src = master_source(font, m, &m.name, false);
        for r in &rules {
            let g = font.glyph(&r.glyph).expect("rule glyphs exist");
            let layer = g
                .bracket_layers()
                .find(|l| l.master_id == m.id && l.bracket == r.ranges)
                .or_else(|| g.layer(&m.id))
                .cloned()
                .ok_or_else(|| format!("\"{}\" has no layer for {}", g.name, m.name))?;
            let mut layer = layer;
            layer.hints = kernest_core::hinting::settled_hints(src.font, &g.name, &layer);
            src.layers.push((r.with.clone(), layer));
            src.alternates.push((r.with.clone(), r.glyph.clone()));
        }
        let mut ufo = to_ufo(&src)?;
        if m.id == default_id {
            for (k, (loc, glyphs)) in braces.iter().enumerate() {
                let layer_name = format!("brace{}", k + 1);
                let layer = ufo
                    .layers
                    .new_layer(&layer_name)
                    .map_err(|e| format!("could not add a UFO layer: {e}"))?;
                for (gname, l) in glyphs {
                    layer.insert_glyph(ufo::glyph(font, gname, l)?);
                }
                sources.push(DsSource {
                    file: file.clone(),
                    style: format!("{} {{{}}}", m.name, k + 1),
                    location: loc.clone(),
                    layer: Some(layer_name),
                });
            }
        }
        ufo.save(dir.join(&file))
            .map_err(|e| format!("could not write a UFO: {e}"))?;
        sources.push(DsSource {
            file,
            style: m.name.clone(),
            location: m.location.clone(),
            layer: None,
        });
    }
    let ds = dir.join("font.designspace");
    std::fs::write(&ds, designspace(font, &sources, &rules))
        .map_err(|e| format!("could not write the designspace: {e}"))?;
    Ok(ds)
}

/// Options for exporting editable UFO sources (File › Export › UFO…).
#[derive(Debug, Clone)]
pub struct UfoExportOptions {
    /// Master ids to include; empty means every master.
    pub masters: Vec<String>,
    /// Flatten smart components to outlines; otherwise they stay plain components.
    pub decompose_smart: bool,
    /// Write colour layers as named UFO layers instead of leaving them out.
    pub color_layers: bool,
    /// Name the glyphs by their production names.
    pub production_names: bool,
}

/// The UFO folders and designspace written, with anything the format can't carry.
#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UfoExportReport {
    pub files: Vec<String>,
    pub problems: Vec<String>,
}

/// Writes the chosen masters as UFOs plus a designspace, for editing in other tools.
/// Unlike [`write_sources`] this honours the user's master selection and can keep
/// colour layers as UFO layers; smart components either stay components or flatten.
pub fn export_ufo(
    font: &Font,
    dir: &Path,
    opts: &UfoExportOptions,
) -> Result<UfoExportReport, String> {
    use std::collections::HashSet;
    std::fs::create_dir_all(dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    // UFO has no strokes: stroked paths are written as the outlines they draw.
    let mut work = kernest_core::stroke::expand_font(&if opts.decompose_smart {
        kernest_core::smart::flatten_font(font)
    } else {
        font.clone()
    });
    if opts.production_names {
        let renames: std::collections::BTreeMap<String, String> = work
            .glyphs
            .iter()
            .filter_map(|g| {
                let p = g
                    .production_name
                    .clone()
                    .or_else(|| g.custom_entry().and_then(|e| e.production))?;
                (p != g.name).then(|| (g.name.clone(), p))
            })
            .collect();
        work = kernest_core::rename::rename_glyphs(&work, &renames)?.0;
        for g in &mut work.glyphs {
            g.production_name = None;
        }
    }
    let selected: Vec<Master> = if opts.masters.is_empty() {
        work.masters.clone()
    } else {
        work.masters
            .iter()
            .filter(|m| opts.masters.contains(&m.id))
            .cloned()
            .collect()
    };
    if selected.is_empty() {
        return Err("Choose at least one master to export.".into());
    }
    let ids: HashSet<String> = selected.iter().map(|m| m.id.clone()).collect();
    work.masters = selected;
    for g in &mut work.glyphs {
        g.layers.retain(|l| ids.contains(l.master_id.as_str()));
    }
    for table in work.kerning_tables_mut() {
        table.retain(|k, _| ids.contains(k.as_str()));
    }

    let mut report = UfoExportReport::default();
    if !opts.decompose_smart && work.glyphs.iter().any(|g| g.is_smart()) {
        report.problems.push(
            "Smart components export as plain components; UFO doesn't store smart interpolation."
                .into(),
        );
    }
    if !opts.color_layers
        && work
            .glyphs
            .iter()
            .any(|g| g.layers.iter().any(|l| l.color.is_some()))
    {
        report
            .problems
            .push("Colour layers were left out. Turn on \"Colour layers\" to keep them.".into());
    }

    let mut rules = Vec::new();
    for g in &work.glyphs {
        for (n, ranges) in g.bracket_groups().into_iter().enumerate() {
            rules.push(DsRule {
                glyph: g.name.clone(),
                with: alternate_name(&g.name, n),
                ranges,
            });
        }
    }
    let mut braces: Vec<(Location, Vec<(String, Layer)>)> = Vec::new();
    for g in &work.glyphs {
        for l in g.brace_layers() {
            let loc = l.location.clone().unwrap_or_default();
            let mut plain = l.clone();
            plain.id = None;
            plain.location = None;
            match braces.iter_mut().find(|(b, _)| *b == loc) {
                Some((_, list)) => list.push((g.name.clone(), plain)),
                None => braces.push((loc, vec![(g.name.clone(), plain)])),
            }
        }
    }
    let default_id = kernest_core::interpolate::default_master(&work).id.clone();
    let mut sources = Vec::new();
    for (i, m) in work.masters.iter().enumerate() {
        let file = format!("master{i}.ufo");
        let mut src = master_source(&work, m, &m.name, false);
        for r in &rules {
            let g = work.glyph(&r.glyph).expect("rule glyphs exist");
            let layer = g
                .bracket_layers()
                .find(|l| l.master_id == m.id && l.bracket == r.ranges)
                .or_else(|| g.layer(&m.id))
                .cloned()
                .ok_or_else(|| format!("\"{}\" has no layer for {}", g.name, m.name))?;
            let mut layer = layer;
            layer.hints = kernest_core::hinting::settled_hints(src.font, &g.name, &layer);
            src.layers.push((r.with.clone(), layer));
            src.alternates.push((r.with.clone(), r.glyph.clone()));
        }
        let mut ufo = to_ufo(&src)?;
        // An editable source keeps the ID as it was typed.
        ufo.font_info.open_type_os2_vendor_id = work.info.vendor_id.clone();
        if opts.color_layers {
            let colored: Vec<(&kernest_core::Glyph, Vec<&Layer>)> = work
                .glyphs
                .iter()
                .map(|g| {
                    (
                        g,
                        g.layers
                            .iter()
                            .filter(|l| l.master_id == m.id && l.color.is_some())
                            .collect::<Vec<&Layer>>(),
                    )
                })
                .filter(|(_, cls)| !cls.is_empty())
                .collect();
            let max = colored.iter().map(|(_, cls)| cls.len()).max().unwrap_or(0);
            for k in 0..max {
                let layer_name = format!("color{}", k + 1);
                let layer = ufo
                    .layers
                    .new_layer(&layer_name)
                    .map_err(|e| format!("could not add a UFO layer: {e}"))?;
                for (g, cls) in &colored {
                    if let Some(l) = cls.get(k) {
                        layer.insert_glyph(ufo::glyph(&work, &g.name, l)?);
                    }
                }
            }
        }
        if m.id == default_id {
            for (k, (loc, glyphs)) in braces.iter().enumerate() {
                let layer_name = format!("brace{}", k + 1);
                let layer = ufo
                    .layers
                    .new_layer(&layer_name)
                    .map_err(|e| format!("could not add a UFO layer: {e}"))?;
                for (gname, l) in glyphs {
                    layer.insert_glyph(ufo::glyph(&work, gname, l)?);
                }
                sources.push(DsSource {
                    file: file.clone(),
                    style: format!("{} {{{}}}", m.name, k + 1),
                    location: loc.clone(),
                    layer: Some(layer_name),
                });
            }
        }
        let path = dir.join(&file);
        ufo.save(&path)
            .map_err(|e| format!("could not write a UFO: {e}"))?;
        report.files.push(path.display().to_string());
        sources.push(DsSource {
            file,
            style: m.name.clone(),
            location: m.location.clone(),
            layer: None,
        });
    }
    let ds = dir.join("font.designspace");
    std::fs::write(&ds, designspace(&work, &sources, &rules))
        .map_err(|e| format!("could not write the designspace: {e}"))?;
    report.files.push(ds.display().to_string());
    Ok(report)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use kernest_core::sample::sample_font;
    use kernest_core::{structure, Axis, Instance, NodeKind, Shape};
    use write_fonts::read::{FontRef, TableProvider};

    /// SMO-474: an instance's own parameters decide its folder, formats and size,
    /// and leave the other instances alone.
    #[test]
    fn instance_export_parameters_stay_with_their_instance() {
        let mut font = sample_font();
        let param = |name: &str, value: &str| kernest_core::CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        font.info.custom_parameters = vec![param("Keep Overlapping Components", "0")];
        let instance = |name: &str, params| Instance {
            name_properties: Vec::new(),
            name: name.into(),
            location: Default::default(),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            feature_parameters: Vec::new(),
            processing: Default::default(),
            disabled_masters: Vec::new(),
            autohint: true,
            names: Default::default(),
            custom_parameters: params,
        };
        font.instances = vec![
            instance("Regular", Vec::new()),
            instance(
                "Web",
                vec![
                    param("Export Folder", "web"),
                    param("Webfont Only", "1"),
                    param("Scale to UPM", "2000"),
                ],
            ),
        ];
        let out = tempfile::tempdir().unwrap();
        let report = export(&font, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(report.problems.is_empty(), "{:?}", report.problems);
        let mut files: Vec<&str> = report.files.iter().map(|f| f.path.as_str()).collect();
        files.sort_unstable();
        assert_eq!(files.len(), 2, "{files:?}");
        assert!(files
            .iter()
            .any(|f| f.ends_with("KernestSample-Regular.ttf")));
        assert!(files
            .iter()
            .any(|f| f.contains("web") && f.ends_with("KernestSample-Web.woff2")));
        assert!(report
            .warnings
            .iter()
            .any(|w| w.contains("Keep Overlapping Components")));
    }

    /// SMO-465: Export All asks a one-master font for no variable font, and writes
    /// nothing when two fonts would share a file.
    #[test]
    fn export_all_fits_each_font_and_refuses_clashes() {
        let mut one = sample_font();
        one.info.family_name = "Solo".into();
        one.masters.truncate(1);
        let keep = one.masters[0].id.clone();
        for g in &mut one.glyphs {
            g.layers.retain(|l| l.master_id == keep);
        }
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions::ttf(true, true, out.path());
        let r = export_all(&[(one.clone(), opts.clone())]).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(r.files.iter().all(|f| f.kind == "static") && !r.files.is_empty());

        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions::ttf(false, true, out.path());
        let err = export_all(&[(one.clone(), opts.clone()), (one, opts)]).unwrap_err();
        assert!(err.contains("Nothing was exported"), "{err}");
        assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 0);
    }

    /// Handbook 7.1.4 (SMO-65): "Write AFM" puts a `Font-Regular.afm` next to each
    /// static font, and its KPX count is the flattened kerning.
    #[test]
    fn afm_is_written_next_to_the_static_font() {
        let f = sample_font();
        // sample_font kerns T–o (-60) and L–T (-80).
        let out = tempfile::tempdir().unwrap();
        let r = export(
            &f,
            &ExportOptions {
                afm: true,
                ..ExportOptions::ttf(false, true, out.path())
            },
        )
        .unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let afm = r.files.iter().find(|x| x.format == "afm").expect("an AFM");
        assert!(afm.path.ends_with("-Regular.afm"), "{}", afm.path);
        let text = std::fs::read_to_string(&afm.path).unwrap();
        assert!(text.starts_with("StartFontMetrics 4.1"), "{text}");
        assert!(text.contains("FontName KernestSample-Regular"), "{text}");
        assert_eq!(text.matches("\nKPX ").count(), 2, "{text}");
        assert!(text.contains("KPX L T -80"), "{text}");
        assert!(text.contains("KPX T o -60"), "{text}");
        assert!(text.contains("C 72 ; WX 680 ; N H ; B "), "{text}");
        assert!(text.contains("EndFontMetrics"), "{text}");
        // The count in the header matches the KPX lines.
        let declared: usize = text
            .lines()
            .find(|l| l.starts_with("StartKernPairs "))
            .and_then(|l| l.rsplit(' ').next())
            .and_then(|n| n.parse().ok())
            .expect("a pair count");
        assert_eq!(declared, text.matches("\nKPX ").count());

        // Without the option, nothing is written.
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(!r.files.iter().any(|x| x.format == "afm"));
    }

    /// A style between two masters gets its own interpolated widths in the AFM, the
    /// same as the compiled font, not the first master's.
    #[test]
    fn afm_of_a_style_between_masters_is_interpolated() {
        let mut f = two_masters();
        let regular = f.glyph("H").unwrap().layer("m01").unwrap().width;
        // Bold's H is 100 wider; Medium sits halfway (wght 550 of 400–700).
        f.instances = vec![weight_instance("Medium", 550.0, true)];
        let out = tempfile::tempdir().unwrap();
        let r = export(
            &f,
            &ExportOptions {
                afm: true,
                ..ExportOptions::ttf(false, true, out.path())
            },
        )
        .unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let afm = r.files.iter().find(|x| x.format == "afm").expect("an AFM");
        let text = std::fs::read_to_string(&afm.path).unwrap();
        let line = text.lines().find(|l| l.contains(" N H ;")).expect("H");
        let want = (regular + 50.0).round() as i32;
        assert!(line.contains(&format!("WX {want} ;")), "{line}");
    }

    fn advance(bytes: &[u8], ch: char) -> u16 {
        let f = FontRef::new(bytes).expect("a valid font");
        let gid = f.cmap().unwrap().map_codepoint(ch).expect("mapped");
        f.hmtx().unwrap().advance(gid).expect("advance")
    }

    #[test]
    fn stroked_paths_export_in_static_and_variable_fonts() {
        use kernest_core::stroke::{PathStroke, StrokeCap, StrokeJoin};
        let mut f = two_masters();
        // Stroke H's first path, thin in one master and heavy in the other.
        for (key, w) in [("m01", 20.0), ("m02", 90.0)] {
            if let Some(Shape::Path(p)) = f
                .glyph_mut("H")
                .unwrap()
                .layer_mut(key)
                .unwrap()
                .shapes
                .first_mut()
            {
                p.stroke = Some(PathStroke {
                    width: w,
                    join: StrokeJoin::Miter,
                    end_cap: StrokeCap::Round,
                    ..Default::default()
                });
            }
        }
        assert!(kernest_core::interpolate::check_glyph(&f, "H").is_empty());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(r.files.iter().any(|x| x.kind == "variable"));
    }

    fn two_masters() -> Font {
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
        let f = structure::set_axes(&sample_font(), vec![wght]).unwrap();
        let (mut f, bold) =
            structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
                .unwrap();
        let h = f.glyph_mut("H").unwrap().layer_mut(&bold).unwrap();
        h.width += 100.0;
        f
    }

    #[test]
    fn right_to_left_and_vertical_kerning_compile_static_and_variable() {
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        for (name, cp) in [("alef-ar", 0x627), ("beh-ar", 0x628)] {
            let mut g = f.glyph("H").unwrap().clone();
            g.name = name.into();
            g.unicodes = vec![kernest_core::model::Codepoint(cp)];
            f.glyphs.push(g);
        }
        // Read first, a glyph kerns right to left by its left group; second, by its right.
        f.glyph_mut("alef-ar").unwrap().left_group = Some("alef".into());
        f.glyph_mut("beh-ar").unwrap().right_group = Some("beh".into());
        f.glyph_mut("H").unwrap().bottom_group = Some("flat".into());
        f.glyph_mut("O").unwrap().top_group = Some("round".into());
        let pair = |l: &str, r: &str, v: f64| KernPair {
            left: l.into(),
            right: r.into(),
            value: v,
        };
        for (master, more) in [("m01".to_string(), 0.0), (bold, -20.0)] {
            f.kerning_rtl
                .insert(master.clone(), vec![pair("@alef", "@beh", -80.0 + more)]);
            f.kerning_vertical.insert(
                master,
                vec![
                    pair("@flat", "@round", -60.0 + more),
                    pair("H", "H", -30.0 + more),
                ],
            );
        }
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        // How much closer the second glyph comes than without kerning, along the line.
        let kerned = |bytes: &[u8], wght: f32, text: &str, vertical: bool| -> i32 {
            let mut face = rustybuzz::Face::from_slice(bytes, 0).unwrap();
            face.set_variations(&[rustybuzz::Variation {
                tag: rustybuzz::ttf_parser::Tag::from_bytes(b"wght"),
                value: wght,
            }]);
            let advance = |features: &[rustybuzz::Feature], text: &str| -> i32 {
                let mut buf = rustybuzz::UnicodeBuffer::new();
                buf.push_str(text);
                buf.guess_segment_properties();
                if vertical {
                    buf.set_direction(rustybuzz::Direction::TopToBottom);
                }
                rustybuzz::shape(&face, features, buf)
                    .glyph_positions()
                    .iter()
                    .map(|p| if vertical { -p.y_advance } else { p.x_advance })
                    .sum()
            };
            let on = |tag: &[u8; 4], value: u32| {
                rustybuzz::Feature::new(rustybuzz::ttf_parser::Tag::from_bytes(tag), value, ..)
            };
            let tag = if vertical { b"vkrn" } else { b"kern" };
            advance(&[on(tag, 1)], text) - advance(&[on(tag, 0)], text)
        };
        for file in &r.files {
            let bytes = std::fs::read(&file.path).unwrap();
            let name = file.path.clone();
            let weights: &[(f32, i32)] = match file.kind {
                "variable" => &[(400.0, 0), (700.0, -20)],
                _ if name.contains("Bold") => &[(700.0, -20)],
                _ => &[(400.0, 0)],
            };
            for &(wght, more) in weights {
                let at = format!("{name} at {wght}");
                assert_eq!(
                    kerned(&bytes, wght, "\u{627}\u{628}", false),
                    -80 + more,
                    "{at}"
                );
                assert_eq!(kerned(&bytes, wght, "HO", true), -60 + more, "{at}");
                // rustybuzz ignores variations on single glyph pairs (the compiler's
                // own horizontal kerning reads the same), so only static fonts show it.
                if file.kind != "variable" {
                    assert_eq!(kerned(&bytes, wght, "HH", true), -30 + more, "{at}");
                }
                assert_eq!(kerned(&bytes, wght, "OH", true), 0, "{at}");
            }
        }
    }

    #[test]
    fn a_glyph_kerned_both_ways_and_an_exception_in_one_master_compile() {
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        for (name, cp) in [("beh-ar", 0x628), ("period", 0x2e)] {
            let mut g = f.glyph("H").unwrap().clone();
            g.name = name.into();
            g.unicodes = vec![kernest_core::model::Codepoint(cp)];
            f.glyphs.push(g);
        }
        // The period is in a group on each side, left to right and right to left.
        let g = f.glyph_mut("period").unwrap();
        g.left_group = Some("dot".into());
        g.right_group = Some("dot".into());
        f.glyph_mut("beh-ar").unwrap().right_group = Some("beh".into());
        f.glyph_mut("beh-ar").unwrap().left_group = Some("beh".into());
        f.glyph_mut("H").unwrap().bottom_group = Some("flat".into());
        f.glyph_mut("O").unwrap().top_group = Some("round".into());
        let pair = |l: &str, r: &str, v: f64| KernPair {
            left: l.into(),
            right: r.into(),
            value: v,
        };
        for master in ["m01".to_string(), bold.clone()] {
            f.kerning
                .insert(master.clone(), vec![pair("H", "@dot", -40.0)]);
            f.kerning_rtl
                .insert(master.clone(), vec![pair("@beh", "@dot", -70.0)]);
            f.kerning_vertical
                .insert(master, vec![pair("@flat", "@round", -60.0)]);
        }
        // Only the bold master has the exception.
        f.kerning_vertical
            .get_mut(&bold)
            .unwrap()
            .push(pair("H", "O", -10.0));
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let kerned = |bytes: &[u8], wght: f32, text: &str, vertical: bool| -> i32 {
            let mut face = rustybuzz::Face::from_slice(bytes, 0).unwrap();
            face.set_variations(&[rustybuzz::Variation {
                tag: rustybuzz::ttf_parser::Tag::from_bytes(b"wght"),
                value: wght,
            }]);
            let advance = |on: u32| -> i32 {
                let mut buf = rustybuzz::UnicodeBuffer::new();
                buf.push_str(text);
                buf.guess_segment_properties();
                let tag = if vertical { b"vkrn" } else { b"kern" };
                if vertical {
                    buf.set_direction(rustybuzz::Direction::TopToBottom);
                }
                let tag = rustybuzz::ttf_parser::Tag::from_bytes(tag);
                rustybuzz::shape(&face, &[rustybuzz::Feature::new(tag, on, ..)], buf)
                    .glyph_positions()
                    .iter()
                    .map(|p| if vertical { -p.y_advance } else { p.x_advance })
                    .sum()
            };
            advance(1) - advance(0)
        };
        for file in &r.files {
            let bytes = std::fs::read(&file.path).unwrap();
            let bold_file = file.path.contains("Bold");
            let weights: &[f32] = match file.kind {
                "variable" => &[400.0, 700.0],
                _ if bold_file => &[700.0],
                _ => &[400.0],
            };
            for &wght in weights {
                let at = format!("{} at {wght}", file.path);
                assert_eq!(kerned(&bytes, wght, "H.", false), -40, "{at}");
                assert_eq!(kerned(&bytes, wght, "\u{628}.", false), -70, "{at}");
                // rustybuzz ignores variations on single glyph pairs, so the
                // exception is read from the static fonts.
                if file.kind != "variable" {
                    let want = if wght > 500.0 { -10 } else { -60 };
                    assert_eq!(kerned(&bytes, wght, "HO", true), want, "{at}");
                }
            }
        }
        // The variable font's feature gives the regular master the group value.
        let src = to_ufo(&master_source(&f, &f.masters[0], "Regular", false))
            .unwrap()
            .features;
        assert!(
            src.contains("pos H O (wght=400d:-60 wght=700d:-10);"),
            "{src}"
        );
    }

    #[test]
    fn feature_tokens_and_conditions_compile_static_and_variable() {
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        f.info.numbers.insert(
            "padding".into(),
            BTreeMap::from([("m01".into(), 20.0), (bold, 60.0)]),
        );
        f.glyph_mut("T").unwrap().right_group = Some("T".into());
        f.glyph_mut("o").unwrap().left_group = Some("o".into());
        f.features = "languagesystem DFLT dflt;\nlanguagesystem latn dflt;\n\
            @Caps = [$[case == upper AND name IN {\"A\", \"B\", \"H\"}]];\n\
            feature cpsp {\n  pos @Caps <$padding 0 ${padding*2} 0>;\n} cpsp;\n\
            feature kern {\n  pos @MMK_L_T' -20 @MMK_R_o;\n} kern;\n\
            feature rvrn {\n#ifdef VARIABLE\n  sub a by b;\n#endif\n  condition 600 < wght < 700;\n  sub A by B;\n} rvrn;\n"
            .into();
        assert!(
            kernest_core::features::check(&f).is_empty(),
            "{:?}",
            kernest_core::features::check(&f)
        );
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let vf = r.files.iter().find(|x| x.kind == "variable").unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let gsub = font.gsub().unwrap();
        assert!(
            gsub.feature_variations_offset().is_some(),
            "the condition becomes a feature variation"
        );
        assert!(font.gpos().is_ok());
    }

    /// The x advance a single-adjustment lookup gives `glyph` (SMO-19 checks).
    fn single_pos_x_advance(bytes: &[u8], glyph: &str) -> Option<i16> {
        use write_fonts::read::tables::gpos::{PositionSubtables, SinglePos};
        let font = FontRef::new(bytes).unwrap();
        let gid = font
            .cmap()
            .ok()?
            .map_codepoint(glyph.chars().next()? as u32)?;
        let gpos = font.gpos().ok()?;
        let lookups = gpos.lookup_list().ok()?;
        for lookup in lookups.lookups().iter().flatten() {
            let Ok(PositionSubtables::Single(subs)) = lookup.subtables() else {
                continue;
            };
            for sub in subs.iter().flatten() {
                match sub {
                    SinglePos::Format1(t) => {
                        if t.coverage().ok()?.get(gid).is_some() {
                            return t.value_record().x_advance();
                        }
                    }
                    SinglePos::Format2(t) => {
                        if let Some(i) = t.coverage().ok()?.get(gid) {
                            return t.value_records().get(i as usize).ok()?.x_advance();
                        }
                    }
                    _ => {}
                }
            }
        }
        None
    }

    #[test]
    fn glyph_property_tokens_compile_per_master() {
        // H is 100 units wider in Bold, so its RSB is too (SMO-19).
        let mut f = two_masters();
        f.features =
            "languagesystem DFLT dflt;\nfeature kern {\n  pos A <0 0 ${H:RSB} 0>;\n} kern;\n"
                .into();
        assert!(
            kernest_core::features::check(&f).is_empty(),
            "{:?}",
            kernest_core::features::check(&f)
        );
        let rsb = |master: usize| {
            let l = &f.glyph("H").unwrap().layers[master];
            kernest_core::geometry::sidebearings(&f, l)
                .unwrap()
                .1
                .round() as i16
        };
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let read = |style: &str| {
            std::fs::read(&r.files.iter().find(|x| x.style == style).unwrap().path).unwrap()
        };
        assert_eq!(single_pos_x_advance(&read("Regular"), "A"), Some(rsb(0)));
        assert_eq!(single_pos_x_advance(&read("Bold"), "A"), Some(rsb(1)));
        assert_eq!(rsb(1) - rsb(0), 100);
        // The variable font compiles with a varying value.
        let vf = r.files.iter().find(|x| x.kind == "variable").unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        assert_eq!(single_pos_x_advance(&bytes, "A"), Some(rsb(0)));
        assert!(FontRef::new(&bytes)
            .unwrap()
            .gdef()
            .is_ok_and(|g| g.item_var_store().is_some()));
    }

    /// For each lookup a feature uses, its lookup type; and how many lookups GSUB has.
    fn gsub_feature_lookups(bytes: &[u8], tag: &[u8; 4]) -> (Vec<u16>, usize) {
        let font = FontRef::new(bytes).unwrap();
        let gsub = font.gsub().unwrap();
        let lookups = gsub.lookup_list().unwrap();
        let types: Vec<u16> = lookups
            .lookups()
            .iter()
            .map(|l| l.unwrap().lookup_type())
            .collect();
        let features = gsub.feature_list().unwrap();
        let rec = features
            .feature_records()
            .iter()
            .find(|r| r.feature_tag() == write_fonts::types::Tag::new(tag))
            .expect("the feature is there");
        let feature = rec.feature(features.offset_data()).unwrap();
        let used = feature
            .lookup_list_indices()
            .iter()
            .map(|i| types[usize::from(i.get())])
            .collect();
        (used, types.len())
    }

    #[test]
    fn kerning_and_accents_switched_off_stay_out() {
        let mut f = kernest_core::sample::sample_font();
        // An accent to attach: a mark glyph and an anchor for it on H.
        let mut acute = f.glyph("T").unwrap().clone();
        acute.name = "acutecomb".into();
        acute.unicodes = vec![kernest_core::Codepoint(0x301)];
        acute.left_group = None;
        acute.right_group = None;
        f.glyphs.push(acute);
        for g in &mut f.glyphs {
            let anchor = match g.name.as_str() {
                "H" => "top",
                "acutecomb" => "_top",
                _ => continue,
            };
            for layer in &mut g.layers {
                layer.anchors.push(kernest_core::Anchor {
                    name: anchor.into(),
                    x: 100.0,
                    y: 700.0,
                });
            }
        }
        let pairs = f.kerning.clone();
        let positioned = |f: &Font| {
            let out = tempfile::tempdir().unwrap();
            let r = export(f, &ExportOptions::ttf(false, true, out.path())).unwrap();
            assert!(r.problems.is_empty(), "{:?}", r.problems);
            let bytes = std::fs::read(&r.files[0].path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let Ok(gpos) = font.gpos() else {
                return Vec::new();
            };
            let features = gpos.feature_list().unwrap();
            features
                .feature_records()
                .iter()
                .map(|r| r.feature_tag().to_string())
                .collect::<std::collections::BTreeSet<_>>()
                .into_iter()
                .collect()
        };
        assert_eq!(positioned(&f), ["kern", "mark"]);
        f.feature_settings.off = ["kern".to_string()].into();
        f.info.export_kern_table = true;
        assert_eq!(positioned(&f), ["mark"]);
        f.feature_settings.off = ["mark".to_string()].into();
        assert_eq!(positioned(&f), ["kern"]);
        assert_eq!(f.kerning, pairs, "the pairs stay in the font");
    }

    /// SMO-32: Font Info › Date goes into head.created; head.modified stays the
    /// export time.
    #[test]
    fn creation_date_goes_into_head_created() {
        let mut f = sample_font();
        f.info.date = Some(kernest_core::fontdate::parse("2026-01-01").unwrap());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let head = FontRef::new(&bytes).unwrap().head().unwrap();
        // 2026-01-01T00:00:00Z in seconds since 1904-01-01.
        assert_eq!(head.created().as_secs(), 3_850_070_400);
        assert!(head.modified().as_secs() > 3_850_070_400, "export time");
        let back = kernest_core::fontdate::from_1904_seconds(head.created().as_secs());
        assert_eq!(back.as_deref(), Some("2026-01-01T00:00:00Z"));
    }

    #[test]
    fn standalone_lookups_and_optional_closing_names_compile() {
        let mut f = sample_font();
        f.features = "feature ccmp {\n  lookupflag IgnoreMarks;\n  standalone lookup demo {\n    sub B by H;\n  } ;\n  sub A B' lookup demo;\n} ccmp;\n\nlookup TEST {\n  sub x by y;\n} ;\nfeature calt {\n  sub period x' lookup TEST;\n} calt;\n".into();
        assert!(
            kernest_core::features::check(&f).is_empty(),
            "{:?}",
            kernest_core::features::check(&f)
        );
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        // ccmp only runs the contextual lookup (type 6); the standalone one (type 1)
        // exists but isn't part of the feature.
        let (ccmp, total) = gsub_feature_lookups(&bytes, b"ccmp");
        assert_eq!(ccmp, vec![6]);
        let (calt, _) = gsub_feature_lookups(&bytes, b"calt");
        assert_eq!(calt, vec![6]);
        assert_eq!(
            total, 4,
            "two single substitutions and two contextual lookups"
        );

        // A typo inside a standalone lookup is reported on its own line.
        f.features =
            "feature ccmp {\n  standalone lookup demo {\n    sub B by;\n  } demo;\n} ccmp;\n"
                .into();
        let d = kernest_core::features::check(&f);
        assert!(
            d.iter()
                .any(|d| d.line == 3 && d.message.contains("Expected glyph")),
            "{d:?}"
        );
    }

    /// Three masters on wght 100 (Thin), 400 (Regular, the default) and 700 (Bold).
    fn three_masters() -> Font {
        let wght = Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 100.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let f = structure::set_axes(&sample_font(), vec![wght]).unwrap();
        let f = structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
            .unwrap()
            .0;
        let (mut f, thin) =
            structure::add_master(&f, "m01", "Thin", &BTreeMap::from([("wght".into(), 100.0)]))
                .unwrap();
        f.glyph_mut("H").unwrap().layer_mut(&thin).unwrap().width -= 100.0;
        f
    }

    fn fvar_axes(bytes: &[u8]) -> Vec<(f32, f32, f32)> {
        let font = FontRef::new(bytes).unwrap();
        let fvar = font.fvar().unwrap();
        fvar.axes()
            .unwrap()
            .iter()
            .map(|a| {
                (
                    a.min_value().to_f32(),
                    a.default_value().to_f32(),
                    a.max_value().to_f32(),
                )
            })
            .collect()
    }

    fn vf_setting(name: &str, disabled: &[&str]) -> kernest_core::VariableFontSetting {
        kernest_core::VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            family_name: None,
            name_records: Vec::new(),
            name: name.into(),
            file_name: format!("Test-{name}-VF"),
            axes: Vec::new(),
            glyphs: Vec::new(),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: disabled.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn a_variable_font_setting_can_map_an_axis_its_own_way() {
        let mut f = two_masters();
        let mut mapped = vf_setting("Mapped", &[]);
        mapped
            .axis_mappings
            .insert("wght".into(), vec![(1.0, 400.0), (9.0, 700.0)]);
        f.variable_fonts = vec![vf_setting("Plain", &[]), mapped];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let axes = |label: &str| {
            let file = r.files.iter().find(|x| x.style == label).unwrap();
            fvar_axes(&std::fs::read(&file.path).unwrap())
        };
        assert_eq!(axes("Plain"), vec![(400.0, 400.0, 700.0)]);
        assert_eq!(axes("Mapped"), vec![(1.0, 1.0, 9.0)]);
    }

    #[test]
    fn variable_font_origin_sets_the_default() {
        // SMO-29: "Variable Font Origin" makes Thin the default of one variable font.
        let mut f = three_masters();
        let thin_width = {
            let thin = f
                .masters
                .iter()
                .find(|m| m.name == "Thin")
                .unwrap()
                .id
                .clone();
            f.glyph("H").unwrap().layer(&thin).unwrap().width
        };
        let mut thin = vf_setting("ThinOrigin", &[]);
        thin.origin = Some("Thin".into());
        let mut gone = vf_setting("GoneOrigin", &["Thin"]);
        gone.origin = Some("Thin".into());
        f.variable_fonts = vec![vf_setting("Plain", &[]), thin, gone];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let read = |label: &str| {
            std::fs::read(&r.files.iter().find(|x| x.style == label).unwrap().path).unwrap()
        };
        assert_eq!(fvar_axes(&read("Plain")), vec![(100.0, 400.0, 700.0)]);
        let bytes = read("ThinOrigin");
        assert_eq!(fvar_axes(&bytes), vec![(100.0, 100.0, 700.0)]);
        // The default outlines are Thin's: H is 100 units narrower.
        let font = FontRef::new(&bytes).unwrap();
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let advance = font.hmtx().unwrap().advance(gid).unwrap();
        assert_eq!(f64::from(advance), thin_width);
        // An origin left out by Disable Masters keeps the default, with a warning.
        assert_eq!(fvar_axes(&read("GoneOrigin")), vec![(400.0, 400.0, 700.0)]);
        assert!(
            r.warnings.iter().any(|w| w.starts_with("GoneOrigin:")
                && w.contains("Variable Font Origin \"Thin\" isn't one of")),
            "{:?}",
            r.warnings
        );
    }

    #[test]
    fn export_stat_switch_and_elidable_instances() {
        // SMO-29: "Export STAT Table" off writes no STAT; "Elidable STAT Axis Value
        // Name" on an instance marks its label elidable.
        use write_fonts::read::tables::stat::{AxisValue as StatValue, AxisValueTableFlags};
        let mut f = three_masters();
        f.axes[0].labels = ["Thin", "Regular", "Bold"]
            .iter()
            .zip([100.0, 400.0, 700.0])
            .map(|(n, v)| kernest_core::AxisValue {
                name: n.to_string(),
                value: v,
                min: None,
                max: None,
                elidable: false,
                linked_value: None,
            })
            .collect();
        let mut regular = instance("Regular", 400.0, None);
        regular.names.elidable_stat_axes = vec!["wght".into()];
        f.instances = vec![instance("Thin", 100.0, None), regular];
        let mut no_stat = vf_setting("NoStat", &[]);
        no_stat.export_stat = false;
        f.variable_fonts = vec![vf_setting("WithStat", &[]), no_stat];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let read = |label: &str| {
            std::fs::read(&r.files.iter().find(|x| x.style == label).unwrap().path).unwrap()
        };
        let none = read("NoStat");
        assert!(FontRef::new(&none).unwrap().stat().is_err(), "STAT left in");
        let with = read("WithStat");
        let font = FontRef::new(&with).unwrap();
        let stat = font.stat().expect("a STAT table");
        let values = stat.offset_to_axis_values().unwrap().unwrap();
        let elidable: Vec<(f64, bool)> = values
            .axis_values()
            .iter()
            .filter_map(|v| v.ok())
            .map(|v| match v {
                StatValue::Format1(t) => (
                    t.value().to_f64(),
                    t.flags()
                        .contains(AxisValueTableFlags::ELIDABLE_AXIS_VALUE_NAME),
                ),
                _ => panic!("expected format 1 axis values"),
            })
            .collect();
        assert_eq!(
            elidable,
            vec![(100.0, false), (400.0, true), (700.0, false)]
        );
    }

    #[test]
    fn style_name_as_stat_entry_adds_the_instance_name() {
        // An instance with "Style Name as STAT entry" gives its style name to the axis
        // value at its location, adding a value where no label exists.
        use write_fonts::read::tables::stat::AxisValue as StatValue;
        let mut f = three_masters();
        f.axes[0].labels = vec![kernest_core::AxisValue {
            name: "Regular".into(),
            value: 400.0,
            min: None,
            max: None,
            elidable: false,
            linked_value: None,
        }];
        let mut medium = instance("Medium", 550.0, None);
        medium.names.style_name_stat_axis = Some("wght".into());
        f.instances = vec![instance("Regular", 400.0, None), medium];
        f.variable_fonts = vec![vf_setting("Var", &[])];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes =
            std::fs::read(&r.files.iter().find(|x| x.style == "Var").unwrap().path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let stat = font.stat().expect("a STAT table");
        let values: Vec<f64> = stat
            .offset_to_axis_values()
            .unwrap()
            .unwrap()
            .axis_values()
            .iter()
            .filter_map(|v| v.ok())
            .map(|v| match v {
                StatValue::Format1(t) => t.value().to_f64(),
                _ => panic!("expected format 1 axis values"),
            })
            .collect();
        assert_eq!(values, vec![400.0, 550.0]);
    }

    #[test]
    fn disable_masters_narrows_the_variable_font() {
        let mut f = three_masters();
        f.instances = vec![
            instance("Thin", 100.0, None),
            instance("Medium", 550.0, None),
        ];
        f.variable_fonts = vec![
            vf_setting("All", &[]),
            vf_setting("NoThin", &["Thin", "Hairline"]),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let read = |label: &str| {
            std::fs::read(&r.files.iter().find(|x| x.style == label).unwrap().path).unwrap()
        };
        assert_eq!(fvar_axes(&read("All")), vec![(100.0, 400.0, 700.0)]);
        // Without Thin the weight axis starts at the next master.
        assert_eq!(fvar_axes(&read("NoThin")), vec![(400.0, 400.0, 700.0)]);
        let w = |needle: &str| {
            r.warnings
                .iter()
                .any(|w| w.starts_with("NoThin:") && w.contains(needle))
        };
        assert!(w("no master named \"Hairline\""), "{:?}", r.warnings);
        assert!(w("\"Thin\" can't be reached"), "{:?}", r.warnings);
        // Without its default master the nearest one left (Bold, first on the tie
        // with Thin) becomes the default.
        f.variable_fonts = vec![vf_setting("NoRegular", &["Regular"])];
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(
            r.warnings
                .iter()
                .any(|w| w.contains("default master \"Regular\" is left out, so \"Bold\"")),
            "{:?}",
            r.warnings
        );
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        assert_eq!(fvar_axes(&bytes), vec![(100.0, 700.0, 700.0)]);
        // Every master disabled is an error, not an empty font.
        f.variable_fonts = vec![vf_setting("None", &["Thin", "Regular", "Bold"])];
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(
            r.problems.iter().any(|p| p.contains("leaves no master")),
            "{:?}",
            r.problems
        );
    }

    #[test]
    fn instances_interpolate_without_their_disabled_masters() {
        let mut f = three_masters();
        let mut light = instance("Light", 250.0, None);
        let mut thin = instance("Thin", 100.0, None);
        light.disabled_masters = vec!["Bold".into()];
        thin.disabled_masters = vec!["Thin".into()];
        f.instances = vec![light, thin];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        // Light is still between Thin and Regular; Thin can't be reached without Thin.
        assert!(r.files.iter().any(|x| x.style == "Light"));
        assert!(!r.files.iter().any(|x| x.style == "Thin"));
        assert!(
            r.problems
                .iter()
                .any(|p| p.starts_with("Thin:") && p.contains("can't be reached")),
            "{:?}",
            r.problems
        );
    }

    #[test]
    fn vertical_metrics_reach_vhea_vmtx_and_vorg() {
        let mut f = sample_font();
        let upm = f64::from(f.info.units_per_em);
        // No vertical data: no vertical tables.
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let plain = std::fs::read(&r.files[0].path).unwrap();
        assert!(FontRef::new(&plain).unwrap().vhea().is_err());

        let m = f.masters[0].clone();
        let asc = m.vertical.typo_ascender.unwrap_or(m.metrics.ascender);
        {
            let h = f.glyph_mut("H").unwrap();
            h.layers[0].vert_width = Some(1000.0);
            h.layers[0].vert_origin = Some(-40.0);
        }
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let read = |fmt: &str| {
            std::fs::read(&r.files.iter().find(|x| x.format == fmt).unwrap().path).unwrap()
        };
        let ttf = read("ttf");
        let font = FontRef::new(&ttf).unwrap();
        let vhea = font.vhea().unwrap();
        assert_eq!(f64::from(vhea.ascender().to_i16()), (upm / 2.0).round());
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let vmtx = font.vmtx().unwrap();
        assert_eq!(vmtx.advance(gid), Some(1000));
        // Glyphs without their own value get the typo ascender − descender.
        let gid_o = font.cmap().unwrap().map_codepoint('o').unwrap();
        let desc = m.vertical.typo_descender.unwrap_or(m.metrics.descender);
        assert_eq!(vmtx.advance(gid_o), Some((asc - desc).round() as u16));
        // OTF: VORG has H's origin, 40 above the typo ascender, and the rest default.
        let otf = read("otf");
        let o = FontRef::new(&otf).unwrap();
        let vorg = o
            .table_data(write_fonts::types::Tag::new(b"VORG"))
            .expect("VORG");
        let v = vorg.as_bytes();
        let default = i16::from_be_bytes([v[4], v[5]]);
        assert_eq!(f64::from(default), asc.round());
        let n = u16::from_be_bytes([v[6], v[7]]) as usize;
        let h_gid = gid.to_u32() as u16;
        let h_origin = (0..n)
            .map(|i| &v[8 + 4 * i..12 + 4 * i])
            .find(|r| u16::from_be_bytes([r[0], r[1]]) == h_gid)
            .map(|r| i16::from_be_bytes([r[2], r[3]]));
        assert_eq!(h_origin.map(f64::from), Some((asc + 40.0).round()));
    }

    fn weight_instance(name: &str, weight: f64, export: bool) -> Instance {
        Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: name.into(),
            location: BTreeMap::from([("wght".into(), weight)]),
            export,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        }
    }

    /// Handbook 6.3.1 (Active): only active instances export; with none active the
    /// masters export instead.
    #[test]
    fn extrapolated_instances_export_static_only() {
        let mut f = two_masters();
        f.instances = vec![
            weight_instance("Regular", 400.0, true),
            weight_instance("Ultra", 850.0, true),
        ];
        let out = tempfile::tempdir().unwrap();
        let report = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(report.problems.is_empty(), "{:?}", report.problems);
        assert!(report
            .warnings
            .iter()
            .any(|w| w.contains("Extrapolated") && w.contains("Ultra")));
        assert!(report.files.iter().any(|x| x.style == "Ultra"));
    }

    #[test]
    fn only_active_instances_export() {
        let mut f = two_masters();
        f.instances = vec![
            weight_instance("Regular", 400.0, true),
            weight_instance("Medium", 550.0, false),
            weight_instance("Bold", 700.0, true),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let styles: Vec<&str> = r.files.iter().map(|x| x.style.as_str()).collect();
        assert_eq!(styles, ["Regular", "Bold"]);

        for i in &mut f.instances {
            i.export = false;
        }
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let styles: Vec<&str> = r.files.iter().map(|x| x.style.as_str()).collect();
        let masters: Vec<&str> = f.masters.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(styles, masters);
    }

    /// Handbook 5.3.4 (Exports): a glyph that doesn't export is left out of the font,
    /// and components that use it are decomposed so their outlines stay.
    #[test]
    fn non_exporting_glyphs_are_left_out_and_their_components_decomposed() {
        let mut f = sample_font();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let all = FontRef::new(&std::fs::read(&r.files[0].path).unwrap())
            .unwrap()
            .maxp()
            .unwrap()
            .num_glyphs() as usize;
        f.glyph_mut("I").unwrap().export = false;
        f.glyph_mut("l").unwrap().layer_mut("m01").unwrap().shapes = vec![Shape::Component {
            base: "I".into(),
            transform: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            smart: BTreeMap::new(),
            align: false,
            anchor: None,
            locked: false,
        }];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let cmap = font.cmap().unwrap();
        assert!(cmap.map_codepoint('I').is_none());
        assert_eq!(font.maxp().unwrap().num_glyphs() as usize, all - 1);
        let (glyf, loca) = (font.glyf().unwrap(), font.loca(None).unwrap());
        let l = loca
            .get_glyf(cmap.map_codepoint('l').unwrap(), &glyf)
            .unwrap()
            .unwrap();
        assert_eq!(l.y_max(), 700);
        assert!(matches!(
            l,
            write_fonts::read::tables::glyf::Glyph::Simple(_)
        ));
    }

    /// Handbook 6.4.4 (Naming Stylistic Sets): a featureNames block in ss01 gives the
    /// set a name apps show, stored in the name table and linked from GSUB.
    #[test]
    fn stylistic_set_names_reach_the_font() {
        use write_fonts::read::tables::layout::FeatureParams;
        let mut f = sample_font();
        f.features = "feature ss01 {\n  featureNames {\n    name \"Straight H\";\n  };\n  sub H by I;\n} ss01;\n"
            .into();
        assert!(kernest_core::features::check(&f).is_empty());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let gsub = font.gsub().unwrap();
        let list = gsub.feature_list().unwrap();
        let rec = list
            .feature_records()
            .iter()
            .find(|r| r.feature_tag() == write_fonts::types::Tag::new(b"ss01"))
            .expect("an ss01 feature");
        let feature = rec.feature(list.offset_data()).unwrap();
        let Some(Ok(FeatureParams::StylisticSet(ss))) = feature.feature_params() else {
            panic!("ss01 has no stylistic set name");
        };
        let id = u16::from_be_bytes(ss.ui_name_id().to_be_bytes());
        assert!(id >= 256);
        assert_eq!(
            name_strings(&bytes).get(&id).map(String::as_str),
            Some("Straight H")
        );
    }

    #[test]
    fn preset_exports_only_selected_instances_and_honours_destination() {
        let mut f = two_masters();
        f.instances = [400.0, 700.0]
            .into_iter()
            .map(|weight| Instance {
                name_properties: Vec::new(),
                autohint: true,
                processing: Default::default(),
                feature_parameters: Vec::new(),
                names: Default::default(),
                name: if weight == 400.0 { "Regular" } else { "Bold" }.into(),
                location: BTreeMap::from([("wght".into(), weight)]),
                export: false,
                weight_class: None,
                width_class: None,
                style_link: None,
                rename_glyphs: Vec::new(),
                remove_glyphs: Vec::new(),
                disabled_masters: Vec::new(),
                family_name: None,
                localized_family_names: Default::default(),
                custom_parameters: Vec::new(),
            })
            .collect();
        f.export_presets = vec![kernest_core::presets::ExportPreset {
            name: "proof".into(),
            formats: vec![kernest_core::presets::ExportFormat::Ttf],
            instances: vec!["Bold".into()],
            options: kernest_core::presets::ExportSettings {
                autohint: false,
                ..Default::default()
            },
            folder: "build/proof".into(),
        }];
        let dir = tempfile::tempdir().unwrap();
        let report = export_preset(&f, "proof", dir.path(), None).unwrap();
        assert!(report.problems.is_empty(), "{:?}", report.problems);
        assert_eq!(report.files.len(), 1);
        assert_eq!(
            Path::new(&report.files[0].path).parent().unwrap(),
            dir.path().join("build/proof")
        );
        assert_eq!(report.files[0].style, "Bold");
        assert_eq!(
            advance(&std::fs::read(&report.files[0].path).unwrap(), 'H'),
            780
        );
        let override_dir = dir.path().join("override");
        let report = export_preset(&f, "proof", dir.path(), Some(&override_dir)).unwrap();
        assert_eq!(
            Path::new(&report.files[0].path).parent().unwrap(),
            override_dir
        );
        assert!(!f.instances[1].export);
        f.instances.clear();
        assert!(export_preset(&f, "proof", dir.path(), None).is_err());
        assert!(export_preset(&f, "missing", dir.path(), None).is_err());
    }

    #[test]
    fn ufo_export_writes_masters_and_designspace() {
        let f = two_masters();
        let dir = tempfile::tempdir().unwrap();
        let opts = UfoExportOptions {
            masters: vec![],
            decompose_smart: false,
            color_layers: false,
            production_names: false,
        };
        let all = export_ufo(&f, dir.path(), &opts).unwrap();
        assert_eq!(all.files.len(), 3);
        assert!(dir.path().join("master0.ufo").is_dir());
        assert!(dir.path().join("master1.ufo").is_dir());
        assert!(dir.path().join("font.designspace").is_file());
        let one = export_ufo(
            &f,
            dir.path(),
            &UfoExportOptions {
                masters: vec!["m01".into()],
                ..opts.clone()
            },
        )
        .unwrap();
        assert_eq!(one.files.len(), 2);
        let ufo = norad::Font::load(dir.path().join("master0.ufo")).unwrap();
        assert!(ufo.get_glyph("H").is_some());
    }

    #[test]
    fn ufo_export_keeps_colour_layers() {
        use kernest_core::color::{ColorInfo, Paint};
        let mut f = sample_font();
        let h = f.glyph_mut("H").unwrap();
        let mut cl = Layer::new("m01", 600.0);
        cl.id = Some("m01~1".into());
        cl.color = Some(ColorInfo::new(Paint::Solid {
            color: 0,
            alpha: 1.0,
        }));
        h.layers.push(cl);
        let dir = tempfile::tempdir().unwrap();
        let with = export_ufo(
            &f,
            dir.path(),
            &UfoExportOptions {
                masters: vec![],
                decompose_smart: false,
                color_layers: true,
                production_names: false,
            },
        )
        .unwrap();
        assert!(with.problems.is_empty());
        let ufo = norad::Font::load(dir.path().join("master0.ufo")).unwrap();
        let color1 = ufo.layers.get("color1").expect("colour layer written");
        assert!(color1.get_glyph("H").is_some());
        let without = export_ufo(
            &f,
            dir.path(),
            &UfoExportOptions {
                masters: vec![],
                decompose_smart: false,
                color_layers: false,
                production_names: false,
            },
        )
        .unwrap();
        assert!(!without.problems.is_empty());
    }

    /// SMO-57: a production name from custom glyph data reaches the compiled font when
    /// production names are used, and a glyph's own production name still wins. (This
    /// is the only export test that sets custom data; its glyph names occur nowhere else.)
    /// Custom glyph data is process-wide: tests that set it take turns.
    static CUSTOM_DATA: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn custom_glyph_data_production_names_are_exported() {
        let _guard = CUSTOM_DATA.lock().unwrap_or_else(|e| e.into_inner());
        let mut f = sample_font();
        for name in ["zzcustom", "zzown"] {
            let mut g = f.glyph("H").unwrap().clone();
            g.name = name.into();
            g.unicodes.clear();
            f.glyphs.push(g);
        }
        f.glyph_mut("zzown").unwrap().production_name = Some("zzownprod".into());
        let mut data = kernest_core::customdata::CustomGlyphData::default();
        data.add(
            kernest_core::customdata::parse(
                r#"<glyphData>
                  <glyph name="zzcustom" production="zzcustomprod"/>
                  <glyph name="zzown" production="zzignored"/>
                </glyphData>"#,
            )
            .unwrap(),
        );
        kernest_core::customdata::set(Some(data));
        let result = std::panic::catch_unwind(|| {
            let out = tempfile::tempdir().unwrap();
            let mut opts = ExportOptions::ttf(false, true, out.path());
            opts.production_names = true;
            let r = export(&f, &opts).unwrap();
            assert!(r.problems.is_empty(), "{:?}", r.problems);
            let bytes = std::fs::read(&r.files[0].path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let post = font.post().unwrap();
            let names: Vec<String> = (0..font.maxp().unwrap().num_glyphs())
                .filter_map(|g| post.glyph_name(write_fonts::types::GlyphId16::new(g)))
                .map(|n| n.to_string())
                .collect();
            assert!(names.contains(&"zzcustomprod".to_string()), "{names:?}");
            assert!(names.contains(&"zzownprod".to_string()), "{names:?}");
            assert!(!names.contains(&"zzignored".to_string()), "{names:?}");
        });
        kernest_core::customdata::set(None);
        if let Err(e) = result {
            std::panic::resume_unwind(e);
        }
    }

    #[test]
    fn disabled_nice_names_keep_the_glyph_names() {
        let _guard = CUSTOM_DATA.lock().unwrap_or_else(|e| e.into_inner());
        let mut f = sample_font();
        for name in ["zznice", "zzdata"] {
            let mut g = f.glyph("H").unwrap().clone();
            g.name = name.into();
            g.unicodes.clear();
            f.glyphs.push(g);
        }
        f.glyph_mut("zznice").unwrap().production_name = Some("zzniceprod".into());
        let mut data = kernest_core::customdata::CustomGlyphData::default();
        data.add(
            kernest_core::customdata::parse(
                r#"<glyphData><glyph name="zzdata" production="zzdataprod"/></glyphData>"#,
            )
            .unwrap(),
        );
        kernest_core::customdata::set(Some(data));
        let result = std::panic::catch_unwind(|| {
            let names = |f: &Font, production: bool| {
                let out = tempfile::tempdir().unwrap();
                let mut opts = ExportOptions::ttf(false, true, out.path());
                opts.production_names = production;
                let r = export(f, &opts).unwrap();
                let bytes = std::fs::read(&r.files[0].path).unwrap();
                let font = FontRef::new(&bytes).unwrap();
                let post = font.post().unwrap();
                (0..font.maxp().unwrap().num_glyphs())
                    .filter_map(|g| post.glyph_name(write_fonts::types::GlyphId16::new(g)))
                    .map(|n| n.to_string())
                    .collect::<Vec<_>>()
            };
            let used = names(&f, true);
            assert!(used.contains(&"zzniceprod".to_string()), "{used:?}");
            assert!(used.contains(&"zzdataprod".to_string()), "{used:?}");
            // Without production names, custom glyph data doesn't rename either.
            let off = names(&f, false);
            assert!(off.contains(&"zzdata".to_string()), "{off:?}");
            assert!(!off.contains(&"zzdataprod".to_string()), "{off:?}");
            let mut kept = f.clone();
            kept.info.disables_nice_names = true;
            let kept = names(&kept, true);
            assert!(kept.contains(&"zznice".to_string()), "{kept:?}");
            assert!(kept.contains(&"zzdata".to_string()), "{kept:?}");
            assert!(!kept.contains(&"zzdataprod".to_string()), "{kept:?}");
        });
        kernest_core::customdata::set(None);
        if let Err(e) = result {
            std::panic::resume_unwind(e);
        }
    }

    #[test]
    fn production_names_reach_ufo_and_compiled_fonts() {
        let mut f = two_masters();
        f.glyph_mut("H").unwrap().production_name = Some("Hprod".into());
        // UFO sources always carry the map, under the source names.
        let dir = tempfile::tempdir().unwrap();
        export_ufo(
            &f,
            dir.path(),
            &UfoExportOptions {
                masters: vec![],
                decompose_smart: false,
                color_layers: false,
                production_names: false,
            },
        )
        .unwrap();
        let ufo = norad::Font::load(dir.path().join("master0.ufo")).unwrap();
        let map = ufo
            .lib
            .get("public.postscriptNames")
            .and_then(|v| v.as_dictionary())
            .expect("postscriptNames map");
        assert_eq!(map.get("H").and_then(|v| v.as_string()), Some("Hprod"));
        assert!(ufo.get_glyph("H").is_some());
        assert!(ufo.get_glyph("Hprod").is_none());

        // Compiled fonts (variable TTF/OTF plus one static TTF/OTF per master):
        // the option decides which names they carry.
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(true, true, out.path());
        opts.otf = true;
        let plain = export(&f, &opts).unwrap();
        assert!(plain.problems.is_empty(), "{:?}", plain.problems);
        assert_eq!(plain.files.len(), 6);
        for file in &plain.files {
            let names = glyph_names(&std::fs::read(&file.path).unwrap());
            assert!(names.contains(&"H".to_string()), "{}: {names:?}", file.path);
            assert!(!names.contains(&"Hprod".to_string()), "{}", file.path);
        }
        opts.production_names = true;
        let prod = export(&f, &opts).unwrap();
        assert!(prod.problems.is_empty(), "{:?}", prod.problems);
        assert_eq!(prod.files.len(), plain.files.len());
        for file in &prod.files {
            let names = glyph_names(&std::fs::read(&file.path).unwrap());
            assert!(
                names.contains(&"Hprod".to_string()),
                "{}: {names:?}",
                file.path
            );
            assert!(!names.contains(&"H".to_string()), "{}", file.path);
        }
    }

    #[test]
    fn names_in_another_script_reach_the_file_and_keep_a_usable_postscript_name() {
        use write_fonts::read::{FontRef, TableProvider};
        let mut f = sample_font();
        f.info.family_name = "青橙文艺黑".into();
        f.instances.clear();
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(
            r.warnings.iter().any(|w| w.contains("no Latin letters")),
            "{:?}",
            r.warnings
        );
        let mut files = Vec::new();
        for x in &r.files {
            let path = Path::new(&x.path);
            files.push(path.file_name().unwrap().to_string_lossy().into_owned());
            let bytes = std::fs::read(path).unwrap();
            let name = FontRef::new(&bytes).unwrap().name().unwrap();
            let read = |id: u16| {
                let data = name.string_data();
                name.name_record()
                    .iter()
                    .find(|n| n.name_id().to_u16() == id)
                    .map(|n| n.string(data).unwrap().chars().collect::<String>())
            };
            assert_eq!(read(1).as_deref(), Some("青橙文艺黑"));
            assert_eq!(read(6).as_deref(), Some("uni97526A596587827A9ED1-Regular"));
        }
        files.sort();
        assert_eq!(files, ["青橙文艺黑-Regular.otf", "青橙文艺黑-Regular.ttf"]);

        // A long family gives way to the style, so styles stay apart.
        let long = "黑".repeat(20);
        let (a, b) = (
            cff::ps_font_name(&long, "Regular"),
            cff::ps_font_name(&long, "Bold"),
        );
        assert!(a.len() <= 63 && a.ends_with("-Regular"), "{a}");
        assert!(b.ends_with("-Bold"), "{b}");
        assert_eq!(cff::ps_font_name("黑2", "Bold"), "uni9ED12-Bold");
        // Latin names are as they were.
        assert_eq!(
            cff::ps_font_name("Kernest Sans", "Bold"),
            "KernestSans-Bold"
        );
    }

    #[test]
    fn file_stems() {
        assert_eq!(file_stem("Kernest Sans"), "KernestSans");
        assert_eq!(file_stem("Semi Bold"), "SemiBold");
        assert_eq!(file_stem("   "), "Untitled");
        assert_eq!(file_stem("青橙 文艺黑"), "青橙文艺黑");
        assert_eq!(file_stem("青橙　Sans (Beta)"), "青橙SansBeta");
        assert_eq!(file_stem("हिन्दी"), "हिन्दी");
    }

    #[test]
    fn static_from_a_single_master() {
        let out = tempfile::tempdir().unwrap();
        let r = export(&sample_font(), &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert_eq!(r.files.len(), 1);
        assert!(r.files[0].path.ends_with("KernestSample-Regular.ttf"));
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let f = FontRef::new(&bytes).unwrap();
        assert_eq!(f.maxp().unwrap().num_glyphs(), 96, "95 glyphs + .notdef");
        assert_eq!(advance(&bytes, 'H'), 680);
        assert!(f.fvar().is_err(), "static fonts have no fvar");
        assert!(f.gpos().is_ok(), "kerning is compiled into GPOS");
    }

    fn ufo_glyph_order(ufo: &norad::Font) -> Vec<String> {
        ufo.lib
            .get("public.glyphOrder")
            .and_then(|v| v.as_array())
            .expect("glyphOrder array")
            .iter()
            .map(|v| v.as_string().unwrap().to_string())
            .collect()
    }

    #[test]
    fn custom_glyph_order_reaches_ufo_and_preview() {
        let f = sample_font();
        let order: Vec<String> = f.glyphs.iter().map(|g| g.name.clone()).rev().collect();
        let f = kernest_core::order::set_order(&f, &order).unwrap();
        let m = &f.masters[0];
        let ufo = to_ufo(&master_source(&f, m, &m.name, true)).unwrap();
        let want: Vec<String> = std::iter::once(".notdef".to_string())
            .chain(order.iter().cloned())
            .collect();
        assert_eq!(ufo_glyph_order(&ufo), want);
        let (bytes, prev) = preview_ttf(&f, &m.id, None).unwrap();
        assert_eq!(prev, want);
        let font = FontRef::new(&bytes).unwrap();
        let post = font.post().unwrap();
        let names: Vec<String> = (0..font.maxp().unwrap().num_glyphs())
            .map(|g| {
                post.glyph_name(write_fonts::types::GlyphId16::new(g))
                    .unwrap()
                    .to_string()
            })
            .collect();
        assert_eq!(
            names, want,
            "the compiled font's glyph ids follow the order"
        );
    }

    #[test]
    fn notdef_mid_list_still_exports_first() {
        let mut f = sample_font();
        let mut nd = f.glyph("H").unwrap().clone();
        nd.name = ".notdef".into();
        nd.unicodes.clear();
        f.glyphs.push(nd);
        let last = f.glyphs.len() - 1;
        f.glyphs.swap(3, last);
        let m = &f.masters[0];
        let ufo = to_ufo(&master_source(&f, m, &m.name, true)).unwrap();
        let got = ufo_glyph_order(&ufo);
        assert_eq!(got[0], ".notdef");
        assert_eq!(got.len(), f.glyphs.len());
        let (_, prev) = preview_ttf(&f, &m.id, None).unwrap();
        assert_eq!(prev, got);
    }

    #[test]
    fn variable_and_interpolated_instance() {
        let mut f = two_masters();
        f.instances.push(Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: "Medium".into(),
            location: BTreeMap::from([("wght".into(), 550.0)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        });
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let vf = r.files.iter().find(|x| x.kind == "variable").unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let axes = font.fvar().unwrap().axes().unwrap();
        assert_eq!(axes.len(), 1);
        assert_eq!(axes[0].axis_tag().to_string(), "wght");
        assert_eq!(
            (axes[0].min_value().to_f64(), axes[0].max_value().to_f64()),
            (400.0, 700.0)
        );
        assert!(font.gvar().is_ok());
        // The static Medium sits halfway: H is 680 at Regular and 780 at Bold.
        let medium = r.files.iter().find(|x| x.style == "Medium").unwrap();
        assert!(medium.path.ends_with("KernestSample-Medium.ttf"));
        assert_eq!(advance(&std::fs::read(&medium.path).unwrap(), 'H'), 730);
    }

    #[test]
    fn stat_axis_value_labels_reach_the_font() {
        use kernest_core::AxisValue;
        use write_fonts::read::tables::stat::{AxisValue as StatValue, AxisValueTableFlags};
        use write_fonts::types::NameId;
        let mut f = two_masters();
        f.axes[0].labels = vec![
            AxisValue {
                name: "Regular".into(),
                value: 400.0,
                min: None,
                max: None,
                elidable: true,
                linked_value: Some(700.0),
            },
            AxisValue {
                name: "Bold".into(),
                value: 700.0,
                min: None,
                max: None,
                elidable: false,
                linked_value: None,
            },
            AxisValue {
                name: "Semibold".into(),
                value: 600.0,
                min: Some(550.0),
                max: Some(650.0),
                elidable: false,
                linked_value: None,
            },
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let vf = r.files.iter().find(|x| x.kind == "variable").unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let stat = font.stat().expect("a STAT table");
        let axes = stat.design_axes().unwrap();
        assert_eq!(axes.len(), 1);
        assert_eq!(axes[0].axis_tag().to_string(), "wght");
        assert_eq!(stat.elided_fallback_name_id(), Some(NameId::SUBFAMILY_NAME));
        let values = stat.offset_to_axis_values().unwrap().unwrap();
        let names = name_strings(&bytes);
        let name_of = |id: NameId| names[&u16::from_be_bytes(id.to_be_bytes())].clone();
        let collected: Vec<_> = values.axis_values().iter().filter_map(|v| v.ok()).collect();
        assert_eq!(collected.len(), 3);
        match &collected[0] {
            StatValue::Format3(t) => {
                assert_eq!(name_of(t.value_name_id()), "Regular");
                assert_eq!(t.value().to_f64(), 400.0);
                assert_eq!(t.linked_value().to_f64(), 700.0);
                assert!(t
                    .flags()
                    .contains(AxisValueTableFlags::ELIDABLE_AXIS_VALUE_NAME));
            }
            _ => panic!("expected a format 3 axis value for Regular"),
        }
        match &collected[1] {
            StatValue::Format1(t) => {
                assert_eq!(name_of(t.value_name_id()), "Bold");
                assert_eq!(t.value().to_f64(), 700.0);
                assert!(!t
                    .flags()
                    .contains(AxisValueTableFlags::ELIDABLE_AXIS_VALUE_NAME));
            }
            _ => panic!("expected a format 1 axis value for Bold"),
        }
        match &collected[2] {
            StatValue::Format2(t) => {
                assert_eq!(name_of(t.value_name_id()), "Semibold");
                assert_eq!(t.nominal_value().to_f64(), 600.0);
                assert_eq!(t.range_min_value().to_f64(), 550.0);
                assert_eq!(t.range_max_value().to_f64(), 650.0);
            }
            _ => panic!("expected a format 2 axis value for Semibold"),
        }
    }

    #[test]
    fn two_variable_fonts_from_one_source() {
        use kernest_core::{VariableAxisSubset, VariableFontSetting};
        let f = two_masters();
        let f = structure::set_variable_fonts(
            &f,
            vec![
                VariableFontSetting {
                    axis_mappings: Default::default(),
                    origin: None,
                    export_stat: true,
                    processing: Default::default(),
                    feature_parameters: Vec::new(),
                    family_name: None,
                    name_records: Vec::new(),
                    name: "Light".into(),
                    file_name: "Sample-Light".into(),
                    axes: vec![VariableAxisSubset {
                        tag: "wght".into(),
                        min: Some(400.0),
                        max: Some(500.0),
                    }],
                    glyphs: Vec::new(),
                    rename_glyphs: Vec::new(),
                    remove_glyphs: Vec::new(),
                    disabled_masters: Vec::new(),
                },
                VariableFontSetting {
                    axis_mappings: Default::default(),
                    origin: None,
                    export_stat: true,
                    processing: Default::default(),
                    feature_parameters: Vec::new(),
                    family_name: None,
                    name_records: Vec::new(),
                    name: "Bold".into(),
                    file_name: "Sample-Bold".into(),
                    axes: vec![VariableAxisSubset {
                        tag: "wght".into(),
                        min: Some(500.0),
                        max: Some(700.0),
                    }],
                    glyphs: Vec::new(),
                    rename_glyphs: Vec::new(),
                    remove_glyphs: Vec::new(),
                    disabled_masters: Vec::new(),
                },
            ],
        )
        .unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let vfs: Vec<_> = r.files.iter().filter(|x| x.kind == "variable").collect();
        assert_eq!(vfs.len(), 2, "one variable font per setting");
        let range_of = |file: &str| {
            let vf = vfs.iter().find(|x| x.path.ends_with(file)).unwrap();
            let bytes = std::fs::read(&vf.path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            assert!(font.gvar().is_ok());
            let axes = font.fvar().unwrap().axes().unwrap();
            assert_eq!(axes.len(), 1);
            assert_eq!(axes[0].axis_tag().to_string(), "wght");
            (
                axes[0].min_value().to_f64(),
                axes[0].max_value().to_f64(),
                advance(&bytes, 'H'),
            )
        };
        // The Light cut keeps the original default (400); H is 680 there.
        assert_eq!(range_of("Sample-Light.ttf"), (400.0, 500.0, 680));
        // The Bold cut moves the default to 500 and interpolates a master there:
        // H is 680 at 400 and 780 at 700, so 713 at 500.
        assert_eq!(range_of("Sample-Bold.ttf"), (500.0, 700.0, 713));
    }

    #[test]
    fn brace_and_bracket_layers_export() {
        use kernest_core::{layers, AxisRange};
        let f = two_masters();
        let bold = f.masters[1].id.clone();
        // A brace layer for H at 550 and an alternate for o from 600 up, 50 units wider.
        let (f, brace) =
            layers::add_brace_layer(&f, "H", "m01", &BTreeMap::from([("wght".into(), 550.0)]))
                .unwrap();
        let ranges = [AxisRange {
            tag: "wght".into(),
            min: Some(600.0),
            max: None,
        }];
        let (mut f, _) = layers::add_bracket_layers(&f, "o", &bold, &ranges).unwrap();
        f.glyph_mut("H").unwrap().layer_mut(&brace).unwrap().width += 20.0;
        for l in f.glyph_mut("o").unwrap().layers.iter_mut() {
            if !l.bracket.is_empty() {
                l.width += 50.0;
            }
        }
        let o_regular = f.glyph("o").unwrap().layer("m01").unwrap().width as u16;
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);

        let vf =
            std::fs::read(&r.files.iter().find(|x| x.kind == "variable").unwrap().path).unwrap();
        let font = FontRef::new(&vf).unwrap();
        assert_eq!(
            font.maxp().unwrap().num_glyphs(),
            97,
            "95 glyphs, .notdef and o.BRACKET.1"
        );
        let gsub = font.gsub().expect("the alternate is swapped in with GSUB");
        assert!(
            gsub.feature_variations().is_some(),
            "the swap depends on the weight (feature variations)"
        );

        // Static Bold (wght 700) uses the alternate; Regular doesn't.
        let style =
            |s: &str| std::fs::read(&r.files.iter().find(|x| x.style == s).unwrap().path).unwrap();
        assert_eq!(advance(&style("Regular"), 'o'), o_regular);
        assert_eq!(advance(&style("Bold"), 'o'), o_regular + 50);
        // An instance at the brace location picks up the brace layer's extra width.
        let mut f2 = f.clone();
        f2.instances.push(Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: "Medium".into(),
            location: BTreeMap::from([("wght".into(), 550.0)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        });
        let out2 = tempfile::tempdir().unwrap();
        let r2 = export(&f2, &ExportOptions::ttf(false, true, out2.path())).unwrap();
        let medium =
            std::fs::read(&r2.files.iter().find(|x| x.style == "Medium").unwrap().path).unwrap();
        assert_eq!(advance(&medium, 'H'), 730 + 20);
    }

    /// The bounds (x min, y min, x max, y max) of the glyph for `ch` in a TrueType font.
    fn glyph_bounds(bytes: &[u8], ch: char) -> (i16, i16, i16, i16) {
        let font = FontRef::new(bytes).unwrap();
        let gid = font.cmap().unwrap().map_codepoint(ch).expect("mapped");
        let (glyf, loca) = (font.glyf().unwrap(), font.loca(None).unwrap());
        let g = loca.get_glyf(gid, &glyf).unwrap().expect("an outline");
        (g.x_min(), g.y_min(), g.x_max(), g.y_max())
    }

    /// H drawn as one triangle whose top node is at `top_x` in the Bold master.
    fn triangle_h(f: &mut Font, top_x: f64) {
        use kernest_core::{Node, Path};
        let g = f.glyph_mut("H").unwrap();
        for l in g.layers.iter_mut() {
            let x = if l.master_id == "m01" { 100.0 } else { top_x };
            l.shapes = vec![Shape::Path(Path {
                name: String::new(),
                closed: true,
                nodes: vec![
                    Node::new(0.0, 0.0, NodeKind::Line),
                    Node::new(100.0, 0.0, NodeKind::Line),
                    Node::new(x, 700.0, NodeKind::Line),
                ],
                locked: false,
                stroke: None,
                mask: false,
            })];
            l.hints.clear();
        }
    }

    /// SMO-474: parameters that steer the compiler and the interpolation.
    #[test]
    fn compiler_parameters_change_the_fonts() {
        let param = |name: &str, value: &str| kernest_core::CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        let mut f = two_masters();
        triangle_h(&mut f, 400.0);
        // The bold H is taller too.
        let bold = f.masters[1].id.clone();
        let h = f.glyph_mut("H").unwrap().layer_mut(&bold).unwrap();
        if let Shape::Path(p) = &mut h.shapes[0] {
            p.nodes[2].y = 900.0;
        }
        let mut tall = instance("Tall", 550.0, None);
        tall.custom_parameters = vec![param("InterpolationWeightY", "700")];
        let mut local = instance("Local", 400.0, None);
        local.custom_parameters = vec![param("Local Interpolation", "700; include: H")];
        f.instances = vec![instance("Plain", 550.0, None), tall, local];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let style =
            |s: &str| std::fs::read(&r.files.iter().find(|x| x.style == s).unwrap().path).unwrap();
        assert_eq!(glyph_bounds(&style("Plain"), 'H'), (0, 0, 250, 800));
        assert_eq!(glyph_bounds(&style("Tall"), 'H'), (0, 0, 250, 900));
        assert_eq!(glyph_bounds(&style("Local"), 'H'), (0, 0, 400, 900));
        assert_eq!(
            glyph_bounds(&style("Local"), 'O'),
            glyph_bounds(&style("Plain"), 'O')
        );

        // A rougher curve error makes smaller outlines; names go from webfonts only.
        let size = |params: Vec<kernest_core::CustomParameter>| {
            let mut f = sample_font();
            f.info.custom_parameters = params;
            let out = tempfile::tempdir().unwrap();
            let mut opts = ExportOptions::ttf(false, true, out.path());
            opts.woff = true;
            let r = export(&f, &opts).unwrap();
            assert!(r.problems.is_empty(), "{:?}", r.problems);
            let len = |format: &str| r.files.iter().find(|x| x.format == format).unwrap().bytes;
            (len("ttf"), len("woff"))
        };
        let (fine, rough) = (
            size(vec![param("TrueType Curve Error", "0.1")]),
            size(vec![param("TrueType Curve Error", "40")]),
        );
        assert!(rough.0 < fine.0, "{rough:?} {fine:?}");
        let plain = size(Vec::new());
        let unnamed = size(vec![param("Remove post names for webfonts", "1")]);
        assert_eq!(unnamed.0, plain.0);
        assert!(unnamed.1 < plain.1, "{unnamed:?} {plain:?}");
    }

    #[test]
    fn glyph_swaps_can_run_late() {
        let mut f = two_masters();
        let rules = [DsRule {
            glyph: "H".into(),
            with: "O".into(),
            ranges: Vec::new(),
        }];
        assert!(designspace(&f, &[], &rules).contains("<rules>"));
        f.info.custom_parameters = vec![kernest_core::CustomParameter {
            name: "Feature for Feature Variations".into(),
            value: "rclt".into(),
            disabled: false,
        }];
        assert!(designspace(&f, &[], &rules).contains("<rules processing=\"last\">"));
    }

    /// Handbook 10.3.2 (Minimal Multiple Masters Setup): two masters on one axis give
    /// a variable font and any instance between them, with every point interpolated.
    #[test]
    fn two_masters_interpolate_outlines_and_metrics() {
        let mut f = two_masters();
        triangle_h(&mut f, 400.0);
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Medium", 550.0, None),
            instance("Bold", 700.0, None),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let style =
            |s: &str| std::fs::read(&r.files.iter().find(|x| x.style == s).unwrap().path).unwrap();
        // The top node goes from x 100 to 400, so Medium has it at 250; H is 50 wider.
        assert_eq!(glyph_bounds(&style("Regular"), 'H'), (0, 0, 100, 700));
        assert_eq!(glyph_bounds(&style("Medium"), 'H'), (0, 0, 250, 700));
        assert_eq!(glyph_bounds(&style("Bold"), 'H'), (0, 0, 400, 700));
        assert_eq!(advance(&style("Medium"), 'H'), 730);
        // A glyph that's the same in both masters stays put.
        assert_eq!(
            glyph_bounds(&style("Medium"), 'O'),
            glyph_bounds(&style("Regular"), 'O')
        );
        // The variable font spans the two masters, with deltas for H.
        let vf =
            std::fs::read(&r.files.iter().find(|x| x.kind == "variable").unwrap().path).unwrap();
        let font = FontRef::new(&vf).unwrap();
        let axis = font.fvar().unwrap().axes().unwrap()[0];
        assert_eq!(
            (
                axis.min_value().to_f64(),
                axis.default_value().to_f64(),
                axis.max_value().to_f64()
            ),
            (400.0, 400.0, 700.0)
        );
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let gvar = font.gvar().unwrap();
        assert!(gvar.glyph_variation_data(gid).unwrap().is_some());
        let o = font.cmap().unwrap().map_codepoint('O').unwrap();
        assert!(gvar.glyph_variation_data(o).unwrap().is_none());
    }

    /// Handbook 10.6.2 (Virtual Masters): an axis with no masters along it changes only
    /// the glyphs with an intermediate layer at the virtual master's location.
    #[test]
    fn virtual_master_axis_changes_only_glyphs_with_layers_there() {
        use kernest_core::{layers, VirtualMaster};
        let mut f = two_masters();
        let mut axes = f.axes.clone();
        axes.push(Axis {
            name: "Crossbar".into(),
            tag: "CRSB".into(),
            min: 0.0,
            default: 0.0,
            max: 100.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        });
        f = structure::set_axes(&f, axes).unwrap();
        let high = BTreeMap::from([("wght".into(), 400.0), ("CRSB".into(), 100.0)]);
        f = structure::set_virtual_masters(
            &f,
            vec![VirtualMaster {
                name: "High bar".into(),
                location: high.clone(),
            }],
        )
        .unwrap();
        let (mut f, brace) = layers::add_brace_layer(&f, "H", "m01", &high).unwrap();
        f.glyph_mut("H").unwrap().layer_mut(&brace).unwrap().width += 60.0;
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("High", 400.0, None),
        ];
        f.instances[1].location = high.clone();
        f.instances.push(instance("Half", 400.0, None));
        f.instances[2].location.insert("CRSB".into(), 50.0);

        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let style =
            |s: &str| std::fs::read(&r.files.iter().find(|x| x.style == s).unwrap().path).unwrap();
        assert_eq!(advance(&style("Regular"), 'H'), 680);
        assert_eq!(advance(&style("High"), 'H'), 740);
        assert_eq!(advance(&style("Half"), 'H'), 710);
        // Every other glyph stays as drawn along the new axis.
        assert_eq!(
            advance(&style("High"), 'O'),
            advance(&style("Regular"), 'O')
        );

        let vf =
            std::fs::read(&r.files.iter().find(|x| x.kind == "variable").unwrap().path).unwrap();
        let font = FontRef::new(&vf).unwrap();
        let tags: Vec<String> = font
            .fvar()
            .unwrap()
            .axes()
            .unwrap()
            .iter()
            .map(|a| a.axis_tag().to_string())
            .collect();
        assert_eq!(tags, ["wght", "CRSB"]);
    }

    /// Handbook 10.9.3 (Interpolation Timing): a node's curve decides where it is
    /// along the way, in static instances as well as the variable font.
    #[test]
    fn interpolation_curves_set_the_timing_of_instances() {
        use kernest_core::hoi::{set_curve, HoiKind};
        let mut f = two_masters();
        triangle_h(&mut f, 400.0);
        // The top node eases out: both handles sit at its Regular position, so it
        // lingers there and catches up at the end.
        let kind = HoiKind::Handles {
            a: [100.0, 700.0],
            b: [100.0, 700.0],
        };
        let mut f = set_curve(&f, "H", "m01", "wght", 0, 2, Some(kind.clone())).unwrap();
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Quarter", 475.0, None),
            instance("Medium", 550.0, None),
            instance("Bold", 700.0, None),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let x_max = |s: &str| {
            let bytes =
                std::fs::read(&r.files.iter().find(|x| x.style == s).unwrap().path).unwrap();
            glyph_bounds(&bytes, 'H').2
        };
        let on_curve = |t: f64| kind.at([100.0, 700.0], [400.0, 700.0], t)[0].round() as i16;
        assert_eq!(x_max("Quarter"), on_curve(0.25));
        assert_eq!(x_max("Medium"), on_curve(0.5));
        assert!(x_max("Medium") < 250, "behind the straight line");
        // The ends stay where the masters have them.
        assert_eq!(x_max("Regular"), 100);
        assert_eq!(x_max("Bold"), 400);
        // The variable font follows the curve through intermediate regions.
        let vf =
            std::fs::read(&r.files.iter().find(|x| x.kind == "variable").unwrap().path).unwrap();
        let font = FontRef::new(&vf).unwrap();
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let data = font
            .gvar()
            .unwrap()
            .glyph_variation_data(gid)
            .unwrap()
            .unwrap();
        assert!(
            data.tuples().count() > 1,
            "more than the master's own delta"
        );
    }

    /// Handbook 13.3.3 (Hinting Multiple Masters): an instance between masters gets
    /// the masters' alignment zones and stems interpolated.
    #[test]
    fn instances_interpolate_zones_and_stems() {
        use kernest_core::{Stem, Zone};
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::read::ps::cff::index::Index;
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::{Fixed, Tag};
        let mut f = two_masters();
        for (i, (x_height, overshoot, stem)) in [(500.0, 10.0, 80.0), (520.0, 16.0, 120.0)]
            .into_iter()
            .enumerate()
        {
            let m = &mut f.masters[i];
            m.alignment_zones = vec![
                Zone {
                    position: 0.0,
                    size: -overshoot,
                },
                Zone {
                    position: x_height,
                    size: overshoot,
                },
            ];
            m.stems = vec![Stem {
                name: "v0".into(),
                horizontal: false,
                value: stem,
            }];
        }
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Medium", 550.0, None),
            instance("Bold", 700.0, None),
        ];
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let private = |style: &str| {
            let file = r
                .files
                .iter()
                .find(|x| x.style == style && x.format == "otf")
                .unwrap();
            let bytes = std::fs::read(&file.path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let table = font
                .table_data(Tag::new(b"CFF "))
                .unwrap()
                .as_bytes()
                .to_vec();
            let cff = CffFontRef::new_cff(&table, 0, None).unwrap();
            let (_, params) = cff.subfont_hinted(0, &[]).unwrap();
            let blues: Vec<(f64, f64)> = params
                .blues
                .values()
                .iter()
                .map(|(a, b)| (a.to_f64(), b.to_f64()))
                .collect();
            let hdr = usize::from(table[2]);
            let names = Index::new(&table[hdr..], false).unwrap();
            let top_at = hdr + names.size_in_bytes().unwrap();
            let top = Index::new(&table[top_at..], false).unwrap();
            let range = dict::entries(top.get(0).unwrap(), None)
                .filter_map(|e| e.ok())
                .find_map(|e| match e {
                    Entry::PrivateDictRange(r) => Some(r),
                    _ => None,
                })
                .unwrap();
            let std_vw = dict::entries(&table[range], None)
                .filter_map(|e| e.ok())
                .find_map(|e| match e {
                    Entry::StdVw(v) => Some(v),
                    _ => None,
                });
            (blues, std_vw)
        };
        assert_eq!(
            private("Regular"),
            (
                vec![(-10.0, 0.0), (500.0, 510.0)],
                Some(Fixed::from_i32(80))
            )
        );
        assert_eq!(
            private("Medium"),
            (
                vec![(-13.0, 0.0), (510.0, 523.0)],
                Some(Fixed::from_i32(100))
            )
        );
        assert_eq!(
            private("Bold"),
            (
                vec![(-16.0, 0.0), (520.0, 536.0)],
                Some(Fixed::from_i32(120))
            )
        );
        // Masters whose zones don't match up leave instances the default master's.
        f.masters[1].alignment_zones.pop();
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r2 = export(&f, &opts).unwrap();
        let file = r2
            .files
            .iter()
            .find(|x| x.style == "Medium" && x.format == "otf")
            .unwrap();
        let bytes = std::fs::read(&file.path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let table = font
            .table_data(Tag::new(b"CFF "))
            .unwrap()
            .as_bytes()
            .to_vec();
        let cff = CffFontRef::new_cff(&table, 0, None).unwrap();
        let (_, params) = cff.subfont_hinted(0, &[]).unwrap();
        assert_eq!(
            params.blues.values(),
            [
                (Fixed::from_i32(-10), Fixed::ZERO),
                (Fixed::from_i32(500), Fixed::from_i32(510))
            ]
        );
    }

    /// Handbook 10.11.1 (Grouping Fonts into Families): style links group up to four
    /// styles under one family name; the rest keep the typographic family.
    #[test]
    fn style_links_group_styles_into_families() {
        use kernest_core::StyleLink;
        let mut f = two_masters();
        let fam = f.info.family_name.clone();
        let link = |bold: bool, italic: bool, base: &str| {
            Some(StyleLink {
                bold,
                italic,
                base: base.into(),
            })
        };
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Italic", 400.0, None),
            instance("Bold", 700.0, None),
            instance("Bold Italic", 700.0, None),
            instance("Medium", 550.0, None),
            instance("Medium Italic", 550.0, None),
        ];
        f.instances[1].style_link = link(false, true, "Regular");
        f.instances[2].style_link = link(true, false, "Regular");
        f.instances[3].style_link = link(true, true, "Regular");
        f.instances[5].style_link = link(false, true, "Medium");
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let names = |style: &str| {
            let bytes =
                std::fs::read(&r.files.iter().find(|x| x.style == style).unwrap().path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let os2 = font.os2().unwrap();
            let sel = os2.fs_selection().bits();
            (
                name_in(&bytes, 0x0409, 1).unwrap(),
                name_in(&bytes, 0x0409, 2).unwrap(),
                sel & 1 != 0,  // italic
                sel & 32 != 0, // bold
            )
        };
        let medium = format!("{fam} Medium");
        assert_eq!(
            names("Regular"),
            (fam.clone(), "Regular".into(), false, false)
        );
        assert_eq!(names("Italic"), (fam.clone(), "Italic".into(), true, false));
        assert_eq!(names("Bold"), (fam.clone(), "Bold".into(), false, true));
        assert_eq!(
            names("Bold Italic"),
            (fam.clone(), "Bold Italic".into(), true, true)
        );
        assert_eq!(
            names("Medium"),
            (medium.clone(), "Regular".into(), false, false)
        );
        assert_eq!(
            names("Medium Italic"),
            (medium, "Italic".into(), true, false)
        );
        // Outside the four linked styles, the typographic family keeps them together.
        let bytes = std::fs::read(
            &r.files
                .iter()
                .find(|x| x.style == "Medium Italic")
                .unwrap()
                .path,
        )
        .unwrap();
        assert_eq!(name_in(&bytes, 0x0409, 16).as_deref(), Some(fam.as_str()));
        assert_eq!(
            name_in(&bytes, 0x0409, 17).as_deref(),
            Some("Medium Italic")
        );
    }

    fn rect_path(x0: f64, y0: f64, x1: f64, y1: f64) -> kernest_core::Path {
        kernest_core::Path {
            name: String::new(),
            closed: true,
            nodes: [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
                .into_iter()
                .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                .collect(),
            locked: false,
            stroke: None,
            mask: false,
        }
    }

    /// A non-exported glyph drawn with `shapes` in every master.
    fn add_part_glyph(
        f: &mut Font,
        name: &str,
        shapes: Vec<Shape>,
        anchors: Vec<kernest_core::Anchor>,
    ) {
        let mut g = kernest_core::Glyph::new(name, vec![]);
        g.export = false;
        for m in f.masters.clone() {
            let mut l = kernest_core::Layer::new(m.id.clone(), 0.0);
            l.shapes = shapes.clone();
            l.anchors = anchors.clone();
            g.layers.push(l);
        }
        f.glyphs.push(g);
    }

    fn component(base: &str, transform: [f64; 6]) -> Shape {
        Shape::Component {
            base: base.into(),
            transform,
            smart: BTreeMap::new(),
            align: false,
            anchor: None,
            locked: false,
        }
    }

    /// One static TTF of `f` and the bounds and contour count of the glyph for `ch`.
    fn exported_glyph(f: &Font, chars: &[char]) -> Vec<((i16, i16, i16, i16), usize)> {
        use write_fonts::read::tables::glyf::Glyph as G;
        let out = tempfile::tempdir().unwrap();
        let r = export(f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let (glyf, loca, cmap) = (
            font.glyf().unwrap(),
            font.loca(None).unwrap(),
            font.cmap().unwrap(),
        );
        chars
            .iter()
            .map(|&c| {
                let g = loca
                    .get_glyf(cmap.map_codepoint(c).unwrap(), &glyf)
                    .unwrap()
                    .expect("an outline");
                let contours = match &g {
                    G::Simple(s) => s.end_pts_of_contours().len(),
                    G::Composite(c) => c.components().count(),
                };
                ((g.x_min(), g.y_min(), g.x_max(), g.y_max()), contours)
            })
            .collect()
    }

    /// Handbook 9.1.4 (Editing Components): a moved, scaled, rotated or flipped
    /// component exports with its transformation.
    #[test]
    fn transformed_components_export_as_placed() {
        let mut f = sample_font();
        add_part_glyph(
            &mut f,
            "_bar",
            vec![Shape::Path(rect_path(0.0, 0.0, 100.0, 300.0))],
            vec![],
        );
        let set = |f: &mut Font, ch: &str, t: [f64; 6]| {
            f.glyph_mut(ch).unwrap().layer_mut("m01").unwrap().shapes = vec![component("_bar", t)];
        };
        set(&mut f, "A", [1.0, 0.0, 0.0, 1.0, 50.0, 20.0]); // moved
        set(&mut f, "B", [2.0, 0.0, 0.0, 0.5, 0.0, 0.0]); // scaled
        set(&mut f, "C", [0.0, 1.0, -1.0, 0.0, 400.0, 0.0]); // turned 90° anticlockwise
        set(&mut f, "D", [-1.0, 0.0, 0.0, 1.0, 500.0, 0.0]); // flipped
        let got: Vec<_> = exported_glyph(&f, &['A', 'B', 'C', 'D'])
            .into_iter()
            .map(|(b, _)| b)
            .collect();
        assert_eq!(
            got,
            [
                (50, 20, 150, 320),
                (0, 0, 200, 150),
                (100, 0, 400, 100),
                (400, 0, 500, 300)
            ]
        );
    }

    /// Handbook 9.1.11 (Combining Paths and Components): a glyph can mix its own paths
    /// with components; the export keeps both.
    #[test]
    fn paths_and_components_export_together() {
        let mut f = sample_font();
        add_part_glyph(
            &mut f,
            "_bar",
            vec![Shape::Path(rect_path(0.0, 0.0, 100.0, 300.0))],
            vec![],
        );
        f.glyph_mut("A").unwrap().layer_mut("m01").unwrap().shapes = vec![
            Shape::Path(rect_path(0.0, 0.0, 100.0, 700.0)),
            component("_bar", [1.0, 0.0, 0.0, 1.0, 300.0, 0.0]),
            component("_bar", [1.0, 0.0, 0.0, 1.0, 500.0, 400.0]),
        ];
        let [(bounds, contours)] = exported_glyph(&f, &['A'])[..] else {
            panic!()
        };
        assert_eq!(bounds, (0, 0, 600, 700));
        assert_eq!(contours, 3, "the path and both components' outlines");
    }

    /// Handbook 9.1.12 (Nesting Components): components can hold components; every
    /// level's placement adds up in the exported glyph.
    #[test]
    fn nested_components_export_with_every_level_applied() {
        let mut f = sample_font();
        add_part_glyph(
            &mut f,
            "dot",
            vec![Shape::Path(rect_path(0.0, 0.0, 80.0, 80.0))],
            vec![],
        );
        // A dieresis of two dots, then a letter with the dieresis above a stem.
        add_part_glyph(
            &mut f,
            "dieresis.part",
            vec![
                component("dot", [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]),
                component("dot", [1.0, 0.0, 0.0, 1.0, 160.0, 0.0]),
            ],
            vec![],
        );
        f.glyph_mut("A").unwrap().layer_mut("m01").unwrap().shapes = vec![
            Shape::Path(rect_path(100.0, 0.0, 200.0, 500.0)),
            component("dieresis.part", [1.0, 0.0, 0.0, 1.0, 40.0, 600.0]),
        ];
        // Three levels: B uses A, scaled down by half.
        f.glyph_mut("B").unwrap().layer_mut("m01").unwrap().shapes =
            vec![component("A", [0.5, 0.0, 0.0, 0.5, 0.0, 0.0])];
        let got = exported_glyph(&f, &['A', 'B']);
        assert_eq!(got[0], ((40, 0, 280, 680), 3));
        assert_eq!(got[1].0, (20, 0, 140, 340));
        // Changing the innermost glyph changes every glyph built on it.
        f.glyph_mut("dot").unwrap().layer_mut("m01").unwrap().shapes =
            vec![Shape::Path(rect_path(0.0, 0.0, 80.0, 120.0))];
        assert_eq!(exported_glyph(&f, &['B'])[0].0, (20, 0, 140, 360));
    }

    /// Handbook 9.4.1 (Cap), 9.5.1 (Segment) and 9.6.1 (Brush): parts placed on an
    /// outline and brushes along a path are drawn into the exported glyphs.
    #[test]
    fn caps_segments_and_brushes_reach_the_export() {
        use kernest_core::parts::{add_part, PartKind, PathPart};
        use kernest_core::stroke::PathStroke;
        let mut f = sample_font();
        let open = |pts: &[(f64, f64)]| {
            let mut p = rect_path(0.0, 0.0, 0.0, 0.0);
            p.closed = false;
            p.nodes = pts
                .iter()
                .map(|&(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                .collect();
            Shape::Path(p)
        };
        add_part_glyph(
            &mut f,
            "_cap.point",
            vec![open(&[(0.0, 0.0), (50.0, 40.0), (100.0, 0.0)])],
            vec![],
        );
        add_part_glyph(
            &mut f,
            "_segment.notch",
            vec![open(&[
                (0.0, 0.0),
                (40.0, 0.0),
                (50.0, -10.0),
                (60.0, 0.0),
                (100.0, 0.0),
            ])],
            vec![],
        );
        let anchor = |name: &str, x: f64| kernest_core::Anchor {
            name: name.into(),
            x,
            y: 0.0,
        };
        add_part_glyph(
            &mut f,
            "_brush.bar",
            vec![Shape::Path(rect_path(0.0, -10.0, 100.0, 10.0))],
            vec![anchor("start", 0.0), anchor("end", 100.0)],
        );
        for ch in ["A", "B"] {
            f.glyph_mut(ch).unwrap().layer_mut("m01").unwrap().shapes =
                vec![Shape::Path(rect_path(100.0, 0.0, 200.0, 300.0))];
        }
        // A: a pointed cap on the top edge (node 2 to node 3).
        let f = add_part(
            &f,
            "A",
            "m01",
            PathPart::new(PartKind::Cap, "_cap.point", 0, 2),
        )
        .unwrap();
        // B: a notch cut into the right edge (node 1 to node 2).
        let mut f = add_part(
            &f,
            "B",
            "m01",
            PathPart::new(PartKind::Segment, "_segment.notch", 0, 1),
        )
        .unwrap();
        // C: a 400-unit line drawn with the bar brush.
        let Shape::Path(mut line) = open(&[(250.0, 0.0), (250.0, 400.0)]) else {
            unreachable!()
        };
        line.stroke = Some(PathStroke {
            brush: Some("_brush.bar".into()),
            ..Default::default()
        });
        f.glyph_mut("C").unwrap().layer_mut("m01").unwrap().shapes = vec![Shape::Path(line)];
        let got = exported_glyph(&f, &['A', 'B', 'C']);
        assert_eq!(
            got[0].0,
            (100, 0, 200, 340),
            "the cap's point rises 40 above the stem"
        );
        assert_eq!(got[1].0, (100, 0, 200, 300), "the notch cuts in, not out");
        assert_eq!(
            got[2].0,
            (240, 0, 260, 400),
            "the brush's 20-unit bar runs the line's length"
        );
        // The part glyphs themselves aren't exported.
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let n = FontRef::new(&bytes).unwrap().maxp().unwrap().num_glyphs() as usize;
        assert_eq!(
            n,
            sample_font().glyphs.len() + 1,
            "the sample's glyphs and .notdef"
        );
    }

    /// Handbook 9.7.1 (Setup) and 9.7.3 (Pixel Shape): pixel glyphs are built from the
    /// `pixel` glyph on the grid, and changing its shape restyles them all.
    #[test]
    fn pixel_glyphs_follow_the_pixel_shape() {
        use kernest_core::pixel::{add_pixel_glyph, set_pixels};
        let f = add_pixel_glyph(&sample_font(), 50.0).unwrap();
        let mut f = set_pixels(
            &f,
            "A",
            "m01",
            &[(0.0, 0.0), (50.0, 50.0), (100.0, 0.0)],
            true,
        )
        .unwrap();
        f.glyph_mut("A")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes
            .retain(|s| matches!(s, Shape::Component { .. }));
        assert_eq!(exported_glyph(&f, &['A'])[0], ((0, 0, 150, 100), 3));
        // A smaller, centred dot as the pixel: every pixel shrinks with it.
        f.glyph_mut("pixel")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes = vec![Shape::Path(rect_path(15.0, 15.0, 35.0, 35.0))];
        assert_eq!(exported_glyph(&f, &['A'])[0], ((15, 15, 135, 85), 3));
    }

    /// Handbook 8.1.4 (Metrics Keys & Automatic Alignment): a composite built from
    /// another glyph exports with that glyph's current width, plus any =+n offset.
    #[test]
    fn auto_aligned_composites_export_with_their_base_metrics() {
        let mut f = sample_font();
        for (ch, key) in [("A", None), ("B", Some("=+20"))] {
            let l = f.glyph_mut(ch).unwrap().layer_mut("m01").unwrap();
            // Stored with a stale width and position, as before H got wider.
            l.shapes = vec![Shape::component("H", [1.0, 0.0, 0.0, 1.0, 35.0, 0.0])];
            l.width = 100.0;
            l.metrics_keys.right = key.map(String::from);
        }
        f.glyph_mut("H").unwrap().layer_mut("m01").unwrap().width += 50.0;
        let h = f.glyph("H").unwrap().layer("m01").unwrap().width as u16;
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        assert_eq!(advance(&bytes, 'H'), h);
        assert_eq!(advance(&bytes, 'A'), h);
        assert_eq!(advance(&bytes, 'B'), h + 20);
        assert_eq!(glyph_bounds(&bytes, 'A'), glyph_bounds(&bytes, 'H'));
    }

    /// Issue 236: a Simplified Chinese font with 央 but no Bopomofo was marked
    /// Traditional Chinese only; `codePageRanges` says which it is.
    #[test]
    fn code_page_ranges_name_the_kind_of_chinese() {
        let mut f = sample_font();
        let g = f.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
        g.unicodes = vec![kernest_core::model::Codepoint(0x592E)];
        let code_pages = |f: &Font| {
            let out = tempfile::tempdir().unwrap();
            let r = export(f, &ExportOptions::ttf(false, true, out.path())).unwrap();
            let bytes = std::fs::read(&r.files[0].path).unwrap();
            let os2 = FontRef::new(&bytes).unwrap().os2().unwrap();
            os2.ul_code_page_range_1().unwrap()
        };
        let (latin_1, simplified, traditional) = (1 << 0, 1 << 18, 1 << 20);
        assert_eq!(code_pages(&f), traditional, "left to the glyphs");
        for (value, bits) in [
            ("(1252, 936)", latin_1 | simplified),
            ("(1252, 950)", latin_1 | traditional),
            ("(1252, 936, 950)", latin_1 | simplified | traditional),
        ] {
            f.info.custom_parameters = vec![kernest_core::CustomParameter {
                name: "codePageRanges".into(),
                value: value.into(),
                disabled: false,
            }];
            assert_eq!(code_pages(&f), bits, "{value}");
        }
    }

    /// SMO-27 (Glyphs Handbook 6.1.6, 6.2.6): OS/2 and post parameters on the font and
    /// on masters reach the exported fonts; numbers are interpolated for instances.
    #[test]
    fn os2_and_post_parameters_reach_the_font() {
        use kernest_core::CustomParameter;
        let p = |name: &str, value: &str| CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        let mut f = two_masters();
        f.info.custom_parameters = vec![
            p("fsType", "(2)"),
            p("panose", "(2, 11, 5, 2, 4, 5, 4, 2, 2, 4)"),
            p("unicodeRanges", "(0, 1)"),
            p("codePageRanges", "(1252, 1250)"),
            p("isFixedPitch", "1"),
            p("subscriptYOffset", "75"),
        ];
        f.masters[0].custom_parameters = vec![p("strikeoutSize", "50")];
        f.masters[1].custom_parameters = vec![p("strikeoutSize", "90")];
        f.masters[0].vertical.underline_position = Some(-100.0);
        f.masters[1].vertical.underline_position = Some(-140.0);
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Medium", 550.0, None),
            instance("Bold", 700.0, None),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(r.warnings.is_empty(), "{:?}", r.warnings);
        let read = |style: &str| {
            let bytes =
                std::fs::read(&r.files.iter().find(|x| x.style == style).unwrap().path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let os2 = font.os2().unwrap();
            let post = font.post().unwrap();
            (
                os2.fs_type(),
                os2.panose_10().to_vec(),
                (os2.ul_unicode_range_1(), os2.ul_code_page_range_1()),
                post.is_fixed_pitch(),
                os2.y_subscript_y_offset(),
                os2.y_strikeout_size(),
                post.underline_position().to_i16(),
            )
        };
        let medium = read("Medium");
        assert_eq!(medium.0, 4, "Preview & Print is bit 2");
        assert_eq!(medium.1, [2, 11, 5, 2, 4, 5, 4, 2, 2, 4]);
        assert_eq!(
            medium.2,
            (0b11, Some(0b11)),
            "Basic Latin + Latin-1; 1252 + 1250"
        );
        assert_eq!(medium.3, 1);
        assert_eq!(medium.4, 75);
        // Numbers from the masters are interpolated halfway.
        assert_eq!((medium.5, medium.6), (70, -120));
        assert_eq!((read("Regular").5, read("Bold").5), (50, 90));

        // A PANOSE with the wrong length is reported and left out.
        f.info.custom_parameters[1].value = "(2, 11, 5)".into();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(
            r.warnings
                .iter()
                .any(|w| w.starts_with("panose: PANOSE needs 10")),
            "{:?}",
            r.warnings
        );
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        assert_ne!(font.os2().unwrap().panose_10()[1], 11);
    }

    /// SMO-169: an instance's own OS/2 and post parameters reach only its static
    /// font, over the master's and the font's; the variable font ignores them.
    #[test]
    fn instance_os2_parameters_reach_only_that_instance() {
        use kernest_core::CustomParameter;
        let p = |name: &str, value: &str| CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        let mut f = two_masters();
        f.info.custom_parameters = vec![p("fsType", "()")];
        f.masters[1].custom_parameters = vec![p("strikeoutSize", "90")];
        let mut bold = instance("Bold", 700.0, None);
        bold.custom_parameters = vec![
            p("fsType", "(2)"),
            p("panose", "(2, 11, 8, 2, 4, 5, 4, 2, 2, 4)"),
        ];
        f.instances = vec![instance("Regular", 400.0, None), bold];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(r.warnings.is_empty(), "{:?}", r.warnings);
        let read = |pick: &dyn Fn(&ExportedFile) -> bool| {
            let bytes = std::fs::read(&r.files.iter().find(|x| pick(x)).unwrap().path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let os2 = font.os2().unwrap();
            (
                os2.fs_type(),
                os2.panose_10().to_vec(),
                os2.y_strikeout_size(),
            )
        };
        let bold = read(&|x| x.style == "Bold" && x.kind == "static");
        assert_eq!(bold.0, 4, "the instance's Preview & Print");
        assert_eq!(bold.1, [2, 11, 8, 2, 4, 5, 4, 2, 2, 4]);
        assert_eq!(
            bold.2, 90,
            "the master's strikeout, which the instance doesn't set"
        );
        let regular = read(&|x| x.style == "Regular" && x.kind == "static");
        assert_eq!(regular.0, 0, "the font's installable fsType");
        assert_ne!(regular.1[2], 8);
        let variable = read(&|x| x.kind == "variable");
        assert_eq!(variable.0, 0, "variable fonts ignore instance values");
    }

    /// Handbook 3.5.6 (SMO-50): contextual anchors compile in static and variable
    /// fonts, with the anchor varying between masters.
    #[test]
    fn contextual_anchors_compile_in_static_and_variable_fonts() {
        use kernest_core::Anchor;
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        for (key, x) in [("m01", 140.0), (bold.as_str(), 170.0)] {
            let l = f.glyph_mut("H").unwrap().layer_mut(key).unwrap();
            l.anchors = vec![
                Anchor {
                    name: "top".into(),
                    x: 340.0,
                    y: 700.0,
                },
                Anchor {
                    name: "*top".into(),
                    x,
                    y: 760.0,
                },
            ];
            l.anchor_contexts.insert("*top".into(), "I *".into());
            let o = f.glyph_mut("O").unwrap().layer_mut(key).unwrap();
            o.anchors = vec![Anchor {
                name: "_top".into(),
                x: 300.0,
                y: 700.0,
            }];
        }
        // A suffixed variant with lookup flags, and `&` for a mark further on.
        for key in ["m01", bold.as_str()] {
            let l = f.glyph_mut("H").unwrap().layer_mut(key).unwrap();
            l.anchors.push(Anchor {
                name: "*top.reh".into(),
                x: 200.0,
                y: 700.0,
            });
            l.anchor_contexts.insert(
                "*top.reh".into(),
                "lookupflag IgnoreLigatures; * I &; lookupflag 0; I * &".into(),
            );
        }
        let code = kernest_core::contextual::feature_code(
            &f,
            &kernest_core::featuretokens::Context::DEFAULT,
        );
        assert!(code.contains("lookupflag IgnoreLigatures;"), "{code}");
        assert!(code.contains("mark @KernestCtx_top;"), "{code}");
        assert!(!code.contains("top_reh"), "{code}");
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(
            r.warnings.iter().all(|w| !w.starts_with("Contextual")),
            "{:?}",
            r.warnings
        );
        assert!(r.files.iter().any(|x| x.kind == "variable"));
        // A context naming a missing glyph is reported.
        f.glyph_mut("H")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .anchor_contexts
            .insert("*top".into(), "nope *".into());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(
            r.problems.is_empty(),
            "the rest still compiles: {:?}",
            r.problems
        );
        assert!(
            r.warnings
                .iter()
                .any(|w| w.contains("there is no glyph \"nope\"")),
            "{:?}",
            r.warnings
        );
    }

    #[test]
    fn otf_and_woff2() {
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::{GlyphId, Tag};
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(true, true, out.path());
        opts.otf = true;
        opts.woff2 = true;
        let r = export(&two_masters(), &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let find = |style: &str, format: &str| {
            let f = r
                .files
                .iter()
                .find(|x| x.style == style && x.format == format)
                .unwrap_or_else(|| panic!("no {style} {format}"));
            assert!(f.path.ends_with(format));
            std::fs::read(&f.path).unwrap()
        };
        // 2 statics × (ttf, otf, woff2) + variable × (ttf, otf, woff2)
        assert_eq!(r.files.len(), 9);

        // OTF: CFF outlines, same glyphs, widths and bounds as the TrueType font.
        let ttf_bytes = find("Bold", "ttf");
        let otf_bytes = find("Bold", "otf");
        let ttf = FontRef::new(&ttf_bytes).unwrap();
        let otf = FontRef::new(&otf_bytes).unwrap();
        assert_eq!(otf.table_directory().sfnt_version(), 0x4F54_544F, "OTTO");
        assert!(otf.table_data(Tag::new(b"glyf")).is_none());
        // CFF fonts carry no glyph names in `post`: version 3 (names are in the charset).
        let post = otf.table_data(Tag::new(b"post")).unwrap();
        assert_eq!(post.as_bytes()[..4], [0, 3, 0, 0]);
        assert_eq!(post.len(), 32);
        assert!(otf.gpos().is_ok(), "kerning is kept");
        let n = ttf.maxp().unwrap().num_glyphs();
        assert_eq!(otf.maxp().unwrap().num_glyphs(), n);
        let cff_data = otf.table_data(Tag::new(b"CFF ")).unwrap();
        let cff = CffFontRef::new(cff_data.as_bytes(), 0, None).unwrap();
        assert_eq!(cff.num_glyphs(), u32::from(n));
        let sub = cff.subfont(0, &[]).unwrap();
        let gid = ttf.cmap().unwrap().map_codepoint('H').unwrap();
        let width = cff.evaluate_width(&sub, gid, &[]).unwrap().unwrap();
        assert_eq!(width.to_f64(), 780.0, "Bold H");
        let b = cff.evaluate_extents(&sub, gid, &[]).unwrap().unwrap();
        let glyf = ttf.glyf().unwrap();
        let loca = ttf.loca(None).unwrap();
        let tg = loca.get_glyf(gid, &glyf).unwrap().unwrap();
        assert_eq!(
            (
                b.x_min.to_f64(),
                b.y_min.to_f64(),
                b.x_max.to_f64(),
                b.y_max.to_f64()
            ),
            (
                f64::from(tg.x_min()),
                f64::from(tg.y_min()),
                f64::from(tg.x_max()),
                f64::from(tg.y_max())
            ),
            "same outline bounds as the TrueType glyph"
        );
        let _ = GlyphId::NOTDEF;

        // WOFF2: header, and the compressed stream holds exactly the font's tables.
        let w = find("Bold", "woff2");
        assert_eq!(&w[..4], b"wOF2");
        assert_eq!(
            u32::from_be_bytes(w[8..12].try_into().unwrap()) as usize,
            w.len()
        );
        let num_tables = u16::from_be_bytes(w[12..14].try_into().unwrap()) as usize;
        let compressed_len = u32::from_be_bytes(w[20..24].try_into().unwrap()) as usize;
        assert_eq!(num_tables, ttf.table_directory().table_records().len());
        let dir_len = w.len() - 48 - compressed_len;
        let start = 48
            + (0..=3)
                .find(|pad| {
                    (dir_len - pad) > 0 && {
                        let d = dir_len - pad;
                        let mut out = Vec::new();
                        brotli::BrotliDecompress(&mut &w[48 + d..48 + d + compressed_len], &mut out)
                            .is_ok()
                    }
                })
                .map(|pad| dir_len - pad)
                .unwrap();
        let mut stream = Vec::new();
        brotli::BrotliDecompress(&mut &w[start..start + compressed_len], &mut stream).unwrap();
        let mut tables: Vec<_> = ttf
            .table_directory()
            .table_records()
            .iter()
            .map(|r| {
                (
                    r.tag(),
                    ttf.table_data(r.tag()).unwrap().as_bytes().to_vec(),
                )
            })
            .collect();
        tables.sort_by_key(|(t, _)| *t);
        // The WOFF2 directory places loca immediately after glyf, so the compressed
        // stream follows that order rather than pure tag order.
        if let Some(g) = tables.iter().position(|(t, _)| *t == Tag::new(b"glyf")) {
            if let Some(l) = tables.iter().position(|(t, _)| *t == Tag::new(b"loca")) {
                if l != g + 1 {
                    let loca = tables.remove(l);
                    tables.insert(g + 1, loca);
                }
            }
        }
        let expected: Vec<u8> = tables.into_iter().flat_map(|(_, d)| d).collect();
        assert_eq!(stream, expected);
        let vf = find("Variable", "woff2");
        assert_eq!(&vf[..4], b"wOF2");
    }

    #[test]
    fn overlaps_and_metrics_keys_on_export() {
        let mut f = sample_font();
        let m = f.masters[0].id.clone();
        // T is a crossbar and a stem that overlap; n's left sidebearing follows H.
        let t = f.glyph("T").unwrap().layer(&m).unwrap().shapes.len();
        assert_eq!(t, 2, "the sample T is two overlapping bars");
        f.glyph_mut("n")
            .unwrap()
            .layer_mut(&m)
            .unwrap()
            .metrics_keys
            .left = Some("=H".into());
        let h_lsb =
            kernest_core::geometry::sidebearings(&f, f.glyph("H").unwrap().layer(&m).unwrap())
                .unwrap()
                .0;
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.remove_overlaps = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let glyf = font.glyf().unwrap();
        let loca = font.loca(None).unwrap();
        let cmap = font.cmap().unwrap();
        let contours = |c: char| {
            let gid = cmap.map_codepoint(c).unwrap();
            match loca.get_glyf(gid, &glyf).unwrap().unwrap() {
                write_fonts::read::tables::glyf::Glyph::Simple(s) => s.number_of_contours(),
                _ => panic!("expected a simple glyph"),
            }
        };
        assert_eq!(contours('T'), 1, "the bars were merged");
        assert_eq!(contours('H'), 1, "H's bars were merged too");
        let gid = cmap.map_codepoint('n').unwrap();
        let g = loca.get_glyf(gid, &glyf).unwrap().unwrap();
        assert_eq!(
            f64::from(g.x_min()),
            h_lsb.round(),
            "n's left sidebearing follows H"
        );
        // Without the option, T keeps both contours.
        let out2 = tempfile::tempdir().unwrap();
        let r2 = export(&f, &ExportOptions::ttf(false, true, out2.path())).unwrap();
        let b2 = std::fs::read(&r2.files[0].path).unwrap();
        let f2 = FontRef::new(&b2).unwrap();
        let gid = f2.cmap().unwrap().map_codepoint('T').unwrap();
        let g2 = f2
            .loca(None)
            .unwrap()
            .get_glyf(gid, &f2.glyf().unwrap())
            .unwrap()
            .unwrap();
        assert_eq!(g2.number_of_contours(), 2);
    }

    #[test]
    fn os2_weight_and_width_class() {
        let os2_weight = |bytes: &[u8]| {
            FontRef::new(bytes)
                .unwrap()
                .os2()
                .unwrap()
                .us_weight_class()
        };
        // With a weight axis: the location.
        let mut f = two_masters();
        f.instances.push(Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: "Medium".into(),
            location: BTreeMap::from([("wght".into(), 550.0)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        });
        f.instances.push(Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: "Bold".into(),
            location: BTreeMap::from([("wght".into(), 700.0)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        });
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let read = |style: &str| {
            std::fs::read(&r.files.iter().find(|x| x.style == style).unwrap().path).unwrap()
        };
        assert_eq!(os2_weight(&read("Medium")), 550);
        assert_eq!(os2_weight(&read("Bold")), 700);
        // Without one: the style name.
        let mut g = sample_font();
        g.masters[0].name = "Semi Bold".into();
        let out2 = tempfile::tempdir().unwrap();
        let r2 = export(&g, &ExportOptions::ttf(false, true, out2.path())).unwrap();
        assert_eq!(os2_weight(&std::fs::read(&r2.files[0].path).unwrap()), 600);
        // Width classes from a wdth axis.
        let mut h = sample_font();
        h.axes.push(Axis {
            name: "Width".into(),
            tag: "wdth".into(),
            min: 75.0,
            default: 100.0,
            max: 100.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        });
        let loc = BTreeMap::from([("wdth".to_string(), 75.0)]);
        assert_eq!(ufo::width_class(&h, &loc), Some(3));
        assert_eq!(ufo::width_class(&h, &BTreeMap::new()), Some(5));
    }

    /// A Windows name record's string for a language.
    fn name_in(bytes: &[u8], lang: u16, id: u16) -> Option<String> {
        let f = FontRef::new(bytes).unwrap();
        let name = f.name().unwrap();
        name.name_record()
            .iter()
            .find(|r| {
                r.platform_id() == 3
                    && r.language_id() == lang
                    && u16::from_be_bytes(r.name_id().to_be_bytes()) == id
            })
            .map(|r| r.string(name.string_data()).unwrap().to_string())
    }

    fn instance(name: &str, wght: f64, family: Option<&str>) -> Instance {
        Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: name.into(),
            location: BTreeMap::from([("wght".into(), wght)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: family.map(String::from),
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        }
    }

    #[test]
    fn the_family_name_in_other_languages_reaches_static_and_variable_fonts() {
        // SMO-492: the font's own translations, except where an instance is
        // another family.
        let mut f = two_masters();
        let family = f.info.family_name.clone();
        let other = format!("{family} Deca");
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Regular", 400.0, Some(&other)),
        ];
        f.info
            .localized_family_names
            .insert("DEU".into(), "Zehn".into());
        // A language with no name yet writes nothing.
        f.info
            .localized_family_names
            .insert("FRA".into(), "".into());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let mut german = 0;
        for file in r.files.iter() {
            let bytes = std::fs::read(&file.path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let name = font.name().unwrap();
            let found = name.name_record().iter().any(|r| {
                r.language_id() == 0x0407
                    && r.string(name.string_data())
                        .is_ok_and(|s| s.to_string().starts_with("Zehn"))
            });
            let deca = name_at(&bytes, 1, 3).is_some_and(|n| n.starts_with(&other));
            assert_eq!(found, !deca, "{}", file.path);
            german += usize::from(found);
            assert!(name.name_record().iter().all(|r| r.language_id() != 0x040C));
        }
        assert!(german >= 2, "the static and the variable font");
    }

    #[test]
    fn instances_export_under_their_own_family() {
        let mut f = two_masters();
        let fam = f.info.family_name.clone();
        let deca = format!("{fam} Deca");
        let text = format!("{fam} Text");
        f.instances = vec![
            instance("Regular", 400.0, None),
            instance("Bold", 700.0, None),
            instance("Bold", 700.0, Some(&deca)),
            instance("Light", 400.0, Some(&text)),
        ];
        f.instances[2]
            .localized_family_names
            .insert("DEU".into(), "Zehn".into());
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let stem = file_stem(&fam);
        let mut files: Vec<String> = r
            .files
            .iter()
            .map(|x| {
                Path::new(&x.path)
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        files.sort();
        let mut want: Vec<String> = [
            format!("{stem}-Regular"),
            format!("{stem}-Bold"),
            format!("{stem}Deca-Bold"),
            format!("{stem}Text-Light"),
        ]
        .iter()
        .flat_map(|s| [format!("{s}.ttf"), format!("{s}.otf")])
        .collect();
        want.sort();
        assert_eq!(files, want);
        // Every file the report lists is on disk.
        assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 8);

        let read = |file: String| std::fs::read(out.path().join(file)).unwrap();
        let deca_bold = read(format!("{stem}Deca-Bold.ttf"));
        assert_eq!(
            name_in(&deca_bold, 0x0409, 1).as_deref(),
            Some(deca.as_str())
        );
        assert_eq!(name_in(&deca_bold, 0x0409, 2).as_deref(), Some("Bold"));
        assert_eq!(name_in(&deca_bold, 0x0409, 4), Some(format!("{deca} Bold")));
        // The German family name, under the German Windows language ID.
        assert_eq!(name_in(&deca_bold, 0x0407, 1).as_deref(), Some("Zehn"));
        assert_eq!(name_in(&deca_bold, 0x0407, 4).as_deref(), Some("Zehn Bold"));
        // Not a RIBBI style: the typographic family is the instance's family.
        let light = read(format!("{stem}Text-Light.otf"));
        assert_eq!(name_in(&light, 0x0409, 16).as_deref(), Some(text.as_str()));
        assert_eq!(name_in(&light, 0x0409, 17).as_deref(), Some("Light"));
        // An instance without a family of its own is unchanged.
        let bold = read(format!("{stem}-Bold.ttf"));
        assert_eq!(name_in(&bold, 0x0409, 1).as_deref(), Some(fam.as_str()));
    }

    #[test]
    fn clashing_file_names_stop_the_export() {
        let mut f = two_masters();
        let fam = f.info.family_name.clone();
        // Same family, names differing only in case: one file on Windows.
        f.instances = vec![
            instance("Bold", 700.0, None),
            instance("bold", 650.0, Some(&fam)),
        ];
        let out = tempfile::tempdir().unwrap();
        let err = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap_err();
        assert!(err.contains("'Bold' and 'bold'"), "{err}");
        assert!(
            err.contains(&format!("{}-Bold.ttf", file_stem(&fam))),
            "{err}"
        );
        assert_eq!(std::fs::read_dir(out.path()).unwrap().count(), 0);
        // Different families don't clash.
        f.instances[1].family_name = Some(format!("{fam} Deca"));
        assert!(export(&f, &ExportOptions::ttf(false, true, out.path())).is_ok());
    }

    fn name_strings(bytes: &[u8]) -> BTreeMap<u16, String> {
        let f = FontRef::new(bytes).unwrap();
        let name = f.name().unwrap();
        let mut out = BTreeMap::new();
        for rec in name.name_record() {
            let s = rec
                .string(name.string_data())
                .map(|s| s.to_string())
                .unwrap_or_default();
            out.entry(u16::from_be_bytes(rec.name_id().to_be_bytes()))
                .or_insert(s);
        }
        out
    }

    /// A name record's text by name ID and platform (Windows: 3, Mac: 1).
    fn name_at(bytes: &[u8], id: u16, platform: u16) -> Option<String> {
        let f = FontRef::new(bytes).unwrap();
        let name = f.name().unwrap();
        name.name_record()
            .iter()
            .find(|r| {
                u16::from_be_bytes(r.name_id().to_be_bytes()) == id && r.platform_id() == platform
            })
            .and_then(|r| r.string(name.string_data()).ok().map(|s| s.to_string()))
    }

    #[test]
    fn instance_naming_parameters_reach_names_and_file_names() {
        let mut f = two_masters();
        let inst = |name: &str, wght: f64| Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: name.into(),
            location: BTreeMap::from([("wght".into(), wght)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            family_name: None,
            localized_family_names: BTreeMap::new(),
            disabled_masters: Vec::new(),
            custom_parameters: Vec::new(),
        };
        let mut bold = inst("Bold", 700.0);
        bold.names = kernest_core::NameOverrides {
            postscript_font_name: Some("MyPS-Bold".into()),
            full_name: Some("My Full Bold".into()),
            compatible_full_name: Some("Compat Bold".into()),
            style_map_family_name: Some("Style Map".into()),
            file_name: Some("My:File?".into()),
            records: vec![
                kernest_core::NameRecord::parse("0; © 2026 Me").unwrap(),
                kernest_core::NameRecord::parse("9 1; Mac Designer").unwrap(),
            ],
            elidable_stat_axes: Vec::new(),
            style_name_stat_axis: None,
        };
        f.instances = vec![inst("Regular", 400.0), bold];
        // A font-wide entry; the instance's nameID 0 wins over it.
        f.info
            .custom_parameters
            .push(kernest_core::CustomParameter {
                name: "Name Table Entry".into(),
                value: "0; Font-wide copyright".into(),
                disabled: false,
            });
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let file = |name: &str| out.path().join(name);
        // fileName, with the characters Windows forbids replaced.
        for ext in ["ttf", "otf"] {
            let bytes = std::fs::read(file(&format!("My_File_.{ext}"))).unwrap_or_else(|e| {
                panic!(
                    "{ext}: {e}; files: {:?}",
                    r.files.iter().map(|f| &f.path).collect::<Vec<_>>()
                )
            });
            assert_eq!(name_at(&bytes, 0, 3).as_deref(), Some("© 2026 Me"), "{ext}");
            assert_eq!(name_at(&bytes, 1, 3).as_deref(), Some("Style Map"), "{ext}");
            assert_eq!(
                name_at(&bytes, 4, 3).as_deref(),
                Some("My Full Bold"),
                "{ext}"
            );
            assert_eq!(name_at(&bytes, 6, 3).as_deref(), Some("MyPS-Bold"), "{ext}");
            assert_eq!(
                name_at(&bytes, 18, 3).as_deref(),
                Some("Compat Bold"),
                "{ext}"
            );
            assert_eq!(
                name_at(&bytes, 9, 1).as_deref(),
                Some("Mac Designer"),
                "{ext}"
            );
        }
        // The OTF's CFF table carries the same PostScript name.
        let otf = std::fs::read(file("My_File_.otf")).unwrap();
        let cff = FontRef::new(&otf).unwrap().cff().unwrap();
        assert_eq!(
            cff.name(0)
                .map(|n| String::from_utf8_lossy(n).to_string())
                .as_deref(),
            Some("MyPS-Bold")
        );
        // The other instance keeps the derived names and the font-wide entry.
        let regular = r
            .files
            .iter()
            .find(|x| x.path.ends_with("-Regular.ttf"))
            .map(|x| std::fs::read(&x.path).unwrap())
            .expect("a Regular TTF");
        assert_eq!(
            name_at(&regular, 0, 3).as_deref(),
            Some("Font-wide copyright")
        );
        assert_ne!(name_at(&regular, 6, 3).as_deref(), Some("MyPS-Bold"));
    }

    #[test]
    fn variable_font_family_name_and_entries() {
        let mut f = two_masters();
        f.variable_fonts = vec![kernest_core::VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            name: "Variable".into(),
            file_name: "MyVF".into(),
            family_name: Some("Test Variable".into()),
            name_records: vec![kernest_core::NameRecord::parse("0; VF copyright").unwrap()],
            axes: Vec::new(),
            glyphs: Vec::new(),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        }];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(out.path().join("MyVF.ttf")).unwrap();
        assert_eq!(name_at(&bytes, 1, 3).as_deref(), Some("Test Variable"));
        assert_eq!(name_at(&bytes, 0, 3).as_deref(), Some("VF copyright"));
        assert!(name_at(&bytes, 16, 3).is_none_or(|n| n == "Test Variable"));
    }

    #[test]
    fn variable_fonts_export_their_own_feature_code() {
        // SMO-23: a variable font setting with Remove Features; the default variable
        // font isn't built when settings exist, so a second setting keeps every feature.
        let mut f = two_masters();
        // a.ss01 drawn like a, in both masters.
        let mut alt = f.glyph("a").expect("two_masters has an a").clone();
        alt.name = "a.ss01".into();
        alt.unicodes.clear();
        f.glyphs.push(alt);
        f.feature_settings.automatic = ["ss01".to_string()].into();
        let setting = |name: &str, feature_parameters| kernest_core::VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters,
            name: name.into(),
            file_name: name.into(),
            family_name: None,
            name_records: Vec::new(),
            axes: Vec::new(),
            glyphs: Vec::new(),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        };
        f.variable_fonts = vec![
            setting("Full", Vec::new()),
            setting(
                "Plain",
                vec![kernest_core::CustomParameter {
                    name: "Remove Features".into(),
                    value: "ss01".into(),
                    disabled: false,
                }],
            ),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let full = std::fs::read(out.path().join("Full.ttf")).unwrap();
        let plain = std::fs::read(out.path().join("Plain.ttf")).unwrap();
        assert!(gsub_tags(&full).contains(&"ss01".to_string()));
        assert!(!gsub_tags(&plain).contains(&"ss01".to_string()));
    }

    #[test]
    fn safe_file_names() {
        assert_eq!(safe_file_name("My:Font?").as_deref(), Some("My_Font_"));
        assert_eq!(
            safe_file_name("  Font Bold. ").as_deref(),
            Some("Font Bold")
        );
        assert_eq!(safe_file_name("con").as_deref(), Some("_con"));
        assert_eq!(safe_file_name("COM1.x").as_deref(), Some("_COM1.x"));
        assert_eq!(safe_file_name(" ... "), None);
    }

    #[test]
    fn naming_fields_reach_the_name_table() {
        let mut f = sample_font();
        f.info.copyright = Some("(c) 2026 Ada".into());
        f.info.designer = Some("Ada Lovelace".into());
        f.info.designer_url = Some("https://ada.example".into());
        f.info.manufacturer = Some("Analytical Foundry".into());
        f.info.manufacturer_url = Some("https://foundry.example".into());
        f.info.license = Some("SIL Open Font License 1.1".into());
        f.info.license_url = Some("https://scripts.sil.org/OFL".into());
        f.info.description = Some("A face for testing names".into());
        f.info.trademark = Some("Analytical is a trademark".into());
        f.info.sample_text = Some("Hamburgefonstiv".into());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let names = name_strings(&std::fs::read(&r.files[0].path).unwrap());
        for (id, expected) in [
            (0, "(c) 2026 Ada"),
            (7, "Analytical is a trademark"),
            (8, "Analytical Foundry"),
            (9, "Ada Lovelace"),
            (10, "A face for testing names"),
            (11, "https://foundry.example"),
            (12, "https://ada.example"),
            (13, "SIL Open Font License 1.1"),
            (14, "https://scripts.sil.org/OFL"),
            (19, "Hamburgefonstiv"),
        ] {
            assert_eq!(
                names.get(&id).map(String::as_str),
                Some(expected),
                "name id {id}"
            );
        }
    }

    #[test]
    fn instance_class_overrides_and_style_map() {
        let mut f = two_masters();
        f.instances.push(Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: "Medium".into(),
            location: BTreeMap::from([("wght".into(), 550.0)]),
            export: true,
            weight_class: Some(560),
            width_class: Some(4),
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        });
        f.instances.push(Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: "Bold".into(),
            location: BTreeMap::from([("wght".into(), 700.0)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: Some(kernest_core::StyleLink {
                bold: true,
                italic: false,
                base: "Regular".into(),
            }),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        });
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let read = |style: &str| {
            std::fs::read(&r.files.iter().find(|x| x.style == style).unwrap().path).unwrap()
        };
        let medium_bytes = read("Medium");
        let medium = FontRef::new(&medium_bytes).unwrap();
        assert_eq!(medium.os2().unwrap().us_weight_class(), 560);
        assert_eq!(medium.os2().unwrap().us_width_class(), 4);
        let bold = read("Bold");
        let names = name_strings(&bold);
        let family = f.info.family_name.clone();
        assert_eq!(names.get(&1).map(String::as_str), Some(family.as_str()));
        assert_eq!(names.get(&2).map(String::as_str), Some("Bold"));
        // fontc omits 16/17 when they would repeat 1/2; when present they must agree.
        if let Some(n16) = names.get(&16) {
            assert_eq!(n16, &family);
        }
        if let Some(n17) = names.get(&17) {
            assert_eq!(n17, "Bold");
        }
        // Linking to a non-Regular base groups the styles under that base's family.
        f.instances[1].style_link = Some(kernest_core::StyleLink {
            bold: true,
            italic: false,
            base: "Book".into(),
        });
        let out2 = tempfile::tempdir().unwrap();
        let r2 = export(&f, &ExportOptions::ttf(false, true, out2.path())).unwrap();
        let bold2 =
            std::fs::read(&r2.files.iter().find(|x| x.style == "Bold").unwrap().path).unwrap();
        let names2 = name_strings(&bold2);
        assert_eq!(
            names2.get(&1).map(String::as_str),
            Some(format!("{family} Book").as_str())
        );
        assert_eq!(names2.get(&2).map(String::as_str), Some("Bold"));
    }

    fn feature_font() -> Font {
        let mut f = Font::new("Feat", [0x61, 0x66, 0x69]);
        let mid = f.masters[0].id.clone();
        for n in ["a.ss01", "a.alt", "f_i"] {
            let mut g = kernest_core::Glyph::new(n, vec![]);
            g.layers.push(Layer::new(&mid, 600.0));
            f.glyphs.push(g);
        }
        f
    }

    fn gsub_tags(bytes: &[u8]) -> Vec<String> {
        let f = FontRef::new(bytes).unwrap();
        // A font with no substitutions has no GSUB table.
        let Ok(gsub) = f.gsub() else {
            return Vec::new();
        };
        let mut tags: Vec<String> = gsub
            .feature_list()
            .unwrap()
            .feature_records()
            .iter()
            .map(|r| String::from_utf8_lossy(&r.feature_tag().to_be_bytes()).into_owned())
            .collect();
        tags.sort();
        tags.dedup();
        tags
    }

    /// Shapes `text` with HarfBuzz's rules (rustybuzz) and returns the glyph names.
    fn shape(bytes: &[u8], text: &str, script: &[u8; 4], vertical: bool) -> Vec<String> {
        let face = rustybuzz::Face::from_slice(bytes, 0).unwrap();
        let mut buf = rustybuzz::UnicodeBuffer::new();
        buf.push_str(text);
        buf.set_script(
            rustybuzz::Script::from_iso15924_tag(rustybuzz::ttf_parser::Tag::from_bytes(script))
                .unwrap(),
        );
        if vertical {
            buf.set_direction(rustybuzz::Direction::TopToBottom);
        }
        let out = rustybuzz::shape(&face, &[], buf);
        out.glyph_infos()
            .iter()
            .map(|g| {
                face.glyph_name(rustybuzz::ttf_parser::GlyphId(g.glyph_id as u16))
                    .unwrap_or("?")
                    .to_string()
            })
            .collect()
    }

    fn named_glyphs(f: &mut Font, glyphs: &[(&str, Option<u32>)]) {
        let mid = f.masters[0].id.clone();
        for (name, cp) in glyphs {
            let cps = cp.map(kernest_core::model::Codepoint).into_iter().collect();
            let mut g = kernest_core::Glyph::new(*name, cps);
            g.layers.push(Layer::new(&mid, 600.0));
            f.glyphs.push(g);
        }
    }

    /// SMO-22: generated Indic features shape a Devanagari conjunct, reph and half
    /// form the way HarfBuzz does, under the dev2 script.
    #[test]
    fn devanagari_features_shape_conjuncts() {
        let mut f = Font::new("Deva", std::iter::empty());
        named_glyphs(
            &mut f,
            &[
                ("ka-deva", Some(0x0915)),
                ("ssa-deva", Some(0x0937)),
                ("ra-deva", Some(0x0930)),
                ("ta-deva", Some(0x0924)),
                ("halant-deva", Some(0x094D)),
                ("k_ssa-deva", None),
                ("reph-deva", None),
                ("k-deva", None),
            ],
        );
        kernest_core::features::update(&mut f);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        // ka + virama + ssa → the akhand ligature.
        assert_eq!(
            shape(&bytes, "\u{915}\u{94D}\u{937}", b"Deva", false),
            ["k_ssa-deva"]
        );
        // ra + virama + ta → ta with a reph (drawn after it).
        assert_eq!(
            shape(&bytes, "\u{930}\u{94D}\u{924}", b"Deva", false),
            ["ta-deva", "reph-deva"]
        );
        // ka + virama + ta → half ka, then ta.
        assert_eq!(
            shape(&bytes, "\u{915}\u{94D}\u{924}", b"Deva", false),
            ["k-deva", "ta-deva"]
        );
    }

    /// SMO-22: `.vert` alternates replace their base in vertical text.
    #[test]
    fn vert_alternates_shape_in_vertical_text() {
        let mut f = Font::new("Vert", std::iter::empty());
        named_glyphs(
            &mut f,
            &[("parenleft", Some(0x28)), ("parenleft.vert", None)],
        );
        kernest_core::features::update(&mut f);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        assert_eq!(shape(&bytes, "(", b"Latn", true), ["parenleft.vert"]);
        assert_eq!(shape(&bytes, "(", b"Latn", false), ["parenleft"]);
    }

    /// SMO-22: a `.loclJAN` alternate of a Han glyph is used for Japanese text only,
    /// and the Turkish dotted i still works beside it.
    #[test]
    fn cjk_locl_alternates_shape_by_language() {
        let mut f = Font::new("Locl", std::iter::empty());
        named_glyphs(
            &mut f,
            &[
                ("uni9AA8", Some(0x9AA8)),
                ("uni9AA8.loclJAN", None),
                ("i", Some(0x69)),
                ("idotaccent", None),
                // No OpenType script: written under `script DFLT`.
                ("dollar", Some(0x24)),
                ("dollar.loclJAN", None),
            ],
        );
        kernest_core::features::update(&mut f);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let face = rustybuzz::Face::from_slice(&bytes, 0).unwrap();
        let run = |text: &str, script: &[u8; 4], lang: &str| -> String {
            let mut buf = rustybuzz::UnicodeBuffer::new();
            buf.push_str(text);
            buf.set_script(
                rustybuzz::Script::from_iso15924_tag(rustybuzz::ttf_parser::Tag::from_bytes(
                    script,
                ))
                .unwrap(),
            );
            buf.set_language(lang.parse().unwrap());
            let out = rustybuzz::shape(&face, &[], buf);
            let gid = out.glyph_infos()[0].glyph_id as u16;
            face.glyph_name(rustybuzz::ttf_parser::GlyphId(gid))
                .unwrap()
                .to_string()
        };
        assert_eq!(run("\u{9AA8}", b"Hani", "ja"), "uni9AA8.loclJAN");
        assert_eq!(run("\u{9AA8}", b"Hani", "zh"), "uni9AA8");
        assert_eq!(run("i", b"Latn", "tr"), "idotaccent");
        assert_eq!(run("$", b"Zyyy", "ja"), "dollar.loclJAN");
    }

    #[test]
    fn generated_features_compile_into_gsub() {
        let mut f = feature_font();
        f.feature_settings.automatic = kernest_core::features::available(&f);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let tags = gsub_tags(&std::fs::read(&r.files[0].path).unwrap());
        for t in ["ss01", "liga", "salt", "aalt"] {
            assert!(tags.contains(&t.to_string()), "{tags:?}");
        }
    }

    /// The glyphs each GSUB feature substitutes one-for-one (single substitutions),
    /// by feature tag, as names from the post table.
    fn single_subst_inputs(bytes: &[u8]) -> BTreeMap<String, BTreeSet<String>> {
        use write_fonts::read::tables::gsub::{SingleSubst, SubstitutionSubtables};
        let f = FontRef::new(bytes).unwrap();
        let gsub = f.gsub().unwrap();
        let post = f.post().unwrap();
        let fl = gsub.feature_list().unwrap();
        let lookups = gsub.lookup_list().unwrap();
        let mut out: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for rec in fl.feature_records() {
            let tag = String::from_utf8_lossy(&rec.feature_tag().to_be_bytes()).into_owned();
            let feat = rec.feature(fl.offset_data()).unwrap();
            for idx in feat.lookup_list_indices() {
                let lookup = lookups.lookups().get(idx.get() as usize).unwrap();
                let SubstitutionSubtables::Single(subs) = lookup.subtables().unwrap() else {
                    continue;
                };
                for sub in subs.iter() {
                    let cov = match sub.unwrap() {
                        SingleSubst::Format1(t) => t.coverage().unwrap(),
                        SingleSubst::Format2(t) => t.coverage().unwrap(),
                        _ => continue,
                    };
                    for gid in cov.iter() {
                        let gid = write_fonts::types::GlyphId16::new(gid.to_u32() as u16);
                        let name = post.glyph_name(gid).unwrap_or("?").to_string();
                        out.entry(tag.clone()).or_default().insert(name);
                    }
                }
            }
        }
        out
    }

    /// A glyph's advance, point count and contour count in a TrueType file, by name
    /// or (with `cp`) by the glyph the code point maps to.
    fn glyph_stats(bytes: &[u8], name: &str, cp: Option<u32>) -> Option<(u16, usize, i16)> {
        use write_fonts::read::tables::glyf::Glyph as G;
        let f = FontRef::new(bytes).unwrap();
        let gid = match cp {
            Some(cp) => f.cmap().unwrap().map_codepoint(cp)?,
            None => {
                let post = f.post().unwrap();
                let n = f.maxp().unwrap().num_glyphs();
                (0..n)
                    .find(|i| post.glyph_name(write_fonts::types::GlyphId16::new(*i)) == Some(name))
                    .map(|i| write_fonts::types::GlyphId::new(i as u32))?
            }
        };
        let advance = f.hmtx().unwrap().advance(gid).unwrap_or(0);
        let glyf = f.glyf().unwrap();
        let (points, contours) = match f.loca(None).unwrap().get_glyf(gid, &glyf).unwrap() {
            Some(G::Simple(s)) => (s.num_points(), s.number_of_contours()),
            _ => (0, 0),
        };
        Some((advance, points, contours))
    }

    #[test]
    fn instances_process_their_glyphs() {
        // SMO-28: one instance per parameter, compared with a plain one.
        let mut f = sample_font();
        let mid = f.masters[0].id.clone();
        // H.ss01 is drawn like O but 777 wide, so the swap shows in hmtx.
        let mut alt = f.glyph("O").unwrap().clone();
        alt.name = "H.ss01".into();
        alt.unicodes.clear();
        for l in &mut alt.layers {
            l.width = 777.0;
        }
        f.glyphs.push(alt);
        // Two overlapping squares.
        let mut sq = kernest_core::Glyph::new("squares", vec![]);
        let mut l = Layer::new(&mid, 600.0);
        for x in [100.0, 200.0] {
            l.shapes.push(Shape::Path(kernest_core::Path {
                name: String::new(),
                closed: true,
                nodes: [(x, 0.0), (x, 200.0), (x + 200.0, 200.0), (x + 200.0, 0.0)]
                    .iter()
                    .map(|&(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                    .collect(),
                locked: false,
                stroke: None,
                mask: false,
            }));
        }
        sq.layers.push(l);
        f.glyphs.push(sq);
        f.features = "feature ss01 {\n  sub H by H.ss01;\n} ss01;\n".into();
        let inst =
            |name: &str, rename: Vec<[String; 2]>, remove: Vec<String>, processing| Instance {
                name_properties: Vec::new(),
                autohint: true,
                name: name.into(),
                location: Default::default(),
                export: true,
                weight_class: None,
                width_class: None,
                style_link: None,
                rename_glyphs: rename,
                remove_glyphs: remove,
                family_name: None,
                localized_family_names: Default::default(),
                feature_parameters: Vec::new(),
                processing,
                disabled_masters: Vec::new(),
                names: Default::default(),
                custom_parameters: Vec::new(),
            };
        let none = kernest_core::GlyphProcessing::default;
        f.instances = vec![
            inst("Plain", vec![], vec![], none()),
            inst("NoAlts", vec![], vec!["*.ss01".into()], none()),
            inst(
                "Swapped",
                vec![["H".into(), "H.ss01".into()]],
                vec![],
                none(),
            ),
            inst(
                "Rounded",
                vec![],
                vec![],
                kernest_core::GlyphProcessing {
                    filters: vec!["RoundCorner;20;include:H".into(), "Nope;1".into()],
                    ..Default::default()
                },
            ),
            inst(
                "Overlaps",
                vec![],
                vec![],
                kernest_core::GlyphProcessing {
                    keep_overlaps: true,
                    ..Default::default()
                },
            ),
        ];
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.remove_overlaps = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(
            r.warnings
                .iter()
                .any(|w| w.starts_with("Rounded: Filter: There is no filter named Nope")),
            "{:?}",
            r.warnings
        );
        let file = |style: &str| {
            let p = r
                .files
                .iter()
                .find(|x| x.path.ends_with(&format!("-{style}.ttf")))
                .unwrap_or_else(|| panic!("{style} in {:?}", r.files));
            std::fs::read(&p.path).unwrap()
        };
        let (plain, no_alts, swapped, rounded, overlaps) = (
            file("Plain"),
            file("NoAlts"),
            file("Swapped"),
            file("Rounded"),
            file("Overlaps"),
        );
        // Remove Glyphs *.ss01: the glyph and the hand-written ss01 feature are gone.
        assert!(glyph_stats(&plain, "H.ss01", None).is_some());
        assert!(glyph_stats(&no_alts, "H.ss01", None).is_none());
        assert!(gsub_tags(&plain).contains(&"ss01".to_string()));
        assert!(!gsub_tags(&no_alts).contains(&"ss01".to_string()));
        // Rename Glyphs H=H.ss01: U+0048 shows the former H.ss01.
        assert_ne!(glyph_stats(&plain, "", Some(0x48)).unwrap().0, 777);
        assert_eq!(glyph_stats(&swapped, "", Some(0x48)).unwrap().0, 777);
        // Filter RoundCorner;20 on H only.
        let (p, r_) = (
            glyph_stats(&plain, "", Some(0x48)).unwrap(),
            glyph_stats(&rounded, "", Some(0x48)).unwrap(),
        );
        assert!(r_.1 > p.1, "rounded corners add points: {p:?} {r_:?}");
        assert_eq!(
            glyph_stats(&rounded, "", Some(0x4F)),
            glyph_stats(&plain, "", Some(0x4F)),
            "O isn't included"
        );
        // Remove Overlap off: the squares stay two contours.
        assert_eq!(glyph_stats(&plain, "squares", None).unwrap().2, 1);
        assert_eq!(glyph_stats(&overlaps, "squares", None).unwrap().2, 2);
    }

    #[test]
    fn variable_fonts_decompose_and_keep_by_pattern() {
        // SMO-28: Decompose Components in Variable Font, and Keep Glyphs with a wildcard.
        let mut f = two_masters();
        let ids: Vec<String> = f.masters.iter().map(|m| m.id.clone()).collect();
        let mut comp = kernest_core::Glyph::new("Hcomp", vec![]);
        for id in &ids {
            let mut l = Layer::new(id, 680.0);
            l.shapes.push(Shape::Component {
                base: "H".into(),
                transform: kernest_core::IDENTITY,
                smart: Default::default(),
                align: Default::default(),
                anchor: None,
                locked: false,
            });
            comp.layers.push(l);
        }
        f.glyphs.push(comp);
        let setting =
            |name: &str, glyphs: Vec<String>, decompose| kernest_core::VariableFontSetting {
                axis_mappings: Default::default(),
                origin: None,
                export_stat: true,
                feature_parameters: Vec::new(),
                processing: kernest_core::GlyphProcessing {
                    decompose_components: decompose,
                    ..Default::default()
                },
                name: name.into(),
                file_name: name.into(),
                family_name: None,
                name_records: Vec::new(),
                axes: Vec::new(),
                glyphs,
                rename_glyphs: Vec::new(),
                remove_glyphs: Vec::new(),
                disabled_masters: Vec::new(),
            };
        f.variable_fonts = vec![
            setting("Composite", vec![], false),
            setting("Flat", vec!["H*".into()], true),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let composite = std::fs::read(out.path().join("Composite.ttf")).unwrap();
        let flat = std::fs::read(out.path().join("Flat.ttf")).unwrap();
        // A composite glyph has no simple outline of its own (0 contours here).
        assert_eq!(glyph_stats(&composite, "Hcomp", None).unwrap().2, 0);
        assert!(glyph_stats(&flat, "Hcomp", None).unwrap().2 > 0);
        // H* keeps H and Hcomp; O is left out.
        assert!(glyph_stats(&composite, "O", None).is_some());
        assert!(glyph_stats(&flat, "O", None).is_none());
        assert!(glyph_stats(&flat, "H", None).is_some());
    }

    #[test]
    fn instances_export_their_own_feature_code() {
        // SMO-23: two instances; Display removes liga, swaps a class and replaces salt.
        let mut f = Font::new("Feat", [0x61, 0x62, 0x66, 0x69]);
        let mid = f.masters[0].id.clone();
        for n in ["a.alt", "b.alt", "f_i"] {
            let mut g = kernest_core::Glyph::new(n, vec![]);
            g.layers.push(Layer::new(&mid, 600.0));
            f.glyphs.push(g);
        }
        // liga is generated from f_i; the class and salt are hand-written.
        f.feature_settings.automatic = ["liga".to_string()].into();
        f.features = "@Alts = [ a ];\nfeature ss02 {\n  sub @Alts by a.alt;\n} ss02;\nfeature salt {\n  sub b by b.alt;\n} salt;\n".into();
        let param = |name: &str, value: &str| kernest_core::CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        let inst = |name: &str, feature_parameters| Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            name: name.into(),
            location: Default::default(),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            feature_parameters,
            disabled_masters: Vec::new(),
            names: Default::default(),
            custom_parameters: Vec::new(),
        };
        f.instances = vec![
            inst("Regular", Vec::new()),
            inst(
                "Display",
                vec![
                    param("Remove Features", "liga, dlig"),
                    param("Replace Class", "Alts; b"),
                    param("Replace Feature", "salt;\nsub a by a.alt;"),
                ],
            ),
        ];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        // dlig isn't in the code: a warning, and the export still succeeds.
        assert!(
            r.warnings
                .iter()
                .any(|w| w.starts_with("Display:") && w.contains("no dlig feature")),
            "{:?}",
            r.warnings
        );
        let file = |stem: &str| {
            let p = r
                .files
                .iter()
                .find(|x| x.path.ends_with(&format!("{stem}.ttf")))
                .unwrap_or_else(|| panic!("{stem} in {:?}", r.files));
            std::fs::read(&p.path).unwrap()
        };
        let regular = file("Feat-Regular");
        let display = file("Feat-Display");
        assert!(gsub_tags(&regular).contains(&"liga".to_string()));
        assert!(!gsub_tags(&display).contains(&"liga".to_string()));
        let (reg, disp) = (single_subst_inputs(&regular), single_subst_inputs(&display));
        let names = |m: &BTreeMap<String, BTreeSet<String>>, t: &str| -> Vec<String> {
            m.get(t)
                .map(|s| s.iter().cloned().collect())
                .unwrap_or_default()
        };
        // The class: a in Regular, b in Display.
        assert_eq!(names(&reg, "ss02"), ["a"]);
        assert_eq!(names(&disp, "ss02"), ["b"]);
        // The replaced feature.
        assert_eq!(names(&reg, "salt"), ["b"]);
        assert_eq!(names(&disp, "salt"), ["a"]);
    }

    #[test]
    fn fraction_ligature_and_figure_features_compile_into_gsub() {
        // SMO-21: frac, numr, dnom, dlig, zero, pnum and friends from glyph names.
        let mut f = Font::new("Feat", [0x30, 0x31, 0x32, 0x2F, 0x2044, 0x66, 0x69]);
        let mid = f.masters[0].id.clone();
        for n in [
            "one.numr",
            "one.dnom",
            "two.numr",
            "two.dnom",
            "f_f_i.dlig",
            "zero.zero",
            "one.tf",
            "one.osf",
            "one.tosf",
        ] {
            let mut g = kernest_core::Glyph::new(n, vec![]);
            g.layers.push(Layer::new(&mid, 600.0));
            f.glyphs.push(g);
        }
        f.feature_settings.automatic = kernest_core::features::available(&f);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let tags = gsub_tags(&std::fs::read(&r.files[0].path).unwrap());
        for t in [
            "frac", "numr", "dnom", "dlig", "zero", "pnum", "tnum", "onum", "lnum",
        ] {
            assert!(tags.contains(&t.to_string()), "{t} in {tags:?}");
        }
    }

    #[test]
    fn hand_written_and_generated_features_compile_together() {
        let mut f = feature_font();
        f.feature_settings.automatic = kernest_core::features::available(&f);
        // ss01 is written by hand, so generation must leave it out; the rest still
        // compile alongside it without a duplicate-feature error.
        f.features = "feature ss01 {\n  sub a by a.alt;\n} ss01;\n".into();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let tags = gsub_tags(&std::fs::read(&r.files[0].path).unwrap());
        assert!(
            tags.contains(&"ss01".to_string()) && tags.contains(&"liga".to_string()),
            "{tags:?}"
        );
    }

    #[test]
    fn notes_are_saved_but_never_exported() {
        let mut f = sample_font();
        f.notes = "private remark about the ogonek".into();
        let dir = tempfile::tempdir().unwrap();
        let pkg = dir.path().join("x.kernest");
        kernest_core::package::save(&f, &pkg).unwrap();
        assert_eq!(kernest_core::package::open(&pkg).unwrap().notes, f.notes);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        assert!(
            !bytes
                .windows(f.notes.len())
                .any(|w| w == f.notes.as_bytes()),
            "notes leaked into the exported font"
        );
    }

    #[test]
    fn variable_otf_cff2() {
        use kernest_core::{edit::translate_x, layers, AxisRange};
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::{F2Dot14, Tag};
        // Bold's H outlines move 50 units right; a brace layer at 550 moves 20 more;
        // o gets an alternate from 600 up.
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        translate_x(f.glyph_mut("H").unwrap().layer_mut(&bold).unwrap(), 50.0);
        let (f, brace) =
            layers::add_brace_layer(&f, "H", "m01", &BTreeMap::from([("wght".into(), 550.0)]))
                .unwrap();
        let mut f = f;
        translate_x(f.glyph_mut("H").unwrap().layer_mut(&brace).unwrap(), 20.0);
        let ranges = [AxisRange {
            tag: "wght".into(),
            min: Some(600.0),
            max: None,
        }];
        let (f, _) = layers::add_bracket_layers(&f, "o", &bold, &ranges).unwrap();

        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(true, false, out.path());
        opts.ttf = false;
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert_eq!(r.files.len(), 1);
        assert!(r.files[0].path.ends_with("KernestSample-VF.otf"));
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        assert_eq!(font.table_directory().sfnt_version(), 0x4F54_544F, "OTTO");
        assert!(font.table_data(Tag::new(b"glyf")).is_none());
        assert!(font.table_data(Tag::new(b"gvar")).is_none());
        assert!(font.fvar().is_ok() && font.gsub().is_ok());
        let n = font.maxp().unwrap().num_glyphs();
        let data = font.table_data(Tag::new(b"CFF2")).unwrap();
        let cff = CffFontRef::new_cff2(data.as_bytes(), None).unwrap();
        assert_eq!(cff.num_glyphs(), u32::from(n));
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let x_min = |coord: f32| {
            let coords = [F2Dot14::from_f32(coord)];
            let sub = cff.subfont(0, &coords).unwrap();
            cff.evaluate_extents(&sub, gid, &coords)
                .unwrap()
                .unwrap()
                .x_min
                .to_f64()
        };
        let x0 = f.glyph("H").unwrap().layer("m01").unwrap();
        let x0 = kernest_core::geometry::bounds(&f, x0).unwrap().min_x;
        assert_eq!(x_min(0.0), x0, "Regular");
        assert_eq!(x_min(1.0), x0 + 50.0, "Bold");
        assert_eq!(
            x_min(0.5),
            x0 + 25.0 + 20.0,
            "the brace layer at 550 is a source"
        );
        // Between sources, deltas are whole units (as in TrueType variable fonts).
        assert!(
            (x_min(0.25) - (x0 + 12.5 + 10.0)).abs() <= 1.0,
            "halfway to the brace layer"
        );
    }

    /// The sample font with a drawn acute and accented O / o made of components, as
    /// imported fonts usually have.
    pub(crate) fn with_composites(mut f: Font) -> Font {
        use kernest_core::glyphset::{add_glyphs, parse_glyph_list};
        let list =
            parse_glyph_list("acutecomb gravecomb Oacute Ograve oacute ograve Oslash.alt").unwrap();
        f = add_glyphs(&f, &list).unwrap().font;
        let ids: Vec<String> = f.masters.iter().map(|m| m.id.clone()).collect();
        for id in &ids {
            let mark = |x0: f64, x1: f64| {
                Shape::Path(kernest_core::Path {
                    name: String::new(),
                    locked: false,
                    stroke: None,
                    mask: false,
                    closed: true,
                    nodes: [
                        (x0, 720.0),
                        (x0 + 40.0, 720.0),
                        (x1, 800.0),
                        (x1 - 40.0, 800.0),
                    ]
                    .into_iter()
                    .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                    .collect(),
                })
            };
            f.glyph_mut("acutecomb")
                .unwrap()
                .layer_mut(id)
                .unwrap()
                .shapes = vec![mark(250.0, 330.0)];
            f.glyph_mut("gravecomb")
                .unwrap()
                .layer_mut(id)
                .unwrap()
                .shapes = vec![mark(330.0, 250.0)];
            for (g, base, mark) in [
                ("Oacute", "O", "acutecomb"),
                ("Ograve", "O", "gravecomb"),
                ("oacute", "o", "acutecomb"),
                ("ograve", "o", "gravecomb"),
                ("Oslash.alt", "O", "acutecomb"),
            ] {
                let width = f.glyph(base).unwrap().layer(id).unwrap().width;
                let l = f.glyph_mut(g).unwrap().layer_mut(id).unwrap();
                l.width = width;
                l.shapes = vec![
                    Shape::component(base, kernest_core::IDENTITY),
                    Shape::component(mark, [1.0, 0.0, 0.0, 1.0, 40.0, 0.0]),
                ];
            }
        }
        f
    }

    /// (width, bounds) of every glyph of a CFF or CFF2 table at `coord` on the first axis.
    fn cff_glyphs(
        table: &[u8],
        cff2: bool,
        coord: f32,
        count: u16,
    ) -> Vec<(f64, Option<[f64; 4]>)> {
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::{F2Dot14, GlyphId};
        let coords = [F2Dot14::from_f32(coord)];
        let coords: &[F2Dot14] = if cff2 { &coords } else { &[] };
        let cff = if cff2 {
            CffFontRef::new_cff2(table, None).unwrap()
        } else {
            CffFontRef::new_cff(table, 0, None).unwrap()
        };
        let sub = cff.subfont(0, coords).unwrap();
        (0..count)
            .map(|g| {
                let gid = GlyphId::new(u32::from(g));
                let w = if cff2 {
                    0.0
                } else {
                    cff.evaluate_width(&sub, gid, coords)
                        .unwrap()
                        .map(|w| w.to_f64())
                        .unwrap_or(0.0)
                };
                let b = cff.evaluate_extents(&sub, gid, coords).unwrap().map(|b| {
                    [
                        b.x_min.to_f64(),
                        b.y_min.to_f64(),
                        b.x_max.to_f64(),
                        b.y_max.to_f64(),
                    ]
                });
                (w, b)
            })
            .collect()
    }

    #[test]
    fn optimised_cff_draws_the_same_and_is_smaller() {
        use write_fonts::types::Tag;
        // Static CFF.
        let f = with_composites(sample_font());
        let m = f.masters[0].clone();
        let ufo = to_ufo(&master_source(&f, &m, "Regular", true)).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("r.ufo");
        ufo.save(&path).unwrap();
        let ttf = compile(&path).unwrap();
        let font = FontRef::new(&ttf).unwrap();
        let n = font.maxp().unwrap().num_glyphs();
        let post = font.post().unwrap();
        let order: Vec<String> = (0..n)
            .map(|g| {
                post.glyph_name(write_fonts::types::GlyphId16::new(g))
                    .unwrap()
                    .to_string()
            })
            .collect();
        let hmtx = font.hmtx().unwrap();
        let widths: Vec<u16> = (0..n)
            .map(|g| {
                hmtx.advance(write_fonts::types::GlyphId::new(u32::from(g)))
                    .unwrap()
            })
            .collect();
        let build =
            |opt| cff::build_cff_with(&ufo, &order, &widths, "T-R", "T R", "T", opt).unwrap();
        let (small, plain) = (build(true), build(false));
        assert_eq!(
            cff_glyphs(&small, false, 0.0, n),
            cff_glyphs(&plain, false, 0.0, n)
        );
        let w: Vec<f64> = cff_glyphs(&small, false, 0.0, n)
            .iter()
            .map(|g| g.0)
            .collect();
        assert_eq!(
            w,
            widths.iter().map(|w| f64::from(*w)).collect::<Vec<_>>(),
            "widths"
        );
        assert!(
            (small.len() as f64) < plain.len() as f64 * 0.85,
            "static CFF: {} vs {} bytes",
            small.len(),
            plain.len()
        );
        println!(
            "static CFF: {} bytes optimised, {} plain",
            small.len(),
            plain.len()
        );

        // Variable CFF2, at three weights.
        let mut f = with_composites(two_masters());
        let bold = f.masters[1].id.clone();
        // Bold's H and O outlines differ, so their charstrings blend.
        for g in ["H", "O"] {
            kernest_core::edit::translate_x(
                f.glyph_mut(g).unwrap().layer_mut(&bold).unwrap(),
                50.0,
            );
        }
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        let vf = std::fs::read(&r.files[0].path).unwrap();
        let vfont = FontRef::new(&vf).unwrap();
        let n = vfont.maxp().unwrap().num_glyphs();
        let small = FontRef::new(&variable_otf(&f, &vf, true).unwrap())
            .unwrap()
            .table_data(Tag::new(b"CFF2"))
            .unwrap()
            .as_bytes()
            .to_vec();
        // The same font, encoded plainly.
        let post = vfont.post().unwrap();
        let names: Vec<String> = (0..n)
            .map(|g| {
                post.glyph_name(write_fonts::types::GlyphId16::new(g))
                    .unwrap()
                    .to_string()
            })
            .collect();
        let mut statics = norad::Font::new();
        statics
            .default_layer_mut()
            .insert_glyph(ufo::notdef(&f.masters[0].metrics));
        let order: Vec<cff2::GlyphSource> = names
            .iter()
            .map(|n| match f.glyph(n) {
                Some(_) => cff2::GlyphSource::Glyph(n.as_str()),
                None => cff2::GlyphSource::Static(statics.get_glyph(n.as_str()).unwrap()),
            })
            .collect();
        let plain = cff2::build_cff2_with(&f, &order, false).unwrap();
        for coord in [0.0, 0.5, 1.0] {
            assert_eq!(
                cff_glyphs(&small, true, coord, n),
                cff_glyphs(&plain, true, coord, n),
                "at {coord}"
            );
        }
        assert!(
            (small.len() as f64) < plain.len() as f64 * 0.85,
            "CFF2: {} vs {} bytes",
            small.len(),
            plain.len()
        );
        println!(
            "CFF2: {} bytes optimised, {} plain",
            small.len(),
            plain.len()
        );
    }

    /// A font whose H and O have known stems (as in the core hinting tests), zones,
    /// blue controls, and a manual ghost hint on I.
    fn hinted_font() -> Font {
        use kernest_core::{Hint, Node, Path, PsHinting, Stem, Zone};
        let mut f = sample_font();
        let line = |points: &[(f64, f64)]| {
            Shape::Path(Path {
                name: String::new(),
                closed: true,
                locked: false,
                stroke: None,
                mask: false,
                nodes: points
                    .iter()
                    .map(|&(x, y)| Node::new(x, y, NodeKind::Line))
                    .collect(),
            })
        };
        f.glyph_mut("H").unwrap().layer_mut("m01").unwrap().shapes = vec![line(&[
            (80.0, 0.0),
            (180.0, 0.0),
            (180.0, 330.0),
            (420.0, 330.0),
            (420.0, 0.0),
            (520.0, 0.0),
            (520.0, 700.0),
            (420.0, 700.0),
            (420.0, 380.0),
            (180.0, 380.0),
            (180.0, 700.0),
            (80.0, 700.0),
        ])];
        let ring = |rx: f64, ry: f64| {
            let (cy, k) = (350.0, 0.55);
            let nodes = [
                (300.0, cy - ry, NodeKind::Curve),
                (300.0 + k * rx, cy - ry, NodeKind::OffCurve),
                (300.0 + rx, cy - k * ry, NodeKind::OffCurve),
                (300.0 + rx, cy, NodeKind::Curve),
                (300.0 + rx, cy + k * ry, NodeKind::OffCurve),
                (300.0 + k * rx, cy + ry, NodeKind::OffCurve),
                (300.0, cy + ry, NodeKind::Curve),
                (300.0 - k * rx, cy + ry, NodeKind::OffCurve),
                (300.0 - rx, cy + k * ry, NodeKind::OffCurve),
                (300.0 - rx, cy, NodeKind::Curve),
                (300.0 - rx, cy - k * ry, NodeKind::OffCurve),
                (300.0 - k * rx, cy - ry, NodeKind::OffCurve),
            ]
            .into_iter()
            .map(|(x, y, k)| Node::new(x, y, k))
            .collect();
            Shape::Path(Path {
                name: String::new(),
                closed: true,
                locked: false,
                stroke: None,
                mask: false,
                nodes,
            })
        };
        f.glyph_mut("O").unwrap().layer_mut("m01").unwrap().shapes =
            vec![ring(220.0, 360.0), ring(120.0, 260.0)];
        let m = &mut f.masters[0];
        m.alignment_zones = vec![
            Zone {
                position: 700.0,
                size: 10.0,
            },
            Zone {
                position: 0.0,
                size: -10.0,
            },
            Zone {
                position: -210.0,
                size: -10.0,
            },
        ];
        m.stems = vec![
            Stem {
                name: "h0".into(),
                horizontal: true,
                value: 50.0,
            },
            Stem {
                name: "h1".into(),
                horizontal: true,
                value: 100.0,
            },
            Stem {
                name: "v0".into(),
                horizontal: false,
                value: 100.0,
            },
        ];
        f.info.ps_hinting = Some(PsHinting {
            blue_scale: 0.05,
            blue_shift: 7.0,
            blue_fuzz: 2.0,
            ..Default::default()
        });
        // Manual hints win over the automatic ones: a top ghost and one bar.
        f.glyph_mut("I").unwrap().layer_mut("m01").unwrap().hints = vec![
            Hint {
                horizontal: true,
                position: 700.0,
                width: 0.0,
                ghost_top: true,
                ..Default::default()
            },
            Hint {
                horizontal: false,
                position: 80.0,
                width: 100.0,
                ghost_top: false,
                ..Default::default()
            },
        ];
        f
    }

    /// SMO-59: with a ROS set, the OTF's CFF is CID-keyed: ROS first in the Top DICT,
    /// a charset of CIDs from the mapping, one Font DICT, and a post table without names.
    #[test]
    fn cid_keyed_otf_has_ros_cids_and_one_font_dict() {
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::read::ps::cff::index::Index;
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::{Fixed, GlyphId};
        let mut f = sample_font();
        let mut c = kernest_core::cid::parse_ros("Adobe-Japan1-7").unwrap();
        c.map.insert("H".into(), 1200);
        c.map.insert("space".into(), 1);
        f.info.cid = Some(c);
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        // The sample's other glyphs aren't in the mapping: numbered after 1200, and said so.
        assert!(
            r.warnings
                .iter()
                .any(|w| w.contains("no CID in the mapping, so they were numbered from 1201")),
            "{:?}",
            r.warnings
        );
        let otf = std::fs::read(&r.files.iter().find(|x| x.format == "otf").unwrap().path).unwrap();
        let font = FontRef::new(&otf).unwrap();
        let table = font
            .table_data(write_fonts::types::Tag::new(b"CFF "))
            .unwrap();
        let table = table.as_bytes();

        let hdr = usize::from(table[2]);
        let names = Index::new(&table[hdr..], false).unwrap();
        let top_at = hdr + names.size_in_bytes().unwrap();
        let top_index = Index::new(&table[top_at..], false).unwrap();
        let strings =
            Index::new(&table[top_at + top_index.size_in_bytes().unwrap()..], false).unwrap();
        let text = |sid: write_fonts::read::ps::Sid| -> String {
            let i = sid.to_u16() as usize;
            String::from_utf8(strings.get(i - 391).unwrap().to_vec()).unwrap()
        };
        let top: Vec<Entry> = dict::entries(top_index.get(0).unwrap(), None)
            .filter_map(|e| e.ok())
            .collect();
        let Entry::Ros {
            registry,
            ordering,
            supplement,
        } = &top[0]
        else {
            panic!("ROS must come first: {top:?}");
        };
        assert_eq!(
            (text(*registry), text(*ordering)),
            ("Adobe".to_string(), "Japan1".to_string())
        );
        assert_eq!(*supplement, Fixed::from_i32(7));
        assert!(top
            .iter()
            .any(|e| matches!(e, Entry::CidCount(n) if *n > 1200)));
        assert!(
            !top.iter().any(|e| matches!(e, Entry::PrivateDictRange(_))),
            "the Private DICT is in the Font DICT"
        );

        let cff = CffFontRef::new_cff(table, 0, None).unwrap();
        assert!(cff.is_cid());
        assert_eq!(cff.num_subfonts(), 1);
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        assert_eq!(cff.subfont_index(gid), Some(0));
        let charset = cff.charset().unwrap();
        assert_eq!(charset.string_id(gid).unwrap().to_u16(), 1200);
        assert_eq!(charset.string_id(GlyphId::new(0)).unwrap().to_u16(), 0);
        let space = font.cmap().unwrap().map_codepoint(' ').unwrap();
        assert_eq!(charset.string_id(space).unwrap().to_u16(), 1);
        // The outlines still draw through the Font DICT's Private DICT.
        assert!(cff.subfont(0, &[]).is_ok());
        // post version 3: no glyph names.
        let post = font
            .table_data(write_fonts::types::Tag::new(b"post"))
            .unwrap();
        assert_eq!(&post.as_bytes()[..4], &[0, 3, 0, 0]);
        assert_eq!(post.as_bytes().len(), 32);

        // Without a ROS the font stays name-keyed.
        f.info.cid = None;
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &opts_otf(out.path())).unwrap();
        let otf = std::fs::read(&r.files.iter().find(|x| x.format == "otf").unwrap().path).unwrap();
        let font = FontRef::new(&otf).unwrap();
        let table = font
            .table_data(write_fonts::types::Tag::new(b"CFF "))
            .unwrap();
        assert!(!CffFontRef::new_cff(table.as_bytes(), 0, None)
            .unwrap()
            .is_cid());
    }

    /// SMO-59: CIDs past 32767 (the 16-bit DICT integer range) are written whole,
    /// and so is the CIDCount after them.
    #[test]
    fn cid_keyed_otf_holds_cids_above_32767() {
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::read::ps::cff::index::Index;
        use write_fonts::read::ps::cff::CffFontRef;
        let mut f = sample_font();
        let mut c = kernest_core::cid::parse_ros("Adobe-Identity-0").unwrap();
        c.map.insert("H".into(), 40000);
        f.info.cid = Some(c);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &opts_otf(out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let otf = std::fs::read(&r.files.iter().find(|x| x.format == "otf").unwrap().path).unwrap();
        let font = FontRef::new(&otf).unwrap();
        let table = font
            .table_data(write_fonts::types::Tag::new(b"CFF "))
            .unwrap();
        let table = table.as_bytes();
        let hdr = usize::from(table[2]);
        let names = Index::new(&table[hdr..], false).unwrap();
        let top_index = Index::new(&table[hdr + names.size_in_bytes().unwrap()..], false).unwrap();
        let count = dict::entries(top_index.get(0).unwrap(), None)
            .filter_map(|e| e.ok())
            .find_map(|e| match e {
                Entry::CidCount(n) => Some(n),
                _ => None,
            });
        assert_eq!(count, Some(40001));
        let cff = CffFontRef::new_cff(table, 0, None).unwrap();
        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        assert_eq!(
            cff.charset().unwrap().string_id(gid).unwrap().to_u16(),
            40000
        );
    }

    /// Every file under `dir`, as `planned_files` names them.
    fn written_under(dir: &std::path::Path) -> Vec<String> {
        let mut found = Vec::new();
        let mut folders = vec![dir.to_path_buf()];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    folders.push(path);
                } else {
                    let inside = path.strip_prefix(dir).unwrap();
                    found.push(inside.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        found.sort();
        found
    }

    fn assert_planned_as_written(font: &Font) {
        let dir = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(true, true, dir.path());
        opts.woff2 = true;
        opts.afm = true;
        let mut planned: Vec<String> = planned_files(font, &opts)
            .into_iter()
            .map(|f| f.file)
            .collect();
        export(font, &opts).unwrap();
        planned.sort();
        assert_eq!(planned, written_under(dir.path()));
    }

    #[test]
    fn planned_files_are_the_files_an_export_writes() {
        let param = |name: &str, value: &str| kernest_core::CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        let mut font = kernest_core::sample::sample_font();
        assert_planned_as_written(&font);
        // A folder of the font's own, and an instance with its own formats and folder.
        font.info
            .custom_parameters
            .push(param("Export Folder", "Fonts"));
        let instance = |name: &str| instance(name, 400.0, None);
        font.instances = vec![instance("Regular"), instance("Online")];
        font.instances[1].custom_parameters =
            vec![param("Export Folder", "Web"), param("Webfont Only", "1")];
        assert_planned_as_written(&font);
    }

    fn opts_otf(dir: &std::path::Path) -> ExportOptions {
        let mut o = ExportOptions::ttf(false, true, dir);
        o.otf = true;
        o
    }

    #[test]
    fn cff_export_carries_zones_stems_and_hints() {
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::read::ps::cff::index::Index;
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::Fixed;
        let f = hinted_font();
        let m = f.masters[0].clone();
        let ufo = to_ufo(&master_source(&f, &m, "Regular", true)).unwrap();
        assert_eq!(
            ufo.font_info.postscript_blue_values,
            Some(vec![-10.0, 0.0, 700.0, 710.0])
        );
        assert_eq!(
            ufo.font_info.postscript_other_blues,
            Some(vec![-220.0, -210.0])
        );
        assert_eq!(
            ufo.font_info.postscript_stem_snap_h,
            Some(vec![50.0, 100.0])
        );
        assert_eq!(ufo.font_info.postscript_stem_snap_v, Some(vec![100.0]));
        let lib_hints = |name: &str| -> Vec<(bool, f64, f64, bool)> {
            let mut v: Vec<(bool, f64, f64, bool)> = ufo
                .lib
                .get("com.kernest.hints")
                .and_then(|v| v.as_dictionary())
                .and_then(|d| d.get(name))
                .and_then(|v| v.as_array())
                .map(|a| {
                    a.iter()
                        .map(|h| {
                            let d = h.as_dictionary().unwrap();
                            let num = |k: &str| {
                                d.get(k)
                                    .and_then(|v| v.as_real())
                                    .or_else(|| {
                                        d.get(k)
                                            .and_then(|v| v.as_signed_integer())
                                            .map(|i| i as f64)
                                    })
                                    .unwrap()
                            };
                            (
                                d.get("horizontal").and_then(|v| v.as_boolean()).unwrap(),
                                num("position"),
                                num("width"),
                                d.get("ghostTop").and_then(|v| v.as_boolean()).unwrap(),
                            )
                        })
                        .collect()
                })
                .unwrap_or_default();
            v.sort_by_key(|(h, p, _, _)| (!*h, *p as i64));
            v
        };
        // Automatic stems: H's crossbar and bars, O's ring; I keeps its manual hints.
        assert_eq!(
            lib_hints("H"),
            vec![
                (true, 330.0, 50.0, false),
                (false, 80.0, 100.0, false),
                (false, 420.0, 100.0, false)
            ]
        );
        assert_eq!(
            lib_hints("O"),
            vec![
                (true, -10.0, 100.0, false),
                (true, 610.0, 100.0, false),
                (false, 80.0, 100.0, false),
                (false, 420.0, 100.0, false)
            ]
        );
        assert_eq!(
            lib_hints("I"),
            vec![(true, 700.0, 0.0, true), (false, 80.0, 100.0, false)]
        );

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("r.ufo");
        ufo.save(&path).unwrap();
        let ttf = compile(&path).unwrap();
        let font = FontRef::new(&ttf).unwrap();
        let n = font.maxp().unwrap().num_glyphs();
        let post = font.post().unwrap();
        let order: Vec<String> = (0..n)
            .map(|g| {
                post.glyph_name(write_fonts::types::GlyphId16::new(g))
                    .unwrap()
                    .to_string()
            })
            .collect();
        let hmtx = font.hmtx().unwrap();
        let widths: Vec<u16> = (0..n)
            .map(|g| {
                hmtx.advance(write_fonts::types::GlyphId::new(u32::from(g)))
                    .unwrap()
            })
            .collect();
        let table = cff::build_cff(&ufo, &order, &widths, "T-R", "T R", "T").unwrap();

        // The Private DICT carries the zones, stems and blue controls.
        let hdr = usize::from(table[2]);
        let names = Index::new(&table[hdr..], false).unwrap();
        let top_at = hdr + names.size_in_bytes().unwrap();
        let top_index = Index::new(&table[top_at..], false).unwrap();
        let top = top_index.get(0).unwrap();
        let range = dict::entries(top, None)
            .filter_map(|e| e.ok())
            .find_map(|e| match e {
                Entry::PrivateDictRange(r) => Some(r),
                _ => None,
            })
            .expect("a Private DICT");
        let entries: Vec<Entry> = dict::entries(&table[range.clone()], None)
            .filter_map(|e| e.ok())
            .collect();
        assert!(entries.contains(&Entry::StdHw(Fixed::from_i32(50))));
        assert!(entries.contains(&Entry::StdVw(Fixed::from_i32(100))));
        assert!(entries.contains(&Entry::BlueShift(Fixed::from_i32(7))));
        assert!(entries.contains(&Entry::BlueFuzz(Fixed::from_i32(2))));
        let cff = CffFontRef::new_cff(&table, 0, None).unwrap();
        let (_, params) = cff.subfont_hinted(0, &[]).unwrap();
        assert_eq!(
            params.blues.values(),
            [
                (Fixed::from_i32(-10), Fixed::ZERO),
                (Fixed::from_i32(700), Fixed::from_i32(710))
            ]
        );
        assert_eq!(
            params.other_blues.values(),
            [(Fixed::from_i32(-220), Fixed::from_i32(-210))]
        );
        // Readers hold blue values at 1/65536 precision.
        assert!((params.blue_scale.to_f64() - 0.05).abs() < 1.0 / 65536.0);
        assert_eq!(params.blue_shift, Fixed::from_i32(7));
        assert_eq!(params.blue_fuzz, Fixed::from_i32(2));

        // The charstrings carry the stem hints (exact bytes, before the outlines).
        let has_bytes = |name: &str, bytes: &[u8]| {
            let gid = order.iter().position(|g| g == name).unwrap();
            let cs = cff.charstrings().get(gid).unwrap();
            assert!(
                cs.windows(bytes.len()).any(|w| w == bytes),
                "{name} charstring lacks its hints"
            );
        };
        // hstem 330 50; vstem 80 100 240 100.
        has_bytes("H", &[247, 222, 189, 1, 219, 239, 247, 132, 239, 3]);
        // hstem -10 100 520 100; the same vstem.
        has_bytes(
            "O",
            &[129, 239, 248, 156, 239, 1, 219, 239, 247, 132, 239, 3],
        );
        // I's manual hints: hstem 700 -20 (ghost); vstem 80 100.
        has_bytes("I", &[249, 80, 119, 1, 219, 239, 3]);

        // Hints don't change the drawing: every glyph decodes to the same widths
        // and bounds as a hint-free build of the same source.
        let mut plain_ufo = ufo.clone();
        plain_ufo.lib.remove("com.kernest.hints");
        plain_ufo.font_info.postscript_blue_values = None;
        plain_ufo.font_info.postscript_other_blues = None;
        plain_ufo.font_info.postscript_stem_snap_h = None;
        plain_ufo.font_info.postscript_stem_snap_v = None;
        plain_ufo.font_info.postscript_blue_scale = None;
        plain_ufo.font_info.postscript_blue_shift = None;
        plain_ufo.font_info.postscript_blue_fuzz = None;
        let plain = cff::build_cff(&plain_ufo, &order, &widths, "T-R", "T R", "T").unwrap();
        assert_ne!(table, plain);
        assert_eq!(
            cff_glyphs(&table, false, 0.0, n),
            cff_glyphs(&plain, false, 0.0, n)
        );
        let w: Vec<f64> = cff_glyphs(&table, false, 0.0, n)
            .iter()
            .map(|g| g.0)
            .collect();
        assert_eq!(w, widths.iter().map(|w| f64::from(*w)).collect::<Vec<_>>());
    }

    /// Glyph names by glyph id: from `post`, or the CFF charset in a static OTF.
    fn glyph_names(bytes: &[u8]) -> Vec<String> {
        use skrifa::MetadataProvider;
        skrifa::FontRef::new(bytes)
            .unwrap()
            .glyph_names()
            .iter()
            .map(|(_, name)| name.to_string())
            .collect()
    }

    /// Exports `f` as a static OTF; returns the report, the CFF table and the glyph
    /// names in order.
    fn otf_cff(f: &Font) -> (ExportReport, Vec<u8>, Vec<String>) {
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.ttf = false;
        opts.otf = true;
        let r = export(f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes =
            std::fs::read(&r.files.iter().find(|x| x.format == "otf").unwrap().path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let order = glyph_names(&bytes);
        let cff = font
            .table_data(write_fonts::types::Tag::new(b"CFF "))
            .unwrap()
            .as_bytes()
            .to_vec();
        (r, cff, order)
    }

    /// SMO-71 · Handbook 13.2: a master without stems still gets stem hints, from
    /// stems measured in its glyphs, and the export log says what was measured.
    #[test]
    fn otf_without_stems_hints_measured_stems() {
        use write_fonts::read::ps::cff::CffFontRef;
        let mut f = hinted_font();
        f.masters[0].stems.clear();
        // Only H and O are drawn, so the measured stems are known.
        for g in &mut f.glyphs {
            if g.name != "H" && g.name != "O" {
                g.layers[0].shapes.clear();
            }
        }
        let m = f.masters[0].clone();
        let ufo = to_ufo(&master_source(&f, &m, "Regular", true)).unwrap();
        assert_eq!(
            ufo.font_info.postscript_stem_snap_h,
            Some(vec![50.0, 100.0])
        );
        assert_eq!(ufo.font_info.postscript_stem_snap_v, Some(vec![100.0]));

        let (report, table, order) = otf_cff(&f);
        assert!(
            report.warnings.iter().any(|w| w.contains(
                "has no stems, so they were measured from the glyphs (horizontal 50, 100; vertical 100)"
            )),
            "{:?}",
            report.warnings
        );
        let cff = CffFontRef::new_cff(&table, 0, None).unwrap();
        let cs = |name: &str| {
            let gid = order.iter().position(|g| g == name).unwrap();
            cff.charstrings().get(gid).unwrap().to_vec()
        };
        // The same hints as with the stems set: hstem 330 50; vstem 80 100 240 100.
        let h = cs("H");
        let want = [247u8, 222, 189, 1, 219, 239, 247, 132, 239, 3];
        assert!(h.windows(want.len()).any(|w| w == want), "{h:?}");
        let o = cs("O");
        let want = [129u8, 239, 248, 156, 239, 1, 219, 239, 247, 132, 239, 3];
        assert!(o.windows(want.len()).any(|w| w == want), "{o:?}");

        // Stems set in the master need no measuring, and the log stays quiet.
        let (report, _, _) = otf_cff(&hinted_font());
        assert!(
            !report
                .warnings
                .iter()
                .any(|w| w.contains("PostScript hints")),
            "{:?}",
            report.warnings
        );
    }

    /// SMO-71 · Handbook 13.2.1: with flex on, a shallow pair of curves (a cupped
    /// bottom 10 units deep) is written as one `flex`; a deeper one isn't. Either way
    /// the outline draws the same.
    #[test]
    fn flex_hints_for_shallow_curves() {
        use kernest_core::{Node, Path, PsHinting};
        use write_fonts::read::ps::cff::CffFontRef;
        let cupped = |depth: f64| {
            let nodes = [
                (0.0, 200.0, NodeKind::Line),
                (0.0, 0.0, NodeKind::Line),
                (100.0, 0.0, NodeKind::OffCurve),
                (200.0, -depth, NodeKind::OffCurve),
                (300.0, -depth, NodeKind::Curve),
                (400.0, -depth, NodeKind::OffCurve),
                (500.0, 0.0, NodeKind::OffCurve),
                (600.0, 0.0, NodeKind::Curve),
                (600.0, 200.0, NodeKind::Line),
            ];
            Shape::Path(Path {
                name: String::new(),
                closed: true,
                locked: false,
                stroke: None,
                mask: false,
                nodes: nodes.iter().map(|&(x, y, k)| Node::new(x, y, k)).collect(),
            })
        };
        let build = |flex: bool| {
            let mut f = sample_font();
            f.glyph_mut("H").unwrap().layers[0].shapes = vec![cupped(10.0)];
            f.glyph_mut("I").unwrap().layers[0].shapes = vec![cupped(30.0)];
            f.info.ps_hinting = Some(PsHinting {
                flex,
                ..Default::default()
            });
            otf_cff(&f)
        };
        let flex_op = [12u8, 35];
        let (_, with, order) = build(true);
        let (_, without, order2) = build(false);
        assert_eq!(order, order2);
        let cs = |table: &[u8], name: &str| {
            let cff = CffFontRef::new_cff(table, 0, None).unwrap();
            let gid = order.iter().position(|g| g == name).unwrap();
            cff.charstrings().get(gid).unwrap().to_vec()
        };
        let has_flex = |b: Vec<u8>| b.windows(2).any(|w| w == flex_op);
        assert!(has_flex(cs(&with, "H")), "10 units deep: a flex");
        assert!(
            !has_flex(cs(&with, "I")),
            "30 units deep: too deep for flex"
        );
        assert!(!has_flex(cs(&without, "H")), "flex is off by default");
        let n = order.len() as u16;
        assert_eq!(
            cff_glyphs(&with, false, 0.0, n),
            cff_glyphs(&without, false, 0.0, n)
        );
    }

    /// SMO-502: `Grid Spacing` below 1 keeps CFF coordinates to hundredths.
    #[test]
    fn grid_spacing_below_one_keeps_fractions_in_cff() {
        use kernest_core::{CustomParameter, Node, NodeKind, Path};
        let mut f = sample_font();
        let nodes = [(10.25, 0.0), (300.5, 0.0), (300.5, 500.75), (10.25, 500.75)];
        f.glyph_mut("H").unwrap().layers[0].shapes = vec![Shape::Path(Path {
            name: String::new(),
            closed: true,
            locked: false,
            stroke: None,
            mask: false,
            nodes: nodes
                .iter()
                .map(|&(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
        })];
        // The H's charstring. The reader rounds bounds to whole units, so look for
        // the 16.16 operands themselves.
        let h = |f: &Font| {
            use write_fonts::read::ps::cff::CffFontRef;
            let (_, table, order) = otf_cff(f);
            let gid = order.iter().position(|g| g == "H").unwrap();
            let cff = CffFontRef::new_cff(&table, 0, None).unwrap();
            cff.charstrings().get(gid).unwrap().to_vec()
        };
        let has = |b: &[u8], v: f64| {
            let mut want = vec![255];
            want.extend(((v * 65536.0) as i32).to_be_bytes());
            b.windows(5).any(|w| w == want)
        };
        assert!(!has(&h(&f), 10.25));
        f.info.custom_parameters.push(CustomParameter {
            name: "Grid Spacing".into(),
            value: "0.1".into(),
            disabled: false,
        });
        let fine = h(&f);
        // The first point, then the width and height of the rectangle.
        for v in [10.25, 290.25, 500.75] {
            assert!(has(&fine, v), "{v} in {fine:?}");
        }
    }

    /// SMO-497: overlapping manual stems are swapped with `hintmask` without
    /// changing the drawing; "never autohint" and "Export PostScript Hints" leave
    /// glyphs without stems.
    #[test]
    fn otf_hint_replacement_and_hint_switches() {
        use kernest_core::{CustomParameter, Hint};
        use write_fonts::read::ps::cff::CffFontRef;
        let cs = |table: &[u8], order: &[String], name: &str| {
            let cff = CffFontRef::new_cff(table, 0, None).unwrap();
            let gid = order.iter().position(|g| g == name).unwrap();
            cff.charstrings().get(gid).unwrap().to_vec()
        };
        let drawn = |b: &[u8], want: &[u8]| b.windows(want.len()).any(|w| w == want);
        // The H's automatic vstem 80 100 240 100.
        let uprights = [219u8, 239, 247, 132, 239, 3];

        let f = hinted_font();
        let (_, plain, order) = otf_cff(&f);
        assert!(drawn(&cs(&plain, &order, "H"), &uprights));

        let mut over = hinted_font();
        let stem = |position, width| Hint {
            horizontal: true,
            position,
            width,
            ..Default::default()
        };
        over.glyph_mut("H").unwrap().layer_mut("m01").unwrap().hints =
            vec![stem(0.0, 340.0), stem(330.0, 50.0)];
        let (_, table, order2) = otf_cff(&over);
        let h = cs(&table, &order2, "H");
        assert!(
            h.contains(&18) && h.contains(&19),
            "hstemhm and hintmask: {h:?}"
        );
        let n = order.len() as u16;
        assert_eq!(
            cff_glyphs(&table, false, 0.0, n),
            cff_glyphs(&plain, false, 0.0, n)
        );

        let mut off = hinted_font();
        off.glyph_mut("H").unwrap().no_autohint = true;
        let (_, table, order2) = otf_cff(&off);
        assert!(!drawn(&cs(&table, &order2, "H"), &uprights));

        let mut none = hinted_font();
        none.info.custom_parameters.push(CustomParameter {
            name: "Export PostScript Hints".into(),
            value: "0".into(),
            disabled: false,
        });
        let (_, table, order2) = otf_cff(&none);
        assert!(!drawn(&cs(&table, &order2, "H"), &uprights));
    }

    /// SMO-497: a linked hint keeps its place when removing overlaps renumbers the
    /// nodes it was linked to.
    #[test]
    fn linked_hints_survive_overlap_removal() {
        use kernest_core::{Hint, Node, Path};
        let square = |x: f64, y: f64, w: f64| {
            Shape::Path(Path {
                name: String::new(),
                closed: true,
                locked: false,
                stroke: None,
                mask: false,
                nodes: [(x, y), (x + w, y), (x + w, y + w), (x, y + w)]
                    .iter()
                    .map(|&(x, y)| Node::new(x, y, NodeKind::Line))
                    .collect(),
            })
        };
        let mut f = sample_font();
        let layer = f.glyph_mut("H").unwrap().layer_mut("m01").unwrap();
        // Two overlapping squares, the one the hint is on, and one more to take its
        // place in the path list once the first two merge.
        layer.shapes = vec![
            square(0.0, 0.0, 200.0),
            square(100.0, 100.0, 200.0),
            square(400.0, 0.0, 90.0),
            square(600.0, 0.0, 40.0),
        ];
        layer.hints = vec![Hint {
            horizontal: false,
            position: 400.0,
            width: 90.0,
            origin: Some([2, 0]),
            target: Some([2, 1]),
            ..Default::default()
        }];
        let location = f.masters[0].location.clone();
        let mut src = instance_source(&f, "Regular", &location).unwrap();
        for (_, l) in &mut src.layers {
            kernest_core::overlap::remove_overlaps(l);
        }
        let ufo = to_ufo(&src).unwrap();
        let hints = ufo.lib.get("com.kernest.hints").unwrap();
        let h = hints.as_dictionary().unwrap().get("H").unwrap();
        let first = h.as_array().unwrap()[0].as_dictionary().unwrap();
        assert_eq!(first.get("position").and_then(|v| v.as_real()), Some(400.0));
        assert_eq!(first.get("width").and_then(|v| v.as_real()), Some(90.0));
    }

    #[test]
    fn cff2_export_carries_zones_and_stems() {
        use kernest_core::{PsHinting, Stem, Zone};
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::read::ps::cff::index::Index;
        use write_fonts::read::ps::cff::CffFontRef;
        use write_fonts::types::{F2Dot14, Fixed, Tag};
        let mut f = two_masters();
        let m = &mut f.masters[0];
        m.alignment_zones = vec![
            Zone {
                position: 700.0,
                size: 10.0,
            },
            Zone {
                position: 0.0,
                size: -10.0,
            },
            Zone {
                position: -210.0,
                size: -10.0,
            },
        ];
        m.stems = vec![
            Stem {
                name: "h0".into(),
                horizontal: true,
                value: 50.0,
            },
            Stem {
                name: "h1".into(),
                horizontal: true,
                value: 100.0,
            },
            Stem {
                name: "v0".into(),
                horizontal: false,
                value: 100.0,
            },
        ];
        f.info.ps_hinting = Some(PsHinting {
            blue_scale: 0.05,
            blue_shift: 7.0,
            blue_fuzz: 2.0,
            ..Default::default()
        });
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        let vf = std::fs::read(&r.files[0].path).unwrap();
        let otf = variable_otf(&f, &vf, true).unwrap();
        let font = FontRef::new(&otf).unwrap();
        let n = font.maxp().unwrap().num_glyphs();
        let table = font
            .table_data(Tag::new(b"CFF2"))
            .unwrap()
            .as_bytes()
            .to_vec();
        let cff = CffFontRef::new_cff2(&table, None).unwrap();
        let (_, params) = cff.subfont_hinted(0, &[F2Dot14::ZERO]).unwrap();
        assert_eq!(
            params.blues.values(),
            [
                (Fixed::from_i32(-10), Fixed::ZERO),
                (Fixed::from_i32(700), Fixed::from_i32(710))
            ]
        );
        assert_eq!(
            params.other_blues.values(),
            [(Fixed::from_i32(-220), Fixed::from_i32(-210))]
        );
        assert!((params.blue_scale.to_f64() - 0.05).abs() < 1.0 / 65536.0);
        assert_eq!(params.blue_shift, Fixed::from_i32(7));
        assert_eq!(params.blue_fuzz, Fixed::from_i32(2));
        // StdHW and the stem snaps live in the Private DICT under the FDArray.
        let top_len = u16::from_be_bytes([table[3], table[4]]) as usize;
        let top = &table[5..5 + top_len];
        let fd_off = dict::entries(top, None)
            .filter_map(|e| e.ok())
            .find_map(|e| match e {
                Entry::FdArrayOffset(o) => Some(o),
                _ => None,
            })
            .expect("an FDArray");
        let fd = Index::new(&table[fd_off..], true).unwrap();
        let font_dict = fd.get(0).unwrap();
        let range = dict::entries(font_dict, None)
            .filter_map(|e| e.ok())
            .find_map(|e| match e {
                Entry::PrivateDictRange(r) => Some(r),
                _ => None,
            })
            .expect("a Private DICT");
        let entries: Vec<Entry> = dict::entries(&table[range], None)
            .filter_map(|e| e.ok())
            .collect();
        assert!(entries.contains(&Entry::StdHw(Fixed::from_i32(50))));
        assert!(entries.contains(&Entry::StdVw(Fixed::from_i32(100))));
        let snaps = |pick: fn(&Entry) -> bool| -> Vec<Fixed> {
            entries
                .iter()
                .find(|e| pick(e))
                .map(|e| match e {
                    Entry::StemSnapH(s) | Entry::StemSnapV(s) => s.values().to_vec(),
                    _ => unreachable!(),
                })
                .unwrap()
        };
        assert_eq!(
            snaps(|e| matches!(e, Entry::StemSnapH(_))),
            [Fixed::from_i32(50), Fixed::from_i32(100)]
        );
        assert_eq!(
            snaps(|e| matches!(e, Entry::StemSnapV(_))),
            [Fixed::from_i32(100)]
        );
        // The charstrings still decode at every weight (CFF2 carries no stem hints).
        for coord in [0.0, 0.5, 1.0] {
            assert_eq!(cff_glyphs(&table, true, coord, n).len(), usize::from(n));
        }
    }

    #[test]
    fn smart_components_export_as_outlines() {
        use kernest_core::glyphset::{add_glyphs, NewGlyph};
        use kernest_core::{smart, SmartAxis};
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
        let mut f = smart::set_smart_axes(&f, "_stem", axes).unwrap();
        let rect = |h: f64| {
            Shape::Path(kernest_core::Path {
                name: String::new(),
                locked: false,
                stroke: None,
                mask: false,
                closed: true,
                nodes: [(0.0, 0.0), (80.0, 0.0), (80.0, h), (0.0, h)]
                    .into_iter()
                    .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                    .collect(),
            })
        };
        f.glyph_mut("_stem")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes = vec![rect(300.0)];
        let (mut f, pole) = smart::add_pole(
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
            .shapes = vec![rect(700.0)];
        f.glyph_mut("_stem").unwrap().export = false;
        for (g, h) in [("I", 100.0), ("l", 50.0)] {
            f.glyph_mut(g).unwrap().layer_mut("m01").unwrap().shapes = vec![Shape::Component {
                base: "_stem".into(),
                transform: [1.0, 0.0, 0.0, 1.0, 80.0, 0.0],
                smart: BTreeMap::from([("Height".into(), h)]),
                align: true,
                anchor: None,
                locked: false,
            }];
        }
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let ttf = std::fs::read(&r.files.iter().find(|x| x.format == "ttf").unwrap().path).unwrap();
        let font = FontRef::new(&ttf).unwrap();
        let (glyf, loca, cmap) = (
            font.glyf().unwrap(),
            font.loca(None).unwrap(),
            font.cmap().unwrap(),
        );
        let top = |c: char| {
            loca.get_glyf(cmap.map_codepoint(c).unwrap(), &glyf)
                .unwrap()
                .unwrap()
                .y_max()
        };
        assert_eq!(top('I'), 700, "Height 100: the tall pole");
        assert_eq!(top('l'), 500, "Height 50: halfway");
        assert!(r.files.iter().any(|x| x.format == "otf"));
    }

    #[test]
    fn incompatible_glyphs_block_only_the_variable_font() {
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        if let Shape::Path(p) = &mut f.glyph_mut("H").unwrap().layer_mut(&bold).unwrap().shapes[0] {
            p.nodes.pop();
            assert!(p.nodes.iter().all(|n| n.kind == NodeKind::Line));
        }
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert_eq!(r.problems.len(), 1, "{:?}", r.problems);
        assert!(
            r.problems[0].contains("Variable font") && r.problems[0].contains("H"),
            "{:?}",
            r.problems
        );
        // Both masters still export as statics.
        assert_eq!(r.files.iter().filter(|x| x.kind == "static").count(), 2);
    }

    #[test]
    fn autohint_on_export() {
        use write_fonts::types::Tag;
        let mut f = two_masters();
        f.info.hinting = Some(kernest_core::Hinting {
            range_min: 9,
            range_max: 40,
            ..Default::default()
        });
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            otf: true,
            autohint: true,
            ..ExportOptions::ttf(true, true, out.path())
        };
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let fpgm = |path: &str| {
            let b = std::fs::read(path).unwrap();
            FontRef::new(&b)
                .unwrap()
                .table_data(Tag::new(b"fpgm"))
                .is_some()
        };
        for file in &r.files {
            assert_eq!(fpgm(&file.path), file.format == "ttf", "{}", file.path);
        }
        assert_eq!(r.files.iter().filter(|x| x.format == "ttf").count(), 3);
        // Without the option nothing is hinted.
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.files.iter().all(|x| !fpgm(&x.path)));
    }

    #[test]
    fn gasp_table_and_instance_autohint() {
        // SMO-30: "gasp Table" lands in every TrueType file exactly; an instance with
        // Autohint off is exported unhinted.
        use write_fonts::types::Tag;
        let mut f = two_masters();
        f.info.gasp = vec![
            kernest_core::GaspRange {
                max_ppem: 8,
                flags: 2,
            },
            kernest_core::GaspRange {
                max_ppem: 65535,
                flags: 15,
            },
        ];
        let mut bold = instance("Bold", 700.0, None);
        bold.autohint = false;
        f.instances = vec![instance("Regular", 400.0, None), bold];
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            autohint: true,
            ..ExportOptions::ttf(true, true, out.path())
        };
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let table = |style: &str, tag: &[u8; 4]| {
            let file = r.files.iter().find(|x| x.style == style).unwrap();
            let b = std::fs::read(&file.path).unwrap();
            FontRef::new(&b)
                .unwrap()
                .table_data(Tag::new(tag))
                .map(|d| d.as_bytes().to_vec())
        };
        let want = vec![0, 1, 0, 2, 0, 8, 0, 2, 0xFF, 0xFF, 0, 15];
        for style in ["Variable", "Regular", "Bold"] {
            assert_eq!(table(style, b"gasp"), Some(want.clone()), "{style}");
        }
        assert!(table("Regular", b"fpgm").is_some());
        assert!(table("Bold", b"fpgm").is_none(), "Bold was hinted");
        // Unhinted exports carry it too.
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let b = std::fs::read(&r.files[0].path).unwrap();
        assert_eq!(
            FontRef::new(&b)
                .unwrap()
                .table_data(Tag::new(b"gasp"))
                .map(|d| d.as_bytes().to_vec()),
            Some(want)
        );
    }

    #[test]
    fn unsupported_hinting_options_warn() {
        // SMO-30: options the autohinter can't apply are named in the report.
        let mut f = two_masters();
        f.info.hinting = Some(kernest_core::Hinting {
            stem_width_mode: Some("nnn".into()),
            default_script: Some("zzzz".into()),
            windows_compatibility: true,
            ..Default::default()
        });
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            autohint: true,
            ..ExportOptions::ttf(false, true, out.path())
        };
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let has = |s: &str| r.warnings.iter().any(|w| w.contains(s));
        assert!(
            has("Stem width mode \"nnn\" isn't supported"),
            "{:?}",
            r.warnings
        );
        assert!(has("no script \"zzzz\""), "{:?}", r.warnings);
    }

    #[test]
    fn private_dict_takes_family_blues_and_stem_snaps() {
        // SMO-30: Blue Fuzz 0, FamilyBlues, FamilyOtherBlues and a StemSnapH
        // override reach the static OTF's Private DICT.
        use kernest_core::PsHinting;
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::read::ps::cff::index::Index;
        use write_fonts::types::{Fixed, Tag};
        let mut f = two_masters();
        f.info.ps_hinting = Some(PsHinting {
            blue_fuzz: 0.0,
            family_blues: vec![-10.0, 0.0, 700.0, 710.0],
            family_other_blues: vec![-220.0, -210.0],
            stem_snap_h: vec![55.0, 90.0],
            ..Default::default()
        });
        f.instances = vec![instance("Regular", 400.0, None)];
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            otf: true,
            ttf: false,
            ..ExportOptions::ttf(false, true, out.path())
        };
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let b = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&b).unwrap();
        let table = font
            .table_data(Tag::new(b"CFF "))
            .unwrap()
            .as_bytes()
            .to_vec();
        let hdr = usize::from(table[2]);
        let names = Index::new(&table[hdr..], false).unwrap();
        let top_at = hdr + names.size_in_bytes().unwrap();
        let top_index = Index::new(&table[top_at..], false).unwrap();
        let top = top_index.get(0).unwrap();
        let range = dict::entries(top, None)
            .filter_map(|e| e.ok())
            .find_map(|e| match e {
                Entry::PrivateDictRange(r) => Some(r),
                _ => None,
            })
            .expect("a Private DICT");
        let entries: Vec<Entry> = dict::entries(&table[range], None)
            .filter_map(|e| e.ok())
            .collect();
        assert!(
            entries.contains(&Entry::BlueFuzz(Fixed::ZERO)),
            "{entries:?}"
        );
        assert!(entries.contains(&Entry::StdHw(Fixed::from_i32(55))));
        let pairs = |e: &Entry| match e {
            Entry::FamilyBlues(b) | Entry::FamilyOtherBlues(b) => Some(b.values().to_vec()),
            _ => None,
        };
        let family: Vec<_> = entries.iter().filter_map(pairs).collect();
        assert_eq!(
            family,
            vec![
                vec![
                    (Fixed::from_i32(-10), Fixed::ZERO),
                    (Fixed::from_i32(700), Fixed::from_i32(710))
                ],
                vec![(Fixed::from_i32(-220), Fixed::from_i32(-210))]
            ]
        );
        let snap = entries
            .iter()
            .find_map(|e| match e {
                Entry::StemSnapH(s) => Some(s.values().to_vec()),
                _ => None,
            })
            .unwrap();
        assert_eq!(snap, [Fixed::from_i32(55), Fixed::from_i32(90)]);
    }

    #[test]
    fn woff_files_and_the_legacy_kern_table() {
        // SMO-31: WOFF 1.0 files next to the others; "Export kern Table" adds a
        // format 0 kern table (T o -60, L T -80) to every static file.
        use write_fonts::types::Tag;
        let mut f = kernest_core::sample::sample_font();
        f.info.export_kern_table = true;
        f.info
            .custom_parameters
            .push(kernest_core::CustomParameter {
                name: "Export morx Table".into(),
                value: "1".into(),
                disabled: false,
            });
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            otf: true,
            woff: true,
            ..ExportOptions::ttf(false, true, out.path())
        };
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(
            r.warnings
                .iter()
                .any(|w| w.contains("Export morx Table isn't supported")),
            "{:?}",
            r.warnings
        );
        let formats: Vec<&str> = r.files.iter().map(|x| x.format).collect();
        assert_eq!(formats, ["ttf", "otf", "woff"]);
        let ttf = std::fs::read(&r.files[0].path).unwrap();
        let woff = std::fs::read(&r.files[2].path).unwrap();
        assert!(r.files[2].path.ends_with(".woff"));
        // The WOFF holds exactly the TTF's tables.
        let font = FontRef::new(&ttf).unwrap();
        let tables = woff::tables_of_woff(&woff);
        assert_eq!(tables.len(), font.table_directory.table_records().len());
        for (tag, data) in &tables {
            assert_eq!(
                font.table_data(Tag::new(tag)).unwrap().as_bytes(),
                &data[..]
            );
        }
        // kern: version 0, one subtable, coverage 1 (horizontal, format 0).
        let gid = |c: char| font.cmap().unwrap().map_codepoint(c).unwrap().to_u32() as u16;
        let pairs = |bytes: &[u8]| -> Vec<(u16, u16, i16)> {
            let k = FontRef::new(bytes)
                .unwrap()
                .table_data(Tag::new(b"kern"))
                .expect("a kern table")
                .as_bytes()
                .to_vec();
            let be = |i: usize| u16::from_be_bytes([k[i], k[i + 1]]);
            assert_eq!((be(0), be(2), be(8)), (0, 1, 1));
            (0..be(10) as usize)
                .map(|i| {
                    let at = 18 + 6 * i;
                    (be(at), be(at + 2), be(at + 4) as i16)
                })
                .collect()
        };
        let mut want = vec![(gid('L'), gid('T'), -80), (gid('T'), gid('o'), -60)];
        want.sort();
        assert_eq!(pairs(&ttf), want);
        let otf = std::fs::read(&r.files[1].path).unwrap();
        assert_eq!(pairs(&otf), want);
        // Off by default.
        f.info.export_kern_table = false;
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        let b = std::fs::read(&r.files[0].path).unwrap();
        assert!(FontRef::new(&b)
            .unwrap()
            .table_data(Tag::new(b"kern"))
            .is_none());
    }

    #[test]
    fn cpal_keeps_every_palette_in_order() {
        // SMO-31: two palettes ("Color Palettes") become two CPAL palettes, in order.
        use kernest_core::color::{self, Color};
        let f = color::set_palettes(
            &two_masters(),
            vec![
                vec![
                    Color::parse("#e63946").unwrap(),
                    Color::parse("#1d3557").unwrap(),
                ],
                vec![
                    Color::parse("#2a9d8f").unwrap(),
                    Color::parse("#f4a261").unwrap(),
                ],
            ],
        )
        .unwrap();
        let (f, _) = color::add_color_layer(&f, "H", "m01").unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let cpal = font.cpal().unwrap();
        assert_eq!((cpal.num_palettes(), cpal.num_palette_entries()), (2, 2));
        let first = cpal.color_record_indices();
        let records = cpal.color_records_array().unwrap().unwrap();
        let red = |p: usize| records[usize::from(first[p].get())].red();
        assert_eq!((red(0), red(1)), (0xe6, 0x2a));
    }

    #[test]
    fn text_colour_palette_choice_and_colr_switch() {
        // SMO-500: a `*` layer, "Color Palette for CPAL" and "Export COLR Table".
        use kernest_core::color::{self, Color, Paint, TEXT_COLOR};
        use kernest_core::CustomParameter;
        use write_fonts::types::Tag;
        let red = Color::parse("#e63946").unwrap();
        let teal = Color::parse("#2a9d8f").unwrap();
        let f = color::set_palettes(&two_masters(), vec![vec![red], vec![teal]]).unwrap();
        let (f, key) = color::add_color_layer(&f, "H", "m01").unwrap();
        let text = Paint::Solid {
            color: TEXT_COLOR,
            alpha: 1.0,
        };
        let mut f = color::set_paint(&f, "H", &key, text).unwrap();
        let export_with = |f: &Font| {
            let out = tempfile::tempdir().unwrap();
            let r = export(f, &ExportOptions::ttf(false, true, out.path())).unwrap();
            assert!(r.problems.is_empty(), "{:?}", r.problems);
            (std::fs::read(&r.files[0].path).unwrap(), r.warnings)
        };
        let param = |name: &str, value: &str| CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };

        f.info.custom_parameters = vec![param("Color Palette for CPAL", "1")];
        let (bytes, _) = export_with(&f);
        let font = FontRef::new(&bytes).unwrap();
        let cpal = font.cpal().unwrap();
        let records = cpal.color_records_array().unwrap().unwrap();
        let first = usize::from(cpal.color_record_indices()[0].get());
        assert_eq!(records[first].red(), 0x2a, "the chosen palette goes first");
        let colr = font.colr().unwrap();
        let v0 = colr.layer_records().unwrap().unwrap();
        assert_eq!(v0[0].palette_index(), TEXT_COLOR);

        f.info.custom_parameters = vec![param("Color Palette for CPAL", "7")];
        let (_, warnings) = export_with(&f);
        assert!(
            warnings.iter().any(|w| w.contains("no palette 7")),
            "{warnings:?}"
        );

        f.info.custom_parameters = vec![param("Export COLR Table", "0")];
        let (bytes, _) = export_with(&f);
        let font = FontRef::new(&bytes).unwrap();
        assert!(font.table_data(Tag::new(b"COLR")).is_none());
        assert!(font.table_data(Tag::new(b"CPAL")).is_none());

        // SVG: the text colour is `currentColor`, other layers use the chosen palette.
        let (mut f, second) = color::add_color_layer(&f, "H", "m01").unwrap();
        // Only the first colour layer copies the outline; give this one a shape too.
        let shapes = f.glyph("H").unwrap().layers[0].shapes.clone();
        let g = f.glyph_mut("H").unwrap();
        g.layer_mut(&second).unwrap().shapes = shapes;
        f.info.custom_parameters = vec![
            param("Color Layers to SVG", "1"),
            param("Color Palette for SVG", "1"),
        ];
        let (bytes, _) = export_with(&f);
        let font = FontRef::new(&bytes).unwrap();
        let svg = font.table_data(Tag::new(b"SVG ")).unwrap();
        let svg = String::from_utf8_lossy(svg.as_bytes());
        assert!(svg.contains("fill=\"currentColor\""), "{svg}");
        assert!(svg.contains("#2a9d8f") && !svg.contains("#e63946"), "{svg}");
    }

    #[test]
    fn layered_colour_fonts_export_separately_and_as_one_colour_font() {
        // SMO-500: a Color axis, incompatible masters, one colour each.
        use write_fonts::types::Tag;
        let mut f = two_masters();
        f.axes[0].tag = "COLR".into();
        f.axes[0].name = "Color".into();
        let param = |name: &str, value: &str| kernest_core::CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        f.info.custom_parameters = vec![param("Enforce Compatibility Check", "0")];
        let bold = f.masters[1].id.clone();
        f.masters[0].custom_parameters = vec![param("Master Color", "(230,57,70,255)")];
        f.masters[1].custom_parameters = vec![
            param("Master Color", "#2a9d8f"),
            param("Link Metrics With First Master", "1"),
        ];
        // A width that was never synced by an edit: export links it.
        f.glyph_mut("H").unwrap().layer_mut(&bold).unwrap().width += 40.0;
        // The second colour has one shape fewer, so nothing could interpolate.
        f.glyph_mut("H")
            .unwrap()
            .layer_mut(&bold)
            .unwrap()
            .shapes
            .pop();
        f.instances = vec![
            instance("Front", 400.0, None),
            instance("Shadow", 700.0, None),
            instance("SVG", 400.0, None),
            instance("COLR", 400.0, None),
        ];
        f.instances[2].custom_parameters = vec![param("Color Layers to SVG", "1")];
        f.instances[3].custom_parameters = vec![param("Color Layers to COLR", "1")];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert_eq!(r.files.len(), 4, "one font per instance, no variable font");
        assert!(r.warnings.iter().any(|w| w.contains("no variable font")));
        let read = |name: &str| {
            let file = r
                .files
                .iter()
                .find(|x| x.path.ends_with(name))
                .unwrap_or_else(|| panic!("no {name}"));
            std::fs::read(&file.path).unwrap()
        };
        let tag = |b: &[u8], t: &[u8; 4]| {
            FontRef::new(b)
                .unwrap()
                .table_data(Tag::new(t))
                .map(|d| d.as_bytes().to_vec())
        };
        let advances = |name: &str| tag(&read(name), b"hmtx").unwrap();
        let widest = |t: &[u8]| {
            t.as_chunks::<4>()
                .0
                .iter()
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .max()
        };
        assert_eq!(
            widest(&advances("-Front.ttf")),
            widest(&advances("-Shadow.ttf"))
        );
        for plain in ["-Front.ttf", "-Shadow.ttf"] {
            let b = read(plain);
            assert!(tag(&b, b"fvar").is_none() && tag(&b, b"COLR").is_none());
            assert!(tag(&b, b"SVG ").is_none());
        }
        let svg = read("-SVG.ttf");
        assert!(tag(&svg, b"COLR").is_none());
        let doc = String::from_utf8_lossy(&tag(&svg, b"SVG ").unwrap()).into_owned();
        // The first master is drawn last, so it is on top.
        let at = |c: &str| {
            doc.find(c)
                .unwrap_or_else(|| panic!("{c} missing in {doc}"))
        };
        assert!(at("#2a9d8f") < at("#e63946"));
        let colr = read("-COLR.ttf");
        let font = FontRef::new(&colr).unwrap();
        assert_eq!(font.cpal().unwrap().num_palette_entries(), 2);
        assert!(font.colr().is_ok());
    }

    #[test]
    fn colour_fonts_export_colr_and_cpal() {
        use kernest_core::color::{self, Color, ColorStop, Paint};
        use write_fonts::read::tables::colr::Paint as RPaint;
        use write_fonts::types::Tag;
        let f = color::set_palettes(
            &two_masters(),
            vec![vec![
                Color::parse("#e63946").unwrap(),
                Color::parse("#1d3557").unwrap(),
            ]],
        )
        .unwrap();
        let (f, _) = color::add_color_layer(&f, "H", "m01").unwrap();
        let (f, top) = color::add_color_layer(&f, "H", "m01").unwrap();
        // The top layer: a bar with a gradient, in both masters.
        let mut f = f;
        for l in f
            .glyph_mut("H")
            .unwrap()
            .layers
            .iter_mut()
            .filter(|l| l.color.is_some())
        {
            if l.shapes.is_empty() {
                l.shapes = vec![Shape::Path(kernest_core::Path {
                    name: String::new(),
                    locked: false,
                    stroke: None,
                    mask: false,
                    closed: true,
                    nodes: [(0.0, 300.0), (600.0, 300.0), (600.0, 400.0), (0.0, 400.0)]
                        .into_iter()
                        .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                        .collect(),
                })];
            }
        }
        let grad = Paint::Linear {
            start: [0.0, 0.0],
            end: [600.0, 0.0],
            stops: vec![
                ColorStop {
                    offset: 0.0,
                    color: 0,
                    alpha: 1.0,
                },
                ColorStop {
                    offset: 1.0,
                    color: 1,
                    alpha: 0.5,
                },
            ],
        };
        let mut f = color::set_paint(&f, "H", &top, grad).unwrap();
        // Production names rename H in the compiled font; COLR must still find it.
        f.glyph_mut("H").unwrap().production_name = Some("Hprod".into());
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            otf: true,
            production_names: true,
            ..ExportOptions::ttf(true, true, out.path())
        };
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        for file in &r.files {
            let bytes = std::fs::read(&file.path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let colr = font
                .colr()
                .unwrap_or_else(|e| panic!("{}: no COLR: {e}", file.path));
            assert_eq!(colr.version(), 1);
            let cpal = font.cpal().unwrap();
            assert_eq!((cpal.num_palettes(), cpal.num_palette_entries()), (1, 2));
            let rec = cpal.color_records_array().unwrap().unwrap()[0];
            assert_eq!((rec.red(), rec.green(), rec.blue()), (0xe6, 0x39, 0x46));
            assert!(font.table_data(Tag::new(b"COLR")).is_some());
            // H has a v1 paint: two layers, the second a linear gradient on H.color1.
            let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
            let list = colr.base_glyph_list().unwrap().unwrap();
            let rec = list
                .base_glyph_paint_records()
                .iter()
                .find(|r| r.glyph_id().to_u32() == gid.to_u32())
                .expect("H is a colour glyph");
            let RPaint::ColrLayers(layers) = rec.paint(list.offset_data()).unwrap() else {
                panic!("layers")
            };
            assert_eq!(layers.num_layers(), 2);
            let ll = colr.layer_list().unwrap().unwrap();
            let RPaint::Glyph(top) = ll
                .paints()
                .get(layers.first_layer_index() as usize + 1)
                .unwrap()
            else {
                panic!("glyph paint")
            };
            assert!(
                matches!(top.paint().unwrap(), RPaint::LinearGradient(_)),
                "{}",
                file.path
            );
            // A gradient layer means no v0 fallback record for H.
            assert_eq!(colr.num_base_glyph_records(), 0);
        }
        // Variable fonts vary the colour layers too (the layer glyphs are in gvar).
        let vf = r
            .files
            .iter()
            .find(|x| x.kind == "variable" && x.format == "ttf")
            .unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        assert!(FontRef::new(&bytes).unwrap().gvar().is_ok());
    }

    /// SMO-500: a colour stroke exports as its own layer, also when its width differs
    /// between masters.
    #[test]
    fn colour_strokes_export() {
        use kernest_core::color::{self, Color, ColorStroke, StrokeAlign};
        use write_fonts::read::tables::colr::Paint as RPaint;

        let f = color::set_palettes(
            &two_masters(),
            vec![vec![
                Color::parse("#e63946").unwrap(),
                Color::parse("#1d3557").unwrap(),
            ]],
        )
        .unwrap();
        let bold = f.masters[1].id.clone();
        let (f, key) = color::add_color_layer(&f, "H", "m01").unwrap();
        let stroke = |width| ColorStroke {
            color: 1,
            alpha: 1.0,
            width,
            align: StrokeAlign::Right,
        };
        let f = color::set_stroke(&f, "H", &key, None, Some(stroke(20.0))).unwrap();
        let f = color::set_stroke(&f, "H", &key, Some(&bold), Some(stroke(40.0))).unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        for file in &r.files {
            let bytes = std::fs::read(&file.path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let colr = font.colr().unwrap();
            let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
            let list = colr.base_glyph_list();
            let layers = match list {
                Some(list) => {
                    let list = list.unwrap();
                    let rec = list
                        .base_glyph_paint_records()
                        .iter()
                        .find(|r| r.glyph_id().to_u32() == gid.to_u32())
                        .unwrap();
                    let RPaint::ColrLayers(l) = rec.paint(list.offset_data()).unwrap() else {
                        panic!("expected layers");
                    };
                    l.num_layers() as usize
                }
                None => colr
                    .base_glyph_records()
                    .unwrap()
                    .unwrap()
                    .iter()
                    .find(|r| r.glyph_id().to_u32() == gid.to_u32())
                    .unwrap()
                    .num_layers() as usize,
            };
            assert_eq!(layers, 2, "{}", file.path);
        }
    }

    #[test]
    fn variable_colour_gradient_deltas_at_extremes() {
        use kernest_core::color::{self, Color, ColorStop, Paint};
        use write_fonts::read::tables::colr::Paint as RPaint;
        use write_fonts::read::tables::variations::DeltaSetIndex;
        use write_fonts::types::F2Dot14;

        let f = color::set_palettes(
            &two_masters(),
            vec![vec![
                Color::parse("#e63946").unwrap(),
                Color::parse("#1d3557").unwrap(),
            ]],
        )
        .unwrap();
        let bold = f.masters[1].id.clone();
        let (f, key) = color::add_color_layer(&f, "H", "m01").unwrap();
        let stops = |a: f64| {
            vec![
                ColorStop {
                    offset: 0.0,
                    color: 0,
                    alpha: 1.0,
                },
                ColorStop {
                    offset: 1.0,
                    color: 1,
                    alpha: a,
                },
            ]
        };
        let f = color::set_paint(
            &f,
            "H",
            &key,
            Paint::Linear {
                start: [0.0, 0.0],
                end: [600.0, 0.0],
                stops: stops(1.0),
            },
        )
        .unwrap();
        // The bold master's gradient reaches further and its last stop is half opaque.
        let f = color::set_master_paint(
            &f,
            "H",
            &key,
            &bold,
            Paint::Linear {
                start: [0.0, 0.0],
                end: [900.0, 0.0],
                stops: stops(0.5),
            },
        )
        .unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let vf = r
            .files
            .iter()
            .find(|x| x.kind == "variable" && x.format == "ttf")
            .unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        assert!(font.gvar().is_ok());
        let colr = font.colr().unwrap();
        assert_eq!(colr.version(), 1);
        let ivs = colr.item_variation_store().unwrap().unwrap();
        let map = colr.var_index_map().unwrap().unwrap();
        // CPAL is unchanged: the colours are the same in both masters.
        assert_eq!(font.cpal().unwrap().num_palette_entries(), 2);

        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let list = colr.base_glyph_list().unwrap().unwrap();
        let rec = list
            .base_glyph_paint_records()
            .iter()
            .find(|r| r.glyph_id().to_u32() == gid.to_u32())
            .unwrap();
        let RPaint::ColrLayers(layers) = rec.paint(list.offset_data()).unwrap() else {
            panic!("layers")
        };
        assert_eq!(layers.num_layers(), 1, "uniform colours need no cross-fade");
        let ll = colr.layer_list().unwrap().unwrap();
        let RPaint::Glyph(gp) = ll
            .paints()
            .get(layers.first_layer_index() as usize)
            .unwrap()
        else {
            panic!("glyph paint")
        };
        let RPaint::VarLinearGradient(grad) = gp.paint().unwrap() else {
            panic!("expected a variable linear gradient");
        };
        let base = grad.var_index_base();
        let default = [F2Dot14::ZERO];
        let bold_coords = [F2Dot14::from_f32(1.0)];
        let delta = |index: u32, coords: &[F2Dot14]| {
            let ix: DeltaSetIndex = map.get(index).unwrap();
            ivs.compute_delta(ix, coords).unwrap()
        };
        // x1 (field 2): 600 at the default master, 900 at the bold master.
        assert_eq!(grad.x1().to_i16(), 600);
        assert_eq!(grad.x1().apply_delta(delta(base + 2, &default)), 600.0);
        assert_eq!(grad.x1().apply_delta(delta(base + 2, &bold_coords)), 900.0);
        // x0 stays put; the gradient still starts at the origin in both masters.
        assert_eq!(grad.x0().apply_delta(delta(base, &bold_coords)), 0.0);
        // The last stop's opacity (its var block + 1): 1.0 → 0.5.
        let cl = grad.color_line().unwrap();
        let last = cl.color_stops().get(1).unwrap();
        let sb = last.var_index_base();
        assert_eq!(last.alpha().to_f32(), 1.0);
        assert_eq!(last.alpha().apply_delta(delta(sb + 1, &default)), 1.0);
        assert!((last.alpha().apply_delta(delta(sb + 1, &bold_coords)) - 0.5).abs() < 1e-3);
        // Stop positions do not move.
        assert_eq!(last.stop_offset().apply_delta(delta(sb, &bold_coords)), 1.0);
    }

    #[test]
    fn variable_colour_palette_override_cross_fades() {
        use kernest_core::color::{self, Color, Paint};
        use write_fonts::read::tables::colr::Paint as RPaint;
        use write_fonts::types::F2Dot14;

        let f = color::set_palettes(
            &two_masters(),
            vec![vec![
                Color::parse("#e63946").unwrap(),
                Color::parse("#1d3557").unwrap(),
            ]],
        )
        .unwrap();
        let bold = f.masters[1].id.clone();
        let (f, key) = color::add_color_layer(&f, "H", "m01").unwrap();
        let f = color::set_paint(
            &f,
            "H",
            &key,
            Paint::Solid {
                color: 0,
                alpha: 1.0,
            },
        )
        .unwrap();
        // The bold master paints colour 1 green instead of red.
        let f = color::set_master_palettes(
            &f,
            &bold,
            Some(vec![vec![
                Color::parse("#00ff00").unwrap(),
                Color::parse("#1d3557").unwrap(),
            ]]),
        )
        .unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let vf = r
            .files
            .iter()
            .find(|x| x.kind == "variable" && x.format == "ttf")
            .unwrap();
        let bytes = std::fs::read(&vf.path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let colr = font.colr().unwrap();
        let ivs = colr.item_variation_store().unwrap().unwrap();
        let map = colr.var_index_map().unwrap().unwrap();
        // CPAL grew by the override colour (red, blue, green).
        let cpal = font.cpal().unwrap();
        assert_eq!(cpal.num_palette_entries(), 3);
        let recs = cpal.color_records_array().unwrap().unwrap();
        assert_eq!(
            (recs[2].red(), recs[2].green(), recs[2].blue()),
            (0, 0xff, 0)
        );

        let gid = font.cmap().unwrap().map_codepoint('H').unwrap();
        let list = colr.base_glyph_list().unwrap().unwrap();
        let rec = list
            .base_glyph_paint_records()
            .iter()
            .find(|r| r.glyph_id().to_u32() == gid.to_u32())
            .unwrap();
        let RPaint::ColrLayers(layers) = rec.paint(list.offset_data()).unwrap() else {
            panic!("layers")
        };
        assert_eq!(layers.num_layers(), 2, "two colours cross-fade");
        let ll = colr.layer_list().unwrap().unwrap();
        let default = [F2Dot14::ZERO];
        let bold_coords = [F2Dot14::from_f32(1.0)];
        let mut alphas = Vec::new();
        for i in 0..2 {
            let RPaint::Glyph(gp) = ll
                .paints()
                .get(layers.first_layer_index() as usize + i)
                .unwrap()
            else {
                panic!("glyph paint")
            };
            let RPaint::VarSolid(solid) = gp.paint().unwrap() else {
                panic!("expected a variable solid")
            };
            let ix = map.get(solid.var_index_base()).unwrap();
            let at_default = solid
                .alpha()
                .apply_delta(ivs.compute_delta(ix, &default).unwrap());
            let at_bold = solid
                .alpha()
                .apply_delta(ivs.compute_delta(ix, &bold_coords).unwrap());
            alphas.push((solid.palette_index(), at_default, at_bold));
        }
        // Exactly one branch is opaque at each master: red at the default, green at bold.
        let red = alphas.iter().find(|(p, _, _)| *p == 0).unwrap();
        let green = alphas.iter().find(|(p, _, _)| *p == 2).unwrap();
        assert!(
            (red.1 - 1.0).abs() < 1e-3 && red.2.abs() < 1e-3,
            "{alphas:?}"
        );
        assert!(
            green.1.abs() < 1e-3 && (green.2 - 1.0).abs() < 1e-3,
            "{alphas:?}"
        );
    }

    #[test]
    fn solid_colour_glyphs_also_get_colr_v0() {
        use kernest_core::color::{self, Color};
        let f = color::set_palettes(&sample_font(), vec![vec![Color::parse("#2a9d8f").unwrap()]])
            .unwrap();
        let (f, _) = color::add_color_layer(&f, "O", "m01").unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let colr = font.colr().unwrap();
        assert_eq!(
            colr.num_base_glyph_records(),
            1,
            "O has a v0 record for older apps"
        );
        let gid = font.cmap().unwrap().map_codepoint('O').unwrap();
        let rec = colr.base_glyph_records().unwrap().unwrap()[0];
        assert_eq!(rec.glyph_id().to_u32(), gid.to_u32());
        assert_eq!(rec.num_layers(), 1);
    }

    #[test]
    fn colour_layers_export_in_order_with_their_palette_colours() {
        // SMO-73: two colour layers, the bottom one in colour 3 and the top one in
        // colour 1, give O a COLR record with two layers in that order and those
        // palette indices; moving the top one down swaps them.
        use kernest_core::color::{self, Color, Paint};
        let palette = ["#e63946", "#2a9d8f", "#264653"]
            .map(|c| Color::parse(c).unwrap())
            .to_vec();
        let f = color::set_palettes(&sample_font(), vec![palette]).unwrap();
        let (f, bottom) = color::add_color_layer(&f, "O", "m01").unwrap();
        let (f, top) = color::add_color_layer(&f, "O", "m01").unwrap();
        let solid = |color| Paint::Solid { color, alpha: 1.0 };
        let f = color::set_paint(&f, "O", &bottom, solid(2)).unwrap();
        let mut f = color::set_paint(&f, "O", &top, solid(0)).unwrap();
        // Give the top layer an outline of its own (the first copies O's).
        let rect = f.glyph("H").unwrap().layer("m01").unwrap().shapes.clone();
        f.glyph_mut("O").unwrap().layer_mut(&top).unwrap().shapes = rect;
        let layers = |f: &Font| {
            let out = tempfile::tempdir().unwrap();
            let r = export(f, &ExportOptions::ttf(false, true, out.path())).unwrap();
            assert!(r.problems.is_empty(), "{:?}", r.problems);
            let bytes = std::fs::read(&r.files[0].path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let colr = font.colr().unwrap();
            let gid = font.cmap().unwrap().map_codepoint('O').unwrap();
            let rec = colr
                .base_glyph_records()
                .unwrap()
                .unwrap()
                .iter()
                .find(|r| r.glyph_id().to_u32() == gid.to_u32())
                .copied()
                .expect("O has a COLR record");
            let all = colr.layer_records().unwrap().unwrap();
            let first = rec.first_layer_index() as usize;
            let post = font.post().unwrap();
            all[first..first + rec.num_layers() as usize]
                .iter()
                .map(|l| {
                    let name = post
                        .glyph_name(write_fonts::types::GlyphId16::new(l.glyph_id().to_u16()))
                        .unwrap()
                        .to_string();
                    (name, l.palette_index())
                })
                .collect::<Vec<_>>()
        };
        assert_eq!(
            layers(&f),
            [("O.color0".to_string(), 2), ("O.color1".to_string(), 0)]
        );
        let f = color::move_color_layer(&f, "O", &top, false).unwrap();
        let got = layers(&f);
        assert_eq!(
            got.iter().map(|l| l.1).collect::<Vec<_>>(),
            [0, 2],
            "{got:?}"
        );
    }

    #[test]
    fn text_tokens_are_filled_in_the_name_table() {
        // SMO-75: the ticket's check, nameID 0 with the copyright's tokens filled in,
        // per style; an unknown token stays and is reported.
        let mut f = two_masters();
        f.info.copyright = Some("© {{{year}}} {{{familyName}}}".into());
        f.info.description =
            Some("{{{familyName}}} {{{styleName}}} {{{version}}} {{{nope}}}".into());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(
            r.warnings.iter().any(
                |w| w == "Unknown text tokens were left as they are: {{{nope}}} (Description)."
            ),
            "{:?}",
            r.warnings
        );
        let year = kernest_core::fontdate::now()[..4].to_string();
        let family = f.info.family_name.clone();
        let version = format!("{}.{:03}", f.info.version_major, f.info.version_minor);
        for file in r.files.iter().filter(|x| x.format == "ttf") {
            let bytes = std::fs::read(&file.path).unwrap();
            let font = FontRef::new(&bytes).unwrap();
            let name = font.name().unwrap();
            let get = |id: u16| {
                name.name_record()
                    .iter()
                    .find(|r| r.name_id().to_u16() == id && r.platform_id() == 3)
                    .map(|r| r.string(name.string_data()).unwrap().to_string())
            };
            assert_eq!(get(0), Some(format!("© {year} {family}")), "{}", file.style);
            assert_eq!(
                get(10),
                Some(format!(
                    "{family} {} {version} {{{{{{nope}}}}}}",
                    file.style
                )),
                "{}",
                file.style
            );
        }
    }

    #[test]
    fn variable_export_notes_interpolation_warnings() {
        let mut f = two_masters();
        let bold = f.masters[1].id.clone();
        // Start Bold's O one segment later: still compatible, but it would morph badly.
        let l = f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap();
        let Shape::Path(p) = &mut l.shapes[0] else {
            panic!("O starts with a path")
        };
        let on: Vec<usize> = (0..p.nodes.len())
            .filter(|&i| p.nodes[i].on_curve())
            .collect();
        p.nodes.rotate_left(on[1] - on[0]);
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert_eq!(r.files.len(), 1, "the variable font is still built");
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert_eq!(
            r.warnings,
            ["1 glyph may not interpolate cleanly (O). See Interpolation warnings in the Glyphs tab."]
        );
    }

    #[test]
    fn variable_needs_masters() {
        let out = tempfile::tempdir().unwrap();
        let r = export(&sample_font(), &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.files.is_empty());
        assert!(r.problems[0].contains("two masters"));
    }

    /// A font ready for mark attachment: a drawn `a`, zero-width marks with default
    /// anchors, and the composites `aacute` and `acircumflexacute` built from them.
    fn with_anchor_marks(mut f: Font) -> Font {
        use kernest_core::anchors::{create_composites, set_default_anchors};
        use kernest_core::glyphset::{add_glyphs, NewGlyph};
        f = add_glyphs(
            &f,
            &[
                NewGlyph {
                    name: "a".into(),
                    codepoint: Some(0x61),
                },
                NewGlyph {
                    name: "circumflexcomb".into(),
                    codepoint: Some(0x302),
                },
                NewGlyph {
                    name: "acutecomb".into(),
                    codepoint: Some(0x301),
                },
            ],
        )
        .unwrap()
        .font;
        let rect = |x0: f64, y0: f64, x1: f64, y1: f64| {
            Shape::Path(kernest_core::Path {
                name: String::new(),
                locked: false,
                stroke: None,
                mask: false,
                closed: true,
                nodes: [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
                    .into_iter()
                    .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                    .collect(),
            })
        };
        let ids: Vec<String> = f.masters.iter().map(|m| m.id.clone()).collect();
        for id in &ids {
            let l = f.glyph_mut("a").unwrap().layer_mut(id).unwrap();
            l.width = 580.0;
            l.shapes = vec![rect(0.0, 0.0, 580.0, 500.0)];
            let l = f
                .glyph_mut("circumflexcomb")
                .unwrap()
                .layer_mut(id)
                .unwrap();
            l.width = 0.0;
            l.shapes = vec![rect(-100.0, 500.0, 100.0, 650.0)];
            let l = f.glyph_mut("acutecomb").unwrap().layer_mut(id).unwrap();
            l.width = 0.0;
            l.shapes = vec![rect(-80.0, 700.0, 80.0, 780.0)];
        }
        let f = set_default_anchors(
            &f,
            &["a".into(), "circumflexcomb".into(), "acutecomb".into()],
        )
        .unwrap();
        create_composites(&f, &["aacute".into(), "acircumflexacute".into()], false)
            .unwrap()
            .font
    }

    #[test]
    fn glyph_property_overrides_reach_gdef_and_post() {
        // SMO-54: category and subcategory overrides set the GDEF class; a custom
        // production name is the name in the post table.
        let f = with_anchor_marks(sample_font());
        let mark = f
            .glyphs
            .iter()
            .find(|g| g.unicodes.first().map(|c| c.0) == Some(0x301))
            .unwrap()
            .name
            .clone();
        let f =
            kernest_core::glyphprops::set(&f, std::slice::from_ref(&mark), "category", "Symbol")
                .unwrap();
        let mut f =
            kernest_core::glyphprops::set(&f, &["a".into()], "subCategory", "Ligature").unwrap();
        f.glyph_mut("b").unwrap().production_name = Some("uni0062.test".into());
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, out.path());
        opts.production_names = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let classes = font.gdef().unwrap().glyph_class_def().unwrap().unwrap();
        let cmap = font.cmap().unwrap();
        assert_ne!(
            classes.get(cmap.map_codepoint(0x301u32).unwrap()),
            3,
            "no longer a mark"
        );
        assert_eq!(
            classes.get(cmap.map_codepoint('a').unwrap()),
            2,
            "a ligature"
        );
        let b = cmap.map_codepoint('b').unwrap();
        assert_eq!(
            font.post()
                .unwrap()
                .glyph_name(write_fonts::types::GlyphId16::new(b.to_u32() as u16)),
            Some("uni0062.test")
        );
    }

    #[test]
    fn anchors_export_mark_and_mkmk_positioning() {
        use write_fonts::read::tables::gpos::PositionLookup;
        let f = with_anchor_marks(sample_font());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let gpos = font.gpos().expect("anchors compile into GPOS");
        let (mut mark_base, mut mark_mark) = (0, 0);
        for l in gpos.lookup_list().unwrap().lookups().iter() {
            match l.unwrap() {
                PositionLookup::MarkToBase(_) => mark_base += 1,
                PositionLookup::MarkToMark(_) => mark_mark += 1,
                _ => {}
            }
        }
        assert!(mark_base > 0, "mark lookup");
        assert!(mark_mark > 0, "mkmk lookup for stacked marks");
        let gdef = font.gdef().expect("categories compile into GDEF");
        let classes = gdef.glyph_class_def().unwrap().unwrap();
        let cmap = font.cmap().unwrap();
        assert_eq!(classes.get(cmap.map_codepoint('a').unwrap()), 1);
        assert_eq!(classes.get(cmap.map_codepoint(0x301u32).unwrap()), 3);
        assert_eq!(
            classes.get(cmap.map_codepoint(0x1EA5u32).unwrap()),
            1,
            "the composite is a base, so it can take further marks"
        );
    }

    #[test]
    fn caret_anchors_export_lig_caret_list() {
        use kernest_core::glyphset::{add_glyphs, parse_glyph_list};
        use kernest_core::Anchor;
        use write_fonts::read::tables::gdef::CaretValue;
        use write_fonts::types::GlyphId16;
        let f = sample_font();
        let mut f = add_glyphs(&f, &parse_glyph_list("f_i").unwrap())
            .unwrap()
            .font;
        let l = f.glyph_mut("f_i").unwrap().layer_mut("m01").unwrap();
        l.width = 600.0;
        let stem = |x: f64| {
            Shape::Path(kernest_core::Path {
                name: String::new(),
                locked: false,
                stroke: None,
                mask: false,
                closed: true,
                nodes: [(x, 0.0), (x + 100.0, 0.0), (x + 100.0, 700.0), (x, 700.0)]
                    .into_iter()
                    .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                    .collect(),
            })
        };
        l.shapes = vec![stem(50.0), stem(400.0)];
        l.anchors = vec![Anchor {
            name: "caret_1".into(),
            x: 300.0,
            y: 0.0,
        }];
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let gdef = font.gdef().unwrap();
        let carets = gdef
            .lig_caret_list()
            .expect("caret_1 compiles into LigCaretList")
            .unwrap();
        assert_eq!(carets.lig_glyph_count(), 1);
        let lig = carets.lig_glyphs().iter().next().unwrap().unwrap();
        assert_eq!(lig.caret_count(), 1);
        let CaretValue::Format1(c) = lig.caret_values().iter().next().unwrap().unwrap() else {
            panic!("expected a coordinate caret")
        };
        assert_eq!(c.coordinate(), 300);
        let post = font.post().unwrap();
        let gid = (0..font.maxp().unwrap().num_glyphs())
            .map(GlyphId16::new)
            .find(|g| post.glyph_name(*g).unwrap() == "f_i")
            .unwrap();
        let classes = gdef.glyph_class_def().unwrap().unwrap();
        assert_eq!(classes.get(gid), 2, "f_i is a ligature");
    }

    #[test]
    fn entry_exit_anchors_export_cursive() {
        use kernest_core::anchors::set_default_anchors;
        use kernest_core::glyphset::{add_glyphs, NewGlyph};
        use write_fonts::read::tables::gpos::PositionLookup;
        let f = sample_font();
        let mut f = add_glyphs(
            &f,
            &[
                NewGlyph {
                    name: "uni0628".into(),
                    codepoint: Some(0x628),
                },
                NewGlyph {
                    name: "uni0627".into(),
                    codepoint: Some(0x627),
                },
            ],
        )
        .unwrap()
        .font;
        for (n, x0, x1) in [("uni0628", 50.0, 550.0), ("uni0627", 200.0, 300.0)] {
            let l = f.glyph_mut(n).unwrap().layer_mut("m01").unwrap();
            l.shapes = vec![Shape::Path(kernest_core::Path {
                name: String::new(),
                locked: false,
                stroke: None,
                mask: false,
                closed: true,
                nodes: [(x0, 0.0), (x1, 0.0), (x1, 500.0), (x0, 500.0)]
                    .into_iter()
                    .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                    .collect(),
            })];
        }
        let f = set_default_anchors(&f, &["uni0628".into(), "uni0627".into()]).unwrap();
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(false, true, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let gpos = font.gpos().expect("entry/exit compile into GPOS");
        let cursive = gpos
            .lookup_list()
            .unwrap()
            .lookups()
            .iter()
            .filter(|l| matches!(l, Ok(PositionLookup::Cursive(_))))
            .count();
        assert!(cursive > 0, "cursive lookup");
    }

    #[test]
    fn variable_font_keeps_mark_positioning() {
        use write_fonts::read::tables::gpos::PositionLookup;
        let f = with_anchor_marks(two_masters());
        let out = tempfile::tempdir().unwrap();
        let r = export(&f, &ExportOptions::ttf(true, false, out.path())).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let gpos = font.gpos().expect("variable font keeps GPOS");
        let marks = gpos
            .lookup_list()
            .unwrap()
            .lookups()
            .iter()
            .filter(|l| matches!(l, Ok(PositionLookup::MarkToBase(_))))
            .count();
        assert!(marks > 0);
        let gdef = font.gdef().unwrap();
        let classes = gdef.glyph_class_def().unwrap().unwrap();
        let cmap = font.cmap().unwrap();
        assert_eq!(classes.get(cmap.map_codepoint(0x301u32).unwrap()), 3);
    }

    #[test]
    fn a_vendor_id_longer_than_a_tag_is_left_out() {
        let mut f = two_masters();
        f.info.vendor_id = Some("KERNEL".into());
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(true, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(!r.files.is_empty());
        let said = |w: &&String| w.contains("Vendor ID \"KERNEL\"");
        assert_eq!(r.warnings.iter().filter(said).count(), 1);
    }

    #[test]
    fn naming_and_table_parameters_reach_the_files() {
        let param = |name: &str, value: &str| kernest_core::CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        };
        let mut f = two_masters();
        f.info.custom_parameters = vec![
            param("uniqueID", "KERN;1"),
            param("versionString", "Version 9.250"),
            param("preferredFamilyNames", "Preferred"),
            param("WWSFamilyName", "Wws Family"),
            param("styleNames", "Styled"),
            param("variationsPostScriptNamePrefix", "VarPrefix"),
            param("Export Mac Name Table Entries", "1"),
            param("Prevent Name ID", "21"),
            param("Has WWS Names", "1"),
            param("Post Table Type", "3"),
            param("Disable Subroutines", "1"),
            param("Optical Size", "100; 1; 80; 139; Text"),
        ];
        let out = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(true, true, out.path());
        opts.otf = true;
        let r = export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        assert!(!r.files.is_empty());
        for file in &r.files {
            let bytes = std::fs::read(&file.path).unwrap();
            let is_variable = file.kind == "variable";
            let at = &file.path;
            assert_eq!(name_at(&bytes, 3, 3).as_deref(), Some("KERN;1"), "{at}");
            assert_eq!(
                name_at(&bytes, 5, 3).as_deref(),
                Some("Version 9.250"),
                "{at}"
            );
            assert_eq!(name_at(&bytes, 16, 3).as_deref(), Some("Preferred"), "{at}");
            assert_eq!(name_at(&bytes, 3, 1).as_deref(), Some("KERN;1"), "{at}");
            assert_eq!(name_at(&bytes, 21, 3), None, "{at}");
            assert_eq!(
                name_at(&bytes, 25, 3).as_deref() == Some("VarPrefix"),
                is_variable,
                "{at}"
            );
            let font = FontRef::new(&bytes).unwrap();
            let os2 = font.os2().unwrap();
            assert_ne!(os2.fs_selection().bits() & 0x100, 0, "{at}");
            assert_eq!(
                font.post().unwrap().version(),
                write_fonts::types::Version16Dot16::VERSION_3_0,
                "{at}"
            );
            assert!(
                font.table_data(write_fonts::types::Tag::new(b"GPOS"))
                    .is_some(),
                "{at}"
            );
        }
        // Switched off, none of it happens.
        for p in &mut f.info.custom_parameters {
            p.disabled = true;
        }
        let r = export(&f, &opts).unwrap();
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        assert_ne!(name_at(&bytes, 3, 3).as_deref(), Some("KERN;1"));
        assert_eq!(name_at(&bytes, 3, 1), None);
    }
}
