//! Changing upright stems on many glyphs at once (SMO-541).
//!
//! A stem is a pair of straight upright edges with ink between them and none just
//! outside. Making one thicker moves everything to its right, so counters,
//! serifs and sidebearings keep their sizes and the glyph's width grows instead.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};

use kurbo::{BezPath, Point, Shape as _};

use crate::model::{Font, Layer, Node, NodeKind, Path, Shape};

/// The named glyphs' layers for one master; a glyph without one is left out.
pub(crate) fn layers<'a>(
    font: &'a Font,
    glyphs: &'a [String],
    master_id: &str,
) -> Result<Vec<(&'a String, &'a Layer)>, String> {
    let by_name: HashMap<&str, _> = font.glyphs.iter().map(|g| (g.name.as_str(), g)).collect();
    let mut out = Vec::with_capacity(glyphs.len());
    for name in glyphs {
        let glyph = by_name
            .get(name.as_str())
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        if let Some(layer) = glyph.layer(master_id) {
            out.push((name, layer));
        }
    }
    Ok(out)
}

/// `items.map(f)` on every processor core, in order. Reading the strokes of a few
/// thousand glyphs takes seconds on one.
pub(crate) fn each<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    const BATCH: usize = 32;
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    if cores == 1 || items.len() <= BATCH {
        return items.iter().map(f).collect();
    }
    // Small batches taken in turn, as some glyphs take far longer than others.
    let next = AtomicUsize::new(0);
    let work = || {
        let mut done = Vec::new();
        loop {
            let from = next.fetch_add(BATCH, Ordering::Relaxed);
            if from >= items.len() {
                return done;
            }
            let to = items.len().min(from + BATCH);
            done.push((from, items[from..to].iter().map(&f).collect::<Vec<R>>()));
        }
    };
    let mut batches: Vec<(usize, Vec<R>)> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..cores).map(|_| scope.spawn(work)).collect();
        workers
            .into_iter()
            .flat_map(|w| w.join().unwrap_or_else(|e| std::panic::resume_unwind(e)))
            .collect()
    });
    batches.sort_by_key(|(from, _)| *from);
    batches.into_iter().flat_map(|(_, r)| r).collect()
}

/// One stem across the glyph, with the slant taken out.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Span {
    pub(crate) left: f64,
    pub(crate) right: f64,
    /// The thickness found; a split edge gives several pairs, averaged.
    pub(crate) width: f64,
    /// How far the two edges reach, from end to end.
    pub(crate) low: f64,
    pub(crate) high: f64,
    /// How far they run side by side.
    pub(crate) shared: f64,
}

/// What a change would touch.
#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    /// The commonest upright stem among the chosen glyphs.
    pub current: f64,
    /// For flat bars, the thicknesses to choose from and how many bars have each.
    pub choices: Vec<(f64, usize)>,
    /// Glyphs with matching stems, and how many each has.
    pub matched: Vec<(String, usize)>,
    /// The thinnest and thickest of those stems.
    pub range: (f64, f64),
    /// Glyphs whose own outlines the change edits, in any master it covers:
    /// the ones that must be unlocked.
    pub edited: Vec<String>,
    /// Chosen glyphs that change only because a part of theirs does.
    pub followers: Vec<String>,
    /// Glyphs left alone.
    pub unmatched: Vec<String>,
}

/// An upright straight edge: where it is and how far up and down it runs.
struct Edge {
    x: f64,
    low: f64,
    high: f64,
}

pub(crate) fn slant(font: &Font, master_id: &str) -> f64 {
    font.masters
        .iter()
        .find(|m| m.id == master_id)
        .map_or(0.0, |m| m.metrics.italic_angle.to_radians().tan())
}

/// The paths that draw ink by themselves.
fn own_paths(layer: &Layer) -> impl Iterator<Item = &Path> {
    layer.shapes.iter().filter_map(|s| match s {
        Shape::Path(p) if p.closed && !p.mask && p.stroke.is_none() => Some(p),
        _ => None,
    })
}

