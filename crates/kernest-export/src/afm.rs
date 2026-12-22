//! AFM files (SMO-65, Handbook 7.1.4): Adobe Font Metrics 4.1, written next to each
//! static font for legacy workflows. The header names the font and its metrics, then
//! every glyph's advance and bounding box, then the kerning flattened to glyph pairs.
//!
//! Everything comes from the same source the static font is compiled from, so a
//! style between masters gets its interpolated widths, outlines, metrics and kerning.

use std::collections::{BTreeMap, HashMap, HashSet};

use kernest_core::geometry::{bounds, Rect};
use kernest_core::{Font, Glyph, KernPair, Master};

use crate::ufo::UfoSource;

/// What the AFM header says beyond the outlines: the PostScript name, the style, the
/// OS/2 weight class and the underline values (position, thickness) when set.
pub struct AfmHeader<'a> {
    pub font_name: &'a str,
    pub style: &'a str,
    pub weight: u32,
    pub underline: (Option<f64>, Option<f64>),
}

/// The AFM text for one static font. `glyph_name` gives the name a glyph has in the
/// compiled font (its production name when those are used).
pub fn afm(src: &UfoSource, header: &AfmHeader, glyph_name: &dyn Fn(&str) -> String) -> String {
    let (font, master) = static_view(src);
    let upm = f64::from(font.info.units_per_em);
    let m = &master.metrics;

    // Exported glyphs with a layer here; glyphs that don't export still sit in the
    // view so components built from them measure right.
    let glyphs: Vec<&Glyph> = font
        .glyphs
        .iter()
        .filter(|g| g.export && g.layer(&master.id).is_some())
        .collect();
    let boxes: Vec<Option<Rect>> = glyphs
        .iter()
        .map(|g| g.layer(&master.id).and_then(|l| bounds(&font, l)))
        .collect();
    let font_box = boxes.iter().flatten().fold(None::<Rect>, |acc, r| {
        Some(match acc {
            None => *r,
            Some(a) => Rect {
                min_x: a.min_x.min(r.min_x),
                min_y: a.min_y.min(r.min_y),
                max_x: a.max_x.max(r.max_x),
                max_y: a.max_y.max(r.max_y),
            },
        })
    });

    let mut out = String::with_capacity(64 * glyphs.len() + 1024);
    let mut line = |s: String| {
        out.push_str(&s);
        out.push('\n');
    };
    line("StartFontMetrics 4.1".into());
    line(format!("FontName {}", header.font_name));
    line(format!(
        "FullName {} {}",
        font.info.family_name.trim(),
        header.style
    ));
    line(format!("FamilyName {}", font.info.family_name.trim()));
    line(format!("Weight {}", weight_name(header.weight)));
    // Kernest stores a forward slant as a positive angle; AFM, like PostScript and
    // the post table, gives it negative (degrees counter-clockwise from vertical).
    line(format!("ItalicAngle {}", fmt_num(-m.italic_angle)));
    line(format!("IsFixedPitch {}", is_fixed_pitch(&master, &glyphs)));
    // The box around every glyph's outline.
    line(match font_box {
        Some(r) => format!(
            "FontBBox {} {} {} {}",
            round(r.min_x),
            round(r.min_y),
            round(r.max_x),
            round(r.max_y)
        ),
        None => "FontBBox 0 0 0 0".into(),
    });
    // The font's own underline values, as the compiled font has them; otherwise the
    // usual defaults (a tenth of the em below the baseline, a twentieth thick).
    let (position, thickness) = header.underline;
    line(format!(
        "UnderlinePosition {}",
        round(position.unwrap_or(-upm / 10.0))
    ));
    line(format!(
        "UnderlineThickness {}",
        round(thickness.unwrap_or(upm / 20.0))
    ));
    line(format!("CapHeight {}", round(m.cap_height)));
    line(format!("XHeight {}", round(m.x_height)));
    line(format!("Ascender {}", round(m.ascender)));
    line(format!("Descender {}", round(m.descender)));

    // Characters: C is the first Unicode value, or -1 when the glyph isn't encoded.
    line(format!("StartCharMetrics {}", glyphs.len()));
    for (g, b) in glyphs.iter().zip(&boxes) {
        let ch = g
            .unicodes
            .first()
            .map_or_else(|| "-1".to_string(), |c| c.0.to_string());
        let width = g.layer(&master.id).map_or(0.0, |l| l.width);
        let (llx, lly, urx, ury) = b.map_or((0, 0, 0, 0), |r| {
            (
                round(r.min_x),
                round(r.min_y),
                round(r.max_x),
                round(r.max_y),
            )
        });
        line(format!(
            "C {ch} ; WX {} ; N {} ; B {llx} {lly} {urx} {ury} ;",
            round(width),
            glyph_name(&g.name)
        ));
    }
    line("EndCharMetrics".into());

    // Kerning flattened to the exported glyphs.
    let exported: HashSet<&str> = glyphs.iter().map(|g| g.name.as_str()).collect();
    let pairs = flattened_kerning(&font, &src.kerning, &exported);
    if !pairs.is_empty() {
        line("StartKernData".into());
        line(format!("StartKernPairs {}", pairs.len()));
        for ((left, right), value) in &pairs {
            line(format!(
                "KPX {} {} {}",
                glyph_name(left),
                glyph_name(right),
                round(*value)
            ));
        }
        line("EndKernPairs".into());
        line("EndKernData".into());
    }
    line("EndFontMetrics".into());
    out
}

