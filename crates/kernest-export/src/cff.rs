//! PostScript-flavoured OpenType (`.otf`): a CFF table built from the source's cubic
//! outlines, swapped into the TrueType font fontc compiled (which provides every other
//! table: cmap, metrics, names, GSUB/GPOS…).
//!
//! The outlines are written unhinted, one operator per segment, with no subroutines.
//! That keeps the table simple and exact; files are a little larger than a fully
//! optimised CFF.

use std::collections::{BTreeMap, HashMap};

use norad::{Glyph, PointType};
use write_fonts::read::ps::Sid;
use write_fonts::read::{FontRef, TableProvider};
use write_fonts::types::Tag;
use write_fonts::FontBuilder;

use crate::charstring::{self, Format, GlyphOps, Ops};

pub(crate) type Pt = (f64, f64);

/// One closed contour: a start point and the segments that follow it.
pub(crate) struct Contour {
    pub(crate) start: Pt,
    pub(crate) segs: Vec<Seg>,
}

pub(crate) enum Seg {
    Line(Pt),
    Cubic(Pt, Pt, Pt),
}

pub(crate) fn apply(t: &[f64; 6], (x, y): Pt) -> Pt {
    (t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5])
}

pub(crate) fn compose(o: &[f64; 6], i: &[f64; 6]) -> [f64; 6] {
    [
        o[0] * i[0] + o[2] * i[1],
        o[1] * i[0] + o[3] * i[1],
        o[0] * i[2] + o[2] * i[3],
        o[1] * i[2] + o[3] * i[3],
        o[0] * i[4] + o[2] * i[5] + o[4],
        o[1] * i[4] + o[3] * i[5] + o[5],
    ]
}

fn lerp(a: Pt, b: Pt, t: f64) -> Pt {
    (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t)
}

/// A quadratic piece as a cubic (exact).
fn quad_to_cubic(p0: Pt, q: Pt, p2: Pt) -> Seg {
    Seg::Cubic(lerp(p0, q, 2.0 / 3.0), lerp(p2, q, 2.0 / 3.0), p2)
}

/// A closed contour from its points (UFO point types), starting on an on-curve point;
/// quadratic splines become cubics. `None` for open paths, which CFF can't hold.
pub(crate) fn ring_contour(pts: Vec<(PointType, Pt)>) -> Option<Contour> {
    if pts.is_empty() || pts[0].0 == PointType::Move {
        return None; // CFF has no open paths
    }
    // Start on an on-curve point; an all-off-curve (TrueType) contour starts at the
    // implied midpoint of its last and first points.
    let (start, ring): (Pt, Vec<(PointType, Pt)>) =
        match pts.iter().position(|(k, _)| *k != PointType::OffCurve) {
            Some(i) => {
                let mut r = pts[i + 1..].to_vec();
                r.extend_from_slice(&pts[..=i]);
                (pts[i].1, r)
            }
            None => {
                let s = lerp(pts[pts.len() - 1].1, pts[0].1, 0.5);
                let mut r = pts.clone();
                r.push((PointType::QCurve, s));
                (s, r)
            }
        };
    let mut segs = Vec::new();
    let mut cur = start;
    let mut offs: Vec<Pt> = Vec::new();
    for (kind, p) in ring {
        match kind {
            PointType::OffCurve => offs.push(p),
            PointType::Curve if offs.len() >= 2 => {
                segs.push(Seg::Cubic(offs[0], offs[offs.len() - 1], p));
                offs.clear();
                cur = p;
            }
            PointType::Curve | PointType::QCurve if !offs.is_empty() => {
                // Quadratic spline: implied on-curve points between handles.
                for (k, q) in offs.iter().enumerate() {
                    let end = match offs.get(k + 1) {
                        Some(next) => lerp(*q, *next, 0.5),
                        None => p,
                    };
                    segs.push(quad_to_cubic(cur, *q, end));
                    cur = end;
                }
                offs.clear();
            }
            _ => {
                segs.push(Seg::Line(p));
                offs.clear();
                cur = p;
            }
        }
    }
    Some(Contour { start, segs })
}

