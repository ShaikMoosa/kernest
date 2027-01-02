//! Converting one master of a Kernest font to a UFO (via norad), and writing a designspace.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use kernest_core::glyphdata::Category;
use kernest_core::{Font, Instance, KernDirection, KernPair, Layer, Metrics, NodeKind, Shape};
use norad::{
    AffineTransform, Anchor, Codepoints, Component, Contour, ContourPoint, Glyph, Name, PointType,
};

fn name(s: &str) -> Result<Name, String> {
    Name::new(s).map_err(|e| format!("\"{s}\" can't be used as a glyph or group name: {e}"))
}

fn point_type(kind: NodeKind) -> PointType {
    match kind {
        NodeKind::Line => PointType::Line,
        NodeKind::Curve => PointType::Curve,
        NodeKind::QCurve => PointType::QCurve,
        NodeKind::OffCurve => PointType::OffCurve,
    }
}

/// A UFO glyph for one Kernest layer. `gname` may also be a generated glyph (such as a
/// bracket alternate), which has no code points.
/// Kernest guides as UFO guidelines: angle 0 is horizontal, 90 vertical.
fn guidelines(list: &[kernest_core::Guide]) -> Vec<norad::Guideline> {
    use norad::Line;
    list.iter()
        .map(|g| {
            let a = g.angle.rem_euclid(180.0);
            let line = if a == 0.0 {
                Line::Horizontal(g.y)
            } else if a == 90.0 {
                Line::Vertical(g.x)
            } else {
                Line::Angle {
                    x: g.x,
                    y: g.y,
                    degrees: g.angle.rem_euclid(360.0),
                }
            };
            let name = g.name.as_deref().and_then(|n| norad::Name::new(n).ok());
            norad::Guideline::new(line, name, None, None)
        })
        .collect()
}

pub fn glyph(font: &Font, gname: &str, layer: &Layer) -> Result<Glyph, String> {
    let mut out = Glyph::new(gname);
    out.width = layer.width;
    out.guidelines = guidelines(&layer.guides);
    if let Some(g) = font.glyph(gname) {
        out.codepoints = Codepoints::new(g.unicodes.iter().filter_map(|c| c.char()));
        // The colour label as UFO's mark colour ("r,g,b,a", 0–1).
        if let Some(c) = g.color_label {
            let [r, gr, b, a] = c.rgba().map(|v| f64::from(v) / 255.0);
            let f = |v: f64| format!("{}", (v * 1000.0).round() / 1000.0);
            out.lib.insert(
                "public.markColor".into(),
                plist::Value::String(format!("{},{},{},{}", f(r), f(gr), f(b), f(a))),
            );
        }
        // Glyph property overrides, under the keys glyphsLib uses.
        for (key, v) in [
            ("category", &g.category_override),
            ("subCategory", &g.subcategory_override),
            ("case", &g.case_override),
            ("script", &g.script_override),
        ] {
            if let Some(v) = v {
                out.lib.insert(
                    format!("com.schriftgestaltung.Glyphs.{key}"),
                    plist::Value::String(v.clone()),
                );
            }
        }
    }
    for s in &layer.shapes {
        match s {
            Shape::Path(p) => {
                let mut points: Vec<ContourPoint> = p
                    .nodes
                    .iter()
                    .map(|n| ContourPoint::new(n.x, n.y, point_type(n.kind), n.smooth, None, None))
                    .collect();
                if !p.closed {
                    // In a UFO an open contour starts with a "move" point.
                    if let Some(first) = points.first_mut() {
                        first.typ = PointType::Move;
                    }
                }
                out.contours.push(Contour::new(points, None));
            }
            Shape::Component {
                base, transform, ..
            } => {
                let t = AffineTransform {
                    x_scale: transform[0],
                    xy_scale: transform[1],
                    yx_scale: transform[2],
                    y_scale: transform[3],
                    x_offset: transform[4],
                    y_offset: transform[5],
                };
                out.components.push(Component::new(name(base)?, t, None));
            }
        }
    }
    // `#entry` and `#exit` only join components; they aren't positioning anchors.
    for a in layer.anchors.iter().filter(|a| !a.name.starts_with('#')) {
        out.anchors
            .push(Anchor::new(a.x, a.y, Some(name(&a.name)?), None, None));
    }
    Ok(out)
}

/// The glyphs a source writes, each with the glyph whose kerning groups it has
/// (alternates kern like the glyph they replace).
fn kern_members<'a>(src: &'a UfoSource) -> Vec<(&'a str, &'a kernest_core::Glyph)> {
    let font = src.font;
    let own = font.glyphs.iter().map(|g| (g.name.as_str(), g));
    let alternates = src
        .alternates
        .iter()
        .filter_map(|(alt, base)| Some((alt.as_str(), font.glyph(base)?)));
    own.chain(alternates).collect()
}

