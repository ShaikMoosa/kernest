//! Suggests kerning groups from how alike the sides of letters look (SMO-541). It
//! only ever proposes letters that have no group on the side yet.

use std::collections::{BTreeMap, HashSet};

use kurbo::{PathEl, Point};
use serde::{Deserialize, Serialize};

use crate::glyphdata::Category;
use crate::kerning::GroupSide;
use crate::model::{Font, Glyph, KernDirection, Layer, Master, Shape};

/// Letters that make good names for a group, the plainest shapes first.
const NAMES: [&str; 14] = [
    "H", "O", "n", "o", "h", "a", "e", "v", "x", "A", "V", "T", "zero", "one",
];
/// How many heights each side is measured at, across the em.
const ROWS_PER_EM: f64 = 50.0;
/// The depth, as a part of the em, past which a side's shape no longer matters.
const DEEP: f64 = 0.2;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Suggestion {
    pub group: String,
    /// The glyphs that would join it.
    pub names: Vec<String>,
}

/// The distance from the advance's edge to the ink at each height, measured from the
/// nearest point, so that only the shape counts and not the spacing. Ink deeper than a
/// fifth of the em makes no difference to kerning, so it reads the same as no ink.
type Side = Vec<f64>;

fn side(font: &Font, glyph: &Glyph, master: &Master, side: GroupSide) -> Option<Side> {
    let mut layer = glyph.layer(&master.id)?.clone();
    // Accented letters group with their base letter: the accent doesn't count.
    layer.shapes.retain(|s| match s {
        Shape::Component { base, .. } => font
            .glyph(base)
            .is_none_or(|g| g.category() != Category::Mark),
        // An open path draws nothing unless a pen strokes it.
        Shape::Path(p) => p.closed || p.stroke.is_some(),
    });
    let m = &master.metrics;
    let upm = f64::from(font.info.units_per_em);
    let step = upm / ROWS_PER_EM;
    let rows = ((m.ascender - m.descender) / step).ceil().max(0.0) as usize;
    // Off the whole numbers that outlines end on.
    let heights: Vec<f64> = (0..rows)
        .map(|row| m.descender + (row as f64 + 0.5) * step + 0.37)
        .collect();
    let reach = reach(font, &layer, master, side == GroupSide::Right, &heights);
    let nearest = reach.iter().flatten().copied().reduce(f64::min)?;
    let deep = upm * DEEP;
    Some(
        reach
            .into_iter()
            .map(|d| d.map_or(deep, |d| (d - nearest).min(deep)))
            .collect(),
    )
}

fn alike(a: &Side, b: &Side, upm: f64) -> bool {
    let (mut rows, mut far, mut total) = (0, 0, 0.0);
    for (x, y) in a.iter().zip(b) {
        if x.min(*y) >= upm * DEEP {
            continue;
        }
        let d = (x - y).abs();
        rows += 1;
        if d > upm * 0.04 {
            far += 1;
        } else {
            total += d;
        }
    }
    // A row or so may differ, for an overshoot or a serif.
    let spare = (rows / 25).max(1);
    a.len() == b.len() && rows > far && far <= spare && total / f64::from(rows - far) <= upm * 0.012
}

/// The distance from the advance's left or right edge to the nearest ink at each height,
/// with the italic slant taken out. `None` where there's no ink.
pub(crate) fn reach(
    font: &Font,
    layer: &Layer,
    master: &Master,
    right: bool,
    heights: &[f64],
) -> Vec<Option<f64>> {
    let m = &master.metrics;
    let tan = m.italic_angle.to_radians().tan();
    let mut reach: Vec<Option<f64>> = vec![None; heights.len()];
    let mut cross = |a: Point, b: Point| {
        let (low, high) = (a.y.min(b.y), a.y.max(b.y));
        for (&y, kept) in heights.iter().zip(&mut reach) {
            if y < low || y > high || low == high {
                continue;
            }
            let x = a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y);
            let x = x - (y - m.x_height / 2.0) * tan;
            let distance = if right { layer.width - x } else { x };
            *kept = Some(kept.map_or(distance, |k: f64| k.min(distance)));
        }
    };
    crate::geometry::for_each_path(
        font,
        layer,
        &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        0,
        &mut |path, t| {
            let mut path = path.clone();
            for node in &mut path.nodes {
                (node.x, node.y) = crate::geometry::apply(t, node.x, node.y);
            }
            let Some(outline) = crate::overlap::to_bez(&path) else {
                return;
            };
            let (mut start, mut last) = (Point::ZERO, Point::ZERO);
            kurbo::flatten(outline, 1.0, |el| match el {
                PathEl::MoveTo(p) => (start, last) = (p, p),
                PathEl::LineTo(p) => {
                    cross(last, p);
                    last = p;
                }
                PathEl::ClosePath => cross(last, start),
                PathEl::QuadTo(..) | PathEl::CurveTo(..) => {}
            });
        },
    );
    reach
}

