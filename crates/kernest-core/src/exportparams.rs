//! Custom parameters that change what one export builds (SMO-474, Handbook
//! appendix › Custom Parameters): feature additions, glyph switches, scaling to
//! another UPM and where the files go. A parameter Kernest can't apply is named in
//! the export report rather than passed over in silence.

use crate::model::{Codepoint, CustomParameter, Font, Layer, Node, NodeKind, Shape};
use std::collections::{BTreeMap, BTreeSet};

/// A name table record a naming parameter sets (SMO-501).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum NameSlot {
    /// A name ID as it is.
    Id(u16),
    /// The style's name: ID 17 where the font has one, else ID 2.
    Style,
    /// The same, in variable fonts only.
    VariableStyle,
    /// ID 6, in variable fonts only.
    VariablePostScript,
    /// ID 25, in variable fonts only.
    VariationsPrefix,
}

/// Parameters that set one name record.
const NAMING: &[(&str, NameSlot)] = &[
    ("uniqueID", NameSlot::Id(3)),
    ("versionString", NameSlot::Id(5)),
    ("styleMapStyleNames", NameSlot::Id(2)),
    ("styleNames", NameSlot::Style),
    ("preferredFamilyNames", NameSlot::Id(16)),
    ("preferredSubfamilyNames", NameSlot::Id(17)),
    ("WWSFamilyName", NameSlot::Id(21)),
    ("WWSSubfamilyName", NameSlot::Id(22)),
    ("variablePostscriptFontName", NameSlot::VariablePostScript),
    ("variationsPostScriptNamePrefix", NameSlot::VariationsPrefix),
    ("Variable Font Style Name", NameSlot::VariableStyle),
    ("variableStyleName", NameSlot::VariableStyle),
    ("Variable SubfamilyName", NameSlot::VariableStyle),
];

/// The Glyphs 3 `properties` keys that say what a naming parameter says, with that
/// parameter's name. Keys ending in "Names" hold one value per language.
pub const NAME_PROPERTIES: &[(&str, &str)] = &[
    ("uniqueID", "uniqueID"),
    ("versionString", "versionString"),
    ("styleNames", "styleNames"),
    ("styleMapStyleNames", "styleMapStyleNames"),
    ("preferredFamilyNames", "preferredFamilyNames"),
    ("preferredSubfamilyNames", "preferredSubfamilyNames"),
    ("WWSFamilyName", "WWSFamilyName"),
    ("WWSSubfamilyName", "WWSSubfamilyName"),
    ("variablePostscriptFontName", "variablePostscriptFontName"),
    (
        "variationsPostScriptNamePrefix",
        "variationsPostScriptNamePrefix",
    ),
    ("variableStyleNames", "variableStyleName"),
];

/// Switches Kernest has nothing for, with the value it already behaves as. The
/// other value is reported.
const UNSUPPORTED_SWITCHES: &[(&str, bool)] = &[
    ("Export AAT", false),
    ("Export OpenType", true),
    ("Compatible name Table", false),
    ("Italic Style Linking", false),
    ("Keep Kerning in one Lookup", false),
    ("Use Extension Kerning", false),
    ("MakeOTF Compatibility Mode", false),
    ("Use Arabic Presentation Form Unicodes", false),
    ("Optimize Variable Deltas", true),
    ("Variable Font Optimize Deltas", true),
];

/// Settings Kernest has nothing for, reported whenever they have a value.
const UNSUPPORTED_VALUES: &[&str] = &[
    "meta Table",
    "Variation Font Origin",
    "TTFAutohint binary path",
];

/// The comment that marks the feature "Optical Size" adds, so a style's replaces
/// the font's.
const SIZE_MARK: &str = "\n# Optical Size\n";

/// Every parameter SMO-501 reads.
pub const COMPILER_NAMES: &[&str] = &[
    "Has WWS Names",
    "Prevent Name ID",
    "Export Mac Name Table Entries",
    "Post Table Type",
    "Export vmtx Table",
    "Export SVG Table",
    "Disable Subroutines",
    "Optical Size",
];

/// Whether `name` is one of SMO-501's parameters.
pub fn is_compiler_parameter(name: &str) -> bool {
    COMPILER_NAMES.contains(&name)
        || UNSUPPORTED_VALUES.contains(&name)
        || NAMING.iter().any(|(n, _)| *n == name)
        || UNSUPPORTED_SWITCHES.iter().any(|(n, _)| *n == name)
}

