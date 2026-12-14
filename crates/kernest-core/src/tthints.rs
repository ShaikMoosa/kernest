//! SMO-72: keeping manual TrueType hints honest while the outline is edited.
//!
//! Hints are attached to nodes by (path, node) number. Until the TrueType
//! Instructor can move hints along with their nodes, an edit that renumbers a
//! path's nodes — adding or deleting nodes, reordering them, adding or removing
//! paths in front of it — removes the hints that use that path, rather than leave
//! them on the wrong nodes. Moving nodes keeps their numbers, and their hints.

use crate::model::{Font, Layer, Shape};

/// Why a hint can't go on a layer, or `None` when it can: it needs the nodes its
/// kind uses (a stem, align or diagonal its target; an interpolate both references;
/// a diagonal its other pair), all of them on the layer, and different from each
/// other.
pub fn problem(hint: &crate::TtHint, layer: &Layer) -> Option<String> {
    use crate::TtHintKind::*;
    let needs = |ok: bool, what: &str| (!ok).then(|| what.to_string());
    let missing = match hint.kind {
        Anchor => None,
        Delta => needs(
            delta_shifts(hint)
                .iter()
                .all(|&(ppem, shift)| (1..=255).contains(&ppem) && shift.abs() <= 8.0),
            "A delta's sizes must be 1 to 255 pixels, and its shifts at most 8 pixels either way.",
        ),
        Stem => needs(hint.target.is_some(), "A stem hint needs two nodes."),
        Align => needs(hint.target.is_some(), "An align hint needs two nodes."),
        Interpolate => needs(
            hint.other1.is_some() && hint.other2.is_some(),
            "An interpolate hint needs a node and two reference nodes.",
        ),
        Diagonal => needs(
            hint.target.is_some() && hint.other1.is_some() && hint.other2.is_some(),
            "A diagonal hint needs four nodes.",
        ),
    };
    if missing.is_some() {
        return missing;
    }
    if !hint.is_valid_on(layer) {
        return Some("A hint uses a node that isn't on this layer.".into());
    }
    let nodes: Vec<_> = hint.nodes().collect();
    let mut unique = nodes.clone();
    unique.sort_unstable();
    unique.dedup();
    if unique.len() != nodes.len() {
        return Some("A hint can't use the same node twice.".into());
    }
    None
}

/// A delta hint's shifts, by size: (pixels per em, pixels to move in the hint's
/// direction), smallest size first. Read from Glyphs' `settings = { ppm = { 13 = 0.25;
/// }; };`, where a size's value is a shift, or `{ x = …; y = …; }` with one per
/// direction (y for horizontal hints). Sizes without a shift in this direction are
/// left out.
pub fn delta_shifts(hint: &crate::TtHint) -> Vec<(u16, f64)> {
    let tokens = plist_tokens(&hint.extra);
    let Some(start) = tokens
        .windows(3)
        .position(|w| w[0] == "ppm" && w[1] == "=" && w[2] == "{")
    else {
        return Vec::new();
    };
    let axis = if hint.horizontal { "y" } else { "x" };
    let mut out = Vec::new();
    let mut i = start + 3;
    // size = value; ... }
    while i + 2 < tokens.len() && tokens[i] != "}" {
        let size = tokens[i].parse::<u16>().ok();
        if tokens[i + 1] != "=" {
            break;
        }
        i += 2;
        let shift = if tokens[i] == "{" {
            i += 1;
            let mut found = None;
            while i + 2 < tokens.len() && tokens[i] != "}" {
                if tokens[i] == axis && tokens[i + 1] == "=" {
                    found = tokens[i + 2].parse::<f64>().ok();
                }
                i += 3;
                if tokens.get(i).is_some_and(|t| t == ";") {
                    i += 1;
                }
            }
            i += 1;
            found
        } else {
            let v = tokens[i].parse::<f64>().ok();
            i += 1;
            v
        };
        if tokens.get(i).is_some_and(|t| t == ";") {
            i += 1;
        }
        if let (Some(size), Some(shift)) = (size, shift) {
            if shift.is_finite() {
                out.push((size, shift));
            }
        }
    }
    out.sort_by_key(|&(size, _)| size);
    out
}

