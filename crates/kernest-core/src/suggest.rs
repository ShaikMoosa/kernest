//! Suggests sidebearings and kerning from the white space the font's own letters leave
//! (SMO-541). n, o, H and O stay as they are: they are what the rest is measured
//! against. Nothing changes until a suggestion is taken.

use serde::{Deserialize, Serialize};

use crate::edit::{with_metric, MetricEdit};
use crate::geometry::{sidebearings, svg_path};
use crate::glyphdata::Category;
use crate::model::{Font, Glyph, KernPair, Master, Shape};

/// How many heights an em is measured at.
const ROWS_PER_EM: f64 = 50.0;
/// The depth, as a part of the em, past which an opening no longer counts: for a
/// letter's own spacing, and between the two letters of a pair.
const DEEP: f64 = 0.12;
const PAIR_DEEP: f64 = 0.2;
/// How much of the measured difference a pair takes: the eye wants less than the whole.
const STRENGTH: f64 = 0.65;
const LOWER: [&str; 2] = ["n", "o"];
const UPPER: [&str; 2] = ["H", "O"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Spacing {
    pub name: String,
    pub lsb: f64,
    pub rsb: f64,
    pub new_lsb: f64,
    pub new_rsb: f64,
    /// The outline and advance as they are now.
    pub svg: String,
    pub width: f64,
}

/// What there is to suggest for a master's spacing, and why there may be nothing.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub list: Vec<Spacing>,
    /// Every advance is meant to be the same, so nothing is suggested.
    pub monospaced: bool,
    /// Neither n nor o is drawn, so small letters have nothing to go by.
    pub no_small: bool,
    /// Neither H nor O is drawn.
    pub no_capitals: bool,
}

/// Marked as fixed pitch, or, where the font doesn't say, every drawn letter, figure and
/// punctuation mark has one width. Two letters alike, as n and o often are, don't count.
/// Ligatures are left out: in a monospaced font they may span several cells.
fn monospaced(font: &Font, master: &Master) -> bool {
    let (os2, _) = crate::os2params::at(font, &master.location, None);
    os2.is_fixed_pitch.unwrap_or_else(|| {
        let mut widths = font.glyphs.iter().filter_map(|g| {
            let category = g.category();
            let name = g.name.as_str();
            // A ligature is named by its parts, such as f_f, or ends in .liga.
            let ligature = name
                .split('.')
                .next()
                .is_some_and(|base| base.contains('_'))
                || name.split('.').skip(1).any(|part| part == "liga");
            let counts = g.export
                && !ligature
                && (category.is_letter()
                    || matches!(category, Category::Number | Category::Punctuation));
            let layer = g.layer(&master.id).filter(|l| !l.shapes.is_empty())?;
            counts.then_some(layer.width)
        });
        let first = widths.next();
        let mut others = widths.peekable();
        first
            .is_some_and(|first| others.peek().is_some() && others.all(|w| (w - first).abs() < 0.5))
    })
}

/// Small capitals, superscripts and the like: letters by category that don't stand on
/// the baseline at their case's height, so n, o, H and O say nothing about them.
fn special_form(glyph: &Glyph) -> bool {
    const SUFFIXES: [&str; 9] = [
        "sc", "smcp", "c2sc", "sups", "subs", "sinf", "numr", "dnom", "superior",
    ];
    let name = glyph.name.as_str();
    name.split('.')
        .skip(1)
        .any(|part| SUFFIXES.contains(&part) || part == "inferior")
        || name.ends_with("superior")
        || name.ends_with("inferior")
        || glyph.unicodes.first().is_some_and(
            |c| matches!(c.0, 0xAA | 0xBA | 0x02B0..=0x02FF | 0x1D2C..=0x1D6A | 0x2070..=0x209F),
        )
}

fn upper(glyph: &Glyph) -> Option<bool> {
    match glyph.category() {
        Category::Uppercase => Some(true),
        Category::Lowercase => Some(false),
        _ => None,
    }
}