/// A glyph that can be grouped: what kind it is, and its side in every master.
struct Candidate<'a> {
    glyph: &'a Glyph,
    kind: (&'static str, String),
    sides: Vec<Option<Side>>,
}

impl Candidate<'_> {
    fn matches(&self, other: &Candidate, upm: f64) -> bool {
        self.kind == other.kind
            && self.sides.iter().zip(&other.sides).all(|pair| match pair {
                (Some(a), Some(b)) => alike(a, b, upm),
                (None, None) => true,
                _ => false,
            })
    }
}

fn candidate<'a>(font: &Font, glyph: &'a Glyph, on: GroupSide) -> Option<Candidate<'a>> {
    let category = glyph.category();
    let wanted =
        category.is_letter() || matches!(category, Category::Number | Category::Punctuation);
    if !wanted || !glyph.export {
        return None;
    }
    let sides: Vec<Option<Side>> = font
        .masters
        .iter()
        .map(|m| side(font, glyph, m, on))
        .collect();
    sides.iter().any(Option::is_some).then(|| Candidate {
        glyph,
        kind: (category.label(), glyph.script()),
        sides,
    })
}

/// The group names kerning pairs still use for this side. A group that was deleted
/// leaves its pairs behind, and a new one of that name would bring them back.
fn kerned(font: &Font, on: GroupSide) -> impl Iterator<Item = &str> {
    [KernDirection::Ltr, KernDirection::Rtl]
        .into_iter()
        .flat_map(move |direction| {
            let first = GroupSide::first(direction) == on;
            let second = GroupSide::second(direction) == on;
            let tables = font.kerning_in(direction).values();
            tables.flatten().flat_map(move |p| {
                let left = first.then_some(p.left.as_str());
                let right = second.then_some(p.right.as_str());
                left.into_iter().chain(right)
            })
        })
        .filter_map(|side| side.strip_prefix('@'))
}

/// The groups the font's ungrouped letters could join or form on one side.
pub fn suggest(font: &Font, on: GroupSide) -> Vec<Suggestion> {
    if !matches!(on, GroupSide::Left | GroupSide::Right) {
        return Vec::new();
    }
    let upm = f64::from(font.info.units_per_em);
    let mut grouped: BTreeMap<&str, Vec<&Glyph>> = BTreeMap::new();
    let mut loose = Vec::new();
    for glyph in &font.glyphs {
        match on.of(glyph) {
            Some(group) => grouped.entry(group).or_default().push(glyph),
            None => loose.extend(candidate(font, glyph, on)),
        }
    }
    // The letter a group is named after speaks for it, else its first.
    let spoken: Vec<(&str, Candidate)> = grouped
        .iter()
        .filter_map(|(&group, members)| {
            let key = members
                .iter()
                .find(|g| g.name == group)
                .or(members.first())?;
            Some((group, candidate(font, key, on)?))
        })
        .collect();
    loose.sort_by_key(|c| {
        NAMES
            .iter()
            .position(|n| *n == c.glyph.name)
            .unwrap_or(NAMES.len())
    });
    let mut joining: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    let mut fresh: Vec<(Candidate, Vec<String>)> = Vec::new();
    for c in loose {
        let name = c.glyph.name.clone();
        if let Some((group, _)) = spoken.iter().find(|(_, key)| c.matches(key, upm)) {
            joining.entry(group).or_default().push(name);
        } else if let Some((_, names)) = fresh.iter_mut().find(|(key, _)| c.matches(key, upm)) {
            names.push(name);
        } else {
            fresh.push((c, vec![name]));
        }
    }
    let mut taken: HashSet<String> = grouped
        .keys()
        .copied()
        .chain(kerned(font, on))
        .map(String::from)
        .collect();
    let mut out: Vec<Suggestion> = joining
        .into_iter()
        .map(|(group, names)| Suggestion {
            group: group.to_string(),
            names,
        })
        .collect();
    for (key, names) in fresh {
        if names.len() < 2 {
            continue;
        }
        let mut group = key.glyph.name.clone();
        let mut n = 2;
        while !taken.insert(group.clone()) {
            group = format!("{}.{n}", key.glyph.name);
            n += 1;
        }
        out.push(Suggestion { group, names });
    }
    out
}

