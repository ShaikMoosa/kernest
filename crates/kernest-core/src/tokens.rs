//! SMO-75 · Text tokens (Glyphs Handbook 18.1): `{{{name}}}` placeholders in the font's
//! name fields and Name Table Entry parameters, filled in when a font is exported, so a
//! copyright can read `© {{{year}}} {{{familyName}}}`.

use std::borrow::Cow;

use crate::designspace::normalize_unclamped;
use crate::interpolate::Interpolator;

/// The tokens Kernest fills in, with what each stands for (shown as help in Font Info).
pub const TOKENS: &[(&str, &str)] = &[
    (
        "familyName",
        "the family name (an instance's own family, if it has one)",
    ),
    ("styleName", "the style being exported, such as Bold"),
    ("year", "the year of the export"),
    ("version", "the version, such as 1.002"),
    ("versionMajor", "the major version number"),
    ("versionMinor", "the minor version number"),
    ("designer", "the designer"),
    ("manufacturer", "the manufacturer"),
    ("vendorID", "the four-letter vendor ID"),
];

/// What the tokens stand for in one exported font.
#[derive(Debug, Clone, Default)]
pub struct TokenValues<'a> {
    pub family_name: String,
    pub style_name: String,
    pub year: i32,
    pub version_major: u16,
    pub version_minor: u16,
    pub designer: String,
    pub manufacturer: String,
    pub vendor_id: String,
    /// The font and master that number values, glyph values and key paths are read from.
    pub source: Option<(&'a crate::Font, String)>,
    /// The design-space location, when no master is there: values are interpolated.
    pub between: Option<std::collections::BTreeMap<String, f64>>,
}

impl<'a> TokenValues<'a> {
    /// The values for `font` exported as `family` `style`, in the current year.
    pub fn for_export(font: &'a crate::Font, family: &str, style: &str) -> Self {
        let info = &font.info;
        Self {
            family_name: family.to_string(),
            style_name: style.to_string(),
            year: current_year(),
            version_major: info.version_major,
            version_minor: info.version_minor,
            designer: info.designer.clone().unwrap_or_default(),
            manufacturer: info.manufacturer.clone().unwrap_or_default(),
            vendor_id: info.vendor_id.clone().unwrap_or_default(),
            source: Some((font, crate::interpolate::default_master(font).id.clone())),
            between: None,
        }
    }

    /// Reads number values, glyph values and key paths at `location`: from the master
    /// there, or interpolated between the masters.
    pub fn at(mut self, location: &std::collections::BTreeMap<String, f64>) -> Self {
        if let Some((font, id)) = &mut self.source {
            let wanted = normalize_unclamped(font, location);
            match font
                .masters
                .iter()
                .find(|m| normalize_unclamped(font, &m.location) == wanted)
            {
                Some(m) => *id = m.id.clone(),
                None => self.between = Some(location.clone()),
            }
        }
        self
    }