/// Left-to-right and right-to-left kerning as UFO groups and pairs. The compiler has
/// one table in reading order, so a glyph kerned right to left joins its groups the
/// other way round (its left group when read first), as glyphsLib does.
fn add_horizontal_kerning(src: &UfoSource, ufo: &mut norad::Font) -> Result<(), String> {
    use kernest_core::kerning::GroupSide;
    let font = src.font;
    let members = kern_members(src);
    // The glyphs a direction's pairs name, directly or through a group.
    let named = |pairs: &'_ [KernPair], direction: KernDirection| {
        let mut out: BTreeSet<&str> = BTreeSet::new();
        for p in pairs {
            for (side, edge) in [
                (&p.left, GroupSide::first(direction)),
                (&p.right, GroupSide::second(direction)),
            ] {
                out.extend(
                    members
                        .iter()
                        .filter(|(n, g)| match side.strip_prefix('@') {
                            Some(group) => edge.of(g).map(String::as_str) == Some(group),
                            None => *n == side,
                        })
                        .map(|(n, _)| *n),
                );
            }
        }
        out
    };
    // A glyph can be in one group per side, so one that kerns in both directions (a
    // period, say) keeps its left-to-right groups and takes its right-to-left pairs
    // glyph by glyph.
    let ltr = named(&src.kerning, KernDirection::Ltr);
    let mut rtl = named(&src.kerning_rtl, KernDirection::Rtl);
    let shared: BTreeSet<&str> = rtl.intersection(&ltr).copied().collect();
    rtl.retain(|n| !shared.contains(n));
    // Right-to-left groups are named apart so they don't merge with left-to-right
    // groups of the same name.
    let group_name = |group: &str, first: bool, is_rtl: bool| {
        name(&format!(
            "public.kern{}.{}{group}",
            if first { 1 } else { 2 },
            if is_rtl { "rtl." } else { "" }
        ))
    };
    let mut groups: BTreeMap<Name, Vec<Name>> = BTreeMap::new();
    for (member, g) in &members {
        let is_rtl = rtl.contains(member);
        let direction = if is_rtl {
            KernDirection::Rtl
        } else {
            KernDirection::Ltr
        };
        for (edge, first) in [
            (GroupSide::first(direction), true),
            (GroupSide::second(direction), false),
        ] {
            if let Some(group) = edge.of(g) {
                groups
                    .entry(group_name(group, first, is_rtl)?)
                    .or_default()
                    .push(name(member)?);
            }
        }
    }
    // A right-to-left pair wins over the same left-to-right one, so it goes last, the
    // more specific ones after the groups they are exceptions to.
    let mut rtl_pairs: Vec<&KernPair> = src.kerning_rtl.iter().collect();
    rtl_pairs.sort_by_key(|p| [&p.left, &p.right].map(|s| !s.starts_with('@')));
    let ordered = src.kerning.iter().map(|p| (p, false));
    for (p, is_rtl) in ordered.chain(rtl_pairs.into_iter().map(|p| (p, true))) {
        // One side as the pair names it, plus the shared glyphs of its group.
        let sides = |s: &str, first: bool| -> Result<Vec<Name>, String> {
            let Some(group) = s.strip_prefix('@') else {
                return Ok(font
                    .glyph(s)
                    .map(|_| name(s))
                    .transpose()?
                    .into_iter()
                    .collect());
            };
            let mut out = Vec::new();
            // A group nobody belongs to would be rejected by the compiler.
            let key = group_name(group, first, is_rtl)?;
            if groups.contains_key(&key) {
                out.push(key);
            }
            if is_rtl {
                let edge = if first {
                    GroupSide::first(KernDirection::Rtl)
                } else {
                    GroupSide::second(KernDirection::Rtl)
                };
                for (n, g) in &members {
                    if shared.contains(n) && edge.of(g).map(String::as_str) == Some(group) {
                        out.push(name(n)?);
                    }
                }
            }
            Ok(out)
        };
        let seconds = sides(&p.right, false)?;
        for l in sides(&p.left, true)? {
            for r in &seconds {
                ufo.kerning
                    .entry(l.clone())
                    .or_default()
                    .insert(r.clone(), p.value);
            }
        }
    }
    ufo.groups = groups;
    Ok(())
}

/// The `vkrn` feature for vertical kerning, which UFO kerning can't hold. A variable
/// font's values carry every master (in design units). Nothing is written when there
/// is no vertical kerning or the feature code already has its own `vkrn`.
fn vertical_kerning_feature(src: &UfoSource) -> Option<String> {
    use kernest_core::kerning::GroupSide;
    let font = src.font;
    if (src.kerning_vertical.is_empty() && !src.variable)
        || kernest_core::features::combined(font).contains("feature vkrn")
    {
        return None;
    }
    let exported: BTreeSet<&str> = src.layers.iter().map(|(n, _)| n.as_str()).collect();
    let members = kern_members(src);
    let glyphs_of = |side: &str, edge: GroupSide| -> Vec<&str> {
        members
            .iter()
            .filter(|(n, g)| match side.strip_prefix('@') {
                Some(group) => edge.of(g).map(String::as_str) == Some(group),
                None => *n == side,
            })
            .map(|(n, _)| *n)
            .filter(|n| exported.contains(n))
            .collect()
    };
    let value = |p: &KernPair| -> String {
        if !src.variable || font.masters.len() < 2 || font.axes.is_empty() {
            return format!("{}", p.value.round());
        }
        let per_master: Vec<String> = font
            .masters
            .iter()
            .map(|m| {
                let at: Vec<String> = font
                    .axes
                    .iter()
                    .map(|a| {
                        let v = m.location.get(&a.tag).copied().unwrap_or(a.default);
                        format!("{}={v}d", a.tag)
                    })
                    .collect();
                // Where a master lacks an exception, its group value applies.
                let v = kernest_core::kerning::pair_value(
                    font,
                    KernDirection::Vertical,
                    &m.id,
                    &p.left,
                    &p.right,
                )
                .map_or(0.0, |q| q.0);
                format!("{}:{}", at.join(","), v.round())
            })
            .collect();
        format!("({})", per_master.join(" "))
    };
    // Exceptions are written glyph by glyph, the closest first (glyph and glyph, then
    // glyph and group, then group and glyph); class pairs come after them.
    let mut pairs: Vec<&KernPair> = src.kerning_vertical.iter().collect();
    // A variable font also needs the pairs only other masters have.
    if src.variable {
        for p in font.kerning_vertical.values().flatten() {
            if !pairs.iter().any(|q| q.left == p.left && q.right == p.right) {
                pairs.push(p);
            }
        }
    }
    pairs.sort_by_key(|p| (p.left.starts_with('@'), p.right.starts_with('@')));
    let mut seen: BTreeSet<(&str, &str)> = BTreeSet::new();
    let mut lines = String::new();
    for p in pairs {
        let first = glyphs_of(&p.left, GroupSide::first(KernDirection::Vertical));
        let second = glyphs_of(&p.right, GroupSide::second(KernDirection::Vertical));
        if first.is_empty() || second.is_empty() {
            continue;
        }
        let v = value(p);
        if p.left.starts_with('@') && p.right.starts_with('@') {
            lines.push_str(&format!(
                "    pos [{}] [{}] {v};\n",
                first.join(" "),
                second.join(" ")
            ));
            continue;
        }
        for a in &first {
            for b in &second {
                if seen.insert((a, b)) {
                    lines.push_str(&format!("    pos {a} {b} {v};\n"));
                }
            }
        }
    }
    (!lines.is_empty()).then(|| format!("feature vkrn {{\n{lines}}} vkrn;\n"))
}

/// A box with a counter, used when the font has no `.notdef` glyph of its own.
pub(crate) fn notdef(metrics: &Metrics) -> Glyph {
    let mut g = Glyph::new(".notdef");
    g.width = 500.0;
    let top = metrics.cap_height.max(200.0);
    let p = |x, y| ContourPoint::new(x, y, PointType::Line, false, None, None);
    g.contours.push(Contour::new(
        vec![p(50.0, 0.0), p(450.0, 0.0), p(450.0, top), p(50.0, top)],
        None,
    ));
    g.contours.push(Contour::new(
        vec![
            p(100.0, 50.0),
            p(100.0, top - 50.0),
            p(400.0, top - 50.0),
            p(400.0, 50.0),
        ],
        None,
    ));
    g
}

