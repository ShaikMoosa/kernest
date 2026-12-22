//! Kerning lookup and editing.
//!
//! A pair's sides are a glyph name or `@group`. A pair is (first, second) in reading
//! order, and each side uses the glyph's group on the edge facing the other:
//! - left to right: the first's **right** group, the second's **left** group,
//! - right to left: the first's **left** group, the second's **right** group,
//! - vertical: the first's (upper) **bottom** group, the second's **top** group.
//!
//! Lookup order, most specific first: glyph–glyph, glyph–@group, @group–glyph,
//! @group–@group. A glyph-level pair is an *exception* to its group kerning.

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::model::{Font, Glyph, KernDirection, KernPair};

/// Where a kerning value came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PairKind {
    /// Both sides are groups.
    Group,
    /// At least one side is a specific glyph.
    Exception,
}

/// Which side of a pair uses its specific glyph instead of its group when editing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditMode {
    /// Use groups on both sides where the glyphs have them.
    Group,
    /// Left side is the glyph, right side its group.
    LeftException,
    /// Left side is the group, right side the glyph.
    RightException,
    /// Both sides are glyphs.
    Exception,
}

/// One of a glyph's four kerning groups, by the edge it is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GroupSide {
    Left,
    Right,
    Top,
    Bottom,
}

impl GroupSide {
    pub fn of(self, g: &Glyph) -> Option<&String> {
        match self {
            Self::Left => g.left_group.as_ref(),
            Self::Right => g.right_group.as_ref(),
            Self::Top => g.top_group.as_ref(),
            Self::Bottom => g.bottom_group.as_ref(),
        }
    }

    fn slot(self, g: &mut Glyph) -> &mut Option<String> {
        match self {
            Self::Left => &mut g.left_group,
            Self::Right => &mut g.right_group,
            Self::Top => &mut g.top_group,
            Self::Bottom => &mut g.bottom_group,
        }
    }

    /// The group the first glyph of a pair in this direction is found by.
    pub fn first(direction: KernDirection) -> Self {
        match direction {
            KernDirection::Ltr => Self::Right,
            KernDirection::Rtl => Self::Left,
            KernDirection::Vertical => Self::Bottom,
        }
    }

    /// The group the second glyph of a pair in this direction is found by.
    pub fn second(direction: KernDirection) -> Self {
        match direction {
            KernDirection::Ltr => Self::Left,
            KernDirection::Rtl => Self::Right,
            KernDirection::Vertical => Self::Top,
        }
    }
}

fn key(font: &Font, glyph: &str, side: GroupSide, use_group: bool) -> String {
    match font.glyph(glyph).and_then(|g| side.of(g)) {
        Some(g) if use_group => format!("@{g}"),
        _ => glyph.to_string(),
    }
}

/// The kerning key for a glyph read first in a pair (its group, or itself).
pub fn first_key(font: &Font, direction: KernDirection, glyph: &str, use_group: bool) -> String {
    key(font, glyph, GroupSide::first(direction), use_group)
}

/// The kerning key for a glyph read second in a pair (its group, or itself).
pub fn second_key(font: &Font, direction: KernDirection, glyph: &str, use_group: bool) -> String {
    key(font, glyph, GroupSide::second(direction), use_group)
}

/// The keys an edit of the pair (left, right) writes to, for the given mode.
pub fn edit_keys(
    font: &Font,
    direction: KernDirection,
    left: &str,
    right: &str,
    mode: EditMode,
) -> (String, String) {
    let (lg, rg) = match mode {
        EditMode::Group => (true, true),
        EditMode::LeftException => (false, true),
        EditMode::RightException => (true, false),
        EditMode::Exception => (false, false),
    };
    (
        first_key(font, direction, left, lg),
        second_key(font, direction, right, rg),
    )
}

fn find(pairs: &[KernPair], l: &str, r: &str) -> Option<f64> {
    pairs
        .iter()
        .find(|p| p.left == l && p.right == r)
        .map(|p| p.value)
}

