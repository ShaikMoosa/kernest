//! Glyphs custom parameters that change how the editor shows a glyph, and the few
//! that change the files written (Handbook, Appendix › Custom Parameters). A
//! master's parameter wins over the font's. Values that start with `script:` apply
//! to that script only, and win over the plain ones there.

use serde::Serialize;

use crate::color::Color;
use crate::glyphdata;
use crate::layered::parse_color;
use crate::model::{CustomParameter, Font, Glyph, Master};

/// What the editor draws differently for one glyph in one master.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphDisplay {
    /// Columns and rows of the dotted grid of a CJK glyph (0 draws none that way).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cjk_grid: Option<(u32, u32)>,
    /// Insets, in percent, of the extra squares of a CJK glyph.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub cjk_guides: Vec<f64>,
    /// Columns and rows of the Design Grid.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub design_grid: Option<(u32, u32)>,
    /// Shown in place of the x-height: `shoulderHeight`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shoulder_height: Option<f64>,
    /// Shown in place of the x-height: `smallCapHeight`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub small_cap_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_dark: Option<Color>,
}

/// How a master's text is set.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextDisplay {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_ascender: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_descender: Option<f64>,
    /// `EditView Line Height`, in font units.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_height: Option<f64>,
}

fn unquoted(value: &str) -> &str {
    value.trim().trim_matches('"').trim()
}

/// Splits `kana:5` into its script and value.
fn scoped(value: &str) -> (Option<&str>, &str) {
    match unquoted(value).split_once(':') {
        Some((script, rest)) => (Some(script.trim()), rest.trim()),
        None => (None, unquoted(value)),
    }
}

/// The enabled values named `name` that apply to `script`: the master's if it has
/// any, else the font's; those for this script if there are any, else the plain ones.
fn values<'a>(
    font: &'a Font,
    master: Option<&'a Master>,
    name: &str,
    script: &str,
) -> Vec<&'a str> {
    let pick = |list: &'a [CustomParameter]| {
        let (mut own, mut plain) = (Vec::new(), Vec::new());
        for p in list.iter().filter(|p| !p.disabled && p.name == name) {
            match scoped(&p.value) {
                (Some(s), v) if s.eq_ignore_ascii_case(script) => own.push(v),
                (None, v) => plain.push(v),
                _ => {}
            }
        }
        if own.is_empty() {
            plain
        } else {
            own
        }
    };
    let from_master = master
        .map(|m| pick(&m.custom_parameters))
        .unwrap_or_default();
    if from_master.is_empty() {
        pick(&font.info.custom_parameters)
    } else {
        from_master
    }
}

fn number(font: &Font, master: Option<&Master>, name: &str, script: &str) -> Option<f64> {
    values(font, master, name, script)
        .first()
        .and_then(|v| v.parse::<f64>().ok())
        .filter(|v| v.is_finite())
}

fn count(font: &Font, master: Option<&Master>, name: &str, script: &str) -> Option<u32> {
    number(font, master, name, script)
        .filter(|v| *v >= 0.0)
        .map(|v| v.min(1000.0).round() as u32)
}

fn color(font: &Font, master: Option<&Master>, name: &str) -> Option<Color> {
    values(font, master, name, "")
        .first()
        .and_then(|v| parse_color(v))
}

/// A yes/no font parameter, when it is set.
pub fn flag(font: &Font, name: &str) -> Option<bool> {
    values(font, None, name, "")
        .first()
        .map(|v| !matches!(*v, "0" | "false" | "NO" | "no" | ""))
}

/// Where custom glyph data next to the font is read from: nowhere when the font
/// says `Ignore custom GlyphData file`.
pub fn glyph_data_dir<'a>(
    font: &Font,
    dir: Option<&'a std::path::Path>,
) -> Option<&'a std::path::Path> {
    dir.filter(|_| flag(font, "Ignore custom GlyphData file") != Some(true))
}