/// Everything needed to write one master (or one interpolated instance) as a UFO.
pub struct UfoSource<'a> {
    pub font: &'a Font,
    pub style_name: &'a str,
    pub metrics: Metrics,
    /// Layer per glyph name, in glyph order.
    pub layers: Vec<(String, Layer)>,
    pub kerning: Vec<KernPair>,
    pub kerning_rtl: Vec<KernPair>,
    pub kerning_vertical: Vec<KernPair>,
    /// Generated glyphs (bracket alternates) and the glyph whose kerning groups they share.
    pub alternates: Vec<(String, String)>,
    /// Where this source sits in the design space (for the OS/2 weight and width class).
    pub location: BTreeMap<String, f64>,
    /// The instance this source exports, when it is one; its class and style-link
    /// overrides win over the values derived from the design-space location.
    pub instance: Option<&'a Instance>,
    /// A source of the variable font (feature tokens and conditions expand for it).
    pub variable: bool,
}

/// OS/2 weight class (1–1000) for a style: the `wght` location if the font has that
/// axis, otherwise from the style name (Thin 100 … Black 900), otherwise 400.
pub fn weight_class(font: &Font, location: &BTreeMap<String, f64>, style: &str) -> u32 {
    if let Some(a) = font.axes.iter().find(|a| a.tag == "wght") {
        // OS/2 classes are user-space; master locations are design-space.
        let d = location
            .get("wght")
            .copied()
            .unwrap_or_else(|| kernest_core::designspace::design_bounds(a).1);
        let v = kernest_core::designspace::design_to_user_beyond(a, d);
        return v.round().clamp(1.0, 1000.0) as u32;
    }
    let s: String = style
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .collect();
    const NAMES: [(&str, u32); 14] = [
        ("hairline", 100),
        ("thin", 100),
        ("extralight", 200),
        ("ultralight", 200),
        ("semibold", 600),
        ("demibold", 600),
        ("extrabold", 800),
        ("ultrabold", 800),
        ("light", 300),
        ("medium", 500),
        ("bold", 700),
        ("black", 900),
        ("heavy", 900),
        ("regular", 400),
    ];
    NAMES
        .iter()
        .find(|(n, _)| s.contains(n))
        .map(|(_, w)| *w)
        .unwrap_or(400)
}

/// OS/2 width class (1–9) from the `wdth` location (percent of normal), if the font
/// has that axis.
pub fn width_class(font: &Font, location: &BTreeMap<String, f64>) -> Option<u8> {
    let a = font.axes.iter().find(|a| a.tag == "wdth")?;
    let d = location
        .get("wdth")
        .copied()
        .unwrap_or_else(|| kernest_core::designspace::design_bounds(a).1);
    let v = kernest_core::designspace::design_to_user_beyond(a, d);
    const STEPS: [(f64, u8); 9] = [
        (50.0, 1),
        (62.5, 2),
        (75.0, 3),
        (87.5, 4),
        (100.0, 5),
        (112.5, 6),
        (125.0, 7),
        (150.0, 8),
        (200.0, 9),
    ];
    STEPS
        .iter()
        .min_by(|a, b| (a.0 - v).abs().total_cmp(&(b.0 - v).abs()))
        .map(|s| s.1)
}

fn os2_width(class: u8) -> norad::fontinfo::Os2WidthClass {
    use norad::fontinfo::Os2WidthClass::*;
    match class {
        1 => UltraCondensed,
        2 => ExtraCondensed,
        3 => Condensed,
        4 => SemiCondensed,
        6 => SemiExpanded,
        7 => Expanded,
        8 => ExtraExpanded,
        9 => UltraExpanded,
        _ => Normal,
    }
}

/// The GDEF class a glyph exports with, from its glyph data and anchors. Classes are
/// written explicitly, so a composite only receives marks when it carries attaching
/// anchors of its own (copied from its base when it is built).
fn open_type_category(font: &Font, gname: &str, layer: &Layer) -> Option<&'static str> {
    if font
        .glyph(gname)
        .is_some_and(|g| g.category() == Category::Mark)
    {
        return Some("mark");
    }
    // A glyph given the Ligature subcategory is a ligature whatever its name.
    if font
        .glyph(gname)
        .is_some_and(|g| g.subcategory_override.as_deref() == Some("Ligature"))
    {
        return Some("ligature");
    }
    let base = gname.split('.').next().unwrap_or(gname);
    let caret = layer
        .anchors
        .iter()
        .any(|a| a.name.starts_with("caret_") || a.name.starts_with("vcaret_"));
    if caret || (base.contains('_') && !base.starts_with('_')) {
        return Some("ligature");
    }
    if layer.anchors.iter().any(|a| !a.name.starts_with('_')) {
        return Some("base");
    }
    None
}

use kernest_core::hinting::MEASURED_TOLERANCE;

/// Whether `id` fits OS/2 `achVendID`: up to four characters of printable ASCII,
/// not starting with a space.
pub(crate) fn is_vendor_tag(id: &str) -> bool {
    id.len() <= 4 && !id.starts_with(' ') && id.bytes().all(|b| (0x20..=0x7e).contains(&b))
}

