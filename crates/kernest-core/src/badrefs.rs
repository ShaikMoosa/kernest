//! Bad component references (SMO-88, Glyphs Handbook 9.1.6): a component whose base
//! glyph is missing, or whose base leads back to the glyph itself.
//!
//! Such fonts still open (a file may reference a glyph that was deleted, or arrive
//! with a cycle). Edit View draws the component as a placeholder, Font Info lists the
//! problems, and export leaves those components out so the compiler never sees them.
//! A component whose base is empty in that master is fine; it only gets a marker.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::edit::component_creates_cycle;
use crate::model::{Font, Shape};

/// Why a component is drawn as a placeholder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Placeholder {
    /// There is no glyph with the base's name.
    Missing,
    /// The base has nothing drawn in this master.
    Empty,
    /// The base contains this glyph, directly or through its own components.
    Circular,
}

/// How a component of `glyph` on `base` is drawn in the master `master_id`: `None`
/// when it draws normally.
pub fn placeholder(font: &Font, glyph: &str, base: &str, master_id: &str) -> Option<Placeholder> {
    let Some(b) = font.glyph(base) else {
        return Some(Placeholder::Missing);
    };
    if component_creates_cycle(font, glyph, base) {
        return Some(Placeholder::Circular);
    }
    b.layer(master_id)
        .is_none_or(|l| l.shapes.is_empty())
        .then_some(Placeholder::Empty)
}

/// Every glyph and base with a missing or circular reference, once each, in glyph
/// order.
pub fn bad_references(font: &Font) -> Vec<(String, String, Placeholder)> {
    let mut out = Vec::new();
    for g in &font.glyphs {
        let mut seen = BTreeSet::new();
        for l in &g.layers {
            for s in &l.shapes {
                let Shape::Component { base, .. } = s else {
                    continue;
                };
                if !seen.insert(base.as_str()) {
                    continue;
                }
                let kind = if font.glyph(base).is_none() {
                    Placeholder::Missing
                } else if component_creates_cycle(font, &g.name, base) {
                    Placeholder::Circular
                } else {
                    continue;
                };
                out.push((g.name.clone(), base.clone(), kind));
            }
        }
    }
    out
}

/// The bad references in plain words, for Font Info and the export report.
pub fn messages(font: &Font) -> Vec<String> {
    bad_references(font)
        .into_iter()
        .map(|(glyph, base, kind)| match kind {
            Placeholder::Circular => {
                format!("\"{glyph}\" uses \"{base}\" as a component, which contains it in turn.")
            }
            _ => format!(
                "\"{glyph}\" uses the component \"{base}\", but there is no glyph with that name."
            ),
        })
        .collect()
}

/// The font without its missing and circular components, for export. Returns the
/// font unchanged (a clone) when there are none.
pub fn without_bad_components(font: &Font) -> Font {
    let bad: BTreeSet<(String, String)> = bad_references(font)
        .into_iter()
        .map(|(g, b, _)| (g, b))
        .collect();
    let mut f = font.clone();
    if bad.is_empty() {
        return f;
    }
    for g in &mut f.glyphs {
        let name = g.name.clone();
        for l in &mut g.layers {
            l.shapes.retain(|s| match s {
                Shape::Component { base, .. } => !bad.contains(&(name.clone(), base.clone())),
                Shape::Path(_) => true,
            });
        }
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Shape, IDENTITY};
    use crate::sample::sample_font;
    use std::collections::BTreeMap;

    fn component(base: &str) -> Shape {
        Shape::Component {
            base: base.into(),
            transform: IDENTITY,
            smart: BTreeMap::new(),
            align: false,
            anchor: None,
            locked: false,
        }
    }

    #[test]
    fn missing_circular_and_empty_bases() {
        let mut f = sample_font();
        let m = f.masters[0].id.clone();
        // A uses a deleted glyph; H and O use each other; I uses the empty space.
        f.glyph_mut("A").unwrap().layers[0]
            .shapes
            .push(component("gone"));
        f.glyph_mut("H").unwrap().layers[0]
            .shapes
            .push(component("O"));
        f.glyph_mut("O").unwrap().layers[0]
            .shapes
            .push(component("H"));
        f.glyph_mut("I").unwrap().layers[0]
            .shapes
            .push(component("space"));
        // Such a font is still valid: it opens, with placeholders.
        f.validate().unwrap();

        assert_eq!(placeholder(&f, "A", "gone", &m), Some(Placeholder::Missing));
        assert_eq!(placeholder(&f, "H", "O", &m), Some(Placeholder::Circular));
        assert_eq!(placeholder(&f, "I", "space", &m), Some(Placeholder::Empty));
        assert_eq!(placeholder(&f, "O", "I", &m), None);

        let bad = bad_references(&f);
        assert_eq!(
            bad,
            [
                ("A".to_string(), "gone".to_string(), Placeholder::Missing),
                ("H".to_string(), "O".to_string(), Placeholder::Circular),
                ("O".to_string(), "H".to_string(), Placeholder::Circular),
            ]
        );
        let msgs = messages(&f);
        assert_eq!(
            msgs[0],
            "\"A\" uses the component \"gone\", but there is no glyph with that name."
        );
        assert_eq!(
            msgs[1],
            "\"H\" uses \"O\" as a component, which contains it in turn."
        );

        // Export's copy has neither the missing nor the circular components; the
        // empty one stays (it simply draws nothing).
        let clean = without_bad_components(&f);
        assert!(bad_references(&clean).is_empty());
        let comps = |name: &str| {
            clean.glyph(name).unwrap().layers[0]
                .shapes
                .iter()
                .filter(|s| matches!(s, Shape::Component { .. }))
                .count()
        };
        assert_eq!((comps("H"), comps("O"), comps("I")), (0, 0, 1));
        assert_eq!(
            comps("A"),
            f.glyph("A").unwrap().layers[0]
                .shapes
                .iter()
                .filter(|s| matches!(s, Shape::Component { .. }))
                .count()
                - 1
        );
    }
}