/// Every closed contour of `g` with components decomposed, transformed by `t`.
fn contours(ufo: &norad::Font, g: &Glyph, t: [f64; 6], depth: usize, out: &mut Vec<Contour>) {
    if depth > 32 {
        return;
    }
    for c in &g.contours {
        let pts: Vec<(PointType, Pt)> = c
            .points
            .iter()
            .map(|p| (p.typ, apply(&t, (p.x, p.y))))
            .collect();
        if let Some(c) = ring_contour(pts) {
            out.push(c);
        }
    }
    for comp in &g.components {
        let ct = &comp.transform;
        let inner = [
            ct.x_scale,
            ct.xy_scale,
            ct.yx_scale,
            ct.y_scale,
            ct.x_offset,
            ct.y_offset,
        ];
        if let Some(base) = ufo.get_glyph(comp.base.as_str()) {
            contours(ufo, base, compose(&t, &inner), depth + 1, out);
        }
    }
}

/// A Type 2 charstring / DICT integer operand.
pub(crate) fn int(v: i32, out: &mut Vec<u8>) {
    match v {
        -107..=107 => out.push((v + 139) as u8),
        108..=1131 => {
            let w = v - 108;
            out.extend([((w >> 8) + 247) as u8, (w & 0xff) as u8]);
        }
        -1131..=-108 => {
            let w = -v - 108;
            out.extend([((w >> 8) + 251) as u8, (w & 0xff) as u8]);
        }
        _ => {
            let v = v.clamp(-32768, 32767) as i16;
            out.push(28);
            out.extend(v.to_be_bytes());
        }
    }
}

/// A DICT integer that always takes five bytes, so offsets can be filled in later.
pub(crate) fn int5(v: i32, out: &mut Vec<u8>) {
    out.push(29);
    out.extend(v.to_be_bytes());
}

pub(crate) fn op(code: u8, out: &mut Vec<u8>) {
    out.push(code);
}

/// The charstring for one glyph, and its points' bounds.
/// A glyph's plain operations (rmoveto / rlineto / rrcurveto with relative, rounded
/// operands) and the bounds of its points.
/// Whether two curves, as the points p0 a b p1 c d p2, form a flex (Type 1 spec,
/// 8.3): their outer ends level (or plumb), the joint between them an extreme of
/// that direction (its handles level with it) no more than 20 units off the line
/// through the ends, and lying between them.
fn is_flex(p: &[(i32, i32); 7], scale: i32) -> bool {
    let check = |along: fn((i32, i32)) -> i32, across: fn((i32, i32)) -> i32| {
        let depth = (across(p[3]) - across(p[0])).abs();
        let (a0, a3, a6) = (along(p[0]), along(p[3]), along(p[6]));
        across(p[0]) == across(p[6])
            && across(p[2]) == across(p[3])
            && across(p[4]) == across(p[3])
            && (scale..=20 * scale).contains(&depth)
            && ((a0 < a3 && a3 < a6) || (a0 > a3 && a3 > a6))
    };
    check(|q| q.0, |q| q.1) || check(|q| q.1, |q| q.0)
}

/// Flex depth: the size (in 1/100 device pixel) below which the flex is drawn flat.
const FLEX_DEPTH: i32 = 50;