pub fn to_ufo(src: &UfoSource) -> Result<norad::Font, String> {
    let font = src.font;
    let mut ufo = norad::Font::new();
    let info = &mut ufo.font_info;
    // An instance can belong to a family of its own (one source, several families).
    let family = src.instance.map_or(font.info.family_name.as_str(), |i| {
        i.family(&font.info.family_name)
    });
    info.family_name = Some(family.to_string());
    info.style_name = Some(src.style_name.to_string());
    info.units_per_em = Some(u32::from(font.info.units_per_em).into());
    info.version_major = Some(i32::from(font.info.version_major));
    info.version_minor = Some(u32::from(font.info.version_minor));
    info.ascender = Some(src.metrics.ascender);
    info.descender = Some(src.metrics.descender);
    info.cap_height = Some(src.metrics.cap_height);
    info.x_height = Some(src.metrics.x_height);
    info.italic_angle = Some(-src.metrics.italic_angle);
    // Text tokens such as {{{year}}} are filled in for this font (SMO-75).
    let tokens = kernest_core::tokens::TokenValues::for_export(font, family, src.style_name)
        .at(&src.location);
    let fill = |v: &Option<String>| {
        v.as_deref()
            .map(|t| kernest_core::tokens::expand(t, &tokens))
    };
    info.copyright = fill(&font.info.copyright);
    info.open_type_name_designer = fill(&font.info.designer);
    // SMO-32: head.created; head.modified stays the export time.
    info.open_type_head_created = font
        .info
        .date
        .as_deref()
        .map(kernest_core::fontdate::to_ufo);
    info.open_type_name_designer_url = fill(&font.info.designer_url);
    info.open_type_name_manufacturer = fill(&font.info.manufacturer);
    info.open_type_name_manufacturer_url = fill(&font.info.manufacturer_url);
    info.open_type_name_license = fill(&font.info.license);
    info.open_type_name_license_url = fill(&font.info.license_url);
    info.open_type_name_description = fill(&font.info.description);
    info.trademark = fill(&font.info.trademark);
    info.open_type_name_sample_text = fill(&font.info.sample_text);
    // The compiler stops at an ID that isn't a tag; `export` says it was left out.
    info.open_type_os2_vendor_id = font.info.vendor_id.clone().filter(|v| is_vendor_tag(v));
    let inst = src.instance;
    info.open_type_os2_weight_class = Some(
        inst.and_then(|i| i.weight_class)
            .map(u32::from)
            .unwrap_or_else(|| weight_class(font, &src.location, src.style_name)),
    );
    info.open_type_os2_width_class = inst
        .and_then(|i| i.width_class)
        .map(|w| os2_width(w.clamp(1, 9) as u8))
        .or_else(|| width_class(font, &src.location).map(os2_width));
    if let Some(link) = inst.and_then(|i| i.style_link.as_ref()) {
        use norad::fontinfo::StyleMapStyle;
        // The style map groups the linked styles under one family so applications
        // can switch between them with the bold/italic buttons.
        let base = link.base.trim();
        info.style_map_family_name =
            Some(if base.is_empty() || base.eq_ignore_ascii_case("regular") {
                family.to_string()
            } else {
                format!("{family} {base}")
            });
        info.style_map_style_name = Some(match (link.bold, link.italic) {
            (true, true) => StyleMapStyle::BoldItalic,
            (true, false) => StyleMapStyle::Bold,
            (false, true) => StyleMapStyle::Italic,
            (false, false) => StyleMapStyle::Regular,
        });
    }

    // The compiler drops what a PostScript name can't hold, which for a name in
    // another script is all of it.
    if !(family.is_ascii() && src.style_name.is_ascii()) {
        info.postscript_font_name = Some(crate::cff::ps_font_name(family, src.style_name));
    }

    // Naming overrides (Glyphs naming parameters) and name table entries.
    if let Some(n) = inst.map(|i| &i.names) {
        if let Some(v) = &n.postscript_font_name {
            info.postscript_font_name = Some(kernest_core::tokens::expand(v, &tokens));
        }
        if let Some(v) = &n.compatible_full_name {
            info.open_type_name_compatible_full_name =
                Some(kernest_core::tokens::expand(v, &tokens));
        }
        if let Some(v) = &n.style_map_family_name {
            info.style_map_family_name = Some(kernest_core::tokens::expand(v, &tokens));
        }
    }
    let records = name_records(font, inst);
    if !records.is_empty() {
        info.open_type_name_records = Some(
            records
                .into_iter()
                .map(|r| norad::fontinfo::NameRecord {
                    name_id: u32::from(r.name_id),
                    platform_id: u32::from(r.platform_id),
                    encoding_id: u32::from(r.encoding_id),
                    language_id: u32::from(r.language_id),
                    string: kernest_core::tokens::expand(&r.value, &tokens),
                })
                .collect(),
        );
    }

    // PostScript hinting: zones become blue values and stems become stem snaps. The
    // master at this location supplies them; an instance between masters gets them
    // interpolated (Handbook 13.3.3), or the default master's when the masters'
    // zones or stems don't match up.
    let at_master = font.masters.iter().find(|m| m.location == src.location);
    let master = at_master.unwrap_or_else(|| kernest_core::interpolate::default_master(font));
    if !master.guides.is_empty() {
        info.guidelines = Some(guidelines(&master.guides));
    }
    let (zones, stems) = match at_master {
        Some(m) => (m.alignment_zones.clone(), m.stems.clone()),
        None => interpolated_hinting(font, &src.location)
            .unwrap_or_else(|| (master.alignment_zones.clone(), master.stems.clone())),
    };
    let (blue, other) = kernest_core::hinting::blues_from_zones(&zones);
    if !blue.is_empty() {
        info.postscript_blue_values = Some(blue);
    }
    if !other.is_empty() {
        info.postscript_other_blues = Some(other);
    }
    let h = kernest_core::hinting::stem_snaps(&stems, true);
    let v = kernest_core::hinting::stem_snaps(&stems, false);
    if !h.is_empty() {
        info.postscript_stem_snap_h = Some(h);
    }
    if !v.is_empty() {
        info.postscript_stem_snap_v = Some(v);
    }
    let v = &vertical_at(font, &src.location);
    let int = |x: Option<f64>| x.map(|x| x.round() as i32);
    info.open_type_os2_typo_ascender = int(v.typo_ascender);
    info.open_type_os2_typo_descender = int(v.typo_descender);
    info.open_type_os2_typo_line_gap = int(v.typo_line_gap);
    info.open_type_hhea_ascender = int(v.hhea_ascender);
    info.open_type_hhea_descender = int(v.hhea_descender);
    info.open_type_hhea_line_gap = int(v.hhea_line_gap);
    info.open_type_os2_win_ascent = v.win_ascent.map(|x| x.round().max(0.0) as u32);
    info.open_type_os2_win_descent = v.win_descent.map(|x| x.round().abs() as u32);
    info.postscript_underline_thickness = v.underline_thickness;
    info.postscript_underline_position = v.underline_position;
    if font.info.use_typo_metrics {
        info.open_type_os2_selection = Some(vec![7]);
    }
    // OS/2 and post settings from Glyphs custom parameters (SMO-27), the instance's
    // own winning (SMO-169; variable fonts have none). Problems are reported once for
    // the whole export; bad values are simply left out here.
    let instance = src.instance.filter(|_| !src.variable);
    let (os2, _) = kernest_core::os2params::at(font, &src.location, instance);
    if let Some(v) = os2.fs_type {
        info.open_type_os2_type = Some(v);
    }
    if let Some(p) = os2.panose {
        let d = p.map(u32::from);
        info.open_type_os2_panose = Some(norad::fontinfo::Os2Panose {
            family_type: d[0],
            serif_style: d[1],
            weight: d[2],
            proportion: d[3],
            contrast: d[4],
            stroke_variation: d[5],
            arm_style: d[6],
            letterform: d[7],
            midline: d[8],
            x_height: d[9],
        });
    }
    if let Some(v) = os2.unicode_ranges {
        info.open_type_os2_unicode_ranges = Some(v);
    }
    if let Some(v) = os2.code_page_ranges {
        info.open_type_os2_code_page_ranges = Some(v);
    }
    if let Some(v) = os2.is_fixed_pitch {
        info.postscript_is_fixed_pitch = Some(v);
    }
    let m = |key: &str| os2.metrics.get(key).map(|v| v.round() as i32);
    info.open_type_os2_strikeout_size = m("strikeoutSize");
    info.open_type_os2_strikeout_position = m("strikeoutPosition");
    info.open_type_os2_subscript_x_size = m("subscriptXSize");
    info.open_type_os2_subscript_y_size = m("subscriptYSize");
    info.open_type_os2_subscript_x_offset = m("subscriptXOffset");
    info.open_type_os2_subscript_y_offset = m("subscriptYOffset");
    info.open_type_os2_superscript_x_size = m("superscriptXSize");
    info.open_type_os2_superscript_y_size = m("superscriptYSize");
    info.open_type_os2_superscript_x_offset = m("superscriptXOffset");
    info.open_type_os2_superscript_y_offset = m("superscriptYOffset");
    if let Some(ps) = &font.info.ps_hinting {
        info.postscript_blue_scale = Some(ps.blue_scale);
        info.postscript_blue_shift = Some(ps.blue_shift);
        info.postscript_blue_fuzz = Some(ps.blue_fuzz);
        if !ps.family_blues.is_empty() {
            info.postscript_family_blues = Some(ps.family_blues.clone());
        }
        if !ps.family_other_blues.is_empty() {
            info.postscript_family_other_blues = Some(ps.family_other_blues.clone());
        }
        // Stem snaps set in Font Info win over the masters' stems.
        if !ps.stem_snap_h.is_empty() {
            info.postscript_stem_snap_h = Some(ps.stem_snap_h.clone());
        }
        if !ps.stem_snap_v.is_empty() {
            info.postscript_stem_snap_v = Some(ps.stem_snap_v.clone());
        }
    }

    // "Family Alignment Zones" gives the family blues where Font Info sets none.
    let params: Vec<kernest_core::CustomParameter> = src
        .instance
        .filter(|_| !src.variable)
        .map(|i| i.custom_parameters.clone())
        .unwrap_or_default()
        .into_iter()
        .chain(font.info.custom_parameters.iter().cloned())
        .collect();
    if let Some((blue, other)) = kernest_core::hinting::family_blues(font, &params) {
        if info.postscript_family_blues.is_none() && !blue.is_empty() {
            info.postscript_family_blues = Some(blue);
        }
        if info.postscript_family_other_blues.is_none() && !other.is_empty() {
            info.postscript_family_other_blues = Some(other);
        }
    }

    // Per-glyph stem hints: a glyph's manual hints win; otherwise they are generated
    // from its outline within the master's stem ranges. The CFF builder reads them back
    // from this lib key and places them at the start of each charstring.
    // A master without stems on an axis uses Font Info's stem snaps, else stems
    // measured from the outlines, which also become the stem snaps (SMO-71).
    let master_stems = |horizontal: bool| -> Vec<f64> {
        master
            .stems
            .iter()
            .filter(|s| s.horizontal == horizontal)
            .map(|s| s.value)
            .collect()
    };
    let (mut h_stems, mut v_stems) = (master_stems(true), master_stems(false));
    let ps = font.info.ps_hinting.as_ref();
    if h_stems.is_empty() {
        h_stems = ps.map(|p| p.stem_snap_h.clone()).unwrap_or_default();
    }
    if v_stems.is_empty() {
        v_stems = ps.map(|p| p.stem_snap_v.clone()).unwrap_or_default();
    }
    let mut tolerance = (0.0, 0.0);
    if h_stems.is_empty() || v_stems.is_empty() {
        let layers: Vec<(&str, &kernest_core::Layer)> =
            src.layers.iter().map(|(n, l)| (n.as_str(), l)).collect();
        let (h, v) = kernest_core::hinting::measure_stems(font, &layers);
        if h_stems.is_empty() && !h.is_empty() {
            tolerance.0 = MEASURED_TOLERANCE;
            info.postscript_stem_snap_h.get_or_insert_with(|| h.clone());
            h_stems = h;
        }
        if v_stems.is_empty() && !v.is_empty() {
            tolerance.1 = MEASURED_TOLERANCE;
            info.postscript_stem_snap_v.get_or_insert_with(|| v.clone());
            v_stems = v;
        }
    }
    if font
        .info
        .custom_parameters
        .iter()
        .filter(|p| !p.disabled && p.name == "Grid Spacing")
        .filter_map(|p| p.value.trim().trim_matches('"').parse::<f64>().ok())
        .any(|v| v < 1.0)
    {
        ufo.lib.insert(
            "com.kernest.fineCoordinates".into(),
            plist::Value::Boolean(true),
        );
    }
    if ps.is_some_and(|p| p.flex) {
        ufo.lib
            .insert("com.kernest.flex".into(), plist::Value::Boolean(true));
    }
    // SMO-59: a CID-keyed font's collection and glyph-to-CID mapping, for the CFF
    // builder (keyed by Kernest glyph names).
    if let Some(c) = &font.info.cid {
        let mut d = plist::Dictionary::new();
        d.insert("registry".into(), c.registry.clone().into());
        d.insert("ordering".into(), c.ordering.clone().into());
        d.insert(
            "supplement".into(),
            plist::Value::Integer(c.supplement.into()),
        );
        let map: plist::Dictionary = c
            .map
            .iter()
            .map(|(k, v)| (k.clone(), plist::Value::Integer((*v).into())))
            .collect();
        d.insert("map".into(), plist::Value::Dictionary(map));
        ufo.lib
            .insert("com.kernest.cid".into(), plist::Value::Dictionary(d));
    }
    let mut hints_lib = plist::Dictionary::new();
    // "Export PostScript Hints" switched off leaves every glyph unhinted.
    let export_hints =
        kernest_core::ttparams::flag(&params, "Export PostScript Hints").unwrap_or(true);
    let unhinted: std::collections::HashSet<&str> = font
        .glyphs
        .iter()
        .filter(|g| g.no_autohint)
        .map(|g| g.name.as_str())
        .collect();
    for (gname, layer) in src.layers.iter().filter(|_| export_hints) {
        // Already settled on the outline as the source was built.
        let mut hints = layer.hints.clone();
        // A bracket alternate follows its glyph's "never autohint".
        let base = src
            .alternates
            .iter()
            .find(|a| a.0 == *gname)
            .map_or(gname, |a| &a.1);
        if hints.is_empty() && !unhinted.contains(base.as_str()) {
            hints =
                kernest_core::hinting::auto_stems_near(font, layer, &h_stems, &v_stems, tolerance);
        }
        if hints.is_empty() {
            continue;
        }
        let arr: Vec<plist::Value> = hints
            .iter()
            .map(|h| {
                let mut d = plist::Dictionary::new();
                d.insert("horizontal".into(), plist::Value::Boolean(h.horizontal));
                d.insert("position".into(), plist::Value::Real(h.position));
                d.insert("width".into(), plist::Value::Real(h.width));
                d.insert("ghostTop".into(), plist::Value::Boolean(h.ghost_top));
                plist::Value::Dictionary(d)
            })
            .collect();
        hints_lib.insert(gname.clone(), plist::Value::Array(arr));
    }
    if !hints_lib.is_empty() {
        ufo.lib.insert(
            "com.kernest.hints".into(),
            plist::Value::Dictionary(hints_lib),
        );
    }

    let has_notdef = src.layers.iter().any(|(n, _)| n == ".notdef");
    let mut order: Vec<String> = Vec::with_capacity(src.layers.len() + 1);
    if !has_notdef {
        ufo.default_layer_mut().insert_glyph(notdef(&src.metrics));
    }
    // Glyph id 0 is always .notdef, even if the source order lists it later.
    for (gname, layer) in src.layers.iter().filter(|(n, _)| n == ".notdef") {
        ufo.default_layer_mut()
            .insert_glyph(glyph(font, gname, layer)?);
        order.push(gname.clone());
    }
    if !has_notdef {
        order.push(".notdef".into());
    }
    for (gname, layer) in src.layers.iter().filter(|(n, _)| n != ".notdef") {
        ufo.default_layer_mut()
            .insert_glyph(glyph(font, gname, layer)?);
        order.push(gname.clone());
    }
    // Reference drawings go to the "public.background" layer, as other UFO editors do.
    let backgrounds: Vec<(&String, &kernest_core::Background)> = src
        .layers
        .iter()
        .filter_map(|(n, l)| {
            l.background
                .as_ref()
                .filter(|b| !b.is_empty())
                .map(|b| (n, b))
        })
        .collect();
    if !backgrounds.is_empty() {
        let bl = ufo
            .layers
            .new_layer("public.background")
            .map_err(|e| format!("could not add the background layer: {e}"))?;
        for (gname, bg) in backgrounds {
            let mut probe = Layer::new("", 0.0);
            probe.shapes = bg.shapes.clone();
            probe.anchors = bg.anchors.clone();
            let mut g = glyph(font, gname, &probe)?;
            g.codepoints = Default::default();
            bl.insert_glyph(g);
        }
    }
    ufo.lib.insert(
        "public.glyphOrder".into(),
        plist::Value::Array(order.into_iter().map(plist::Value::String).collect()),
    );
    ufo.lib.insert(
        "com.github.googlei18n.ufo2ft.featureWriters".into(),
        feature_writers(&font.feature_settings.off),
    );
    let skip: Vec<plist::Value> = font
        .glyphs
        .iter()
        .filter(|g| !g.export)
        .map(|g| plist::Value::String(g.name.clone()))
        .collect();
    if !skip.is_empty() {
        ufo.lib
            .insert("public.skipExportGlyphs".into(), plist::Value::Array(skip));
    }

    // Production names: the compiler renames these glyphs in the compiled font.
    let mut ps_names = plist::Dictionary::new();
    for (gname, _) in &src.layers {
        // The glyph's own production name, else custom glyph data's (SMO-57).
        let custom = || {
            kernest_core::customdata::current()
                .and_then(|d| d.entry(gname).and_then(|e| e.production.clone()))
        };
        if let Some(p) = font
            .glyph(gname)
            .and_then(|g| g.production_name.clone())
            .or_else(custom)
        {
            ps_names.insert(gname.clone(), plist::Value::String(p));
        }
    }
    if !ps_names.is_empty() {
        ufo.lib.insert(
            "public.postscriptNames".into(),
            plist::Value::Dictionary(ps_names),
        );
    }

    // GDEF classes for mark attachment and ligature carets. Alternates are classed
    // like the glyph they replace.
    let mut categories = plist::Dictionary::new();
    for (gname, layer) in &src.layers {
        let from = src
            .alternates
            .iter()
            .find(|(a, _)| a == gname)
            .map(|(_, b)| b.as_str())
            .unwrap_or(gname);
        if let Some(c) = open_type_category(font, from, layer) {
            categories.insert(gname.clone(), plist::Value::String(c.into()));
        }
    }
    if !categories.is_empty() {
        ufo.lib.insert(
            "public.openTypeCategories".into(),
            plist::Value::Dictionary(categories),
        );
    }

    add_horizontal_kerning(src, &mut ufo)?;
    // Generated code plus the designer's own; a hand-written feature tag is never
    // generated, so the designer's version of a feature is the one compiled.
    ufo.features = kernest_core::features::combined_for(
        font,
        &kernest_core::featuretokens::Context {
            variable: src.variable,
            location: Some(&src.location),
        },
    )?;
    if let Some(code) = vertical_kerning_feature(src) {
        if !ufo.features.is_empty() {
            ufo.features.push('\n');
        }
        ufo.features.push_str(&code);
    }
    // Feature names and the like may hold text tokens (SMO-503).
    if ufo.features.contains("{{{") {
        ufo.features = kernest_core::tokens::expand(&ufo.features, &tokens);
    }
    add_vertical_metrics(src, &mut ufo);
    Ok(ufo)
}