/// Kerning between two glyphs in a master, with where it came from.
pub fn pair_value(
    font: &Font,
    direction: KernDirection,
    master_id: &str,
    left: &str,
    right: &str,
) -> Option<(f64, PairKind, String, String)> {
    let pairs = font.kerning_in(direction).get(master_id)?;
    let (lg, rg) = (
        first_key(font, direction, left, true),
        second_key(font, direction, right, true),
    );
    let candidates = [
        (left.to_string(), right.to_string()),
        (left.to_string(), rg.clone()),
        (lg.clone(), right.to_string()),
        (lg, rg),
    ];
    let mut seen = std::collections::HashSet::new();
    for (l, r) in candidates {
        if !seen.insert((l.clone(), r.clone())) {
            continue;
        }
        if let Some(v) = find(pairs, &l, &r) {
            let kind = if l.starts_with('@') && r.starts_with('@') {
                PairKind::Group
            } else {
                PairKind::Exception
            };
            return Some((v, kind, l, r));
        }
    }
    None
}

/// Returns a copy of `pairs` with (left, right) set to `value`; a value of 0 removes the pair.
/// New pairs are appended so files stay stable and diffs small.
pub fn with_pair(pairs: &[KernPair], left: &str, right: &str, value: f64) -> Vec<KernPair> {
    let mut out: Vec<KernPair> = pairs.to_vec();
    let value = value.round();
    match out.iter().position(|p| p.left == left && p.right == right) {
        Some(i) if value == 0.0 => {
            out.remove(i);
        }
        Some(i) => out[i].value = value,
        None if value != 0.0 => out.push(KernPair {
            left: left.into(),
            right: right.into(),
            value,
        }),
        None => {}
    }
    out
}

/// Renames a kerning group everywhere (Handbook 8.2.4): the glyphs that have it on
/// `side`, and every pair of every master and direction that finds a glyph by that
/// side. Returns the font and how many glyphs and pairs changed.
pub fn rename_group(
    font: &Font,
    side: GroupSide,
    old: &str,
    new: &str,
) -> Result<(Font, usize, usize), String> {
    let new = new.trim().trim_start_matches('@');
    if new.is_empty() || new.chars().any(|c| c.is_whitespace() || c == '@') {
        return Err("A group name can't be empty or have spaces.".into());
    }
    let members = |f: &Font, name: &str| {
        f.glyphs
            .iter()
            .filter(|g| side.of(g).map(String::as_str) == Some(name))
            .count()
    };
    if members(font, old) == 0 {
        return Err(format!("No glyph is in the group \"{old}\"."));
    }
    if old != new && members(font, new) > 0 {
        return Err(format!("There is already a group called \"{new}\"."));
    }
    let mut f = font.clone();
    let mut glyphs = 0;
    for g in &mut f.glyphs {
        let slot = side.slot(g);
        if slot.as_deref() == Some(old) {
            *slot = Some(new.to_string());
            glyphs += 1;
        }
    }
    let (from, to) = (format!("@{old}"), format!("@{new}"));
    let mut pairs = 0;
    for direction in KernDirection::ALL {
        for list in f.kerning_in_mut(direction).values_mut() {
            for p in list.iter_mut() {
                for (slot, by) in [
                    (&mut p.left, GroupSide::first(direction)),
                    (&mut p.right, GroupSide::second(direction)),
                ] {
                    if by == side && *slot == from {
                        *slot = to.clone();
                        pairs += 1;
                    }
                }
            }
        }
    }
    Ok((f, glyphs, pairs))
}

/// Validates a pair side typed by a user: an existing glyph name or `@group`.
pub fn validate_side(font: &Font, side: &str) -> Result<(), String> {
    let s = side.trim();
    if s.is_empty() {
        return Err("A kerning pair needs a glyph or @group on both sides.".into());
    }
    if let Some(g) = s.strip_prefix('@') {
        if g.is_empty() || g.chars().any(char::is_whitespace) {
            return Err(format!("\"{s}\" is not a valid group name."));
        }
        return Ok(());
    }
    if font.glyph(s).is_none() {
        return Err(format!("There is no glyph named \"{s}\"."));
    }
    Ok(())
}

