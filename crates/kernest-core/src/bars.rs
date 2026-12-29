//! Changing flat bars on many glyphs at once (SMO-541): crossbars, arms and
//! slab serifs.
//!
//! A bar is a pair of straight flat edges with ink between them and none just
//! outside. Heights must stay, so a bar on the baseline grows upwards, one at
//! the x-height or cap height grows downwards, and any other grows both ways.
//! Widths and spacing are not touched.

use std::collections::BTreeMap;

use crate::model::{Font, Layer, Master, Shape};
use crate::stems::{matches, slant, spans, summary, Plan, Span};

/// The glyph turned on its side, slant taken out, so a flat bar reads as a stem.
fn turned(layer: &Layer, tan: f64) -> Layer {
    let mut out = layer.clone();
    for shape in &mut out.shapes {
        if let Shape::Path(path) = shape {
            for node in &mut path.nodes {
                (node.x, node.y) = (node.y, node.x - node.y * tan);
            }
        }
    }
    out
}

/// Every flat bar: `left` and `right` are its bottom and top, `low` and `high`
/// how far it reaches across.
fn bars(font: &Font, master: &Master, layer: &Layer) -> Vec<Span> {
    let tan = slant(font, &master.id);
    let x_height = master.metrics.x_height;
    // Serifs stick out from a stem by little, so their edges are short.
    let mut out = spans(
        font,
        &turned(layer, tan),
        0.0,
        x_height * 0.08,
        x_height * 0.05,
    );
    // Its two edges run side by side for a good part of its thickness. Those of
    // an arm's beak, the foot of the arm and the beak's short end, do not.
    out.retain(|s| s.shared > s.width * 0.5);
    out
}

/// How many separate bars the edge pairs make up.
fn count(pairs: &[Span]) -> Vec<f64> {
    let mut out: Vec<Span> = Vec::new();
    for s in pairs {
        let touches =
            |b: &Span| s.left < b.right && b.left < s.right && s.low < b.high && b.low < s.high;
        if !out.iter().any(touches) {
            out.push(*s);
        }
    }
    out.into_iter().map(|s| s.width).collect()
}

struct Found {
    /// Thicknesses and how many bars have each, the commonest first.
    choices: Vec<(f64, usize)>,
    current: Option<f64>,
    /// Each glyph's edge pairs of the current thickness.
    pairs: BTreeMap<String, Vec<Span>>,
}