/// The script as these parameters name it, in lower case: `latin`, `arabic`, `han`,
/// `kana`, `devanagari`…
pub fn script_key(g: &Glyph) -> String {
    if let Some(s) = &g.script_override {
        return s.to_lowercase();
    }
    let cp = g
        .unicodes
        .first()
        .map(|c| c.0)
        .or_else(|| glyphdata::codepoint_for_name(&g.name));
    if let Some(found) = cp.and_then(|cp| {
        let found = match cp {
            0x0900..=0x097F => "devanagari",
            0x0980..=0x09FF => "bengali",
            0x0A00..=0x0A7F => "gurmukhi",
            0x0A80..=0x0AFF => "gujarati",
            0x0B00..=0x0B7F => "oriya",
            0x0B80..=0x0BFF => "tamil",
            0x0C00..=0x0C7F => "telugu",
            0x0C80..=0x0CFF => "kannada",
            0x0D00..=0x0D7F => "malayalam",
            0x0D80..=0x0DFF => "sinhala",
            0x0E00..=0x0E7F => "thai",
            0x0E80..=0x0EFF => "lao",
            0x0F00..=0x0FFF => "tibetan",
            0x1000..=0x109F => "myanmar",
            0x1780..=0x17FF => "khmer",
            0x3040..=0x30FF | 0x31F0..=0x31FF | 0xFF66..=0xFF9F => "kana",
            0x1100..=0x11FF | 0x3130..=0x318F | 0xA960..=0xA97F | 0xAC00..=0xD7FF => "hangul",
            0x3100..=0x312F => "bopomofo",
            0x2E80..=0x2FDF | 0x3400..=0x9FFF | 0xF900..=0xFAFF | 0x20000..=0x3FFFF => "han",
            _ => return None,
        };
        Some(found)
    }) {
        return found.to_string();
    }
    // Glyphs names unencoded glyphs with a script suffix: `beh-ar.init`, `ka-deva`.
    let base = g.name.split('.').next().unwrap_or(&g.name);
    let by_suffix = base.rsplit_once('-').and_then(|(_, tag)| {
        Some(match tag {
            "ar" => "arabic",
            "hb" => "hebrew",
            "deva" => "devanagari",
            "beng" => "bengali",
            "guru" => "gurmukhi",
            "gujr" => "gujarati",
            "orya" => "oriya",
            "taml" => "tamil",
            "telu" => "telugu",
            "knda" => "kannada",
            "mlym" => "malayalam",
            "sinh" => "sinhala",
            "thai" => "thai",
            "lao" => "lao",
            "tibt" => "tibetan",
            "mymr" => "myanmar",
            "khmr" => "khmer",
            "hira" | "kata" => "kana",
            "kr" | "ko" => "hangul",
            "cy" => "cyrillic",
            "gr" => "greek",
            _ => return None,
        })
    });
    by_suffix.map_or_else(|| g.script().to_lowercase(), str::to_string)
}

fn is_cjk(script: &str) -> bool {
    matches!(script, "han" | "kana" | "hangul" | "bopomofo" | "cjk")
}

fn is_small_cap(g: &Glyph) -> bool {
    g.case_override.as_deref() == Some("smallCaps")
        || g.name
            .split('.')
            .skip(1)
            .any(|s| matches!(s, "sc" | "smcp" | "c2sc"))
}

pub fn glyph_display(font: &Font, master: &Master, g: &Glyph) -> GlyphDisplay {
    let script = script_key(g);
    let m = Some(master);
    let cjk = is_cjk(&script);
    let count = |name: &str| count(font, m, name, &script);
    let cjk_grid = cjk
        .then(|| {
            let both = count("CJK Grid");
            let columns = count("CJK Grid Horizontal").or(both);
            let rows = count("CJK Grid Vertical").or(both);
            (columns.is_some() || rows.is_some()).then(|| (columns.unwrap_or(0), rows.unwrap_or(0)))
        })
        .flatten();
    let cjk_guides = if cjk {
        values(font, m, "CJK Guide", &script)
            .iter()
            .filter_map(|v| v.parse::<f64>().ok())
            .filter(|v| *v > 0.0 && *v < 50.0)
            .collect()
    } else {
        Vec::new()
    };
    // `horizontal,vertical`.
    let design_grid = values(font, m, "Design Grid", &script)
        .first()
        .and_then(|v| {
            let (h, v) = v.trim_matches(['(', ')', '{', '}']).split_once(',')?;
            let part = |s: &str| unquoted(s).parse::<u32>().ok().map(|n| n.min(1000));
            Some((part(h)?, part(v)?))
        });
    let small_cap_height = is_small_cap(g)
        .then(|| number(font, m, "smallCapHeight", &script))
        .flatten();
    let shoulder = !cjk
        && !matches!(
            script.as_str(),
            "latin" | "greek" | "cyrillic" | "armenian" | "common" | "other" | ""
        );
    let shoulder_height = shoulder
        .then(|| number(font, m, "shoulderHeight", &script))
        .flatten();
    GlyphDisplay {
        cjk_grid,
        cjk_guides,
        design_grid,
        shoulder_height,
        small_cap_height,
        background: color(font, m, "Master Background Color"),
        background_dark: color(font, m, "Master Background Color Dark"),
    }
}

