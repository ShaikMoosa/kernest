//! Layered colour fonts (Glyphs Handbook 15.2): a Color axis with one master per
//! colour, exported as separate fonts to stack, or converted to one colour font.

use crate::color::{Color, ColorInfo, Paint};
use crate::model::{Font, Layer, Master};

/// Whether the font's masters are colour layers rather than a design space: it has a
/// Color axis and "Enforce Compatibility Check" is off.
pub fn is_layered(font: &Font) -> bool {
    crate::compat::markers_off(font)
        && font.axes.iter().any(|a| {
            a.tag.eq_ignore_ascii_case("COLR")
                || a.name.eq_ignore_ascii_case("color")
                || a.name.eq_ignore_ascii_case("colour")
        })
}

/// The master at `location`; an axis not named there is at its default.
pub fn master_at<'a>(
    font: &'a Font,
    location: &std::collections::BTreeMap<String, f64>,
) -> Option<&'a Master> {
    font.masters.iter().find(|m| {
        font.axes.iter().all(|a| {
            let at = location.get(&a.tag).copied().unwrap_or(a.default);
            let own = m.location.get(&a.tag).copied().unwrap_or(a.default);
            (at - own).abs() < 1e-6
        })
    })
}

/// The font reduced to one master, without axes: nothing is left to interpolate.
/// Instances are dropped; the caller adds the one it is exporting.
pub fn only_master(font: &Font, id: &str) -> Font {
    let mut f = font.clone();
    // Alone, a linked master would look unlinked and apply its own metrics keys.
    if crate::linkmetrics::is_linked(font, id) {
        for g in &mut f.glyphs {
            for l in g.layers.iter_mut().filter(|l| l.master_id == id) {
                l.metrics_keys = Default::default();
            }
        }
    }
    f.masters.retain(|m| m.id == id);
    for m in &mut f.masters {
        m.location.clear();
    }
    f.axes.clear();
    f.instances.clear();
    f.variable_fonts.clear();
    f.master_palettes.retain(|m, _| m == id);
    for g in &mut f.glyphs {
        g.layers
            .retain(|l| l.master_id == id && l.location.is_none() && l.bracket.is_empty());
    }
    for table in f.kerning_tables_mut() {
        table.retain(|m, _| m == id);
    }
    f
}

/// A colour written as Glyphs writes it, `(r,g,b,a)` with 0–255 parts (gray and
/// alpha also work), or as `#rrggbb` / `#rrggbbaa`.
pub fn parse_color(value: &str) -> Option<Color> {
    let value = value.trim().trim_matches('"');
    if let Some(c) = Color::parse(value) {
        return Some(c);
    }
    let parts: Vec<u8> = value
        .trim_matches(['(', ')', '{', '}'])
        .split(',')
        .map(|p| p.trim().parse().ok())
        .collect::<Option<_>>()?;
    let (r, g, b, a) = match parts[..] {
        [gray, a] => (gray, gray, gray, a),
        [r, g, b] => (r, g, b, 255),
        [r, g, b, a] => (r, g, b, a),
        _ => return None,
    };
    Some(Color { r, g, b, a })
}

/// A master's "Master Color".
pub fn master_color(master: &Master) -> Option<Color> {
    color_parameter(master, "Master Color")
}

/// A master's "Master Color Dark", for dark mode.
pub fn master_color_dark(master: &Master) -> Option<Color> {
    color_parameter(master, "Master Color Dark")
}

fn color_parameter(master: &Master, name: &str) -> Option<Color> {
    master
        .custom_parameters
        .iter()
        .find(|p| !p.disabled && p.name == name)
        .and_then(|p| parse_color(&p.value))
}

/// One colour font from the layers: the first master is the base (its metrics,
/// kerning and fallback outlines), and every master with a "Master Color" becomes a
/// colour layer in that colour. The first master is drawn on top, as in Glyphs.
pub fn color_font(font: &Font) -> Result<Font, String> {
    let layers: Vec<(String, Color)> = font
        .masters
        .iter()
        .filter_map(|m| Some((m.id.clone(), master_color(m)?)))
        .collect();
    if layers.is_empty() {
        return Err("No master has a \"Master Color\" parameter, so there are no colours.".into());
    }
    let Some(base) = font.masters.first().map(|m| m.id.clone()) else {
        return Err("The font has no master.".into());
    };
    let aligned = crate::anchors::align_all(font);
    let mut out = only_master(&aligned, &base);
    out.palettes = vec![layers.iter().map(|(_, c)| *c).collect()];
    out.master_palettes.clear();
    for g in &mut out.glyphs {
        let Some(source) = aligned.glyph(&g.name) else {
            continue;
        };
        let Some(width) = g.layer(&base).map(|l| l.width) else {
            continue;
        };
        g.layers.retain(|l| l.color.is_none());
        for (i, (master, _)) in layers.iter().enumerate().rev() {
            let Some(drawn) = source.layer(master) else {
                continue;
            };
            // Components would draw the base master's glyph, so write them out.
            let drawn = crate::smart::decompose_layer(&aligned, drawn);
            if drawn.shapes.is_empty() {
                continue;
            }
            let mut layer = Layer::new(&base, width);
            layer.shapes = drawn.shapes;
            layer.id = Some(g.new_layer_id(&base));
            layer.color = Some(ColorInfo {
                paint: Paint::Solid {
                    color: i as u16,
                    alpha: 1.0,
                },
            });
            g.layers.push(layer);
        }
    }
    Ok(out)
}
