//! Interpolation quality: masters that are compatible (same structure) but would morph
//! badly between each other.
//!
//! [`crate::interpolate::check_glyph`] decides whether a glyph *can* be interpolated.
//! This module looks at glyphs that can, and warns when the result is likely to look
//! wrong, the way designers find out too late in a variable font:
//!
//! - a path runs the other way round in one master (it turns inside out halfway);
//! - a closed path starts at a different point (its points slide round the outline);
//! - two similar paths are in a different order (they swap places halfway);
//! - a smooth point is straight in both masters but kinks between them.
//!
//! Direction, start point and order can be fixed automatically ([`fix`]); kinks need
//! the designer.

use crate::interpolate::{check, check_glyph, default_master};
use crate::model::{Font, Layer, Node, NodeKind, Path, Shape};
use crate::pathops;

type R<T> = Result<T, String>;

/// One problem found in a layer, compared with the default master's layer.
#[derive(Debug, Clone, PartialEq)]
pub enum Finding {
    /// Path `path` (0-based, among paths) runs the other way round.
    Direction { path: usize },
    /// Closed path `path` starts at a different point.
    StartPoint { path: usize },
    /// Path `path` here looks like path `other` in the default master.
    Order { path: usize, other: usize },
    /// A smooth point of `path` bends between the masters, near (x, y) in the
    /// default master.
    Kink { path: usize, x: f64, y: f64 },
    /// A stroke is thinner halfway between the masters than in either, near (x, y)
    /// on `path` of the default master.
    Thins {
        path: usize,
        x: f64,
        y: f64,
        /// The drawing in between it was measured against, if not the default master.
        from: Option<String>,
    },
}

/// What kind of thing is wrong with a glyph's masters.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Order,
    Points,
    Start,
    Direction,
    Kink,
    Thin,
    Other,
}

/// A point one master has and the other doesn't.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Extra {
    pub master: String,
    pub path: usize,
    pub node: usize,
}

/// The first thing wrong with a glyph, as Masters › Compare and Edit name it.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Problem {
    pub kind: Kind,
    /// The engine's own sentence, for what has no shorter wording.
    pub message: String,
    /// The master that differs, and the one it differs from.
    pub master: String,
    pub reference: String,
    /// Shape n of the reference is shape m of `master`, from 1.
    pub shape: Option<[usize; 2]>,
    /// Points in the reference and in `master`.
    pub points: Option<[usize; 2]>,
    pub extra: Option<Extra>,
    /// The style nearest to where a kink shows.
    pub near: Option<String>,
    /// Whether [`fix`] repairs it.
    pub fixable: bool,
    /// Whether the masters can't be blended at all.
    pub blocks: bool,
    /// Whether [`match_order`] repairs it.
    pub orderable: bool,
}

/// The master layers and brace layers other than the default's: key and name.
fn other_layers(font: &Font, glyph: &str) -> Vec<(String, String)> {
    let Some(g) = font.glyph(glyph) else {
        return Vec::new();
    };
    let def = &default_master(font).id;
    font.masters
        .iter()
        .filter(|m| m.id != *def && g.layer(&m.id).is_some())
        .map(|m| (m.id.clone(), m.name.clone()))
        .chain(
            g.brace_layers()
                .map(|l| (l.key().to_string(), l.label().unwrap_or_default())),
        )
        .collect()
}

/// For each path of `a`, the path of `b` built the same way that sits nearest to it.
fn same_built(a: &Layer, b: &Layer) -> Option<Vec<usize>> {
    let (ap, bp) = (paths(a), paths(b));
    if ap.len() != bp.len() {
        return None;
    }
    let centre = |l: &Layer, p: &Path| {
        let (x0, y0, x1, y1) = bounds_of(l);
        let (px0, py0, px1, py1) = path_bounds(p);
        let (w, h) = ((x1 - x0).max(1.0), (y1 - y0).max(1.0));
        [
            ((px0 + px1) / 2.0 - x0) / w,
            ((py0 + py1) / 2.0 - y0) / h,
            (px1 - px0) / w,
            (py1 - py0) / h,
        ]
    };
    let mut pairs = Vec::new();
    for (i, p) in ap.iter().enumerate() {
        for (j, q) in bp.iter().enumerate() {
            if p.closed == q.closed && pattern(&p.nodes) == pattern(&q.nodes) {
                let apart: f64 = centre(a, p)
                    .iter()
                    .zip(centre(b, q))
                    .map(|(x, y)| (x - y).powi(2))
                    .sum();
                pairs.push((apart, i, j));
            }
        }
    }
    pairs.sort_by(|x, y| x.0.total_cmp(&y.0));
    let mut found = vec![usize::MAX; ap.len()];
    let mut used = vec![false; bp.len()];
    for (_, i, j) in pairs {
        if found[i] == usize::MAX && !used[j] {
            found[i] = j;
            used[j] = true;
        }
    }
    found.iter().all(|&j| j != usize::MAX).then_some(found)
}

/// Puts the paths of the other masters in the default master's order, when that is
/// all that keeps the glyph from blending.
pub fn match_order(font: &Font, glyph: &str) -> R<Font> {
    let next = reordered(font, glyph)?;
    let mut f = font.clone();
    *f.glyph_mut(glyph).expect("glyph exists") = next;
    Ok(f)
}

/// The glyph with its shapes put in order, if that is all it takes.
fn reordered(font: &Font, glyph: &str) -> R<crate::model::Glyph> {
    let g = font
        .glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    if g.locked {
        return Err("Unlock the glyph first.".into());
    }
    let cant = || "The order of the shapes alone won't fix this glyph.".to_string();
    let reference = g.layer(&default_master(font).id).ok_or_else(cant)?.clone();
    let mut next = g.clone();
    let mut moved = false;
    for (key, _) in other_layers(font, glyph) {
        let layer = next.layer_mut(&key).ok_or_else(cant)?;
        let Some(to) = same_built(&reference, layer) else {
            continue;
        };
        if to.iter().enumerate().all(|(i, &j)| i == j) {
            continue;
        }
        let old: Vec<Path> = paths(layer).into_iter().cloned().collect();
        let mut new = to.iter().map(|&j| old[j].clone());
        for s in &mut layer.shapes {
            if let Shape::Path(p) = s {
                *p = new.next().expect("same number of paths");
            }
        }
        moved = true;
    }
    if !moved || !check(font, &next).is_empty() {
        return Err(cant());
    }
    Ok(next)
}

/// The smooth points of a path that are straight now.
fn straight(p: &Path) -> Vec<usize> {
    let n = p.nodes.len();
    (0..n)
        .filter(|&i| p.nodes[i].smooth && p.nodes[i].on_curve())
        .filter(|&i| p.closed || (i != 0 && i != n - 1))
        .filter(|&i| turn(p, i).is_some_and(|t| t < STRAIGHT_DEG))
        .collect()
}

/// How far a path bends at node `i`, in degrees.
fn turn(p: &Path, i: usize) -> Option<f64> {
    let n = p.nodes.len();
    let (a, b, c) = (
        &p.nodes[(i + n - 1) % n],
        &p.nodes[i],
        &p.nodes[(i + 1) % n],
    );
    angle_deg(b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y)
}

/// Moves what meets at node `i` of `b` so that the two sides of it are in the same
/// proportion as in `a`, without turning either side. A handle moves; a point moves
/// only along a straight line, when both sides are lines.
fn line_up(a: &Path, b: &mut Path, i: usize, round: bool) {
    let n = b.nodes.len();
    let (p, q) = ((i + n - 1) % n, (i + 1) % n);
    let length = |path: &Path, j: usize| {
        (path.nodes[j].x - path.nodes[i].x).hypot(path.nodes[j].y - path.nodes[i].y)
    };
    let (def_in, def_out) = (length(a, p), length(a, q));
    let (len_in, len_out) = (length(b, p), length(b, q));
    if def_in < 1e-6 || def_out < 1e-6 || len_in < 1e-6 || len_out < 1e-6 {
        return;
    }
    let ratio = def_in / def_out;
    let (curve_in, curve_out) = (!b.nodes[p].on_curve(), !b.nodes[q].on_curve());
    let tidy = |v: f64| if round { v.round() } else { v };
    let at = (b.nodes[i].x, b.nodes[i].y);
    let mut stretch = |j: usize, to: f64, was: f64| {
        let node = &mut b.nodes[j];
        node.x = tidy(at.0 + (node.x - at.0) * to / was);
        node.y = tidy(at.1 + (node.y - at.1) * to / was);
    };
    match (curve_in, curve_out) {
        (true, true) => {
            let out = (len_in + len_out) / (1.0 + ratio);
            stretch(p, out * ratio, len_in);
            stretch(q, out, len_out);
        }
        (false, true) => stretch(q, len_in / ratio, len_out),
        (true, false) => stretch(p, len_out * ratio, len_in),
        (false, false) => {
            let t = ratio / (1.0 + ratio);
            let (from, to) = (b.nodes[p], b.nodes[q]);
            b.nodes[i].x = tidy(from.x + (to.x - from.x) * t);
            b.nodes[i].y = tidy(from.y + (to.y - from.y) * t);
        }
    }
}