/// What Compress or Clean Up changed in one master.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KernTidy {
    /// Pairs moved one step up to a group (Compress).
    pub moved: usize,
    /// Pairs removed: redundant, zero, or naming nothing.
    pub removed: usize,
    /// Glyph-level pairs kept as real exceptions (their value differs from the group's).
    pub kept: usize,
}

impl std::ops::AddAssign for KernTidy {
    fn add_assign(&mut self, o: Self) {
        self.moved += o.moved;
        self.removed += o.removed;
        self.kept += o.kept;
    }
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 0.5
}

/// Compress (S56), one step: each pair with a glyph side moves up to the glyph's
/// group, left side first (T–m → @T–m, then @T–@n). A pair the group kerning already
/// gives is removed; one that differs from it stays as a real exception.
pub fn compress_pairs(
    font: &Font,
    direction: KernDirection,
    pairs: &[KernPair],
) -> (Vec<KernPair>, KernTidy) {
    let mut out: Vec<KernPair> = pairs.to_vec();
    let mut tidy = KernTidy::default();
    let lookup = |list: &[KernPair], l: &str, r: &str| find(list, l, r);
    let mut i = 0;
    while i < out.len() {
        let p = out[i].clone();
        let (l_glyph, r_glyph) = (!p.left.starts_with('@'), !p.right.starts_with('@'));
        if !l_glyph && !r_glyph {
            i += 1;
            continue;
        }
        let lg = if l_glyph {
            first_key(font, direction, &p.left, true)
        } else {
            p.left.clone()
        };
        let rg = if r_glyph {
            second_key(font, direction, &p.right, true)
        } else {
            p.right.clone()
        };
        if lg == p.left && rg == p.right {
            // No groups to move to.
            i += 1;
            continue;
        }
        // The group pair the glyphs fall under decides whether this is an exception.
        if let Some(v) = lookup(&out, &lg, &rg)
            .filter(|_| (lg.clone(), rg.clone()) != (p.left.clone(), p.right.clone()))
        {
            if close(v, p.value) {
                out.remove(i);
                tidy.removed += 1;
            } else {
                tidy.kept += 1;
                i += 1;
            }
            continue;
        }
        // One step up: the left side if it can move, else the right.
        let (tl, tr) = if lg != p.left {
            (lg, p.right.clone())
        } else {
            (p.left.clone(), rg)
        };
        match lookup(&out, &tl, &tr) {
            Some(v) if close(v, p.value) => {
                out.remove(i);
                tidy.removed += 1;
            }
            Some(_) => {
                tidy.kept += 1;
                i += 1;
            }
            None => {
                out[i].left = tl;
                out[i].right = tr;
                tidy.moved += 1;
                i += 1;
            }
        }
    }
    (out, tidy)
}

