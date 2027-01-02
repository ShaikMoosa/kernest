//! Manual TrueType hints compiled into glyph instructions (SMO-72 part 3, Handbook
//! 14.4). Runs on a compiled `.ttf` after the autohinter (if any): glyphs with manual
//! hints get their own program in place of the autohinter's, the other glyphs keep
//! theirs. Hints are attached to source nodes; each node is found in the compiled
//! outline by its position (on-curve nodes keep their coordinates when fontc converts
//! curves to quadratics).
//!
//! Per direction (y first, then x): anchors round a node to the grid, or to an
//! alignment zone's edge (MIAP) when the node is in one; a stem keeps its width with
//! at least one pixel (MIRP against the stem's control value, or MDRP when it has
//! none), rounding its first node first if no earlier hint placed it; align keeps a
//! node's distance to another (MDRP); interpolate keeps a node's place between two
//! others (IP); a diagonal keeps the width of a slanted stem, measured across it.
//! IUP then moves the nodes no hint touched, and deltas (DELTAP1) move single nodes
//! at chosen sizes after that. The zones and stems the hints use become control
//! values (after the autohinter's, if any). In a variable font they vary with the
//! masters through `cvar` (part 5); when the masters' zones or stems don't match up,
//! or the autohinter's `cvar` can't be read, variable fonts measure instead.
//!
//! A master's `TTFZones` and `TTFStems` take the place of its PostScript zones and
//! stems (SMO-498, Handbook 14.2). What the zones ask for at particular sizes
//! (rounding threshold, alignment, family zones, deltas) is added to the `prep`.

use std::collections::{BTreeMap, HashMap, HashSet};

use kernest_core::designspace::{normalize, Location};
use kernest_core::ttparams::{self, TtStem, TtZone};
use kernest_core::{Font, Layer, Master, NodeKind, Shape, TtHint, TtHintKind, TtRounding};
use write_fonts::read::tables::glyf::Glyph;
use write_fonts::read::{FontRef, TableProvider};
use write_fonts::types::{GlyphId, Tag};
use write_fonts::FontBuilder;

const SVTCA_Y: u8 = 0x00;
const SVTCA_X: u8 = 0x01;
const SFVTCA_Y: u8 = 0x04;
const SFVTCA_X: u8 = 0x05;
const SDPVTL_PERP: u8 = 0x87;
const SRP0: u8 = 0x10;
const SRP1: u8 = 0x11;
const SRP2: u8 = 0x12;
const RTG: u8 = 0x18;
const RUTG: u8 = 0x7C;
const RDTG: u8 = 0x7D;
const MDAP: u8 = 0x2E;
const MIAP: u8 = 0x3E;
const IUP_Y: u8 = 0x30;
const IUP_X: u8 = 0x31;
const IP: u8 = 0x39;
const MDRP: u8 = 0xC0;
const MIRP: u8 = 0xE0;
const DELTAP1: u8 = 0x5D;
const SDB: u8 = 0x5E;
const SDS: u8 = 0x5F;
const DELTAC1: u8 = 0x73;
const RCVT: u8 = 0x45;
const WCVTP: u8 = 0x44;
const ROUND_GRAY: u8 = 0x68;
const ADD: u8 = 0x60;
const MPPEM: u8 = 0x4B;
const LT: u8 = 0x50;
const LTEQ: u8 = 0x51;
const IF: u8 = 0x58;
const EIF: u8 = 0x59;
const SCVTCI: u8 = 0x1D;
const SMD: u8 = 0x1A;
const ELSE: u8 = 0x1B;
const ROFF: u8 = 0x7A;
const GETINFO: u8 = 0x88;
/// The usual control value cut-in: 17/16 of a pixel.
const CUT_IN: usize = 68;
/// MDAP / MIAP: round.
const ROUND_POINT: u8 = 0x01;
/// MDRP / MIRP: keep the minimum distance (one pixel).
const KEEP_MIN: u8 = 0x08;
/// MDRP / MIRP: round the distance (and, for MIRP, use the control value cut-in).
const ROUND_DIST: u8 = 0x04;

/// Whether any exported glyph has manual TrueType hints.
pub(crate) fn has_manual_hints(font: &Font) -> bool {
    font.glyphs.iter().any(|g| {
        g.export
            && font
                .masters
                .iter()
                .any(|m| g.layer(&m.id).is_some_and(|l| !l.tt_hints.is_empty()))
    })
}

/// A compiled font with the manual hints in it, and what couldn't be compiled.
pub(crate) struct Hinted {
    pub bytes: Vec<u8>,
    pub warnings: Vec<String>,
}

/// Compiles the manual hints into `ttf`. `layers` are the outlines this font was
/// compiled from, by glyph name (`None`: the default master's, as in a variable font).
/// For a `variable` font, `font` is the one it was built from (its masters set the
/// `cvar`). `Ok(None)` when the font has no manual hints.
pub(crate) fn add_manual_hints(
    ttf: &[u8],
    font: &Font,
    location: Option<&Location>,
    layers: Option<&[(String, Layer)]>,
    variable: bool,
) -> Result<Option<Hinted>, String> {
    let params = &font.info.custom_parameters;
    if !has_manual_hints(font) || ttparams::flag(params, ttparams::EXPORT_HINTS) == Some(false) {
        return Ok(None);
    }
    let view = with_tt_lists(font);
    let font = &view;
    let mut warnings = Vec::new();
    let f = FontRef::new(ttf).map_err(|e| format!("not a valid font: {e}"))?;
    if f.table_data(Tag::new(b"glyf")).is_none() {
        return Ok(None);
    }
    let Some(order) = crate::compiled_order(ttf, font) else {
        warnings.push(
            "manual TrueType hints were left out: the font has no glyph names to find the glyphs by."
                .to_string(),
        );
        return Ok(Some(Hinted {
            bytes: ttf.to_vec(),
            warnings,
        }));
    };
    let gids: HashMap<&str, u32> = order
        .iter()
        .enumerate()
        .map(|(i, n)| (n.as_str(), i as u32))
        .collect();
    let dflt = kernest_core::interpolate::default_master(font);
    let at_master: Option<&Master> = location.and_then(|l| {
        let n = normalize(font, l);
        font.masters
            .iter()
            .find(|m| normalize(font, &m.location) == n)
    });
    let hint_master = at_master.unwrap_or(dflt);
    // Zones and stems for the control values: the master's, an instance's
    // interpolated ones, or the default master's.
    let (zones, stems) = match (at_master, location) {
        (Some(m), _) => (m.alignment_zones.clone(), m.stems.clone()),
        (None, Some(l)) => crate::ufo::interpolated_hinting(font, l)
            .unwrap_or_else(|| (dflt.alignment_zones.clone(), dflt.stems.clone())),
        (None, None) => (dflt.alignment_zones.clone(), dflt.stems.clone()),
    };
    // Names, filters, alignment and deltas come from the main master's lists.
    let described = ttparams::delta_master(font);
    let zone_info = described
        .and_then(|m| ttparams::zones(&m.custom_parameters))
        .unwrap_or_default();
    let stem_info = described
        .and_then(|m| ttparams::stems(&m.custom_parameters))
        .unwrap_or_default();
    let settings = Settings::new(font, location, at_master, hint_master);
    let zone_scope: Vec<Option<HashSet<String>>> = zone_info
        .iter()
        .map(|z| scope(font, &z.name, z.filter.as_deref(), &mut warnings))
        .collect();
    let stem_scope: Vec<Option<HashSet<String>>> = stem_info
        .iter()
        .map(|s| scope(font, &s.name, s.filter.as_deref(), &mut warnings))
        .collect();
    let main = ttparams::main_master(font);
    let by_name: HashMap<&str, &Layer> = layers
        .map(|ls| ls.iter().map(|(n, l)| (n.as_str(), l)).collect())
        .unwrap_or_default();

    let glyf = f.glyf().map_err(|e| format!("glyf: {e}"))?;
    let loca = f.loca(None).map_err(|e| format!("loca: {e}"))?;
    let old_cvt: Vec<i16> = f
        .table_data(Tag::new(b"cvt "))
        .map(|d| {
            d.as_bytes()
                .as_chunks::<2>()
                .0
                .iter()
                .map(|c| i16::from_be_bytes(*c))
                .collect()
        })
        .unwrap_or_default();
    // A variable font's control values vary with its masters: their zones and stems
    // have to match up, and any cvar already there (the autohinter's) be readable
    // so ours can join it.
    let axis_tags: Vec<String> = f
        .fvar()
        .ok()
        .and_then(|v| v.axes().ok())
        .map(|a| a.iter().map(|x| x.axis_tag().to_string()).collect())
        .unwrap_or_default();
    let old_cvar = match f.table_data(Tag::new(b"cvar")) {
        Some(d) => crate::cvar::read_tuples(d.as_bytes(), old_cvt.len(), axis_tags.len()),
        None => Some(Vec::new()),
    };
    let enabled = !variable || (masters_match(font) && old_cvar.is_some());
    let mut cvt = Cvt {
        values: old_cvt.clone(),
        index: HashMap::new(),
        enabled,
    };

    let mut programs: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
    let mut max_stack = 0usize;
    let mut skipped: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for g in font.glyphs.iter().filter(|g| g.export) {
        let Some(&gid) = gids.get(g.name.as_str()) else {
            continue;
        };
        let hinted = |id: &str| g.layer(id).filter(|l| !l.tt_hints.is_empty());
        // "Get Hints From Master": that master's hints and no other's.
        let chosen = match main {
            Some(m) => hinted(&m.id),
            None => hinted(&hint_master.id).or_else(|| hinted(&dflt.id)),
        };
        let Some(hint_layer) = chosen else {
            continue;
        };
        let hints: Vec<&TtHint> = hint_layer.tt_hints.iter().collect();
        let coords = by_name
            .get(g.name.as_str())
            .copied()
            .or_else(|| g.layer(&hint_master.id))
            .unwrap_or(hint_layer);
        let mut skip = |why: &str| {
            skipped
                .entry(why.to_string())
                .or_default()
                .push(g.name.clone());
        };
        let simple = match loca.get_glyf(GlyphId::new(gid), &glyf) {
            Ok(Some(Glyph::Simple(s))) => s,
            Ok(Some(Glyph::Composite(_))) => {
                skip("the glyph is exported as components");
                continue;
            }
            _ => {
                skip("the glyph has no outline in the font");
                continue;
            }
        };
        let points: Vec<(i16, i16, bool)> =
            simple.points().map(|p| (p.x, p.y, p.on_curve)).collect();
        let mut contours = Vec::new();
        let mut start = 0usize;
        for e in simple.end_pts_of_contours() {
            let end = e.get() as usize + 1;
            contours.push(start..end.min(points.len()));
            start = end;
        }
        // A zone or stem whose filter leaves this glyph out matches nothing here.
        let out_of = |s: &[Option<HashSet<String>>], i: usize| {
            s.get(i)
                .is_some_and(|s| s.as_ref().is_some_and(|s| !s.contains(&g.name)))
        };
        let mut own_zones = zones.clone();
        for (i, z) in own_zones.iter_mut().enumerate() {
            if out_of(&zone_scope, i) {
                (z.position, z.size) = (f64::NAN, f64::NAN);
            }
        }
        let mut own_stems = stems.clone();
        for (i, s) in own_stems.iter_mut().enumerate() {
            if out_of(&stem_scope, i) {
                s.value = f64::NAN;
            }
        }
        match glyph_program(
            &hints, coords, &points, &contours, &own_zones, &own_stems, &mut cvt, &settings,
        ) {
            Ok((code, stack)) => {
                max_stack = max_stack.max(stack);
                programs.insert(gid, code);
            }
            Err(why) => skip(why),
        }
    }
    for (why, names) in &skipped {
        let shown: Vec<&str> = names.iter().take(8).map(String::as_str).collect();
        warnings.push(format!(
            "manual TrueType hints left out of {} glyph{} ({}{}): {why}.",
            names.len(),
            if names.len() == 1 { "" } else { "s" },
            shown.join(", "),
            if names.len() > 8 { ", \u{2026}" } else { "" }
        ));
    }
    if programs.is_empty() {
        return Ok(Some(Hinted {
            bytes: ttf.to_vec(),
            warnings,
        }));
    }
    let limit = font
        .info
        .hinting
        .as_ref()
        .and_then(|h| h.hinting_limit)
        .unwrap_or(200);
    // What the zones and stems ask for at particular sizes.
    let at = location.unwrap_or(&hint_master.location);
    let prep = size_program(
        font, at, &zones, &zone_info, &stems, &stem_info, &settings, &mut cvt,
    );
    let cvar = match (variable, old_cvar) {
        (true, Some(mut tuples)) if !cvt.index.is_empty() => {
            tuples.extend(our_variations(font, &cvt, &axis_tags)?);
            Some(crate::cvar::write_tuples(&tuples))
        }
        _ => None,
    };
    let bytes = rebuild(&f, &programs, &cvt.values, cvar, &prep, max_stack, limit)?;
    Ok(Some(Hinted { bytes, warnings }))
}