/// Vertical metrics for vertical typesetting, when the font uses them: each glyph's
/// height and `public.verticalOrigin`, and the vhea values, which make fontc write
/// vhea and vmtx (and VVAR for variable fonts). Defaults follow glyphsLib: the
/// advance is typo ascender − typo descender and the origin sits at the typo
/// ascender; vhea is half the em above and below.
/// The compiler's automatic feature writers. The kerning writer appends: kerning from
/// the Kerning window goes after any hand-written `kern` code instead of being dropped
/// when the feature code has a `kern` feature (Handbook 8.2.7). The others keep the
/// compiler's defaults. A writer left out of the list doesn't run, which is how a
/// feature that is switched off stays out.
fn feature_writers(off: &std::collections::BTreeSet<String>) -> plist::Value {
    let writer = |class: &str, mode: Option<&str>| {
        let mut d = plist::Dictionary::new();
        d.insert("class".into(), plist::Value::String(class.into()));
        if let Some(mode) = mode {
            let mut opts = plist::Dictionary::new();
            opts.insert("mode".into(), plist::Value::String(mode.into()));
            d.insert("options".into(), plist::Value::Dictionary(opts));
        }
        plist::Value::Dictionary(d)
    };
    let kern = !off.contains("kern");
    let mark = !off.contains("mark");
    plist::Value::Array(
        [
            Some(writer("CursFeatureWriter", None)),
            kern.then(|| writer("KernFeatureWriter", Some("append"))),
            mark.then(|| writer("MarkFeatureWriter", None)),
            Some(writer("GdefFeatureWriter", None)),
        ]
        .into_iter()
        .flatten()
        .collect(),
    )
}