    /// A number value by name (`{{{padding}}}`), a glyph's value (`{{{zero:width}}}`)
    /// or a key path into the font or master (`{{{master.metrics.xHeight}}}`).
    fn value_in_font(&self, token: &str) -> Option<String> {
        let (font, master_id) = self.source.as_ref()?;
        let number = |v: f64| format!("{}", (v * 1000.0).round() / 1000.0);
        let between = match &self.between {
            Some(at) => Some(Interpolator::new(font, at).ok()?),
            None => None,
        };
        // One number for the exported font, from its value in each master.
        let mix = |per_master: &dyn Fn(&crate::Master) -> f64| match &between {
            Some(i) => {
                let all: Vec<Vec<f64>> = font.masters.iter().map(|m| vec![per_master(m)]).collect();
                i.values(&all).first().copied().unwrap_or(0.0)
            }
            None => font
                .masters
                .iter()
                .find(|m| m.id == *master_id)
                .map_or(0.0, per_master),
        };
        if let Some((glyph, key)) = token.split_once(':') {
            let g = font.glyph(glyph)?;
            let (font, layer) = match &between {
                Some(i) => {
                    let (font, layer) = interpolated(font, i, glyph, master_id)?;
                    (Cow::Owned(font), layer)
                }
                None => (Cow::Borrowed(*font), g.layer(master_id)?.clone()),
            };
            let sides = || crate::geometry::sidebearings(&font, &layer);
            return Some(match key {
                "width" => number(layer.width),
                "lsb" => number(sides()?.0),
                "rsb" => number(sides()?.1),
                "name" => g.name.clone(),
                "unicode" => format!("{:04X}", g.unicodes.first()?.0),
                _ => return None,
            });
        }
        if let Some(values) = font.info.numbers.get(token) {
            return Some(number(mix(&|m| values.get(&m.id).copied().unwrap_or(0.0))));
        }
        let (root, path) = token.split_once('.')?;
        let mut value = match root {
            "font" => serde_json::to_value(&font.info).ok()?,
            "master" => {
                let mut master = font.masters.iter().find(|m| m.id == *master_id)?.clone();
                if between.is_some() {
                    master.metrics = crate::Metrics {
                        ascender: mix(&|m| m.metrics.ascender),
                        cap_height: mix(&|m| m.metrics.cap_height),
                        x_height: mix(&|m| m.metrics.x_height),
                        descender: mix(&|m| m.metrics.descender),
                        italic_angle: mix(&|m| m.metrics.italic_angle),
                    };
                }
                serde_json::to_value(master).ok()?
            }
            _ => return None,
        };
        for part in path.split('.') {
            value = match value {
                serde_json::Value::Object(mut map) => map.remove(part)?,
                serde_json::Value::Array(list) => list.into_iter().nth(part.parse().ok()?)?,
                _ => return None,
            };
        }
        match value {
            serde_json::Value::String(s) => Some(s),
            serde_json::Value::Number(n) => n.as_f64().map(number),
            serde_json::Value::Bool(b) => Some(b.to_string()),
            _ => None,
        }
    }

    fn get(&self, token: &str) -> Option<String> {
        Some(match token {
            "familyName" => self.family_name.clone(),
            "styleName" => self.style_name.clone(),
            "year" => self.year.to_string(),
            "version" => format!("{}.{:03}", self.version_major, self.version_minor),
            "versionMajor" => self.version_major.to_string(),
            "versionMinor" => self.version_minor.to_string(),
            "designer" => self.designer.clone(),
            "manufacturer" => self.manufacturer.clone(),
            "vendorID" => self.vendor_id.clone(),
            _ => return self.value_in_font(token),
        })
    }
}

/// The year now (UTC).
fn current_year() -> i32 {
    crate::fontdate::now()
        .get(..4)
        .and_then(|y| y.parse().ok())
        .unwrap_or(1970)
}

/// `glyph` at a location between masters, with a copy of the font in which it and
/// the glyphs its components use are at that location too (for its sidebearings).
fn interpolated(
    font: &crate::Font,
    at: &Interpolator,
    glyph: &str,
    master_id: &str,
) -> Option<(crate::Font, crate::Layer)> {
    let mut copy = font.clone();
    let mut todo = vec![glyph.to_string()];
    let mut done = std::collections::HashSet::new();
    while let Some(name) = todo.pop() {
        if !done.insert(name.clone()) {
            continue;
        }
        let layer = at.layer(font, &name).ok()?;
        todo.extend(layer.shapes.iter().filter_map(|s| match s {
            crate::Shape::Component { base, .. } => Some(base.clone()),
            _ => None,
        }));
        *copy.glyph_mut(&name)?.layer_mut(master_id)? = layer;
    }
    let layer = copy.glyph(glyph)?.layer(master_id)?.clone();
    Some((copy, layer))
}