/// Whether every master has as many zones and stems as the others, stems on the
/// same axes, so each control value can follow them.
fn masters_match(font: &Font) -> bool {
    let Some(first) = font.masters.first() else {
        return false;
    };
    font.masters.iter().all(|m| {
        m.alignment_zones.len() == first.alignment_zones.len()
            && m.stems.len() == first.stems.len()
            && m.stems
                .iter()
                .zip(&first.stems)
                .all(|(a, b)| a.horizontal == b.horizontal)
    })
}

/// The font with each master's `TTFZones` and `TTFStems` in place of its
/// PostScript zones and stems, where it has them.
fn with_tt_lists(font: &Font) -> Font {
    let mut out = font.clone();
    for m in &mut out.masters {
        if let Some(zones) = ttparams::zones(&m.custom_parameters) {
            m.alignment_zones = zones
                .iter()
                .map(|z| kernest_core::Zone {
                    position: z.position,
                    size: z.size,
                })
                .collect();
        }
        if let Some(stems) = ttparams::stems(&m.custom_parameters) {
            m.stems = stems
                .into_iter()
                .map(|s| kernest_core::Stem {
                    name: s.name,
                    horizontal: s.horizontal,
                    value: s.width,
                })
                .collect();
        }
    }
    out
}

/// The glyphs a zone's or stem's filter allows; `None` for all of them.
fn scope(
    font: &Font,
    name: &str,
    filter: Option<&str>,
    warnings: &mut Vec<String>,
) -> Option<HashSet<String>> {
    let filter = filter?;
    match kernest_core::featuretokens::predicate_glyphs(font, filter) {
        Ok(names) => Some(names.into_iter().collect()),
        Err(_) => {
            warnings.push(format!(
                "TrueType hinting: the filter of \"{name}\" couldn't be read, so it applies to every glyph."
            ));
            None
        }
    }
}

/// The TrueType hinting switches and limits for one exported font.
struct Settings {
    /// How far beyond a zone a node still counts as inside it.
    fuzz: f64,
    suppress_below: Option<u16>,
    /// Pixels added to a top zone before it's rounded.
    rounding: Option<f64>,
    min_distance: Option<f64>,
    plain_diagonals: bool,
    ignore_vertical: bool,
    /// The font's family zones, used up to this size.
    family: Option<(u16, Vec<TtZone>)>,
}

impl Settings {
    fn new(
        font: &Font,
        location: Option<&Location>,
        at_master: Option<&Master>,
        hint_master: &Master,
    ) -> Self {
        let params = &font.info.custom_parameters;
        let ttf_zones = ttparams::zones(&hint_master.custom_parameters).is_some();
        let fuzz_of = |m: &Master| {
            ttparams::number(&m.custom_parameters, &[ttparams::BLUE_FUZZ])
                .or_else(|| ttparams::number(params, &[ttparams::BLUE_FUZZ]))
                .unwrap_or(1.0)
        };
        // An instance between masters gets the masters' values interpolated.
        let fuzz = match (at_master, location) {
            (None, Some(l)) => kernest_core::interpolate::Interpolator::new(font, l)
                .ok()
                .map_or_else(
                    || fuzz_of(hint_master),
                    |i| {
                        let per: Vec<Vec<f64>> =
                            font.masters.iter().map(|m| vec![fuzz_of(m)]).collect();
                        i.values(&per).first().copied().unwrap_or(1.0)
                    },
                ),
            _ => fuzz_of(hint_master),
        };
        let size = |name: &str| {
            ttparams::number(params, &[name])
                .filter(|v| *v > 0.0)
                .map(|v| v.min(f64::from(i16::MAX)) as u16)
        };
        Settings {
            fuzz: if ttf_zones { fuzz.max(0.0) } else { 0.0 },
            suppress_below: size(ttparams::SUPPRESS_BELOW),
            rounding: ttparams::number(params, &ttparams::ROUNDING)
                .or(ttf_zones.then_some(0.09375))
                .map(|v| v.clamp(0.0, 1.0)),
            min_distance: ttparams::number(params, &ttparams::MIN_DISTANCE)
                .map(|v| v.clamp(0.0, 8.0)),
            plain_diagonals: ttparams::flag(params, ttparams::DONT_PRESERVE_DIAGONALS)
                == Some(true),
            ignore_vertical: ttparams::flag(params, ttparams::IGNORE_VERTICAL) == Some(true),
            family: size(ttparams::FAMILY_THRESHOLD).zip(ttparams::zones(params)),
        }
    }
}

/// The `prep` code that works on the zones' and stems' control values: top zones
/// rounded with the threshold, family zones at small sizes, aligned zones kept a
/// whole number of pixels from their reference, then the deltas.
#[allow(clippy::too_many_arguments)]
fn size_program(
    font: &Font,
    location: &Location,
    zones: &[kernest_core::Zone],
    zone_info: &[TtZone],
    stems: &[kernest_core::Stem],
    stem_info: &[TtStem],
    settings: &Settings,
    cvt: &mut Cvt,
) -> Asm {
    let mut asm = Asm::default();
    let reference = |i: usize| {
        let name = zone_info.get(i)?.align.as_deref()?;
        let j = zone_info.iter().position(|z| z.name == name)?;
        (j != i && j < zones.len()).then_some(j)
    };
    // Zones the glyphs use, and those they're aligned to, a reference first.
    let mut used: Vec<usize> = (0..zones.len())
        .filter(|&i| cvt.index.contains_key(&Source::Zone(i)))
        .collect();
    let mut at = 0;
    while at < used.len() {
        if let Some(j) = reference(used[at]).filter(|j| !used.contains(j)) {
            used.push(j);
        }
        at += 1;
    }
    let depth = |mut i: usize| {
        let mut n = 0;
        while let Some(j) = reference(i).filter(|_| n < zones.len()) {
            (i, n) = (j, n + 1);
        }
        n
    };
    used.sort_by_key(|&i| (depth(i), i));

    for &i in &used {
        let Some(c) = cvt.entry(Source::Zone(i), zones[i].position) else {
            continue;
        };
        let threshold = settings.rounding.filter(|_| zones[i].size > 0.0).map(|t| {
            let twice = zone_info.get(i).is_some_and(|z| z.name == "xHeight");
            (t * 64.0 * if twice { 2.0 } else { 1.0 }).round() as usize
        });
        // Rounds `from` (with the threshold) into this zone's value.
        let round_into = |asm: &mut Asm, from: usize| {
            asm.push(&[c, from]);
            asm.op(RCVT, 0);
            if let Some(t) = threshold {
                asm.push(&[t]);
                asm.op(ADD, 1);
            }
            asm.op(ROUND_GRAY, 0);
            asm.op(WCVTP, 2);
        };
        let aligned = reference(i).and_then(|j| {
            let r = cvt.entry(Source::Zone(j), zones[j].position)?;
            let apart = cvt.entry(Source::Apart(i, j), zones[i].position - zones[j].position)?;
            Some((r, apart))
        });
        if aligned.is_none() && settings.rounding.is_some() {
            round_into(&mut asm, c);
        }
        let family = settings.family.as_ref().and_then(|(size, family)| {
            let v = family.get(i).filter(|_| family.len() == zones.len())?;
            Some((*size, cvt.entry(Source::Family(i), v.position)?))
        });
        if let Some((size, from)) = family {
            asm.op(MPPEM, 0);
            asm.depth += 1;
            asm.max_depth = asm.max_depth.max(asm.depth);
            asm.push(&[usize::from(size)]);
            asm.op(LTEQ, 1);
            asm.op(IF, 1);
            round_into(&mut asm, from);
            asm.op(EIF, 0);
        }
        if let Some((r, apart)) = aligned {
            asm.push(&[c, r]);
            asm.op(RCVT, 0);
            asm.push(&[apart]);
            asm.op(RCVT, 0);
            asm.op(ROUND_GRAY, 0);
            asm.op(ADD, 1);
            asm.op(WCVTP, 2);
        }
    }

    let zone_deltas = used
        .iter()
        .filter_map(|&i| Some((Source::Zone(i), &zone_info.get(i)?.deltas)));
    let stem_deltas =
        (0..stems.len()).filter_map(|i| Some((Source::Stem(i), &stem_info.get(i)?.deltas)));
    for (source, deltas) in zone_deltas.chain(stem_deltas) {
        let Some(&c) = cvt.index.get(&source) else {
            continue;
        };
        for (ppem, step) in ttparams::deltas_at(font, deltas, location) {
            delta(&mut asm, DELTAC1, c, ppem, f64::from(step) / 8.0);
        }
    }
    asm
}

/// A control value's source: a zone's position or a stem's width, by index.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Source {
    Zone(usize),
    Stem(usize),
    /// How far a zone is from the one it's aligned to.
    Apart(usize, usize),
    /// A font-wide family zone.
    Family(usize),
}

impl Source {
    fn value(self, m: &Master) -> f64 {
        match self {
            Source::Zone(i) => m.alignment_zones.get(i).map_or(0.0, |z| z.position),
            Source::Stem(i) => m.stems.get(i).map_or(0.0, |s| s.value),
            Source::Apart(i, j) => Source::Zone(i).value(m) - Source::Zone(j).value(m),
            // The same in every master; `our_variations` skips it.
            Source::Family(_) => 0.0,
        }
    }
}

