//! SMO-75 · Text tokens (Glyphs Handbook 18.1): `{{{name}}}` placeholders in the font's
//! name fields and Name Table Entry parameters, filled in when a font is exported, so a
//! copyright can read `© {{{year}}} {{{familyName}}}`.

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
pub struct TokenValues {
    pub family_name: String,
    pub style_name: String,
    pub year: i32,
    pub version_major: u16,
    pub version_minor: u16,
    pub designer: String,
    pub manufacturer: String,
    pub vendor_id: String,
}

impl TokenValues {
    /// The values for `font` exported as `family` `style`, in the current year.
    pub fn for_export(font: &crate::Font, family: &str, style: &str) -> Self {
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
            _ => return None,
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

/// Each `{{{token}}}` in `text`, in order: (byte range, token name).
fn tokens_in(text: &str) -> Vec<(std::ops::Range<usize>, &str)> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(start) = text[from..].find("{{{").map(|i| from + i) {
        let Some(end) = text[start + 3..].find("}}}").map(|i| start + 3 + i) else {
            break;
        };
        let name = &text[start + 3..end];
        if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            out.push((start..end + 3, name));
            from = end + 3;
        } else {
            from = start + 3;
        }
    }
    out
}

/// `text` with its known tokens filled in; unknown ones are left as they are.
pub fn expand(text: &str, values: &TokenValues) -> String {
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
pub fn unknown(text: &str) -> Vec<String> {
    let known = TokenValues::default();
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
        .flat_map(|(f, v)| unknown(v).into_iter().map(move |t| (f.to_string(), t)))
        .collect();
    for p in i
        .custom_parameters
        .iter()
        .filter(|p| !p.disabled && p.name == "Name Table Entry")
    {
        out.extend(
            unknown(&p.value)
                .into_iter()
                .map(|t| ("Name Table Entry".into(), t)),
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values() -> TokenValues {
        TokenValues {
            family_name: "MyFont".into(),
            style_name: "Bold".into(),
            year: 2026,
            version_major: 1,
            version_minor: 2,
            designer: "A. Designer".into(),
            manufacturer: "Foundry".into(),
            vendor_id: "KRNS".into(),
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
    fn unknown_and_broken_tokens_stay_as_written() {
        assert_eq!(
            expand("{{{nope}}} {{{year}}}", &values()),
            "{{{nope}}} 2026"
        );
        assert_eq!(
            unknown("{{{nope}}} {{{year}}} {{{also}}}"),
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
            assert!(unknown(t).is_empty(), "{t}");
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
