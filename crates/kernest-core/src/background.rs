//! Moving outline work aside into a layer's background: a reference drawing that
//! is shown behind the outline but never exports.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::model::{Background, Font, Glyph, Layer, Path, Shape};
use crate::transform::Selection;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Edit {
    /// Replace the background with the selection.
    ToBackground,
    /// Append the selection to the background.
    AddToBackground,
    /// Exchange foreground and background.
    Swap,
    /// Drop the background.
    Clear,
}

/// Splits off the selected shapes and anchors. An empty selection takes everything;
/// a path counts as selected when any of its nodes is.
fn take(layer: &mut Layer, sel: &Selection) -> (Vec<Shape>, Vec<crate::model::Anchor>) {
    let whole = sel.is_empty();
    let mut kept = Vec::new();
    let mut taken = Vec::new();
    let (mut pi, mut ci) = (0usize, 0usize);
    for shape in layer.shapes.drain(..) {
        let selected = match &shape {
            Shape::Path(_) => {
                let s = whole || sel.nodes.iter().any(|&(p, _)| p == pi);
                pi += 1;
                s
            }
            Shape::Component { .. } => {
                let s = whole || sel.components.contains(&ci);
                ci += 1;
                s
            }
        };
        if selected {
            taken.push(shape);
        } else {
            kept.push(shape);
        }
    }
    layer.shapes = kept;
    let mut kept_anchors = Vec::new();
    let mut taken_anchors = Vec::new();
    for a in layer.anchors.drain(..) {
        if whole || sel.anchors.contains(&a.name) {
            taken_anchors.push(a);
        } else {
            kept_anchors.push(a);
        }
    }
    layer.anchors = kept_anchors;
    (taken, taken_anchors)
}

pub fn selection_to_background(layer: &mut Layer, sel: &Selection) {
    let (shapes, anchors) = take(layer, sel);
    layer.background = Some(Background { shapes, anchors });
}

pub fn add_selection_to_background(layer: &mut Layer, sel: &Selection) {
    let (shapes, anchors) = take(layer, sel);
    let bg = layer.background.get_or_insert_with(Background::default);
    bg.shapes.extend(shapes);
    bg.anchors.extend(anchors);
}

pub fn swap_with_background(layer: &mut Layer) {
    let bg = layer.background.take().unwrap_or_default();
    let old = Background {
        shapes: std::mem::take(&mut layer.shapes),
        anchors: std::mem::take(&mut layer.anchors),
    };
    layer.shapes = bg.shapes;
    layer.anchors = bg.anchors;
    layer.background = if old.is_empty() { None } else { Some(old) };
}

pub fn clear_background(layer: &mut Layer) {
    layer.background = None;
}

/// Returns `font` with the background edit applied to one layer.
pub fn edited(font: &Font, glyph: &str, key: &str, edit: Edit, sel: &Selection) -> Result<Font> {
    let mut next = font.clone();
    let layer = next
        .glyph_mut(glyph)
        .ok_or_else(|| Error::Invalid(format!("no glyph named \"{glyph}\"")))?
        .layer_mut(key)
        .ok_or_else(|| {
            Error::Invalid(format!(
                "glyph \"{glyph}\" has no layer for master \"{key}\""
            ))
        })?;
    match edit {
        Edit::ToBackground => selection_to_background(layer, sel),
        Edit::AddToBackground => add_selection_to_background(layer, sel),
        Edit::Swap => swap_with_background(layer),
        Edit::Clear => clear_background(layer),
    }
    Ok(next)
}

/// Replaces the background's contents (drawn on while editing the background).
/// An empty drawing removes the background.
pub fn updated(
    font: &Font,
    glyph: &str,
    key: &str,
    shapes: Vec<Shape>,
    anchors: Vec<crate::model::Anchor>,
) -> Result<Font> {
    let mut next = font.clone();
    let layer = next
        .glyph_mut(glyph)
        .ok_or_else(|| Error::Invalid(format!("no glyph named \"{glyph}\"")))?
        .layer_mut(key)
        .ok_or_else(|| {
            Error::Invalid(format!(
                "glyph \"{glyph}\" has no layer for master \"{key}\""
            ))
        })?;
    layer.background = Some(Background { shapes, anchors }).filter(|b| !b.is_empty());
    Ok(next)
}

