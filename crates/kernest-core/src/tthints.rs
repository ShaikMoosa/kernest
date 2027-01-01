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
        Stem => needs(hint.target.is_some(), "A stem hint needs two points."),
        Align => needs(hint.target.is_some(), "An align hint needs two points."),
        Interpolate => needs(
            hint.other1.is_some() && hint.other2.is_some(),
            "An interpolate hint needs a point and two reference points.",
        ),
        Diagonal => needs(
            hint.target.is_some() && hint.other1.is_some() && hint.other2.is_some(),
            "A diagonal hint needs four points.",
        ),
    };
    if missing.is_some() {
        return missing;
    }
    if !hint.is_valid_on(layer) {
        return Some("A hint uses a point that isn't on this layer.".into());
    }
    let nodes: Vec<_> = hint.nodes().collect();
    let mut unique = nodes.clone();
    unique.sort_unstable();
    unique.dedup();
    if unique.len() != nodes.len() {
        return Some("A hint can't use the same point twice.".into());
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

/// An edge of the ink that a hint can hold: where it is across the direction, how
/// far it runs along it, its node, and whether the ink is above (to the right of) it.
struct Edge {
    at: f64,
    from: f64,
    to: f64,
    node: [usize; 2],
    ink_after: bool,
}

/// Whether a point is inside the ink, over the paths' control polygons.
fn inked(paths: &[&crate::Path], x: f64, y: f64) -> bool {
    // Non-zero winding, as TrueType fills: overlapping shapes stay inked.
    let mut winding = 0;
    for p in paths.iter().filter(|p| p.closed) {
        let n = p.nodes.len();
        for i in 0..n {
            let (a, b) = (&p.nodes[i], &p.nodes[(i + 1) % n]);
            if (a.y > y) != (b.y > y) && x < a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x) {
                winding += if b.y > a.y { 1 } else { -1 };
            }
        }
    }
    winding != 0
}

/// The flat edges and extremes of an outline, across y (`horizontal`) or x.
fn edges(paths: &[&crate::Path], horizontal: bool) -> Vec<Edge> {
    let split = |n: &crate::Node| if horizontal { (n.y, n.x) } else { (n.x, n.y) };
    let mut out: Vec<Edge> = Vec::new();
    for (pi, path) in paths.iter().enumerate().filter(|(_, p)| p.closed) {
        let len = path.nodes.len();
        for (ni, node) in path.nodes.iter().enumerate() {
            if node.kind == crate::NodeKind::OffCurve {
                continue;
            }
            let (at, along) = split(node);
            // Flat toward a neighbour: a straight edge, or a curve's extreme.
            let flat: Vec<f64> = [(ni + len - 1) % len, (ni + 1) % len]
                .into_iter()
                .map(|i| split(&path.nodes[i]))
                .filter(|(a, b)| (a - at).abs() <= 1.0 && (b - along).abs() > 1.0)
                .map(|(_, b)| b)
                .collect();
            let Some(&other) = flat.first() else {
                continue;
            };
            // Which side is ink, asked where no other shape covers the edge.
            let side = [0.5, 0.25, 0.75, 0.05, 0.95].into_iter().find_map(|f| {
                let m = along + (other - along) * f;
                let probe = |d: f64| {
                    if horizontal {
                        inked(paths, m, at + d)
                    } else {
                        inked(paths, at + d, m)
                    }
                };
                let (after, before) = (probe(2.0), probe(-2.0));
                (after != before).then_some(after)
            });
            let Some(after) = side else {
                continue;
            };
            let from = flat.iter().fold(along, |m, &v| m.min(v));
            let to = flat.iter().fold(along, |m, &v| m.max(v));
            // One edge per place: a segment's two ends are the same edge.
            if let Some(e) = out.iter_mut().find(|e| {
                (e.at - at).abs() <= 1.0 && e.ink_after == after && from <= e.to && to >= e.from
            }) {
                e.from = e.from.min(from);
                e.to = e.to.max(to);
            } else {
                out.push(Edge {
                    at,
                    from,
                    to,
                    node: [pi, ni],
                    ink_after: after,
                });
            }
        }
    }
    out.sort_by(|a, b| a.at.total_cmp(&b.at));
    out
}