/// Each `{{{token}}}` in `text`, in order: (byte range, token name).
fn tokens_in(text: &str) -> Vec<(std::ops::Range<usize>, &str)> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(start) = text[from..].find("{{{").map(|i| from + i) {
        let Some(end) = text[start + 3..].find("}}}").map(|i| start + 3 + i) else {
            break;
        };
        let name = &text[start + 3..end];
        if !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "_.:-".contains(c))
        {
            out.push((start..end + 3, name));
            from = end + 3;
        } else {
            from = start + 3;
        }
    }
    out
}

/// `text` with its known tokens filled in; unknown ones are left as they are.
pub fn expand(text: &str, values: &TokenValues<'_>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    for (range, name) in tokens_in(text) {
        if let Some(v) = values.get(name) {
            out.push_str(&text[last..range.start]);
            out.push_str(&v);
            last = range.end;
        }
    }
    out.push_str(&text[last..]);
    out
}

/// The tokens in `text` Kernest doesn't know, as written (`{{{name}}}`).
pub fn unknown(text: &str, known: &TokenValues<'_>) -> Vec<String> {
    tokens_in(text)
        .into_iter()
        .filter(|(_, name)| known.get(name).is_none())
        .map(|(_, name)| format!("{{{{{{{name}}}}}}}"))
        .collect()
}