/// The masters' line spacing and underline values at `location`: each value every
/// master sets is interpolated; the others are the default master's.
/// Line spacing and underline values at a design-space location: the master there;
/// between masters, values every master sets are interpolated, the rest come from
/// the default master. Shared by the UFO and the AFM export (SMO-65).
pub fn vertical_at(font: &Font, location: &BTreeMap<String, f64>) -> kernest_core::VerticalMetrics {
    match font.masters.iter().find(|m| m.location == *location) {
        Some(m) => m.vertical,
        None => interpolated_vertical(font, location)
            .unwrap_or(kernest_core::interpolate::default_master(font).vertical),
    }
}

fn interpolated_vertical(
    font: &Font,
    location: &BTreeMap<String, f64>,
) -> Option<kernest_core::VerticalMetrics> {
    if font.masters.len() < 2 {
        return None;
    }
    let interp = kernest_core::interpolate::Interpolator::new(font, location).ok()?;
    let mut out = kernest_core::interpolate::default_master(font).vertical;
    let mut all: Vec<kernest_core::VerticalMetrics> =
        font.masters.iter().map(|m| m.vertical).collect();
    let per: Vec<Vec<Option<f64>>> = all
        .iter_mut()
        .map(|v| v.values_mut().into_iter().map(|x| *x).collect())
        .collect();
    for (i, slot) in out.values_mut().into_iter().enumerate() {
        let column: Option<Vec<Vec<f64>>> =
            per.iter().map(|vals| vals[i].map(|v| vec![v])).collect();
        if let Some(column) = column {
            *slot = Some(interp.values(&column)[0]);
        }
    }
    Some(out)
}

