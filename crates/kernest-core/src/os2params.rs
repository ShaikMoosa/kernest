//! OS/2 and post table settings from Glyphs custom parameters (SMO-27, Glyphs Handbook
//! 6.1.6 and 6.2.6): `fsType`, `panose`, `unicodeRanges`, `codePageRanges`,
//! `isFixedPitch`, and the strikeout, subscript and superscript sizes and offsets.
//!
//! They can sit on the font, on each master and on each instance (SMO-169); an
//! instance's value wins over its master's, which wins over the font's. Numbers are
//! interpolated between masters for instances; lists and switches come from the master
//! at the instance's location, else the default master, else the font.

use std::collections::BTreeMap;

use crate::model::{CustomParameter, Font, Instance};

/// The number parameters, by their Glyphs names.
pub const METRICS: [&str; 10] = [
    "strikeoutSize",
    "strikeoutPosition",
    "subscriptXSize",
    "subscriptYSize",
    "subscriptXOffset",
    "subscriptYOffset",
    "superscriptXSize",
    "superscriptYSize",
    "superscriptXOffset",
    "superscriptYOffset",
];

/// Every parameter this module applies.
pub const NAMES: [&str; 15] = [
    "fsType",
    "panose",
    "unicodeRanges",
    "codePageRanges",
    "isFixedPitch",
    "strikeoutSize",
    "strikeoutPosition",
    "subscriptXSize",
    "subscriptYSize",
    "subscriptXOffset",
    "subscriptYOffset",
    "superscriptXSize",
    "superscriptYSize",
    "superscriptXOffset",
    "superscriptYOffset",
];

/// The fsType bits Glyphs offers: 1 restricted, 2 preview & print, 3 editable,
/// 8 no subsetting, 9 bitmap embedding only. 1, 2 and 3 exclude each other.
pub const FS_TYPE_BITS: [u8; 5] = [1, 2, 3, 8, 9];

/// OS/2 code page bits by Windows code page number (OpenType OS/2 spec).
const CODE_PAGES: [(u32, u8); 32] = [
    (1252, 0),
    (1250, 1),
    (1251, 2),
    (1253, 3),
    (1254, 4),
    (1255, 5),
    (1256, 6),
    (1257, 7),
    (1258, 8),
    (874, 16),
    (932, 17),
    (936, 18),
    (949, 19),
    (950, 20),
    (1361, 21),
    (10000, 29),
    (869, 48),
    (866, 49),
    (865, 50),
    (864, 51),
    (863, 52),
    (862, 53),
    (861, 54),
    (860, 55),
    (857, 56),
    (855, 57),
    (852, 58),
    (775, 59),
    (737, 60),
    (708, 61),
    (850, 62),
    (437, 63),
];

/// The settings found, each `None` when not given.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Os2Params {
    /// fsType bit numbers (empty: installable).
    pub fs_type: Option<Vec<u8>>,
    pub panose: Option<[u8; 10]>,
    /// ulUnicodeRange bit numbers.
    pub unicode_ranges: Option<Vec<u8>>,
    /// ulCodePageRange bit numbers.
    pub code_page_ranges: Option<Vec<u8>>,
    pub is_fixed_pitch: Option<bool>,
    /// Strikeout, subscript and superscript values by Glyphs name.
    pub metrics: BTreeMap<&'static str, f64>,
}

