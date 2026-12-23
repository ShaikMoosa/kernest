//! Compiled-font import (`.otf`, `.ttf`, `.woff2`) via skrifa and read-fonts.
//!
//! A compiled font is a finished font, not an editable source: it has no masters,
//! components or brace layers. We draw each glyph's outline (TrueType
//! quadratics stay quadratic, CFF cubics stay cubic), read its advance width, unicode
//! and name, and recover kerning and mark anchors from GPOS. A variable font becomes
//! a master at the default location plus one at each axis extreme, drawn with skrifa.
//! What cannot be recovered is listed in [`Imported::warnings`].

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;

use kernest_core::{
    glyphdata::Category, Anchor, Axis, AxisValue, Codepoint, Font, FontInfo, Glyph, Instance,
    KernPair, Layer, Master, Metrics, Node, NodeKind, Path as KPath, Shape,
};
use skrifa::instance::{Location, Size};
use skrifa::outline::pen::PathElement;
use skrifa::outline::DrawSettings;
use skrifa::raw::tables::gpos::{AnchorTable, Gpos, MarkArray, PairPos, PositionSubtables};
use skrifa::raw::tables::layout::CoverageTable;
use skrifa::raw::types::Tag;
use skrifa::raw::TableProvider;
use skrifa::string::StringId;
use skrifa::{FontRef, GlyphId, MetadataProvider};

use crate::{master_id, set_group, sorted_pairs, Imported};

/// Reads a compiled font into a new, unsaved Kernest font.
pub fn import_compiled(path: &Path) -> Result<Imported, String> {
    let raw =
        std::fs::read(path).map_err(|e| format!("could not read \"{}\": {e}", path.display()))?;
    let data = if raw.starts_with(b"wOF2") {
        crate::woff2::decode(&raw)?
    } else {
        raw
    };
    let font = FontRef::new(&data)
        .map_err(|e| format!("\"{}\" isn't a font Kernest can read: {e}", path.display()))?;
    build(&font)
}

/// Keeps the font's GDEF classes as glyph property overrides, only where glyph data
/// would say otherwise, so that export classes the glyphs alike and lookup flags such
/// as IgnoreMarks still skip the same ones. False when the font has no classes.
fn keep_gdef_classes(font: &FontRef, index: &HashMap<u32, usize>, glyphs: &mut [Glyph]) -> bool {
    let Some(Ok(classes)) = font.gdef().ok().and_then(|g| g.glyph_class_def()) else {
        return false;
    };
    for (&gid, &i) in index {
        let Ok(gid) = u16::try_from(gid) else {
            continue;
        };
        let g = &mut glyphs[i];
        // 1 base, 2 ligature, 3 mark; 0 (unclassed) and 4 (component) say nothing.
        let class = classes.get(skrifa::raw::types::GlyphId16::new(gid));
        let mark = g.category() == Category::Mark;
        if class == 3 && !mark {
            g.category_override = Some("Mark".into());
        } else if matches!(class, 1 | 2) && mark {
            g.category_override = Some("Letter".into());
        }
        if class == 2 && g.subcategory() != "Ligature" {
            g.subcategory_override = Some("Ligature".into());
        }
    }
    true
}

/// One master to draw: a name, its user-space location and the normalized location
/// skrifa draws at.
struct MasterPlan {
    name: String,
    location: BTreeMap<String, f64>,
    norm: Location,
}