/// The `cvar` variations for our control values: one per region of the masters'
/// variation model, with each value's change there (font units).
fn our_variations(
    font: &Font,
    cvt: &Cvt,
    axis_tags: &[String],
) -> Result<Vec<crate::cvar::CvtTuple>, String> {
    let mut ours: Vec<(Source, usize)> = cvt.index.iter().map(|(s, i)| (*s, *i)).collect();
    ours.sort_by_key(|&(_, i)| i);
    let locations: Vec<Location> = font
        .masters
        .iter()
        .map(|m| normalize(font, &m.location))
        .collect();
    let model = kernest_core::designspace::VariationModel::new(&locations, axis_tags)?;
    let values: Vec<Vec<f64>> = font
        .masters
        .iter()
        .map(|m| ours.iter().map(|(s, _)| s.value(m)).collect())
        .collect();
    let deltas = model.deltas(&values);
    let f2dot14 = |v: f64| (v * 16384.0).round().clamp(-16384.0, 16384.0) as i16;
    let mut out = Vec::new();
    for (region, d) in model.supports().iter().zip(&deltas).skip(1) {
        let rounded: Vec<i16> = d
            .iter()
            .map(|v| v.round().clamp(f64::from(i16::MIN), f64::from(i16::MAX)) as i16)
            .collect();
        if rounded.iter().all(|&v| v == 0) {
            continue;
        }
        let at = |tag: &String| region.get(tag).copied().unwrap_or((0.0, 0.0, 0.0));
        let peak: Vec<i16> = axis_tags.iter().map(|t| f2dot14(at(t).1)).collect();
        // The usual region runs from 0 to the peak on each axis; anything else is
        // written out.
        let usual = axis_tags.iter().all(|t| {
            let (lo, pk, hi) = at(t);
            lo == pk.min(0.0) && hi == pk.max(0.0)
        });
        let intermediate = (!usual).then(|| {
            (
                axis_tags.iter().map(|t| f2dot14(at(t).0)).collect(),
                axis_tags.iter().map(|t| f2dot14(at(t).2)).collect(),
            )
        });
        out.push(crate::cvar::CvtTuple {
            peak,
            intermediate,
            points: ours.iter().map(|&(_, i)| i as u16).collect(),
            deltas: rounded,
        });
    }
    Ok(out)
}

/// The control value table: the font's own entries, then ours (zones and stems).
struct Cvt {
    values: Vec<i16>,
    index: HashMap<Source, usize>,
    enabled: bool,
}

impl Cvt {
    /// The entry for `source`, whose value in this font is `v` (font units), added if
    /// needed; `None` when this font gets no control values.
    fn entry(&mut self, source: Source, v: f64) -> Option<usize> {
        if !self.enabled {
            return None;
        }
        if let Some(&i) = self.index.get(&source) {
            return Some(i);
        }
        let v = v.round().clamp(f64::from(i16::MIN), f64::from(i16::MAX)) as i16;
        self.values.push(v);
        let i = self.values.len() - 1;
        self.index.insert(source, i);
        Some(i)
    }
}

/// TrueType bytecode, with the stack depth it needs.
#[derive(Default)]
struct Asm {
    code: Vec<u8>,
    depth: usize,
    max_depth: usize,
}

impl Asm {
    fn push(&mut self, vals: &[usize]) {
        let bytes = vals.iter().all(|&v| v <= 255);
        for chunk in vals.chunks(255) {
            let n = chunk.len();
            match (bytes, n <= 8) {
                (true, true) => self.code.push(0xB0 + (n as u8 - 1)),
                (true, false) => self.code.extend([0x40, n as u8]),
                (false, true) => self.code.push(0xB8 + (n as u8 - 1)),
                (false, false) => self.code.extend([0x41, n as u8]),
            }
            for &v in chunk {
                if bytes {
                    self.code.push(v as u8);
                } else {
                    self.code.extend((v as u16).to_be_bytes());
                }
            }
        }
        self.depth += vals.len();
        self.max_depth = self.max_depth.max(self.depth);
    }

    fn op(&mut self, code: u8, pops: usize) {
        self.code.push(code);
        self.depth -= pops;
    }
}

/// Sets the round state a hint asks for; `true` when it's not the usual one and
/// has to be put back with `RTG`.
fn set_round(asm: &mut Asm, r: TtRounding, direction: Option<&str>) -> bool {
    if r == TtRounding::GdiOnly && direction.is_none() {
        // GDI ClearType: GETINFO says subpixel hinting is on (selector 64), and
        // symmetrical smoothing, which DirectWrite adds, is off (selector 2048).
        asm.push(&[64]);
        asm.op(GETINFO, 0);
        asm.op(IF, 1);
        asm.push(&[2048]);
        asm.op(GETINFO, 0);
        asm.op(IF, 1);
        asm.op(ROFF, 0);
        asm.op(ELSE, 0);
        asm.op(RTG, 0);
        asm.op(EIF, 0);
        asm.op(ELSE, 0);
        asm.op(ROFF, 0);
        asm.op(EIF, 0);
        return true;
    }
    match round_state(r, direction) {
        Some(op) => {
            asm.op(op, 0);
            true
        }
        None => false,
    }
}

/// The nodes of a layer's paths, and where each is among an outline's points.
fn compiled_point(
    paths: &[&kernest_core::Path],
    points: &[(i16, i16, bool)],
    contours: &[std::ops::Range<usize>],
    [p, n]: [usize; 2],
) -> Result<usize, &'static str> {
    let node = paths
        .get(p)
        .and_then(|path| path.nodes.get(n))
        .ok_or("a hint uses a point this style's outline doesn't have")?;
    let on = node.kind != NodeKind::OffCurve;
    let (x, y) = (node.x.round() as i32, node.y.round() as i32);
    let near = |i: &usize| {
        let (px, py, pon) = points[*i];
        (pon == on).then(|| (i32::from(px) - x).abs().max((i32::from(py) - y).abs()))
    };
    let best = |range: std::ops::Range<usize>| {
        range
            .filter_map(|i| near(&i).filter(|d| *d <= 1).map(|d| (d, i)))
            .min()
            .map(|(_, i)| i)
    };
    contours
        .get(p)
        .and_then(|r| best(r.clone()))
        .or_else(|| best(0..points.len()))
        // A node that removing overlaps took away: its hint moves to the nearest
        // point left, which is where the outlines cross.
        .or_else(|| {
            (on && covered(paths, p, node))
                .then(|| {
                    (0..points.len()).filter(|&i| points[i].2).min_by_key(|&i| {
                        let (dx, dy) = (i32::from(points[i].0) - x, i32::from(points[i].1) - y);
                        i64::from(dx).pow(2) + i64::from(dy).pow(2)
                    })
                })
                .flatten()
        })
        .ok_or(if on {
            "a hint's point isn't in the exported outline"
        } else {
            "a hint is on a handle, which the TrueType outline doesn't keep"
        })
}

/// Whether a node of path `own` lies inside, or on, another of the paths, so that
/// removing overlaps drops it.
fn covered(paths: &[&kernest_core::Path], own: usize, node: &kernest_core::Node) -> bool {
    let (x, y) = (node.x, node.y);
    paths
        .iter()
        .enumerate()
        .filter(|(i, p)| *i != own && p.closed)
        .any(|(_, path)| {
            let n = path.nodes.len();
            let mut inside = false;
            for i in 0..n {
                let (a, b) = (&path.nodes[i], &path.nodes[(i + 1) % n]);
                let (dx, dy) = (b.x - a.x, b.y - a.y);
                let len = dx * dx + dy * dy;
                let t = if len == 0.0 {
                    0.0
                } else {
                    (((x - a.x) * dx + (y - a.y) * dy) / len).clamp(0.0, 1.0)
                };
                if (a.x + t * dx - x).hypot(a.y + t * dy - y) <= 1.0 {
                    return true;
                }
                if (a.y > y) != (b.y > y) && x < a.x + (y - a.y) / dy * dx {
                    inside = !inside;
                }
            }
            inside
        })
}

/// For each on-curve node of `layer`, its point number in the compiled `ttf`
/// ("Show Point Indexes"): `(path, node, point)`.
pub(crate) fn node_points(
    ttf: &[u8],
    font: &Font,
    glyph: &str,
    layer: &Layer,
) -> Result<Vec<(usize, usize, usize)>, String> {
    let f = FontRef::new(ttf).map_err(|e| format!("not a valid font: {e}"))?;
    let gid = crate::compiled_order(ttf, font)
        .and_then(|o| o.iter().position(|n| n == glyph))
        .ok_or("This glyph doesn't export, so its points have no numbers.")?;
    let loca = f.loca(None).map_err(|e| e.to_string())?;
    let glyf = f.glyf().map_err(|e| e.to_string())?;
    let Ok(Some(Glyph::Simple(s))) = loca.get_glyf(GlyphId::new(gid as u32), &glyf) else {
        return Err("Only a glyph exported as outlines has point numbers.".into());
    };
    let points: Vec<(i16, i16, bool)> = s.points().map(|p| (p.x, p.y, p.on_curve)).collect();
    let mut contours = Vec::new();
    let mut start = 0usize;
    for e in s.end_pts_of_contours() {
        let end = e.get() as usize + 1;
        contours.push(start..end.min(points.len()));
        start = end;
    }
    let paths = paths_of(layer);
    let mut out = Vec::new();
    for (pi, path) in paths.iter().enumerate() {
        for (ni, node) in path.nodes.iter().enumerate() {
            if node.kind == NodeKind::OffCurve || covered(&paths, pi, node) {
                continue;
            }
            if let Ok(i) = compiled_point(&paths, &points, &contours, [pi, ni]) {
                out.push((pi, ni, i));
            }
        }
    }
    Ok(out)
}

fn paths_of(layer: &Layer) -> Vec<&kernest_core::Path> {
    layer
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .collect()
}

/// A stem hint's place in a triple: the far edge of the stem before it, which its
/// near edge keeps at least a pixel from.
struct Step<'a> {
    hint: &'a TtHint,
    /// The hint's nodes, lower (left) edge first for a triple's stem.
    origin: [usize; 2],
    target: Option<[usize; 2]>,
    after: Option<[usize; 2]>,
}

/// The hints of one direction in the order they run: a triple's three stems go
/// together, from the lowest (or leftmost) up.
fn steps<'a>(list: &[&&'a TtHint], coords: &Layer, horizontal: bool) -> Vec<Step<'a>> {
    let paths = paths_of(coords);
    let at = |r: [usize; 2]| {
        paths
            .get(r[0])
            .and_then(|p| p.nodes.get(r[1]))
            .map_or(0.0, |n| if horizontal { n.y } else { n.x })
    };
    let plain = |h: &'a TtHint| Step {
        hint: h,
        origin: h.origin,
        target: h.target,
        after: None,
    };
    let is_triple = |h: &TtHint| h.triple && h.kind == TtHintKind::Stem && h.target.is_some();
    let triples: Vec<&'a TtHint> = list.iter().map(|h| **h).filter(|h| is_triple(h)).collect();
    let mut out = Vec::new();
    for h in list.iter().map(|h| **h) {
        let place = triples.iter().position(|t| std::ptr::eq(*t, h));
        match place {
            // The whole three run where the first of them is listed.
            Some(i) if i % 3 == 0 && i + 3 <= triples.len() => {
                let mut three: Vec<(&TtHint, [usize; 2], [usize; 2])> = triples[i..i + 3]
                    .iter()
                    .filter_map(|h| {
                        let t = h.target?;
                        Some(if at(h.origin) <= at(t) {
                            (*h, h.origin, t)
                        } else {
                            (*h, t, h.origin)
                        })
                    })
                    .collect();
                three.sort_by(|a, b| at(a.1).total_cmp(&at(b.1)));
                let mut after = None;
                for (hint, low, high) in three {
                    out.push(Step {
                        hint,
                        origin: low,
                        target: Some(high),
                        after,
                    });
                    after = Some(high);
                }
            }
            Some(i) if i - i % 3 + 3 <= triples.len() => {}
            _ => out.push(plain(h)),
        }
    }
    out
}