/// Clean Up (S56): removes pairs that do nothing: zero values, sides naming a glyph or
/// group that doesn't exist, and glyph-level pairs equal to the group kerning they
/// fall under.
pub fn clean_up_pairs(
    font: &Font,
    direction: KernDirection,
    pairs: &[KernPair],
) -> (Vec<KernPair>, KernTidy) {
    let groups_on = |side: GroupSide| -> std::collections::HashSet<&str> {
        font.glyphs
            .iter()
            .filter_map(|g| side.of(g).map(String::as_str))
            .collect()
    };
    let left_groups = groups_on(GroupSide::first(direction));
    let right_groups = groups_on(GroupSide::second(direction));
    let exists = |side: &str, groups: &std::collections::HashSet<&str>| match side.strip_prefix('@')
    {
        Some(g) => groups.contains(g),
        None => font.glyph(side).is_some(),
    };
    let mut tidy = KernTidy::default();
    let mut out: Vec<KernPair> = Vec::with_capacity(pairs.len());
    for p in pairs {
        if close(p.value, 0.0) || !exists(&p.left, &left_groups) || !exists(&p.right, &right_groups)
        {
            tidy.removed += 1;
            continue;
        }
        out.push(p.clone());
    }
    let snapshot = out.clone();
    out.retain(|p| {
        if p.left.starts_with('@') && p.right.starts_with('@') {
            return true;
        }
        let lg = if p.left.starts_with('@') {
            p.left.clone()
        } else {
            first_key(font, direction, &p.left, true)
        };
        let rg = if p.right.starts_with('@') {
            p.right.clone()
        } else {
            second_key(font, direction, &p.right, true)
        };
        // The most general pair that applies, other than this one.
        let general = [
            (lg.clone(), rg.clone()),
            (lg.clone(), p.right.clone()),
            (p.left.clone(), rg.clone()),
        ]
        .into_iter()
        .filter(|(l, r)| (l, r) != (&p.left, &p.right))
        .find_map(|(l, r)| find(&snapshot, &l, &r));
        match general {
            Some(v) if close(v, p.value) => {
                tidy.removed += 1;
                false
            }
            _ => true,
        }
    });
    (out, tidy)
}

/// Kerning pasted into a master: `overwrite` replaces pairs already there, otherwise
/// they keep their values and only new pairs are added.
pub fn paste_pairs(existing: &[KernPair], pasted: &[KernPair], overwrite: bool) -> Vec<KernPair> {
    let mut out = existing.to_vec();
    for p in pasted {
        match out
            .iter()
            .position(|q| q.left == p.left && q.right == p.right)
        {
            Some(i) if overwrite => out[i].value = p.value,
            Some(_) => {}
            None => out.push(p.clone()),
        }
    }
    out
}