/// What the parameters ask of the files, beyond changes to the font itself.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Overrides {
    /// "Export Folder": a subfolder of the export folder.
    pub folder: Option<String>,
    /// "Don't use Production Names".
    pub no_production_names: bool,
    /// "Save as TrueType": TTF in place of OTF.
    pub truetype: bool,
    /// "Webfont Formats": which web formats to write.
    pub woff: Option<bool>,
    pub woff2: Option<bool>,
    /// "Webfont Only": no desktop files.
    pub web_only: bool,
    /// "Ignore out of bounds instances".
    pub skip_outside_masters: bool,
    /// "DisableAllAutomaticBehaviour": no hinting, automatic features or alignment.
    pub manual: bool,
    /// "TrueType Curve Error": how far, in units, a quadratic curve may stray.
    pub curve_error: Option<f64>,
    /// "Remove post names for webfonts". `None` where the parameter isn't set.
    pub no_web_glyph_names: Option<bool>,
    /// "InterpolationWeightY": the weight an instance takes its heights from.
    pub weight_y: Option<f64>,
    /// "Local Interpolation": (design location in axis order, glyphs that use it).
    pub local: Vec<(Vec<f64>, Vec<String>)>,
    /// "Keep Transformed Components" switched off. `None` where it isn't set.
    pub decompose_transformed: Option<bool>,
    /// The naming parameters' records.
    pub names: BTreeMap<NameSlot, String>,
    /// "Prevent Name ID": records to leave out.
    pub prevent_names: BTreeSet<u16>,
    /// "Export Mac Name Table Entries".
    pub mac_names: Option<bool>,
    /// "Has WWS Names".
    pub wws: Option<bool>,
    /// "Post Table Type": 2 or 3.
    pub post_type: Option<u8>,
    /// "Export vmtx Table".
    pub vmtx: Option<bool>,
    /// "Export SVG Table".
    pub svg_table: Option<bool>,
    /// "Disable Subroutines".
    pub no_subroutines: Option<bool>,
    /// "Export COLR Table": off leaves the COLR and CPAL tables out.
    pub colr_table: Option<bool>,
    /// "Color Palette for CPAL": the palette apps show, counted from 0.
    pub cpal_palette: Option<usize>,
    /// "Color Palette for SVG": the palette SVG glyphs are drawn with.
    pub svg_palette: Option<usize>,
}

impl Overrides {
    /// An instance's own parameters, with the font's where the instance has none
    /// (the settings that aren't already part of the export options).
    pub fn over(mut self, font: &Overrides) -> Overrides {
        self.curve_error = self.curve_error.or(font.curve_error);
        self.no_web_glyph_names = self.no_web_glyph_names.or(font.no_web_glyph_names);
        self.weight_y = self.weight_y.or(font.weight_y);
        if self.local.is_empty() {
            self.local = font.local.clone();
        }
        self.decompose_transformed = self.decompose_transformed.or(font.decompose_transformed);
        for (slot, value) in &font.names {
            self.names.entry(*slot).or_insert_with(|| value.clone());
        }
        self.prevent_names.extend(&font.prevent_names);
        self.mac_names = self.mac_names.or(font.mac_names);
        self.wws = self.wws.or(font.wws);
        self.post_type = self.post_type.or(font.post_type);
        self.vmtx = self.vmtx.or(font.vmtx);
        self.svg_table = self.svg_table.or(font.svg_table);
        self.no_subroutines = self.no_subroutines.or(font.no_subroutines);
        self.colr_table = self.colr_table.or(font.colr_table);
        self.cpal_palette = self.cpal_palette.or(font.cpal_palette);
        self.svg_palette = self.svg_palette.or(font.svg_palette);
        self
    }
}

/// Parameters Kernest always satisfies, whatever their value.
const ALWAYS: &[&str] = &[
    "Update Features",
    "Enforce Compatibility Check",
    "TrueType Keep GlyphOrder",
    "Decompose Brace Layers",
    // Read by the bitmap and layered colour font exports.
    "Color Layers to SVG",
    "Color Layers to COLR",
];