/// Operands are in steps of `1 / scale` font units; the bounds are whole units.
fn glyph_ops(contours: &[Contour], flex: bool, scale: i32) -> (Ops, Option<[i32; 4]>) {
    let mut ops: Ops = Vec::new();
    let mut bounds: Option<[i32; 4]> = None;
    let mut grow = |x: i32, y: i32| {
        let b = bounds.get_or_insert([x, y, x, y]);
        b[0] = b[0].min(x);
        b[1] = b[1].min(y);
        b[2] = b[2].max(x);
        b[3] = b[3].max(y);
    };
    let s = f64::from(scale);
    let r = |p: Pt| ((p.0 * s).round() as i32, (p.1 * s).round() as i32);
    let (mut px, mut py) = (0, 0);
    for c in contours {
        let (sx, sy) = r(c.start);
        ops.push((21, vec![vec![sx - px], vec![sy - py]]));
        grow(sx, sy);
        (px, py) = (sx, sy);
        let n = c.segs.len();
        let mut i = 0;
        while i < n {
            let s = &c.segs[i];
            i += 1;
            match s {
                Seg::Line(p) => {
                    let (x, y) = r(*p);
                    // The path closes itself with a line back to its start.
                    if i == n && (x, y) == (sx, sy) {
                        continue;
                    }
                    ops.push((5, vec![vec![x - px], vec![y - py]]));
                    grow(x, y);
                    (px, py) = (x, y);
                }
                Seg::Cubic(a, b, p) => {
                    // Two shallow curves in a row may become one flex (SMO-71).
                    if let (true, Some(Seg::Cubic(c2, d2, p2))) = (flex, c.segs.get(i)) {
                        let pts = [(px, py), r(*a), r(*b), r(*p), r(*c2), r(*d2), r(*p2)];
                        if is_flex(&pts, scale) {
                            let mut args = Vec::with_capacity(13);
                            for &(x, y) in &pts[1..] {
                                args.push(vec![x - px]);
                                args.push(vec![y - py]);
                                grow(x, y);
                                (px, py) = (x, y);
                            }
                            args.push(vec![FLEX_DEPTH * scale]);
                            ops.push((charstring::FLEX, args));
                            i += 1;
                            continue;
                        }
                    }
                    let mut args = Vec::with_capacity(6);
                    for q in [*a, *b, *p] {
                        let (x, y) = r(q);
                        args.push(vec![x - px]);
                        args.push(vec![y - py]);
                        grow(x, y);
                        (px, py) = (x, y);
                    }
                    ops.push((8, args));
                }
            }
        }
    }
    let whole = |b: [i32; 4]| {
        let up = |v: i32| v.div_euclid(scale) + i32::from(v.rem_euclid(scale) != 0);
        [
            b[0].div_euclid(scale),
            b[1].div_euclid(scale),
            up(b[2]),
            up(b[3]),
        ]
    };
    (ops, bounds.map(whole))
}

/// The CFF string id (SID) of each standard string, such as "A" or "exclam".
fn standard_sids() -> HashMap<&'static [u8], u16> {
    (0..391u16)
        .filter_map(|i| Sid::new(i).resolve_standard().ok().map(|s| (s, i)))
        .collect()
}

/// A charset in format 2: runs of consecutive string ids (gid 0, .notdef, is implied).
fn charset_ranges(sids: &[u16]) -> Vec<u8> {
    let mut out = vec![2u8];
    let mut i = 0;
    while i < sids.len() {
        let mut j = i;
        while j + 1 < sids.len() && sids[j + 1] == sids[j] + 1 {
            j += 1;
        }
        out.extend(sids[i].to_be_bytes());
        out.extend(((j - i) as u16).to_be_bytes());
        i = j + 1;
    }
    out
}

/// The most common value (the smallest among ties), or 0.
pub(crate) fn most_common(values: &[i32]) -> i32 {
    let mut counts: BTreeMap<i32, usize> = BTreeMap::new();
    for v in values {
        *counts.entry(*v).or_default() += 1;
    }
    counts
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0)))
        .map(|(v, _)| v)
        .unwrap_or(0)
}

/// A CFF INDEX of `items`.
fn index(items: &[Vec<u8>]) -> Vec<u8> {
    if items.is_empty() {
        return vec![0, 0];
    }
    let total: usize = items.iter().map(Vec::len).sum::<usize>() + 1;
    let off_size: u8 = match total {
        0..=0xff => 1,
        0x100..=0xffff => 2,
        0x10000..=0xff_ffff => 3,
        _ => 4,
    };
    let mut out = Vec::with_capacity(3 + (items.len() + 1) * off_size as usize + total);
    out.extend((items.len() as u16).to_be_bytes());
    out.push(off_size);
    let mut offset = 1usize;
    let push = |out: &mut Vec<u8>, v: usize| {
        let b = (v as u32).to_be_bytes();
        out.extend(&b[4 - off_size as usize..]);
    };
    push(&mut out, offset);
    for it in items {
        offset += it.len();
        push(&mut out, offset);
    }
    for it in items {
        out.extend(it);
    }
    out
}

/// Builds a CFF table for the glyphs in `order` (glyph ids follow it), taking outlines
/// from `ufo` and advance widths from `widths`.
pub fn build_cff(
    ufo: &norad::Font,
    order: &[String],
    widths: &[u16],
    ps_name: &str,
    full_name: &str,
    family_name: &str,
) -> Result<Vec<u8>, String> {
    build_cff_with(ufo, order, widths, ps_name, full_name, family_name, true)
}

/// [`build_cff`], with size optimisation (compact operators, subroutines) on or off.
pub(crate) fn build_cff_with(
    ufo: &norad::Font,
    order: &[String],
    widths: &[u16],
    ps_name: &str,
    full_name: &str,
    family_name: &str,
    optimize: bool,
) -> Result<Vec<u8>, String> {
    build_cff_noted(
        ufo,
        order,
        widths,
        ps_name,
        full_name,
        family_name,
        optimize,
    )
    .map(|(t, _)| t)
}