/// The bars of one master. `pick` asks for the thickness closest to it in place
/// of the commonest.
fn found(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    pick: Option<f64>,
) -> Result<Found, String> {
    let master = font
        .masters
        .iter()
        .find(|m| m.id == master_id)
        .ok_or("That master doesn't exist.")?;
    let mut pairs = BTreeMap::new();
    let mut widths = Vec::new();
    for name in glyphs {
        let glyph = font
            .glyph(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        if let Some(layer) = glyph.layer(master_id) {
            let all = bars(font, master, layer);
            widths.extend(count(&all));
            pairs.insert(name.clone(), all);
        }
    }
    let choices: Vec<(f64, usize)> =
        crate::hinting::ranked(widths, f64::from(font.info.units_per_em.max(1)))
            .into_iter()
            .map(|(n, width)| (width, n))
            .collect();
    let current = match pick {
        Some(pick) => choices
            .iter()
            .min_by(|a, b| (a.0 - pick).abs().total_cmp(&(b.0 - pick).abs())),
        None => choices.first(),
    }
    .map(|c| c.0);
    for of in pairs.values_mut() {
        of.retain(|s| current.is_some_and(|c| matches(s.width, c)));
    }
    Ok(Found {
        choices,
        current,
        pairs,
    })
}

/// The other masters' bars that go with `shown`: their commonest thickness when
/// that was chosen here, else the one closest to the choice.
fn other(font: &Font, glyphs: &[String], master_id: &str, shown: &Found) -> Result<Found, String> {
    let commonest = shown.current == shown.choices.first().map(|c| c.0);
    found(
        font,
        glyphs,
        master_id,
        shown.current.filter(|_| !commonest),
    )
}

/// Which bars a change to these glyphs would move.
pub fn plan(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    pick: Option<f64>,
    all_masters: bool,
) -> Result<Plan, String> {
    let shown = found(font, glyphs, master_id, pick)?;
    let mut others = Vec::new();
    if all_masters && shown.current.is_some() {
        for master in font.masters.iter().filter(|m| m.id != master_id) {
            others.push(other(font, glyphs, &master.id, &shown)?);
        }
    }
    let here = |n: &str| shown.pairs.get(n).map_or(0, |p| count(p).len());
    Ok(summary(
        font,
        glyphs,
        shown.current,
        shown.choices.clone(),
        shown.pairs.values().flatten().map(|s| s.width),
        here,
        |n| {
            others
                .iter()
                .any(|o| o.pairs.get(n).is_some_and(|p| !p.is_empty()))
        },
    ))
}

/// An edge to move: its height, how far it reaches, and by how much.
struct Move {
    y: f64,
    low: f64,
    high: f64,
    by: f64,
}

fn moves(master: &Master, upm: f64, pairs: &[Span], by: impl Fn(&Span) -> f64) -> Vec<Move> {
    let m = &master.metrics;
    // Room for an overshoot.
    let near = |a: f64, b: f64| (a - b).abs() <= upm * 0.025;
    let mut out = Vec::new();
    for s in pairs {
        // A bar can't be thinned away.
        let by = by(s).max(1.0 - s.width);
        let (bottom, top) = if near(s.left, 0.0) || near(s.left, m.descender) {
            (0.0, by)
        } else if [m.x_height, m.cap_height, m.ascender]
            .iter()
            .any(|&y| near(s.right, y))
        {
            (-by, 0.0)
        } else {
            let half = (by / 2.0).floor();
            (-half, by - half)
        };
        for (y, by) in [(s.left, bottom), (s.right, top)] {
            out.push(Move {
                y,
                low: s.low,
                high: s.high,
                by,
            });
        }
    }
    out
}

/// Moves the points on the bars' edges, their handles with them.
fn change_layer(layer: &mut Layer, tan: f64, moves: &[Move]) {
    for shape in &mut layer.shapes {
        let Shape::Path(path) = shape else { continue };
        let own: Vec<Option<f64>> = path
            .nodes
            .iter()
            .map(|n| {
                let x = n.x - n.y * tan;
                moves
                    .iter()
                    .find(|m| (n.y - m.y).abs() <= 1.5 && x >= m.low - 1.0 && x <= m.high + 1.0)
                    .map(|m| m.by)
            })
            .collect();
        let len = path.nodes.len();
        for i in 0..len {
            let by = own[i].or_else(|| {
                if path.nodes[i].on_curve() {
                    return None;
                }
                [(i + len - 1) % len, (i + 1) % len]
                    .into_iter()
                    .find(|&j| path.nodes[j].on_curve())
                    .and_then(|j| own[j])
            });
            let Some(by) = by.filter(|by| *by != 0.0) else {
                continue;
            };
            let node = &mut path.nodes[i];
            // Whole-number points stay whole, and slanted edges stay straight.
            let x = node.x + by * tan;
            node.x = if node.x.fract() == 0.0 { x.round() } else { x };
            node.y += by;
        }
    }
}

/// Makes the matching bars `width` thick in `master_id`. With `all_masters`, the
/// other masters' own matching bars change by the same amount.
pub fn change(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    pick: Option<f64>,
    width: f64,
    all_masters: bool,
) -> Result<Font, String> {
    let upm = f64::from(font.info.units_per_em.max(1));
    if !width.is_finite() || width < 1.0 || width > upm * 0.5 {
        return Err("Type a thickness between 1 and half the font's size.".into());
    }
    let shown = found(font, glyphs, master_id, pick)?;
    let Some(current) = shown.current else {
        return Err("No flat bars were found in these glyphs.".into());
    };
    let difference = width - current;
    let mut next = font.clone();
    let mut changed: Vec<&str> = Vec::new();
    for master in &font.masters {
        let here = master.id == master_id;
        if !here && !all_masters {
            continue;
        }
        let elsewhere;
        let pairs = if here {
            &shown.pairs
        } else {
            elsewhere = other(font, glyphs, &master.id, &shown)?.pairs;
            &elsewhere
        };
        let tan = slant(font, &master.id);
        for name in glyphs {
            let Some(spans) = pairs.get(name).filter(|s| !s.is_empty()) else {
                continue;
            };
            // Here each bar ends up exactly `width`; elsewhere it changes by as much.
            let by = |s: &Span| if here { width - s.width } else { difference };
            let moves = moves(master, upm, spans, by);
            if let Some(layer) = next.glyph_mut(name).and_then(|g| g.layer_mut(&master.id)) {
                change_layer(layer, tan, &moves);
                changed.push(name);
            }
        }
    }
    changed.sort();
    changed.dedup();
    // Accented letters and other composites follow their parts.
    crate::anchors::align_dependents_in_place(&mut next, &changed)?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Node, NodeKind, Path};
    use crate::sample::sample_font;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn box_at(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
        let nodes = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            .map(|(x, y)| Node {
                x,
                y,
                kind: NodeKind::Line,
                smooth: false,
                g2: false,
            })
            .to_vec();
        Shape::Path(Path {
            closed: true,
            nodes,
            locked: false,
            stroke: None,
            mask: false,
            name: String::new(),
        })
    }

    /// An H with slab serifs 70 thick and a crossbar 90 thick.
    fn slab() -> (Font, String) {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let top = font.masters[0].metrics.cap_height;
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.shapes = vec![
            box_at(100.0, 0.0, 190.0, top),
            box_at(410.0, 0.0, 500.0, top),
            box_at(190.0, 300.0, 410.0, 390.0),
            box_at(40.0, 0.0, 250.0, 70.0),
            box_at(350.0, 0.0, 560.0, 70.0),
            box_at(40.0, top - 70.0, 250.0, top),
            box_at(350.0, top - 70.0, 560.0, top),
        ];
        (font, id)
    }

    fn heights(font: &Font, id: &str) -> Vec<(f64, f64)> {
        let layer = font.glyph("H").unwrap().layer(id).unwrap();
        layer
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some((p.nodes[0].y, p.nodes[2].y)),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn serifs_and_the_crossbar_are_separate_choices() {
        let (font, id) = slab();
        let found = plan(&font, &names(&["H"]), &id, None, false).unwrap();
        assert_eq!(found.choices, vec![(70.0, 4), (90.0, 1)]);
        assert_eq!(found.current, 70.0);
        assert_eq!(found.matched, vec![("H".to_string(), 4)]);
        let bar = plan(&font, &names(&["H"]), &id, Some(90.0), false).unwrap();
        assert_eq!((bar.current, bar.matched[0].1), (90.0, 1));
    }

    #[test]
    fn a_thicker_crossbar_grows_both_ways_and_nothing_else_moves() {
        let (font, id) = slab();
        let top = font.masters[0].metrics.cap_height;
        let next = change(&font, &names(&["H"]), &id, Some(90.0), 111.0, false).unwrap();
        let mut expected = heights(&font, &id);
        expected[2] = (290.0, 401.0);
        assert_eq!(heights(&next, &id), expected);
        assert_eq!(expected[0], (0.0, top));
        let width = |f: &Font| f.glyph("H").unwrap().layer(&id).unwrap().width;
        assert_eq!(width(&next), width(&font));
    }

    #[test]
    fn serifs_keep_the_baseline_and_the_cap_height() {
        let (font, id) = slab();
        let top = font.masters[0].metrics.cap_height;
        let next = change(&font, &names(&["H"]), &id, None, 100.0, false).unwrap();
        let h = heights(&next, &id);
        assert_eq!(h[3], (0.0, 100.0));
        assert_eq!(h[5], (top - 100.0, top));
        assert_eq!(h[0], (0.0, top));
        assert_eq!(h[2], (300.0, 390.0));
    }

    #[test]
    fn the_sample_h_crossbar_is_found_not_its_stems() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let found = plan(&font, &names(&["H"]), &id, None, false).unwrap();
        assert_eq!(found.matched, vec![("H".to_string(), 1)]);
        let next = change(
            &font,
            &names(&["H"]),
            &id,
            None,
            found.current + 20.0,
            false,
        )
        .unwrap();
        let again = plan(&next, &names(&["H"]), &id, None, false).unwrap();
        assert_eq!(again.current, found.current + 20.0);
    }

    #[test]
    fn a_glyph_without_bars_is_named_and_bad_values_refused() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let found = plan(&font, &names(&["H", "o"]), &id, None, false).unwrap();
        assert_eq!(found.unmatched, names(&["o"]));
        assert!(change(&font, &names(&["H"]), &id, None, 0.0, false).is_err());
        assert!(change(&font, &names(&["o"]), &id, None, 90.0, false).is_err());
    }

    #[test]
    fn a_short_thick_piece_is_not_a_bar() {
        let (mut font, id) = slab();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        layer.shapes = vec![box_at(100.0, 200.0, 166.0, 400.0)];
        let found = plan(&font, &names(&["H"]), &id, None, false).unwrap();
        assert_eq!(found.unmatched, names(&["H"]));
    }
}
