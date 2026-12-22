//! File › Compare Family (SMO-465): the settings that should agree across the fonts
//! of a family, and where the open fonts differ in them.

use serde::Serialize;

use crate::model::Font;

/// The most missing glyph names listed for one font.
const NAMES_SHOWN: usize = 12;

#[derive(Debug, Serialize, PartialEq)]
pub struct FamilyRow {
    /// Which setting (the app names it).
    pub key: &'static str,
    /// One value per font, in the order given; empty where a font has none.
    pub values: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FamilyReport {
    pub fonts: Vec<String>,
    /// Only the settings that differ.
    pub rows: Vec<FamilyRow>,
}

pub fn compare(fonts: &[&Font]) -> FamilyReport {
    let mut rows = Vec::new();
    let mut row = |key: &'static str, value: &dyn Fn(&Font) -> String| {
        let values: Vec<String> = fonts.iter().map(|f| value(f)).collect();
        if values.iter().any(|v| *v != values[0]) {
            rows.push(FamilyRow { key, values });
        }
    };
    row("familyName", &|f| f.info.family_name.clone());
    row("unitsPerEm", &|f| f.info.units_per_em.to_string());
    row("version", &|f| {
        format!("{}.{:03}", f.info.version_major, f.info.version_minor)
    });
    row("designer", &|f| f.info.designer.clone().unwrap_or_default());
    row("manufacturer", &|f| {
        f.info.manufacturer.clone().unwrap_or_default()
    });
    row("copyright", &|f| {
        f.info.copyright.clone().unwrap_or_default()
    });
    row("license", &|f| f.info.license.clone().unwrap_or_default());
    row("vendorId", &|f| {
        f.info.vendor_id.clone().unwrap_or_default()
    });
    // The first master stands for the font's vertical metrics.
    let metric = |f: &Font, pick: &dyn Fn(&crate::model::Master) -> Option<f64>| {
        f.masters
            .first()
            .and_then(pick)
            .map_or_else(String::new, |v| v.to_string())
    };
    row("ascender", &|f| metric(f, &|m| Some(m.metrics.ascender)));
    row("capHeight", &|f| metric(f, &|m| Some(m.metrics.cap_height)));
    row("xHeight", &|f| metric(f, &|m| Some(m.metrics.x_height)));
    row("descender", &|f| metric(f, &|m| Some(m.metrics.descender)));
    row("typoAscender", &|f| {
        metric(f, &|m| m.vertical.typo_ascender)
    });
    row("typoDescender", &|f| {
        metric(f, &|m| m.vertical.typo_descender)
    });
    row("typoLineGap", &|f| metric(f, &|m| m.vertical.typo_line_gap));
    row("winAscent", &|f| metric(f, &|m| m.vertical.win_ascent));
    row("winDescent", &|f| metric(f, &|m| m.vertical.win_descent));

    // Glyphs other fonts export that this one doesn't.
    let exported = |f: &Font| {
        f.glyphs
            .iter()
            .filter(|g| g.export)
            .map(|g| g.name.clone())
            .collect::<std::collections::BTreeSet<_>>()
    };
    let all: std::collections::BTreeSet<String> = fonts.iter().flat_map(|f| exported(f)).collect();
    let missing: Vec<String> = fonts
        .iter()
        .map(|f| {
            let have = exported(f);
            let gone: Vec<&str> = all
                .iter()
                .filter(|n| !have.contains(*n))
                .map(String::as_str)
                .collect();
            let shown = gone[..gone.len().min(NAMES_SHOWN)].join(" ");
            if gone.len() > NAMES_SHOWN {
                format!("{shown} (+{})", gone.len() - NAMES_SHOWN)
            } else {
                shown
            }
        })
        .collect();
    if missing.iter().any(|m| !m.is_empty()) {
        rows.push(FamilyRow {
            key: "missingGlyphs",
            values: missing,
        });
    }
    FamilyReport {
        fonts: fonts.iter().map(|f| f.info.family_name.clone()).collect(),
        rows,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    #[test]
    fn only_differences_are_listed() {
        let a = sample_font();
        assert!(compare(&[&a, &a.clone()]).rows.is_empty());
        let mut b = a.clone();
        b.info.designer = Some("Someone".into());
        b.masters[0].metrics.x_height += 10.0;
        b.glyph_mut("H").unwrap().export = false;
        let report = compare(&[&a, &b]);
        let keys: Vec<&str> = report.rows.iter().map(|r| r.key).collect();
        assert_eq!(keys, ["designer", "xHeight", "missingGlyphs"]);
        assert_eq!(report.rows[2].values, ["", "H"]);
    }
}