fn build(font: &FontRef) -> Result<Imported, String> {
    let mut warnings = Vec::new();
    let upem = font
        .head()
        .map_err(|_| "the font has no head table.".to_string())?
        .units_per_em();
    if upem == 0 {
        return Err("the font has an invalid units-per-em value.".into());
    }

    let axes = font.axes();
    let variable = !axes.is_empty();
    let kernest_axes: Vec<Axis> = axes
        .iter()
        .map(|a| Axis {
            name: axis_name(font, a.name_id(), a.tag().to_string()),
            tag: a.tag().to_string(),
            min: a.min_value() as f64,
            default: a.default_value() as f64,
            max: a.max_value() as f64,
            hidden: a.is_hidden(),
            map: axis_map(font, &a),
            labels: axis_labels(font, &a.tag().to_string()),
        })
        .collect();
    if let Ok(avar) = font.avar() {
        if avar.version().major >= 2 && avar.var_store().is_some() {
            warnings.push(
                "This font's axis mappings depend on other axes (avar2) and were left out.".into(),
            );
        }
    }
    let plans = master_plans(font, &axes, &kernest_axes);
    let default_metrics = global_metrics(font);

    let masters: Vec<Master> = plans
        .iter()
        .enumerate()
        .map(|(i, p)| Master {
            id: master_id(i),
            name: p.name.clone(),
            location: p.location.clone(),
            metrics: default_metrics,
            guides: Vec::new(),
            alignment_zones: Vec::new(),
            stems: Vec::new(),
            vertical: Default::default(),
            custom_parameters: Vec::new(),
            icon_name: None,
        })
        .collect();

    let instances = named_instances(font, &kernest_axes);

    // Glyph names and unicodes, in glyph-id order.
    let names = font.glyph_names();
    let count = font.maxp().map(|m| m.num_glyphs()).unwrap_or(0) as u32;
    let mut unicodes: HashMap<u32, Vec<Codepoint>> = HashMap::new();
    for (cp, gid) in font.charmap().mappings() {
        unicodes
            .entry(gid.to_u32())
            .or_default()
            .push(Codepoint(cp));
    }
    for cps in unicodes.values_mut() {
        cps.sort_by_key(|c| c.0);
        cps.dedup();
    }

    let outlines = font.outline_glyphs();
    let anchors = collect_anchors(font, &mut warnings);
    // SMO-66: PostScript stem hints and blue zones from CFF / CFF2.
    let ps = ps_hints(font, &plans);
    let mut glyphs: Vec<Glyph> = Vec::with_capacity(count as usize);
    let mut index: HashMap<u32, usize> = HashMap::new();
    let mut drawn = 0usize;
    for gid in 0..count {
        let id = GlyphId::new(gid);
        let name = names
            .get(id)
            .map(|n| n.as_str().to_string())
            .unwrap_or_else(|| format!("gid{gid}"));
        index.insert(gid, glyphs.len());
        let mut g = Glyph::new(name, unicodes.remove(&gid).unwrap_or_default());
        for (i, p) in plans.iter().enumerate() {
            let gm = font.glyph_metrics(Size::unscaled(), &p.norm);
            let width = gm.advance_width(id).unwrap_or(0.0) as f64;
            let mut l = Layer::new(master_id(i), width);
            if let Some(og) = outlines.get(id) {
                let mut elems: Vec<PathElement> = Vec::new();
                if og
                    .draw(
                        DrawSettings::unhinted(Size::unscaled(), &p.norm),
                        &mut elems,
                    )
                    .is_ok()
                {
                    l.shapes = shapes_from(&elems);
                    drawn += 1;
                }
            }
            if let Some(anch) = anchors.get(&gid) {
                l.anchors = anch.clone();
            }
            if let Some(h) = ps.as_ref().and_then(|ps| ps.hints.get(&(gid, i))) {
                l.hints = h.clone();
            }
            g.layers.push(l);
        }
        glyphs.push(g);
    }

    let gid_names: HashMap<u32, String> = index
        .iter()
        .map(|(&gid, &i)| (gid, glyphs[i].name.clone()))
        .collect();
    let kerning_pairs = collect_kerning(font, &index, &gid_names, &mut glyphs, &mut warnings);
    let mut kerning = BTreeMap::new();
    if !kerning_pairs.is_empty() {
        let pairs = sorted_pairs(kerning_pairs);
        for m in &masters {
            kerning.insert(m.id.clone(), pairs.clone());
        }
    }

    if drawn == 0 {
        warnings.push("No outlines could be drawn from this font.".into());
    }
    let mut masters = masters;
    if let Some(ps) = &ps {
        for (m, zones) in masters.iter_mut().zip(&ps.zones) {
            m.alignment_zones = zones.clone();
        }
        if ps.hinted == 1 {
            warnings.push("PostScript hints were imported for 1 glyph.".into());
        } else if ps.hinted > 1 {
            warnings.push(format!(
                "PostScript hints were imported for {} glyphs.",
                ps.hinted
            ));
        }
        if ps.zones.iter().any(|z| !z.is_empty()) {
            warnings.push("The font's blue zones became the masters' alignment zones.".into());
        }
    }
    warnings.push(
        "Compiled fonts have no editable components; outlines were imported as paths.".into(),
    );
    if variable {
        warnings.push(format!(
            "This is a variable font. Kernest drew {} masters (the default and each axis extreme that differs from it); intermediate masters and named instances beyond these are approximations.",
            masters.len()
        ));
    }
    if !keep_gdef_classes(font, &index, &mut glyphs) {
        warnings.push(
            "Glyph categories (GDEF classes) are re-derived by Kernest from names and unicodes, not imported."
                .into(),
        );
    }

    // SMO-66: GSUB as feature code (GPOS kerning and anchors are imported above).
    let decompiled = crate::feadecompile::decompile(font);
    warnings.extend(decompiled.notes);

    let info = font_info(font, upem);
    let mut out = Font {
        info,
        axes: kernest_axes,
        masters,
        instances,
        glyphs,
        kerning,
        kerning_rtl: Default::default(),
        kerning_vertical: Default::default(),
        features: decompiled.code,
        notes: String::new(),
        feature_settings: Default::default(),
        palettes: Vec::new(),
        master_palettes: Default::default(),
        filters: Vec::new(),
        variable_fonts: Vec::new(),
        export_presets: Vec::new(),
    };
    // The compiled font's shaping is its GSUB: Kernest's automatic features
    // (built from glyph names) start switched off, so exporting it again doesn't
    // add any. Kern and mark are rebuilt from the imported kerning and anchors.
    out.feature_settings.off = kernest_core::features::available(&out);
    Ok(Imported {
        font: out,
        warnings,
    })
}