fn edges(layer: &Layer, tan: f64, shortest: f64) -> Vec<Edge> {
    let mut out = Vec::new();
    for path in own_paths(layer) {
        let n = path.nodes.len();
        for i in 0..n {
            let (a, b) = (&path.nodes[(i + n - 1) % n], &path.nodes[i]);
            // A straight segment ends on a line node and starts on an on-curve one.
            if b.kind != NodeKind::Line || !a.on_curve() {
                continue;
            }
            let (ax, bx) = (a.x - a.y * tan, b.x - b.y * tan);
            if (ax - bx).abs() > 1.5 || (a.y - b.y).abs() < shortest {
                continue;
            }
            out.push(Edge {
                x: (ax + bx) / 2.0,
                low: a.y.min(b.y),
                high: a.y.max(b.y),
            });
        }
    }
    out.sort_by(|a, b| a.x.total_cmp(&b.x));
    out
}

/// The glyph's ink as one shape, so overlapping contours still count as filled.
fn ink(layer: &Layer) -> BezPath {
    let mut shape = BezPath::new();
    for path in own_paths(layer) {
        let segments = crate::geometry::segments(path);
        let Some((first, _, _)) = segments.first() else {
            continue;
        };
        let p = |n: &Node| Point::new(n.x, n.y);
        shape.move_to(p(first));
        for (start, offs, end) in &segments {
            for seg in crate::measure::segs_of(start, offs, end, &crate::model::IDENTITY) {
                match seg {
                    kurbo::PathSeg::Line(l) => shape.line_to(l.p1),
                    kurbo::PathSeg::Quad(q) => shape.quad_to(q.p1, q.p2),
                    kurbo::PathSeg::Cubic(c) => shape.curve_to(c.p1, c.p2, c.p3),
                }
            }
        }
        shape.close_path();
    }
    shape
}

/// Every upright stem in the glyph's own outlines, left to right.
pub(crate) fn spans(
    font: &Font,
    layer: &Layer,
    tan: f64,
    shortest: f64,
    overlap: f64,
) -> Vec<Span> {
    let upm = f64::from(font.info.units_per_em.max(1));
    let edges = edges(layer, tan, shortest);
    let ink = ink(layer);
    let mut out = Vec::new();
    for (i, left) in edges.iter().enumerate() {
        for right in &edges[i + 1..] {
            let width = right.x - left.x;
            let (low, high) = (left.low.max(right.low), left.high.min(right.high));
            if width < upm * 0.005 || width > upm * 0.4 || high - low < overlap {
                continue;
            }
            // A crossbar fills the sides at some heights, so most of nine need not
            // pass, but a bar alone (which passes at one or two) must not count.
            let filled = |x: f64, y: f64| ink.winding(Point::new(x + y * tan, y)) != 0;
            let passing = (1..10)
                .map(|k| low + (high - low) * f64::from(k) / 10.0)
                .filter(|&y| {
                    [0.2, 0.5, 0.8]
                        .iter()
                        .all(|f| filled(left.x + width * f, y))
                        && !filled(left.x - 2.0, y)
                        && !filled(right.x + 2.0, y)
                })
                .count();
            if passing >= 3 {
                out.push(Span {
                    left: left.x,
                    right: right.x,
                    width,
                    low: left.low.min(right.low),
                    high: left.high.max(right.high),
                    shared: high - low,
                });
            }
        }
    }
    out
}