/// The round state a hint asks for (`None`: the usual round-to-grid).
fn round_state(r: TtRounding, direction: Option<&str>) -> Option<u8> {
    match direction {
        Some("up") => return Some(RUTG),
        Some("down") => return Some(RDTG),
        _ => {}
    }
    match r {
        TtRounding::RoundUp => Some(RUTG),
        TtRounding::RoundDown => Some(RDTG),
        _ => None,
    }
}

/// One glyph's program, and the stack depth it needs. `points` are the compiled
/// outline's points (x, y, on curve), `contours` their ranges.
#[allow(clippy::too_many_arguments)]
fn glyph_program(
    hints: &[&TtHint],
    coords: &Layer,
    points: &[(i16, i16, bool)],
    contours: &[std::ops::Range<usize>],
    zones: &[kernest_core::Zone],
    stems: &[kernest_core::Stem],
    cvt: &mut Cvt,
    settings: &Settings,
) -> Result<(Vec<u8>, usize), &'static str> {
    let paths: Vec<&kernest_core::Path> = coords
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .collect();
    let find = |r: [usize; 2]| compiled_point(&paths, points, contours, r);

    let mut asm = Asm::default();
    if let Some(d) = settings.min_distance {
        if hints.iter().any(|h| h.kind == TtHintKind::Stem) {
            asm.push(&[(d * 64.0).round() as usize]);
            asm.op(SMD, 1);
        }
    }
    for horizontal in [true, false] {
        let list: Vec<&&TtHint> = hints
            .iter()
            .filter(|h| h.horizontal == horizontal)
            .collect();
        if list.is_empty() {
            continue;
        }
        asm.op(if horizontal { SVTCA_Y } else { SVTCA_X }, 0);
        let mut touched: HashSet<usize> = HashSet::new();
        let anchor = |asm: &mut Asm,
                      cvt: &mut Cvt,
                      p: usize,
                      r: TtRounding,
                      d: Option<&str>,
                      zone: Option<i64>| {
            anchor_point(asm, cvt, zones, points, settings, horizontal, p, r, d, zone)
        };
        for step in steps(&list, coords, horizontal) {
            let h = step.hint;
            // "Ignore Vertical Hints": no stems across the vertical strokes.
            if settings.ignore_vertical && !h.horizontal && h.kind == TtHintKind::Stem {
                continue;
            }
            let o = find(step.origin)?;
            let rounding = h.rounding;
            if let Some(far) = step.after {
                // At least a pixel between this stem of a triple and the one before.
                asm.push(&[find(far)?]);
                asm.op(SRP0, 1);
                asm.push(&[o]);
                asm.op(MDRP | KEEP_MIN | ROUND_DIST, 1);
                touched.insert(o);
            }
            let round = if rounding == TtRounding::DontRound {
                0
            } else {
                ROUND_DIST
            };
            match h.kind {
                TtHintKind::Anchor => {
                    anchor(&mut asm, cvt, o, rounding, h.direction.as_deref(), h.stem);
                    touched.insert(o);
                }
                TtHintKind::Stem | TtHintKind::Align => {
                    let t = find(
                        step.target
                            .ok_or("a stem or align hint has no second point")?,
                    )?;
                    if h.kind == TtHintKind::Stem && !touched.contains(&o) {
                        anchor(&mut asm, cvt, o, TtRounding::Round, None, None);
                        touched.insert(o);
                    }
                    asm.push(&[o]);
                    asm.op(SRP0, 1);
                    let changed = set_round(&mut asm, rounding, None);
                    let stem_cvt = if h.kind == TtHintKind::Stem {
                        // "Auto" takes the font's stem nearest the drawn width;
                        // -1 is "No Stem".
                        let width = (i32::from(if horizontal { points[t].1 } else { points[t].0 })
                            - i32::from(if horizontal { points[o].1 } else { points[o].0 }))
                        .abs();
                        let width = f64::from(width);
                        let auto = || {
                            stems
                                .iter()
                                .enumerate()
                                .filter(|(_, s)| s.horizontal == horizontal)
                                .map(|(i, s)| ((s.value - width).abs(), i))
                                .filter(|(off, _)| *off <= width / 4.0)
                                .min_by(|a, b| a.0.total_cmp(&b.0))
                                .map(|(_, i)| i)
                        };
                        h.stem
                            .map_or_else(auto, |i| usize::try_from(i).ok())
                            .and_then(|i| Some((i, stems.get(i)?)))
                            .filter(|(_, s)| s.horizontal == horizontal && s.value.is_finite())
                            .and_then(|(i, s)| cvt.entry(Source::Stem(i), s.value))
                    } else {
                        None
                    };
                    let min = if h.kind == TtHintKind::Stem {
                        KEEP_MIN
                    } else {
                        0
                    };
                    match stem_cvt {
                        Some(c) => {
                            asm.push(&[t, c]);
                            asm.op(MIRP | min | round, 2);
                        }
                        None => {
                            asm.push(&[t]);
                            asm.op(MDRP | min | round, 1);
                        }
                    }
                    if changed {
                        asm.op(RTG, 0);
                    }
                    touched.insert(t);
                }
                TtHintKind::Interpolate => {
                    let r1 = find(
                        h.other1
                            .ok_or("an interpolate hint has no reference points")?,
                    )?;
                    let r2 = find(
                        h.other2
                            .ok_or("an interpolate hint has no reference points")?,
                    )?;
                    asm.push(&[r1]);
                    asm.op(SRP1, 1);
                    asm.push(&[r2]);
                    asm.op(SRP2, 1);
                    asm.push(&[o]);
                    asm.op(IP, 1);
                    if rounding != TtRounding::DontRound {
                        let changed = set_round(&mut asm, rounding, None);
                        asm.push(&[o]);
                        asm.op(MDAP | ROUND_POINT, 1);
                        if changed {
                            asm.op(RTG, 0);
                        }
                    }
                    touched.insert(o);
                }
                TtHintKind::Diagonal => {
                    let t = find(h.target.ok_or("a diagonal hint needs four points")?)?;
                    let mut c = find(h.other1.ok_or("a diagonal hint needs four points")?)?;
                    let mut d = find(h.other2.ok_or("a diagonal hint needs four points")?)?;
                    let at = |i: usize| (f64::from(points[i].0), f64::from(points[i].1));
                    let dist = |a: usize, b: usize| {
                        let (p, q) = (at(a), at(b));
                        (p.0 - q.0).hypot(p.1 - q.1)
                    };
                    // Each node of the second edge goes with the nearer node of the first.
                    if dist(o, d) + dist(t, c) < dist(o, c) + dist(t, d) {
                        std::mem::swap(&mut c, &mut d);
                    }
                    let (a, b) = (at(o), at(t));
                    let len = (b.0 - a.0).hypot(b.1 - a.1);
                    if len == 0.0 {
                        return Err("a diagonal hint's first two points are in the same place");
                    }
                    // Across the edge, nodes move along the hint's direction: that only
                    // works when the edge isn't close to running along that direction.
                    let across = (-(b.1 - a.1) / len, (b.0 - a.0) / len);
                    let along = if horizontal { across.1 } else { across.0 };
                    if along.abs() < 0.25 {
                        return Err("a diagonal hint's edge is too close to the direction it moves points in");
                    }
                    // "TTFDontPreserveDiagonals": two plain distances, measured
                    // along the axis, which lets the angle change and is smaller.
                    if settings.plain_diagonals {
                        for (from, to) in [(o, c), (t, d)] {
                            asm.push(&[from]);
                            asm.op(SRP0, 1);
                            asm.push(&[to]);
                            asm.op(MDRP | KEEP_MIN | round, 1);
                        }
                        touched.extend([o, t, c, d]);
                        continue;
                    }
                    asm.push(&[o, t]);
                    asm.op(SDPVTL_PERP, 2);
                    asm.op(if horizontal { SFVTCA_Y } else { SFVTCA_X }, 0);
                    // The first edge stays where it is, but counts as placed, so IUP
                    // doesn't move it afterwards.
                    for p in [o, t] {
                        asm.push(&[p]);
                        asm.op(MDAP, 1);
                    }
                    for (from, to) in [(o, c), (t, d)] {
                        asm.push(&[from]);
                        asm.op(SRP0, 1);
                        let changed = set_round(&mut asm, rounding, None);
                        asm.push(&[to]);
                        asm.op(MDRP | KEEP_MIN | round, 1);
                        if changed {
                            asm.op(RTG, 0);
                        }
                    }
                    asm.op(if horizontal { SVTCA_Y } else { SVTCA_X }, 0);
                    touched.extend([o, t, c, d]);
                }
                // After IUP, below.
                TtHintKind::Delta => {}
            }
        }
        asm.op(if horizontal { IUP_Y } else { IUP_X }, 0);
        for h in hints
            .iter()
            .filter(|h| h.horizontal == horizontal && h.kind == TtHintKind::Delta)
        {
            let p = find(h.origin)?;
            for (ppem, shift) in kernest_core::tthints::delta_shifts(h) {
                delta(&mut asm, DELTAP1, p, ppem, shift);
            }
        }
    }
    Ok((asm.code, asm.max_depth))
}

/// Moves point `p` by `shift` pixels at `ppem` only: the size as the delta base
/// (SDB), and the finest step (1/2 to 1/64 px, SDS) that still reaches the shift in
/// at most 8 steps. Sizes above 255 and shifts beyond 8 px are left out (the
/// Instructor tool doesn't allow them).
fn delta(asm: &mut Asm, op: u8, p: usize, ppem: u16, shift: f64) {
    if ppem == 0 || ppem > 255 {
        return;
    }
    let mut shift_bits = 6u8;
    while shift_bits > 0 && (shift * f64::from(1u32 << shift_bits)).round().abs() > 8.0 {
        shift_bits -= 1;
    }
    let step = (shift * f64::from(1u32 << shift_bits)).round() as i32;
    if step == 0 || step.abs() > 8 {
        return;
    }
    // Steps -8..-1 are 0..7, 1..8 are 8..15; the size is the base, so its offset is 0.
    let code = if step < 0 { step + 8 } else { step + 7 } as usize;
    asm.push(&[usize::from(ppem)]);
    asm.op(SDB, 1);
    asm.push(&[usize::from(shift_bits)]);
    asm.op(SDS, 1);
    asm.push(&[code, p, 1]);
    asm.op(op, 3);
}