/// Autohint: Snap and Stem hints for a layer's outline, as a starting point to
/// edit (Glyphs adds no Shift, Interpolate or Delta hints). The master's TrueType
/// zones and stems are used, or its PostScript ones.
pub fn autohint(font: &Font, layer: &Layer, master: &crate::Master) -> Vec<crate::TtHint> {
    let paths: Vec<&crate::Path> = layer
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .collect();
    let zones: Vec<(f64, f64)> = match crate::ttparams::zones(&master.custom_parameters) {
        Some(z) => z.iter().map(|z| (z.position, z.size)).collect(),
        None => master
            .alignment_zones
            .iter()
            .map(|z| (z.position, z.size))
            .collect(),
    };
    let zone_of = |y: f64| {
        zones.iter().position(|&(p, s)| {
            let (a, b) = (p.min(p + s), p.max(p + s));
            y >= a - 1.0 && y <= b + 1.0
        })
    };
    let stems: Vec<(bool, f64)> = match crate::ttparams::stems(&master.custom_parameters) {
        Some(s) => s.iter().map(|s| (s.horizontal, s.width)).collect(),
        None => master
            .stems
            .iter()
            .map(|s| (s.horizontal, s.value))
            .collect(),
    };
    let hint = |kind, horizontal, origin, target| crate::TtHint {
        kind,
        horizontal,
        origin,
        target,
        direction: None,
        other1: None,
        other2: None,
        rounding: crate::TtRounding::Round,
        stem: None,
        triple: false,
        extra: String::new(),
    };
    let mut out = Vec::new();
    let mut snapped = std::collections::HashSet::new();
    for horizontal in [true, false] {
        let list = edges(&paths, horizontal);
        // A stem is at most half as wide again as the font's widest one.
        let widest = stems
            .iter()
            .filter(|(h, _)| *h == horizontal)
            .map(|s| s.1)
            .fold(0.0, f64::max);
        let limit = if widest > 0.0 {
            widest * 1.5
        } else {
            f64::from(font.info.units_per_em) * 0.25
        };
        let mut used = vec![false; list.len()];
        for i in 0..list.len() {
            let low = &list[i];
            if used[i] || !low.ink_after {
                continue;
            }
            // The next edge across the same stretch closes the stem.
            let high = (i + 1..list.len()).find(|&j| {
                let e = &list[j];
                e.at > low.at + 1.0 && e.from < low.to && e.to > low.from
            });
            let Some(j) = high.filter(|&j| !used[j] && !list[j].ink_after) else {
                continue;
            };
            let high = &list[j];
            if high.at - low.at > limit {
                continue;
            }
            (used[i], used[j]) = (true, true);
            // It starts from the edge that sits in a zone.
            let top = horizontal && zone_of(low.at).is_none() && zone_of(high.at).is_some();
            let (a, b) = if top { (high, low) } else { (low, high) };
            if horizontal {
                snapped.extend(zone_of(a.at));
            }
            out.push(hint(
                crate::TtHintKind::Stem,
                horizontal,
                a.node,
                Some(b.node),
            ));
        }
        // The other edges in zones snap to them.
        if horizontal {
            for (i, e) in list.iter().enumerate() {
                if let Some(z) = zone_of(e.at).filter(|_| !used[i]) {
                    if snapped.insert(z) {
                        out.insert(0, hint(crate::TtHintKind::Anchor, true, e.node, None));
                    }
                }
            }
        }
    }
    out
}

/// Autohints each named glyph's layer of `master_id`, replacing its hints. Returns
/// the font and how many glyphs got hints.
pub fn autohint_glyphs(
    font: &Font,
    names: &[String],
    master_id: &str,
) -> Result<(Font, usize), String> {
    let master = font
        .master(master_id)
        .ok_or("That master isn't in the font.")?;
    let mut f = font.clone();
    let mut done = 0;
    for name in names {
        let Some(layer) = f.glyph_mut(name).and_then(|g| g.layer_mut(master_id)) else {
            continue;
        };
        let hints = autohint(font, layer, master);
        if !hints.is_empty() {
            layer.tt_hints = hints;
            done += 1;
        }
    }
    Ok((f, done))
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
    follow_nodes(old, new);
    if new.tt_hints.is_empty() {
        return 0;
    }
    let b = paths(new);
    let changed = renumbered_paths(&paths(old), &b);
    let before = new.tt_hints.len();
    let keep: Vec<bool> = new
        .tt_hints
        .iter()
        .map(|h| {
            h.nodes()
                .all(|[p, n]| !changed.get(p).copied().unwrap_or(true) && b[p].len() > n)
        })
        .collect();
    break_triples(&mut new.tt_hints, &keep);
    let mut kept = keep.into_iter();
    new.tt_hints.retain(|_| kept.next() == Some(true));
    before - new.tt_hints.len()
}

/// Which paths of `b` have other node numbers than they had in `a`.
fn renumbered_paths(a: &[Vec<(i64, i64)>], b: &[Vec<(i64, i64)>]) -> Vec<bool> {
    // Paths added or removed shift the numbers of every path from the first one
    // that differs at all; otherwise only the renumbered paths are affected.
    if a.len() != b.len() {
        let first = a
            .iter()
            .zip(b)
            .position(|(x, y)| x != y)
            .unwrap_or(a.len().min(b.len()));
        (0..b.len()).map(|i| i >= first).collect()
    } else {
        a.iter().zip(b).map(|(x, y)| renumbered(x, y)).collect()
    }
}