/// PostScript hinting read from a CFF or CFF2 table: stem hints per (glyph id, master
/// plan) and each plan's blue zones.
struct PsHints {
    hints: HashMap<(u32, usize), Vec<kernest_core::Hint>>,
    zones: Vec<Vec<kernest_core::Zone>>,
    /// Glyphs with at least one hint.
    hinted: usize,
}

/// Collects a charstring's stem hints: `hstem`/`vstem` arrive as absolute edges, and a
/// width of -20 or -21 is a top or bottom ghost hint at the first edge.
struct StemSink(Vec<kernest_core::Hint>);

impl StemSink {
    fn stem(&mut self, horizontal: bool, a: f64, b: f64) {
        let w = b - a;
        let (width, ghost_top) = match w.round() as i64 {
            -20 => (0.0, true),
            -21 => (0.0, false),
            _ => (w, false),
        };
        let h = kernest_core::Hint {
            horizontal,
            position: a,
            width,
            ghost_top,
        };
        // The same stem may be declared again for a hint mask.
        if !self.0.contains(&h) {
            self.0.push(h);
        }
    }
}

impl skrifa::raw::ps::cs::CommandSink for StemSink {
    fn move_to(&mut self, _: skrifa::raw::types::Fixed, _: skrifa::raw::types::Fixed) {}
    fn line_to(&mut self, _: skrifa::raw::types::Fixed, _: skrifa::raw::types::Fixed) {}
    fn curve_to(
        &mut self,
        _: skrifa::raw::types::Fixed,
        _: skrifa::raw::types::Fixed,
        _: skrifa::raw::types::Fixed,
        _: skrifa::raw::types::Fixed,
        _: skrifa::raw::types::Fixed,
        _: skrifa::raw::types::Fixed,
    ) {
    }
    fn close(&mut self) {}
    fn hstem(&mut self, y: skrifa::raw::types::Fixed, dy: skrifa::raw::types::Fixed) {
        self.stem(true, y.to_f64(), dy.to_f64());
    }
    fn vstem(&mut self, x: skrifa::raw::types::Fixed, dx: skrifa::raw::types::Fixed) {
        self.stem(false, x.to_f64(), dx.to_f64());
    }
}

/// Blue zones as Kernest alignment zones: BlueValues' first pair is the baseline
/// overshoot (below its edge), the others top zones; OtherBlues are bottom zones.
fn zones_from(
    blues: &[(skrifa::raw::types::Fixed, skrifa::raw::types::Fixed)],
    other: &[(skrifa::raw::types::Fixed, skrifa::raw::types::Fixed)],
) -> Vec<kernest_core::Zone> {
    let mut zones = Vec::new();
    for (i, (a, b)) in blues.iter().enumerate() {
        let (a, b) = (a.to_f64(), b.to_f64());
        zones.push(if i == 0 {
            kernest_core::Zone {
                position: b,
                size: a - b,
            }
        } else {
            kernest_core::Zone {
                position: a,
                size: b - a,
            }
        });
    }
    for (a, b) in other {
        let (a, b) = (a.to_f64(), b.to_f64());
        zones.push(kernest_core::Zone {
            position: b,
            size: a - b,
        });
    }
    zones
}

/// Stem hints and blue zones of a CFF (static OTF) or CFF2 (variable OTF) font, read
/// at each master plan's location. `None` for TrueType fonts.
fn ps_hints(font: &FontRef, plans: &[MasterPlan]) -> Option<PsHints> {
    use skrifa::raw::ps::cff::CffFontRef;
    let cff = match (
        font.table_data(skrifa::raw::types::Tag::new(b"CFF ")),
        font.table_data(skrifa::raw::types::Tag::new(b"CFF2")),
    ) {
        (Some(d), _) => CffFontRef::new_cff(d.as_bytes(), 0, None).ok()?,
        (None, Some(d)) => CffFontRef::new_cff2(d.as_bytes(), None).ok()?,
        _ => return None,
    };
    let mut out = PsHints {
        hints: HashMap::new(),
        zones: Vec::new(),
        hinted: 0,
    };
    let mut hinted: std::collections::HashSet<u32> = Default::default();
    for (i, p) in plans.iter().enumerate() {
        let coords = p.norm.coords();
        let zones = cff
            .subfont_hinted(0, coords)
            .map(|(_, params)| zones_from(params.blues.values(), params.other_blues.values()))
            .unwrap_or_default();
        out.zones.push(zones);
        for gid in 0..cff.num_glyphs() {
            let id = GlyphId::new(gid);
            let Some(sub) = cff.subfont_index(id) else {
                continue;
            };
            let Ok(subfont) = cff.subfont(sub, coords) else {
                continue;
            };
            let mut sink = StemSink(Vec::new());
            if cff
                .evaluate_charstring(&subfont, id, coords, &mut sink)
                .is_ok()
                && !sink.0.is_empty()
            {
                hinted.insert(gid);
                out.hints.insert((gid, i), sink.0);
            }
        }
    }
    out.hinted = hinted.len();
    Some(out)
}