/// Rounds a point to the grid, or (y only) to the edge of the zone it's in.
#[allow(clippy::too_many_arguments)]
fn anchor_point(
    asm: &mut Asm,
    cvt: &mut Cvt,
    zones: &[kernest_core::Zone],
    points: &[(i16, i16, bool)],
    settings: &Settings,
    horizontal: bool,
    p: usize,
    rounding: TtRounding,
    direction: Option<&str>,
    // `None`: the zone it's in; -1: no zone; otherwise that zone.
    chosen: Option<i64>,
) {
    let round = rounding != TtRounding::DontRound || direction.is_some();
    let changed = set_round(asm, rounding, direction);
    let y = f64::from(points[p].1);
    let zone = zones
        .iter()
        .enumerate()
        .find(|(i, z)| {
            let (a, b) = (z.position, z.position + z.size);
            horizontal
                && match chosen {
                    None => y >= a.min(b) - settings.fuzz && y <= a.max(b) + settings.fuzz,
                    Some(n) => usize::try_from(n) == Ok(*i) && z.position.is_finite(),
                }
        })
        .and_then(|(i, z)| cvt.entry(Source::Zone(i), z.position));
    let flag = if round { ROUND_POINT } else { 0 };
    match zone {
        Some(c) => {
            // "TTFOvershootSuppressionBelowPPM": below that size the node goes to
            // the zone's flat edge however far that is.
            let suppress = |asm: &mut Asm, cut_in: usize| {
                if let Some(size) = settings.suppress_below {
                    asm.op(MPPEM, 0);
                    asm.depth += 1;
                    asm.max_depth = asm.max_depth.max(asm.depth);
                    asm.push(&[usize::from(size)]);
                    asm.op(LT, 1);
                    asm.op(IF, 1);
                    asm.push(&[cut_in]);
                    asm.op(SCVTCI, 1);
                    asm.op(EIF, 0);
                }
            };
            suppress(asm, 64 * 64);
            asm.push(&[p, c]);
            asm.op(MIAP | flag, 2);
            suppress(asm, CUT_IN);
        }
        None => {
            asm.push(&[p]);
            asm.op(MDAP | flag, 1);
        }
    }
    if changed {
        asm.op(RTG, 0);
    }
}

/// The font with the new glyph programs, control values, a `prep` (if it had none),
/// a `gasp` (if it had none) and `maxp` limits that fit them.
fn rebuild(
    f: &FontRef,
    programs: &BTreeMap<u32, Vec<u8>>,
    cvt: &[i16],
    cvar: Option<Vec<u8>>,
    sizes: &Asm,
    max_stack: usize,
    limit: u16,
) -> Result<Vec<u8>, String> {
    let num_glyphs = f.maxp().map_err(|e| format!("maxp: {e}"))?.num_glyphs();
    let loca = f.loca(None).map_err(|e| format!("loca: {e}"))?;
    let glyf = f
        .table_data(Tag::new(b"glyf"))
        .ok_or("the font has no glyf table")?;
    let glyf = glyf.as_bytes();
    let mut new_glyf: Vec<u8> = Vec::with_capacity(glyf.len());
    let mut new_loca: Vec<u8> = Vec::with_capacity((usize::from(num_glyphs) + 1) * 4);
    let mut max_instructions = 0usize;
    for gid in 0..u32::from(num_glyphs) {
        let (start, end) = (
            loca.get_raw(gid as usize).unwrap_or(0) as usize,
            loca.get_raw(gid as usize + 1).unwrap_or(0) as usize,
        );
        new_loca.extend((new_glyf.len() as u32).to_be_bytes());
        let data = glyf.get(start..end).unwrap_or(&[]);
        match programs.get(&gid) {
            Some(code) if data.len() >= 10 && i16::from_be_bytes([data[0], data[1]]) >= 0 => {
                let contours = i16::from_be_bytes([data[0], data[1]]) as usize;
                let at = 10 + 2 * contours;
                let old_len = data
                    .get(at..at + 2)
                    .map(|b| u16::from_be_bytes([b[0], b[1]]) as usize)
                    .ok_or("a glyph's outline data is cut short")?;
                let rest = data
                    .get(at + 2 + old_len..)
                    .ok_or("a glyph's outline data is cut short")?;
                let len = u16::try_from(code.len()).map_err(|_| "a glyph's hints are too long")?;
                new_glyf.extend(&data[..at]);
                new_glyf.extend(len.to_be_bytes());
                new_glyf.extend(code);
                new_glyf.extend(rest);
                max_instructions = max_instructions.max(code.len());
            }
            _ => new_glyf.extend(data),
        }
        if new_glyf.len() % 2 == 1 {
            new_glyf.push(0);
        }
    }
    new_loca.extend((new_glyf.len() as u32).to_be_bytes());

    let mut head = f
        .table_data(Tag::new(b"head"))
        .ok_or("the font has no head table")?
        .as_bytes()
        .to_vec();
    if head.len() < 54 {
        return Err("the head table is cut short".into());
    }
    head[50..52].copy_from_slice(&1u16.to_be_bytes());

    // A prep for fonts without one (no autohinter): dropout control, and no
    // hinting above the size limit. The zones' code follows either one.
    let old_prep = f.table_data(Tag::new(b"prep"));
    let mut prep = match old_prep {
        Some(_) => None,
        None => {
            let mut p = Asm::default();
            p.push(&[511]);
            p.op(0x85, 1); // SCANCTRL
            p.push(&[4]);
            p.op(0x8D, 1); // SCANTYPE
            if limit > 0 {
                p.op(0x4B, 0); // MPPEM
                p.depth += 1;
                // PUSHW is signed: above 32767 the limit would read as negative and
                // turn hinting off at every size. No screen reaches that size.
                p.push(&[usize::from(limit.min(0x7FFF))]);
                p.op(0x52, 1); // GT
                p.op(0x58, 1); // IF
                p.push(&[1, 1]);
                p.op(0x8E, 2); // INSTCTRL
                p.op(0x59, 0); // EIF
            }
            Some(p)
        }
    };

    if !sizes.code.is_empty() {
        let p = prep.get_or_insert_with(|| Asm {
            code: old_prep.map(|d| d.as_bytes().to_vec()).unwrap_or_default(),
            ..Asm::default()
        });
        p.code.push(RTG);
        p.code.extend(&sizes.code);
        p.max_depth = p.max_depth.max(sizes.max_depth);
    }

    let mut maxp = f
        .table_data(Tag::new(b"maxp"))
        .ok_or("the font has no maxp table")?
        .as_bytes()
        .to_vec();
    if maxp.len() >= 32 {
        let mut raise = |at: usize, v: usize| {
            let old = u16::from_be_bytes([maxp[at], maxp[at + 1]]);
            let v = old.max(u16::try_from(v).unwrap_or(u16::MAX));
            maxp[at..at + 2].copy_from_slice(&v.to_be_bytes());
        };
        raise(14, 1); // maxZones
        raise(24, max_stack.max(prep.as_ref().map_or(0, |p| p.max_depth))); // maxStackElements
        raise(26, max_instructions); // maxSizeOfInstructions
    }

    let mut b = FontBuilder::new();
    for r in f.table_directory.table_records() {
        let t = r.tag();
        if [b"glyf", b"loca", b"head", b"maxp", b"cvt "]
            .iter()
            .any(|x| t == Tag::new(x))
            || (cvar.is_some() && t == Tag::new(b"cvar"))
            || (prep.is_some() && t == Tag::new(b"prep"))
        {
            continue;
        }
        if let Some(d) = f.table_data(t) {
            b.add_raw(t, d.as_bytes().to_vec());
        }
    }
    b.add_raw(Tag::new(b"glyf"), new_glyf);
    b.add_raw(Tag::new(b"loca"), new_loca);
    b.add_raw(Tag::new(b"head"), head);
    b.add_raw(Tag::new(b"maxp"), maxp);
    if !cvt.is_empty() {
        b.add_raw(
            Tag::new(b"cvt "),
            cvt.iter()
                .flat_map(|v| v.to_be_bytes())
                .collect::<Vec<u8>>(),
        );
    }
    if let Some(c) = cvar {
        b.add_raw(Tag::new(b"cvar"), c);
    }
    if let Some(p) = prep {
        b.add_raw(Tag::new(b"prep"), p.code);
    }
    if f.table_data(Tag::new(b"gasp")).is_none() {
        // Up to 8 px: smoothing only; above: grid-fitting and smoothing, symmetric.
        b.add_raw(
            Tag::new(b"gasp"),
            vec![0, 1, 0, 2, 0, 8, 0, 0x0A, 0xFF, 0xFF, 0, 0x0F],
        );
    }
    Ok(b.build())
}

#[cfg(test)]
mod tests_support {
    use super::*;
    pub(super) use crate::{export, ExportOptions};
    use kernest_core::{Node, Path};
    pub(super) use skrifa::instance::{LocationRef, Size};
    use skrifa::outline::{
        DrawSettings, Engine, HintingInstance, HintingOptions, OutlinePen, Target,
    };
    use skrifa::MetadataProvider;