/// The items of a Glyphs list value such as `(2, 3)`, `(\n"bit 29"\n)` or a lone `1`.
fn items(value: &str) -> Vec<String> {
    value
        .trim()
        .trim_start_matches('(')
        .trim_end_matches(')')
        .split([',', '\n'])
        .map(|s| s.trim().trim_matches('"').trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn number(value: &str) -> Option<f64> {
    value
        .trim()
        .trim_matches('"')
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
}

/// Reads the parameters this module knows from one list (font or master), skipping
/// switched-off ones. Values that can't be used are reported and left out.
pub fn read(params: &[CustomParameter], problems: &mut Vec<String>) -> Os2Params {
    let mut out = Os2Params::default();
    for p in params.iter().filter(|p| !p.disabled) {
        let bad = |what: &str| {
            format!(
                "{}: {what} (\"{}\"); it was left out.",
                p.name,
                p.value.trim()
            )
        };
        match p.name.as_str() {
            "fsType" => {
                let mut bits = Vec::new();
                for it in items(&p.value) {
                    match it.parse::<u8>() {
                        Ok(b) if FS_TYPE_BITS.contains(&b) => bits.push(b),
                        _ => {
                            problems.push(bad("use bit numbers 1, 2, 3, 8 or 9"));
                            bits.clear();
                            break;
                        }
                    }
                }
                bits.sort_unstable();
                bits.dedup();
                if bits.iter().filter(|b| **b <= 3).count() > 1 {
                    problems.push(bad("only one of bits 1, 2 and 3 can be set"));
                } else if !items(&p.value).is_empty() && bits.is_empty() {
                    // Already reported.
                } else {
                    out.fs_type = Some(bits);
                }
            }
            "panose" => {
                let v: Vec<Option<u8>> = items(&p.value).iter().map(|s| s.parse().ok()).collect();
                match v.iter().copied().collect::<Option<Vec<u8>>>() {
                    Some(d) if d.len() == 10 => out.panose = d.try_into().ok(),
                    _ => problems.push(bad("PANOSE needs 10 whole numbers from 0 to 255")),
                }
            }
            "unicodeRanges" => {
                let v: Option<Vec<u8>> = items(&p.value)
                    .iter()
                    .map(|s| s.parse::<u8>().ok().filter(|b| *b <= 127))
                    .collect();
                match v {
                    Some(mut bits) => {
                        bits.sort_unstable();
                        bits.dedup();
                        out.unicode_ranges = Some(bits);
                    }
                    None => problems.push(bad("use Unicode range bit numbers from 0 to 127")),
                }
            }
            "codePageRanges" => {
                let v: Option<Vec<u8>> = items(&p.value)
                    .iter()
                    .map(|s| {
                        if let Some(bit) = s.strip_prefix("bit") {
                            return bit.trim().parse::<u8>().ok().filter(|b| *b <= 63);
                        }
                        let cp = s.parse::<u32>().ok()?;
                        CODE_PAGES.iter().find(|(c, _)| *c == cp).map(|(_, b)| *b)
                    })
                    .collect();
                match v {
                    Some(mut bits) => {
                        bits.sort_unstable();
                        bits.dedup();
                        out.code_page_ranges = Some(bits);
                    }
                    None => problems.push(bad(
                        "use Windows code pages such as 1252 or 1250, or \"bit 29\"",
                    )),
                }
            }
            "isFixedPitch" => match p.value.trim().trim_matches('"') {
                "1" | "true" | "YES" => out.is_fixed_pitch = Some(true),
                "0" | "false" | "NO" => out.is_fixed_pitch = Some(false),
                _ => problems.push(bad("use 1 or 0")),
            },
            name => {
                if let Some(key) = METRICS.iter().find(|m| **m == name) {
                    match number(&p.value) {
                        Some(v) => {
                            out.metrics.insert(key, v);
                        }
                        None => problems.push(bad("enter a number")),
                    }
                }
            }
        }
    }
    out
}

/// What `over` sets, else what `under` sets.
fn overlay(under: Os2Params, over: Os2Params) -> Os2Params {
    let mut metrics = under.metrics;
    metrics.extend(over.metrics);
    Os2Params {
        fs_type: over.fs_type.or(under.fs_type),
        panose: over.panose.or(under.panose),
        unicode_ranges: over.unicode_ranges.or(under.unicode_ranges),
        code_page_ranges: over.code_page_ranges.or(under.code_page_ranges),
        is_fixed_pitch: over.is_fixed_pitch.or(under.is_fixed_pitch),
        metrics,
    }
}

/// The settings for an export at `location`: the font's, then the master's there (or
/// the default master's), with numbers interpolated between the masters when every
/// master has them, then the instance's own (for a static instance). Problems are
/// reported once per parameter list.
pub fn at(
    font: &Font,
    location: &BTreeMap<String, f64>,
    instance: Option<&Instance>,
) -> (Os2Params, Vec<String>) {
    let mut problems = Vec::new();
    let base = read(&font.info.custom_parameters, &mut problems);
    let per_master: Vec<Os2Params> = font
        .masters
        .iter()
        .map(|m| overlay(base.clone(), read(&m.custom_parameters, &mut problems)))
        .collect();
    let here = font
        .masters
        .iter()
        .position(|m| &m.location == location)
        .or_else(|| {
            let d = crate::interpolate::default_master(font);
            font.masters.iter().position(|m| m.id == d.id)
        });
    let mut out = match here {
        Some(i) => per_master[i].clone(),
        None => base,
    };
    if font.masters.len() > 1 && font.masters.iter().all(|m| &m.location != location) {
        if let Ok(interp) = crate::interpolate::Interpolator::new(font, location) {
            for key in METRICS {
                let values: Option<Vec<f64>> = per_master
                    .iter()
                    .map(|p| p.metrics.get(key).copied())
                    .collect();
                if let Some(values) = values {
                    let per: Vec<Vec<f64>> = values.into_iter().map(|v| vec![v]).collect();
                    out.metrics.insert(key, interp.values(&per)[0]);
                }
            }
        }
    }
    if let Some(i) = instance {
        let own = read(&i.custom_parameters, &mut problems);
        out = overlay(out, own);
    }
    problems.sort();
    problems.dedup();
    (out, problems)
}

/// Everything an export would report about these parameters, for Font Info.
pub fn check(font: &Font) -> Vec<String> {
    let loc = crate::interpolate::default_master(font).location.clone();
    let mut problems = at(font, &loc, None).1;
    for i in &font.instances {
        let mut own = Vec::new();
        read(&i.custom_parameters, &mut own);
        problems.extend(own.into_iter().map(|p| format!("{}: {p}", i.name)));
    }
    problems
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
    fn reads_glyphs_values() {
        let mut problems = Vec::new();
        let p = read(
            &[
                param("fsType", "(\n2\n)"),
                param("panose", "(2, 11, 5, 2, 4, 5, 4, 2, 2, 4)"),
                param("unicodeRanges", "(0, 1, 2)"),
                param("codePageRanges", "(1252, 1250, \"bit 29\")"),
                param("isFixedPitch", "1"),
                param("strikeoutSize", "50"),
                param("subscriptYOffset", "-75"),
            ],
            &mut problems,
        );
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!(p.fs_type, Some(vec![2]));
        assert_eq!(p.panose, Some([2, 11, 5, 2, 4, 5, 4, 2, 2, 4]));
        assert_eq!(p.unicode_ranges, Some(vec![0, 1, 2]));
        assert_eq!(p.code_page_ranges, Some(vec![0, 1, 29]));
        assert_eq!(p.is_fixed_pitch, Some(true));
        assert_eq!(p.metrics.get("strikeoutSize"), Some(&50.0));
        assert_eq!(p.metrics.get("subscriptYOffset"), Some(&-75.0));
        // An empty fsType list is installable embedding.
        assert_eq!(
            read(&[param("fsType", "()")], &mut problems).fs_type,
            Some(vec![])
        );
    }

    #[test]
    fn bad_values_are_reported_and_left_out() {
        let mut problems = Vec::new();
        let p = read(
            &[
                param("fsType", "(1, 2)"),
                param("panose", "(2, 11, 5)"),
                param("unicodeRanges", "(200)"),
                param("codePageRanges", "(1234)"),
                param("isFixedPitch", "maybe"),
                param("strikeoutSize", "thick"),
            ],
            &mut problems,
        );
        assert_eq!(p, Os2Params::default());
        assert_eq!(problems.len(), 6, "{problems:?}");
        assert!(
            problems[1].starts_with("panose: PANOSE needs 10"),
            "{problems:?}"
        );
        // Switched-off parameters are ignored altogether.
        let mut off = param("panose", "(1)");
        off.disabled = true;
        let mut none = Vec::new();
        assert_eq!(read(&[off], &mut none), Os2Params::default());
        assert!(none.is_empty());
    }

    #[test]
    fn masters_override_the_font_and_numbers_interpolate() {
        let mut f = sample_font();
        f.axes.push(crate::model::Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        });
        f.masters[0].location.insert("wght".into(), 400.0);
        let (mut f, bold) = crate::structure::add_master(
            &f,
            "m01",
            "Bold",
            &BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        f.info.custom_parameters = vec![param("fsType", "(3)"), param("strikeoutSize", "50")];
        let bold_i = f.masters.iter().position(|m| m.id == bold).unwrap();
        f.masters[bold_i].custom_parameters =
            vec![param("strikeoutSize", "90"), param("fsType", "(2)")];
        let at_w = |w: f64| at(&f, &BTreeMap::from([("wght".to_string(), w)]), None);
        let (regular, problems) = at_w(400.0);
        assert!(problems.is_empty());
        assert_eq!(
            (regular.fs_type.clone(), regular.metrics["strikeoutSize"]),
            (Some(vec![3]), 50.0)
        );
        let (heavy, _) = at_w(700.0);
        assert_eq!(
            (heavy.fs_type.clone(), heavy.metrics["strikeoutSize"]),
            (Some(vec![2]), 90.0)
        );
        // Halfway: the number is interpolated; the list comes from the default master.
        let (mid, _) = at_w(550.0);
        assert_eq!(
            (mid.fs_type, mid.metrics["strikeoutSize"]),
            (Some(vec![3]), 70.0)
        );
        assert!(check(&f).is_empty());

        // SMO-169: an instance's own values win over its master's and the font's;
        // what it doesn't set still comes from them.
        let mut inst = f
            .instances
            .first()
            .cloned()
            .unwrap_or_else(|| crate::model::Instance {
                name_properties: Vec::new(),
                name: "Heavy".into(),
                location: BTreeMap::new(),
                export: true,
                weight_class: None,
                width_class: None,
                style_link: None,
                rename_glyphs: Vec::new(),
                remove_glyphs: Vec::new(),
                family_name: None,
                localized_family_names: BTreeMap::new(),
                feature_parameters: Vec::new(),
                processing: Default::default(),
                disabled_masters: Vec::new(),
                autohint: true,
                names: Default::default(),
                custom_parameters: Vec::new(),
            });
        inst.name = "Heavy".into();
        inst.custom_parameters = vec![param("fsType", "(8)"), param("panose", "(1, 2)")];
        let heavy_loc = BTreeMap::from([("wght".to_string(), 700.0)]);
        let (own, problems) = at(&f, &heavy_loc, Some(&inst));
        assert_eq!(own.fs_type, Some(vec![8]));
        assert_eq!(
            own.metrics["strikeoutSize"], 90.0,
            "the master's, unchanged"
        );
        assert_eq!(own.panose, None, "a bad instance value is left out");
        assert_eq!(problems.len(), 1, "{problems:?}");
        // Font Info reports an instance's problems under its name.
        f.instances = vec![inst];
        let reported = check(&f);
        assert!(
            reported.len() == 1 && reported[0].starts_with("Heavy: panose:"),
            "{reported:?}"
        );
    }
}
