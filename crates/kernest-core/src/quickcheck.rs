//! The Export screen's quick check (SMO-540): the few things worth knowing before an
//! export, read from the source without building anything.

use std::collections::HashSet;

use serde::Serialize;

use crate::model::{Font, Glyph, GlyphProcessing, Shape};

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
}

/// Whether a glyph with no drawing is meant to be that way: spaces, controls and
/// joiners, and the placeholder names fonts carry for them.
fn blank_on_purpose(glyph: &Glyph) -> bool {
    matches!(
        glyph.name.as_str(),
        ".notdef" | ".null" | "NULL" | "CR" | "nonmarkingreturn"
    ) || glyph.unicodes.iter().filter_map(|u| u.char()).any(|c| {
        c.is_whitespace()
            || c.is_control()
            || matches!(c, '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2064}' | '\u{FEFF}')
    })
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

pub fn quick_check(font: &Font) -> QuickCheck {
    let mut check = QuickCheck {
        empty: empty_glyphs(font),
        has_designer: font
            .info
            .designer
            .as_deref()
            .is_some_and(|d| !d.trim().is_empty()),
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
        // Only paths Correct Path Direction would turn round: it also sorts them,
        // which changes nothing anyone sees. Masks and pen strokes fill either way.
        if glyph.layers.iter().any(|l| {
            let paths: Vec<_> = l
                .shapes
                .iter()
                .filter_map(|s| match s {
                    Shape::Path(p) => Some(p),
                    _ => None,
                })
                .collect();
            crate::pathops::direction_plan(l)
                .reverse
                .iter()
                .any(|&i| !paths[i].mask && paths[i].stroke.is_none())
        }) {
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
}