/// Every unknown token in the font's name fields and Name Table Entry parameters, for
/// one export warning: (field, token).
pub fn unknown_in_font(font: &crate::Font) -> Vec<(String, String)> {
    let i = &font.info;
    let known = &TokenValues::for_export(font, "", "");
    let fields: [(&str, &Option<String>); 10] = [
        ("Copyright", &i.copyright),
        ("Trademark", &i.trademark),
        ("Designer", &i.designer),
        ("Designer URL", &i.designer_url),
        ("Manufacturer", &i.manufacturer),
        ("Manufacturer URL", &i.manufacturer_url),
        ("License", &i.license),
        ("License URL", &i.license_url),
        ("Description", &i.description),
        ("Sample text", &i.sample_text),
    ];
    let mut out: Vec<(String, String)> = fields
        .iter()
        .filter_map(|(f, v)| Some((*f, v.as_deref()?)))
        .flat_map(|(f, v)| {
            let t = unknown(v, known).into_iter();
            t.map(move |t| (f.to_string(), t))
        })
        .collect();
    for p in i
        .custom_parameters
        .iter()
        .filter(|p| !p.disabled && p.name == "Name Table Entry")
    {
        out.extend(
            unknown(&p.value, known)
                .into_iter()
                .map(|t| ("Name Table Entry".into(), t)),
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values() -> TokenValues<'static> {
        TokenValues {
            family_name: "MyFont".into(),
            style_name: "Bold".into(),
            year: 2026,
            version_major: 1,
            version_minor: 2,
            designer: "A. Designer".into(),
            manufacturer: "Foundry".into(),
            vendor_id: "KRNS".into(),
            source: None,
            between: None,
        }
    }

    #[test]
    fn tokens_are_filled_in() {
        // The ticket's example.
        assert_eq!(
            expand("© {{{year}}} {{{familyName}}}", &values()),
            "© 2026 MyFont"
        );
        assert_eq!(
            expand("{{{familyName}}} {{{styleName}}} Version {{{version}}} ({{{versionMajor}}}.{{{versionMinor}}})", &values()),
            "MyFont Bold Version 1.002 (1.2)"
        );
        assert_eq!(
            expand(
                "{{{designer}}} for {{{manufacturer}}} [{{{vendorID}}}]",
                &values()
            ),
            "A. Designer for Foundry [KRNS]"
        );
        // Every listed token is known.
        for (t, _) in TOKENS {
            assert_ne!(
                expand(&format!("{{{{{{{t}}}}}}}"), &values()),
                format!("{{{{{{{t}}}}}}}"),
                "{t}"
            );
        }
    }

    #[test]
    fn numbers_glyph_values_and_key_paths_come_from_the_master() {
        let mut font = crate::sample::lesson_font();
        let master = font.masters[0].id.clone();
        font.info
            .numbers
            .insert("padding".into(), [(master.clone(), 12.0)].into());
        let glyph = font.glyphs[0].name.clone();
        let width = font.glyphs[0].layer(&master).unwrap().width;
        let tokens = TokenValues::for_export(&font, "F", "S");
        assert_eq!(expand("{{{padding}}}", &tokens), "12");
        assert_eq!(
            expand(&format!("{{{{{{{glyph}:width}}}}}}"), &tokens),
            format!("{width}")
        );
        assert_eq!(
            expand("{{{font.familyName}}} {{{master.name}}}", &tokens),
            format!("{} {}", font.info.family_name, font.masters[0].name)
        );
        assert_eq!(unknown("{{{font.nope}}}", &tokens).len(), 1);
    }

    #[test]
    fn values_between_masters_are_interpolated() {
        let mut font = crate::sample::sample_font();
        font.axes.push(crate::model::Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        });
        font.masters[0].location = [("wght".into(), 400.0)].into();
        let first = font.masters[0].id.clone();
        let mut bold = font.masters[0].clone();
        bold.id = "bold".into();
        bold.location = [("wght".into(), 700.0)].into();
        bold.metrics.x_height += 20.0;
        let x_height = font.masters[0].metrics.x_height;
        font.masters.push(bold);
        for g in &mut font.glyphs {
            let mut layer = g.layers[0].clone();
            layer.master_id = "bold".into();
            layer.width += 100.0;
            g.layers.push(layer);
        }
        let width = font.glyph("H").unwrap().layer(&first).unwrap().width;
        font.info.numbers.insert(
            "padding".into(),
            [(first, 10.0), ("bold".into(), 30.0)].into(),
        );
        let tokens = TokenValues::for_export(&font, "F", "S").at(&[("wght".into(), 550.0)].into());
        assert_eq!(
            expand(
                "{{{padding}}} {{{H:width}}} {{{master.metrics.xHeight}}}",
                &tokens
            ),
            format!("20 {} {}", width + 50.0, x_height + 10.0)
        );
        assert!(!expand("{{{H:lsb}}}", &tokens).contains('{'));
    }

    #[test]
    fn unknown_and_broken_tokens_stay_as_written() {
        assert_eq!(
            expand("{{{nope}}} {{{year}}}", &values()),
            "{{{nope}}} 2026"
        );
        assert_eq!(
            unknown("{{{nope}}} {{{year}}} {{{also}}}", &values()),
            ["{{{nope}}}", "{{{also}}}"]
        );
        // Not tokens: unclosed, empty, spaces, only two braces.
        for t in [
            "{{{year",
            "{{{}}}",
            "{{{family name}}}",
            "{{year}}",
            "plain",
        ] {
            assert_eq!(expand(t, &values()), t);
            assert!(unknown(t, &values()).is_empty(), "{t}");
        }
        // Non-ASCII text around a token is kept.
        assert_eq!(expand("Ⓒ {{{year}}} — ü", &values()), "Ⓒ 2026 — ü");
    }

    #[test]
    fn unknown_tokens_in_a_font_are_listed_by_field() {
        let mut f = crate::sample::sample_font();
        f.info.copyright = Some("© {{{year}}} {{{studio}}}".into());
        f.info.custom_parameters.push(crate::CustomParameter {
            name: "Name Table Entry".into(),
            value: "13; {{{licence}}}".into(),
            disabled: false,
        });
        assert_eq!(
            unknown_in_font(&f),
            [
                ("Copyright".to_string(), "{{{studio}}}".to_string()),
                ("Name Table Entry".into(), "{{{licence}}}".into())
            ]
        );
        assert!(current_year() >= 2026);
    }
}