/// Old-style plist text split into tokens: punctuation, and words or quoted strings
/// (without their quotes).
fn plist_tokens(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '{' | '}' | '=' | ';' | '(' | ')' | ',' => out.push(c.to_string()),
            '"' => {
                let mut w = String::new();
                while let Some(c) = chars.next() {
                    match c {
                        '\\' => w.extend(chars.next()),
                        '"' => break,
                        _ => w.push(c),
                    }
                }
                out.push(w);
            }
            c if c.is_whitespace() => {}
            _ => {
                let mut w = c.to_string();
                while let Some(&n) = chars.peek() {
                    if n.is_whitespace() || "{}=;(),\"".contains(n) {
                        break;
                    }
                    w.push(n);
                    chars.next();
                }
                out.push(w);
            }
        }
    }
    out
}

/// Replaces a layer's TrueType hints (the Instructor tool), after checking each.
pub fn set_hints(
    font: &Font,
    glyph: &str,
    key: &str,
    hints: Vec<crate::TtHint>,
) -> Result<Font, String> {
    let mut f = font.clone();
    let layer = f
        .glyph_mut(glyph)
        .ok_or_else(|| format!("No glyph named \"{glyph}\""))?
        .layer_mut(key)
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{key}\""))?;
    for h in &hints {
        if let Some(p) = problem(h, layer) {
            return Err(p);
        }
    }
    layer.tt_hints = hints;
    Ok(f)
}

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
    #[test]
    fn delta_shifts_read_both_forms() {
        let mut h = crate::TtHint {
            kind: crate::TtHintKind::Delta,
            horizontal: true,
            origin: [0, 0],
            target: None,
            direction: None,
            other1: None,
            other2: None,
            rounding: crate::TtRounding::Round,
            stem: None,
            extra: "settings = { ppm = { 14 = { x = 1; y = -0.25; }; 13 = \"0.5\"; 20 = { x = 1; }; }; };\n".into(),
        };
        assert_eq!(delta_shifts(&h), vec![(13, 0.5), (14, -0.25)]);
        h.horizontal = false;
        assert_eq!(delta_shifts(&h), vec![(13, 0.5), (14, 1.0), (20, 1.0)]);
        h.extra = "place = (1, 2);\n".into();
        assert!(delta_shifts(&h).is_empty());
        // Sizes and shifts are checked.
        h.extra = "settings = {ppm = {300 = 1;};};".into();
        let layer = {
            let mut l = crate::Layer::new("m", 500.0);
            l.shapes = vec![crate::Shape::Path(crate::Path {
                closed: true,
                nodes: vec![crate::Node::new(0.0, 0.0, crate::NodeKind::Line)],
                locked: false,
                stroke: None,
                mask: false,
            })];
            l
        };
        assert!(problem(&h, &layer).unwrap().starts_with("A delta's sizes"));
        h.extra = "settings = {ppm = {13 = 9;};};".into();
        assert!(problem(&h, &layer).is_some());
        h.extra = "settings = {ppm = {13 = -2;};};".into();
        assert_eq!(problem(&h, &layer), None);
    }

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
    fn hints_are_checked_before_they_are_set() {
        let mut font = crate::sample::sample_font();
        let key = font.glyph("H").unwrap().layers[0].key().to_string();
        *font.glyph_mut("H").unwrap().layer_mut(&key).unwrap() = layer();
        let ok = set_hints(&font, "H", &key, vec![stem(1)]).unwrap();
        assert_eq!(
            ok.glyph("H").unwrap().layer(&key).unwrap().tt_hints,
            vec![stem(1)]
        );
        let mut half = stem(0);
        half.target = None;
        assert!(set_hints(&font, "H", &key, vec![half])
            .unwrap_err()
            .contains("two nodes"));
        let mut twice = stem(0);
        twice.target = Some([0, 0]);
        assert!(set_hints(&font, "H", &key, vec![twice])
            .unwrap_err()
            .contains("same node"));
        let mut far = stem(0);
        far.target = Some([5, 0]);
        assert!(set_hints(&font, "H", &key, vec![far])
            .unwrap_err()
            .contains("isn't on this layer"));
        let mut interp = stem(0);
        interp.kind = crate::TtHintKind::Interpolate;
        interp.target = None;
        interp.other1 = Some([0, 2]);
        assert!(set_hints(&font, "H", &key, vec![interp])
            .unwrap_err()
            .contains("two reference"));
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
