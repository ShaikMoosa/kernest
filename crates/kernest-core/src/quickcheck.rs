//! The Export screen's quick check (SMO-540): the few things worth knowing before an
//! export, read from the source without building anything.

use std::collections::HashSet;

use serde::Serialize;

use crate::model::{Font, Glyph, GlyphProcessing, Layer, Node, NodeKind, Path, Shape};

#[derive(Debug, Default, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickCheck {
    /// Exporting glyphs with a path that runs the wrong way, in any layer.
    pub wrong_direction: Vec<String>,
    /// Exporting glyphs with a path left open (and not drawn with a pen).
    pub open_paths: Vec<String>,
    /// Exporting glyphs whose linked spacing no longer matches its keys.
    pub out_of_sync: Vec<String>,
    /// Exporting glyphs with nothing drawn that should have something.
    pub empty: Vec<String>,
    /// How many glyphs export.
    pub total: usize,
    pub has_designer: bool,
    /// The font has a `.notdef` with nothing in it, so missing letters show nothing.
    pub empty_notdef: bool,
    /// That `.notdef` is locked, so the box can't be drawn for the designer.
    pub notdef_locked: bool,
}

/// Characters that show nothing: spaces, controls, and Unicode's default ignorables
/// (soft hyphen, joiners, direction marks, variation selectors, tags), plus the blank
/// braille pattern.
fn blank_character(c: char) -> bool {
    c.is_whitespace()
        || c.is_control()
        || matches!(c,
            '\u{00AD}' | '\u{034F}' | '\u{061C}' | '\u{115F}' | '\u{1160}' | '\u{17B4}' | '\u{17B5}'
            | '\u{180B}'..='\u{180F}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{206F}' | '\u{2800}' | '\u{3164}' | '\u{FE00}'..='\u{FE0F}' | '\u{FEFF}'
            | '\u{FFA0}' | '\u{1BCA0}'..='\u{1BCA3}' | '\u{1D173}'..='\u{1D17A}'
            | '\u{E0000}'..='\u{E0FFF}')
}

/// Whether a glyph with no drawing is meant to be that way. Besides its characters,
/// its name counts: spaces and joiners often have no code point (`space.tf`).
fn blank_on_purpose(glyph: &Glyph) -> bool {
    let name = glyph.name.as_str();
    let base = name.split('.').next().unwrap_or(name);
    matches!(name, ".notdef" | ".null")
        || matches!(base, "NULL" | "CR" | "nonmarkingreturn" | "softhyphen")
        || base.ends_with("space")
        || base.starts_with("zerowidth")
        || glyph
            .unicodes
            .iter()
            .filter_map(|u| u.char())
            .any(blank_character)
}

/// The exporting glyphs nothing is drawn in, in any layer. A glyph others are built
/// from is kept: leaving it out would change them.
pub fn empty_glyphs(font: &Font) -> Vec<String> {
    let used: HashSet<&str> = font
        .glyphs
        .iter()
        .flat_map(|g| g.layers.iter().flat_map(|l| l.shapes.iter()))
        .filter_map(|s| match s {
            Shape::Component { base, .. } => Some(base.as_str()),
            _ => None,
        })
        .collect();
    font.glyphs
        .iter()
        .filter(|g| {
            g.export
                && g.layers.iter().all(|l| l.shapes.is_empty())
                && g.svg.is_none()
                && g.bitmaps.is_empty()
                && !blank_on_purpose(g)
                && !used.contains(g.name.as_str())
        })
        .map(|g| g.name.clone())
        .collect()
}

/// The font without its empty glyphs, for one export; the source is not touched.
pub fn without_empty(font: &Font) -> Result<Font, String> {
    let empty = empty_glyphs(font);
    if empty.is_empty() {
        return Ok(font.clone());
    }
    crate::processing::prepare(font, &[], &empty, &GlyphProcessing::default()).map(|(f, _)| f)
}

/// The paths of a layer that Correct Path Direction would turn round (indices among
/// its shapes). It also sorts paths, which changes nothing anyone sees; masks and
/// pen strokes fill either way.
fn wrong_way(layer: &Layer) -> Vec<usize> {
    let slots: Vec<usize> = (0..layer.shapes.len())
        .filter(|&i| matches!(layer.shapes[i], Shape::Path(_)))
        .collect();
    crate::pathops::direction_plan(layer)
        .reverse
        .into_iter()
        .map(|i| slots[i])
        .filter(|&i| matches!(&layer.shapes[i], Shape::Path(p) if !p.mask && p.stroke.is_none()))
        .collect()
}