/// Moves the linked PostScript hints of `new` with their nodes (SMO-497). A hint on a
/// renumbered path keeps its numbers and loses the link.
fn follow_nodes(old: &Layer, new: &mut Layer) {
    if new.hints.iter().all(|h| h.origin.is_none()) {
        return;
    }
    let changed = renumbered_paths(&paths(old), &paths(new));
    let mut hints = std::mem::take(&mut new.hints);
    for h in &mut hints {
        let lost = [h.origin, h.target]
            .into_iter()
            .flatten()
            .any(|[p, _]| changed.get(p).copied().unwrap_or(true));
        match h.from_nodes(new).filter(|_| !lost) {
            Some((position, width)) => (h.position, h.width) = (position, width),
            None => h.unlink(),
        }
    }
    new.hints = hints;
}

/// A triple is three triple stems of one direction, in list order. Takes apart each
/// one that is about to lose a member, so the others don't regroup with the next.
fn break_triples(hints: &mut [crate::TtHint], keep: &[bool]) {
    for horizontal in [true, false] {
        let places: Vec<usize> = (0..hints.len())
            .filter(|&i| {
                let h = &hints[i];
                h.triple && h.kind == crate::TtHintKind::Stem && h.horizontal == horizontal
            })
            .collect();
        for three in places.chunks(3) {
            if three.iter().any(|&i| !keep[i]) {
                for &i in three {
                    hints[i].triple = false;
                }
            }
        }
    }
}

/// [`reconcile`] for every layer of every glyph in `new` that also exists in `old`.
pub fn reconcile_font(old: &Font, new: &mut Font) -> usize {
    if !new.glyphs.iter().any(|g| {
        g.layers
            .iter()
            .any(|l| !l.tt_hints.is_empty() || l.hints.iter().any(|h| h.origin.is_some()))
    }) {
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
            triple: false,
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
                name: String::new(),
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
            name: String::new(),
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
            triple: false,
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
            .contains("two points"));
        let mut twice = stem(0);
        twice.target = Some([0, 0]);
        assert!(set_hints(&font, "H", &key, vec![twice])
            .unwrap_err()
            .contains("same point"));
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
    fn autohint_snaps_zones_and_finds_stems() {
        let mut font = crate::sample::sample_font();
        let id = font.masters[0].id.clone();
        font.masters[0].alignment_zones = vec![crate::Zone {
            position: 0.0,
            size: -10.0,
        }];
        font.masters[0].stems.clear();
        font.masters[0].custom_parameters.clear();
        let mut l = Layer::new(&id, 500.0);
        l.shapes = vec![square(0.0)];
        let master = font.masters[0].clone();
        let hints = autohint(&font, &l, &master);
        let of = |h: bool| {
            hints
                .iter()
                .filter(|x| x.horizontal == h)
                .collect::<Vec<_>>()
        };
        // One stem each way; the horizontal one starts at the edge in the zone.
        assert_eq!(of(true).len(), 1, "{hints:?}");
        assert_eq!(of(false).len(), 1, "{hints:?}");
        assert!(hints.iter().all(|h| h.kind == TtHintKind::Stem));
        assert!(of(true)[0].origin[1] < 2);
        assert!(problem(of(true)[0], &l).is_none());
        // Too wide for a stem: only the edge in the zone snaps.
        font.info.units_per_em = 200;
        let hints = autohint(&font, &l, &master);
        assert_eq!(hints.len(), 1);
        assert_eq!(hints[0].kind, TtHintKind::Anchor);
    }

    #[test]
    fn autohint_finds_the_stems_of_overlapping_shapes() {
        // An H drawn as two uprights and a crossbar that overlaps them.
        let font = crate::sample::sample_font();
        let master = font.masters[0].clone();
        let rect = |x0: f64, y0: f64, x1: f64, y1: f64| {
            let node = |x, y| crate::Node::new(x, y, crate::NodeKind::Line);
            Shape::Path(crate::Path {
                name: String::new(),
                closed: true,
                nodes: vec![node(x0, y0), node(x1, y0), node(x1, y1), node(x0, y1)],
                locked: false,
                stroke: None,
                mask: false,
            })
        };
        let mut l = Layer::new(&master.id, 680.0);
        l.shapes = vec![
            rect(80.0, 0.0, 170.0, 700.0),
            rect(510.0, 0.0, 600.0, 700.0),
            rect(80.0, 310.0, 600.0, 390.0),
        ];
        let hints = autohint(&font, &l, &master);
        let stems = |h: bool| {
            hints
                .iter()
                .filter(|x| x.kind == TtHintKind::Stem && x.horizontal == h)
                .count()
        };
        assert_eq!((stems(true), stems(false)), (1, 2), "{hints:?}");
    }

    #[test]
    fn a_triple_that_loses_a_stem_comes_apart() {
        let mut hints: Vec<TtHint> = (0..6)
            .map(|p| TtHint {
                triple: true,
                ..stem(p)
            })
            .collect();
        break_triples(&mut hints, &[true, false, true, true, true, true]);
        let flags: Vec<bool> = hints.iter().map(|h| h.triple).collect();
        assert_eq!(flags, [false, false, false, true, true, true]);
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