/// The masters' zones and stems interpolated at `location`, when every master has the
/// same number of each, in the same order (stems also on the same axis).
pub(crate) fn interpolated_hinting(
    font: &Font,
    location: &BTreeMap<String, f64>,
) -> Option<(Vec<kernest_core::Zone>, Vec<kernest_core::Stem>)> {
    let first = font.masters.first()?;
    let compatible = font.masters.iter().all(|m| {
        m.alignment_zones.len() == first.alignment_zones.len()
            && m.stems.len() == first.stems.len()
            && m.stems
                .iter()
                .zip(&first.stems)
                .all(|(a, b)| a.horizontal == b.horizontal)
    });
    if font.masters.len() < 2 || !compatible {
        return None;
    }
    let interp = kernest_core::interpolate::Interpolator::new(font, location).ok()?;
    let per: Vec<Vec<f64>> = font
        .masters
        .iter()
        .map(|m| {
            m.alignment_zones
                .iter()
                .flat_map(|z| [z.position, z.size])
                .chain(m.stems.iter().map(|s| s.value))
                .collect()
        })
        .collect();
    let v = interp.values(&per);
    let n = first.alignment_zones.len();
    let zones = (0..n)
        .map(|i| kernest_core::Zone {
            position: v[2 * i],
            size: v[2 * i + 1],
        })
        .collect();
    let stems = first
        .stems
        .iter()
        .enumerate()
        .map(|(i, s)| kernest_core::Stem {
            value: v[2 * n + i],
            ..s.clone()
        })
        .collect();
    Some((zones, stems))
}