/// Spans that share any width are one stem: two pieces of an edge, or an i and its dot.
fn merge(mut spans: Vec<Span>) -> Vec<Span> {
    spans.sort_by(|a, b| a.left.total_cmp(&b.left));
    let mut out: Vec<(Span, f64)> = Vec::new();
    for s in spans {
        match out.last_mut() {
            Some((last, count)) if s.left < last.right => {
                last.right = last.right.max(s.right);
                last.low = last.low.min(s.low);
                last.high = last.high.max(s.high);
                last.shared = last.shared.max(s.shared);
                last.width = (last.width * *count + s.width) / (*count + 1.0);
                *count += 1.0;
            }
            _ => out.push((s, 1.0)),
        }
    }
    out.into_iter().map(|(s, _)| s).collect()
}

pub(crate) fn matches(width: f64, current: f64) -> bool {
    (width - current).abs() <= (current * 0.12).max(3.0)
}

/// The commonest stem width, if any, and each glyph's matching stems.
type Found = (
    Option<f64>,
    BTreeMap<String, Vec<Span>>,
    BTreeMap<String, Vec<Span>>,
);

/// The glyphs with an upright stem as thick as the commonest one in `from`,
/// in the font's order. None when `from` has no stem (SMO-541, Select similar).
pub fn alike(font: &Font, from: &[String], master_id: &str) -> Result<Vec<String>, String> {
    let Some(current) = found(font, from, master_id)?.0 else {
        return Ok(Vec::new());
    };
    let every: Vec<String> = font.glyphs.iter().map(|g| g.name.clone()).collect();
    let mut all = found(font, &every, master_id)?.2;
    all.retain(|_, spans| spans.iter().any(|s| matches(s.width, current)));
    Ok(every.into_iter().filter(|n| all.contains_key(n)).collect())
}

/// The commonest stem in the glyphs' layers for one master, and each glyph's matching stems.
fn found(font: &Font, glyphs: &[String], master_id: &str) -> Result<Found, String> {
    let master = font
        .masters
        .iter()
        .find(|m| m.id == master_id)
        .ok_or("That master doesn't exist.")?;
    let tan = slant(font, master_id);
    let x_height = master.metrics.x_height;
    let mut all: BTreeMap<String, Vec<Span>> =
        each(&layers(font, glyphs, master_id)?, |(name, layer)| {
            let found = spans(font, layer, tan, x_height * 0.15, x_height * 0.1);
            ((*name).clone(), found)
        })
        .into_iter()
        .collect();
    // One vote for each stem of each glyph.
    let widths: Vec<f64> = all
        .values()
        .flat_map(|s| merge(s.clone()))
        .map(|s| s.width)
        .collect();
    let current = crate::hinting::ranked(widths, f64::from(font.info.units_per_em.max(1)))
        .into_iter()
        .max_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)))
        .map(|(_, width)| width);
    let every = all.clone();
    if let Some(current) = current {
        for spans in all.values_mut() {
            spans.retain(|s| matches(s.width, current));
            *spans = merge(std::mem::take(spans));
        }
    }
    Ok((current, all, every))
}

/// Which stems a change to these glyphs would move.
pub fn plan(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    all_masters: bool,
) -> Result<Plan, String> {
    let (current, all, _) = found(font, glyphs, master_id)?;
    let mut others = Vec::new();
    if all_masters && current.is_some() {
        for master in font.masters.iter().filter(|m| m.id != master_id) {
            others.push(found(font, glyphs, &master.id)?.1);
        }
    }
    let count = |of: &BTreeMap<String, Vec<Span>>, n: &str| of.get(n).map_or(0, Vec::len);
    Ok(summary(
        font,
        glyphs,
        current,
        Vec::new(),
        all.values().flatten().map(|s| s.width),
        |n| count(&all, n),
        |n| others.iter().any(|o| count(o, n) > 0),
    ))
}