/// The features a variable font can put its glyph swaps in.
const VARIATION_FEATURES: &[&str] = &["rvrn", "rclt"];

/// Whether a parameter of this name changes what an export builds (or is reported).
pub fn handles(name: &str) -> bool {
    if crate::ttparams::SETTINGS.contains(&name) {
        return true;
    }
    const APPLIED: &[&str] = &[
        "Add Class",
        "Add Prefix",
        "Add Feature",
        "Export Glyphs",
        "Reencode Glyphs",
        "Scale to UPM",
        "Export Folder",
        "Don't use Production Names",
        "Save as TrueType",
        "Webfont Formats",
        "Webfont Only",
        "Ignore out of bounds instances",
        "Propagate Anchors",
        "DisableAllAutomaticBehaviour",
        "Feature for Feature Variations",
        "Local Interpolation",
        "InterpolationWeightY",
        "Keep Overlapping Components",
        "Keep Transformed Components",
        "TrueType Curve Error",
        "Remove post names for webfonts",
    ];
    APPLIED.contains(&name) || is_compiler_parameter(name)
}

/// The text of a value. One read from a `.glyphs` file is kept as the property list
/// wrote it (so saving writes it back unchanged): a quoted string loses its quotes
/// and escapes here. Lists and values typed in Kernest are used as they are.
pub fn plain(value: &str) -> String {
    let value = value.trim();
    let Some(inner) = value
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .filter(|_| value.len() > 1)
    else {
        return value.to_string();
    };
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('0') if chars.as_str().starts_with("12") => {
                out.push('\n');
                chars.nth(1);
            }
            Some(other) => out.push(other),
            None => out.push('\\'),
        }
    }
    out.trim().to_string()
}

fn on(value: &str) -> bool {
    !matches!(value.trim(), "" | "0" | "false" | "NO" | "no")
}

fn words(value: &str) -> impl Iterator<Item = &str> {
    value
        .split([',', ';', '\n', ' ', '(', ')'])
        .map(|w| w.trim().trim_matches('"'))
        .filter(|w| !w.is_empty())
}