/// Rows from the baseline to the top of the letter's case.
fn zone(font: &Font, master: &Master, upper: bool) -> Vec<f64> {
    let top = if upper {
        master.metrics.cap_height
    } else {
        master.metrics.x_height
    };
    let step = f64::from(font.info.units_per_em) / ROWS_PER_EM;
    let rows = (top / step).floor().max(0.0) as usize;
    (0..rows)
        .map(|row| (row as f64 + 0.5) * step + 0.37)
        .collect()
}

/// A letter's two sides over some heights: how far the ink is from each advance edge.
struct Sides {
    left: Vec<Option<f64>>,
    right: Vec<Option<f64>>,
    lsb: f64,
    rsb: f64,
}

fn sides(font: &Font, glyph: &Glyph, master: &Master, heights: &[f64]) -> Option<Sides> {
    let layer = glyph.layer(&master.id)?;
    let (lsb, rsb) = sidebearings(font, layer)?;
    let reach = |right| crate::groupsuggest::reach(font, layer, master, right, heights);
    Some(Sides {
        left: reach(false),
        right: reach(true),
        lsb,
        rsb,
    })
}

/// What one side shows over its rows: the mean white from the advance edge to the ink,
/// counting no further than `DEEP` past the nearest of those rows, and how much of that
/// is the side's own opening. Ink above or below the rows, such as the tail of a j,
/// doesn't count.
#[derive(Clone, Copy)]
struct White {
    mean: f64,
    open: f64,
}

fn white(reach: &[Option<f64>], deep: f64) -> Option<White> {
    let nearest = reach.iter().flatten().copied().reduce(f64::min)?;
    let limit = nearest + deep;
    let total: f64 = reach
        .iter()
        .map(|d| d.map_or(limit, |d| d.min(limit)))
        .sum();
    let mean = total / reach.len() as f64;
    Some(White {
        mean,
        open: mean - nearest,
    })
}

/// The sides of the reference letters.
fn references(font: &Font, master: &Master, upper: bool) -> Vec<White> {
    let names = if upper { UPPER } else { LOWER };
    let heights = zone(font, master, upper);
    let deep = f64::from(font.info.units_per_em) * DEEP;
    names
        .iter()
        .filter_map(|name| sides(font, font.glyph(name)?, master, &heights))
        .flat_map(|s| [white(&s.left, deep), white(&s.right, deep)])
        .flatten()
        .collect()
}

/// The white to aim for on a side this open: that of the reference sides shaped most
/// like it, so a stem follows the stems of n and H, and a bowl follows o and O.
fn target(references: &[White], open: f64) -> Option<f64> {
    let off = |r: &White| (r.open - open).abs();
    let best = references.iter().map(off).reduce(f64::min)?;
    let like: Vec<f64> = references
        .iter()
        .filter(|r| off(r) <= best + 1.0)
        .map(|r| r.mean)
        .collect();
    Some(like.iter().sum::<f64>() / like.len() as f64)
}

/// Whether the glyph's spacing is its own to suggest: a drawn letter of its own
/// outlines, with a case, in a script that is spaced this way, and not following a key.
fn spaceable(font: &Font, glyph: &Glyph, master: &Master) -> bool {
    let reference = LOWER.contains(&glyph.name.as_str()) || UPPER.contains(&glyph.name.as_str());
    let Some(layer) = glyph.layer(&master.id) else {
        return false;
    };
    let own = layer.shapes.iter().all(|s| matches!(s, Shape::Path(_)));
    let keys = &layer.metrics_keys;
    !reference
        && !special_form(glyph)
        && own
        && !layer.shapes.is_empty()
        && keys.left.is_none()
        && keys.right.is_none()
        && keys.width.is_none()
        && glyph.export
        && !glyph.locked
        && crate::linked::refusal(font, Some(&glyph.name), None).is_none()
        && matches!(glyph.script().as_str(), "Latin" | "Greek" | "Cyrillic")
}

