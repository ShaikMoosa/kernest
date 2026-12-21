//! Custom parameters that change what one export builds (SMO-474, Handbook
//! appendix › Custom Parameters): feature additions, glyph switches, scaling to
//! another UPM and where the files go. A parameter Kernest can't apply is named in
//! the export report rather than passed over in silence.

use crate::model::{Codepoint, CustomParameter, Font, Shape};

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
}

/// Parameters Kernest always satisfies, whatever their value.
const ALWAYS: &[&str] = &[
    "Update Features",
    "Enforce Compatibility Check",
    "TrueType Keep GlyphOrder",
    "Decompose Brace Layers",
];

/// Parameters Kernest's compiler has no switch for.
const UNSUPPORTED: &[&str] = &[
    "Feature for Feature Variations",
    "Local Interpolation",
    "InterpolationWeightY",
    "Keep Overlapping Components",
    "Keep Transformed Components",
    "TrueType Curve Error",
    "Remove post names for webfonts",
];

/// Whether a parameter of this name changes what an export builds (or is reported).
pub fn handles(name: &str) -> bool {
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
    ];
    APPLIED.contains(&name) || UNSUPPORTED.contains(&name)
}

/// The text of a value. One read from a `.glyphs` file is kept as the property list
/// wrote it (so saving writes it back unchanged): a quoted string loses its quotes
/// and escapes here. Lists and values typed in Kernest are used as they are.
fn plain(value: &str) -> String {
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
    for p in params.iter().filter(|p| !p.disabled) {
        let text = plain(&p.value);
        let value = text.as_str();
        match p.name.as_str() {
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
            name if ALWAYS.contains(&name) => {}
            name if UNSUPPORTED.contains(&name) => warnings.push(format!(
                "{name} isn't applied: Kernest's compiler has no setting for it."
            )),
            _ => {}
        }
    }
    (out, over, warnings)
}

/// Every length in the font, scaled to a new units-per-em.
fn scale(font: &mut Font, upm: u16) {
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
    for pairs in font.kerning.values_mut() {
        for p in pairs {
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
                param("TrueType Curve Error", "0.5"),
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
}