/// Puts another font's drawing of each named glyph into the background of this
/// font's layer for `master_id`, from the master of the same name (else the first).
/// A glyph is matched by its code point, else by its name. The drawing is scaled
/// to this font's units-per-em, and components are copied as outlines, so the
/// background looks as it does there.
/// Returns the new font and how many glyphs got one; locked glyphs and glyphs the
/// other font lacks or draws nothing for are left alone.
pub fn assign_from(
    font: &Font,
    source: &Font,
    glyphs: &[String],
    master_id: &str,
) -> Result<(Font, usize)> {
    let master = font
        .master(master_id)
        .ok_or_else(|| Error::Invalid(format!("No master with id \"{master_id}\"")))?;
    let other = source
        .masters
        .iter()
        .find(|m| m.name == master.name)
        .or_else(|| source.masters.first())
        .ok_or_else(|| Error::Invalid("The other font has no masters.".into()))?;
    let by_name: HashMap<&str, &Glyph> =
        source.glyphs.iter().map(|g| (g.name.as_str(), g)).collect();
    let mut by_code = HashMap::new();
    for g in &source.glyphs {
        for c in &g.unicodes {
            by_code.entry(c.0).or_insert(g);
        }
    }
    let scale = match source.info.units_per_em {
        0 => 1.0,
        theirs => f64::from(font.info.units_per_em) / f64::from(theirs),
    };
    let mut next = font.clone();
    let mut count = 0;
    let positions: HashMap<&str, usize> = font
        .glyphs
        .iter()
        .enumerate()
        .map(|(i, g)| (g.name.as_str(), i))
        .collect();
    for name in glyphs {
        let Some(&i) = positions.get(name.as_str()) else {
            continue;
        };
        let glyph = &mut next.glyphs[i];
        if glyph.locked {
            continue;
        }
        let found = glyph
            .unicodes
            .iter()
            .find_map(|c| by_code.get(&c.0))
            .or_else(|| by_name.get(name.as_str()));
        let Some(layer) = found.and_then(|g| g.layer(&other.id)) else {
            continue;
        };
        let mut drawn = crate::smart::decompose_layer(source, layer);
        if drawn.shapes.is_empty() {
            continue;
        }
        resize(&mut drawn, scale);
        if let Some(target) = glyph.layer_mut(master_id) {
            target.background = Some(Background {
                shapes: drawn.shapes,
                anchors: drawn.anchors,
            });
            count += 1;
        }
    }
    Ok((next, count))
}

/// Scales another font's drawing, pen widths included, to this font's units.
fn resize(layer: &mut Layer, scale: f64) {
    if scale == 1.0 {
        return;
    }
    crate::transform::apply(
        layer,
        &Selection::default(),
        &crate::transform::scale(scale, scale),
        (0.0, 0.0),
    );
    let k = |v: &mut Option<f64>| *v = v.map(|v| v * scale);
    for shape in &mut layer.shapes {
        let Shape::Path(Path {
            stroke: Some(stroke),
            ..
        }) = shape
        else {
            continue;
        };
        stroke.width *= scale;
        k(&mut stroke.height);
        stroke.widths.values_mut().for_each(|w| *w *= scale);
        for p in &mut stroke.points {
            k(&mut p.width);
            k(&mut p.height);
        }
    }
}

/// Applies a background edit to the named glyphs' layers for `master_id`. Returns the
/// new font and how many glyphs changed; locked glyphs are left alone.
///
/// Across many glyphs only drawn paths move: components and anchors stay where they
/// are, so accented letters keep their parts and marks keep their places.
pub fn edit_all(font: &Font, glyphs: &[String], master_id: &str, edit: Edit) -> (Font, usize) {
    let mut next = font.clone();
    let mut count = 0;
    let positions: HashMap<&str, usize> = font
        .glyphs
        .iter()
        .enumerate()
        .map(|(i, g)| (g.name.as_str(), i))
        .collect();
    for name in glyphs {
        let Some(&i) = positions.get(name.as_str()) else {
            continue;
        };
        let glyph = &mut next.glyphs[i];
        if glyph.locked {
            continue;
        }
        if let Some(layer) = glyph.layer_mut(master_id) {
            count += usize::from(edit_paths(layer, edit));
        }
    }
    (next, count)
}