/// Splits `name; code` (the value of Add Class and Add Feature).
fn name_and_code(value: &str) -> Option<(&str, &str)> {
    let (name, code) = value.split_once(';')?;
    let name = name.trim().trim_start_matches('@');
    (!name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_.".contains(c)))
    .then(|| (name, code.trim()))
}

/// Applies the parameters that are switched on to a copy of the font. Warnings name
/// the ones that couldn't be applied.
pub fn apply(font: &Font, params: &[CustomParameter]) -> (Font, Overrides, Vec<String>) {
    let mut out = font.clone();
    let mut over = Overrides::default();
    let mut warnings = Vec::new();
    let bad = |p: &CustomParameter| {
        format!(
            "{}: \"{}\" isn't a value it can use.",
            p.name,
            p.value.trim()
        )
    };
    // The font's own parameters are where they belong already; moving them again
    // would take away the masters' values, which win over them.
    let fonts_own = std::ptr::eq(params, font.info.custom_parameters.as_slice());
    for p in params.iter().filter(|p| !p.disabled) {
        let text = plain(&p.value);
        let value = text.as_str();
        match p.name.as_str() {
            // TrueType hinting settings (SMO-498): the export reads them from the
            // font, so a style's takes the place of the font's and the masters'.
            name if crate::ttparams::SETTINGS.contains(&name) => {
                if fonts_own {
                    continue;
                }
                out.info.custom_parameters.retain(|q| q.name != name);
                out.info.custom_parameters.push(p.clone());
                for m in &mut out.masters {
                    m.custom_parameters.retain(|q| q.name != name);
                }
            }
            "Add Class" => match name_and_code(value) {
                Some((name, code)) => {
                    let code = code.trim_start_matches('[').trim_end_matches([']', ';']);
                    out.features = format!("@{name} = [{code}];\n{}", out.features);
                }
                None => warnings.push(bad(p)),
            },
            "Add Prefix" => {
                // "name; code" as Glyphs writes it, or just code.
                let code = name_and_code(value).map_or(value, |(_, code)| code);
                out.features = format!("{code}\n{}", out.features);
            }
            "Add Feature" => match name_and_code(value) {
                Some((tag, code)) if tag.len() == 4 => {
                    out.features
                        .push_str(&format!("\nfeature {tag} {{\n{code}\n}} {tag};\n"));
                }
                _ => warnings.push(bad(p)),
            },
            "Export Glyphs" => {
                for name in words(value) {
                    if let Some(g) = out.glyphs.iter_mut().find(|g| g.name == name) {
                        g.export = true;
                    }
                }
            }
            "Reencode Glyphs" => {
                for entry in value.split([',', ';', '\n', '(', ')']) {
                    let entry = entry.trim().trim_matches('"');
                    if entry.is_empty() {
                        continue;
                    }
                    let parsed = entry.split_once('=').and_then(|(name, code)| {
                        let codes: Option<Vec<Codepoint>> = code
                            .split_whitespace()
                            .map(|c| u32::from_str_radix(c, 16).ok().map(Codepoint))
                            .collect();
                        codes.map(|c| (name.trim(), c))
                    });
                    match parsed {
                        Some((name, codes)) if out.glyph(name).is_some() => {
                            // A code point belongs to one glyph.
                            for g in &mut out.glyphs {
                                g.unicodes.retain(|c| !codes.contains(c));
                            }
                            if let Some(g) = out.glyphs.iter_mut().find(|g| g.name == name) {
                                g.unicodes = codes;
                            }
                        }
                        _ => warnings.push(bad(p)),
                    }
                }
            }
            "Scale to UPM" => match value.parse::<u16>() {
                Ok(upm) if (16..=16384).contains(&upm) => scale(&mut out, upm),
                _ => warnings.push(bad(p)),
            },
            "Export Folder" => {
                let safe = !value.is_empty()
                    && !value.contains("..")
                    && !value.contains(':')
                    && !value.starts_with(['/', '\\']);
                if safe {
                    over.folder = Some(value.to_string());
                } else {
                    warnings.push(bad(p));
                }
            }
            "Don't use Production Names" => over.no_production_names = on(value),
            "Save as TrueType" => over.truetype = on(value),
            "Webfont Formats" => {
                let list: Vec<String> = words(value).map(str::to_ascii_lowercase).collect();
                over.woff = Some(list.iter().any(|f| f == "woff"));
                over.woff2 = Some(list.iter().any(|f| f == "woff2"));
            }
            "Webfont Only" => over.web_only = on(value),
            "Ignore out of bounds instances" => over.skip_outside_masters = on(value),
            "DisableAllAutomaticBehaviour" => {
                if on(value) {
                    over.manual = true;
                    out.feature_settings.automatic.clear();
                    for g in &mut out.glyphs {
                        for l in &mut g.layers {
                            for s in &mut l.shapes {
                                if let Shape::Component { align, .. } = s {
                                    *align = false;
                                }
                            }
                        }
                    }
                }
            }
            "TrueType Curve Error" => match value.parse::<f64>() {
                Ok(e) if (0.05..=100.0).contains(&e) => over.curve_error = Some(e),
                _ => warnings.push(bad(p)),
            },
            "Remove post names for webfonts" => over.no_web_glyph_names = Some(on(value)),
            "InterpolationWeightY" => match value.parse::<f64>() {
                Ok(w) if w.is_finite() => over.weight_y = Some(w),
                _ => warnings.push(bad(p)),
            },
            "Local Interpolation" => match local_interpolation(value) {
                Some(entry) => over.local.push(entry),
                None => warnings.push(bad(p)),
            },
            // The export's glyph swaps read this from the font (see the designspace).
            "Feature for Feature Variations" => {
                if !VARIATION_FEATURES.contains(&value) {
                    warnings.push(format!(
                        "{}: glyph swaps can only go in {}; they stay in rvrn.",
                        p.name,
                        VARIATION_FEATURES.join(" or ")
                    ));
                }
            }
            "Keep Transformed Components" => over.decompose_transformed = Some(!on(value)),
            // Overlapping components are never taken apart, so only "off" differs.
            "Keep Overlapping Components" => {
                if !on(value) {
                    warnings.push(format!(
                        "{}: Kernest always keeps overlapping components.",
                        p.name
                    ));
                }
            }
            "Has WWS Names" => over.wws = Some(on(value)),
            "Prevent Name ID" => match value.parse::<u16>() {
                Ok(id) => {
                    over.prevent_names.insert(id);
                }
                Err(_) => warnings.push(bad(p)),
            },
            "Export Mac Name Table Entries" => over.mac_names = Some(on(value)),
            "Post Table Type" => match value {
                "2" => over.post_type = Some(2),
                "3" => over.post_type = Some(3),
                _ => warnings.push(bad(p)),
            },
            "Export vmtx Table" => over.vmtx = Some(on(value)),
            "Export SVG Table" => over.svg_table = Some(on(value)),
            "Disable Subroutines" => over.no_subroutines = Some(on(value)),
            "Export COLR Table" => over.colr_table = Some(on(value)),
            "Color Palette for CPAL" => match value.parse() {
                Ok(i) => over.cpal_palette = Some(i),
                Err(_) => warnings.push(bad(p)),
            },
            "Color Palette for SVG" => match value.parse() {
                Ok(i) => over.svg_palette = Some(i),
                Err(_) => warnings.push(bad(p)),
            },
            "Optical Size" => match size_feature(value) {
                Some(feature) => {
                    remove_size_feature(&mut out.features);
                    out.features.push_str(SIZE_MARK);
                    out.features.push_str(&feature);
                }
                None => warnings.push(bad(p)),
            },
            name if ALWAYS.contains(&name) => {}
            name => {
                if let Some((_, slot)) = NAMING.iter().find(|(n, _)| *n == name) {
                    if value.is_empty() {
                        warnings.push(bad(p));
                    } else {
                        over.names.insert(*slot, value.to_string());
                    }
                } else if UNSUPPORTED_VALUES.contains(&name)
                    || UNSUPPORTED_SWITCHES
                        .iter()
                        .any(|(n, kept)| *n == name && on(value) != *kept)
                {
                    warnings.push(unsupported(name));
                }
            }
        }
    }
    (out, over, warnings)
}

/// The report line for a parameter nothing here can apply.
pub fn unsupported(name: &str) -> String {
    format!("{name} isn't applied: Kernest's compiler has no setting for it.")
}

/// Takes out the block "Optical Size" added, and nothing around it.
fn remove_size_feature(features: &mut String) {
    const END: &str = "} size;\n";
    let Some(at) = features.find(SIZE_MARK) else {
        return;
    };
    if let Some(end) = features[at..].find(END) {
        features.replace_range(at..at + end + END.len(), "");
    }
}

/// `design size; subfamily ID; range start; range end; menu name`, sizes in
/// decipoints, as the OpenType `size` feature. A lone design size is allowed.
fn size_feature(value: &str) -> Option<String> {
    let mut parts = value.split(';').map(str::trim);
    let size: u16 = parts.next()?.parse().ok().filter(|s| *s > 0)?;
    let mut number = || match parts.next() {
        Some("") | None => Some(0),
        Some(v) => v.parse::<u16>().ok(),
    };
    let (family, start, end) = (number()?, number()?, number()?);
    let name = parts.next().unwrap_or_default();
    if name.contains(['"', '\\', '\n']) || start > end {
        return None;
    }
    let mut out = if family == 0 {
        format!("feature size {{\n  parameters {size} 0;\n")
    } else {
        format!("feature size {{\n  parameters {size} {family} {start} {end};\n")
    };
    if family != 0 && !name.is_empty() {
        out.push_str(&format!("  sizemenuname \"{name}\";\n"));
    }
    out.push_str("} size;\n");
    Some(out)
}

/// `120; include: a, g, s`: one value per axis, then the glyphs.
fn local_interpolation(value: &str) -> Option<(Vec<f64>, Vec<String>)> {
    let (values, glyphs) = value.split_once("include:")?;
    let values: Vec<f64> = values
        .split([';', ','])
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| v.parse().ok().filter(|v: &f64| v.is_finite()))
        .collect::<Option<_>>()?;
    let glyphs: Vec<String> = words(glyphs).map(str::to_string).collect();
    (!values.is_empty() && !glyphs.is_empty()).then_some((values, glyphs))
}