/// Sorts the chosen glyphs into those with matching strokes, those that only
/// follow a part, and those left alone. `here` counts a glyph's matching
/// strokes in the shown master; `elsewhere` finds them in the others.
pub(crate) fn summary(
    font: &Font,
    glyphs: &[String],
    current: Option<f64>,
    choices: Vec<(f64, usize)>,
    widths: impl Iterator<Item = f64>,
    here: impl Fn(&str) -> usize,
    elsewhere: impl Fn(&str) -> bool,
) -> Plan {
    let own: BTreeSet<&str> = glyphs
        .iter()
        .map(String::as_str)
        .filter(|n| here(n) > 0 || elsewhere(n))
        .collect();
    let roots: Vec<&str> = own.iter().copied().collect();
    let built: HashSet<String> = crate::anchors::with_users(font, &roots, true)
        .into_iter()
        .collect();
    let range = widths.fold(None, |r, w| {
        let (low, high) = r.unwrap_or((w, w));
        Some((f64::min(low, w), f64::max(high, w)))
    });
    let pick = |keep: &dyn Fn(&String) -> bool| -> Vec<String> {
        glyphs.iter().filter(|n| keep(n)).cloned().collect()
    };
    Plan {
        current: current.unwrap_or(0.0),
        choices,
        matched: glyphs
            .iter()
            .filter(|n| here(n) > 0)
            .map(|n| (n.clone(), here(n)))
            .collect(),
        range: range.unwrap_or((0.0, 0.0)),
        edited: pick(&|n| own.contains(n.as_str())),
        followers: pick(&|n| !own.contains(n.as_str()) && built.contains(n)),
        unmatched: pick(&|n| !own.contains(n.as_str()) && !built.contains(n)),
    }
}

/// Stretches each stem by its change and carries everything to its right along.
fn remap(x: f64, changes: &[(Span, f64)]) -> f64 {
    let mut shift = 0.0;
    for (span, change) in changes {
        if x <= span.left {
            break;
        }
        if x < span.right {
            return x + shift + change * (x - span.left) / (span.right - span.left);
        }
        shift += change;
    }
    x + shift
}

fn change_layer(layer: &mut Layer, tan: f64, changes: &[(Span, f64)]) {
    let moved = |x: f64, y: f64| {
        let new = remap(x - y * tan, changes) + y * tan;
        // Whole-number points stay whole.
        if x.fract() == 0.0 {
            new.round()
        } else {
            new
        }
    };
    for shape in &mut layer.shapes {
        match shape {
            Shape::Path(path) => {
                for node in &mut path.nodes {
                    node.x = moved(node.x, node.y);
                }
            }
            // A part placed beside the stems moves with its side of them.
            Shape::Component { transform, .. } => {
                transform[4] = moved(transform[4], 0.0);
            }
        }
    }
    for anchor in &mut layer.anchors {
        anchor.x = moved(anchor.x, anchor.y);
    }
    let total: f64 = changes.iter().map(|(_, c)| c).sum();
    layer.width = (layer.width + total).max(0.0).round();
}