    /// An "l" drawn with these nodes (straight lines).
    pub(super) fn with_nodes(nodes: &[(f64, f64)], hints: Vec<TtHint>) -> Font {
        let mut f = kernest_core::sample::sample_font();
        let id = f.masters[0].id.clone();
        let l = f.glyph_mut("l").unwrap().layer_mut(&id).unwrap();
        l.shapes = vec![Shape::Path(Path {
            name: String::new(),
            closed: true,
            nodes: nodes
                .iter()
                .map(|&(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
            locked: false,
            stroke: None,
            mask: false,
        })];
        l.tt_hints = hints;
        f
    }

    /// An "l": one stem from x 100 to 180 and y 0 to `top`, nodes counter-clockwise
    /// from the bottom left.
    pub(super) fn with_l(top: f64, hints: Vec<TtHint>) -> Font {
        with_nodes(
            &[(100.0, 0.0), (180.0, 0.0), (180.0, top), (100.0, top)],
            hints,
        )
    }

    pub(super) fn hint(
        kind: TtHintKind,
        horizontal: bool,
        origin: [usize; 2],
        target: Option<[usize; 2]>,
    ) -> TtHint {
        TtHint {
            kind,
            horizontal,
            origin,
            target,
            direction: None,
            other1: None,
            other2: None,
            rounding: TtRounding::Round,
            stem: None,
            triple: false,
            extra: String::new(),
        }
    }

    pub(super) fn export_ttf(f: &Font, autohint: bool) -> (Vec<u8>, Vec<String>) {
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            autohint,
            ..ExportOptions::ttf(false, true, out.path())
        };
        let r = export(f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let file = r.files.iter().find(|x| x.format == "ttf").unwrap();
        (std::fs::read(&file.path).unwrap(), r.warnings)
    }

    #[derive(Default)]
    struct Points(Vec<(f32, f32)>);
    impl OutlinePen for Points {
        fn move_to(&mut self, x: f32, y: f32) {
            self.0.push((x, y));
        }
        fn line_to(&mut self, x: f32, y: f32) {
            self.0.push((x, y));
        }
        fn quad_to(&mut self, _: f32, _: f32, x: f32, y: f32) {
            self.0.push((x, y));
        }
        fn curve_to(&mut self, _: f32, _: f32, _: f32, _: f32, x: f32, y: f32) {
            self.0.push((x, y));
        }
        fn close(&mut self) {}
    }

    /// The "l"'s on-curve points at `ppem` (pixels) and `location`, hinted by the
    /// TrueType interpreter (monochrome, so x moves too) or not.
    pub(super) fn points_at(
        bytes: &[u8],
        ppem: f32,
        hinted: bool,
        location: LocationRef,
    ) -> Vec<(f32, f32)> {
        let font = skrifa::FontRef::new(bytes).unwrap();
        let outlines = font.outline_glyphs();
        let gid = font.charmap().map('l').unwrap();
        let glyph = outlines.get(gid).unwrap();
        let mut pen = Points::default();
        let size = Size::new(ppem);
        let instance;
        let settings = if hinted {
            let options = HintingOptions {
                engine: Engine::Interpreter,
                target: Target::Mono,
            };
            instance = HintingInstance::new(&outlines, size, location, options).unwrap();
            DrawSettings::hinted(&instance, true)
        } else {
            DrawSettings::unhinted(size, location)
        };
        glyph.draw(settings, &mut pen).unwrap();
        pen.0
    }

    pub(super) fn l_points(bytes: &[u8], ppem: f32, hinted: bool) -> Vec<(f32, f32)> {
        points_at(bytes, ppem, hinted, LocationRef::default())
    }

    /// The "l"'s box at `ppem`: (left, bottom, right, top).
    pub(super) fn l_box(bytes: &[u8], ppem: f32, hinted: bool) -> (f32, f32, f32, f32) {
        let pts = l_points(bytes, ppem, hinted);
        let xs = pts.iter().map(|p| p.0);
        let ys = pts.iter().map(|p| p.1);
        (
            xs.clone().fold(f32::MAX, f32::min),
            ys.clone().fold(f32::MAX, f32::min),
            xs.fold(f32::MIN, f32::max),
            ys.fold(f32::MIN, f32::max),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::tests_support::*;
    use super::*;
    use kernest_core::Zone;

    /// The TrueType zones parameter on the first master, one zone per entry.
    fn with_zones(mut f: Font, zones: &[TtZone]) -> Font {
        f.masters[0]
            .custom_parameters
            .push(ttparams::zones_text(zones).pipe(ttparams::ZONES));
        f
    }
    trait Pipe {
        fn pipe(self, name: &str) -> kernest_core::CustomParameter;
    }
    impl Pipe for String {
        fn pipe(self, name: &str) -> kernest_core::CustomParameter {
            kernest_core::CustomParameter {
                name: name.into(),
                value: self,
                disabled: false,
            }
        }
    }
    fn set(mut f: Font, name: &str, value: &str) -> Font {
        f.info.custom_parameters.push(value.to_string().pipe(name));
        f
    }
    fn zone(name: &str, position: f64, size: f64) -> TtZone {
        TtZone {
            name: name.into(),
            position,
            size,
            ..Default::default()
        }
    }
    /// An "l" whose top node sits at `top`, snapped to whatever zone holds it.
    fn anchored(top: f64) -> Font {
        let mut f = with_l(top, vec![hint(TtHintKind::Anchor, true, [0, 2], None)]);
        f.info.units_per_em = 1000;
        f.masters[0].alignment_zones.clear();
        f
    }
    fn top_at(f: &Font, ppem: f32) -> f32 {
        let (bytes, warnings) = export_ttf(f, false);
        assert!(
            warnings.iter().all(|w| !w.contains("left out")),
            "{warnings:?}"
        );
        l_box(&bytes, ppem, true).3
    }

    #[test]
    fn truetype_zones_replace_the_postscript_ones() {
        // 505 units at 20 ppem is 10.1 px. The zone's flat edge, 480, is 9.6 px.
        assert_eq!(top_at(&anchored(505.0), 20.0), 10.0);
        let zoned = with_zones(anchored(505.0), &[zone("x", 530.0, -40.0)]);
        // 530 units is 10.6 px: the node inside the zone goes to 11.
        assert_eq!(top_at(&zoned, 20.0), 11.0);
    }

    #[test]
    fn a_top_zone_rounds_with_the_threshold_and_deltas_move_it() {
        // 520 units at 20 ppem is 10.4 px.
        let z = zone("top", 520.0, 10.0);
        let f = with_zones(anchored(520.0), std::slice::from_ref(&z));
        assert_eq!(top_at(&f, 20.0), 10.0);
        let pushed = set(f.clone(), ttparams::ROUNDING[0], "0.2");
        assert_eq!(top_at(&pushed, 20.0), 11.0);
        // The x-height takes it twice.
        let x = with_zones(anchored(520.0), &[zone("xHeight", 520.0, 10.0)]);
        assert_eq!(top_at(&set(x, ttparams::ROUNDING[0], "0.06"), 20.0), 11.0);
        // A delta of one pixel at 20 ppem only.
        let key = ttparams::location_key(&f, &f.masters[0].location);
        let delta = TtZone {
            deltas: [(key, [(20, 8)].into())].into(),
            ..z
        };
        let f = with_zones(anchored(520.0), &[delta]);
        assert_eq!(top_at(&f, 20.0), 11.0);
        assert_eq!(top_at(&f, 21.0), 11.0); // 10.92 px, undisturbed
        assert_eq!(top_at(&f, 30.0), 16.0); // 15.6 px
    }

    #[test]
    fn blue_fuzz_widens_zones_and_a_filter_narrows_them() {
        // The node is 3 units above a zone ending at 500.
        let z = zone("z", 540.0, -40.0);
        let f = with_zones(anchored(497.0), std::slice::from_ref(&z));
        assert_eq!(top_at(&f, 20.0), 10.0);
        assert_eq!(top_at(&set(f, ttparams::BLUE_FUZZ, "3"), 20.0), 11.0);
        let elsewhere = TtZone {
            filter: Some("name == \"o\"".into()),
            ..zone("z", 540.0, -60.0)
        };
        let f = with_zones(anchored(497.0), &[elsewhere]);
        assert_eq!(top_at(&f, 20.0), 10.0);
    }

    #[test]
    fn overshoots_are_flattened_below_the_chosen_size() {
        // At 60 ppem the node is 2.4 px above the zone's flat edge: too far for the
        // usual cut-in, unless overshoots are suppressed at that size.
        let f = with_zones(anchored(540.0), &[zone("z", 500.0, 50.0)]);
        assert_eq!(top_at(&f, 60.0), 32.0);
        assert_eq!(
            top_at(&set(f.clone(), ttparams::SUPPRESS_BELOW, "70"), 60.0),
            30.0
        );
        assert_eq!(top_at(&set(f, ttparams::SUPPRESS_BELOW, "50"), 60.0), 32.0);
    }

    #[test]
    fn aligned_and_family_zones_follow_their_reference() {
        // At 20 ppem 470 is 9.4 px and 484 is 9.68 px: apart they round to 9 and
        // 10; aligned, the 0.28 px between them rounds away.
        let zones = [
            zone("cap", 470.0, -10.0),
            TtZone {
                align: Some("cap".into()),
                ..zone("small", 484.0, 10.0)
            },
        ];
        let f = with_zones(anchored(484.0), &zones);
        assert_eq!(top_at(&f, 20.0), 9.0);
        let f = with_zones(anchored(520.0), &[zone("top", 520.0, 10.0)]);
        let family = set(
            f,
            ttparams::ZONES,
            &ttparams::zones_text(&[zone("top", 540.0, 10.0)]),
        );
        let family = set(family, ttparams::FAMILY_THRESHOLD, "24");
        // 540 units: 10.8 px at 20 ppem, 16.2 px (past the limit: 15.6) at 30.
        assert_eq!(top_at(&family, 20.0), 11.0);
        assert_eq!(top_at(&family, 30.0), 16.0);
    }

    #[test]
    fn ignore_vertical_hints_and_no_hints_at_all() {
        let stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        let width = |f: &Font| {
            let (bytes, _) = export_ttf(f, false);
            let b = l_box(&bytes, 11.0, true);
            b.2 - b.0
        };
        let f = with_l(700.0, vec![stem]);
        assert_eq!(width(&f), 1.0);
        let ignored = width(&set(f.clone(), ttparams::IGNORE_VERTICAL, "1"));
        assert!((ignored - 0.88).abs() < 0.02, "{ignored}");
        let off = set(f, ttparams::EXPORT_HINTS, "0");
        let (bytes, _) = export_ttf(&off, true);
        let font = FontRef::new(&bytes).unwrap();
        let has = |t: &[u8; 4]| font.table_data(Tag::new(t)).is_some();
        assert!(!has(b"fpgm") && !has(b"prep"));
    }

    #[test]
    fn a_stem_hint_makes_the_l_one_pixel_wide() {
        // The acceptance check: at 11 ppem the 80-unit stem is 0.88 px unhinted; its
        // stem hint rounds it to a whole pixel, on the grid.
        let stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        let (bytes, warnings) = export_ttf(&with_l(700.0, vec![stem]), false);
        assert!(
            warnings.iter().all(|w| !w.contains("hints")),
            "{warnings:?}"
        );
        let (l, _, r, _) = l_box(&bytes, 11.0, false);
        // (The unhinted outline comes back rounded to 1/64 px.)
        assert!((r - l - 0.88).abs() < 0.02, "{l} {r}");
        let (l, _, r, _) = l_box(&bytes, 11.0, true);
        assert_eq!((l, r), (1.0, 2.0));
        // The glyph has a program, the font a prep and a gasp; no control values
        // were needed.
        let f = FontRef::new(&bytes).unwrap();
        assert!(f.table_data(Tag::new(b"prep")).is_some());
        assert!(f.table_data(Tag::new(b"gasp")).is_some());
        assert!(f.table_data(Tag::new(b"cvt ")).is_none());
        let maxp = f.maxp().unwrap();
        assert!(maxp.max_size_of_instructions().unwrap() > 0);
        assert!(maxp.max_stack_elements().unwrap() >= 2);
    }

    #[test]
    fn stems_use_their_control_value_and_anchors_snap_to_zones() {
        // A 96-unit stem whose control value is 80. Within the cut-in (17/16 px of
        // difference) the control value sets the width: 4 px at 50 ppem, where the
        // stem alone would round to 5 (4.8 px). Beyond it the stem keeps its own
        // width: 10 px at 100 ppem (9.6 px against 8).
        let mut stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        stem.stem = Some(0);
        // The top (y 730) is an overshoot in a zone at 700: up to the cut-in it's
        // drawn at 700. The bottom is anchored too, or the whole glyph would move
        // with the top.
        let top = hint(TtHintKind::Anchor, true, [0, 3], None);
        let bottom = hint(TtHintKind::Anchor, true, [0, 0], None);
        let mut f = with_l(730.0, vec![stem, bottom, top]);
        let id = f.masters[0].id.clone();
        if let Shape::Path(p) = &mut f.glyph_mut("l").unwrap().layer_mut(&id).unwrap().shapes[0] {
            p.nodes[1].x = 196.0;
            p.nodes[2].x = 196.0;
        }
        let m = &mut f.masters[0];
        m.alignment_zones = vec![Zone {
            position: 700.0,
            size: 40.0,
        }];
        m.stems = vec![kernest_core::Stem {
            name: "v".into(),
            horizontal: false,
            value: 80.0,
        }];
        let (bytes, _) = export_ttf(&f, false);
        let cvt = FontRef::new(&bytes)
            .unwrap()
            .table_data(Tag::new(b"cvt "))
            .unwrap();
        // Zone edge and stem.
        assert_eq!(cvt.as_bytes(), &[0x02, 0xBC, 0x00, 0x50]);
        // At 20 ppem the top is 14.6 px: the zone takes it to 14, not 15.
        let (_, b, _, t) = l_box(&bytes, 20.0, true);
        assert_eq!((b, t), (0.0, 14.0));
        let (l, _, r, _) = l_box(&bytes, 11.0, true);
        assert_eq!(r - l, 1.0);
        let (l, _, r, _) = l_box(&bytes, 50.0, true);
        assert_eq!(r - l, 4.0);
        let (l, _, r, _) = l_box(&bytes, 100.0, true);
        assert_eq!(r - l, 10.0);

        // With Autohint on, the manual hints are left out, as in Glyphs.
        let (auto, warnings) = export_ttf(&f, true);
        assert!(
            warnings.iter().any(|w| w.contains("Autohint is on")),
            "{warnings:?}"
        );
        let (plain, _) = export_ttf(&with_l(730.0, Vec::new()), true);
        assert_eq!(l_box(&auto, 50.0, true).1, l_box(&plain, 50.0, true).1);
    }

    #[test]
    fn by_hand_hints_only_the_letters_with_hints_and_off_hints_none() {
        use kernest_core::{Hinting, Sharpness};
        let stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        let mut f = with_l(700.0, vec![stem]);
        let program = |f: &Font, ch: char, tick: bool| {
            let (bytes, _) = export_ttf(f, tick);
            let font = FontRef::new(&bytes).unwrap();
            let gid = font.cmap().unwrap().map_codepoint(ch).unwrap();
            let (glyf, loca) = (font.glyf().unwrap(), font.loca(None).unwrap());
            match loca.get_glyf(gid, &glyf).unwrap().unwrap() {
                Glyph::Simple(s) => s.instructions().to_vec(),
                Glyph::Composite(_) => Vec::new(),
            }
        };
        let set = |f: &mut Font, sharpness| {
            f.info.hinting = Some(Hinting {
                sharpness: Some(sharpness),
                ..Default::default()
            });
        };
        // The font's choice wins over the export's tick.
        set(&mut f, Sharpness::ByHand);
        assert_eq!(program(&f, 'l', true)[0], SVTCA_X);
        assert!(program(&f, 'H', true).is_empty());
        set(&mut f, Sharpness::Automatic);
        assert!(!program(&f, 'H', false).is_empty());
        set(&mut f, Sharpness::Off);
        assert!(program(&f, 'l', true).is_empty());
        assert!(program(&f, 'H', true).is_empty());
    }

    #[test]
    fn manual_hints_replace_the_autohinters_for_their_glyphs_only() {
        let stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        let f = with_l(700.0, vec![stem]);
        let (plain, _) = export_ttf(&with_l(700.0, Vec::new()), true);
        let (bytes, warnings) = export_ttf(&f, true);
        assert!(
            warnings.iter().any(|w| w.contains("Autohint is on")),
            "{warnings:?}"
        );
        let program = |bytes: &[u8], ch: char| {
            let font = FontRef::new(bytes).unwrap();
            let gid = font.cmap().unwrap().map_codepoint(ch).unwrap();
            let (glyf, loca) = (font.glyf().unwrap(), font.loca(None).unwrap());
            match loca.get_glyf(gid, &glyf).unwrap().unwrap() {
                Glyph::Simple(s) => s.instructions().to_vec(),
                Glyph::Composite(_) => Vec::new(),
            }
        };
        // Autohinted: exactly what the autohinter makes, manual hints or not.
        assert_eq!(program(&bytes, 'H'), program(&plain, 'H'));
        assert_eq!(program(&bytes, 'l'), program(&plain, 'l'));
        // Without it: the manual program only (y has no hints: x only).
        let (bytes, _) = export_ttf(&f, false);
        let l = program(&bytes, 'l');
        assert_eq!(l[0], SVTCA_X);
        assert_eq!(l.last(), Some(&IUP_X));
        assert!(program(&bytes, 'H').is_empty());
        let (l, _, r, _) = l_box(&bytes, 11.0, true);
        assert_eq!(r - l, 1.0);
    }

    #[test]
    fn triple_stems_keep_a_pixel_between_them() {
        // Three 40-unit bars with 20-unit gaps: under a pixel at 20 ppem.
        let bar = |y: f64| vec![(100.0, y), (400.0, y), (400.0, y + 40.0), (100.0, y + 40.0)];
        let hints: Vec<TtHint> = (0..3)
            .map(|p| {
                let mut h = hint(TtHintKind::Stem, true, [p, 0], Some([p, 3]));
                h.triple = true;
                h
            })
            .collect();
        let mut f = with_l(700.0, hints);
        let id = f.masters[0].id.clone();
        let layer = f.glyph_mut("l").unwrap().layer_mut(&id).unwrap();
        layer.shapes = [0.0, 60.0, 120.0]
            .iter()
            .map(|&y| {
                Shape::Path(kernest_core::Path {
                    name: String::new(),
                    closed: true,
                    nodes: bar(y)
                        .into_iter()
                        .map(|(x, y)| kernest_core::Node::new(x, y, NodeKind::Line))
                        .collect(),
                    locked: false,
                    stroke: None,
                    mask: false,
                })
            })
            .collect();
        let (bytes, warnings) = export_ttf(&f, false);
        assert!(
            warnings.iter().all(|w| !w.contains("left out")),
            "{warnings:?}"
        );
        let pts = points_at(&bytes, 20.0, true, Default::default());
        let mut ys: Vec<f32> = pts.iter().map(|p| p.1).collect();
        ys.sort_by(f32::total_cmp);
        ys.dedup();
        assert_eq!(ys.len(), 6, "{ys:?}");
        for gap in [(1, 2), (3, 4)] {
            assert!(ys[gap.1] - ys[gap.0] >= 1.0, "{ys:?}");
        }
    }

    #[test]
    fn hints_that_cant_be_compiled_are_named() {
        // A node that isn't there (the hint was set on another outline).
        let stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 9]));
        let (_, warnings) = export_ttf(&with_l(700.0, vec![stem]), false);
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("manual TrueType hints left out of 1 glyph (l)")),
            "{warnings:?}"
        );
    }

    #[test]
    fn a_delta_moves_its_node_at_that_size_only() {
        // The ticket's check: a delta at 13 ppem moves the top right node up half a
        // pixel at 13 ppem, and at no other size.
        let mut delta = hint(TtHintKind::Delta, true, [0, 2], None);
        delta.extra = "settings = { ppm = { 13 = { y = 0.5; }; 14 = \"-0.25\"; }; };\n".into();
        let anchor = |n| hint(TtHintKind::Anchor, true, [0, n], None);
        let hints = vec![anchor(0), anchor(2), anchor(3), delta];
        let (bytes, warnings) = export_ttf(&with_l(700.0, hints), false);
        assert!(
            warnings.iter().all(|w| !w.contains("hints")),
            "{warnings:?}"
        );
        let top_right = |ppem: f32| {
            let pts = l_points(&bytes, ppem, true);
            let x = pts.iter().map(|p| p.0).fold(f32::MIN, f32::max);
            pts.iter()
                .filter(|p| p.0 == x)
                .map(|p| p.1)
                .fold(f32::MIN, f32::max)
        };
        let top_left = |ppem: f32| {
            let pts = l_points(&bytes, ppem, true);
            let x = pts.iter().map(|p| p.0).fold(f32::MAX, f32::min);
            pts.iter()
                .filter(|p| p.0 == x)
                .map(|p| p.1)
                .fold(f32::MIN, f32::max)
        };
        // 700 units: 8.4 px at 12 (8), 9.1 at 13 (9), 9.8 at 14 (10).
        assert_eq!((top_left(12.0), top_right(12.0)), (8.0, 8.0));
        assert_eq!((top_left(13.0), top_right(13.0)), (9.0, 9.5));
        assert_eq!((top_left(14.0), top_right(14.0)), (10.0, 9.75));
        assert_eq!((top_left(15.0), top_right(15.0)), (11.0, 11.0));
    }

    #[test]
    fn delta_steps_reach_their_shift() {
        let mut a = Asm::default();
        delta(&mut a, DELTAP1, 3, 13, 0.5);
        // SDB 13, SDS 4 (1/16 px: 8 steps), then step 8 → code 15.
        assert_eq!(
            a.code,
            vec![0xB0, 13, SDB, 0xB0, 4, SDS, 0xB2, 15, 3, 1, DELTAP1]
        );
        let mut b = Asm::default();
        delta(&mut b, DELTAP1, 3, 20, -2.0);
        // 2 px in 8 steps of 1/4 px: SDS 2, step -8 → code 0.
        assert_eq!(&b.code[3..5], &[0xB0, 2]);
        assert_eq!(b.code[7], 0);
        let mut c = Asm::default();
        delta(&mut c, DELTAP1, 3, 300, 1.0);
        delta(&mut c, DELTAP1, 3, 12, 0.001);
        assert!(c.code.is_empty());
    }

    #[test]
    fn a_huge_hinting_limit_still_hints() {
        let stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        let mut f = with_l(700.0, vec![stem]);
        f.info.hinting = Some(kernest_core::Hinting {
            hinting_limit: Some(40000),
            ..Default::default()
        });
        let (bytes, _) = export_ttf(&f, false);
        let (l, _, r, _) = l_box(&bytes, 11.0, true);
        assert_eq!((l, r), (1.0, 2.0));
    }

    #[test]
    fn bytecode_pushes_bytes_or_words() {
        let mut a = Asm::default();
        a.push(&[1, 2]);
        a.op(SRP0, 1);
        a.push(&[300]);
        assert_eq!(a.code, vec![0xB1, 1, 2, SRP0, 0xB8, 0x01, 0x2C]);
        assert_eq!((a.depth, a.max_depth), (2, 2));
        let mut b = Asm::default();
        b.push(&(0..10).collect::<Vec<_>>());
        assert_eq!(&b.code[..2], &[0x40, 10]);
    }
}