/// The default location plus each axis at its minimum and maximum (up to 2N+1
/// masters; an extreme that equals the default is left out).
fn master_plans(
    font: &FontRef,
    axes: &skrifa::AxisCollection,
    kernest_axes: &[Axis],
) -> Vec<MasterPlan> {
    // Master locations are design-space; skrifa draws at normalized user coordinates.
    let to_design = |tag: &str, v: f64| {
        kernest_axes
            .iter()
            .find(|a| a.tag == tag)
            .map(|a| kernest_core::designspace::user_to_design(a, v))
            .unwrap_or(v)
    };
    let defaults = || -> BTreeMap<String, f64> {
        axes.iter()
            .map(|a| {
                let tag = a.tag().to_string();
                let v = to_design(&tag, a.default_value() as f64);
                (tag, v)
            })
            .collect()
    };
    let mut plans = vec![MasterPlan {
        name: "Default".into(),
        location: defaults(),
        norm: Location::new(axes.len()),
    }];
    if axes.is_empty() {
        plans[0].name = "Regular".into();
        return plans;
    }
    for a in axes.iter() {
        let tag = a.tag().to_string();
        let label = axis_name(font, a.name_id(), tag.clone());
        for (suffix, value) in [("min", a.min_value()), ("max", a.max_value())] {
            let mut location = defaults();
            location.insert(tag.clone(), to_design(&tag, value as f64));
            // An extreme that equals the default (e.g. opsz min = default) would be a
            // second master at the same location, which breaks interpolation.
            if plans.iter().any(|p| p.location == location) {
                continue;
            }
            plans.push(MasterPlan {
                name: format!("{label} {suffix}"),
                location,
                norm: axes.location([(a.tag(), value)]),
            });
        }
    }
    plans
}

/// The avar segment map of one axis as user → design points. A compiled font only
/// keeps the *normalized* mapping, so the original design scale is gone; both sides
/// are put back on the fvar user scale, which reproduces the same interpolation.
/// An identity map becomes no map at all.
fn axis_map(font: &FontRef, a: &skrifa::Axis) -> Vec<(f64, f64)> {
    let Ok(avar) = font.avar() else {
        return Vec::new();
    };
    let Some(maps) = avar.axis_segment_maps().get(a.index()).and_then(|m| m.ok()) else {
        return Vec::new();
    };
    let (min, default, max) = (
        a.min_value() as f64,
        a.default_value() as f64,
        a.max_value() as f64,
    );
    let denorm = |n: f64| {
        if n < 0.0 {
            default + n * (default - min)
        } else {
            default + n * (max - default)
        }
    };
    let mut pts: Vec<(f64, f64)> = Vec::new();
    for m in maps.axis_value_maps() {
        let u = denorm(m.from_coordinate.get().to_f64());
        let d = denorm(m.to_coordinate.get().to_f64());
        // min == default collapses the -1 and 0 segments onto one user value.
        if pts.last().is_some_and(|(pu, _)| *pu == u) {
            continue;
        }
        pts.push((u, d));
    }
    if pts.iter().all(|(u, d)| u == d) {
        return Vec::new();
    }
    pts
}

/// The STAT axis value labels of one axis, read back as user-space names. Format 4
/// (whole-location) labels are left out; Kernest names values per axis.
fn axis_labels(font: &FontRef, tag: &str) -> Vec<AxisValue> {
    use skrifa::raw::tables::stat::{AxisValue as StatValue, AxisValueTableFlags};
    let Ok(stat) = font.stat() else {
        return Vec::new();
    };
    let Ok(axes) = stat.design_axes() else {
        return Vec::new();
    };
    let Some(idx) = axes.iter().position(|a| a.axis_tag() == tag) else {
        return Vec::new();
    };
    let idx = idx as u16;
    let Some(Ok(values)) = stat.offset_to_axis_values() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for v in values.axis_values().iter().filter_map(|v| v.ok()) {
        if v.axis_index() != Some(idx) {
            continue;
        }
        let Some(value) = v.value() else {
            continue;
        };
        let name = font
            .localized_strings(v.value_name_id())
            .english_or_first()
            .map(|s| s.to_string())
            .unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        let (min, max) = match &v {
            StatValue::Format2(f2) => (
                Some(f2.range_min_value().to_f64()),
                Some(f2.range_max_value().to_f64()),
            ),
            _ => (None, None),
        };
        out.push(AxisValue {
            name,
            value: value.to_f64(),
            min,
            max,
            elidable: v
                .flags()
                .contains(AxisValueTableFlags::ELIDABLE_AXIS_VALUE_NAME),
            linked_value: v.linked_value().map(|x| x.to_f64()),
        });
    }
    out
}