/// Makes every smooth point that kinks between the masters stay straight, by giving
/// the other masters the default master's proportions there.
pub fn line_up_handles(font: &Font, glyph: &str) -> R<Font> {
    let g = font
        .glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    if g.locked {
        return Err("Unlock the glyph first.".into());
    }
    if !check_glyph(font, glyph).is_empty() {
        return Err(
            "This glyph's masters can't be interpolated yet; make them compatible first.".into(),
        );
    }
    let none = || "There is no kink to line up.".to_string();
    let reference = g.layer(&default_master(font).id).ok_or_else(none)?.clone();
    let mut f = font.clone();
    let (mut moved, mut locked, mut bends) = (false, false, false);
    for (key, _) in other_layers(font, glyph) {
        let g = f.glyph_mut(glyph).expect("glyph exists");
        let layer = g.layer_mut(&key).ok_or_else(none)?;
        let kinked: Vec<usize> = findings(&reference, layer)
            .into_iter()
            .filter_map(|f| match f {
                Finding::Kink { path, .. } => Some(path),
                _ => None,
            })
            .collect();
        let shapes = layer.shapes.iter_mut().filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        });
        for (pi, (b, a)) in shapes.zip(paths(&reference)).enumerate() {
            if !kinked.contains(&pi) {
                continue;
            }
            if b.locked {
                locked = true;
                continue;
            }
            for i in kinks(a, b) {
                let (before, smooth) = (b.clone(), straight(b));
                let kept = |b: &Path| {
                    let now = straight(b);
                    smooth.iter().all(|j| now.contains(j))
                };
                // Whole units, unless a short handle then bends or still kinks.
                line_up(a, b, i, true);
                if !kept(b) || kinks(a, b).contains(&i) {
                    *b = before.clone();
                    line_up(a, b, i, false);
                }
                if kept(b) {
                    moved = true;
                } else {
                    *b = before;
                    bends = true;
                }
            }
        }
    }
    match (moved, locked) {
        (true, _) => Ok(f),
        (false, true) => Err("Unlock the path first.".into()),
        (false, false) if bends => {
            Err("Lining up these handles would bend the curve beside them.".into())
        }
        (false, false) => Err(none()),
    }
}

/// The point of `long` that `short` has no counterpart for.
fn extra_node(long: &Path, short: &Path) -> usize {
    let unit = |p: &Path| {
        let (x0, y0, x1, y1) = path_bounds(p);
        let (w, h) = ((x1 - x0).max(1.0), (y1 - y0).max(1.0));
        p.nodes
            .iter()
            .map(|n| ((n.x - x0) / w, (n.y - y0) / h))
            .collect::<Vec<_>>()
    };
    let (a, b) = (unit(long), unit(short));
    let apart = |i: usize| {
        b.iter()
            .map(|q| (a[i].0 - q.0).powi(2) + (a[i].1 - q.1).powi(2))
            .fold(f64::MAX, f64::min)
    };
    (0..a.len())
        .filter(|&i| long.nodes[i].on_curve())
        .max_by(|&i, &j| apart(i).total_cmp(&apart(j)))
        .unwrap_or(0)
}

/// The first style nearest to halfway between the default master and `key`'s.
fn nearest_style(font: &Font, key: &str) -> Option<String> {
    let def = default_master(font);
    let other = font.master(key)?;
    let tags: Vec<&String> = font.axes.iter().map(|a| &a.tag).collect();
    let at =
        |l: &std::collections::BTreeMap<String, f64>, tag: &str| l.get(tag).copied().unwrap_or(0.0);
    let apart = |l: &std::collections::BTreeMap<String, f64>| {
        tags.iter()
            .map(|t| (at(l, t) - (at(&def.location, t) + at(&other.location, t)) / 2.0).powi(2))
            .sum::<f64>()
    };
    font.instances
        .iter()
        .min_by(|a, b| apart(&a.location).total_cmp(&apart(&b.location)))
        .map(|i| i.name.clone())
}

/// The first thing wrong with the glyph's masters: what keeps them from blending,
/// else what blends badly (repairable things first).
pub fn problem(font: &Font, glyph: &str) -> Option<Problem> {
    let def = default_master(font);
    let reference = def.name.clone();
    let blank = |kind, message, master| Problem {
        kind,
        message,
        master,
        reference: reference.clone(),
        shape: None,
        points: None,
        extra: None,
        near: None,
        fixable: false,
        blocks: false,
        orderable: false,
    };
    if let Some(issue) = check_glyph(font, glyph).into_iter().next() {
        let mut out = blank(Kind::Other, issue, String::new());
        out.blocks = true;
        out.orderable = reordered(font, glyph).is_ok();
        let g = font.glyph(glyph)?;
        let base = g.layer(&def.id)?;
        for (key, who) in other_layers(font, glyph) {
            let layer = g.layer(&key)?;
            if crate::interpolate::compare(&who, base, &reference, layer).is_empty() {
                continue;
            }
            out.master = who;
            let (rp, lp) = (paths(base), paths(layer));
            if out.orderable {
                if let Some((i, &j)) = same_built(base, layer)
                    .as_deref()
                    .and_then(|to| to.iter().enumerate().find(|(i, j)| i != *j))
                {
                    out.kind = Kind::Order;
                    out.shape = Some([i + 1, j + 1]);
                }
            } else if rp.len() == lp.len() {
                if let Some((i, (a, b))) = rp
                    .iter()
                    .zip(&lp)
                    .enumerate()
                    .find(|(_, (a, b))| a.nodes.len() != b.nodes.len())
                {
                    out.kind = Kind::Points;
                    out.points = Some([a.nodes.len(), b.nodes.len()]);
                    let (master, long, short) = if b.nodes.len() > a.nodes.len() {
                        (key.clone(), b, a)
                    } else {
                        (def.id.clone(), a, b)
                    };
                    out.extra = Some(Extra {
                        master,
                        path: i,
                        node: extra_node(long, short),
                    });
                }
            }
            break;
        }
        return Some(out);
    }
    let mut all: Vec<(Finding, String, String)> = analyse(font, glyph)
        .into_iter()
        .flat_map(|l| {
            let (key, who) = (l.key, l.who);
            l.findings
                .into_iter()
                .map(move |f| (f, key.clone(), who.clone()))
        })
        .collect();
    // Stable, so the order stays otherwise.
    all.sort_by_key(|(f, ..)| matches!(f, Finding::Kink { .. } | Finding::Thins { .. }));
    let (first, key, who) = all.into_iter().next()?;
    let (message, _) = first_warning(font, glyph)?;
    let kind = match first {
        Finding::Direction { .. } => Kind::Direction,
        Finding::StartPoint { .. } => Kind::Start,
        Finding::Order { .. } => Kind::Order,
        Finding::Kink { .. } => Kind::Kink,
        Finding::Thins { .. } => Kind::Thin,
    };
    let mut out = blank(kind, message, who);
    out.fixable = !matches!(kind, Kind::Kink | Kind::Thin);
    if kind == Kind::Kink {
        out.near = nearest_style(font, &key);
    }
    Some(out)
}

/// Findings for one layer of a glyph.
#[derive(Debug, Clone)]
pub struct LayerFindings {
    /// The layer's key (master id or brace layer id).
    pub key: String,
    /// The layer's name in messages (master name or brace label).
    pub who: String,
    pub findings: Vec<Finding>,
}

/// Mean squared distance below which two normalised outlines count as the same shape.
const SAME: f64 = 0.02;
/// A better alignment must cost less than this share of the current one to count.
const BETTER: f64 = 0.5;
/// Angles (degrees) for kinks: straight in both masters, bent halfway.
const STRAIGHT_DEG: f64 = 2.0;
const KINK_DEG: f64 = 4.0;

fn paths(layer: &Layer) -> Vec<&Path> {
    layer
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .collect()
}

/// Signed area of a closed path's polygon (on- and off-curve points): positive when
/// it runs anticlockwise.
fn signed_area(p: &Path) -> f64 {
    let n = p.nodes.len();
    (0..n)
        .map(|i| {
            let (a, b) = (&p.nodes[i], &p.nodes[(i + 1) % n]);
            a.x * b.y - b.x * a.y
        })
        .sum::<f64>()
        / 2.0
}

/// A path's points centred and scaled to unit size, so shapes at different weights
/// can be compared.
fn normalised(nodes: &[Node]) -> Vec<(f64, f64)> {
    let n = nodes.len().max(1) as f64;
    let (cx, cy) = (
        nodes.iter().map(|p| p.x).sum::<f64>() / n,
        nodes.iter().map(|p| p.y).sum::<f64>() / n,
    );
    let r = (nodes
        .iter()
        .map(|p| (p.x - cx).powi(2) + (p.y - cy).powi(2))
        .sum::<f64>()
        / n)
        .sqrt()
        .max(1e-9);
    nodes
        .iter()
        .map(|p| ((p.x - cx) / r, (p.y - cy) / r))
        .collect()
}