/// Makes the matching stems `width` thick in `master_id`. With `all_masters`, the
/// other masters' own matching stems change by the same amount.
pub fn change(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    width: f64,
    all_masters: bool,
) -> Result<Font, String> {
    let upm = f64::from(font.info.units_per_em.max(1));
    if !width.is_finite() || width < 1.0 || width > upm * 0.5 {
        return Err("Type a thickness between 1 and half the font's size.".into());
    }
    let (Some(current), shown, _) = found(font, glyphs, master_id)? else {
        return Err("No upright stems were found in these glyphs.".into());
    };
    let difference = width - current;
    let mut next = font.clone();
    let mut changed: Vec<&String> = Vec::new();
    for master in &font.masters {
        let here = master.id == master_id;
        if !here && !all_masters {
            continue;
        }
        let others;
        let stems = if here {
            &shown
        } else {
            others = found(font, glyphs, &master.id)?.1;
            &others
        };
        let tan = slant(font, &master.id);
        for name in glyphs {
            let Some(spans) = stems.get(name).filter(|s| !s.is_empty()) else {
                continue;
            };
            // Here each stem ends up exactly `width`; elsewhere it changes by as much.
            let changes: Vec<(Span, f64)> = spans
                .iter()
                .map(|s| {
                    let by = if here { width - s.width } else { difference };
                    // A stem can't be thinned away.
                    (*s, by.max(1.0 - s.width))
                })
                .collect();
            if let Some(layer) = next.glyph_mut(name).and_then(|g| g.layer_mut(&master.id)) {
                change_layer(layer, tan, &changes);
                changed.push(name);
            }
        }
    }
    changed.sort();
    changed.dedup();
    // Accented letters and other composites follow their parts.
    let changed: Vec<&str> = changed.iter().map(|n| n.as_str()).collect();
    crate::anchors::align_dependents_in_place(&mut next, &changed)?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    #[test]
    fn work_shared_between_cores_comes_back_in_order() {
        let items: Vec<usize> = (0..1000).collect();
        assert_eq!(
            super::each(&items, |i| i * 2),
            items.iter().map(|i| i * 2).collect::<Vec<_>>()
        );
    }

    use super::*;
    use crate::sample::sample_font;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn layer<'a>(font: &'a Font, name: &str) -> &'a Layer {
        font.glyph(name)
            .unwrap()
            .layer(&font.masters[0].id)
            .unwrap()
    }

    /// Left edge, right edge and width of a glyph's ink.
    fn sides(font: &Font, name: &str) -> (f64, f64, f64) {
        let l = layer(font, name);
        let b = crate::geometry::bounds(font, l).unwrap();
        (b.min_x, l.width - b.max_x, l.width)
    }

    #[test]
    fn finds_every_glyph_with_the_same_stem() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let found = alike(&font, &names(&["H"]), &id).unwrap();
        assert!(found.contains(&"H".to_string()));
        assert!(found.len() > 1);
        // Exactly the glyphs a change to all of them would call matching.
        let all: Vec<String> = font.glyphs.iter().map(|g| g.name.clone()).collect();
        for name in &all {
            let layer = font.glyph(name).and_then(|g| g.layer(&id)).unwrap();
            let x = font.masters[0].metrics.x_height;
            let has = spans(&font, layer, 0.0, x * 0.15, x * 0.1)
                .iter()
                .any(|s| matches(s.width, 90.0));
            assert_eq!(found.contains(name), has, "{name}");
        }
        // A thinner H is like none of the others.
        font = change(&font, &names(&["H"]), &id, 40.0, false).unwrap();
        assert_eq!(alike(&font, &names(&["H"]), &id).unwrap(), names(&["H"]));
        assert!(alike(&font, &names(&["space"]), &id).unwrap().is_empty());
    }

    #[test]
    fn finds_the_stems_of_h_and_not_its_crossbar() {
        let font = sample_font();
        let plan = plan(&font, &names(&["H"]), &font.masters[0].id, false).unwrap();
        assert_eq!(plan.current, 90.0);
        assert_eq!(plan.matched, vec![("H".to_string(), 2)]);
        assert!(plan.unmatched.is_empty());
    }

    #[test]
    fn a_thicker_stem_widens_the_glyph_and_keeps_its_sidebearings() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let next = change(&font, &names(&["H"]), &id, 110.0, false).unwrap();
        let (before, after) = (sides(&font, "H"), sides(&next, "H"));
        assert_eq!(after.0, before.0);
        assert_eq!(after.1, before.1);
        assert_eq!(after.2, before.2 + 40.0);
        assert_eq!(
            plan(&next, &names(&["H"]), &id, false).unwrap().current,
            110.0
        );
    }

    #[test]
    fn a_thinner_stem_narrows_it_and_back_again_restores_it() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let thin = change(&font, &names(&["H"]), &id, 70.0, false).unwrap();
        assert_eq!(sides(&thin, "H").2, sides(&font, "H").2 - 40.0);
        let back = change(&thin, &names(&["H"]), &id, 90.0, false).unwrap();
        assert_eq!(layer(&back, "H"), layer(&font, "H"));
    }

    #[test]
    fn a_glyph_without_stems_is_named_and_left_alone() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let chosen = names(&["H", "space"]);
        assert_eq!(
            plan(&font, &chosen, &id, false).unwrap().unmatched,
            names(&["space"])
        );
        let next = change(&font, &chosen, &id, 100.0, false).unwrap();
        assert_eq!(layer(&next, "space"), layer(&font, "space"));
    }

    #[test]
    fn a_thickness_of_nothing_is_refused() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        for bad in [0.0, -5.0, f64::NAN, 5000.0] {
            assert!(change(&font, &names(&["H"]), &id, bad, false).is_err());
        }
    }

    #[test]
    fn all_masters_change_their_own_stems_by_as_much() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let (font, bold) =
            crate::structure::add_master(&font, &id, "Bold", &Default::default()).unwrap();
        // The second master starts with stems of 130.
        let mut font = change(&font, &names(&["H"]), &bold, 130.0, false).unwrap();
        let width = |f: &Font, m: &str| f.glyph("H").unwrap().layer(m).unwrap().width;
        let (light, heavy) = (width(&font, &id), width(&font, &bold));
        font = change(&font, &names(&["H"]), &id, 100.0, true).unwrap();
        assert_eq!(width(&font, &id), light + 20.0);
        assert_eq!(width(&font, &bold), heavy + 20.0);
        assert_eq!(
            plan(&font, &names(&["H"]), &bold, false).unwrap().current,
            140.0
        );
    }

    #[test]
    fn slanted_stems_are_found_along_the_slant() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        font.masters[0].metrics.italic_angle = 12.0;
        let tan = 12f64.to_radians().tan();
        let layer = font.glyph_mut("H").unwrap().layer_mut(&id).unwrap();
        for shape in &mut layer.shapes {
            if let Shape::Path(p) = shape {
                for n in &mut p.nodes {
                    n.x += n.y * tan;
                }
            }
        }
        let found = plan(&font, &names(&["H"]), &id, false).unwrap();
        assert_eq!(found.matched, vec![("H".to_string(), 2)]);
        assert!((found.current - 90.0).abs() <= 1.0);
    }

    #[test]
    fn a_stem_in_another_master_only_still_counts_as_edited() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let (mut font, bold) =
            crate::structure::add_master(&font, &id, "Bold", &Default::default()).unwrap();
        let shapes = font
            .glyph("H")
            .unwrap()
            .layer(&bold)
            .unwrap()
            .shapes
            .clone();
        let layer = font.glyph_mut("o").unwrap().layer_mut(&bold).unwrap();
        layer.shapes = shapes;
        let chosen = names(&["H", "o"]);
        assert_eq!(
            plan(&font, &chosen, &id, false).unwrap().edited,
            names(&["H"])
        );
        assert_eq!(plan(&font, &chosen, &id, true).unwrap().edited, chosen);
    }

    #[test]
    fn a_composite_follows_its_base_and_is_not_called_unmatched() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let mut glyph = font.glyph("H").unwrap().clone();
        glyph.name = "H.built".into();
        glyph.unicodes.clear();
        glyph.layer_mut(&id).unwrap().shapes = vec![Shape::Component {
            base: "H".into(),
            transform: crate::model::IDENTITY,
            smart: Default::default(),
            align: true,
            anchor: None,
            locked: false,
        }];
        font.glyphs.push(glyph);
        let found = plan(&font, &names(&["H", "H.built"]), &id, false).unwrap();
        assert_eq!(found.followers, names(&["H.built"]));
        assert!(found.unmatched.is_empty());
        let next = change(&font, &names(&["H"]), &id, 130.0, false).unwrap();
        let width = |f: &Font, g: &str| f.glyph(g).unwrap().layer(&id).unwrap().width;
        assert_eq!(width(&next, "H.built"), width(&next, "H"));
    }
}