fn axis_name(font: &FontRef, name_id: StringId, fallback: String) -> String {
    font.localized_strings(name_id)
        .english_or_first()
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback)
}

fn named_instances(font: &FontRef, kernest_axes: &[Axis]) -> Vec<Instance> {
    font.named_instances()
        .iter()
        .map(|inst| {
            let coords: Vec<f32> = inst.user_coords().collect();
            let location = kernest_axes
                .iter()
                .zip(&coords)
                .map(|(a, v)| {
                    (
                        a.tag.clone(),
                        kernest_core::designspace::user_to_design(a, *v as f64),
                    )
                })
                .collect();
            let name = font
                .localized_strings(inst.subfamily_name_id())
                .english_or_first()
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Instance".into());
            Instance {
                autohint: true,
                processing: Default::default(),
                feature_parameters: Vec::new(),
                names: Default::default(),
                name,
                location,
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
            }
        })
        .collect()
}

fn global_metrics(font: &FontRef) -> Metrics {
    let d = Metrics::default();
    let hhea = font.hhea().ok();
    let os2 = font.os2().ok();
    // The typographic ascender/descender (OS/2 sTypoAscender/Descender) are what font
    // editors store; hhea often holds the larger Windows clipping metrics instead.
    let ascender = os2
        .as_ref()
        .map(|o| o.s_typo_ascender() as f64)
        .or_else(|| hhea.as_ref().map(|h| h.ascender().to_i16() as f64))
        .unwrap_or(d.ascender);
    let descender = os2
        .as_ref()
        .map(|o| o.s_typo_descender() as f64)
        .or_else(|| hhea.as_ref().map(|h| h.descender().to_i16() as f64))
        .unwrap_or(d.descender);
    let cap_height = os2
        .as_ref()
        .and_then(|o| o.s_cap_height())
        .map(|v| v as f64)
        .unwrap_or(d.cap_height);
    let x_height = os2
        .as_ref()
        .and_then(|o| o.sx_height())
        .map(|v| v as f64)
        .unwrap_or(d.x_height);
    // post italicAngle is counter-clockwise; Kernest stores the slant (positive leans right).
    let italic_angle = font
        .post()
        .map(|p| -p.italic_angle().to_f64())
        .unwrap_or(0.0);
    Metrics {
        ascender,
        cap_height,
        x_height,
        descender,
        italic_angle,
    }
}

fn font_info(font: &FontRef, upem: u16) -> FontInfo {
    let s = |id: StringId| {
        font.localized_strings(id)
            .english_or_first()
            .map(|x| x.to_string())
            .filter(|x| !x.is_empty())
    };
    let version = s(StringId::VERSION_STRING);
    let (version_major, version_minor) = parse_version(version.as_deref());
    let vendor_id = font
        .os2()
        .ok()
        .map(|o| o.ach_vend_id().to_string())
        .filter(|v| !v.trim().is_empty() && v != "\0\0\0\0");
    FontInfo {
        localized_family_names: Default::default(),
        export_kern_table: false,
        gasp: Vec::new(),
        family_name: s(StringId::FAMILY_NAME).unwrap_or_else(|| "Untitled".into()),
        units_per_em: upem,
        version_major,
        version_minor,
        designer: s(StringId::DESIGNER),
        copyright: s(StringId::COPYRIGHT_NOTICE),
        vendor_id,
        designer_url: s(StringId::DESIGNER_URL),
        manufacturer: s(StringId::MANUFACTURER),
        manufacturer_url: s(StringId::VENDOR_URL),
        license: s(StringId::LICENSE_DESCRIPTION),
        license_url: s(StringId::LICENSE_URL),
        description: s(StringId::DESCRIPTION),
        trademark: s(StringId::TRADEMARK),
        sample_text: s(StringId::SAMPLE_TEXT),
        // head.created counts seconds from 1904-01-01 (SMO-32).
        date: font
            .head()
            .ok()
            .and_then(|h| kernest_core::fontdate::from_1904_seconds(h.created().as_secs())),
        hinting: None,
        grid: None,
        use_typo_metrics: false,
        custom_parameters: Vec::new(),
        ps_hinting: None,
        control_instructions: String::new(),
        virtual_masters: Vec::new(),
        numbers: BTreeMap::new(),
        named_metrics: Vec::new(),
        stem_filters: BTreeMap::new(),
        cid: None,
        keyboard_increments: None,
        disables_automatic_alignment: false,
        disables_nice_names: false,
        glyphs_version: None,
    }
}