fn cost(a: &[(f64, f64)], b: &[(f64, f64)]) -> f64 {
    let n = a.len().max(1) as f64;
    a.iter()
        .zip(b)
        .map(|(p, q)| (p.0 - q.0).powi(2) + (p.1 - q.1).powi(2))
        .sum::<f64>()
        / n
}

fn pattern(nodes: &[Node]) -> Vec<bool> {
    nodes.iter().map(|n| n.on_curve()).collect()
}

/// The best way to line `other` up with `reference` (both closed, same length):
/// whether to reverse it, by how much to rotate it, and the resulting cost against
/// the cost as it is. Only alignments that keep on-/off-curve points matching count.
fn best_alignment(reference: &Path, other: &Path) -> Option<(bool, usize, f64, f64)> {
    let n = other.nodes.len();
    if !reference.closed || !other.closed || n != reference.nodes.len() || n < 3 {
        return None;
    }
    let target = normalised(&reference.nodes);
    let want = pattern(&reference.nodes);
    let as_is = cost(&target, &normalised(&other.nodes));
    let flip = signed_area(reference).signum() != signed_area(other).signum()
        && signed_area(reference).abs() > 1e-6
        && signed_area(other).abs() > 1e-6;
    let base = if flip {
        pathops::reverse(other)
    } else {
        other.clone()
    };
    let mut best: Option<(usize, f64)> = None;
    for r in 0..n {
        let mut nodes = base.nodes.clone();
        nodes.rotate_left(r);
        if pattern(&nodes) != want {
            continue;
        }
        let c = cost(&target, &normalised(&nodes));
        if best.is_none_or(|(_, b)| c < b) {
            best = Some((r, c));
        }
    }
    best.map(|(r, c)| (flip, r, c, as_is))
}

/// Paths here that fit another path of the reference better than their own, among
/// paths with the same structure: a permutation `perm[i]` = the reference path that
/// path i matches. `None` when the order is fine.
fn better_order(
    reference: &[&Path],
    other: &[&Path],
    ref_layer: &Layer,
    layer: &Layer,
) -> Option<Vec<usize>> {
    if reference.len() != other.len() || other.len() < 2 {
        return None;
    }
    let place = |l: &Layer, p: &Path| -> (f64, f64, f64) {
        let (x0, y0, x1, y1) = bounds_of(l);
        let (w, h) = ((x1 - x0).max(1.0), (y1 - y0).max(1.0));
        let n = p.nodes.len().max(1) as f64;
        let cx = (p.nodes.iter().map(|q| q.x).sum::<f64>() / n - x0) / w;
        let cy = (p.nodes.iter().map(|q| q.y).sum::<f64>() / n - y0) / h;
        let (a, b, c, d) = path_bounds(p);
        let size = ((c - a) / w).hypot((d - b) / h);
        (cx, cy, size)
    };
    let rp: Vec<_> = reference.iter().map(|p| place(ref_layer, p)).collect();
    let op: Vec<_> = other.iter().map(|p| place(layer, p)).collect();
    let same_kind = |i: usize, j: usize| {
        other[i].closed == reference[j].closed
            && pattern(&other[i].nodes) == pattern(&reference[j].nodes)
    };
    let pair = |i: usize, j: usize| {
        let (a, b) = (op[i], rp[j]);
        (a.0 - b.0).powi(2) + (a.1 - b.1).powi(2) + (a.2 - b.2).powi(2)
    };
    let n = other.len();
    let identity: f64 = (0..n).map(|i| pair(i, i)).sum();
    if identity < 0.01 {
        return None;
    }
    // Best assignment among same-structure paths: exhaustive for small glyphs,
    // greedy otherwise.
    let mut best: Vec<usize> = (0..n).collect();
    let mut best_cost = identity;
    if n <= 7 {
        let mut perm: Vec<usize> = (0..n).collect();
        permute(&mut perm, 0, &mut |p| {
            if p.iter().enumerate().all(|(i, &j)| same_kind(i, j)) {
                let c: f64 = p.iter().enumerate().map(|(i, &j)| pair(i, j)).sum();
                if c < best_cost {
                    best_cost = c;
                    best = p.to_vec();
                }
            }
        });
    } else {
        let mut used = vec![false; n];
        let mut perm = vec![0; n];
        let mut c = 0.0;
        for (i, slot) in perm.iter_mut().enumerate() {
            let j = (0..n)
                .filter(|&j| !used[j] && same_kind(i, j))
                .min_by(|&a, &b| pair(i, a).total_cmp(&pair(i, b)))?;
            used[j] = true;
            *slot = j;
            c += pair(i, j);
        }
        if c < best_cost {
            best_cost = c;
            best = perm;
        }
    }
    (best.iter().enumerate().any(|(i, &j)| i != j) && best_cost < BETTER * identity).then_some(best)
}

fn permute(p: &mut Vec<usize>, k: usize, f: &mut impl FnMut(&[usize])) {
    if k == p.len() {
        f(p);
        return;
    }
    for i in k..p.len() {
        p.swap(k, i);
        permute(p, k + 1, f);
        p.swap(k, i);
    }
}

fn path_bounds(p: &Path) -> (f64, f64, f64, f64) {
    p.nodes.iter().fold(
        (f64::MAX, f64::MAX, f64::MIN, f64::MIN),
        |(a, b, c, d), n| (a.min(n.x), b.min(n.y), c.max(n.x), d.max(n.y)),
    )
}

fn bounds_of(l: &Layer) -> (f64, f64, f64, f64) {
    paths(l).iter().map(|p| path_bounds(p)).fold(
        (f64::MAX, f64::MAX, f64::MIN, f64::MIN),
        |(a, b, c, d), (e, f, g, h)| (a.min(e), b.min(f), c.max(g), d.max(h)),
    )
}

fn angle_deg(ax: f64, ay: f64, bx: f64, by: f64) -> Option<f64> {
    if ax.hypot(ay) < 1e-6 || bx.hypot(by) < 1e-6 {
        return None;
    }
    Some(
        (ax * by - ay * bx)
            .atan2(ax * bx + ay * by)
            .abs()
            .to_degrees(),
    )
}

/// Smooth points that are straight in both paths but bend halfway between them,
/// by their place among the nodes.
fn kinks(a: &Path, b: &Path) -> Vec<usize> {
    let n = a.nodes.len();
    let mut out = Vec::new();
    for i in 0..n {
        let node = &a.nodes[i];
        if !node.smooth || !node.on_curve() {
            continue;
        }
        if !a.closed && (i == 0 || i == n - 1) {
            continue;
        }
        let (p, q) = ((i + n - 1) % n, (i + 1) % n);
        let turn = |pts: &[Node]| {
            let (prev, cur, next) = (&pts[p], &pts[i], &pts[q]);
            angle_deg(
                cur.x - prev.x,
                cur.y - prev.y,
                next.x - cur.x,
                next.y - cur.y,
            )
        };
        let mid: Vec<Node> = a
            .nodes
            .iter()
            .zip(&b.nodes)
            .map(|(x, y)| {
                let mut m = *x;
                m.x = (x.x + y.x) / 2.0;
                m.y = (x.y + y.y) / 2.0;
                m
            })
            .collect();
        if let (Some(ta), Some(tb), Some(tm)) = (turn(&a.nodes), turn(&b.nodes), turn(&mid)) {
            if ta < STRAIGHT_DEG && tb < STRAIGHT_DEG && tm > KINK_DEG {
                out.push(i);
            }
        }
    }
    out
}

/// A share of the thinner end: halfway must not be narrower than this.
const THINNER: f64 = 0.85;
/// Wider than this share of the em isn't a stroke.
const STROKE: f64 = 0.3;
/// The cosine of 30 degrees: an edge turning less than this loses too little to matter.
const TURNED: f64 = 0.866;

type Point = (f64, f64);