/// One layer's part of `edit_all`. Returns whether it changed.
fn edit_paths(layer: &mut Layer, edit: Edit) -> bool {
    if edit == Edit::Clear {
        return layer.background.take().is_some();
    }
    let drawn = layer.shapes.iter().any(|s| matches!(s, Shape::Path(_)));
    // Nothing to move must not replace a reference with an empty drawing.
    let behind = layer
        .background
        .as_ref()
        .is_some_and(|b| !b.shapes.is_empty());
    if !drawn && !(edit == Edit::Swap && behind) {
        return false;
    }
    let (paths, mut kept): (Vec<_>, Vec<_>) = std::mem::take(&mut layer.shapes)
        .into_iter()
        .partition(|s| matches!(s, Shape::Path(_)));
    let moved = Background {
        shapes: paths,
        anchors: Vec::new(),
    };
    match edit {
        Edit::ToBackground => layer.background = Some(moved),
        Edit::AddToBackground => layer
            .background
            .get_or_insert_with(Background::default)
            .shapes
            .extend(moved.shapes),
        Edit::Swap => {
            let back = layer.background.take().unwrap_or_default();
            kept.splice(0..0, back.shapes);
            // The background's anchors stay with it, the glyph's with the glyph.
            let back = Background {
                anchors: back.anchors,
                ..moved
            };
            layer.background = Some(back).filter(|b| !b.is_empty());
        }
        Edit::Clear => {}
    }
    layer.shapes = kept;
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Anchor, Node, NodeKind};
    use crate::sample::sample_font;

    fn two_rects() -> Layer {
        let mut l = Layer::new("m01", 600.0);
        let rect = |x0: f64| {
            Shape::Path(Path {
                name: String::new(),
                locked: false,
                stroke: None,
                mask: false,
                closed: true,
                nodes: vec![
                    Node::new(x0, 0.0, NodeKind::Line),
                    Node::new(x0 + 90.0, 0.0, NodeKind::Line),
                    Node::new(x0 + 90.0, 700.0, NodeKind::Line),
                    Node::new(x0, 700.0, NodeKind::Line),
                ],
            })
        };
        l.shapes = vec![rect(80.0), rect(510.0)];
        l.anchors = vec![
            Anchor {
                name: "top".into(),
                x: 125.0,
                y: 700.0,
            },
            Anchor {
                name: "bottom".into(),
                x: 125.0,
                y: 0.0,
            },
        ];
        l
    }

    #[test]
    fn backgrounds_come_from_another_font_and_clear_again() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let mut source = font.clone();
        source
            .glyph_mut("H")
            .unwrap()
            .layer_mut(&id)
            .unwrap()
            .shapes = two_rects().shapes;
        let names = vec!["H".to_string(), "missing".to_string()];
        let (next, count) = assign_from(&font, &source, &names, &id).unwrap();
        assert_eq!(count, 1);
        let layer = next.glyph("H").unwrap().layer(&id).unwrap();
        assert_eq!(
            layer.background.as_ref().unwrap().shapes,
            two_rects().shapes
        );
        // The outline itself stays as it was.
        assert_eq!(
            layer.shapes,
            font.glyph("H").unwrap().layer(&id).unwrap().shapes
        );
        let (cleared, count) = edit_all(&next, &names, &id, Edit::Clear);
        assert_eq!(count, 1);
        assert!(cleared
            .glyph("H")
            .unwrap()
            .layer(&id)
            .unwrap()
            .background
            .is_none());
    }

    fn drawing_of(font: &Font, glyph: &str) -> Layer {
        let id = &font.masters[0].id;
        font.glyph(glyph).unwrap().layer(id).unwrap().clone()
    }

    #[test]
    fn many_glyphs_move_their_outlines_and_keep_components_and_anchors() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.shapes = two_rects().shapes;
        layer.shapes.push(Shape::Component {
            base: "I".into(),
            transform: crate::model::IDENTITY,
            smart: Default::default(),
            align: false,
            anchor: None,
            locked: false,
        });
        layer.anchors = two_rects().anchors;
        font.glyph_mut("I").unwrap().locked = true;
        let names = ["H".to_string(), "I".to_string()];

        let (next, count) = edit_all(&font, &names, &id, Edit::ToBackground);
        assert_eq!(count, 1);
        let h = drawing_of(&next, "H");
        assert!(matches!(h.shapes[..], [Shape::Component { .. }]));
        assert_eq!(h.anchors, two_rects().anchors);
        assert_eq!(h.background.unwrap().shapes, two_rects().shapes);
        assert_eq!(drawing_of(&next, "I"), drawing_of(&font, "I"));

        // With no outline left, a second move keeps the reference.
        let (again, count) = edit_all(&next, &names, &id, Edit::ToBackground);
        assert_eq!(count, 0);
        assert_eq!(drawing_of(&again, "H"), drawing_of(&next, "H"));

        // Swap puts the outline back, and Add to Background piles onto what is there.
        let (back, count) = edit_all(&next, &names, &id, Edit::Swap);
        assert_eq!(count, 1);
        assert_eq!(drawing_of(&back, "H"), drawing_of(&font, "H"));
        let mut both = back.clone();
        let layer = both.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.background = Some(Background {
            shapes: two_rects().shapes,
            anchors: Vec::new(),
        });
        let (added, _) = edit_all(&both, &names, &id, Edit::AddToBackground);
        assert_eq!(drawing_of(&added, "H").background.unwrap().shapes.len(), 4);
    }

    #[test]
    fn swapping_many_glyphs_leaves_anchors_where_they_are() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let mut reference = two_rects();
        reference.anchors.truncate(1);
        reference.anchors[0].x += 100.0;
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.anchors = two_rects().anchors;
        layer.background = Some(Background {
            shapes: reference.shapes,
            anchors: reference.anchors.clone(),
        });
        let names = ["H".to_string()];

        let (swapped, _) = edit_all(&font, &names, &id, Edit::Swap);
        let h = drawing_of(&swapped, "H");
        assert_eq!(h.anchors, two_rects().anchors);
        assert_eq!(h.background.unwrap().anchors, reference.anchors);

        let (back, _) = edit_all(&swapped, &names, &id, Edit::Swap);
        assert_eq!(drawing_of(&back, "H"), drawing_of(&font, "H"));
    }

    #[test]
    fn a_reference_is_scaled_to_the_fonts_units_per_em() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let mut source = font.clone();
        source.info.units_per_em = font.info.units_per_em * 2;
        let layer = source.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.shapes = two_rects().shapes;
        layer.anchors = two_rects().anchors;
        let (next, _) = assign_from(&font, &source, &["H".to_string()], &id).unwrap();
        let bg = next
            .glyph("H")
            .unwrap()
            .layer(&id)
            .unwrap()
            .background
            .clone()
            .unwrap();
        let Shape::Path(p) = &bg.shapes[0] else {
            panic!("a path");
        };
        assert_eq!((p.nodes[2].x, p.nodes[2].y), (85.0, 350.0));
        assert_eq!((bg.anchors[0].x, bg.anchors[0].y), (62.5, 350.0));
    }

    #[test]
    fn a_reference_is_matched_by_code_point_before_name() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let mut source = font.clone();
        // A compiled font can name glyphs its own way, or reuse a name for another
        // character.
        source.glyph_mut("H").unwrap().name = "glyph00042".into();
        let other = source.glyph_mut("I").unwrap();
        other.name = "H".into();
        let h = source.glyph_mut("glyph00042").unwrap();
        h.layer_mut(&id).unwrap().shapes = two_rects().shapes;
        let (next, count) = assign_from(&font, &source, &["H".to_string()], &id).unwrap();
        assert_eq!(count, 1);
        let bg = next
            .glyph("H")
            .unwrap()
            .layer(&id)
            .unwrap()
            .background
            .clone()
            .unwrap();
        assert_eq!(bg.shapes, two_rects().shapes);
    }

    #[test]
    fn selection_to_background_moves_only_selection() {
        let mut l = two_rects();
        let sel = Selection {
            nodes: vec![(1, 0)],
            components: vec![],
            anchors: vec!["top".into()],
        };
        selection_to_background(&mut l, &sel);
        assert_eq!(l.shapes.len(), 1);
        assert_eq!(l.anchors.len(), 1);
        assert_eq!(l.anchors[0].name, "bottom");
        let bg = l.background.as_ref().unwrap();
        assert_eq!(bg.shapes.len(), 1);
        assert_eq!(bg.anchors.len(), 1);
        assert_eq!(bg.anchors[0].name, "top");
    }

    #[test]
    fn empty_selection_moves_everything() {
        let mut l = two_rects();
        selection_to_background(&mut l, &Selection::default());
        assert!(l.shapes.is_empty() && l.anchors.is_empty());
        assert_eq!(l.background.as_ref().unwrap().shapes.len(), 2);
    }

    #[test]
    fn add_appends_to_existing_background() {
        let mut l = two_rects();
        let first = Selection {
            nodes: vec![(0, 0)],
            components: vec![],
            anchors: vec![],
        };
        selection_to_background(&mut l, &first);
        let second = Selection {
            nodes: vec![(0, 0)],
            components: vec![],
            anchors: vec![],
        };
        add_selection_to_background(&mut l, &second);
        assert!(l.shapes.is_empty());
        assert_eq!(l.background.as_ref().unwrap().shapes.len(), 2);
    }

    #[test]
    fn swap_exchanges_both_ways() {
        let mut l = two_rects();
        selection_to_background(
            &mut l,
            &Selection {
                nodes: vec![(1, 0)],
                components: vec![],
                anchors: vec![],
            },
        );
        swap_with_background(&mut l);
        assert_eq!(l.shapes.len(), 1);
        assert_eq!(l.background.as_ref().unwrap().shapes.len(), 1);
        swap_with_background(&mut l);
        assert_eq!(l.shapes.len(), 1);
        assert_eq!(l.background.as_ref().unwrap().shapes.len(), 1);
    }

    #[test]
    fn swap_with_empty_background_moves_foreground_aside() {
        let mut l = two_rects();
        swap_with_background(&mut l);
        assert!(l.shapes.is_empty());
        assert_eq!(l.background.as_ref().unwrap().shapes.len(), 2);
        swap_with_background(&mut l);
        assert_eq!(l.shapes.len(), 2);
        assert!(l.background.is_none());
    }

    #[test]
    fn clear_drops_background() {
        let mut l = two_rects();
        selection_to_background(&mut l, &Selection::default());
        clear_background(&mut l);
        assert!(l.background.is_none());
        assert!(l.shapes.is_empty());
    }

    #[test]
    fn background_edit_is_one_undoable_step() {
        let mut f = sample_font();
        let mut hist = crate::edit::History::default();
        let next = edited(&f, "H", "m01", Edit::ToBackground, &Selection::default()).unwrap();
        assert!(hist.apply_font(&mut f, next).unwrap());
        assert!(f
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .background
            .is_some());
        hist.undo(&mut f);
        assert!(f
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .background
            .is_none());
        assert_eq!(f.glyph("H").unwrap().layer("m01").unwrap().shapes.len(), 3);
    }

    #[test]
    fn updated_replaces_contents_and_empty_removes() {
        let f = sample_font();
        let rect = Shape::Path(Path {
            name: String::new(),
            locked: false,
            stroke: None,
            mask: false,
            closed: true,
            nodes: vec![
                Node::new(0.0, 0.0, NodeKind::Line),
                Node::new(10.0, 0.0, NodeKind::Line),
                Node::new(10.0, 10.0, NodeKind::Line),
            ],
        });
        let next = updated(&f, "H", "m01", vec![rect], vec![]).unwrap();
        let bg = next
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .background
            .as_ref()
            .unwrap();
        assert_eq!(bg.shapes.len(), 1);
        assert_eq!(
            next.glyph("H").unwrap().layer("m01").unwrap().shapes.len(),
            3
        );
        let next = updated(&next, "H", "m01", vec![], vec![]).unwrap();
        assert!(next
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .background
            .is_none());
        assert!(updated(&f, "nope", "m01", vec![], vec![]).is_err());
    }
}