/// Pulls "Version 1.002" into (1, 2); defaults to (1, 0).
fn parse_version(v: Option<&str>) -> (u16, u16) {
    let Some(v) = v else { return (1, 0) };
    let num = v
        .split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .find(|p| !p.is_empty() && p.contains('.'))
        .or_else(|| {
            v.split_whitespace()
                .find(|p| p.chars().any(|c| c.is_ascii_digit()))
        });
    let Some(num) = num else { return (1, 0) };
    let mut parts = num.split('.');
    let major = parts.next().and_then(|p| p.parse().ok()).unwrap_or(1);
    let minor = parts
        .next()
        .map(|p| {
            let digits: String = p.chars().take(3).collect();
            let n: u16 = digits.parse().unwrap_or(0);
            // "002" means 2 thousandths; keep three digits as the minor value.
            n
        })
        .unwrap_or(0);
    (major, minor)
}

/// Converts drawn path elements into Kernest paths. Quadratics stay QCurve, cubics
/// stay Curve. A closed contour's final on-curve point repeats the start; dropping it
/// leaves any trailing off-curves as the closing segment back to the first node.
fn shapes_from(elems: &[PathElement]) -> Vec<Shape> {
    let mut shapes = Vec::new();
    let mut nodes: Vec<Node> = Vec::new();
    let mut start: Option<(f64, f64)> = None;
    let flush = |nodes: &mut Vec<Node>, shapes: &mut Vec<Shape>| {
        if nodes.is_empty() {
            return;
        }
        shapes.push(Shape::Path(KPath {
            closed: true,
            nodes: std::mem::take(nodes),
            locked: false,
            stroke: None,
            mask: false,
        }));
    };
    for e in elems {
        match *e {
            PathElement::MoveTo { x, y } => {
                flush(&mut nodes, &mut shapes);
                start = Some((x as f64, y as f64));
                nodes.push(Node::new(x as f64, y as f64, NodeKind::Line));
            }
            PathElement::LineTo { x, y } => {
                nodes.push(Node::new(x as f64, y as f64, NodeKind::Line))
            }
            PathElement::QuadTo { cx0, cy0, x, y } => {
                nodes.push(Node::new(cx0 as f64, cy0 as f64, NodeKind::OffCurve));
                nodes.push(Node::new(x as f64, y as f64, NodeKind::QCurve));
            }
            PathElement::CurveTo {
                cx0,
                cy0,
                cx1,
                cy1,
                x,
                y,
            } => {
                nodes.push(Node::new(cx0 as f64, cy0 as f64, NodeKind::OffCurve));
                nodes.push(Node::new(cx1 as f64, cy1 as f64, NodeKind::OffCurve));
                nodes.push(Node::new(x as f64, y as f64, NodeKind::Curve));
            }
            PathElement::Close => {
                if let (Some((sx, sy)), Some(last)) = (start, nodes.last().copied()) {
                    if last.on_curve() && last.x == sx && last.y == sy && nodes.len() > 1 {
                        // The closing point is the start point: drop the copy, and the
                        // start takes the kind of the segment arriving at it (a curve's
                        // off-curves would otherwise be followed by a line point).
                        nodes.pop();
                        nodes[0].kind = last.kind;
                    }
                }
                flush(&mut nodes, &mut shapes);
                start = None;
            }
        }
    }
    flush(&mut nodes, &mut shapes);
    shapes
}

/// Recovers kerning from GPOS PairPos: format 1 gives glyph pairs, format 2 gives
/// class kerning, which becomes kerning groups. Only the first glyph's x-advance is
/// used (horizontal kerning).
fn collect_kerning(
    font: &FontRef,
    index: &HashMap<u32, usize>,
    names: &HashMap<u32, String>,
    glyphs: &mut [Glyph],
    warnings: &mut Vec<String>,
) -> Vec<KernPair> {
    let mut pairs = Vec::new();
    let Ok(gpos) = font.gpos() else { return pairs };
    let Ok(list) = gpos.lookup_list() else {
        return pairs;
    };
    let name = |gid: u32| -> Option<String> { names.get(&gid).cloned() };
    let mut class_zero = 0;
    for lookup in list.lookups().iter().flatten() {
        // subtables() looks through extension lookups (type 9).
        let Ok(PositionSubtables::Pair(subs)) = lookup.subtables() else {
            continue;
        };
        for sub in subs.iter().flatten() {
            match sub {
                PairPos::Format1(t) => {
                    let Ok(cov) = t.coverage() else { continue };
                    let cov: Vec<u32> = cov.iter().map(|g| g.to_u32()).collect();
                    for (i, set) in t.pair_sets().iter().enumerate() {
                        let Some(&first) = cov.get(i) else { continue };
                        let Ok(set) = set else { continue };
                        let Some(left) = name(first) else { continue };
                        for rec in set.pair_value_records().iter().flatten() {
                            let Some(dx) = rec.value_record1().x_advance() else {
                                continue;
                            };
                            if dx == 0 {
                                continue;
                            }
                            if let Some(right) = name(rec.second_glyph().to_u32()) {
                                pairs.push(KernPair {
                                    left: left.clone(),
                                    right,
                                    value: dx as f64,
                                });
                            }
                        }
                    }
                }
                PairPos::Format2(t) => {
                    let (Ok(cd1), Ok(cd2)) = (t.class_def1(), t.class_def2()) else {
                        continue;
                    };
                    let values = t.class_value_records();
                    for c1 in 0..t.class1_count() {
                        for c2 in 0..t.class2_count() {
                            let Some([v1, _]) = values.get(c1, c2) else {
                                continue;
                            };
                            let Some(dx) = v1.x_advance() else { continue };
                            if dx == 0 {
                                continue;
                            }
                            if c1 == 0 || c2 == 0 {
                                class_zero += 1;
                                continue;
                            }
                            pairs.push(KernPair {
                                left: format!("@kern1_{c1}"),
                                right: format!("@kern2_{c2}"),
                                value: dx as f64,
                            });
                        }
                    }
                    for (gid, class) in cd1.iter() {
                        if class == 0 {
                            continue;
                        }
                        if let Some(&i) = index.get(&gid.to_u32()) {
                            set_group(&mut glyphs[i], true, &format!("kern1_{class}"), warnings);
                        }
                    }
                    for (gid, class) in cd2.iter() {
                        if class == 0 {
                            continue;
                        }
                        if let Some(&i) = index.get(&gid.to_u32()) {
                            set_group(&mut glyphs[i], false, &format!("kern2_{class}"), warnings);
                        }
                    }
                }
            }
        }
    }
    if class_zero > 0 {
        warnings.push(format!(
            "{class_zero} kerning value{} used class 0 (no group) and {} left out.",
            crate::plural(class_zero),
            if class_zero == 1 { "was" } else { "were" }
        ));
    }
    pairs
}