/// A closed path's segments, each as a cubic. `None` for what has no filled edge.
fn cubics(p: &Path) -> Option<Vec<[Point; 4]>> {
    if !p.closed || p.mask || p.stroke.is_some() {
        return None;
    }
    let n = p.nodes.len();
    let start = p.nodes.iter().position(|q| q.on_curve())?;
    let at = |i: usize| (p.nodes[(start + i) % n].x, p.nodes[(start + i) % n].y);
    let between = |a: Point, b: Point, t: f64| (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
    // A quadratic from `a` to `b` with control `c`, as a cubic.
    let quad =
        |a: Point, c: Point, b: Point| [a, between(a, c, 2.0 / 3.0), between(b, c, 2.0 / 3.0), b];
    let mut out = Vec::new();
    let mut from = at(0);
    let mut handles: Vec<Point> = Vec::new();
    for i in 1..=n {
        let node = &p.nodes[(start + i) % n];
        if !node.on_curve() {
            handles.push(at(i));
            continue;
        }
        let to = at(i);
        match (node.kind, handles.as_slice()) {
            (_, []) => out.push([
                from,
                between(from, to, 1.0 / 3.0),
                between(from, to, 2.0 / 3.0),
                to,
            ]),
            (NodeKind::Curve, &[a, b]) => out.push([from, a, b, to]),
            (_, controls) => {
                let mut a = from;
                for (k, &c) in controls.iter().enumerate() {
                    let b = match controls.get(k + 1) {
                        Some(&next) => between(c, next, 0.5),
                        None => to,
                    };
                    out.push(quad(a, c, b));
                    a = b;
                }
            }
        }
        handles.clear();
        from = to;
    }
    Some(out)
}

fn on_cubic([a, b, c, d]: &[Point; 4], t: f64) -> Point {
    let u = 1.0 - t;
    let k = [u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t];
    (
        k[0] * a.0 + k[1] * b.0 + k[2] * c.0 + k[3] * d.0,
        k[0] * a.1 + k[1] * b.1 + k[2] * c.1 + k[3] * d.1,
    )
}

/// A filled outline as straight edges, overlaps and counters left as they are.
fn edges(paths: &[Vec<[Point; 4]>]) -> Vec<(Point, Point)> {
    let mut out = Vec::new();
    for segment in paths.iter().flatten() {
        let mut from = segment[0];
        let straight = cross(segment[0], segment[3], segment[1]).abs() < 1e-6
            && cross(segment[0], segment[3], segment[2]).abs() < 1e-6;
        let pieces = if straight { 1 } else { 8 };
        for i in 1..=pieces {
            let to = on_cubic(segment, f64::from(i) / f64::from(pieces));
            out.push((from, to));
            from = to;
        }
    }
    out
}

fn cross(a: Point, b: Point, p: Point) -> f64 {
    (b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)
}

fn winding(edges: &[(Point, Point)], p: Point) -> i32 {
    edges
        .iter()
        .map(|&(a, b)| {
            if a.1 <= p.1 && b.1 > p.1 && cross(a, b, p) > 0.0 {
                1
            } else if b.1 <= p.1 && a.1 > p.1 && cross(a, b, p) < 0.0 {
                -1
            } else {
                0
            }
        })
        .sum()
}

/// How far the ink goes from a point on its edge along `normal` (either way round,
/// whichever side is filled), and which side that was. `None` inside an overlap.
fn thickness(edges: &[(Point, Point)], p: Point, normal: Point) -> Option<(f64, f64)> {
    const STEP: f64 = 0.5;
    let off = |s: f64| (p.0 + normal.0 * s, p.1 + normal.1 * s);
    let side = match (winding(edges, off(STEP)), winding(edges, off(-STEP))) {
        (w, 0) if w != 0 => 1.0,
        (0, w) if w != 0 => -1.0,
        _ => return None,
    };
    let dir = (normal.0 * side, normal.1 * side);
    // Every edge the ray crosses, with the change it makes to the winding.
    let mut hits: Vec<(f64, i32)> = edges
        .iter()
        .filter_map(|&(a, b)| {
            let (da, db) = (cross(p, (p.0 + dir.0, p.1 + dir.1), a), {
                cross(p, (p.0 + dir.0, p.1 + dir.1), b)
            });
            if (da > 0.0) == (db > 0.0) {
                return None;
            }
            let t = da / (da - db);
            let at = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
            let s = (at.0 - p.0) * dir.0 + (at.1 - p.1) * dir.1;
            (s > STEP).then_some((s, if da > 0.0 { 1 } else { -1 }))
        })
        .collect();
    hits.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut w = winding(edges, off(side * STEP));
    for (s, change) in hits {
        w += change;
        if w == 0 {
            return Some((s, side));
        }
    }
    None
}

/// Where a stroke is thinnest halfway between the two layers, compared with the
/// thinner of the two, when that is a real loss.
fn thins(reference: &Layer, layer: &Layer, upm: f64) -> Option<Finding> {
    let outline =
        |l: &Layer| -> Vec<Vec<[Point; 4]>> { paths(l).iter().filter_map(|p| cubics(p)).collect() };
    let (a, b) = (outline(reference), outline(layer));
    let alike = a.len() == b.len() && a.iter().zip(&b).all(|(x, y)| x.len() == y.len());
    if !alike || a == b {
        return None;
    }
    let mid: Vec<Vec<[Point; 4]>> = a
        .iter()
        .zip(&b)
        .map(|(x, y)| {
            x.iter()
                .zip(y)
                .map(|(s, t)| {
                    std::array::from_fn(|i| ((s[i].0 + t[i].0) / 2.0, (s[i].1 + t[i].1) / 2.0))
                })
                .collect()
        })
        .collect();
    let all = std::cell::OnceCell::new();
    let paths_in = [&a, &b, &mid];
    // The point and the unit normal of segment `s` of path `pi` at `t`.
    let probe = |m: usize, pi: usize, s: usize, t: f64| -> Option<(Point, Point)> {
        let seg = &paths_in[m][pi][s];
        let (before, after) = (on_cubic(seg, t - 0.01), on_cubic(seg, t + 0.01));
        let (dx, dy) = (after.0 - before.0, after.1 - before.1);
        let len = dx.hypot(dy);
        (len > 1e-6).then(|| (on_cubic(seg, t), (-dy / len, dx / len)))
    };
    let mut worst: Option<(f64, usize, Point)> = None;
    for (pi, segments) in a.iter().enumerate() {
        for s in 0..segments.len() {
            // A point between two segments has one normal only where they run on.
            let before = (s + segments.len() - 1) % segments.len();
            let runs_on = match (probe(0, pi, before, 0.99), probe(0, pi, s, 0.01)) {
                (Some((_, m)), Some((_, n))) => m.0 * n.0 + m.1 * n.1 > 0.99,
                _ => false,
            };
            for t in [0.01, 0.5] {
                if t < 0.5 && !runs_on {
                    continue;
                }
                // Only an edge that turns can be thinner halfway than at both ends,
                // and nothing else is worth casting rays for.
                let turned = match (probe(0, pi, s, t), probe(1, pi, s, t)) {
                    (Some((_, m)), Some((_, n))) => m.0 * n.0 + m.1 * n.1 < TURNED,
                    _ => false,
                };
                if !turned {
                    continue;
                }
                let measure = |m: usize| {
                    let (p, n) = probe(m, pi, s, t)?;
                    let all = all.get_or_init(|| [edges(&a), edges(&b), edges(&mid)]);
                    thickness(&all[m], p, n)
                };
                let (Some((w0, s0)), Some((w1, s1))) = (measure(0), measure(1)) else {
                    continue;
                };
                let thinner = w0.min(w1);
                if s0 != s1 || w0.max(w1) > STROKE * upm || thinner < 1.0 {
                    continue;
                }
                let Some((half, side)) = measure(2) else {
                    continue;
                };
                let share = half / thinner;
                if side == s0 && share < THINNER && worst.is_none_or(|(w, ..)| share < w) {
                    worst = Some((share, pi, on_cubic(&segments[s], t)));
                }
            }
        }
    }
    worst.map(|(_, path, (x, y))| Finding::Thins {
        path,
        x: x.round(),
        y: y.round(),
        from: None,
    })
}

/// A master's or intermediate layer's drawing, and where it sits on the axes.
struct Drawn<'a> {
    at: Vec<f64>,
    layer: &'a Layer,
    name: String,
}

fn drawn<'a>(font: &Font, g: &'a crate::model::Glyph) -> Vec<Drawn<'a>> {
    let def = default_master(font);
    // An axis a location leaves out sits where the default master does.
    let at = |l: &std::collections::BTreeMap<String, f64>| -> Vec<f64> {
        font.axes
            .iter()
            .map(|a| {
                l.get(&a.tag)
                    .or_else(|| def.location.get(&a.tag))
                    .copied()
                    .unwrap_or(a.default)
            })
            .collect()
    };
    font.masters
        .iter()
        .filter_map(|m| {
            Some(Drawn {
                at: at(&m.location),
                layer: g.layer(&m.id)?,
                name: m.name.clone(),
            })
        })
        .chain(g.brace_layers().filter_map(|l| {
            Some(Drawn {
                at: at(l.location.as_ref()?),
                layer: l,
                name: l.label().unwrap_or_default(),
            })
        }))
        .collect()
}

/// The drawing nearest to `to` on the straight way there from `from`, if one lies
/// between: the font passes through it, so the two ends are never blended directly.
fn on_the_way<'a, 'b>(all: &'b [Drawn<'a>], from: &[f64], to: &[f64]) -> Option<&'b Drawn<'a>> {
    let way: Vec<f64> = to.iter().zip(from).map(|(t, f)| t - f).collect();
    let length: f64 = way.iter().map(|w| w * w).sum();
    if length < 1e-9 {
        return None;
    }
    all.iter()
        .filter_map(|d| {
            let share =
                d.at.iter()
                    .zip(from)
                    .zip(&way)
                    .map(|((a, f), w)| (a - f) * w)
                    .sum::<f64>()
                    / length;
            let on_it =
                d.at.iter()
                    .zip(from)
                    .zip(&way)
                    .all(|((a, f), w)| (a - f - share * w).abs() < 0.5);
            (on_it && share > 0.001 && share < 0.999).then_some((share, d))
        })
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, d)| d)
}