/// `Master Stroke Color` and its dark mode twin: the colour of this master's
/// outlines where they are drawn over another master's.
pub fn stroke_colors(font: &Font, master: &Master) -> (Option<Color>, Option<Color>) {
    (
        color(font, Some(master), "Master Stroke Color"),
        color(font, Some(master), "Master Stroke Color Dark"),
    )
}

pub fn text_display(font: &Font, master: &Master) -> TextDisplay {
    let n = |name: &str| number(font, Some(master), name, "");
    TextDisplay {
        preview_ascender: n("Preview Ascender"),
        preview_descender: n("Preview Descender"),
        line_height: n("EditView Line Height").filter(|v| *v > 0.0),
    }
}

/// `Default Layer Width`: the advance a new glyph starts with, when set.
pub fn default_layer_width(font: &Font, master: &Master, g: &Glyph) -> Option<f64> {
    number(font, Some(master), "Default Layer Width", &script_key(g)).filter(|v| *v >= 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Codepoint;

    fn param(name: &str, value: &str) -> CustomParameter {
        CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        }
    }

    fn glyph(name: &str, cp: u32) -> Glyph {
        Glyph::new(name, vec![Codepoint(cp)])
    }

    #[test]
    fn cjk_grids_and_guides_follow_the_script() {
        let mut f = crate::sample::sample_font();
        f.info.custom_parameters = vec![
            param("CJK Grid", "8"),
            param("CJK Grid Vertical", "4"),
            param("CJK Guide", "10"),
            param("CJK Guide", "\"kana:5\""),
        ];
        let m = f.masters[0].clone();
        let han = glyph("uni4E00", 0x4E00);
        let kana = glyph("uni3042", 0x3042);
        let d = glyph_display(&f, &m, &han);
        assert_eq!((d.cjk_grid, d.cjk_guides), (Some((8, 4)), vec![10.0]));
        assert_eq!(glyph_display(&f, &m, &kana).cjk_guides, vec![5.0]);
        let latin = glyph_display(&f, &m, &glyph("H", 0x48));
        assert_eq!((latin.cjk_grid, latin.cjk_guides), (None, vec![]));
    }

    #[test]
    fn a_master_wins_and_disabled_parameters_do_nothing() {
        let mut f = crate::sample::sample_font();
        f.info.custom_parameters = vec![
            param("Design Grid", "2,3"),
            param("Preview Ascender", "900"),
            param("EditView Line Height", "1400"),
        ];
        f.masters[0].custom_parameters = vec![
            param("Design Grid", "4,5"),
            CustomParameter {
                disabled: true,
                ..param("Preview Ascender", "1200")
            },
            param("Master Background Color", "(10,20,30,255)"),
        ];
        let m = f.masters[0].clone();
        let d = glyph_display(&f, &m, &glyph("H", 0x48));
        assert_eq!(d.design_grid, Some((4, 5)));
        assert_eq!(d.background.map(|c| (c.r, c.g, c.b)), Some((10, 20, 30)));
        let t = text_display(&f, &m);
        assert_eq!(
            (t.preview_ascender, t.line_height, t.preview_descender),
            (Some(900.0), Some(1400.0), None)
        );
    }

    #[test]
    fn shoulder_and_small_cap_heights_and_default_widths() {
        let mut f = crate::sample::sample_font();
        f.info.custom_parameters = vec![
            param("shoulderHeight", "450"),
            param("smallCapHeight", "560"),
            param("Default Layer Width", "cyrillic: 400"),
            param("Default Layer Width", "500"),
        ];
        let m = f.masters[0].clone();
        let beh = Glyph::new("beh-ar.init", vec![]);
        assert_eq!(script_key(&beh), "arabic");
        assert_eq!(glyph_display(&f, &m, &beh).shoulder_height, Some(450.0));
        let sc = glyph_display(&f, &m, &Glyph::new("a.sc", vec![]));
        assert_eq!(
            (sc.small_cap_height, sc.shoulder_height),
            (Some(560.0), None)
        );
        assert_eq!(
            default_layer_width(&f, &m, &glyph("uni0416", 0x416)),
            Some(400.0)
        );
        assert_eq!(default_layer_width(&f, &m, &glyph("H", 0x48)), Some(500.0));
    }

    #[test]
    fn flags_read_glyphs_booleans() {
        let mut f = crate::sample::sample_font();
        assert_eq!(flag(&f, "Write lastChange"), None);
        f.info.custom_parameters = vec![param("Write lastChange", "0")];
        assert_eq!(flag(&f, "Write lastChange"), Some(false));
    }
}