/// Redraws a layer's cubic curves as TrueType quadratics within `tolerance` units.
pub fn to_quadratic(layer: &mut Layer, tolerance: f64) {
    for shape in &mut layer.shapes {
        let Shape::Path(path) = shape else {
            continue;
        };
        let n = path.nodes.len();
        let mut dropped = vec![false; n];
        let mut curves: Vec<Option<Vec<Node>>> = vec![None; n];
        for (i, curve) in curves.iter_mut().enumerate() {
            // The two handles and the point before them; a closed path wraps round.
            if path.nodes[i].kind != NodeKind::Curve || n < 4 || (!path.closed && i < 3) {
                continue;
            }
            let at = |back: usize| (i + n - back) % n;
            let (h1, h2) = (at(2), at(1));
            if path.nodes[h1].kind != NodeKind::OffCurve
                || path.nodes[h2].kind != NodeKind::OffCurve
            {
                continue;
            }
            let point = |j: usize| kurbo::Point::new(path.nodes[j].x, path.nodes[j].y);
            let cubic = kurbo::CubicBez::new(point(at(3)), point(h1), point(h2), point(i));
            let Some(spline) = cubic.approx_spline(tolerance) else {
                continue;
            };
            let points = spline.points();
            let handles = points[1..points.len() - 1].iter().map(|p| Node {
                x: p.x,
                y: p.y,
                kind: NodeKind::OffCurve,
                smooth: false,
                g2: false,
            });
            let mut end = path.nodes[i];
            end.kind = NodeKind::QCurve;
            *curve = Some(handles.chain([end]).collect());
            dropped[h1] = true;
            dropped[h2] = true;
        }
        path.nodes = (0..n)
            .flat_map(|i| match curves[i].take() {
                Some(curve) => curve,
                None if dropped[i] => Vec::new(),
                None => vec![path.nodes[i]],
            })
            .collect();
    }
}