/// A one-master copy of the font whose layers, metrics and kerning are the static's
/// own, so outlines, component bounds and groups all resolve against what is compiled.
fn static_view(src: &UfoSource) -> (Font, Master) {
    let base = src.font;
    let mut master = kernest_core::interpolate::default_master(base).clone();
    master.metrics = src.metrics;
    master.location = src.location.clone();
    let layers: HashMap<&str, &kernest_core::Layer> =
        src.layers.iter().map(|(n, l)| (n.as_str(), l)).collect();
    let mut font = base.clone();
    font.masters = vec![master.clone()];
    font.kerning = BTreeMap::from([(master.id.clone(), src.kerning.clone())]);
    for g in &mut font.glyphs {
        g.layers = layers
            .get(g.name.as_str())
            .map(|l| {
                let mut l = (*l).clone();
                l.master_id = master.id.clone();
                l.id = None;
                l.location = None;
                l.bracket = Vec::new();
                vec![l]
            })
            .unwrap_or_default();
    }
    (font, master)
}

/// Group and glyph kerning expanded to pairs of exported glyphs. The left side of a
/// pair kerns with a glyph's right group and the right side with its left group (as
/// [`kernest_core::kerning::pair_value`] reads them), and the most specific pair
/// wins in the same order: glyph–glyph, glyph–group, group–glyph, group–group.
/// Zero results are dropped.
fn flattened_kerning(
    font: &Font,
    pairs: &[KernPair],
    exported: &HashSet<&str>,
) -> BTreeMap<(String, String), f64> {
    // Group name → its exported members, for each side.
    let mut as_left: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut as_right: HashMap<&str, Vec<&str>> = HashMap::new();
    for g in font
        .glyphs
        .iter()
        .filter(|g| exported.contains(g.name.as_str()))
    {
        if let Some(group) = &g.right_group {
            as_left
                .entry(group.as_str())
                .or_default()
                .push(g.name.as_str());
        }
        if let Some(group) = &g.left_group {
            as_right
                .entry(group.as_str())
                .or_default()
                .push(g.name.as_str());
        }
    }
    let side = |s: &str, groups: &HashMap<&str, Vec<&str>>| -> Vec<String> {
        match s.strip_prefix('@') {
            Some(group) => groups
                .get(group)
                .map(|m| m.iter().map(|n| n.to_string()).collect())
                .unwrap_or_default(),
            None if exported.contains(s) => vec![s.to_string()],
            None => Vec::new(),
        }
    };
    let mut best: BTreeMap<(String, String), (u8, f64)> = BTreeMap::new();
    for p in pairs {
        let rank = match (p.left.starts_with('@'), p.right.starts_with('@')) {
            (false, false) => 0,
            (false, true) => 1,
            (true, false) => 2,
            (true, true) => 3,
        };
        for left in side(&p.left, &as_left) {
            for right in side(&p.right, &as_right) {
                let key = (left.clone(), right);
                if best.get(&key).is_none_or(|(r, _)| rank < *r) {
                    best.insert(key, (rank, p.value));
                }
            }
        }
    }
    best.into_iter()
        .filter(|(_, (_, v))| v.round() != 0.0)
        .map(|(k, (_, v))| (k, v))
        .collect()
}