/// New sidebearings for the letters that differ from what n, o, H and O suggest.
pub fn spacing(font: &Font, master_id: &str) -> Report {
    let mut report = Report {
        list: Vec::new(),
        monospaced: false,
        no_small: false,
        no_capitals: false,
    };
    let Some(master) = font.masters.iter().find(|m| m.id == master_id) else {
        return report;
    };
    if monospaced(font, master) {
        report.monospaced = true;
        return report;
    }
    let upm = f64::from(font.info.units_per_em);
    let refs = [
        references(font, master, false),
        references(font, master, true),
    ];
    (report.no_small, report.no_capitals) = (refs[0].is_empty(), refs[1].is_empty());
    // Smaller differences than this aren't worth a change.
    let worth = upm * 0.008;
    report.list = font
        .glyphs
        .iter()
        .filter(|g| spaceable(font, g, master))
        .filter_map(|glyph| {
            let case = upper(glyph)?;
            let refs = &refs[usize::from(case)];
            let s = sides(font, glyph, master, &zone(font, master, case))?;
            let suggest = |bearing: f64, reach: &[Option<f64>]| {
                let found =
                    white(reach, upm * DEEP).and_then(|w| Some((w.mean, target(refs, w.open)?)));
                let Some((mean, target)) = found else {
                    return bearing;
                };
                // Never all but closed up, however open the letter's side is.
                let new = (bearing + target - mean)
                    .max(bearing.min(target * 0.15))
                    .round();
                if (new - bearing).abs() >= worth {
                    new
                } else {
                    bearing
                }
            };
            let (new_lsb, new_rsb) = (suggest(s.lsb, &s.left), suggest(s.rsb, &s.right));
            let layer = glyph.layer(master_id)?;
            ((new_lsb, new_rsb) != (s.lsb, s.rsb)).then(|| Spacing {
                name: glyph.name.clone(),
                lsb: s.lsb,
                rsb: s.rsb,
                new_lsb,
                new_rsb,
                svg: svg_path(font, layer),
                width: layer.width,
            })
        })
        .collect();
    report
}

/// Gives the listed letters their suggested sidebearings; accented letters follow.
pub fn apply_spacing(font: &Font, master_id: &str, list: &[Spacing]) -> Result<Font, String> {
    let mut next = font.clone();
    for s in list {
        for edit in [MetricEdit::Lsb(s.new_lsb), MetricEdit::Rsb(s.new_rsb)] {
            let layer = with_metric(&next, &s.name, master_id, edit).map_err(|e| e.to_string())?;
            let slot = next
                .glyph_mut(&s.name)
                .and_then(|g| g.layer_mut(master_id))
                .ok_or("That layer doesn't exist.")?;
            *slot = layer;
        }
    }
    let changed: Vec<&str> = list.iter().map(|s| s.name.as_str()).collect();
    crate::anchors::align_dependents_in_place(&mut next, &changed)?;
    Ok(next)
}

/// The white between two letters over their shared zone, and where they come closest.
fn gap(font: &Font, master: &Master, left: &Glyph, right: &Glyph) -> Option<(f64, f64)> {
    let upm = f64::from(font.info.units_per_em);
    let deep = upm * PAIR_DEEP;
    // The lower of the two letters' zones: white above the shorter one isn't seen as theirs.
    let case = upper(left) == Some(true) && upper(right) != Some(false);
    let heights = zone(font, master, case);
    let (a, b) = (
        sides(font, left, master, &heights)?,
        sides(font, right, master, &heights)?,
    );
    let beside = |reach: &[Option<f64>], bearing: f64| {
        let total: f64 = reach
            .iter()
            .map(|d| d.map_or(bearing + deep, |d| d.min(bearing + deep)))
            .sum();
        total / reach.len().max(1) as f64
    };
    let mean = beside(&a.right, a.rsb) + beside(&b.left, b.lsb);
    // The closest the outlines come at any height, above and below the zone too.
    let step = upm / ROWS_PER_EM / 2.0;
    let m = &master.metrics;
    let all: Vec<f64> = (0..((m.ascender - m.descender) / step).ceil().max(0.0) as usize)
        .map(|row| m.descender + (row as f64 + 0.5) * step + 0.37)
        .collect();
    let (a, b) = (
        sides(font, left, master, &all)?,
        sides(font, right, master, &all)?,
    );
    let closest = a
        .right
        .iter()
        .zip(&b.left)
        .filter_map(|(x, y)| Some((*x)? + (*y)?))
        .fold(f64::INFINITY, f64::min);
    Some((mean, closest))
}

