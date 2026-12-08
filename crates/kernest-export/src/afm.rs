//! AFM files (SMO-65, Handbook 7.1.4): Adobe Font Metrics 4.1, written next to each
//! static font for legacy workflows. The header names the font and its metrics, then
//! every glyph's advance and bounding box, then the kerning flattened to glyph pairs.

use std::collections::{BTreeMap, HashMap};

use kernest_core::geometry::bounds;
use kernest_core::{Font, Layer, Master};

/// `font_name` is the PostScript name of the compiled font, `style` its style name and
/// `weight` its OS/2 weight class.
pub fn afm(
    font: &Font,
    master: &Master,
    font_name: &str,
    style: &str,
    weight: u32,
    glyph_name: &dyn Fn(&str) -> String,
) -> Result<String, String> {
    let mut out = String::with_capacity(8192);
    let upm = f64::from(font.info.units_per_em);
    let m = &master.metrics;
    let name = |n: &str| glyph_name(n);

    out.push_str("StartFontMetrics 4.1\n");
    out.push_str(&format!("FontName {font_name}\n"));
    out.push_str(&format!(
        "FullName {} {style}\n",
        font.info.family_name.trim()
    ));
    out.push_str(&format!("FamilyName {}\n", font.info.family_name));
    out.push_str(&format!("Weight {}\n", weight_name(weight)));
    out.push_str(&format!("ItalicAngle {}\n", fmt_num(m.italic_angle)));
    out.push_str(&format!(
        "IsFixedPitch {}\n",
        if is_fixed_pitch(font, master) {
            "true"
        } else {
            "false"
        }
    ));
    out.push_str(&format!(
        "FontBBox 0 {} {} {}\n",
        round(m.descender),
        round(upm),
        round(m.ascender)
    ));
    out.push_str(&format!("UnderlinePosition {}\n", round(-upm / 10.0)));
    out.push_str(&format!("UnderlineThickness {}\n", round(upm / 20.0)));
    out.push_str(&format!("CapHeight {}\n", round(m.cap_height)));
    out.push_str(&format!("XHeight {}\n", round(m.x_height)));
    out.push_str(&format!("Ascender {}\n", round(m.ascender)));
    out.push_str(&format!("Descender {}\n", round(m.descender)));

    // Characters: C is the first Unicode value, or -1 when the glyph isn't encoded.
    let encoded: Vec<(&kernest_core::Glyph, &Layer)> = font
        .glyphs
        .iter()
        .filter(|g| g.export)
        .filter_map(|g| Some((g, g.layer(&master.id)?)))
        .collect();
    out.push_str(&format!("StartCharMetrics {}\n", encoded.len()));
    for (g, layer) in &encoded {
        let ch = match g.unicodes.first() {
            Some(kernest_core::model::Codepoint(cp)) => cp.to_string(),
            None => "-1".to_string(),
        };
        let (llx, lly, urx, ury) = match bounds(font, layer) {
            Some(r) => (
                round(r.min_x),
                round(r.min_y),
                round(r.max_x),
                round(r.max_y),
            ),
            None => (0, 0, 0, 0),
        };
        out.push_str(&format!(
            "C {ch} ; WX {} ; N {} ; B {llx} {lly} {urx} {ury} ;\n",
            round(layer.width),
            name(&g.name)
        ));
    }
    out.push_str("EndCharMetrics\n");

    // Kerning flattened to glyph pairs.
    let pairs = flattened_kerning(font, &master.id);
    if !pairs.is_empty() {
        out.push_str("StartKernData\n");
        out.push_str(&format!("StartKernPairs {}\n", pairs.len()));
        for (left, right, value) in &pairs {
            out.push_str(&format!(
                "KPX {} {} {}\n",
                name(left),
                name(right),
                round(*value)
            ));
        }
        out.push_str("EndKernPairs\n");
        out.push_str("EndKernData\n");
    }
    out.push_str("EndFontMetrics\n");
    Ok(out)
}

/// Group and exception kerning expanded to glyph pairs. A glyph pair's own value
/// wins over its groups', as in GPOS; zero results are dropped.
fn flattened_kerning<'a>(font: &'a Font, master_id: &str) -> Vec<(String, String, f64)> {
    let Some(pairs) = font.kerning.get(master_id) else {
        return Vec::new();
    };
    let mut right_group: HashMap<&str, &str> = HashMap::new();
    let mut left_group: HashMap<&str, &str> = HashMap::new();
    for g in &font.glyphs {
        if let Some(group) = &g.right_group {
            right_group.insert(g.name.as_str(), group.as_str());
        }
        if let Some(group) = &g.left_group {
            left_group.insert(g.name.as_str(), group.as_str());
        }
    }
    let members = |side: &'a str, group: &HashMap<&'a str, &'a str>| -> Vec<&'a str> {
        match side.strip_prefix('@') {
            Some(name) => group
                .iter()
                .filter(|(_, g)| **g == name)
                .map(|(n, _)| *n)
                .collect(),
            None => vec![side],
        }
    };
    // Rank: 0 glyph–glyph, 1 one group, 2 group–group. Lower rank wins.
    let mut best: BTreeMap<(String, String), (u8, f64)> = BTreeMap::new();
    for pair in pairs {
        let is_group = |s: &str| s.starts_with('@');
        let rank = u8::from(is_group(&pair.left)) + u8::from(is_group(&pair.right));
        for left in members(&pair.left, &left_group) {
            for right in members(&pair.right, &right_group) {
                let key = (left.to_string(), right.to_string());
                match best.get(&key) {
                    Some((r, _)) if *r <= rank => {}
                    _ => {
                        best.insert(key, (rank, pair.value));
                    }
                }
            }
        }
    }
    best.into_iter()
        .filter(|(_, (_, v))| v.round() != 0.0)
        .map(|((l, r), (_, v))| (l, r, v))
        .collect()
}

/// The OS/2 weight class as an AFM `Weight` name.
fn weight_name(class: u32) -> &'static str {
    match class {
        0..=150 => "Thin",
        151..=250 => "ExtraLight",
        251..=350 => "Light",
        351..=450 => "Book",
        451..=550 => "Regular",
        551..=650 => "Medium",
        651..=750 => "Semibold",
        751..=850 => "Bold",
        851..=950 => "Black",
        _ => "ExtraBlack",
    }
}

/// Whether every exporting glyph has the same advance.
fn is_fixed_pitch(font: &Font, master: &Master) -> bool {
    let mut widths = font
        .glyphs
        .iter()
        .filter(|g| g.export)
        .filter_map(|g| g.layer(&master.id))
        .map(|l| round(l.width));
    let Some(first) = widths.next() else {
        return false;
    };
    widths.all(|w| w == first)
}

fn round(v: f64) -> i32 {
    v.round() as i32
}

/// Whole numbers print without a decimal point.
fn fmt_num(v: f64) -> String {
    if v.fract() == 0.0 {
        format!("{}", v as i64)
    } else {
        v.to_string()
    }
}