/// One GPOS mark class: the attaching anchor of each mark, and the anchor it attaches
/// to on each base, mark or ligature component (glyph id, component).
#[derive(Default)]
struct MarkClass {
    marks: BTreeMap<u32, (i16, i16)>,
    bases: BTreeMap<(u32, Option<usize>), (i16, i16)>,
}

impl MarkClass {
    fn mark(&mut self, gid: u32, a: &AnchorTable) {
        self.marks.insert(gid, (a.x_coordinate(), a.y_coordinate()));
    }

    fn base(&mut self, gid: u32, component: Option<usize>, a: &AnchorTable) {
        self.bases
            .insert((gid, component), (a.x_coordinate(), a.y_coordinate()));
    }

    /// Both classes position some mark on the same base.
    fn overlaps(&self, other: &Self) -> bool {
        self.marks.keys().any(|g| other.marks.contains_key(g))
            && self.bases.keys().any(|k| other.bases.contains_key(k))
    }
}

/// Adds a subtable's class, merging it into an earlier one with the same mark anchors
/// when that changes neither an anchor nor which class positions a pair last.
fn add_class(classes: &mut Vec<MarkClass>, new: MarkClass) {
    if new.marks.is_empty() || new.bases.is_empty() {
        return;
    }
    let target = classes.iter().position(|c| {
        c.marks == new.marks
            && new
                .bases
                .iter()
                .all(|(k, a)| c.bases.get(k).is_none_or(|b| a == b))
    });
    match target {
        Some(i) if !classes[i + 1..].iter().any(|c| c.overlaps(&new)) => {
            classes[i].bases.extend(new.bases);
        }
        _ => classes.push(new),
    }
}

/// The lookups that the features named `tags` apply directly. A lookup reached only
/// through a contextual rule must not become an anchor that applies everywhere.
fn feature_lookups(gpos: &Gpos, tags: &[&[u8; 4]]) -> BTreeSet<u16> {
    let Ok(list) = gpos.feature_list() else {
        return BTreeSet::new();
    };
    list.feature_records()
        .iter()
        .filter(|r| tags.iter().any(|t| r.feature_tag() == Tag::new(t)))
        .filter_map(|r| r.feature(list.offset_data()).ok())
        .flat_map(|f| {
            f.lookup_list_indices()
                .iter()
                .map(|i| i.get())
                .collect::<Vec<_>>()
        })
        .collect()
}

/// The classes of one mark-attachment subtable, holding the marks' anchors.
fn mark_classes(marks: &CoverageTable, array: &MarkArray, count: u16) -> Vec<MarkClass> {
    let mut classes: Vec<MarkClass> = (0..count).map(|_| MarkClass::default()).collect();
    for (gid, rec) in marks.iter().zip(array.mark_records()) {
        if let (Some(class), Ok(a)) = (
            classes.get_mut(rec.mark_class() as usize),
            rec.mark_anchor(array.offset_data()),
        ) {
            class.mark(gid.to_u32(), &a);
        }
    }
    classes
}