/// The font with every wrong-way path turned round, in unlocked exporting glyphs.
/// Paths keep their order, so masters stay compatible.
pub fn fix_direction(font: &Font) -> Font {
    let mut font = font.clone();
    for glyph in font.glyphs.iter_mut().filter(|g| g.export && !g.locked) {
        for layer in &mut glyph.layers {
            for i in wrong_way(layer) {
                if let Shape::Path(p) = &mut layer.shapes[i] {
                    *p = crate::pathops::reverse(p);
                }
            }
        }
    }
    font
}

fn is_empty_notdef(glyph: &Glyph) -> bool {
    glyph.name == ".notdef" && glyph.export && glyph.layers.iter().all(|l| l.shapes.is_empty())
}

/// The font with the usual box drawn in an empty, unlocked `.notdef`, as tall as each
/// master's capitals.
pub fn draw_notdef(font: &Font) -> Font {
    let mut font = font.clone();
    let heights: Vec<(String, f64)> = font
        .masters
        .iter()
        .map(|m| (m.id.clone(), m.metrics.cap_height.max(200.0)))
        .collect();
    let rect = |points: [(f64, f64); 4]| {
        Shape::Path(Path {
            closed: true,
            nodes: points
                .iter()
                .map(|&(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
            locked: false,
            stroke: None,
            mask: false,
            name: String::new(),
        })
    };
    for glyph in font
        .glyphs
        .iter_mut()
        .filter(|g| !g.locked && is_empty_notdef(g))
    {
        for layer in &mut glyph.layers {
            let Some(&(_, top)) = heights.iter().find(|(id, _)| *id == layer.master_id) else {
                continue;
            };
            // The hole is 200 units narrower than the glyph: under 250 it all but closes.
            if layer.width < 250.0 {
                layer.width = 500.0;
            }
            let right = layer.width - 50.0;
            layer.shapes = vec![
                rect([(50.0, 0.0), (right, 0.0), (right, top), (50.0, top)]),
                rect([
                    (100.0, 50.0),
                    (100.0, top - 50.0),
                    (right - 50.0, top - 50.0),
                    (right - 50.0, 50.0),
                ]),
            ];
        }
    }
    font
}

pub fn quick_check(font: &Font) -> QuickCheck {
    let mut check = QuickCheck {
        empty: empty_glyphs(font),
        has_designer: font
            .info
            .designer
            .as_deref()
            .is_some_and(|d| !d.trim().is_empty()),
        empty_notdef: font.glyphs.iter().any(is_empty_notdef),
        notdef_locked: font.glyphs.iter().any(|g| g.locked && is_empty_notdef(g)),
        ..QuickCheck::default()
    };
    let has_keys = font
        .glyphs
        .iter()
        .any(|g| g.layers.iter().any(|l| !l.metrics_keys.is_empty()));
    // What Update Metrics would change.
    let updated = has_keys.then(|| crate::metricskeys::apply_all(font).0);
    for glyph in font.glyphs.iter().filter(|g| g.export) {
        check.total += 1;
        if glyph.layers.iter().any(|l| !wrong_way(l).is_empty()) {
            check.wrong_direction.push(glyph.name.clone());
        }
        if glyph.layers.iter().any(|l| {
            l.shapes
                .iter()
                .any(|s| matches!(s, Shape::Path(p) if !p.closed && p.stroke.is_none()))
        }) {
            check.open_paths.push(glyph.name.clone());
        }
        if updated
            .as_ref()
            .and_then(|f| f.glyph(&glyph.name))
            .is_some_and(|a| a.layers != glyph.layers)
        {
            check.out_of_sync.push(glyph.name.clone());
        }
    }
    check
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_what_is_empty_and_leaves_spaces_alone() {
        let mut font = crate::sample::sample_font();
        let drawn = quick_check(&font);
        assert!(!drawn.empty.contains(&"space".to_string()), "{drawn:?}");
        assert!(!drawn.empty.contains(&".notdef".to_string()));
        assert!(!drawn.empty.is_empty());
        assert_eq!(drawn.empty, empty_glyphs(&font));

        let smaller = without_empty(&font).unwrap();
        assert!(empty_glyphs(&smaller).is_empty());
        assert_eq!(smaller.glyphs.len(), font.glyphs.len() - drawn.empty.len());
        assert!(smaller.glyph("space").is_some());

        font.info.designer = Some("  ".into());
        assert!(!quick_check(&font).has_designer);
        font.info.designer = Some("Ada".into());
        assert!(quick_check(&font).has_designer);
    }

    #[test]
    fn finds_open_and_wrong_way_paths() {
        let mut font = crate::sample::sample_font();
        let clean = quick_check(&font);
        assert!(clean.wrong_direction.is_empty(), "{clean:?}");
        assert!(clean.open_paths.is_empty(), "{clean:?}");

        let name = font
            .glyphs
            .iter()
            .find(|g| {
                g.layers
                    .iter()
                    .any(|l| l.shapes.iter().any(|s| matches!(s, Shape::Path(_))))
            })
            .unwrap()
            .name
            .clone();
        let glyph = font.glyph_mut(&name).unwrap();
        for shape in &mut glyph.layers[0].shapes {
            if let Shape::Path(p) = shape {
                *p = crate::pathops::reverse(p);
            }
        }
        assert_eq!(
            quick_check(&font).wrong_direction,
            std::slice::from_ref(&name)
        );

        let glyph = font.glyph_mut(&name).unwrap();
        if let Some(Shape::Path(p)) = glyph.layers[0]
            .shapes
            .iter_mut()
            .find(|s| matches!(s, Shape::Path(_)))
        {
            p.closed = false;
        }
        assert_eq!(quick_check(&font).open_paths, [name]);
    }

    #[test]
    fn safe_fixes_clear_what_they_fix() {
        let mut font = crate::sample::sample_font();
        let glyph = font.glyph_mut("H").unwrap();
        for shape in &mut glyph.layers[0].shapes {
            if let Shape::Path(p) = shape {
                *p = crate::pathops::reverse(p);
            }
        }
        assert_eq!(quick_check(&font).wrong_direction, ["H"]);
        assert!(quick_check(&fix_direction(&font))
            .wrong_direction
            .is_empty());

        font.glyphs.retain(|g| g.name != ".notdef");
        let mut notdef = font.glyph("space").unwrap().clone();
        notdef.name = ".notdef".into();
        notdef.unicodes.clear();
        font.glyphs.push(notdef);
        assert!(quick_check(&font).empty_notdef);
        let drawn = quick_check(&draw_notdef(&font));
        assert!(!drawn.empty_notdef);
        assert!(!drawn.wrong_direction.contains(&".notdef".to_string()));
    }

    #[test]
    fn keeps_what_is_blank_on_purpose() {
        let mut font = crate::sample::sample_font();
        let space = font.glyph("space").unwrap().clone();
        let added = [
            ("softhyphen", Some(0x00AD)),
            ("uni061C", Some(0x061C)),
            ("uni2067", Some(0x2067)),
            ("uniFE0F", Some(0xFE0F)),
            ("space.tf", None),
            ("zerowidthjoiner.alt", None),
        ];
        for (name, code) in added {
            let mut g = space.clone();
            g.name = name.into();
            g.unicodes = code.map(crate::model::Codepoint).into_iter().collect();
            font.glyphs.push(g);
        }
        let empty = empty_glyphs(&font);
        for (name, _) in added {
            assert!(!empty.iter().any(|e| e == name), "{name}");
        }
    }

    #[test]
    fn notdef_box_fits_and_respects_the_lock() {
        let mut font = crate::sample::sample_font();
        font.glyphs.retain(|g| g.name != ".notdef");
        let mut notdef = font.glyph("space").unwrap().clone();
        notdef.name = ".notdef".into();
        notdef.unicodes.clear();
        for layer in &mut notdef.layers {
            layer.width = 200.0;
        }
        font.glyphs.push(notdef);
        let drawn = draw_notdef(&font);
        let layer = &drawn.glyph(".notdef").unwrap().layers[0];
        assert_eq!(layer.width, 500.0);
        assert!(!quick_check(&font).notdef_locked);

        font.glyph_mut(".notdef").unwrap().locked = true;
        assert!(quick_check(&font).notdef_locked);
        assert!(quick_check(&draw_notdef(&font)).empty_notdef);
    }
}