/// The CID-keyed settings the UFO carries (`com.kernest.cid`, SMO-59), if any.
fn cid_settings(ufo: &norad::Font) -> Option<kernest_core::CidSettings> {
    let d = ufo.lib.get("com.kernest.cid")?.as_dictionary()?;
    let text = |k: &str| d.get(k).and_then(|v| v.as_string()).map(String::from);
    let map = d
        .get("map")
        .and_then(|v| v.as_dictionary())
        .map(|m| {
            m.iter()
                .filter_map(|(k, v)| {
                    let n = v.as_unsigned_integer()?;
                    Some((k.clone(), u32::try_from(n).ok()?))
                })
                .collect()
        })
        .unwrap_or_default();
    Some(kernest_core::CidSettings {
        registry: text("registry")?,
        ordering: text("ordering")?,
        supplement: d
            .get("supplement")
            .and_then(|v| v.as_unsigned_integer())
            .and_then(|n| u32::try_from(n).ok())?,
        map,
    })
}

/// [`build_cff_with`], also returning notes for the export report (glyphs that had
/// to be given a CID). With CID settings in the UFO the table is CID-keyed: a ROS in
/// the Top DICT, a charset of CIDs, and one Font DICT (FDArray / FDSelect) holding
/// the Private DICT.
pub(crate) fn build_cff_noted(
    ufo: &norad::Font,
    order: &[String],
    widths: &[u16],
    ps_name: &str,
    full_name: &str,
    family_name: &str,
    optimize: bool,
) -> Result<(Vec<u8>, Vec<String>), String> {
    // Strings: standard names use their built-in ids; others get ids from 391 up.
    let standard = standard_sids();
    let mut strings: Vec<Vec<u8>> = Vec::new();
    let mut sid = |s: &str| -> u16 {
        if let Some(&i) = standard.get(s.as_bytes()) {
            return i;
        }
        strings.push(s.as_bytes().to_vec());
        390 + strings.len() as u16
    };
    let full_sid = sid(full_name);
    let family_sid = sid(family_name);
    // With production names the compiled font's names differ from the UFO's;
    // public.postscriptNames maps UFO name → compiled name, so invert it for lookups.
    let to_source: HashMap<String, String> = ufo
        .lib
        .get("public.postscriptNames")
        .and_then(|v| v.as_dictionary())
        .map(|d| {
            d.iter()
                .filter_map(|(k, v)| v.as_string().map(|s| (s.to_string(), k.clone())))
                .collect()
        })
        .unwrap_or_default();
    // SMO-59: CID keying. Each glyph's CID comes from the Kernest glyph name.
    let cid = cid_settings(ufo);
    let (cids, notes) = match &cid {
        Some(c) => {
            let names: Vec<String> = order
                .iter()
                .map(|n| to_source.get(n).unwrap_or(n).clone())
                .collect();
            kernest_core::cid::assign(&names, c)?
        }
        None => (Vec::new(), Vec::new()),
    };
    let ros_sids = cid.as_ref().map(|c| {
        (
            sid(&c.registry),
            sid(&c.ordering),
            c.supplement,
            sid(ps_name),
        )
    });

    // The most common width is the default (left out of charstrings) and the base
    // the others are written relative to.
    let widths: Vec<i32> = (0..order.len())
        .map(|gid| i32::from(*widths.get(gid).unwrap_or(&0)))
        .collect();
    let (default_width, nominal_width) = if optimize {
        let w = most_common(&widths);
        (w, w)
    } else {
        (0, 0)
    };

    let mut glyphs = Vec::with_capacity(order.len());
    let mut glyph_sids = Vec::with_capacity(order.len());
    let mut bbox: Option<[i32; 4]> = None;
    let hint_map = crate::cffhint::glyph_hints(ufo);
    let flex = ufo
        .lib
        .get("com.kernest.flex")
        .and_then(|v| v.as_boolean())
        .unwrap_or(false);
    // `Grid Spacing` below 1 keeps coordinates to hundredths of a unit.
    let fine = ufo
        .lib
        .get("com.kernest.fineCoordinates")
        .and_then(|v| v.as_boolean())
        .unwrap_or(false);
    let scale = if fine { 100 } else { 1 };
    for (gid, name) in order.iter().enumerate() {
        let source = to_source.get(name).unwrap_or(name);
        let g = ufo
            .get_glyph(source.as_str())
            .ok_or_else(|| format!("glyph \"{source}\" is missing from the source"))?;
        let mut cs = Vec::new();
        contours(ufo, g, [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], 0, &mut cs);
        let (ops, b) = glyph_ops(&cs, flex, scale);
        if let Some(b) = b {
            let bb = bbox.get_or_insert(b);
            *bb = [
                bb[0].min(b[0]),
                bb[1].min(b[1]),
                bb[2].max(b[2]),
                bb[3].max(b[3]),
            ];
        }
        let w = widths[gid];
        // Stems are whole units, so they are placed on the outline rounded to them.
        let whole = fine.then(|| glyph_ops(&cs, flex, 1).0);
        let hinted = whole.as_ref().unwrap_or(&ops);
        let (hints, mut masks) = hint_map
            .get(source)
            .map(|h| crate::cffhint::hint_glyph(h, hinted))
            .unwrap_or_default();
        // Hint replacement points at operations: drop it if they differ.
        if hinted.len() != ops.len() {
            masks.clear();
        }
        glyphs.push(GlyphOps {
            ops,
            scale,
            width: (w != default_width).then_some(w - nominal_width),
            hints,
            masks,
        });
        if gid > 0 && cid.is_none() {
            glyph_sids.push(sid(name));
        }
    }
    let (charstrings, subrs) = charstring::encode(&glyphs, Format::Cff, 0, optimize);
    let charset = if cid.is_some() {
        // In a CID-keyed font the charset maps glyph ids to CIDs.
        let c: Vec<u16> = cids.iter().skip(1).map(|&c| c as u16).collect();
        charset_ranges(&c)
    } else {
        charset_ranges(&glyph_sids)
    };
    let bbox = bbox.unwrap_or([0, 0, 0, 0]);

    // Private DICT: widths, and the local subroutines placed right after it.
    let mut private = Vec::new();
    int(default_width, &mut private);
    op(20, &mut private); // defaultWidthX
    int(nominal_width, &mut private);
    op(21, &mut private); // nominalWidthX
    crate::cffhint::private_hinting(&ufo.font_info, &mut private);
    if !subrs.is_empty() {
        let len = private.len() + 6;
        int5(len as i32, &mut private);
        op(19, &mut private); // Subrs, relative to the Private DICT
    }
    let subrs_index = if subrs.is_empty() {
        Vec::new()
    } else {
        index(&subrs)
    };

    if let Some((reg_sid, ord_sid, supplement, font_name_sid)) = ros_sids {
        let cid_count = cids.iter().max().map_or(1, |m| m + 1);
        let top = |charset_off: i32, fdselect_off: i32, cs_off: i32, fdarray_off: i32| {
            let mut d = Vec::new();
            int(i32::from(reg_sid), &mut d);
            int(i32::from(ord_sid), &mut d);
            int5(supplement.min(i32::MAX as u32) as i32, &mut d);
            op(12, &mut d);
            op(30, &mut d); // ROS: must come first
            int(i32::from(full_sid), &mut d);
            op(2, &mut d); // FullName
            int(i32::from(family_sid), &mut d);
            op(3, &mut d); // FamilyName
            for v in bbox {
                int(v, &mut d);
            }
            op(5, &mut d); // FontBBox
                           // Up to 65536: past the 16-bit range int() writes, so the five-byte form.
            int5(cid_count as i32, &mut d);
            op(12, &mut d);
            op(34, &mut d); // CIDCount
            int5(charset_off, &mut d);
            op(15, &mut d); // charset
            int5(cs_off, &mut d);
            op(17, &mut d); // CharStrings
            int5(fdarray_off, &mut d);
            op(12, &mut d);
            op(36, &mut d); // FDArray
            int5(fdselect_off, &mut d);
            op(12, &mut d);
            op(37, &mut d); // FDSelect
            d
        };
        // One Font DICT for every glyph: its name and the Private DICT.
        let fd = |priv_off: i32| {
            let mut d = Vec::new();
            int(i32::from(font_name_sid), &mut d);
            op(12, &mut d);
            op(38, &mut d); // FontName
            int5(private.len() as i32, &mut d);
            int5(priv_off, &mut d);
            op(18, &mut d); // Private
            d
        };
        // FDSelect format 3: one range, every glyph in Font DICT 0.
        let n = order.len() as u16;
        let mut fdselect = vec![3u8];
        fdselect.extend(1u16.to_be_bytes());
        fdselect.extend(0u16.to_be_bytes());
        fdselect.push(0);
        fdselect.extend(n.to_be_bytes());

        let header = [1u8, 0, 4, 4];
        let name_index = index(&[ps_name.as_bytes().to_vec()]);
        let string_index = index(&strings);
        let gsubrs = index(&[]);
        let charstrings_index = index(&charstrings);
        let top_len = index(&[top(0, 0, 0, 0)]).len();
        let charset_off =
            header.len() + name_index.len() + top_len + string_index.len() + gsubrs.len();
        let fdselect_off = charset_off + charset.len();
        let cs_off = fdselect_off + fdselect.len();
        let fdarray_off = cs_off + charstrings_index.len();
        let fdarray_len = index(&[fd(0)]).len();
        let priv_off = fdarray_off + fdarray_len;
        let top_index = index(&[top(
            charset_off as i32,
            fdselect_off as i32,
            cs_off as i32,
            fdarray_off as i32,
        )]);
        debug_assert_eq!(top_index.len(), top_len);
        let fdarray = index(&[fd(priv_off as i32)]);
        debug_assert_eq!(fdarray.len(), fdarray_len);

        let mut out = Vec::with_capacity(priv_off + private.len() + subrs_index.len());
        out.extend(header);
        out.extend(name_index);
        out.extend(top_index);
        out.extend(string_index);
        out.extend(gsubrs);
        out.extend(charset);
        out.extend(fdselect);
        out.extend(charstrings_index);
        out.extend(fdarray);
        out.extend(private);
        out.extend(subrs_index);
        return Ok((out, notes));
    }

    let top = |charset_off: i32, cs_off: i32, priv_off: i32| -> Vec<u8> {
        let mut d = Vec::new();
        int(i32::from(full_sid), &mut d);
        op(2, &mut d); // FullName
        int(i32::from(family_sid), &mut d);
        op(3, &mut d); // FamilyName
        for v in bbox {
            int(v, &mut d);
        }
        op(5, &mut d); // FontBBox
        int5(charset_off, &mut d);
        op(15, &mut d); // charset
        int5(cs_off, &mut d);
        op(17, &mut d); // CharStrings
        int5(private.len() as i32, &mut d);
        int5(priv_off, &mut d);
        op(18, &mut d); // Private
        d
    };
    let header = [1u8, 0, 4, 4];
    let name_index = index(&[ps_name.as_bytes().to_vec()]);
    let string_index = index(&strings);
    let gsubrs = index(&[]);
    let charstrings_index = index(&charstrings);
    let top_len = index(&[top(0, 0, 0)]).len();
    let charset_off = header.len() + name_index.len() + top_len + string_index.len() + gsubrs.len();
    let cs_off = charset_off + charset.len();
    let priv_off = cs_off + charstrings_index.len();
    let top_index = index(&[top(charset_off as i32, cs_off as i32, priv_off as i32)]);
    debug_assert_eq!(top_index.len(), top_len);

    let mut out = Vec::with_capacity(priv_off + private.len() + subrs_index.len());
    out.extend(header);
    out.extend(name_index);
    out.extend(top_index);
    out.extend(string_index);
    out.extend(gsubrs);
    out.extend(charset);
    out.extend(charstrings_index);
    out.extend(private);
    out.extend(subrs_index);
    Ok((out, notes))
}