fn add_vertical_metrics(src: &UfoSource, ufo: &mut norad::Font) {
    let font = src.font;
    if !font.uses_vertical_metrics() {
        return;
    }
    let master = font
        .masters
        .iter()
        .find(|m| m.location == src.location)
        .unwrap_or_else(|| kernest_core::interpolate::default_master(font));
    let v = &master.vertical;
    let asc = v.typo_ascender.unwrap_or(src.metrics.ascender);
    let desc = v.typo_descender.unwrap_or(src.metrics.descender);
    let half = f64::from(font.info.units_per_em) / 2.0;
    let int = |x: f64| x.round() as i32;
    let info = &mut ufo.font_info;
    info.open_type_vhea_vert_typo_ascender = Some(int(v.vhea_ascender.unwrap_or(half)));
    info.open_type_vhea_vert_typo_descender = Some(int(v.vhea_descender.unwrap_or(-half)));
    info.open_type_vhea_vert_typo_line_gap = Some(int(v.vhea_line_gap.unwrap_or(0.0)));
    let layers: BTreeMap<&str, &Layer> = src.layers.iter().map(|(n, l)| (n.as_str(), l)).collect();
    for g in ufo.default_layer_mut().iter_mut() {
        let l = layers.get(g.name().as_str());
        g.height = l.and_then(|l| l.vert_width).unwrap_or(asc - desc);
        let origin = asc - l.and_then(|l| l.vert_origin).unwrap_or(0.0);
        g.lib
            .insert("public.verticalOrigin".into(), plist::Value::Real(origin));
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// A source in a designspace: a UFO (or one layer of it, for sparse brace sources).
pub struct DsSource {
    pub file: String,
    pub style: String,
    pub location: BTreeMap<String, f64>,
    pub layer: Option<String>,
}

/// A designspace rule: use `with` instead of `glyph` inside all of `ranges`.
pub struct DsRule {
    pub glyph: String,
    pub with: String,
    pub ranges: Vec<kernest_core::AxisRange>,
}

/// A designspace (format 5) listing the axes, rules, sources and instances.
pub fn designspace(font: &Font, sources: &[DsSource], rules: &[DsRule]) -> String {
    let mut x = String::from(
        "<?xml version='1.0' encoding='UTF-8'?>\n<designspace format=\"5.0\">\n  <axes>\n",
    );
    for a in &font.axes {
        let hidden = if a.hidden { " hidden=\"1\"" } else { "" };
        let _ = write!(
            x,
            "    <axis tag=\"{}\" name=\"{}\" minimum=\"{}\" default=\"{}\" maximum=\"{}\"{hidden}",
            xml_escape(&a.tag),
            xml_escape(&a.name),
            a.min,
            a.default,
            a.max,
        );
        if a.map.is_empty() && a.labels.is_empty() {
            x.push_str("/>\n");
        } else {
            x.push_str(">\n");
            for (u, d) in &a.map {
                let _ = writeln!(x, "      <map input=\"{u}\" output=\"{d}\"/>");
            }
            if !a.labels.is_empty() {
                x.push_str("      <labels>\n");
                for l in &a.labels {
                    let _ = write!(
                        x,
                        "        <label uservalue=\"{}\" name=\"{}\"",
                        l.value,
                        xml_escape(&l.name)
                    );
                    if let Some(lo) = l.min {
                        let _ = write!(x, " userminimum=\"{lo}\"");
                    }
                    if let Some(hi) = l.max {
                        let _ = write!(x, " usermaximum=\"{hi}\"");
                    }
                    if l.elidable {
                        x.push_str(" elidable=\"true\"");
                    }
                    if let Some(linked) = l.linked_value {
                        let _ = write!(x, " linkeduservalue=\"{linked}\"");
                    }
                    x.push_str("/>\n");
                }
                x.push_str("      </labels>\n");
            }
            x.push_str("    </axis>\n");
        }
    }
    x.push_str("  </axes>\n");
    if !rules.is_empty() {
        // rclt runs after the other substitutions, rvrn (the default) before.
        let late = font.info.custom_parameters.iter().any(|p| {
            !p.disabled
                && p.name == "Feature for Feature Variations"
                && p.value
                    .trim_matches(|c: char| c == '"' || c.is_whitespace())
                    == "rclt"
        });
        x.push_str(if late {
            "  <rules processing=\"last\">\n"
        } else {
            "  <rules>\n"
        });
        for r in rules {
            let _ = write!(
                x,
                "    <rule name=\"{}\"><conditionset>",
                xml_escape(&r.with)
            );
            for range in &r.ranges {
                let Some(a) = font.axes.iter().find(|a| a.tag == range.tag) else {
                    continue;
                };
                // Open ends are left out (an open range keeps going past the axis).
                // Conditions are user-space; bracket ranges are stored in design units.
                let bound = |attr: &str, v: Option<f64>| {
                    v.map(|v| {
                        let u = kernest_core::designspace::design_to_user(a, v);
                        format!(" {attr}=\"{u}\"")
                    })
                    .unwrap_or_default()
                };
                let _ = write!(
                    x,
                    "<condition name=\"{}\"{}{}/>",
                    xml_escape(&a.name),
                    bound("minimum", range.min),
                    bound("maximum", range.max)
                );
            }
            let _ = writeln!(
                x,
                "</conditionset><sub name=\"{}\" with=\"{}\"/></rule>",
                xml_escape(&r.glyph),
                xml_escape(&r.with)
            );
        }
        x.push_str("  </rules>\n");
    }
    x.push_str("  <sources>\n");
    for (n, s) in sources.iter().enumerate() {
        let (file, style, loc) = (&s.file, &s.style, &s.location);
        let layer = s
            .layer
            .as_ref()
            .map(|l| format!(" layer=\"{}\"", xml_escape(l)))
            .unwrap_or_default();
        let _ = write!(
            x,
            "    <source filename=\"{}\" name=\"{}\" stylename=\"{}\"{layer}><location>",
            xml_escape(file),
            xml_escape(&format!("{style} {n}")),
            xml_escape(style)
        );
        for a in &font.axes {
            let d = loc
                .get(&a.tag)
                .copied()
                .unwrap_or_else(|| kernest_core::designspace::design_bounds(a).1);
            let user = if a.map.is_empty() {
                String::new()
            } else {
                format!(
                    " uservalue=\"{}\"",
                    kernest_core::designspace::design_to_user(a, d)
                )
            };
            let _ = write!(
                x,
                "<dimension name=\"{}\" xvalue=\"{d}\"{user}/>",
                xml_escape(&a.name),
            );
        }
        x.push_str("</location></source>\n");
    }
    x.push_str("  </sources>\n  <instances>\n");
    // A variable font can't reach an extrapolated instance.
    for i in font
        .instances
        .iter()
        .filter(|i| i.export && crate::within_masters(font, &i.location))
    {
        let family = i.family(&font.info.family_name);
        let _ = write!(
            x,
            "    <instance familyname=\"{}\" stylename=\"{}\" postscriptfontname=\"{}\"><location>",
            xml_escape(family),
            xml_escape(&i.name),
            xml_escape(&crate::cff::ps_font_name(family, &i.name))
        );
        for a in &font.axes {
            let d = i
                .location
                .get(&a.tag)
                .copied()
                .unwrap_or_else(|| kernest_core::designspace::design_bounds(a).1);
            let user = if a.map.is_empty() {
                String::new()
            } else {
                format!(
                    " uservalue=\"{}\"",
                    kernest_core::designspace::design_to_user(a, d)
                )
            };
            let _ = write!(
                x,
                "<dimension name=\"{}\" xvalue=\"{d}\"{user}/>",
                xml_escape(&a.name),
            );
        }
        x.push_str("</location></instance>\n");
    }
    x.push_str("  </instances>\n");
    if !font.variable_fonts.is_empty() {
        x.push_str("  <variable-fonts>\n");
        for vf in &font.variable_fonts {
            let _ = write!(
                x,
                "    <variable-font name=\"{}\" filename=\"{}\"><axis-subsets>",
                xml_escape(&vf.name),
                xml_escape(&vf.file_name)
            );
            for sub in &vf.axes {
                let Some(a) = font.axes.iter().find(|a| a.tag == sub.tag) else {
                    continue;
                };
                let _ = write!(x, "<axis-subset name=\"{}\"", xml_escape(&a.name));
                // A designspace has one mapping per axis, the font's: ranges written
                // in the setting's own user values are converted to it.
                let font_value = |v: f64| match vf.axis_mappings.get(&sub.tag) {
                    Some(map) => {
                        let own = kernest_core::designspace::remap_axis(a, map);
                        kernest_core::designspace::design_to_user(
                            a,
                            kernest_core::designspace::user_to_design(&own, v),
                        )
                    }
                    None => v,
                };
                if let Some(lo) = sub.min.map(font_value) {
                    let _ = write!(x, " userminimum=\"{lo}\"");
                }
                if let Some(hi) = sub.max.map(font_value) {
                    let _ = write!(x, " usermaximum=\"{hi}\"");
                }
                x.push_str("/>");
            }
            x.push_str("</axis-subsets></variable-font>\n");
        }
        x.push_str("  </variable-fonts>\n");
    }
    x.push_str("</designspace>\n");
    x
}

/// The name records an export writes by hand: the font's "Name Table Entry"
/// parameters, then the instance's (which replace a font record with the same ids),
/// then the instance's full name as nameID 4.
pub(crate) fn name_records(
    font: &Font,
    inst: Option<&kernest_core::Instance>,
) -> Vec<kernest_core::NameRecord> {
    let mut out: Vec<kernest_core::NameRecord> = font
        .info
        .custom_parameters
        .iter()
        .filter(|p| !p.disabled && p.name == "Name Table Entry")
        .filter_map(|p| kernest_core::NameRecord::parse(&p.value).ok())
        .collect();
    let mut put = |r: kernest_core::NameRecord| {
        out.retain(|o| {
            (o.name_id, o.platform_id, o.encoding_id, o.language_id)
                != (r.name_id, r.platform_id, r.encoding_id, r.language_id)
        });
        out.push(r);
    };
    if let Some(i) = inst {
        for r in &i.names.records {
            put(r.clone());
        }
        if let Some(full) = &i.names.full_name {
            put(kernest_core::NameRecord {
                name_id: 4,
                platform_id: 3,
                encoding_id: 1,
                language_id: 0x409,
                value: full.clone(),
            });
        }
    }
    out
}