/// What's wrong with `layer` compared with the default master's `reference`.
fn findings(reference: &Layer, layer: &Layer) -> Vec<Finding> {
    let (rp, lp) = (paths(reference), paths(layer));
    let mut out = Vec::new();
    if let Some(perm) = better_order(&rp, &lp, reference, layer) {
        out.extend(
            perm.iter()
                .enumerate()
                .filter(|(i, j)| i != *j)
                .map(|(i, &j)| Finding::Order { path: i, other: j }),
        );
        // Direction and start point are judged after the order is fixed.
        return out;
    }
    for (i, (a, b)) in rp.iter().zip(&lp).enumerate() {
        if let Some((flip, r, best, as_is)) = best_alignment(a, b) {
            if flip {
                out.push(Finding::Direction { path: i });
            } else if r != 0 && as_is > SAME && best < BETTER * as_is {
                out.push(Finding::StartPoint { path: i });
            }
        }
        if out.iter().all(|f| !matches!(f, Finding::Direction { path } | Finding::StartPoint { path } if *path == i)) {
            for n in kinks(a, b) {
                let (x, y) = (a.nodes[n].x.round(), a.nodes[n].y.round());
                out.push(Finding::Kink { path: i, x, y });
            }
        }
    }
    out
}

/// Every master and intermediate layer of `glyph` compared with the default master.
/// Empty for glyphs that can't be interpolated at all (see `check_glyph`) or with
/// one master.
pub fn analyse(font: &Font, glyph: &str) -> Vec<LayerFindings> {
    if font.masters.len() < 2 || !check_glyph(font, glyph).is_empty() {
        return Vec::new();
    }
    let Some(g) = font.glyph(glyph) else {
        return Vec::new();
    };
    let def = default_master(font);
    let Some(reference) = g.layer(&def.id) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let others = font
        .masters
        .iter()
        .filter(|m| m.id != def.id)
        .filter_map(|m| g.layer(&m.id).map(|l| (l, m.name.clone())))
        .chain(g.brace_layers().map(|l| (l, l.label().unwrap_or_default())));
    let all = drawn(font, g);
    let home = all
        .iter()
        .find(|d| std::ptr::eq(d.layer, reference))
        .map(|d| d.at.clone());
    for (layer, who) in others {
        let mut f = findings(reference, layer);
        // Strokes are only measured once the points answer to each other.
        if f.iter().all(|f| matches!(f, Finding::Kink { .. })) {
            let between = home.as_ref().and_then(|home| {
                let here = all.iter().find(|d| std::ptr::eq(d.layer, layer))?;
                on_the_way(&all, home, &here.at)
            });
            let from = between.map_or(reference, |d| d.layer);
            let mut thin = thins(from, layer, f64::from(font.info.units_per_em));
            if let Some(Finding::Thins { from, .. }) = &mut thin {
                *from = between.map(|d| d.name.clone());
            }
            f.extend(thin);
        }
        if !f.is_empty() {
            out.push(LayerFindings {
                key: layer.key().to_string(),
                who,
                findings: f,
            });
        }
    }
    out
}

/// The findings as messages for the UI (translated there; see locales/engine.ts).
pub fn warnings(font: &Font, glyph: &str) -> Vec<String> {
    messages(font, glyph).into_iter().map(|(_, m)| m).collect()
}

/// The warning to show when there's room for one, and whether [`fix`] can repair
/// the glyph: something it repairs comes before a kink, which it doesn't.
pub fn first_warning(font: &Font, glyph: &str) -> Option<(String, bool)> {
    let mut all = messages(font, glyph);
    // Stable, so the order stays otherwise.
    all.sort_by_key(|(repairable, _)| !repairable);
    all.into_iter()
        .next()
        .map(|(repairable, m)| (m, repairable))
}

/// Each warning, and whether [`fix`] repairs what it names.
fn messages(font: &Font, glyph: &str) -> Vec<(bool, String)> {
    let reference = default_master(font).name.clone();
    analyse(font, glyph)
        .into_iter()
        .flat_map(|l| {
            let r = reference.clone();
            l.findings.into_iter().map(move |f| {
                let repairable = !matches!(f, Finding::Kink { .. } | Finding::Thins { .. });
                let message = match f {
                    Finding::Direction { path } => format!(
                        "{}: path {} runs the other way round than in {r}",
                        l.who,
                        path + 1
                    ),
                    Finding::StartPoint { path } => format!(
                        "{}: path {} starts at a different point than in {r}",
                        l.who,
                        path + 1
                    ),
                    Finding::Order { path, other } => format!(
                    "{}: path {} looks like path {} of {r}; the paths may be in a different order",
                    l.who,
                    path + 1,
                    other + 1
                ),
                    Finding::Thins { path, x, y, from } => format!(
                        "{}: a stroke gets thinner near {x}, {y} on path {} halfway to {}",
                        l.who,
                        path + 1,
                        from.as_ref().unwrap_or(&r)
                    ),
                    Finding::Kink { path, x, y } => format!(
                        "{}: a kink appears near {x}, {y} on path {} when interpolating with {r}",
                        l.who,
                        path + 1
                    ),
                };
                (repairable, message)
            })
        })
        .collect()
}

/// Whether the glyph has any interpolation warnings.
pub fn has_warnings(font: &Font, glyph: &str) -> bool {
    !analyse(font, glyph).is_empty()
}

/// Whether [`fix`] can repair something (order, direction or start point; kinks
/// need the designer).
pub fn fixable(font: &Font, glyph: &str) -> bool {
    analyse(font, glyph)
        .iter()
        .flat_map(|l| &l.findings)
        .any(|f| !matches!(f, Finding::Kink { .. } | Finding::Thins { .. }))
}

/// Fixes contour order, direction and start points in every master and intermediate
/// layer so they line up with the default master. Kinks are left for the designer.
/// Returns the new font and how many paths changed.
pub fn fix(font: &Font, glyph: &str) -> R<(Font, usize)> {
    if !check_glyph(font, glyph).is_empty() {
        return Err(
            "This glyph's masters can't be interpolated yet; make them compatible first.".into(),
        );
    }
    let def = default_master(font).id.clone();
    let mut f = font.clone();
    let reference = f
        .glyph(glyph)
        .and_then(|g| g.layer(&def))
        .cloned()
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    let keys: Vec<String> = analyse(font, glyph).into_iter().map(|l| l.key).collect();
    let g = f.glyph_mut(glyph).expect("glyph exists");
    if g.locked {
        return Err("Unlock the glyph first.".into());
    }
    let mut changed = 0;
    for key in keys {
        let layer = g.layer_mut(&key).expect("layer exists");
        // 1. Order: put each path where its counterpart is in the default master.
        let (rp, lp) = (paths(&reference), paths(layer));
        if let Some(perm) = better_order(&rp, &lp, &reference, layer) {
            let old: Vec<Path> = lp.into_iter().cloned().collect();
            let mut new = old.clone();
            for (i, &j) in perm.iter().enumerate() {
                new[j] = old[i].clone();
            }
            let mut it = new.into_iter();
            for s in &mut layer.shapes {
                if let Shape::Path(p) = s {
                    *p = it.next().expect("same number of paths");
                }
            }
            changed += perm.iter().enumerate().filter(|(i, j)| i != *j).count();
        }
        // 2. Direction and start point.
        let rp = paths(&reference);
        let mut pi = 0;
        for s in &mut layer.shapes {
            let Shape::Path(p) = s else { continue };
            let Some(r) = rp.get(pi) else { break };
            pi += 1;
            if p.locked {
                continue;
            }
            if let Some((flip, rot, best, as_is)) = best_alignment(r, p) {
                if flip || (rot != 0 && as_is > SAME && best < BETTER * as_is) {
                    let mut q = if flip { pathops::reverse(p) } else { p.clone() };
                    q.nodes.rotate_left(rot);
                    *p = q;
                    changed += 1;
                }
            }
        }
    }
    if !check_glyph(&f, glyph).is_empty() {
        return Err("Fixing would make the masters incompatible; fix this glyph by hand.".into());
    }
    Ok((f, changed))
}

/// One shape of a glyph in two masters, for Masters › Compare. The first master's
/// shapes come first, then any only the second has.
#[derive(Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShapeMatch {
    /// Its point count in the first master; `None` when only the second has it.
    pub points: Option<usize>,
    /// Its place among the second master's shapes, from 0.
    pub at: Option<usize>,
    /// Its point count there.
    pub other_points: Option<usize>,
    /// What keeps the two from matching, apart from their places.
    pub differs: Option<Differs>,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Differs {
    /// One path is closed and the other open.
    Open,
    Points,
    /// The same number of points, but not the same lines and curves.
    Types,
    Direction,
    Start,
}