/// "Family-Style" as a PostScript name. A part written wholly in another script
/// would vanish, leaving every such font "-Regular", so its letters are written as
/// their code points ("uni9752…"). The family gives way to the style when long.
pub(crate) fn ps_font_name(family: &str, style: &str) -> String {
    let style = ps_part(style);
    let mut family = ps_part(family);
    family.truncate(62usize.saturating_sub(style.len()));
    ps_name(&format!("{family}-{style}"))
}

/// Whether `s` is written in another script: it has no Latin letters to go by.
pub(crate) fn lacks_latin(s: &str) -> bool {
    !s.chars().any(|c| c.is_ascii_alphabetic())
        && s.chars().any(|c| !c.is_ascii() && c.is_alphanumeric())
}

fn ps_part(s: &str) -> String {
    if !lacks_latin(s) {
        return s.chars().filter(|&c| ps_char(c)).collect();
    }
    // Digits and hyphens stay as they are, so "黑2" and "黑3" stay apart.
    let mut out = String::from("uni");
    for c in s.chars() {
        if ps_char(c) {
            out.push(c);
        } else if !c.is_ascii() && c.is_alphanumeric() {
            out.push_str(&format!("{:04X}", u32::from(c)));
        }
    }
    out
}

fn ps_char(c: char) -> bool {
    c.is_ascii_graphic() && !"[](){}<>/%".contains(c)
}

