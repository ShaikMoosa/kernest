//! SMO-72: keeping manual TrueType hints honest while the outline is edited.
//!
//! Hints are attached to nodes by (path, node) number. Until the TrueType
//! Instructor can move hints along with their nodes, an edit that renumbers a
//! path's nodes — adding or deleting nodes, reordering them, adding or removing
//! paths in front of it — removes the hints that use that path, rather than leave
//! them on the wrong nodes. Moving nodes keeps their numbers, and their hints.

use crate::model::{Font, Layer, Shape};

/// Per path: its node positions, in order.
fn paths(layer: &Layer) -> Vec<Vec<(i64, i64)>> {
    layer
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(
                p.nodes
                    .iter()
                    .map(|n| ((n.x * 64.0).round() as i64, (n.y * 64.0).round() as i64))
                    .collect(),
            ),
            _ => None,
        })
        .collect()
}

/// Whether a path's nodes were renumbered rather than just moved: a different
/// count, or the same points in a different order (reversed, a new first node).
fn renumbered(old: &[(i64, i64)], new: &[(i64, i64)]) -> bool {
    if old.len() != new.len() {
        return true;
    }
    if old == new {
        return false;
    }
    let mut a = old.to_vec();
    let mut b = new.to_vec();
    a.sort_unstable();
    b.sort_unstable();
    a == b
}

/// Removes from `new` the TrueType hints that use a path `old` → `new` renumbered.
/// Returns how many were removed.
pub fn reconcile(old: &Layer, new: &mut Layer) -> usize {
    if new.tt_hints.is_empty() {
        return 0;
    }
    let (a, b) = (paths(old), paths(new));
    // Paths added or removed shift the numbers of every path from the first one
    // that differs at all; otherwise only the renumbered paths are affected.
    let changed: Vec<bool> = if a.len() != b.len() {
        let first = a
            .iter()
            .zip(&b)
            .position(|(x, y)| x != y)
            .unwrap_or(a.len().min(b.len()));
        (0..b.len()).map(|i| i >= first).collect()
    } else {
        a.iter().zip(&b).map(|(x, y)| renumbered(x, y)).collect()
    };
    let before = new.tt_hints.len();
    new.tt_hints.retain(|h| {
        h.nodes()
            .all(|[p, n]| !changed.get(p).copied().unwrap_or(true) && b[p].len() > n)
    });
    before - new.tt_hints.len()
}

/// [`reconcile`] for every layer of every glyph in `new` that also exists in `old`.
pub fn reconcile_font(old: &Font, new: &mut Font) -> usize {
    if !new
        .glyphs
        .iter()
        .any(|g| g.layers.iter().any(|l| !l.tt_hints.is_empty()))
    {
        return 0;
    }
    let mut removed = 0;
    for g in &mut new.glyphs {
        let Some(og) = old.glyph(&g.name) else {
            continue;
        };
        for l in &mut g.layers {
            if l.tt_hints.is_empty() {
                continue;
            }
            if let Some(ol) = og.layer(l.key()) {
                if ol != &*l {
                    removed += reconcile(ol, l);
                }
            }
        }
    }
    removed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Node, NodeKind, Path, TtHint, TtHintKind, TtRounding};

    fn square(x: f64) -> Shape {
        Shape::Path(Path {
            closed: true,
            nodes: vec![
                Node::new(x, 0.0, NodeKind::Line),
                Node::new(x + 100.0, 0.0, NodeKind::Line),
                Node::new(x + 100.0, 100.0, NodeKind::Line),
                Node::new(x, 100.0, NodeKind::Line),
            ],
            locked: false,
            stroke: None,
            mask: false,
        })
    }

    fn stem(path: usize) -> TtHint {
        TtHint {
            kind: TtHintKind::Stem,
            horizontal: false,
            origin: [path, 0],
            target: Some([path, 1]),
            direction: None,
            other1: None,
            other2: None,
            rounding: TtRounding::Round,
            stem: None,
            extra: String::new(),
        }
    }

    fn layer() -> Layer {
        let mut l = Layer::new("m01", 500.0);
        l.shapes = vec![square(0.0), square(200.0)];
        l.tt_hints = vec![stem(0), stem(1)];
        l
    }

    fn path_mut(l: &mut Layer, i: usize) -> &mut Path {
        match &mut l.shapes[i] {
            Shape::Path(p) => p,
            _ => unreachable!(),
        }
    }

    #[test]
    fn moving_nodes_keeps_the_hints() {
        let old = layer();
        let mut new = old.clone();
        path_mut(&mut new, 0).nodes[1].x += 10.0;
        assert_eq!(reconcile(&old, &mut new), 0);
        assert_eq!(new.tt_hints.len(), 2);
    }

    #[test]
    fn adding_a_node_drops_only_that_paths_hints() {
        let old = layer();
        let mut new = old.clone();
        path_mut(&mut new, 1)
            .nodes
            .insert(1, Node::new(250.0, 0.0, NodeKind::Line));
        assert_eq!(reconcile(&old, &mut new), 1);
        assert_eq!(new.tt_hints, vec![stem(0)]);
    }

    #[test]
    fn reordering_nodes_counts_as_renumbering() {
        let old = layer();
        let mut new = old.clone();
        path_mut(&mut new, 0).nodes.rotate_left(1);
        assert_eq!(reconcile(&old, &mut new), 1);
        assert_eq!(new.tt_hints, vec![stem(1)]);
    }

    #[test]
    fn the_history_removes_them_says_so_and_undo_brings_them_back() {
        let mut font = crate::sample::sample_font();
        let key = font.glyph("H").unwrap().layers[0].key().to_string();
        *font.glyph_mut("H").unwrap().layer_mut(&key).unwrap() = layer();
        let mut history = crate::edit::History::default();
        assert_eq!(history.tt_hints_removed(), (0, 0));
        let mut after = layer();
        path_mut(&mut after, 0)
            .nodes
            .insert(2, Node::new(100.0, 50.0, NodeKind::Line));
        assert!(history.apply(&mut font, "H", &key, after).unwrap());
        assert_eq!(history.tt_hints_removed(), (1, 1));
        assert_eq!(
            font.glyph("H").unwrap().layer(&key).unwrap().tt_hints,
            vec![stem(1)]
        );
        history.undo(&mut font);
        assert_eq!(
            font.glyph("H").unwrap().layer(&key).unwrap().tt_hints.len(),
            2
        );
        // A whole-font edit goes through the same check.
        let mut next = font.clone();
        next.glyph_mut("H")
            .unwrap()
            .layer_mut(&key)
            .unwrap()
            .shapes
            .insert(0, square(900.0));
        assert!(history.apply_font(&mut font, next).unwrap());
        assert_eq!(history.tt_hints_removed(), (2, 2));
        assert!(font
            .glyph("H")
            .unwrap()
            .layer(&key)
            .unwrap()
            .tt_hints
            .is_empty());
    }

    #[test]
    fn a_path_in_front_shifts_the_numbers_after_it() {
        let old = layer();
        let mut new = old.clone();
        new.shapes.insert(0, square(500.0));
        assert_eq!(reconcile(&old, &mut new), 2);
        // A path added at the end leaves the earlier ones alone.
        let mut tail = old.clone();
        tail.shapes.push(square(500.0));
        assert_eq!(reconcile(&old, &mut tail), 0);
    }
}