fn differs(a: &Path, b: &Path) -> Option<Differs> {
    if a.closed != b.closed {
        return Some(Differs::Open);
    }
    if a.nodes.len() != b.nodes.len() {
        return Some(Differs::Points);
    }
    let alike = pattern(&a.nodes) == pattern(&b.nodes);
    match best_alignment(a, b) {
        Some((true, ..)) => Some(Differs::Direction),
        Some((_, rot, best, as_is))
            if rot != 0 && (!alike || (as_is > SAME && best < BETTER * as_is)) =>
        {
            Some(Differs::Start)
        }
        _ => (!alike).then_some(Differs::Types),
    }
}

/// Which path of `b` answers to each of `a` when they have different numbers of
/// them: the nearest in place and size first. Places are measured against the
/// advance width, so a missing shape doesn't shift where the others seem to be.
fn nearest(a: &[&Path], b: &[&Path], a_width: f64, b_width: f64) -> Vec<Option<usize>> {
    let place = |p: &Path, width: f64| {
        let (x0, y0, x1, y1) = path_bounds(p);
        let w = if width > 0.0 { width } else { 1000.0 };
        [
            (x0 + x1) / 2.0 / w,
            (y0 + y1) / 2000.0,
            (x1 - x0) / w,
            (y1 - y0) / 1000.0,
        ]
    };
    let mut pairs: Vec<(f64, usize, usize)> = Vec::new();
    for (i, p) in a.iter().enumerate() {
        for (j, q) in b.iter().enumerate() {
            let (p, q) = (place(p, a_width), place(q, b_width));
            let apart = p.iter().zip(q).map(|(x, y)| (x - y).powi(2)).sum();
            pairs.push((apart, i, j));
        }
    }
    pairs.sort_by(|x, y| x.0.total_cmp(&y.0));
    let mut found = vec![None; a.len()];
    let mut used = vec![false; b.len()];
    for (_, i, j) in pairs {
        if found[i].is_none() && !used[j] {
            found[i] = Some(j);
            used[j] = true;
        }
    }
    found
}

/// Which shape of `glyph` in master `to` answers to each one in master `from`.
pub fn shape_matches(font: &Font, glyph: &str, from: &str, to: &str) -> Vec<ShapeMatch> {
    let layers = font
        .glyph(glyph)
        .and_then(|g| Some((g.layer(from)?, g.layer(to)?)));
    let Some((a, b)) = layers else {
        return Vec::new();
    };
    let (ap, bp) = (paths(a), paths(b));
    let found: Vec<Option<usize>> = if ap.len() != bp.len() {
        nearest(&ap, &bp, a.width, b.width)
    } else {
        match better_order(&ap, &bp, a, b) {
            Some(perm) => (0..ap.len())
                .map(|j| perm.iter().position(|&k| k == j))
                .collect(),
            None => (0..ap.len()).map(Some).collect(),
        }
    };
    let mut rows: Vec<ShapeMatch> = ap
        .iter()
        .zip(&found)
        .map(|(p, &at)| ShapeMatch {
            points: Some(p.nodes.len()),
            at,
            other_points: at.map(|i| bp[i].nodes.len()),
            differs: at.and_then(|i| differs(p, bp[i])),
        })
        .collect();
    rows.extend(
        (0..bp.len())
            .filter(|i| !found.contains(&Some(*i)))
            .map(|i| ShapeMatch {
                points: None,
                at: Some(i),
                other_points: Some(bp[i].nodes.len()),
                differs: None,
            }),
    );
    rows
}

