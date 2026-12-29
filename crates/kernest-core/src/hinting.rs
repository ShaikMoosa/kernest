//! Hinting controls: alignment zones, stems, manual glyph hints and the
//! automatic PostScript stem generator.
//!
//! Each setter returns an edited copy of the font; the caller stores it through
//! `History::apply_font` (or `History::apply` for a layer) so it can be undone.

use crate::geometry::{for_each_path, segments};
use crate::model::{Font, Hint, Layer, NodeKind, PsHinting, Stem, Zone, IDENTITY};

type R<T> = Result<T, String>;

/// A layer's manual hints as they stand on its outline: a linked hint takes its
/// numbers from its nodes. With "Get Hints From Master", the named master's linked
/// hints are placed on this layer's nodes instead of the layer's own.
pub fn manual_hints(font: &Font, glyph: &str, layer: &Layer) -> Vec<Hint> {
    let main = crate::ttparams::main_master(font).filter(|m| m.id != layer.master_id);
    let theirs: Vec<Hint> = main
        .and_then(|m| {
            font.glyphs
                .iter()
                .find(|g| g.name == glyph)
                .and_then(|g| g.layer(&m.id))
        })
        .map(|source| {
            source
                .hints
                .iter()
                .filter_map(|h| {
                    let (position, width) = h.from_nodes(layer)?;
                    Some(Hint {
                        position,
                        width,
                        ..*h
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    if !theirs.is_empty() {
        return theirs;
    }
    layer
        .hints
        .iter()
        .map(|h| {
            let (position, width) = h.from_nodes(layer).unwrap_or((h.position, h.width));
            Hint {
                position,
                width,
                ..*h
            }
        })
        .collect()
}

/// [`manual_hints`] as plain numbers, for an outline that is about to be changed:
/// the changes renumber the nodes the hints were linked to.
pub fn settled_hints(font: &Font, glyph: &str, layer: &Layer) -> Vec<Hint> {
    let mut hints = manual_hints(font, glyph, layer);
    hints.iter_mut().for_each(Hint::unlink);
    hints
}

/// The blue values of the master the "Family Alignment Zones" parameter names (by
/// name or id): the family's common zones.
pub fn family_blues(
    font: &Font,
    params: &[crate::model::CustomParameter],
) -> Option<(Vec<f64>, Vec<f64>)> {
    let name = crate::ttparams::value(params, &["Family Alignment Zones"])?;
    let master = font
        .masters
        .iter()
        .find(|m| m.id == name || m.name == name)?;
    Some(blues_from_zones(&master.alignment_zones))
}

/// Replaces a master's alignment zones.
pub fn set_alignment_zones(font: &Font, master_id: &str, zones: Vec<Zone>) -> R<Font> {
    for z in &zones {
        if !z.position.is_finite() || !z.size.is_finite() {
            return Err("Zone positions and sizes must be numbers.".into());
        }
        if z.size == 0.0 {
            return Err("A zone needs a size other than 0.".into());
        }
    }
    let mut f = font.clone();
    let m = f
        .masters
        .iter_mut()
        .find(|m| m.id == master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
    m.alignment_zones = zones;
    Ok(f)
}

/// Replaces a master's standard stems.
pub fn set_stems(font: &Font, master_id: &str, stems: Vec<Stem>) -> R<Font> {
    for s in &stems {
        if s.name.trim().is_empty() {
            return Err("Every stem needs a name.".into());
        }
        if !s.value.is_finite() || s.value <= 0.0 {
            return Err("Stem widths must be greater than 0.".into());
        }
    }
    let mut f = font.clone();
    let m = f
        .masters
        .iter_mut()
        .find(|m| m.id == master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
    m.stems = stems;
    Ok(f)
}

/// Replaces one layer's manual hints. `key` is the master id or a layer id.
pub fn set_glyph_hints(font: &Font, glyph: &str, key: &str, hints: Vec<Hint>) -> R<Font> {
    let mut hints = hints;
    for h in &hints {
        if !h.position.is_finite() || !h.width.is_finite() || h.width < 0.0 {
            return Err("Hint positions must be numbers and widths 0 or more.".into());
        }
    }
    let mut f = font.clone();
    let layer = f
        .glyph_mut(glyph)
        .and_then(|g| g.layer_mut(key))
        .ok_or_else(|| format!("No layer \"{key}\" for glyph \"{glyph}\""))?;
    for h in &mut hints {
        // Numbers that don't match the linked nodes were typed by hand.
        let linked = h.from_nodes(layer).is_some_and(|(position, width)| {
            (position - h.position).abs() < EDGE_EPS && (width - h.width).abs() < EDGE_EPS
        });
        if !linked {
            h.unlink();
        }
    }
    layer.hints = hints;
    Ok(f)
}

/// Sets the TTFAutohint control instructions (empty clears them).
pub fn set_control_instructions(font: &Font, text: String) -> R<Font> {
    let mut f = font.clone();
    f.info.control_instructions = text.trim_end().to_string();
    Ok(f)
}

/// Sets or clears the PostScript blue zone controls (`None` restores defaults).
pub fn set_ps_hinting(font: &Font, ps: Option<PsHinting>) -> R<Font> {
    if let Some(p) = &ps {
        if !p.blue_scale.is_finite() || p.blue_scale <= 0.0 {
            return Err("Blue scale must be greater than 0.".into());
        }
        if !p.blue_shift.is_finite() || p.blue_shift < 0.0 {
            return Err("Blue shift must be 0 or more.".into());
        }
        if !p.blue_fuzz.is_finite() || p.blue_fuzz < 0.0 {
            return Err("Blue fuzz must be 0 or more.".into());
        }
        for (name, list, max) in [
            ("Family blues", &p.family_blues, 14),
            ("Family other blues", &p.family_other_blues, 10),
        ] {
            if list.len() % 2 != 0 {
                return Err(format!(
                    "{name} needs pairs of numbers: each zone's bottom and top."
                ));
            }
            if list.len() > max {
                return Err(format!("{name} can hold at most {} zones.", max / 2));
            }
            if list.iter().any(|v| !v.is_finite()) || list.windows(2).any(|w| w[1] < w[0]) {
                return Err(format!("{name} must be numbers in rising order."));
            }
        }
        for (name, list) in [
            ("Stem snap H", &p.stem_snap_h),
            ("Stem snap V", &p.stem_snap_v),
        ] {
            if list.len() > 12 {
                return Err(format!("{name} can hold at most 12 widths."));
            }
            if list.iter().any(|v| !v.is_finite() || *v <= 0.0) {
                return Err(format!("{name} widths must be greater than 0."));
            }
        }
    }
    let mut f = font.clone();
    f.info.ps_hinting = ps.filter(|p| *p != PsHinting::default());
    Ok(f)
}

/// Pixel-per-em sizes and ranges such as "8-12, 15" (ttfautohint's `-X` syntax).
pub fn parse_ppem_ranges(text: &str) -> R<Vec<(u16, u16)>> {
    let mut out = Vec::new();
    for part in text.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        let num = |s: &str| {
            s.trim()
                .parse::<u16>()
                .map_err(|_| format!("\"{part}\" isn't a size or a range of sizes, such as 8-12."))
        };
        let (a, b) = match part.split_once('-') {
            Some((a, b)) => (num(a)?, num(b)?),
            None => {
                let n = num(part)?;
                (n, n)
            }
        };
        if a > b {
            return Err(format!(
                "\"{part}\" runs backwards; write the smaller size first."
            ));
        }
        out.push((a, b));
    }
    Ok(out)
}

/// Checks a gasp table: sizes rising, the last range at 65535, flags 0–15.
pub fn check_gasp(gasp: &[crate::GaspRange]) -> R<()> {
    if gasp.is_empty() {
        return Ok(());
    }
    if gasp.windows(2).any(|w| w[1].max_ppem <= w[0].max_ppem) {
        return Err("gasp ranges must go up in size, each larger than the one before.".into());
    }
    if gasp.last().is_some_and(|r| r.max_ppem != 0xFFFF) {
        return Err("The last gasp range must end at 65535, so it covers every size.".into());
    }
    if gasp.iter().any(|r| r.flags > 15) {
        return Err("gasp flags go from 0 to 15.".into());
    }
    Ok(())
}

/// The bytes of a version 1 gasp table.
pub fn gasp_table(gasp: &[crate::GaspRange]) -> Vec<u8> {
    let mut out = Vec::with_capacity(4 + gasp.len() * 4);
    out.extend_from_slice(&1u16.to_be_bytes());
    out.extend_from_slice(&(gasp.len() as u16).to_be_bytes());
    for r in gasp {
        out.extend_from_slice(&r.max_ppem.to_be_bytes());
        out.extend_from_slice(&r.flags.to_be_bytes());
    }
    out
}

/// BlueValues and OtherBlues from alignment zones, the way Glyphs splits them:
/// the baseline zone and every top zone go to BlueValues, bottom zones below the
/// baseline to OtherBlues. Zero-size zones are left out and duplicates merged.
pub fn blues_from_zones(zones: &[Zone]) -> (Vec<f64>, Vec<f64>) {
    let mut seen: Vec<(f64, f64)> = zones
        .iter()
        .filter(|z| z.size != 0.0)
        .map(|z| (z.position, z.size))
        .collect();
    seen.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    seen.dedup();
    let (mut blue, mut other) = (Vec::new(), Vec::new());
    for (pos, size) in seen {
        let list = if pos == 0.0 || size >= 0.0 {
            &mut blue
        } else {
            &mut other
        };
        let (a, b) = if size >= 0.0 {
            (pos, pos + size)
        } else {
            (pos + size, pos)
        };
        list.push(a);
        list.push(b);
    }
    (blue, other)
}

/// Alignment zones from blue value pairs (the inverse of [`blues_from_zones`]),
/// ordered from the top down as Glyphs lists them.
pub fn zones_from_blues(blue: &[f64], other: &[f64]) -> Vec<Zone> {
    let mut zones = Vec::new();
    for pair in blue.as_chunks::<2>().0 {
        let (y1, y2) = (pair[0], pair[1]);
        if y2 == 0.0 {
            zones.push(Zone {
                position: 0.0,
                size: -(y2 - y1),
            });
        } else {
            zones.push(Zone {
                position: y1,
                size: y2 - y1,
            });
        }
    }
    for pair in other.as_chunks::<2>().0 {
        zones.push(Zone {
            position: pair[1],
            size: pair[0] - pair[1],
        });
    }
    zones.sort_by(|a, b| b.position.total_cmp(&a.position));
    zones
}

/// The StemSnapH or StemSnapV list for a master's stems: widths in ascending
/// order, without duplicates, at most 12 (the CFF limit).
pub fn stem_snaps(stems: &[Stem], horizontal: bool) -> Vec<f64> {
    let mut v: Vec<f64> = stems
        .iter()
        .filter(|s| s.horizontal == horizontal)
        .map(|s| s.value)
        .collect();
    v.sort_by(|a, b| a.total_cmp(b));
    v.dedup();
    v.truncate(12);
    v
}

/// Two edges count as the same hint edge when they are this close (font units).
const EDGE_EPS: f64 = 0.01;

/// Automatic stem hints for a layer: pairs of parallel straight edges (or curve
/// extremes with a horizontal/vertical tangent) whose distance matches one of
/// the master's stem widths. Candidates closest to a stem width win; hints on
/// the same axis never overlap. Components are resolved first.
pub fn auto_stems(font: &Font, layer: &Layer, horizontal: &[f64], vertical: &[f64]) -> Vec<Hint> {
    auto_stems_near(font, layer, horizontal, vertical, (0.0, 0.0))
}

/// `auto_stems`, also taking widths up to a tolerance (a fraction, such as 0.1;
/// horizontal, vertical) away from the stem widths. Used with stems measured from
/// the outlines, which are typical widths rather than exact ones (SMO-71).
pub fn auto_stems_near(
    font: &Font,
    layer: &Layer,
    horizontal: &[f64],
    vertical: &[f64],
    tolerance: (f64, f64),
) -> Vec<Hint> {
    let mut h_edges: Vec<f64> = Vec::new();
    let mut v_edges: Vec<f64> = Vec::new();
    for_each_path(font, layer, &IDENTITY, 0, &mut |path, t| {
        // Only axis-aligned transforms keep edges axis-aligned.
        if t[1].abs() > 1e-9 || t[2].abs() > 1e-9 {
            return;
        }
        let tx = |x: f64, y: f64| (t[0] * x + t[4], t[3] * y + t[5]);
        let mut in_flat: Vec<bool> = vec![false; path.nodes.len()];
        let mut out_flat: Vec<bool> = vec![false; path.nodes.len()];
        let mut in_vert: Vec<bool> = vec![false; path.nodes.len()];
        let mut out_vert: Vec<bool> = vec![false; path.nodes.len()];
        let index = |n: &crate::model::Node| {
            path.nodes
                .iter()
                .position(|m| m.x == n.x && m.y == n.y && m.kind == n.kind)
        };
        for (start, offs, end) in segments(path) {
            let (sx, sy) = tx(start.x, start.y);
            let (ex, ey) = tx(end.x, end.y);
            if offs.is_empty() {
                if (sy - ey).abs() < EDGE_EPS {
                    h_edges.push(sy);
                }
                if (sx - ex).abs() < EDGE_EPS {
                    v_edges.push(sx);
                }
                continue;
            }
            // A curve extreme: both handles at the node run along the axis.
            let first = tx(offs[0].x, offs[0].y);
            let last = tx(offs[offs.len() - 1].x, offs[offs.len() - 1].y);
            if let (Some(i), Some(j)) = (index(&start), index(&end)) {
                if (first.1 - sy).abs() < EDGE_EPS {
                    out_flat[i] = true;
                }
                if (last.1 - ey).abs() < EDGE_EPS {
                    in_flat[j] = true;
                }
                if (first.0 - sx).abs() < EDGE_EPS {
                    out_vert[i] = true;
                }
                if (last.0 - ex).abs() < EDGE_EPS {
                    in_vert[j] = true;
                }
            }
        }
        for (i, node) in path.nodes.iter().enumerate() {
            if !node.on_curve() || node.kind == NodeKind::Line {
                continue;
            }
            let (x, y) = tx(node.x, node.y);
            if in_flat[i] && out_flat[i] {
                h_edges.push(y);
            }
            if in_vert[i] && out_vert[i] {
                v_edges.push(x);
            }
        }
    });
    let mut hints = pick_stems(&h_edges, horizontal, true, tolerance.0);
    hints.extend(pick_stems(&v_edges, vertical, false, tolerance.1));
    hints
}

/// Deduplicates edges, then greedily pairs them into non-overlapping stems,
/// preferring widths closest to one of `values`.
fn pick_stems(edges: &[f64], values: &[f64], horizontal: bool, tolerance: f64) -> Vec<Hint> {
    if values.is_empty() || edges.len() < 2 {
        return Vec::new();
    }
    let mut sorted = edges.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mut uniq: Vec<f64> = Vec::new();
    for e in sorted {
        if uniq.last().is_none_or(|last| (e - last).abs() >= EDGE_EPS) {
            uniq.push(e);
        }
    }
    let (min, max) = (
        values.iter().copied().fold(f64::INFINITY, f64::min),
        values.iter().copied().fold(f64::NEG_INFINITY, f64::max),
    );
    let mut candidates: Vec<(f64, Hint)> = Vec::new();
    for (i, &a) in uniq.iter().enumerate() {
        for &b in &uniq[i + 1..] {
            let width = b - a;
            if width < min * (1.0 - tolerance) - EDGE_EPS
                || width > max * (1.0 + tolerance) + EDGE_EPS
            {
                continue;
            }
            let score = values
                .iter()
                .map(|v| (width - v).abs())
                .fold(f64::INFINITY, f64::min);
            candidates.push((
                score,
                Hint {
                    horizontal,
                    position: a,
                    width,
                    ..Hint::default()
                },
            ));
        }
    }
    candidates.sort_by(|a, b| {
        a.0.total_cmp(&b.0)
            .then(a.1.position.total_cmp(&b.1.position))
    });
    let mut picked: Vec<Hint> = Vec::new();
    for (_, hint) in candidates {
        let end = hint.position + hint.width;
        let overlaps = picked.iter().any(|p| {
            hint.position < p.position + p.width - EDGE_EPS && p.position < end - EDGE_EPS
        });
        if !overlaps {
            picked.push(hint);
        }
    }
    picked.sort_by(|a, b| a.position.total_cmp(&b.position));
    picked
}

/// Glyphs whose straight or round stems show the font's typical vertical stem, and
/// where (as a fraction of the glyph's height) a horizontal line crosses them.
const VERTICAL_REFERENCES: [(&str, f64); 6] = [
    ("I", 0.25),
    ("l", 0.25),
    ("H", 0.25),
    ("n", 0.25),
    ("o", 0.5),
    ("O", 0.5),
];

/// Glyphs whose bars and bowls show the typical horizontal stem, and where (as a
/// fraction of the glyph's width) a vertical line crosses them.
const HORIZONTAL_REFERENCES: [(&str, f64); 5] =
    [("H", 0.5), ("E", 0.5), ("e", 0.5), ("o", 0.5), ("O", 0.5)];

/// The ink runs (their lengths) where a line crosses the layer's outline: a
/// horizontal line at height `at` when `across_x`, else a vertical line at `at`.
fn ink_runs(font: &Font, layer: &Layer, across_x: bool, at: f64) -> Vec<f64> {
    const FAR: f64 = 1.0e6;
    let (p0, p1) = if across_x {
        ((-FAR, at), (FAR, at))
    } else {
        ((at, -FAR), (at, FAR))
    };
    let m = crate::measure::measure(font, layer, p0, p1);
    m.hits
        .as_chunks::<2>()
        .0
        .iter()
        .map(|[a, b]| (b.t - a.t) * m.length)
        .collect()
}

/// Where a line crosses the glyph, `frac` of the way across its bounds.
fn scan_at(font: &Font, layer: &Layer, across_x: bool, frac: f64) -> Option<f64> {
    let b = crate::geometry::bounds(font, layer)?;
    Some(if across_x {
        b.min_y + (b.max_y - b.min_y) * frac
    } else {
        b.min_x + (b.max_x - b.min_x) * frac
    })
}

/// One glyph's main upright stem: the width a horizontal line crosses most often,
/// the wider one when two are as common. Reference letters are crossed where their
/// stems are, the others a quarter, half and three quarters up. Unlike
/// [`measure_stems`], it also measures glyphs that aren't exported.
pub fn upright_stem(font: &Font, name: &str, layer: &Layer) -> Option<f64> {
    let crossed = |heights: &[f64]| {
        let runs = heights
            .iter()
            .filter_map(|&frac| scan_at(font, layer, true, frac))
            .flat_map(|at| ink_runs(font, layer, true, at))
            .collect();
        ranked(runs, f64::from(font.info.units_per_em.max(1)))
            .into_iter()
            .max_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)))
            .map(|(_, width)| width)
    };
    VERTICAL_REFERENCES
        .iter()
        .find(|(n, _)| *n == name)
        .and_then(|&(_, frac)| crossed(&[frac]))
        .or_else(|| crossed(&[0.25, 0.5, 0.75]))
}

/// The most common widths among `runs` (ignoring ones too thin or too wide to be
/// stems): the commonest, and a second when it is at least half as common. Widths
/// within 8% of each other count as one.
fn dominant(runs: Vec<f64>, upm: f64) -> Vec<f64> {
    let ranked = ranked(runs, upm);
    let Some(&(top, _)) = ranked.first() else {
        return Vec::new();
    };
    let mut out: Vec<f64> = ranked
        .iter()
        .take(2)
        .filter(|(n, _)| n * 2 >= top)
        .map(|(_, w)| *w)
        .collect();
    out.sort_by(f64::total_cmp);
    out.dedup();
    out
}

/// How often each stem-like width occurs among `runs`, commonest first.
pub(crate) fn ranked(mut runs: Vec<f64>, upm: f64) -> Vec<(usize, f64)> {
    runs.retain(|w| *w >= upm * 0.005 && *w <= upm * 0.4);
    runs.sort_by(f64::total_cmp);
    let mut groups: Vec<Vec<f64>> = Vec::new();
    for w in runs {
        match groups.last_mut() {
            Some(g) if w <= g[0] * 1.08 + 1.0 => g.push(w),
            _ => groups.push(vec![w]),
        }
    }
    let mut ranked: Vec<(usize, f64)> = groups
        .iter()
        .map(|g| (g.len(), g[g.len() / 2].round()))
        .collect();
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.total_cmp(&b.1)));
    ranked
}

/// Typical stem widths measured from the outlines, for masters that set none
/// (Handbook 13.2): (horizontal, vertical). Lines are drawn through reference
/// glyphs such as I, H, n and o; a font without them (non-Latin) is measured across
/// all its glyphs instead. `layers` are the glyphs to measure, by name.
pub fn measure_stems(font: &Font, layers: &[(&str, &Layer)]) -> (Vec<f64>, Vec<f64>) {
    let upm = f64::from(font.info.units_per_em.max(1));
    let measure = |refs: &[(&str, f64)], across_x: bool| -> Vec<f64> {
        let mut runs = Vec::new();
        for &(name, frac) in refs {
            let Some((_, layer)) = layers.iter().find(|(n, _)| *n == name) else {
                continue;
            };
            if let Some(at) = scan_at(font, layer, across_x, frac) {
                runs.extend(ink_runs(font, layer, across_x, at));
            }
        }
        let found = dominant(runs, upm);
        if !found.is_empty() {
            return found;
        }
        // No reference glyphs: every glyph, a quarter, half and three quarters in.
        let mut runs = Vec::new();
        for (name, layer) in layers {
            if font.glyph(name).is_some_and(|g| !g.export) {
                continue;
            }
            for frac in [0.25, 0.5, 0.75] {
                if let Some(at) = scan_at(font, layer, across_x, frac) {
                    runs.extend(ink_runs(font, layer, across_x, at));
                }
            }
        }
        dominant(runs, upm)
    };
    // Vertical stems are crossed by horizontal lines, and the other way round.
    let vertical = measure(&VERTICAL_REFERENCES, true);
    let horizontal = measure(&HORIZONTAL_REFERENCES, false);
    (horizontal, vertical)
}

/// `measure_stems` for one master's layers.
pub fn measure_master_stems(font: &Font, master_id: &str) -> (Vec<f64>, Vec<f64>) {
    let layers: Vec<(&str, &Layer)> = font
        .glyphs
        .iter()
        .filter_map(|g| g.layer(master_id).map(|l| (g.name.as_str(), l)))
        .collect();
    measure_stems(font, &layers)
}

/// The stem hints "Autohint glyph" offers: from the master's stems, else Font Info's
/// stem snaps, else stems measured in the master's outlines, as export does.
pub fn autohint(font: &Font, layer: &Layer) -> Vec<Hint> {
    // A brace or bracket layer uses its master's stems.
    let master_id = layer.master_id.as_str();
    let master = font.masters.iter().find(|m| m.id == master_id);
    let ps = font.info.ps_hinting.as_ref();
    let measured = std::cell::OnceCell::new();
    let axis = |horizontal: bool| -> (Vec<f64>, f64) {
        let own: Vec<f64> = master
            .into_iter()
            .flat_map(|m| &m.stems)
            .filter(|s| s.horizontal == horizontal)
            .map(|s| s.value)
            .collect();
        if !own.is_empty() {
            return (own, 0.0);
        }
        let snaps = ps.map(|p| {
            if horizontal {
                &p.stem_snap_h
            } else {
                &p.stem_snap_v
            }
        });
        if let Some(s) = snaps.filter(|s| !s.is_empty()) {
            return (s.clone(), 0.0);
        }
        let (h, v) = measured.get_or_init(|| measure_master_stems(font, master_id));
        let found = if horizontal { h } else { v };
        (found.clone(), MEASURED_TOLERANCE)
    };
    let ((h, h_tolerance), (v, v_tolerance)) = (axis(true), axis(false));
    auto_stems_near(font, layer, &h, &v, (h_tolerance, v_tolerance))
}

/// How far (a fraction) a stem may differ from a measured stem width and still be
/// hinted: measured widths are typical values, not exact ones.
pub const MEASURED_TOLERANCE: f64 = 0.1;

#[cfg(test)]
mod tests {
    #[test]
    fn autohint_measures_stems_when_the_font_has_none() {
        let mut f = sample_font();
        let layer = h_layer();
        f.masters[0].stems.clear();
        // Only the H is drawn, so its bars are what gets measured.
        for g in &mut f.glyphs {
            g.layers.iter_mut().for_each(|l| l.shapes.clear());
        }
        f.glyph_mut("H").unwrap().layers = vec![layer.clone()];
        let found = autohint(&f, &layer);
        assert!(
            found.iter().any(|h| !h.horizontal && h.width == 100.0),
            "{found:?}"
        );
    }

    use super::*;
    use crate::model::{Node, Path, Shape};
    use crate::sample::sample_font;

    fn path(points: &[(f64, f64)]) -> Shape {
        Shape::Path(Path {
            name: String::new(),
            closed: true,
            nodes: points
                .iter()
                .map(|&(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
            locked: false,
            stroke: None,
            mask: false,
        })
    }

    /// SMO-497: a linked hint takes its numbers from its nodes, typed numbers part
    /// it from them, and "Get Hints From Master" places another master's hints.
    #[test]
    fn linked_hints_follow_nodes_and_come_from_the_main_master() {
        let mut f = sample_font();
        let name = f.glyphs[0].name.clone();
        let mut light = h_layer();
        let first = light.master_id.clone();
        let linked = Hint {
            position: 80.0,
            width: 100.0,
            origin: Some([0, 0]),
            target: Some([0, 1]),
            ..Hint::default()
        };
        light.hints = vec![linked];
        let mut bold = h_layer();
        bold.master_id = "bold".into();
        if let Shape::Path(p) = &mut bold.shapes[0] {
            p.nodes[1].x = 230.0;
        }
        assert_eq!(linked.from_nodes(&bold), Some((80.0, 150.0)));
        f.glyphs[0].layers = vec![light.clone(), bold.clone()];
        let mut master = f.masters[0].clone();
        master.id = "bold".into();
        master.name = "Bold".into();
        f.masters.push(master);

        // Without the parameter, the bold layer has no manual hints of its own.
        assert!(manual_hints(&f, &name, &bold).is_empty());
        f.info
            .custom_parameters
            .push(crate::model::CustomParameter {
                name: "Get Hints From Master".into(),
                value: first.clone(),
                disabled: false,
            });
        let got = manual_hints(&f, &name, &bold);
        assert_eq!((got[0].position, got[0].width), (80.0, 150.0));

        // Numbers that no longer match the nodes unlink the hint.
        let typed = Hint {
            width: 90.0,
            ..linked
        };
        let out = set_glyph_hints(&f, &name, &first, vec![typed]).unwrap();
        assert_eq!(out.glyphs[0].layers[0].hints[0].origin, None);
    }

    #[test]
    fn family_alignment_zones_name_a_master() {
        let mut f = sample_font();
        f.masters[0].alignment_zones = vec![Zone {
            position: 700.0,
            size: 10.0,
        }];
        let param = |value: &str| {
            vec![crate::model::CustomParameter {
                name: "Family Alignment Zones".into(),
                value: value.into(),
                disabled: false,
            }]
        };
        let name = f.masters[0].name.clone();
        let (blue, _) = family_blues(&f, &param(&name)).unwrap();
        assert_eq!(blue, vec![700.0, 710.0]);
        assert!(family_blues(&f, &param("No such master")).is_none());
    }

    /// An H: two 100-wide bars and a 50-tall crossbar between y 330 and 380.
    fn h_layer() -> Layer {
        let mut l = sample_font().glyphs[0].layers[0].clone();
        l.shapes = vec![path(&[
            (80.0, 0.0),
            (180.0, 0.0),
            (180.0, 330.0),
            (420.0, 330.0),
            (420.0, 0.0),
            (520.0, 0.0),
            (520.0, 700.0),
            (420.0, 700.0),
            (420.0, 380.0),
            (180.0, 380.0),
            (180.0, 700.0),
            (80.0, 700.0),
        ])];
        l
    }

    /// An O: two contours of four curve nodes with axis-aligned handles,
    /// stroke 100, outer extremes at x 80/520 and y -10/710.
    fn o_layer() -> Layer {
        let contour = |rx: f64, ry: f64, cy: f64, k: f64| {
            // bottom, right, top, left; handles run along the tangent.
            let nodes = vec![
                Node::new(300.0, cy - ry, NodeKind::Curve),
                Node::new(300.0 + k * rx, cy - ry, NodeKind::OffCurve),
                Node::new(300.0 + rx, cy - k * ry, NodeKind::OffCurve),
                Node::new(300.0 + rx, cy, NodeKind::Curve),
                Node::new(300.0 + rx, cy + k * ry, NodeKind::OffCurve),
                Node::new(300.0 + k * rx, cy + ry, NodeKind::OffCurve),
                Node::new(300.0, cy + ry, NodeKind::Curve),
                Node::new(300.0 - k * rx, cy + ry, NodeKind::OffCurve),
                Node::new(300.0 - rx, cy + k * ry, NodeKind::OffCurve),
                Node::new(300.0 - rx, cy, NodeKind::Curve),
                Node::new(300.0 - rx, cy - k * ry, NodeKind::OffCurve),
                Node::new(300.0 - k * rx, cy - ry, NodeKind::OffCurve),
            ];
            Shape::Path(Path {
                name: String::new(),
                closed: true,
                nodes,
                locked: false,
                stroke: None,
                mask: false,
            })
        };
        let mut l = sample_font().glyphs[0].layers[0].clone();
        l.shapes = vec![
            contour(220.0, 360.0, 350.0, 0.55),
            contour(120.0, 260.0, 350.0, 0.55),
        ];
        l
    }

    #[test]
    fn zones_split_into_blues_like_glyphs() {
        let zones = vec![
            Zone {
                position: 800.0,
                size: 10.0,
            },
            Zone {
                position: 0.0,
                size: -10.0,
            },
            Zone {
                position: -200.0,
                size: -10.0,
            },
            Zone {
                position: 500.0,
                size: 10.0,
            },
            Zone {
                position: 500.0,
                size: 10.0,
            },
            Zone {
                position: 700.0,
                size: 0.0,
            },
        ];
        let (blue, other) = blues_from_zones(&zones);
        assert_eq!(blue, [-10.0, 0.0, 500.0, 510.0, 800.0, 810.0]);
        assert_eq!(other, [-210.0, -200.0]);
        let back = zones_from_blues(&blue, &other);
        assert_eq!(
            back[0],
            Zone {
                position: 800.0,
                size: 10.0
            }
        );
        assert!(back.contains(&Zone {
            position: 0.0,
            size: -10.0
        }));
        assert!(back.contains(&Zone {
            position: -200.0,
            size: -10.0
        }));
        assert_eq!(back.len(), 4);
    }

    #[test]
    fn stem_snaps_sort_dedup_and_cap() {
        let stem = |name: &str, horizontal: bool, value: f64| Stem {
            name: name.into(),
            horizontal,
            value,
        };
        let stems = vec![
            stem("a", true, 100.0),
            stem("b", true, 50.0),
            stem("c", true, 100.0),
            stem("d", false, 90.0),
        ];
        assert_eq!(stem_snaps(&stems, true), [50.0, 100.0]);
        assert_eq!(stem_snaps(&stems, false), [90.0]);
        let many: Vec<Stem> = (0..15)
            .map(|i| stem(&format!("s{i}"), true, f64::from(i) + 1.0))
            .collect();
        assert_eq!(stem_snaps(&many, true).len(), 12);
    }

    #[test]
    fn upright_stem_takes_the_wider_of_two_and_measures_unexported_glyphs() {
        let mut f = crate::sample::sample_font();
        let mut layer = f.glyph("H").unwrap().layer("m01").unwrap().clone();
        // A thin upright beside a thick one.
        let box_at = |x0: f64, x1: f64| {
            Shape::Path(crate::model::Path {
                name: String::new(),
                closed: true,
                locked: false,
                stroke: None,
                mask: false,
                nodes: [(x0, 0.0), (x1, 0.0), (x1, 700.0), (x0, 700.0)]
                    .into_iter()
                    .map(|(x, y)| crate::model::Node::new(x, y, crate::model::NodeKind::Line))
                    .collect(),
            })
        };
        layer.shapes = vec![box_at(0.0, 40.0), box_at(300.0, 390.0)];
        for name in ["H", "part"] {
            assert_eq!(upright_stem(&f, name, &layer), Some(90.0), "{name}");
        }
        f.glyph_mut("H").unwrap().export = false;
        assert_eq!(upright_stem(&f, "H", &layer), Some(90.0));
    }

    #[test]
    fn auto_stems_match_an_h() {
        let f = sample_font();
        let hints = auto_stems(&f, &h_layer(), &[50.0], &[100.0]);
        let h: Vec<&Hint> = hints.iter().filter(|h| h.horizontal).collect();
        let v: Vec<&Hint> = hints.iter().filter(|h| !h.horizontal).collect();
        assert_eq!(h.len(), 1, "the crossbar is the only horizontal stem");
        assert_eq!((h[0].position, h[0].width), (330.0, 50.0));
        assert_eq!(v.len(), 2);
        assert_eq!((v[0].position, v[0].width), (80.0, 100.0));
        assert_eq!((v[1].position, v[1].width), (420.0, 100.0));
    }

    #[test]
    fn auto_stems_match_an_o() {
        let f = sample_font();
        let hints = auto_stems(&f, &o_layer(), &[100.0], &[100.0]);
        let h: Vec<&Hint> = hints.iter().filter(|h| h.horizontal).collect();
        let v: Vec<&Hint> = hints.iter().filter(|h| !h.horizontal).collect();
        assert_eq!(h.len(), 2, "top and bottom of the ring");
        assert_eq!((h[0].position, h[0].width), (-10.0, 100.0));
        assert_eq!((h[1].position, h[1].width), (610.0, 100.0));
        assert_eq!(v.len(), 2, "left and right of the ring");
        assert_eq!((v[0].position, v[0].width), (80.0, 100.0));
        assert_eq!((v[1].position, v[1].width), (420.0, 100.0));
    }

    #[test]
    fn no_stems_means_no_auto_hints() {
        let f = sample_font();
        assert!(auto_stems(&f, &h_layer(), &[], &[]).is_empty());
    }

    #[test]
    fn setters_validate_and_round_trip() {
        let f = sample_font();
        let id = f.masters[0].id.clone();
        assert!(set_alignment_zones(
            &f,
            &id,
            vec![Zone {
                position: 0.0,
                size: 0.0
            }]
        )
        .is_err());
        let zones = vec![Zone {
            position: 700.0,
            size: 10.0,
        }];
        let f = set_alignment_zones(&f, &id, zones.clone()).unwrap();
        assert_eq!(f.masters[0].alignment_zones, zones);
        assert!(set_stems(
            &f,
            &id,
            vec![Stem {
                name: " ".into(),
                horizontal: true,
                value: 80.0
            }]
        )
        .is_err());
        assert!(set_stems(
            &f,
            &id,
            vec![Stem {
                name: "h".into(),
                horizontal: true,
                value: 0.0
            }]
        )
        .is_err());
        let stems = vec![Stem {
            name: "h0".into(),
            horizontal: true,
            value: 80.0,
        }];
        let f = set_stems(&f, &id, stems.clone()).unwrap();
        assert_eq!(f.masters[0].stems, stems);
        let g = f.glyphs[0].name.clone();
        let hints = vec![Hint {
            horizontal: true,
            position: 0.0,
            width: 0.0,
            ghost_top: false,
            ..Default::default()
        }];
        let f = set_glyph_hints(&f, &g, &id, hints.clone()).unwrap();
        assert_eq!(f.glyphs[0].layers[0].hints, hints);
        assert!(set_glyph_hints(
            &f,
            &g,
            &id,
            vec![Hint {
                horizontal: true,
                position: 0.0,
                width: -1.0,
                ghost_top: false,
                ..Default::default()
            }]
        )
        .is_err());
        let f = set_control_instructions(&f, "H 10\n".into()).unwrap();
        assert_eq!(f.info.control_instructions, "H 10");
        assert!(set_ps_hinting(
            &f,
            Some(PsHinting {
                blue_scale: 0.0,
                ..Default::default()
            })
        )
        .is_err());
        let f = set_ps_hinting(&f, Some(PsHinting::default())).unwrap();
        assert_eq!(f.info.ps_hinting, None, "defaults are stored as None");
    }

    #[test]
    fn stems_are_measured_from_reference_glyphs() {
        // H: bars 100 wide, a 50-tall crossbar. O: a 100-wide ring.
        let f = sample_font();
        let (h, o) = (h_layer(), o_layer());
        let (horizontal, vertical) = measure_stems(&f, &[("H", &h), ("O", &o)]);
        assert_eq!(vertical, [100.0]);
        // The O's ring and the H's crossbar are both common enough to keep.
        assert_eq!(horizontal, [50.0, 100.0]);
        // Without reference glyphs (as in a non-Latin font), every glyph is measured.
        let (horizontal, vertical) = measure_stems(&f, &[("uni0628", &h), ("uni0629", &o)]);
        assert_eq!(vertical, [100.0]);
        assert!(horizontal.contains(&50.0), "{horizontal:?}");
        // Nothing to measure: no stems.
        assert_eq!(measure_stems(&f, &[]), (vec![], vec![]));
    }

    #[test]
    fn measured_stems_hint_near_widths() {
        // A 104-wide O ring: no hints at exactly 100, hints within 10% of it.
        let f = sample_font();
        let mut o = o_layer();
        o.shapes.truncate(1);
        o.shapes.push(o_layer().shapes[1].clone());
        if let Shape::Path(p) = &mut o.shapes[1] {
            for n in &mut p.nodes {
                n.x = 300.0 + (n.x - 300.0) * 116.0 / 120.0;
            }
        }
        assert!(auto_stems(&f, &o, &[], &[100.0]).is_empty());
        let near = auto_stems_near(&f, &o, &[], &[100.0], (0.0, 0.1));
        let widths: Vec<f64> = near.iter().map(|h| h.width).collect();
        assert_eq!(widths, [104.0, 104.0]);
    }
}