/// The OS/2 weight class as an AFM `Weight` name: each name covers its own hundred
/// (100 Thin … 400 Regular, 700 Bold … 900 Black), rounded to the nearest.
fn weight_name(class: u32) -> &'static str {
    match class {
        0..=149 => "Thin",
        150..=249 => "ExtraLight",
        250..=349 => "Light",
        350..=449 => "Regular",
        450..=549 => "Medium",
        550..=649 => "SemiBold",
        650..=749 => "Bold",
        750..=849 => "ExtraBold",
        850..=949 => "Black",
        _ => "ExtraBlack",
    }
}

/// Whether every exported glyph has the same advance.
fn is_fixed_pitch(master: &Master, glyphs: &[&Glyph]) -> bool {
    let mut widths = glyphs
        .iter()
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

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;
    use kernest_core::KernPair;

    fn source(font: &Font) -> UfoSource<'_> {
        let m = &font.masters[0];
        UfoSource {
            font,
            style_name: "Regular",
            metrics: m.metrics,
            layers: font
                .glyphs
                .iter()
                .filter_map(|g| Some((g.name.clone(), g.layer(&m.id)?.clone())))
                .collect(),
            kerning: font.kerning.get(&m.id).cloned().unwrap_or_default(),
            kerning_rtl: Vec::new(),
            kerning_vertical: Vec::new(),
            alternates: Vec::new(),
            location: m.location.clone(),
            instance: None,
            variable: false,
        }
    }

    fn header() -> AfmHeader<'static> {
        AfmHeader {
            font_name: "KernestSample-Regular",
            style: "Regular",
            weight: 400,
            underline: (None, None),
        }
    }

    fn kpx(text: &str) -> Vec<&str> {
        text.lines().filter(|l| l.starts_with("KPX ")).collect()
    }

    /// The left side of a pair uses a glyph's right group, the right side its left
    /// group, and the result agrees with the editor's own pair lookup.
    #[test]
    fn group_kerning_uses_the_right_sides() {
        let mut f = sample_font();
        let id = f.masters[0].id.clone();
        // L kerns as "@L_r" on its right side, T as "@T_l" on its left side; the
        // opposite sides carry different groups so a mix-up shows.
        f.glyph_mut("L").unwrap().right_group = Some("L_r".into());
        f.glyph_mut("L").unwrap().left_group = Some("L_l".into());
        f.glyph_mut("T").unwrap().left_group = Some("T_l".into());
        f.glyph_mut("T").unwrap().right_group = Some("T_r".into());
        f.kerning.insert(
            id.clone(),
            vec![KernPair {
                left: "@L_r".into(),
                right: "@T_l".into(),
                value: -90.0,
            }],
        );
        let text = afm(&source(&f), &header(), &|n| n.to_string());
        assert_eq!(kpx(&text), ["KPX L T -90"], "{text}");
        let editor =
            kernest_core::kerning::pair_value(&f, kernest_core::KernDirection::Ltr, &id, "L", "T")
                .map(|v| v.0);
        assert_eq!(editor, Some(-90.0));
        // The reversed pair isn't kerned by that group pair.
        assert_eq!(
            kernest_core::kerning::pair_value(&f, kernest_core::KernDirection::Ltr, &id, "T", "L"),
            None
        );
    }

    /// The most specific pair wins in the editor's order, and the flattened values
    /// match `pair_value` for every exported pair.
    #[test]
    fn precedence_matches_the_editor() {
        let mut f = sample_font();
        let id = f.masters[0].id.clone();
        for (g, l, r) in [("H", "H", "H"), ("I", "H", "H"), ("O", "O", "O")] {
            let gl = f.glyph_mut(g).unwrap();
            gl.left_group = Some(l.into());
            gl.right_group = Some(r.into());
        }
        let pair = |l: &str, r: &str, v: f64| KernPair {
            left: l.into(),
            right: r.into(),
            value: v,
        };
        f.kerning.insert(
            id.clone(),
            vec![
                pair("@H", "@O", -10.0),
                pair("@H", "O", -20.0),
                pair("I", "@O", -30.0),
                pair("I", "O", -40.0),
            ],
        );
        let text = afm(&source(&f), &header(), &|n| n.to_string());
        for line in kpx(&text) {
            let parts: Vec<&str> = line.split(' ').collect();
            let want = kernest_core::kerning::pair_value(
                &f,
                kernest_core::KernDirection::Ltr,
                &id,
                parts[1],
                parts[2],
            )
            .map(|v| v.0.round() as i32);
            assert_eq!(Some(parts[3].parse::<i32>().unwrap()), want, "{line}");
        }
        assert!(kpx(&text).contains(&"KPX I O -40"), "{text}");
        assert!(kpx(&text).contains(&"KPX H O -20"), "{text}");
    }

    /// The OS/2 weight class names the weight: 400 Regular, 700 Bold, and the values
    /// between round to the nearest hundred (550 SemiBold, 549 Medium).
    #[test]
    fn weight_names_follow_the_weight_class() {
        for (class, name) in [
            (100, "Thin"),
            (200, "ExtraLight"),
            (300, "Light"),
            (400, "Regular"),
            (500, "Medium"),
            (549, "Medium"),
            (550, "SemiBold"),
            (600, "SemiBold"),
            (700, "Bold"),
            (800, "ExtraBold"),
            (900, "Black"),
            (950, "ExtraBlack"),
        ] {
            assert_eq!(weight_name(class), name, "{class}");
        }
        let text = afm(
            &source(&sample_font()),
            &AfmHeader {
                weight: 700,
                ..header()
            },
            &|n| n.to_string(),
        );
        assert!(
            text.contains(
                "
Weight Bold
"
            ),
            "{text}"
        );
    }

    /// An unencoded glyph takes `C -1`, as the AFM spec says.
    #[test]
    fn unencoded_glyphs_take_c_minus_one() {
        let mut f = sample_font();
        f.glyph_mut("H").unwrap().unicodes.clear();
        let text = afm(&source(&f), &header(), &|n| n.to_string());
        let line = text.lines().find(|l| l.contains(" N H ;")).expect("H");
        assert!(line.starts_with("C -1 ;"), "{line}");
    }

    /// A glyph that doesn't export isn't listed, in the metrics or in the kerning,
    /// though components built from it still measure.
    #[test]
    fn unexported_glyphs_stay_out() {
        let mut f = sample_font();
        let id = f.masters[0].id.clone();
        f.glyph_mut("I").unwrap().export = false;
        f.kerning.insert(
            id.clone(),
            vec![KernPair {
                left: "I".into(),
                right: "O".into(),
                value: -50.0,
            }],
        );
        let text = afm(&source(&f), &header(), &|n| n.to_string());
        assert!(!text.contains(" N I ;"), "{text}");
        assert!(kpx(&text).is_empty(), "{text}");
    }

    /// ItalicAngle is negative for a forward slant, FontBBox bounds every glyph, and
    /// the font's own underline values are used when set.
    #[test]
    fn header_values() {
        let mut f = sample_font();
        f.masters[0].metrics.italic_angle = 12.0;
        let text = afm(
            &source(&f),
            &AfmHeader {
                underline: (Some(-125.0), Some(60.0)),
                ..header()
            },
            &|n| n.to_string(),
        );
        assert!(text.contains("\nItalicAngle -12\n"), "{text}");
        assert!(text.contains("\nUnderlinePosition -125\n"), "{text}");
        assert!(text.contains("\nUnderlineThickness 60\n"), "{text}");
        // FontBBox is the union of the B boxes listed.
        let boxes: Vec<[i32; 4]> = text
            .lines()
            .filter(|l| l.starts_with("C "))
            .filter_map(|l| {
                let b = l.split(" ; B ").nth(1)?.trim_end_matches(" ;");
                let v: Vec<i32> = b.split(' ').filter_map(|x| x.parse().ok()).collect();
                (v != [0, 0, 0, 0]).then(|| [v[0], v[1], v[2], v[3]])
            })
            .collect();
        let want = format!(
            "\nFontBBox {} {} {} {}\n",
            boxes.iter().map(|b| b[0]).min().unwrap(),
            boxes.iter().map(|b| b[1]).min().unwrap(),
            boxes.iter().map(|b| b[2]).max().unwrap(),
            boxes.iter().map(|b| b[3]).max().unwrap()
        );
        assert!(text.contains(&want), "{want}\n{text}");
    }
}