/// Gives `glyph` in master `to` the shapes it has in master `from`; its width and
/// anchors stay.
pub fn copy_shapes(font: &Font, glyph: &str, from: &str, to: &str) -> Result<Font, String> {
    let mut next = font.clone();
    let g = next
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    if g.locked {
        return Err("Unlock the glyph first.".into());
    }
    let missing = || "This glyph has no drawing in that master.".to_string();
    let shapes = g.layer(from).ok_or_else(missing)?.shapes.clone();
    let target = g.layer_mut(to).ok_or_else(missing)?;
    if paths(target).iter().any(|p| p.locked) {
        return Err("Unlock the paths first.".into());
    }
    target.shapes = shapes;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Axis;
    use crate::sample::sample_font;
    use crate::structure;
    use std::collections::BTreeMap;

    /// The sample font with a Bold master (a copy of Regular, so O starts compatible).
    fn two_masters() -> (Font, String) {
        let wght = Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let f = structure::set_axes(&sample_font(), vec![wght]).unwrap();
        let (f, bold) =
            structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
                .unwrap();
        (f, bold)
    }

    /// A point more on the first edge of shape `shape` of O in master `id`.
    fn add_point(f: &mut Font, id: &str, shape: usize) {
        let layer = f.glyph_mut("O").unwrap().layer_mut(id).unwrap();
        let Shape::Path(p) = &mut layer.shapes[shape] else {
            panic!("a path")
        };
        let mut n = *p.nodes.iter().find(|n| n.on_curve()).unwrap();
        n.x += 7.0;
        n.y += 7.0;
        p.nodes.insert(1, n);
    }

    #[test]
    fn swapped_shapes_of_different_kinds_are_put_back() {
        let (mut f, bold) = two_masters();
        add_point(&mut f, "m01", 1);
        add_point(&mut f, &bold, 1);
        let layer = f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap();
        layer.shapes.swap(0, 1);
        let p = problem(&f, "O").unwrap();
        assert!(p.blocks && p.orderable);
        assert_eq!((p.kind, p.shape), (Kind::Order, Some([1, 2])));
        assert_eq!(p.master, "Bold");
        let fixed = match_order(&f, "O").unwrap();
        assert!(check_glyph(&fixed, "O").is_empty());
    }

    #[test]
    fn an_extra_point_is_counted_and_found() {
        let (mut f, bold) = two_masters();
        add_point(&mut f, &bold, 0);
        let p = problem(&f, "O").unwrap();
        assert!(p.blocks && !p.orderable);
        assert_eq!(p.kind, Kind::Points);
        assert_eq!(p.points, Some([12, 13]));
        let extra = p.extra.unwrap();
        assert_eq!((extra.master, extra.path, extra.node), (bold, 0, 1));
        assert!(match_order(&f, "O").is_err());
    }

    #[test]
    fn a_moved_start_point_is_its_own_kind() {
        let (mut f, bold) = two_masters();
        let layer = f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap();
        if let Shape::Path(p) = &mut layer.shapes[0] {
            p.nodes.rotate_left(3);
        }
        let p = problem(&f, "O").unwrap();
        assert!(!p.blocks && p.fixable);
        assert_eq!((p.kind, p.master.as_str()), (Kind::Start, "Bold"));
        assert!(problem(&two_masters().0, "O").is_none());
    }

    #[test]
    fn a_matched_shape_says_what_still_differs() {
        let (f, bold) = two_masters();
        let first = |change: &dyn Fn(&mut Path)| {
            let mut f = f.clone();
            let layer = f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap();
            if let Shape::Path(p) = &mut layer.shapes[0] {
                change(p);
            }
            shape_matches(&f, "O", "m01", &bold)[0].differs
        };
        assert_eq!(first(&|_| {}), None);
        assert_eq!(
            first(&|p| *p = pathops::reverse(p)),
            Some(Differs::Direction)
        );
        assert_eq!(first(&|p| p.nodes.rotate_left(3)), Some(Differs::Start));
        assert_eq!(first(&|p| p.closed = false), Some(Differs::Open));
        assert_eq!(
            first(&|p| {
                p.nodes.pop();
            }),
            Some(Differs::Points)
        );
        // Every point on the curve: the same count, other segments.
        assert_eq!(
            first(&|p| {
                let on = p.nodes.iter().find(|n| n.on_curve()).unwrap().kind;
                p.nodes.iter_mut().for_each(|n| n.kind = on);
            }),
            Some(Differs::Types)
        );
    }

    #[test]
    fn shapes_are_matched_and_copied_between_masters() {
        let (mut f, bold) = two_masters();
        let at = |f: &Font| -> Vec<Option<usize>> {
            shape_matches(f, "O", "m01", &bold)
                .iter()
                .map(|s| s.at)
                .collect()
        };
        assert_eq!(at(&f), [Some(0), Some(1)]);
        // The two shapes of O change places in Bold.
        f.glyph_mut("O")
            .unwrap()
            .layer_mut(&bold)
            .unwrap()
            .shapes
            .swap(0, 1);
        assert_eq!(at(&f), [Some(1), Some(0)]);
        // Bold loses one, then takes Regular's shapes and keeps its width.
        let layer = f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap();
        layer.shapes.pop();
        layer.width = 999.0;
        assert_eq!(at(&f), [None, Some(0)]);
        let next = copy_shapes(&f, "O", "m01", &bold).unwrap();
        let g = next.glyph("O").unwrap();
        assert_eq!(
            g.layer(&bold).unwrap().shapes,
            g.layer("m01").unwrap().shapes
        );
        assert_eq!(g.layer(&bold).unwrap().width, 999.0);
        f.glyph_mut("O").unwrap().locked = true;
        assert!(copy_shapes(&f, "O", "m01", &bold).is_err());
    }

    fn bold_paths(f: &mut Font, bold: &str) -> Vec<Path> {
        paths(f.glyph("O").unwrap().layer(bold).unwrap())
            .into_iter()
            .cloned()
            .collect()
    }

    fn set_bold_paths(f: &mut Font, bold: &str, ps: Vec<Path>) {
        let l = f.glyph_mut("O").unwrap().layer_mut(bold).unwrap();
        let mut it = ps.into_iter();
        for s in &mut l.shapes {
            if let Shape::Path(p) = s {
                *p = it.next().unwrap();
            }
        }
    }

    #[test]
    fn identical_masters_have_no_warnings() {
        let (f, _) = two_masters();
        assert!(warnings(&f, "O").is_empty());
        assert!(!has_warnings(&f, "H"));
    }

    #[test]
    fn a_rotated_start_point_is_found_and_fixed() {
        let (mut f, bold) = two_masters();
        let original = bold_paths(&mut f, &bold);
        let mut ps = original.clone();
        // Start the outer contour one segment later.
        let on: Vec<usize> = (0..ps[0].nodes.len())
            .filter(|&i| ps[0].nodes[i].on_curve())
            .collect();
        ps[0].nodes.rotate_left(on[1] - on[0]);
        set_bold_paths(&mut f, &bold, ps);
        assert!(check_glyph(&f, "O").is_empty(), "still compatible");
        let w = warnings(&f, "O");
        assert_eq!(
            w,
            ["Bold: path 1 starts at a different point than in Regular"]
        );
        let (mut fixed, n) = fix(&f, "O").unwrap();
        assert_eq!(n, 1);
        assert!(warnings(&fixed, "O").is_empty());
        assert_eq!(
            bold_paths(&mut fixed, &bold),
            original,
            "the start point is back where it was"
        );
    }

    #[test]
    fn the_first_warning_is_one_fix_repairs() {
        let (mut f, bold) = two_masters();
        assert_eq!(first_warning(&f, "O"), None);
        let mut ps = bold_paths(&mut f, &bold);
        ps[1] = pathops::reverse(&ps[1]);
        set_bold_paths(&mut f, &bold, ps);
        let (message, repairable) = first_warning(&f, "O").unwrap();
        assert!(repairable);
        assert_eq!(message, warnings(&f, "O")[0]);
    }

    #[test]
    fn a_reversed_path_is_found_and_fixed() {
        let (mut f, bold) = two_masters();
        let mut ps = bold_paths(&mut f, &bold);
        ps[1] = pathops::reverse(&ps[1]);
        set_bold_paths(&mut f, &bold, ps);
        assert!(
            check_glyph(&f, "O").is_empty(),
            "an O contour reverses into the same on/off-curve pattern"
        );
        let w = warnings(&f, "O");
        assert_eq!(w, ["Bold: path 2 runs the other way round than in Regular"]);
        let (fixed, _) = fix(&f, "O").unwrap();
        assert!(warnings(&fixed, "O").is_empty());
    }

    #[test]
    fn swapped_paths_are_found_and_fixed() {
        let (mut f, bold) = two_masters();
        // Two identical squares, far apart; swap them in Bold.
        let sq = |x: f64| Path {
            name: String::new(),
            closed: true,
            locked: false,
            stroke: None,
            mask: false,
            nodes: [(x, 0.0), (x + 100.0, 0.0), (x + 100.0, 100.0), (x, 100.0)]
                .into_iter()
                .map(|(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
        };
        for id in ["m01".to_string(), bold.clone()] {
            let l = f.glyph_mut("O").unwrap().layer_mut(&id).unwrap();
            l.shapes = vec![Shape::Path(sq(0.0)), Shape::Path(sq(600.0))];
        }
        let l = f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap();
        l.shapes.swap(0, 1);
        let w = warnings(&f, "O");
        assert_eq!(
            w,
            [
                "Bold: path 1 looks like path 2 of Regular; the paths may be in a different order",
                "Bold: path 2 looks like path 1 of Regular; the paths may be in a different order"
            ]
        );
        let (fixed, n) = fix(&f, "O").unwrap();
        assert_eq!(n, 2);
        assert!(warnings(&fixed, "O").is_empty());
        let l = fixed.glyph("O").unwrap().layer(&bold).unwrap();
        assert_eq!(
            paths(l)[0].nodes[0].x,
            0.0,
            "the left square is first again"
        );
    }

    #[test]
    fn a_kink_between_straight_masters_is_found() {
        let (mut f, bold) = two_masters();
        // A smooth point at (200, 0) whose handles lie on one straight line in each
        // master, but at different angles and with the long handle on opposite sides:
        // halfway between, the two handles no longer line up.
        let path = |hin: (f64, f64), hout: (f64, f64)| {
            let mut smooth = Node::new(200.0, 0.0, NodeKind::Curve);
            smooth.smooth = true;
            Path {
                name: String::new(),
                closed: false,
                locked: false,
                stroke: None,
                mask: false,
                nodes: vec![
                    Node::new(0.0, 0.0, NodeKind::Line),
                    Node::new(hin.0, hin.1, NodeKind::OffCurve),
                    smooth,
                    Node::new(hout.0, hout.1, NodeKind::OffCurve),
                    Node::new(400.0, 0.0, NodeKind::Curve),
                ],
            }
        };
        // Regular: tangent at 45°, long incoming handle, short outgoing one.
        let r = path((100.0, -100.0), (210.0, 10.0));
        // Bold: level tangent, short incoming handle, long outgoing one.
        let b = path((190.0, 0.0), (400.0, 0.0));
        f.glyph_mut("O").unwrap().layer_mut("m01").unwrap().shapes = vec![Shape::Path(r)];
        f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap().shapes = vec![Shape::Path(b)];
        assert!(check_glyph(&f, "O").is_empty());
        let w = warnings(&f, "O");
        assert_eq!(
            w,
            ["Bold: a kink appears near 200, 0 on path 1 when interpolating with Regular"]
        );
    }

    /// O as one smooth point whose handles turn and trade lengths between the masters.
    fn kinked() -> (Font, String) {
        let (mut f, bold) = two_masters();
        let path = |hin: (f64, f64), hout: (f64, f64)| {
            let mut smooth = Node::new(200.0, 0.0, NodeKind::Curve);
            smooth.smooth = true;
            Path {
                name: String::new(),
                closed: false,
                locked: false,
                stroke: None,
                mask: false,
                nodes: vec![
                    Node::new(0.0, 0.0, NodeKind::Line),
                    Node::new(hin.0, hin.1, NodeKind::OffCurve),
                    smooth,
                    Node::new(hout.0, hout.1, NodeKind::OffCurve),
                    Node::new(400.0, 0.0, NodeKind::Curve),
                ],
            }
        };
        let r = path((100.0, -100.0), (210.0, 10.0));
        let b = path((190.0, 0.0), (400.0, 0.0));
        f.glyph_mut("O").unwrap().layer_mut("m01").unwrap().shapes = vec![Shape::Path(r)];
        f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap().shapes = vec![Shape::Path(b)];
        (f, bold)
    }

    #[test]
    fn lining_up_handles_removes_the_kink() {
        let (f, bold) = kinked();
        let next = line_up_handles(&f, "O").unwrap();
        assert!(warnings(&next, "O").is_empty());
        let path = |f: &Font, id: &str| paths(f.glyph("O").unwrap().layer(id).unwrap())[0].clone();
        assert_eq!(path(&next, "m01"), path(&f, "m01"));
        let (was, now) = (path(&f, &bold), path(&next, &bold));
        for i in [0, 2, 4] {
            assert_eq!(was.nodes[i], now.nodes[i]);
        }
        // Both handles still lie level, now in Regular's ten to one.
        let (inward, out) = (&now.nodes[1], &now.nodes[3]);
        assert_eq!((inward.y, out.y), (0.0, 0.0));
        let ratio = (200.0 - inward.x) / (out.x - 200.0);
        assert!((ratio - 10.0).abs() < 0.5, "{ratio}");
        assert!(line_up_handles(&next, "O").is_err());
    }

    #[test]
    fn a_locked_glyph_keeps_its_handles() {
        let (mut f, _) = kinked();
        f.glyph_mut("O").unwrap().locked = true;
        assert_eq!(
            line_up_handles(&f, "O").unwrap_err(),
            "Unlock the glyph first."
        );
    }

    /// A rectangle about `(x, y)`, turned by `degrees`.
    fn bar(x: f64, y: f64, width: f64, height: f64, degrees: f64, clockwise: bool) -> Shape {
        let (sin, cos) = degrees.to_radians().sin_cos();
        let mut corners = [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)];
        if clockwise {
            corners.reverse();
        }
        let nodes = corners
            .iter()
            .map(|(a, b)| {
                let (dx, dy) = (a * width / 2.0, b * height / 2.0);
                Node::new(
                    x + dx * cos - dy * sin,
                    y + dx * sin + dy * cos,
                    NodeKind::Line,
                )
            })
            .collect();
        Shape::Path(Path {
            name: String::new(),
            closed: true,
            locked: false,
            stroke: None,
            mask: false,
            nodes,
        })
    }

    #[test]
    fn a_stroke_that_turns_gets_thinner_in_between() {
        let (mut f, bold) = two_masters();
        let lay = |f: &mut Font, id: &str, degrees: f64| {
            f.glyph_mut("O").unwrap().layer_mut(id).unwrap().shapes =
                vec![bar(300.0, 350.0, 80.0, 500.0, degrees, false)];
        };
        lay(&mut f, "m01", 45.0);
        lay(&mut f, &bold, -45.0);
        let w = warnings(&f, "O");
        assert_eq!(w.len(), 1, "{w:?}");
        assert!(
            w[0].starts_with("Bold: a stroke gets thinner near "),
            "{w:?}"
        );
        assert!(w[0].ends_with(" on path 1 halfway to Regular"), "{w:?}");
        let p = problem(&f, "O").unwrap();
        assert!(!p.blocks && !p.fixable);
        assert_eq!(p.kind, Kind::Thin);
    }

    #[test]
    fn a_counter_and_an_overlap_are_not_strokes_thinning() {
        let (mut f, bold) = two_masters();
        // Turned a little both ways, so the walls really are measured.
        let lay = |f: &mut Font, id: &str, wall: f64, turn: f64| {
            let inner = (400.0 - 2.0 * wall, 500.0 - 2.0 * wall);
            f.glyph_mut("O").unwrap().layer_mut(id).unwrap().shapes = vec![
                bar(300.0, 350.0, 400.0, 500.0, turn, false),
                bar(300.0, 350.0, inner.0, inner.1, turn, true),
                bar(300.0, 350.0, 500.0, wall, turn, false),
            ];
        };
        lay(&mut f, "m01", 40.0, 20.0);
        lay(&mut f, &bold, 70.0, -20.0);
        assert!(warnings(&f, "O").is_empty(), "{:?}", warnings(&f, "O"));
    }

    /// Line, smooth point, one handle both points share, smooth point, line.
    #[test]
    fn a_shared_quadratic_handle_is_not_bent() {
        let (mut f, bold) = two_masters();
        let path = |at: [(f64, f64); 5]| {
            let kinds = [
                NodeKind::Line,
                NodeKind::Line,
                NodeKind::OffCurve,
                NodeKind::QCurve,
                NodeKind::Line,
            ];
            let mut nodes: Vec<Node> = at
                .iter()
                .zip(kinds)
                .map(|(&(x, y), kind)| Node::new(x, y, kind))
                .collect();
            nodes[1].smooth = true;
            nodes[3].smooth = true;
            Shape::Path(Path {
                name: String::new(),
                closed: false,
                locked: false,
                stroke: None,
                mask: false,
                nodes,
            })
        };
        let r = path([
            (0.0, 0.0),
            (0.0, 100.0),
            (0.0, 200.0),
            (100.0, 200.0),
            (200.0, 200.0),
        ]);
        let b = path([
            (0.0, 0.0),
            (200.0, 0.0),
            (250.0, 0.0),
            (300.0, 50.0),
            (350.0, 100.0),
        ]);
        f.glyph_mut("O").unwrap().layer_mut("m01").unwrap().shapes = vec![r];
        f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap().shapes = vec![b];
        assert_eq!(warnings(&f, "O").len(), 1);
        assert_eq!(
            line_up_handles(&f, "O").unwrap_err(),
            "Lining up these handles would bend the curve beside them."
        );
    }

    #[test]
    fn rounding_short_handles_keeps_the_point_smooth() {
        for degrees in [7.0_f64, 25.0, 33.0, 41.0, 58.0, 72.0] {
            let (mut f, bold) = kinked();
            let lay = |f: &mut Font, id: &str, turn: f64, inward: f64, out: f64| {
                let (sin, cos) = turn.to_radians().sin_cos();
                let layer = f.glyph_mut("O").unwrap().layer_mut(id).unwrap();
                let Shape::Path(p) = &mut layer.shapes[0] else {
                    panic!("a path")
                };
                (p.nodes[1].x, p.nodes[1].y) = (200.0 - cos * inward, -sin * inward);
                (p.nodes[3].x, p.nodes[3].y) = (200.0 + cos * out, sin * out);
            };
            lay(&mut f, "m01", 80.0, 120.0, 12.0);
            lay(&mut f, &bold, degrees, 12.0, 24.0);
            let next = line_up_handles(&f, "O").unwrap();
            let layer = next.glyph("O").unwrap().layer(&bold).unwrap();
            let n = &paths(layer)[0].nodes;
            let bend = angle_deg(
                n[2].x - n[1].x,
                n[2].y - n[1].y,
                n[3].x - n[2].x,
                n[3].y - n[2].y,
            )
            .unwrap();
            assert!(bend < STRAIGHT_DEG, "{degrees}: {bend}");
        }
    }

    #[test]
    fn a_layer_in_between_is_what_a_stroke_is_measured_against() {
        let (mut f, bold) = two_masters();
        let turned = |d: f64| vec![bar(300.0, 350.0, 80.0, 500.0, d, false)];
        f.glyph_mut("O").unwrap().layer_mut("m01").unwrap().shapes = turned(45.0);
        f.glyph_mut("O").unwrap().layer_mut(&bold).unwrap().shapes = turned(-45.0);
        assert_eq!(warnings(&f, "O").len(), 1);
        let g = f.glyph_mut("O").unwrap();
        let mut middle = g.layer(&bold).unwrap().clone();
        middle.id = Some("middle".into());
        middle.location = Some(BTreeMap::from([("wght".into(), 550.0)]));
        middle.shapes = turned(0.0);
        g.layers.push(middle);
        assert!(warnings(&f, "O").is_empty(), "{:?}", warnings(&f, "O"));
        // A turn between the two neighbours is still found, and names them.
        f.glyph_mut("O")
            .unwrap()
            .layer_mut("middle")
            .unwrap()
            .shapes = turned(-45.0);
        let w = warnings(&f, "O");
        assert!(
            w.iter().any(|m| m.ends_with(" halfway to Regular")),
            "{w:?}"
        );
        f.glyph_mut("O")
            .unwrap()
            .layer_mut("middle")
            .unwrap()
            .shapes = turned(45.0);
        let w = warnings(&f, "O");
        assert_eq!(w.len(), 1, "{w:?}");
        assert!(w[0].ends_with(" halfway to {wght 550}"), "{w:?}");
    }

    #[test]
    fn a_heavier_master_is_not_flagged() {
        // Bold drawn heavier with Offset Curve: real design change, same structure.
        let (mut f, bold) = two_masters();
        let names: Vec<String> = f.glyphs.iter().map(|g| g.name.clone()).collect();
        let mut checked = 0;
        for name in &names {
            let l = f.glyph_mut(name).unwrap().layer_mut(&bold).unwrap();
            if l.shapes.is_empty() {
                continue;
            }
            crate::filters::offset_curve(l, 30.0, 20.0, false, None);
            if check_glyph(&f, name).is_empty() {
                checked += 1;
                assert!(
                    warnings(&f, name).is_empty(),
                    "{name}: {:?}",
                    warnings(&f, name)
                );
            }
        }
        assert!(
            checked >= 5,
            "only {checked} drawn glyphs stayed compatible"
        );
    }

    #[test]
    fn smart_filter_finds_glyphs_with_warnings() {
        use crate::smartfilter::{evaluate, Filter, FilterKind, Rule, RuleGroup};
        let (mut f, bold) = two_masters();
        let mut ps = bold_paths(&mut f, &bold);
        let on: Vec<usize> = (0..ps[0].nodes.len())
            .filter(|&i| ps[0].nodes[i].on_curve())
            .collect();
        ps[0].nodes.rotate_left(on[1] - on[0]);
        set_bold_paths(&mut f, &bold, ps);
        let filter = |value| Filter {
            name: "Warnings".into(),
            kind: FilterKind::Smart,
            rules: RuleGroup {
                rules: vec![Rule::InterpolationWarnings { value }],
                ..Default::default()
            },
            glyphs: Vec::new(),
            folder: None,
        };
        assert_eq!(evaluate(&f, &filter(true)), ["O"]);
        assert!(!evaluate(&f, &filter(false)).contains(&"O".to_string()));
    }

    #[test]
    fn incompatible_glyphs_get_no_quality_warnings() {
        let (mut f, bold) = two_masters();
        f.glyph_mut("O")
            .unwrap()
            .layer_mut(&bold)
            .unwrap()
            .shapes
            .pop();
        assert!(!check_glyph(&f, "O").is_empty());
        assert!(warnings(&f, "O").is_empty());
        assert!(fix(&f, "O").unwrap_err().contains("compatible first"));
    }
}