/// A kerning value for each (left, right) pair of glyph names, or `None` where the pair
/// looks fine as it is.
pub fn kerning(font: &Font, master_id: &str, pairs: &[(String, String)]) -> Vec<Option<f64>> {
    let Some(master) = font.masters.iter().find(|m| m.id == master_id) else {
        return vec![None; pairs.len()];
    };
    // A pair would break the even widths a monospaced font is set on.
    if monospaced(font, master) {
        return vec![None; pairs.len()];
    }
    let upm = f64::from(font.info.units_per_em);
    let reference = |name: &str| {
        let glyph = font.glyph(name)?;
        gap(font, master, glyph, glyph)
    };
    let lower: Vec<(f64, f64)> = LOWER.iter().filter_map(|n| reference(n)).collect();
    let upper_refs: Vec<(f64, f64)> = UPPER.iter().filter_map(|n| reference(n)).collect();
    pairs
        .iter()
        .map(|(left, right)| {
            let (left, right) = (font.glyph(left)?, font.glyph(right)?);
            // The pair is compared with the references of the cases it has.
            let cases = [upper(left), upper(right)];
            let mut refs: Vec<(f64, f64)> = Vec::new();
            if cases.contains(&Some(true)) {
                refs.extend(&upper_refs);
            }
            if cases.contains(&Some(false)) || refs.is_empty() {
                refs.extend(&lower);
            }
            if refs.is_empty() {
                return None;
            }
            let n = refs.len() as f64;
            let target = refs.iter().map(|r| r.0).sum::<f64>() / n;
            // Never closer than this, however open the pair looks.
            let floor = refs.iter().map(|r| r.1).sum::<f64>() / n * 0.4;
            let (mean, closest) = gap(font, master, left, right)?;
            let value = ((target - mean) * STRENGTH)
                .max(floor - closest)
                .max(-upm * 0.12);
            let value = (value / 5.0).round() * 5.0;
            (value <= -upm * 0.02).then_some(value)
        })
        .collect()
}