/// Recovers mark anchors from the GPOS mark-attachment lookups. GPOS anchors are
/// numbered per subtable, not named, so each class gets its own name (mark0, mark1, …),
/// prefixed with "_" on the mark glyph. Names are numbered in lookup order, which is
/// the order export applies them in, so a later lookup still wins.
fn collect_anchors(font: &FontRef, warnings: &mut Vec<String>) -> HashMap<u32, Vec<Anchor>> {
    let mut out: HashMap<u32, Vec<Anchor>> = HashMap::new();
    let Ok(gpos) = font.gpos() else { return out };
    let Ok(list) = gpos.lookup_list() else {
        return out;
    };
    let used = feature_lookups(&gpos, &[b"mark", b"mkmk", b"abvm", b"blwm"]);
    let mut classes = Vec::new();
    for (index, lookup) in list.lookups().iter().enumerate() {
        if !u16::try_from(index).is_ok_and(|i| used.contains(&i)) {
            continue;
        }
        let Ok(lookup) = lookup else { continue };
        let mut found: Vec<Vec<MarkClass>> = Vec::new();
        // subtables() looks through extension lookups (type 9).
        match lookup.subtables() {
            Ok(PositionSubtables::MarkToBase(subs)) => {
                for t in subs.iter().flatten() {
                    let (Ok(marks), Ok(bases), Ok(ma), Ok(ba)) = (
                        t.mark_coverage(),
                        t.base_coverage(),
                        t.mark_array(),
                        t.base_array(),
                    ) else {
                        continue;
                    };
                    let mut sub = mark_classes(&marks, &ma, t.mark_class_count());
                    for (gid, rec) in bases.iter().zip(ba.base_records().iter()) {
                        let Ok(rec) = rec else { continue };
                        let anchors = rec.base_anchors(ba.offset_data());
                        for (class, a) in sub.iter_mut().zip(anchors.iter()) {
                            if let Some(Ok(a)) = a {
                                class.base(gid.to_u32(), None, &a);
                            }
                        }
                    }
                    found.push(sub);
                }
            }
            Ok(PositionSubtables::MarkToLig(subs)) => {
                for t in subs.iter().flatten() {
                    let (Ok(marks), Ok(ligs), Ok(ma), Ok(la)) = (
                        t.mark_coverage(),
                        t.ligature_coverage(),
                        t.mark_array(),
                        t.ligature_array(),
                    ) else {
                        continue;
                    };
                    let mut sub = mark_classes(&marks, &ma, t.mark_class_count());
                    for (gid, attach) in ligs.iter().zip(la.ligature_attaches().iter()) {
                        let Ok(attach) = attach else { continue };
                        for (comp, rec) in attach.component_records().iter().enumerate() {
                            let Ok(rec) = rec else { continue };
                            let anchors = rec.ligature_anchors(attach.offset_data());
                            for (class, a) in sub.iter_mut().zip(anchors.iter()) {
                                if let Some(Ok(a)) = a {
                                    class.base(gid.to_u32(), Some(comp), &a);
                                }
                            }
                        }
                    }
                    found.push(sub);
                }
            }
            Ok(PositionSubtables::MarkToMark(subs)) => {
                for t in subs.iter().flatten() {
                    let (Ok(marks), Ok(bases), Ok(ma), Ok(ba)) = (
                        t.mark1_coverage(),
                        t.mark2_coverage(),
                        t.mark1_array(),
                        t.mark2_array(),
                    ) else {
                        continue;
                    };
                    let mut sub = mark_classes(&marks, &ma, t.mark_class_count());
                    for (gid, rec) in bases.iter().zip(ba.mark2_records().iter()) {
                        let Ok(rec) = rec else { continue };
                        let anchors = rec.mark2_anchors(ba.offset_data());
                        for (class, a) in sub.iter_mut().zip(anchors.iter()) {
                            if let Some(Ok(a)) = a {
                                class.base(gid.to_u32(), None, &a);
                            }
                        }
                    }
                    found.push(sub);
                }
            }
            _ => {}
        }
        // Within a lookup the first subtable wins; across lookups the last one does.
        for class in found.into_iter().rev().flatten() {
            add_class(&mut classes, class);
        }
    }
    // Zero-padded, so the names sort in lookup order.
    let width = classes.len().saturating_sub(1).to_string().len();
    for (i, class) in classes.iter().enumerate() {
        let name = format!("mark{i:0width$}");
        for (&gid, &(x, y)) in &class.marks {
            add_anchor(&mut out, gid, format!("_{name}"), x, y);
        }
        for (&(gid, component), &(x, y)) in &class.bases {
            let name = match component {
                Some(c) => format!("{name}_{}", c + 1),
                None => name.clone(),
            };
            add_anchor(&mut out, gid, name, x, y);
        }
    }
    if !classes.is_empty() {
        warnings.push(
            "Mark anchors were imported from GPOS with generated names (mark0, mark1, …); rename them to match your anchor scheme."
                .into(),
        );
    }
    out
}

fn add_anchor(out: &mut HashMap<u32, Vec<Anchor>>, gid: u32, name: String, x: i16, y: i16) {
    out.entry(gid).or_default().push(Anchor {
        name,
        x: x as f64,
        y: y as f64,
    });
}