/// Every length in the font, scaled to a new units-per-em.
pub fn scale(font: &mut Font, upm: u16) {
    let k = f64::from(upm) / f64::from(font.info.units_per_em.max(1));
    if (k - 1.0).abs() < f64::EPSILON {
        return;
    }
    let r = |v: f64| (v * k).round();
    font.info.units_per_em = upm;
    for g in &mut font.glyphs {
        for l in &mut g.layers {
            l.width = r(l.width);
            l.vert_width = l.vert_width.map(r);
            l.vert_origin = l.vert_origin.map(r);
            for s in &mut l.shapes {
                match s {
                    Shape::Path(p) => {
                        for n in &mut p.nodes {
                            n.x = r(n.x);
                            n.y = r(n.y);
                        }
                    }
                    Shape::Component { transform, .. } => {
                        transform[4] = r(transform[4]);
                        transform[5] = r(transform[5]);
                    }
                }
            }
            for a in &mut l.anchors {
                a.x = r(a.x);
                a.y = r(a.y);
            }
            for h in &mut l.hints {
                h.position = r(h.position);
                h.width = r(h.width);
            }
        }
    }
    for v in font
        .info
        .named_metrics
        .iter_mut()
        .flat_map(|m| m.values.values_mut())
    {
        v.position = r(v.position);
        v.size = r(v.size);
    }
    for m in &mut font.masters {
        let x = &mut m.metrics;
        x.ascender = r(x.ascender);
        x.cap_height = r(x.cap_height);
        x.x_height = r(x.x_height);
        x.descender = r(x.descender);
        for z in &mut m.alignment_zones {
            z.position = r(z.position);
            z.size = r(z.size);
        }
        for s in &mut m.stems {
            s.value = r(s.value);
        }
        let v = &mut m.vertical;
        for value in [
            &mut v.typo_ascender,
            &mut v.typo_descender,
            &mut v.typo_line_gap,
            &mut v.hhea_ascender,
            &mut v.hhea_descender,
            &mut v.hhea_line_gap,
            &mut v.win_ascent,
            &mut v.win_descent,
            &mut v.underline_thickness,
            &mut v.underline_position,
            &mut v.vhea_ascender,
            &mut v.vhea_descender,
            &mut v.vhea_line_gap,
        ] {
            *value = value.map(r);
        }
    }
    for table in font.kerning_tables_mut() {
        for p in table.values_mut().flatten() {
            p.value = r(p.value);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    fn param(name: &str, value: &str) -> CustomParameter {
        CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        }
    }

    #[test]
    fn features_and_glyphs_change() {
        let mut f = sample_font();
        f.glyph_mut("H").unwrap().export = false;
        let (out, _, warnings) = apply(
            &f,
            &[
                param("Add Class", "Round; O o"),
                param("Add Feature", "ss01; sub H by I;"),
                param("Add Prefix", "languagesystem DFLT dflt;"),
                param("Export Glyphs", "H"),
                param("Reencode Glyphs", "I=0041 0061"),
            ],
        );
        assert!(warnings.is_empty(), "{warnings:?}");
        assert!(out.features.contains("@Round = [O o];"));
        assert!(out
            .features
            .contains("feature ss01 {\nsub H by I;\n} ss01;"));
        assert!(out.glyph("H").unwrap().export);
        assert_eq!(
            out.glyph("I").unwrap().unicodes,
            vec![Codepoint(0x41), Codepoint(0x61)]
        );
        assert!(out.glyph("A").unwrap().unicodes.is_empty());
    }

    #[test]
    fn values_quoted_by_a_glyphs_file_are_read() {
        let (out, over, warnings) = apply(
            &sample_font(),
            &[
                param("Add Class", "\"Round; O o\""),
                param("Add Feature", "\"ss01;\\012sub H by I;\""),
                param("Export Folder", "\"Web Fonts\""),
            ],
        );
        assert!(warnings.is_empty(), "{warnings:?}");
        assert!(out.features.contains("@Round = [O o];"));
        assert!(out
            .features
            .contains("feature ss01 {\nsub H by I;\n} ss01;"));
        assert_eq!(over.folder.as_deref(), Some("Web Fonts"));
    }

    #[test]
    fn scaling_reaches_outlines_metrics_and_kerning() {
        let f = sample_font();
        let (out, _, warnings) = apply(&f, &[param("Scale to UPM", "2000")]);
        assert!(warnings.is_empty());
        assert_eq!(out.info.units_per_em, 2000);
        assert_eq!(out.masters[0].metrics.cap_height, 1400.0);
        assert_eq!(out.glyph("H").unwrap().layers[0].width, 1360.0);
        assert_eq!(out.kerning[&out.masters[0].id][0].value, -120.0);
        out.validate().unwrap();
    }

    #[test]
    fn compiler_settings_are_read() {
        let (_, over, warnings) = apply(
            &sample_font(),
            &[
                param("TrueType Curve Error", "0.6"),
                param("Remove post names for webfonts", "1"),
                param("InterpolationWeightY", "90"),
                param("Local Interpolation", "\"120; include: a, g, s\""),
                param("Keep Transformed Components", "0"),
                param("Keep Overlapping Components", "1"),
                param("Feature for Feature Variations", "rclt"),
            ],
        );
        assert!(warnings.is_empty(), "{warnings:?}");
        assert_eq!((over.curve_error, over.weight_y), (Some(0.6), Some(90.0)));
        assert_eq!(
            (over.no_web_glyph_names, over.decompose_transformed),
            (Some(true), Some(true))
        );
        assert_eq!(
            over.local,
            vec![(vec![120.0], vec!["a".into(), "g".into(), "s".into()])]
        );
        let (_, _, warnings) = apply(
            &sample_font(),
            &[param("Feature for Feature Variations", "rlig")],
        );
        assert_eq!(warnings.len(), 1, "{warnings:?}");
    }

    #[test]
    fn a_style_can_switch_a_font_setting_off() {
        let read = |post: &str, keep: &str| {
            let params = [
                param("Remove post names for webfonts", post),
                param("Keep Transformed Components", keep),
            ];
            apply(&sample_font(), &params).1
        };
        let both = |o: Overrides| (o.no_web_glyph_names, o.decompose_transformed);
        let (font, style) = (read("1", "0"), read("0", "1"));
        assert_eq!(both(style.over(&font)), (Some(false), Some(false)));
        // A style that says nothing takes the font's.
        assert_eq!(
            both(Overrides::default().over(&font)),
            (Some(true), Some(true))
        );
    }

    #[test]
    fn cubic_curves_become_quadratic_ones() {
        let o = |x, y| Node::new(x, y, NodeKind::OffCurve);
        let c = |x, y| Node::new(x, y, NodeKind::Curve);
        // A closed path whose last curve wraps round to the first point.
        let mut layer = Layer::new("m01", 500.0);
        layer.shapes.push(Shape::Path(crate::model::Path {
            name: String::new(),
            closed: true,
            nodes: vec![
                c(0.0, 0.0),
                o(0.0, 275.0),
                o(225.0, 500.0),
                c(500.0, 500.0),
                o(500.0, 225.0),
                o(275.0, 0.0),
            ],
            locked: false,
            stroke: None,
            mask: false,
        }));
        let nodes = |e: f64| {
            let mut l = layer.clone();
            to_quadratic(&mut l, e);
            let Shape::Path(p) = &l.shapes[0] else {
                panic!("a path")
            };
            p.nodes.clone()
        };
        let (fine, rough) = (nodes(0.5), nodes(50.0));
        assert!(fine.len() > rough.len(), "{} {}", fine.len(), rough.len());
        assert!(fine.iter().all(|n| n.kind != NodeKind::Curve));
        let on: Vec<(f64, f64)> = fine
            .iter()
            .filter(|n| n.kind == NodeKind::QCurve)
            .map(|n| (n.x, n.y))
            .collect();
        assert_eq!(on, [(0.0, 0.0), (500.0, 500.0)]);
    }

    #[test]
    fn file_settings_and_reports() {
        let (_, over, warnings) = apply(
            &sample_font(),
            &[
                param("Export Folder", "Web"),
                param("Webfont Formats", "woff2"),
                param("Webfont Only", "1"),
                param("Save as TrueType", "1"),
                param("Don't use Production Names", "1"),
                param("Ignore out of bounds instances", "1"),
                param("TrueType Curve Error", "lots"),
                param("Update Features", "1"),
                param("Scale to UPM", "7"),
            ],
        );
        assert_eq!(over.folder.as_deref(), Some("Web"));
        assert_eq!((over.woff, over.woff2), (Some(false), Some(true)));
        assert!(over.web_only && over.truetype && over.no_production_names);
        assert_eq!(warnings.len(), 2, "{warnings:?}");
        let (_, over, warnings) = apply(&sample_font(), &[param("Export Folder", "..\\up")]);
        assert!(over.folder.is_none() && warnings.len() == 1);
    }

    #[test]
    fn naming_and_table_parameters_are_read_or_reported() {
        let (out, over, warnings) = apply(
            &sample_font(),
            &[
                param("preferredFamilyNames", "Kern Pro"),
                param("Prevent Name ID", "16"),
                param("Prevent Name ID", "17"),
                param("Post Table Type", "3"),
                param("Optical Size", "100; 1; 80; 139; Text"),
                // What Kernest already does says nothing.
                param("Export AAT", "0"),
                param("Optimize Variable Deltas", "1"),
            ],
        );
        assert!(warnings.is_empty(), "{warnings:?}");
        assert_eq!(over.names[&NameSlot::Id(16)], "Kern Pro");
        assert_eq!(over.prevent_names, BTreeSet::from([16, 17]));
        assert_eq!(over.post_type, Some(3));
        assert!(out.features.contains(
            "feature size {\n  parameters 100 1 80 139;\n  sizemenuname \"Text\";\n} size;"
        ));
        let unsupported = [
            param("Export AAT", "1"),
            param("Export OpenType", "0"),
            param("Optimize Variable Deltas", "0"),
            param("meta Table", "x"),
            param("Variation Font Origin", "Bold"),
            param("TTFAutohint binary path", "C:/x.exe"),
            param("Use Extension Kerning", "1"),
        ];
        let (_, _, warnings) = apply(&sample_font(), &unsupported);
        assert_eq!(warnings.len(), unsupported.len(), "{warnings:?}");
        assert!(unsupported.iter().all(|p| handles(&p.name)));
        let (_, _, warnings) = apply(&sample_font(), &[param("Optical Size", "big")]);
        assert_eq!(warnings.len(), 1);
        // A style's size replaces the font's and leaves what came after it.
        let params = [
            param("Optical Size", "100"),
            param("Add Feature", "ss01; sub H by I;"),
        ];
        let (font, _, _) = apply(&sample_font(), &params);
        let (style, _, _) = apply(&font, &[param("Optical Size", "240")]);
        assert_eq!(style.features.matches("feature size").count(), 1);
        assert!(style.features.contains("parameters 240 0;"));
        assert!(style.features.contains("feature ss01 {"));
    }
}