/// Moves right-to-left kerning that versions before format 41 kept with the
/// left-to-right pairs into its own table. Each pair keeps kerning the glyphs it did:
/// a group is renamed where the other edge has the same members, and otherwise
/// written out glyph by glyph. A group with no members on the old edge (Glyphs files
/// name right-to-left groups by the new one) keeps its name.
pub fn move_rtl_pairs(font: &mut Font) {
    use crate::bidi::strong_glyph;
    let strong: BTreeMap<&str, Option<bool>> = font
        .glyphs
        .iter()
        .map(|g| (g.name.as_str(), strong_glyph(g)))
        .collect();
    let members = |side: &str, edge: GroupSide| -> BTreeSet<&str> {
        match side.strip_prefix('@') {
            Some(group) => font
                .glyphs
                .iter()
                .filter(|g| edge.of(g).map(String::as_str) == Some(group))
                .map(|g| g.name.as_str())
                .collect(),
            None => strong.keys().copied().filter(|n| *n == side).collect(),
        }
    };
    let direction = |d| [GroupSide::first(d), GroupSide::second(d)];
    let (old_edges, new_edges) = (direction(KernDirection::Ltr), direction(KernDirection::Rtl));
    // One side of an old pair as right-to-left keys, with the glyphs each stands for.
    let convert = |side: &str, i: usize| -> Vec<(String, BTreeSet<&str>)> {
        let old = members(side, old_edges[i]);
        if !side.starts_with('@') || old.is_empty() {
            return vec![(side.to_string(), members(side, new_edges[i]))];
        }
        let same = std::iter::once(side[1..].to_string())
            .chain(
                font.glyphs
                    .iter()
                    .filter_map(|g| new_edges[i].of(g).cloned()),
            )
            .map(|g| format!("@{g}"))
            .find(|g| members(g, new_edges[i]) == old);
        match same {
            Some(group) => vec![(group, old)],
            None => old
                .into_iter()
                .map(|n| (n.to_string(), BTreeSet::from([n])))
                .collect(),
        }
    };
    let mut moved = Vec::new();
    for (master, pairs) in &font.kerning {
        let (mut rtl, ltr): (Vec<&KernPair>, Vec<&KernPair>) = pairs.iter().partition(|p| {
            // Right to left when it names a right-to-left letter and no left-to-right one.
            let found: Vec<Option<bool>> = [(&p.left, 0), (&p.right, 1)]
                .into_iter()
                .flat_map(|(side, i)| {
                    let mut m = members(side, old_edges[i]);
                    if m.is_empty() {
                        m = members(side, new_edges[i]);
                    }
                    m.into_iter().map(|n| strong[n])
                })
                .collect();
            found.contains(&Some(true)) && !found.contains(&Some(false))
        });
        if rtl.is_empty() {
            continue;
        }
        // Groups first, so the exceptions to them are written over what they cover.
        rtl.sort_by_key(|p| [&p.left, &p.right].map(|s| !s.starts_with('@')));
        let mut out: Vec<(KernPair, BTreeSet<&str>, BTreeSet<&str>)> = Vec::new();
        for p in rtl {
            let seconds = convert(&p.right, 1);
            for (left, lm) in convert(&p.left, 0) {
                for (right, rm) in &seconds {
                    for (q, ql, qr) in &mut out {
                        let covered = !ql.is_empty()
                            && !qr.is_empty()
                            && ql.is_subset(&lm)
                            && qr.is_subset(rm);
                        if covered || (q.left == left && q.right == *right) {
                            q.value = p.value;
                        }
                    }
                    if !out
                        .iter()
                        .any(|(q, ..)| q.left == left && q.right == *right)
                    {
                        let pair = KernPair {
                            left: left.clone(),
                            right: right.clone(),
                            value: p.value,
                        };
                        out.push((pair, lm.clone(), rm.clone()));
                    }
                }
            }
        }
        moved.push((
            master.clone(),
            ltr.into_iter().cloned().collect::<Vec<_>>(),
            out.into_iter().map(|(p, ..)| p).collect::<Vec<_>>(),
        ));
    }
    for (master, ltr, rtl) in moved {
        if ltr.is_empty() {
            font.kerning.remove(&master);
        } else {
            font.kerning.insert(master.clone(), ltr);
        }
        font.kerning_rtl.insert(master, rtl);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kp(l: &str, r: &str, v: f64) -> KernPair {
        KernPair {
            left: l.into(),
            right: r.into(),
            value: v,
        }
    }

    fn grouped() -> Font {
        let mut f = crate::sample::sample_font();
        for (name, left, right) in [
            ("T", "T", "T"),
            ("m", "n", "n"),
            ("n", "n", "n"),
            ("o", "o", "o"),
        ] {
            let g = f.glyph_mut(name).unwrap();
            g.left_group = Some(left.into());
            g.right_group = Some(right.into());
        }
        f
    }

    #[test]
    fn a_group_is_renamed_everywhere() {
        let mut f = crate::sample::sample_font();
        f.glyph_mut("H").unwrap().right_group = Some("H".into());
        f.glyph_mut("I").unwrap().right_group = Some("H".into());
        f.glyph_mut("O").unwrap().left_group = Some("H".into());
        f.kerning.insert(
            "m01".into(),
            vec![
                KernPair {
                    left: "@H".into(),
                    right: "O".into(),
                    value: -20.0,
                },
                KernPair {
                    left: "O".into(),
                    right: "@H".into(),
                    value: -10.0,
                },
            ],
        );
        let (g, glyphs, pairs) = rename_group(&f, GroupSide::Right, "H", "@Stem").unwrap();
        assert_eq!((glyphs, pairs), (2, 1));
        assert_eq!(g.glyph("I").unwrap().right_group.as_deref(), Some("Stem"));
        // The same name on the other side is a different group.
        assert_eq!(g.glyph("O").unwrap().left_group.as_deref(), Some("H"));
        assert_eq!(g.kerning["m01"][0].left, "@Stem");
        assert_eq!(g.kerning["m01"][1].right, "@H");
        assert!(rename_group(&f, GroupSide::Right, "Nope", "x").is_err());
        assert!(rename_group(&f, GroupSide::Right, "H", "a b").is_err());
        f.glyph_mut("O").unwrap().right_group = Some("Stem".into());
        assert!(rename_group(&f, GroupSide::Right, "H", "Stem").is_err());
    }

    #[test]
    fn compress_moves_one_step_and_keeps_real_exceptions() {
        let f = grouped();
        let pairs = vec![
            kp("T", "m", -60.0),
            kp("@T", "@o", -70.0),
            kp("T", "o", -40.0),
            kp("T", "n", -60.0),
        ];
        let (once, t1) = compress_pairs(&f, KernDirection::Ltr, &pairs);
        // T–m moves to @T–m; T–o differs from @T–@o (kept); T–n moves to @T–n.
        assert!(once.contains(&kp("@T", "m", -60.0)), "{once:?}");
        assert!(once.contains(&kp("T", "o", -40.0)));
        assert_eq!(t1.kept, 1);
        let (twice, _) = compress_pairs(&f, KernDirection::Ltr, &once);
        // @T–m becomes @T–@n; @T–n then equals it and is removed.
        assert!(twice.contains(&kp("@T", "@n", -60.0)), "{twice:?}");
        assert!(!twice.iter().any(|p| p.left == "@T" && p.right == "n"));
        assert!(twice.contains(&kp("T", "o", -40.0)));
    }

    #[test]
    fn clean_up_removes_pairs_that_do_nothing() {
        let f = grouped();
        let pairs = vec![
            kp("@T", "@o", -70.0),
            kp("T", "o", -70.0),
            kp("T", "o.missing", -10.0),
            kp("@nobody", "o", -10.0),
            kp("T", "m", 0.0),
            kp("T", "n", -30.0),
        ];
        let (out, tidy) = clean_up_pairs(&f, KernDirection::Ltr, &pairs);
        assert_eq!(out, vec![kp("@T", "@o", -70.0), kp("T", "n", -30.0)]);
        assert_eq!(tidy.removed, 4);
    }

    #[test]
    fn paste_overwrites_or_keeps() {
        let a = vec![kp("A", "V", -50.0)];
        let b = vec![kp("A", "V", -80.0), kp("T", "o", -40.0)];
        assert_eq!(
            paste_pairs(&a, &b, true),
            vec![kp("A", "V", -80.0), kp("T", "o", -40.0)]
        );
        assert_eq!(
            paste_pairs(&a, &b, false),
            vec![kp("A", "V", -50.0), kp("T", "o", -40.0)]
        );
    }
    use crate::sample::sample_font;

    fn font() -> Font {
        let mut f = sample_font();
        for (g, l, r) in [("T", "T", "T"), ("o", "o", "o"), ("L", "H", "L")] {
            let g = f.glyph_mut(g).unwrap();
            g.left_group = Some(l.into());
            g.right_group = Some(r.into());
        }
        f.kerning.insert(
            "m01".into(),
            vec![
                KernPair {
                    left: "@T".into(),
                    right: "@o".into(),
                    value: -60.0,
                },
                KernPair {
                    left: "T".into(),
                    right: "o".into(),
                    value: -40.0,
                },
                KernPair {
                    left: "@L".into(),
                    right: "T".into(),
                    value: -80.0,
                },
            ],
        );
        f
    }

    #[test]
    fn lookup_precedence() {
        let f = font();
        // Glyph exception wins over the group pair.
        assert_eq!(
            pair_value(&f, KernDirection::Ltr, "m01", "T", "o").map(|v| (v.0, v.1)),
            Some((-40.0, PairKind::Exception))
        );
        // Group-to-glyph.
        assert_eq!(
            pair_value(&f, KernDirection::Ltr, "m01", "L", "T").map(|v| (v.0, v.1)),
            Some((-80.0, PairKind::Exception))
        );
        // Nothing for unrelated glyphs.
        assert_eq!(pair_value(&f, KernDirection::Ltr, "m01", "H", "H"), None);
        assert_eq!(pair_value(&f, KernDirection::Ltr, "m02", "T", "o"), None);
    }

    #[test]
    fn edit_keys_follow_mode() {
        let f = font();
        assert_eq!(
            edit_keys(&f, KernDirection::Ltr, "T", "o", EditMode::Group),
            ("@T".into(), "@o".into())
        );
        assert_eq!(
            edit_keys(&f, KernDirection::Ltr, "T", "o", EditMode::LeftException),
            ("T".into(), "@o".into())
        );
        assert_eq!(
            edit_keys(&f, KernDirection::Ltr, "T", "o", EditMode::RightException),
            ("@T".into(), "o".into())
        );
        assert_eq!(
            edit_keys(&f, KernDirection::Ltr, "T", "o", EditMode::Exception),
            ("T".into(), "o".into())
        );
        // Glyphs without groups fall back to themselves.
        assert_eq!(
            edit_keys(&f, KernDirection::Ltr, "H", "I", EditMode::Group),
            ("H".into(), "I".into())
        );
    }

    #[test]
    fn set_and_remove_pairs() {
        let f = font();
        let pairs = &f.kerning["m01"];
        let p = with_pair(pairs, "@T", "@o", -70.4);
        assert_eq!(p[0].value, -70.0);
        let p = with_pair(&p, "H", "H", 10.0);
        assert_eq!(p.len(), 4);
        let p = with_pair(&p, "H", "H", 0.0);
        assert_eq!(p.len(), 3);
        let p = with_pair(&p, "x", "y", 0.0);
        assert_eq!(p.len(), 3);
    }

    #[test]
    fn side_validation() {
        let f = font();
        assert!(validate_side(&f, "T").is_ok());
        assert!(validate_side(&f, "@anything").is_ok());
        assert!(validate_side(&f, "@").is_err());
        assert!(validate_side(&f, "nope").is_err());
        assert!(validate_side(&f, " ").is_err());
    }

    #[test]
    fn old_right_to_left_kerning_moves_to_its_own_list() {
        let mut f = sample_font();
        let base = f.glyph("H").unwrap().clone();
        for (name, cp, left, right) in [
            ("beh-ar", 0x628, "tall", "beh"),
            ("teh-ar", 0x62a, "flat", "beh"),
            ("alef-ar", 0x627, "alef", "alef"),
        ] {
            let mut g = base.clone();
            g.name = name.into();
            g.unicodes = vec![crate::model::Codepoint(cp)];
            g.left_group = Some(left.into());
            g.right_group = Some(right.into());
            f.glyphs.push(g);
        }
        let pair = |l: &str, r: &str, v: f64| KernPair {
            left: l.into(),
            right: r.into(),
            value: v,
        };
        // @beh as the first side is beh and teh by their right group; no left group
        // holds just those two, so it is written out.
        f.kerning.insert(
            "m01".into(),
            vec![
                pair("H", "O", -10.0),
                pair("beh-ar", "@alef", -5.0),
                pair("@beh", "@alef", -80.0),
            ],
        );
        move_rtl_pairs(&mut f);
        assert_eq!(f.kerning["m01"], vec![pair("H", "O", -10.0)]);
        assert_eq!(
            f.kerning_rtl["m01"],
            vec![
                pair("beh-ar", "@alef", -5.0),
                pair("teh-ar", "@alef", -80.0),
            ]
        );
        let value =
            |f: &Font, l: &str| pair_value(f, KernDirection::Rtl, "m01", l, "alef-ar").map(|p| p.0);
        assert_eq!(value(&f, "beh-ar"), Some(-5.0));
        assert_eq!(value(&f, "teh-ar"), Some(-80.0));
    }
}