/// A PostScript name: printable ASCII without spaces or `[](){}<>/%`, at most 63 bytes.
pub fn ps_name(s: &str) -> String {
    let n: String = s.chars().filter(|&c| ps_char(c)).take(63).collect();
    if n.is_empty() {
        "Untitled".into()
    } else {
        n
    }
}

/// Turns a static TrueType font compiled from `ufo` into a CFF-flavoured OpenType font,
/// with notes for the export report (CID-keyed fonts: glyphs that had to be numbered).
pub fn ttf_to_otf(
    ttf: &[u8],
    ufo: &norad::Font,
    family: &str,
    style: &str,
    subroutines: bool,
) -> Result<(Vec<u8>, Vec<String>), String> {
    let font = FontRef::new(ttf).map_err(|e| format!("could not read the compiled font: {e}"))?;
    let num_glyphs = font
        .maxp()
        .map_err(|e| format!("the compiled font has no maxp table: {e}"))?
        .num_glyphs();
    let post = font
        .post()
        .map_err(|e| format!("the compiled font has no post table: {e}"))?;
    let order: Vec<String> = (0..num_glyphs)
        .map(|gid| {
            post.glyph_name(write_fonts::types::GlyphId16::new(gid))
                .map(|n| n.to_string())
                .ok_or_else(|| format!("glyph {gid} has no name in the compiled font"))
        })
        .collect::<Result<_, _>>()?;
    let hmtx = font
        .hmtx()
        .map_err(|e| format!("the compiled font has no hmtx table: {e}"))?;
    let widths: Vec<u16> = (0..num_glyphs)
        .map(|gid| {
            hmtx.advance(write_fonts::types::GlyphId::new(u32::from(gid)))
                .unwrap_or(0)
        })
        .collect();
    // The instance's PostScript and full names when it sets them (they also become
    // nameIDs 6 and 4), else family and style.
    let info = &ufo.font_info;
    let ps = info
        .postscript_font_name
        .clone()
        .unwrap_or_else(|| ps_font_name(family, style));
    let full = info
        .open_type_name_records
        .as_ref()
        .and_then(|rs| {
            rs.iter()
                .find(|r| r.name_id == 4 && r.platform_id == 3 && r.language_id == 0x409)
                .map(|r| r.string.clone())
        })
        .unwrap_or_else(|| format!("{family} {style}"));
    let (cff, notes) = build_cff_noted(ufo, &order, &widths, &ps, &full, family, subroutines)?;
    // maxp version 0.5: just the glyph count.
    let mut maxp = vec![0x00, 0x00, 0x50, 0x00];
    maxp.extend(num_glyphs.to_be_bytes());

    let skip = [
        b"glyf", b"loca", b"cvt ", b"fpgm", b"prep", b"gasp", b"maxp",
    ];
    let mut b = FontBuilder::new();
    for rec in font.table_directory().table_records() {
        let tag = rec.tag();
        if skip.iter().any(|s| tag == Tag::new(s)) {
            continue;
        }
        if let Some(data) = font.table_data(tag) {
            b.add_raw(tag, data.as_bytes().to_vec());
        }
    }
    b.add_raw(Tag::new(b"CFF "), cff);
    b.add_raw(Tag::new(b"maxp"), maxp);
    // CFF fonts need a version 3 `post` table (the 32-byte header): glyph names are
    // in the CFF charset, and CID-keyed fonts have none.
    if let Some(header) = font
        .table_data(Tag::new(b"post"))
        .and_then(|d| d.as_bytes().get(..32))
    {
        let mut p = header.to_vec();
        p[..4].copy_from_slice(&0x0003_0000u32.to_be_bytes());
        b.add_raw(Tag::new(b"post"), p);
    }
    Ok((b.build(), notes))
}