#[cfg(test)]
mod more_tests {
    use super::tests_support::*;
    use super::*;
    use skrifa::MetadataProvider;

    #[test]
    fn interpolate_align_and_diagonal_hints() {
        // An "l" with a node halfway up each side: anchor the bottom and the top,
        // interpolate the right middle node (rounding down), align the left one to it.
        let six = [
            (100.0, 0.0),
            (180.0, 0.0),
            (180.0, 400.0),
            (180.0, 700.0),
            (100.0, 700.0),
            (100.0, 400.0),
        ];
        let mut interp = hint(TtHintKind::Interpolate, true, [0, 2], None);
        interp.other1 = Some([0, 1]);
        interp.other2 = Some([0, 3]);
        interp.rounding = TtRounding::RoundDown;
        let mut align = hint(TtHintKind::Align, true, [0, 2], Some([0, 5]));
        align.rounding = TtRounding::DontRound;
        let hints = vec![
            hint(TtHintKind::Anchor, true, [0, 0], None),
            hint(TtHintKind::Anchor, true, [0, 3], None),
            interp,
            align,
        ];
        let (bytes, warnings) = export_ttf(&with_nodes(&six, hints), false);
        assert!(
            warnings.iter().all(|w| !w.contains("hints")),
            "{warnings:?}"
        );
        // At 11 ppem the top is 7.7 px, anchored at 8; between it and the bottom the
        // middle (4.4 px) is interpolated to 4.57, rounded down to 4 (not up to 5),
        // and the left middle node follows it.
        let pts = l_points(&bytes, 11.0, true);
        assert_eq!(pts.iter().map(|p| p.1).fold(f32::MIN, f32::max), 8.0);
        let middle: Vec<f32> = pts
            .iter()
            .filter(|p| p.1 > 1.0 && p.1 < 7.0)
            .map(|p| p.1)
            .collect();
        assert_eq!(middle, vec![4.0, 4.0], "{pts:?}");

        // A slanted stem: the left edge from (100, 0) to (300, 700), the right one 80
        // units further right. Across the stem that's 76.9 units, 0.85 px at 11 ppem;
        // the diagonal hint makes it a whole pixel.
        let slant = [(100.0, 0.0), (180.0, 0.0), (380.0, 700.0), (300.0, 700.0)];
        let mut diag = hint(TtHintKind::Diagonal, false, [0, 0], Some([0, 3]));
        diag.other1 = Some([0, 2]);
        diag.other2 = Some([0, 1]);
        let (bytes, warnings) = export_ttf(&with_nodes(&slant, vec![diag]), false);
        assert!(
            warnings.iter().all(|w| !w.contains("hints")),
            "{warnings:?}"
        );
        let across = |pts: &[(f32, f32)]| {
            // Distance from the right edge's nodes to the line through the left one.
            let find = |x: f32, y: f32| {
                *pts.iter()
                    .min_by(|a, b| {
                        let d = |p: &&(f32, f32)| (p.0 - x).abs() + (p.1 - y).abs();
                        d(a).total_cmp(&d(b))
                    })
                    .unwrap()
            };
            let (a, b) = (find(1.1, 0.0), find(3.3, 7.7));
            let (c, d) = (find(1.98, 0.0), find(4.18, 7.7));
            let len = (b.0 - a.0).hypot(b.1 - a.1);
            let dist =
                |p: (f32, f32)| ((b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)).abs() / len;
            (dist(c), dist(d))
        };
        let (c, d) = across(&l_points(&bytes, 11.0, false));
        assert!(
            (c - 0.85).abs() < 0.03 && (d - 0.85).abs() < 0.03,
            "{c} {d}"
        );
        let (c, d) = across(&l_points(&bytes, 11.0, true));
        assert!((c - 1.0).abs() < 0.03 && (d - 1.0).abs() < 0.03, "{c} {d}");

        // An edge that runs along the direction the hint moves nodes in can't work.
        let mut flat = hint(TtHintKind::Diagonal, false, [0, 0], Some([0, 1]));
        flat.other1 = Some([0, 3]);
        flat.other2 = Some([0, 2]);
        let (_, warnings) = export_ttf(&with_nodes(&slant, vec![flat]), false);
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("too close to the direction")),
            "{warnings:?}"
        );
    }

    /// Regular and Bold masters: the "l" stem is 80 units in Regular and 110 in
    /// Bold; the masters' vertical stem is 80 and `bold_stem` (none: no stems).
    fn two_master_l(bold_stem: Option<f64>) -> Font {
        let mut stem = hint(TtHintKind::Stem, false, [0, 0], Some([0, 1]));
        stem.stem = Some(0);
        let mut f = with_l(700.0, vec![stem]);
        f.masters[0].stems = vec![kernest_core::Stem {
            name: "v".into(),
            horizontal: false,
            value: 80.0,
        }];
        let wght = kernest_core::Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let f = kernest_core::structure::set_axes(&f, vec![wght]).unwrap();
        let (mut f, bold) = kernest_core::structure::add_master(
            &f,
            "m01",
            "Bold",
            &std::collections::BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        if let Shape::Path(p) = &mut f.glyph_mut("l").unwrap().layer_mut(&bold).unwrap().shapes[0] {
            p.nodes[1].x = 210.0;
            p.nodes[2].x = 210.0;
        }
        let m = f.masters.iter_mut().find(|m| m.id == bold).unwrap();
        m.stems = bold_stem
            .map(|value| {
                vec![kernest_core::Stem {
                    name: "v".into(),
                    horizontal: false,
                    value,
                }]
            })
            .unwrap_or_default();
        f
    }

    fn variable_ttf(f: &Font, autohint: bool) -> (Vec<u8>, Vec<String>) {
        let out = tempfile::tempdir().unwrap();
        let opts = ExportOptions {
            autohint,
            ..ExportOptions::ttf(true, false, out.path())
        };
        let r = export(f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let file = r.files.iter().find(|x| x.kind == "variable").unwrap();
        (std::fs::read(&file.path).unwrap(), r.warnings)
    }

    /// The "l"'s width at 22 ppem, in Regular and in Bold.
    fn widths(bytes: &[u8]) -> (f32, f32) {
        let font = skrifa::FontRef::new(bytes).unwrap();
        let bold = font.axes().location([("wght", 700.0)]);
        let width = |loc: skrifa::instance::LocationRef| {
            let pts = points_at(bytes, 22.0, true, loc);
            let xs = pts.iter().map(|p| p.0);
            xs.clone().fold(f32::MIN, f32::max) - xs.fold(f32::MAX, f32::min)
        };
        (width(Default::default()), width((&bold).into()))
    }

    #[test]
    fn variable_fonts_vary_their_control_values() {
        // Bold's stem control value is 120 (2.64 px at 22 ppem, so 3 px); its "l" is
        // 110 (2.42 px), within the cut-in, so it takes the control value: 3 px.
        // Without cvar it would take Regular's 80 (1.76 px: 2), and measured alone
        // it would be 2 too. Regular stays 2.
        let (bytes, _) = variable_ttf(&two_master_l(Some(120.0)), false);
        let font = FontRef::new(&bytes).unwrap();
        assert_eq!(
            font.table_data(Tag::new(b"cvt ")).unwrap().as_bytes(),
            &[0, 80]
        );
        let cvar = font.table_data(Tag::new(b"cvar")).unwrap();
        let tuples = crate::cvar::read_tuples(cvar.as_bytes(), 1, 1).unwrap();
        assert_eq!(tuples.len(), 1);
        assert_eq!(
            (tuples[0].peak.clone(), tuples[0].deltas.clone()),
            (vec![16384], vec![40])
        );
        assert_eq!(widths(&bytes), (2.0, 3.0));

        // With Autohint on, the manual hints are left out, as in Glyphs.
        let (_, warnings) = variable_ttf(&two_master_l(Some(120.0)), true);
        assert!(
            warnings.iter().any(|w| w.contains("Autohint is on")),
            "{warnings:?}"
        );

        // Masters whose stems don't match up: measured, so Bold is 2.
        let (bytes, _) = variable_ttf(&two_master_l(None), false);
        assert!(FontRef::new(&bytes)
            .unwrap()
            .table_data(Tag::new(b"cvt "))
            .is_none());
        assert_eq!(widths(&bytes), (2.0, 2.0));
    }

    #[test]
    fn our_variations_join_a_cvar_already_there() {
        // A variable font with two control values and a cvar the way the autohinter
        // writes it: shared point numbers meaning "all points", deltas 5 and -5 at
        // Bold.
        let f = two_master_l(Some(120.0));
        let mut plain_font = f.clone();
        let id = plain_font.masters[0].id.clone();
        plain_font
            .glyph_mut("l")
            .unwrap()
            .layer_mut(&id)
            .unwrap()
            .tt_hints
            .clear();
        let (plain, _) = variable_ttf(&plain_font, false);
        let with_cvt = crate::hint::put_table(&plain, b"cvt ", &[0, 100, 0, 200]).unwrap();
        let mut cvar = vec![0, 1, 0, 0, 0x80, 0x01, 0, 14];
        cvar.extend([0, 3, 0x80, 0x00, 0x40, 0x00]);
        cvar.extend([0x00, 0x01, 5, 0xFB]);
        let bytes = crate::hint::put_table(&with_cvt, b"cvar", &cvar).unwrap();

        let out = add_manual_hints(&bytes, &f, None, None, true)
            .unwrap()
            .unwrap();
        let font = FontRef::new(&out.bytes).unwrap();
        assert_eq!(
            font.table_data(Tag::new(b"cvt ")).unwrap().as_bytes(),
            &[0, 100, 0, 200, 0, 80]
        );
        let tuples =
            crate::cvar::read_tuples(font.table_data(Tag::new(b"cvar")).unwrap().as_bytes(), 3, 1)
                .unwrap();
        let summary: Vec<(Vec<u16>, Vec<i16>)> = tuples
            .iter()
            .map(|t| (t.points.clone(), t.deltas.clone()))
            .collect();
        assert_eq!(
            summary,
            vec![(vec![0, 1], vec![5, -5]), (vec![2], vec![40])]
        );
        assert_eq!(widths(&out.bytes), (2.0, 3.0));

        // A cvar that can't be read: no control values, measured instead.
        let broken = crate::hint::put_table(&with_cvt, b"cvar", &[0, 1, 0, 0, 0, 1]).unwrap();
        let out = add_manual_hints(&broken, &f, None, None, true)
            .unwrap()
            .unwrap();
        let font = FontRef::new(&out.bytes).unwrap();
        assert_eq!(
            font.table_data(Tag::new(b"cvt ")).unwrap().as_bytes(),
            &[0, 100, 0, 200]
        );
        assert_eq!(widths(&out.bytes), (2.0, 2.0));
    }

    #[test]
    fn hints_on_handles_are_named() {
        // A hint on one of o's handles (o is drawn with cubic curves).
        let mut f = two_master_l(Some(120.0));
        let id = f.masters[0].id.clone();
        let o = f.glyph_mut("o").unwrap().layer_mut(&id).unwrap();
        let Shape::Path(p) = &o.shapes[0] else {
            panic!("o has a path")
        };
        assert!(p.nodes.iter().any(|n| n.kind == NodeKind::Curve));
        let handle = p
            .nodes
            .iter()
            .position(|n| n.kind == NodeKind::OffCurve)
            .unwrap();
        o.tt_hints = vec![hint(TtHintKind::Anchor, true, [0, handle], None)];
        let (_, warnings) = variable_ttf(&f, false);
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("(o): a hint is on a handle")),
            "{warnings:?}"
        );
    }

    #[test]
    fn hints_come_from_the_chosen_master() {
        // Bold has no hints of its own, so it borrows Regular's, unless the font
        // says hints come from Bold.
        let mut f = two_master_l(Some(110.0));
        let bold = f.masters[1].id.clone();
        let l = f.glyph_mut("l").unwrap();
        l.layer_mut(&bold).unwrap().tt_hints.clear();
        let location = f.masters[1].location.clone();
        let location = kernest_core::designspace::normalize(&f, &location);
        let (ttf, _) = variable_ttf(&f, false);
        let chosen = {
            let mut f = f;
            f.info
                .custom_parameters
                .push(kernest_core::CustomParameter {
                    name: ttparams::MAIN_MASTER.into(),
                    value: bold,
                    disabled: false,
                });
            f
        };
        let (other, _) = variable_ttf(&chosen, false);
        assert!(location.values().any(|&v| v == 1.0));
        let width = |b: &[u8]| {
            let b = l_box(b, 11.0, true);
            b.2 - b.0
        };
        assert_eq!(width(&ttf), 1.0);
        assert!((width(&other) - 0.88).abs() < 0.02);
    }
}