/// Puts the suggested glyphs in their groups. A glyph grouped since the suggestion was
/// made stays where it is.
pub fn accept(font: &Font, on: GroupSide, suggestions: &[Suggestion]) -> Result<Font, String> {
    let mut next = font.clone();
    for suggestion in suggestions {
        if suggestion.group.is_empty() || suggestion.group.chars().any(char::is_whitespace) {
            return Err(format!(
                "group name \"{}\" cannot contain spaces",
                suggestion.group
            ));
        }
        for name in &suggestion.names {
            let glyph = next
                .glyph_mut(name)
                .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
            let slot = match on {
                GroupSide::Left => &mut glyph.left_group,
                GroupSide::Right => &mut glyph.right_group,
                _ => return Err("Groups are suggested for left and right sides only.".into()),
            };
            if slot.is_none() {
                *slot = Some(suggestion.group.clone());
            }
        }
    }
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    /// The sample with b, d, p and q made from its o and n, and no groups yet.
    fn font() -> Font {
        let letters: Vec<String> = ["b", "d", "p", "q", "h"].map(String::from).to_vec();
        let mut font = crate::guide::make(&sample_font(), &letters).unwrap();
        for g in &mut font.glyphs {
            (g.left_group, g.right_group) = (None, None);
        }
        font
    }

    fn group_of<'a>(found: &'a [Suggestion], name: &str) -> Option<&'a str> {
        found
            .iter()
            .find(|s| s.names.iter().any(|n| n == name))
            .map(|s| s.group.as_str())
    }

    #[test]
    fn round_sides_and_stems_are_grouped() {
        let font = font();
        let right = suggest(&font, GroupSide::Right);
        for letter in ["o", "b", "p"] {
            assert_eq!(group_of(&right, letter), Some("o"), "{letter}: {right:?}");
        }
        assert_eq!(group_of(&right, "n"), Some("n"), "{right:?}");
        assert_eq!(group_of(&right, "h"), Some("n"), "{right:?}");
        let left = suggest(&font, GroupSide::Left);
        for letter in ["o", "d", "q"] {
            assert_eq!(group_of(&left, letter), Some("o"), "{letter}: {left:?}");
        }
    }

    #[test]
    fn a_letter_joins_the_group_that_is_there() {
        let mut font = font();
        font.glyph_mut("o").unwrap().right_group = Some("round".into());
        let right = suggest(&font, GroupSide::Right);
        assert_eq!(group_of(&right, "b"), Some("round"));
        // o has a group already, so it isn't offered again.
        assert_eq!(group_of(&right, "o"), None);
    }

    #[test]
    fn stroked_letters_are_compared() {
        let mut font = font();
        for name in ["H", "I"] {
            for layer in &mut font.glyph_mut(name).unwrap().layers {
                let Some(Shape::Path(mut path)) = layer.shapes.first().cloned() else {
                    panic!("{name} has no path");
                };
                path.nodes.truncate(2);
                for node in &mut path.nodes {
                    node.kind = crate::model::NodeKind::Line;
                }
                (path.nodes[0].x, path.nodes[0].y) = (100.0, 0.0);
                (path.nodes[1].x, path.nodes[1].y) = (100.0, 700.0);
                path.closed = false;
                path.stroke = Some(serde_json::from_str(r#"{"width":80}"#).unwrap());
                layer.shapes = vec![Shape::Path(path)];
                layer.width = 240.0;
            }
        }
        let right = suggest(&font, GroupSide::Right);
        assert_eq!(group_of(&right, "I"), Some("H"), "{right:?}");
    }

    #[test]
    fn a_new_group_avoids_names_kerning_still_uses() {
        let mut font = font();
        let pair = crate::model::KernPair {
            left: "@o".into(),
            right: "@h".into(),
            value: -20.0,
        };
        let master = font.masters[0].id.clone();
        font.kerning.insert(master, vec![pair]);
        // "@o" first in a pair is a right-side group, "@h" second a left-side one.
        let right = suggest(&font, GroupSide::Right);
        assert_eq!(group_of(&right, "o"), Some("o.2"), "{right:?}");
        let left = suggest(&font, GroupSide::Left);
        assert_eq!(group_of(&left, "o"), Some("o"), "{left:?}");
        assert_eq!(group_of(&left, "h"), Some("h.2"), "{left:?}");
    }

    #[test]
    fn accepting_leaves_grouped_letters_alone() {
        let mut font = font();
        font.glyph_mut("b").unwrap().right_group = Some("kept".into());
        let offered = [Suggestion {
            group: "o".into(),
            names: vec!["o".into(), "b".into()],
        }];
        let next = accept(&font, GroupSide::Right, &offered).unwrap();
        assert_eq!(next.glyph("o").unwrap().right_group.as_deref(), Some("o"));
        assert_eq!(
            next.glyph("b").unwrap().right_group.as_deref(),
            Some("kept")
        );
        assert!(suggest(&next, GroupSide::Top).is_empty());
    }
}