/// The master's pairs with the taken suggestions added. A pair that has a value by
/// now keeps it.
pub fn apply_kerning(existing: &[KernPair], taken: &[KernPair]) -> Vec<KernPair> {
    taken.iter().fold(existing.to_vec(), |pairs, p| {
        if pairs.iter().any(|q| q.left == p.left && q.right == p.right) {
            pairs
        } else {
            crate::kerning::with_pair(&pairs, &p.left, &p.right, p.value)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    fn master() -> String {
        sample_font().masters[0].id.clone()
    }

    #[test]
    fn a_letter_spaced_far_off_is_brought_back() {
        let font = sample_font();
        let m = master();
        let mut far = font.clone();
        let layer = with_metric(&font, "I", &m, MetricEdit::Lsb(300.0)).unwrap();
        *far.glyph_mut("I").unwrap().layer_mut(&m).unwrap() = layer;
        let found = spacing(&far, &m).list;
        let i = found
            .iter()
            .find(|s| s.name == "I")
            .expect("I is suggested");
        // I is a plain stem, like the sides of H.
        let h = sidebearings(&far, far.glyph("H").unwrap().layer(&m).unwrap()).unwrap();
        assert!((i.new_lsb - h.0).abs() < 1.0, "{i:?} against H {h:?}");
        assert!((i.new_rsb - h.1).abs() < 1.0, "{i:?} against H {h:?}");
        assert!(found
            .iter()
            .all(|s| !["n", "o", "H", "O"].contains(&s.name.as_str())));

        let next = apply_spacing(&far, &m, std::slice::from_ref(i)).unwrap();
        let now = sidebearings(&next, next.glyph("I").unwrap().layer(&m).unwrap()).unwrap();
        assert!((now.0 - i.new_lsb).abs() < 0.01 && (now.1 - i.new_rsb).abs() < 0.01);
    }

    #[test]
    fn a_letter_with_a_metrics_key_is_left_to_it() {
        let m = master();
        let mut font = sample_font();
        let layer = font.glyph_mut("I").unwrap().layer_mut(&m).unwrap();
        layer.metrics_keys.left = Some("=H".into());
        assert!(spacing(&font, &m).list.iter().all(|s| s.name != "I"));
    }

    #[test]
    fn a_monospaced_font_is_left_alone() {
        let m = master();
        let pair = [("T".to_string(), "o".to_string())];
        let mut even = sample_font();
        for layer in even.glyphs.iter_mut().flat_map(|g| &mut g.layers) {
            layer.width = 700.0;
        }
        let report = spacing(&even, &m);
        assert!(report.monospaced && report.list.is_empty(), "{report:?}");
        assert_eq!(kerning(&even, &m, &pair), [None]);

        // Marked as fixed pitch, whatever the widths.
        let mut marked = sample_font();
        marked
            .info
            .custom_parameters
            .push(crate::model::CustomParameter {
                name: "isFixedPitch".into(),
                value: "1".into(),
                disabled: false,
            });
        assert!(spacing(&marked, &m).monospaced);
        assert_eq!(kerning(&marked, &m, &pair), [None]);
    }

    #[test]
    fn n_and_o_of_one_width_dont_make_a_font_monospaced() {
        let m = master();
        let mut font = sample_font();
        font.glyphs
            .retain(|g| !["H", "O"].contains(&g.name.as_str()));
        for name in ["n", "o"] {
            font.glyph_mut(name).unwrap().layer_mut(&m).unwrap().width = 600.0;
        }
        let report = spacing(&font, &m);
        assert!(!report.monospaced && report.no_capitals, "{report:?}");
    }

    #[test]
    fn a_wide_ligature_leaves_a_monospaced_font_monospaced() {
        let m = master();
        let mut font = sample_font();
        for layer in font.glyphs.iter_mut().flat_map(|g| &mut g.layers) {
            layer.width = 600.0;
        }
        for name in ["f_f.liga", "f_i", "ffi.liga"] {
            let mut liga = font.glyph("I").unwrap().clone();
            liga.name = name.into();
            liga.unicodes.clear();
            liga.layers.iter_mut().for_each(|l| l.width = 1200.0);
            font.glyphs.push(liga);
        }
        assert!(spacing(&font, &m).monospaced);
    }

    #[test]
    fn small_capitals_and_superscripts_are_not_spaced() {
        let m = master();
        let mut font = sample_font();
        let base = font.glyph("I").unwrap().clone();
        let forms = ["a.sc", "a.sups", "h.smcp", "asuperior", "ordfeminine"];
        for name in forms {
            let mut glyph = base.clone();
            glyph.name = name.into();
            glyph.unicodes = (name == "ordfeminine")
                .then_some(crate::model::Codepoint(0xAA))
                .into_iter()
                .collect();
            font.glyphs.push(glyph);
        }
        let report = spacing(&font, &m);
        assert!(
            report
                .list
                .iter()
                .all(|s| !forms.contains(&s.name.as_str())),
            "{report:?}"
        );
    }

    #[test]
    fn missing_reference_letters_are_reported() {
        let m = master();
        let mut font = sample_font();
        font.glyphs
            .retain(|g| !["n", "o"].contains(&g.name.as_str()));
        let report = spacing(&font, &m);
        assert!(report.no_small && !report.no_capitals, "{report:?}");
    }

    #[test]
    fn open_pairs_are_tightened_and_even_ones_left() {
        let font = sample_font();
        let pairs = [("T", "o"), ("L", "T"), ("H", "H"), ("n", "n"), ("H", "I")]
            .map(|(l, r)| (l.to_string(), r.to_string()));
        let found = kerning(&font, &master(), &pairs);
        assert!(found[0].is_some_and(|v| v < -30.0), "{found:?}");
        assert!(found[1].is_some_and(|v| v < -30.0), "{found:?}");
        assert_eq!(&found[2..], &[None, None, None], "{found:?}");
    }

    #[test]
    fn taking_a_suggestion_keeps_a_value_set_meanwhile() {
        let pair = |value| KernPair {
            left: "T".into(),
            right: "o".into(),
            value,
        };
        assert_eq!(apply_kerning(&[pair(-20.0)], &[pair(-60.0)]), [pair(-20.0)]);
        assert_eq!(apply_kerning(&[], &[pair(-60.0)]), [pair(-60.0)]);
    }
}
