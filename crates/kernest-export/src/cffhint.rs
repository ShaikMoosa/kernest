//! PostScript hinting for CFF: the Private DICT's zone and stem entries, and the
//! stem hints placed at the start of each charstring. The values travel in the UFO
//! (`font_info` for the DICT, the `com.kernest.hints` lib key for per-glyph stems),
//! so the CFF builder needs nothing beyond the source it already draws from.

use std::collections::HashMap;

use crate::cff::{int, op};
use crate::charstring::{Operand, FLEX};

/// A stem hint as stored in the UFO lib. `width == 0` is a ghost hint.
#[derive(Clone, Copy)]
pub(crate) struct StemHint {
    pub horizontal: bool,
    pub position: f64,
    pub width: f64,
    pub ghost_top: bool,
}

/// Reads per-glyph stem hints from the UFO lib.
pub(crate) fn glyph_hints(ufo: &norad::Font) -> HashMap<String, Vec<StemHint>> {
    let mut out = HashMap::new();
    let Some(dict) = ufo
        .lib
        .get("com.kernest.hints")
        .and_then(|v| v.as_dictionary())
    else {
        return out;
    };
    let num = |d: &plist::Dictionary, k: &str| -> Option<f64> {
        d.get(k).and_then(|v| v.as_real()).or_else(|| {
            d.get(k)
                .and_then(|v| v.as_signed_integer())
                .map(|i| i as f64)
        })
    };
    for (name, value) in dict {
        let Some(arr) = value.as_array() else {
            continue;
        };
        let hints: Vec<StemHint> = arr
            .iter()
            .filter_map(|h| {
                let d = h.as_dictionary()?;
                Some(StemHint {
                    horizontal: d
                        .get("horizontal")
                        .and_then(|v| v.as_boolean())
                        .unwrap_or(false),
                    position: num(d, "position")?,
                    width: num(d, "width").unwrap_or(0.0),
                    ghost_top: d
                        .get("ghostTop")
                        .and_then(|v| v.as_boolean())
                        .unwrap_or(false),
                })
            })
            .collect();
        if !hints.is_empty() {
            out.insert(name.clone(), hints);
        }
    }
    out
}

/// Encodes stem hints as `hstem`/`vstem` operators (relative edge deltas). Ghost
/// hints use the special widths -20 (top/right) and -21 (bottom/left). Horizontal
/// stems come first, as the charstring convention expects.
pub(crate) fn encode_hints(hints: &[StemHint]) -> Vec<u8> {
    stem_operators(hints, [1, 3])
}

/// The stem operators, with the codes for the horizontal and vertical ones.
fn stem_operators(hints: &[StemHint], codes: [u8; 2]) -> Vec<u8> {
    let mut out = Vec::new();
    for (horizontal, code) in [(true, codes[0]), (false, codes[1])] {
        let mut axis: Vec<&StemHint> = hints
            .iter()
            .filter(|h| h.horizontal == horizontal)
            .collect();
        if axis.is_empty() {
            continue;
        }
        axis.sort_by(|a, b| {
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let mut args: Vec<i32> = Vec::new();
        let mut prev_end = 0i32;
        for h in axis {
            let pos = h.position.round() as i32;
            let w = if h.width == 0.0 {
                if h.ghost_top {
                    -20
                } else {
                    -21
                }
            } else {
                h.width.round() as i32
            };
            args.push(pos - prev_end);
            args.push(w);
            // Each stem counts from the previous one's y + dy, a ghost's -20 or -21
            // included (Type 2 spec, as FreeType reads it).
            prev_end = pos + w;
        }
        // The Type 2 stack holds 48 operands; long lists span several operators.
        for chunk in args.chunks(48) {
            for a in chunk {
                int(*a, &mut out);
            }
            op(code, &mut out);
        }
    }
    out
}

/// The most stems one charstring may declare.
const MAX_STEMS: usize = 96;

/// A glyph's stem operators and, where stems overlap, the `hintmask`s that
/// replace them along the outline, each with the operation it goes before.
pub(crate) type Hinted = (Vec<u8>, Vec<(usize, Vec<u8>)>);

/// A declared stem: its axis and the two edges it covers.
struct Edges {
    horizontal: bool,
    low: i32,
    high: i32,
}

impl Edges {
    /// Two stems that may not be active together.
    fn overlaps(&self, other: &Edges) -> bool {
        self.horizontal == other.horizontal && self.low <= other.high && other.low <= self.high
    }
}

/// The on-curve points each operation reaches, in order.
fn points(ops: &[(u8, Vec<Operand>)]) -> Vec<Vec<(i32, i32)>> {
    let (mut x, mut y) = (0, 0);
    ops.iter()
        .map(|(op, args)| {
            // A flex is two curves and a depth; every other operation is one segment.
            let segments: Vec<&[Operand]> = if *op == FLEX {
                args[..12].chunks(6).collect()
            } else {
                vec![args.as_slice()]
            };
            segments
                .iter()
                .map(|segment| {
                    for pair in segment.chunks(2) {
                        x += pair[0][0];
                        y += pair[1][0];
                    }
                    (x, y)
                })
                .collect()
        })
        .collect()
}

/// Adds `stem` to the active set unless it overlaps one already there.
fn activate(active: &mut Vec<usize>, stem: usize, stems: &[Edges]) -> bool {
    let free = !active.iter().any(|&a| stems[a].overlaps(&stems[stem]));
    if free {
        active.push(stem);
    }
    free
}

/// Encodes a glyph's stems for the outline drawn by `ops`. Stems that don't
/// overlap are simply declared. Overlapping ones need hint replacement: they are
/// declared with `hstemhm`/`vstemhm`, and a `hintmask` picks the active ones
/// wherever the outline reaches an edge of a stem that is off.
pub(crate) fn hint_glyph(hints: &[StemHint], ops: &[(u8, Vec<Operand>)]) -> Hinted {
    // In the order the operators declare them: horizontal first, each by position.
    let mut order: Vec<&StemHint> = hints.iter().collect();
    order.sort_by(|a, b| {
        b.horizontal.cmp(&a.horizontal).then(
            a.position
                .partial_cmp(&b.position)
                .unwrap_or(std::cmp::Ordering::Equal),
        )
    });
    let stems: Vec<Edges> = order
        .iter()
        .map(|h| {
            let start = h.position.round() as i32;
            let end = start + h.width.round() as i32;
            Edges {
                horizontal: h.horizontal,
                low: start.min(end),
                high: start.max(end),
            }
        })
        .collect();
    let overlapping = stems
        .iter()
        .enumerate()
        .any(|(i, a)| stems[i + 1..].iter().any(|b| a.overlaps(b)));
    if !overlapping || ops.is_empty() {
        return (encode_hints(hints), Vec::new());
    }
    let count = stems.len().min(MAX_STEMS);
    let stems = &stems[..count];
    let declared: Vec<StemHint> = order[..count].iter().map(|h| **h).collect();

    // The stems each operation touches an edge of.
    let needs: Vec<Vec<usize>> = points(ops)
        .iter()
        .map(|reached| {
            (0..count)
                .filter(|&i| {
                    let s = &stems[i];
                    reached.iter().any(|&(x, y)| {
                        let v = if s.horizontal { y } else { x };
                        v == s.low || v == s.high
                    })
                })
                .collect()
        })
        .collect();

    // The first mask: what the outline needs from its start, as far as it goes
    // without a clash, and every stem that never clashes.
    let mut active = Vec::new();
    'start: for need in &needs {
        for &stem in need {
            if !active.contains(&stem) && !activate(&mut active, stem, stems) {
                break 'start;
            }
        }
    }
    for i in 0..count {
        if (0..count).all(|j| i == j || !stems[i].overlaps(&stems[j])) && !active.contains(&i) {
            active.push(i);
        }
    }

    let mask = |active: &[usize]| {
        let mut out = vec![19u8];
        out.resize(1 + count.div_ceil(8), 0);
        for &i in active {
            out[1 + i / 8] |= 0x80 >> (i % 8);
        }
        out
    };
    let mut masks = vec![(0, mask(&active))];
    for (at, need) in needs.iter().enumerate().skip(1) {
        let missing = need.iter().any(|&i| {
            !active.contains(&i)
                && !need
                    .iter()
                    .any(|&j| active.contains(&j) && stems[i].overlaps(&stems[j]))
        });
        if !missing {
            continue;
        }
        let mut next = Vec::new();
        for &stem in need.iter().chain(&active) {
            if !next.contains(&stem) {
                activate(&mut next, stem, stems);
            }
        }
        active = next;
        let bytes = mask(&active);
        if masks.last().is_some_and(|m| m.1 != bytes) {
            masks.push((at, bytes));
        }
    }
    (stem_operators(&declared, [18, 23]), masks)
}

/// A DICT real number in binary coded decimal (opcode 30): digits, `.` and `-`
/// as nibbles, terminated by 0xf.
fn real(x: f64, out: &mut Vec<u8>) {
    let s = format!("{x:.6}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    let mut nibbles: Vec<u8> = s
        .chars()
        .map(|c| match c {
            '0'..='9' => c as u8 - b'0',
            '.' => 0xa,
            '-' => 0xe,
            _ => unreachable!("a formatted number"),
        })
        .collect();
    nibbles.push(0xf);
    if nibbles.len() % 2 == 1 {
        nibbles.push(0xf);
    }
    out.push(30);
    for pair in nibbles.chunks(2) {
        out.push((pair[0] << 4) | pair[1]);
    }
}

/// Appends the zone and stem entries (and the blue controls) to a Private DICT.
/// Blues and stem snaps are delta-encoded; BlueScale is a real, the other blue
/// controls integers.
pub(crate) fn private_hinting(info: &norad::FontInfo, out: &mut Vec<u8>) {
    let deltas = |vals: &[f64], out: &mut Vec<u8>| {
        let mut prev = 0i32;
        for v in vals {
            let v = v.round() as i32;
            int(v - prev, out);
            prev = v;
        }
    };
    if let Some(b) = &info.postscript_blue_values {
        if !b.is_empty() {
            deltas(b, out);
            op(6, out); // BlueValues
        }
    }
    if let Some(b) = &info.postscript_other_blues {
        if !b.is_empty() {
            deltas(b, out);
            op(7, out); // OtherBlues
        }
    }
    if let Some(b) = &info.postscript_family_blues {
        if !b.is_empty() {
            deltas(b, out);
            op(8, out); // FamilyBlues
        }
    }
    if let Some(b) = &info.postscript_family_other_blues {
        if !b.is_empty() {
            deltas(b, out);
            op(9, out); // FamilyOtherBlues
        }
    }
    let h = info.postscript_stem_snap_h.clone().unwrap_or_default();
    let v = info.postscript_stem_snap_v.clone().unwrap_or_default();
    if let Some(&first) = h.first() {
        int(first.round() as i32, out);
        op(10, out); // StdHW
    }
    if let Some(&first) = v.first() {
        int(first.round() as i32, out);
        op(11, out); // StdVW
    }
    if !h.is_empty() {
        deltas(&h, out);
        op(12, out);
        op(12, out); // StemSnapH
    }
    if !v.is_empty() {
        deltas(&v, out);
        op(12, out);
        op(13, out); // StemSnapV
    }
    if let Some(x) = info.postscript_blue_scale {
        real(x, out);
        op(12, out);
        op(9, out); // BlueScale
    }
    if let Some(x) = info.postscript_blue_shift {
        int(x.round() as i32, out);
        op(12, out);
        op(10, out); // BlueShift
    }
    if let Some(x) = info.postscript_blue_fuzz {
        int(x.round() as i32, out);
        op(12, out);
        op(11, out); // BlueFuzz
    }
}

/// The same entries straight from the font model, for CFF2 (which is built without
/// a UFO). The default master supplies the zones and stems.
pub(crate) fn font_private_hinting(font: &kernest_core::Font, out: &mut Vec<u8>) {
    let master = kernest_core::interpolate::default_master(font);
    let (blue, other) = kernest_core::hinting::blues_from_zones(&master.alignment_zones);
    let ps = font.info.ps_hinting.as_ref();
    let family =
        kernest_core::hinting::family_blues(font, &font.info.custom_parameters).unwrap_or_default();
    // Font Info's own family blues win over the "Family Alignment Zones" master.
    let own = |set: Option<&Vec<f64>>, named: Vec<f64>| {
        Some(set.filter(|b| !b.is_empty()).cloned().unwrap_or(named))
    };
    // Without stems on an axis, the default master's glyphs are measured (SMO-71).
    let measured = std::cell::OnceCell::new();
    let snaps = |own: Option<&Vec<f64>>, horizontal: bool| {
        Some(own.filter(|s| !s.is_empty()).cloned().unwrap_or_else(|| {
            let s = kernest_core::hinting::stem_snaps(&master.stems, horizontal);
            if !s.is_empty() {
                return s;
            }
            let (h, v) = measured
                .get_or_init(|| kernest_core::hinting::measure_master_stems(font, &master.id));
            if horizontal {
                h.clone()
            } else {
                v.clone()
            }
        }))
    };
    let info = norad::FontInfo {
        postscript_blue_values: Some(blue),
        postscript_other_blues: Some(other),
        postscript_family_blues: own(ps.map(|p| &p.family_blues), family.0),
        postscript_family_other_blues: own(ps.map(|p| &p.family_other_blues), family.1),
        postscript_stem_snap_h: snaps(ps.map(|p| &p.stem_snap_h), true),
        postscript_stem_snap_v: snaps(ps.map(|p| &p.stem_snap_v), false),
        postscript_blue_scale: ps.map(|p| p.blue_scale),
        postscript_blue_shift: ps.map(|p| p.blue_shift),
        postscript_blue_fuzz: ps.map(|p| p.blue_fuzz),
        ..Default::default()
    };
    private_hinting(&info, out);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stem(horizontal: bool, position: f64, width: f64) -> StemHint {
        StemHint {
            horizontal,
            position,
            width,
            ghost_top: false,
        }
    }

    #[test]
    fn stem_hints_encode_as_relative_edges() {
        // An H's crossbar and bars: hstem 330 50, vstem 80 100 240 100.
        let bytes = encode_hints(&[
            stem(true, 330.0, 50.0),
            stem(false, 80.0, 100.0),
            stem(false, 420.0, 100.0),
        ]);
        assert_eq!(bytes, vec![247, 222, 189, 1, 219, 239, 247, 132, 239, 3]);
    }

    #[test]
    fn ghost_hints_use_special_widths() {
        let top = StemHint {
            horizontal: true,
            position: 700.0,
            width: 0.0,
            ghost_top: true,
        };
        let bottom = stem(true, 0.0, 0.0);
        // Sorted by position, one hstem: 0 -21 721 -20. The top ghost counts from the
        // bottom one's y + dy (0 - 21), so it lands at 700.
        assert_eq!(
            encode_hints(&[top, bottom]),
            vec![139, 118, 249, 101, 119, 1]
        );
    }

    #[test]
    fn long_stem_lists_span_operators() {
        // 25 stems need 50 operands, over the 48-slot stack: two hstem operators.
        let hints: Vec<StemHint> = (0..25)
            .map(|i| stem(true, f64::from(i) * 200.0, 100.0))
            .collect();
        let bytes = encode_hints(&hints);
        assert_eq!(bytes.iter().filter(|b| **b == 1).count(), 2);
    }

    /// A rectangle from the origin, drawn as the CFF builder passes it on.
    fn rectangle(w: i32, h: i32) -> Vec<(u8, Vec<Operand>)> {
        let step = |op, x, y| (op, vec![vec![x], vec![y]]);
        vec![step(21, 0, 0), step(5, w, 0), step(5, 0, h), step(5, -w, 0)]
    }

    #[test]
    fn stems_that_do_not_overlap_need_no_masks() {
        let hints = [stem(true, 0.0, 50.0), stem(true, 650.0, 50.0)];
        let (bytes, masks) = hint_glyph(&hints, &rectangle(100, 700));
        assert_eq!(bytes, encode_hints(&hints));
        assert!(masks.is_empty());
    }

    #[test]
    fn overlapping_stems_are_replaced_along_the_outline() {
        // Two horizontal stems sharing y 30..50: one has its edge at the bottom of
        // the rectangle, the other at its top.
        let hints = [stem(true, 0.0, 50.0), stem(true, 30.0, 70.0)];
        let (bytes, masks) = hint_glyph(&hints, &rectangle(100, 100));
        assert_eq!(*bytes.last().unwrap(), 18, "hstemhm");
        // The first stem from the start, the second from the line that reaches y 100.
        assert_eq!(masks, vec![(0, vec![19, 0x80]), (2, vec![19, 0x40])]);
    }

    #[test]
    fn private_dict_entries_round_trip() {
        use write_fonts::read::ps::cff::dict::{self, Entry};
        use write_fonts::types::Fixed;
        let info = norad::FontInfo {
            postscript_blue_values: Some(vec![-10.0, 0.0, 700.0, 710.0]),
            postscript_other_blues: Some(vec![-210.0, -200.0]),
            postscript_stem_snap_h: Some(vec![50.0, 100.0]),
            postscript_stem_snap_v: Some(vec![100.0]),
            postscript_blue_scale: Some(0.05),
            postscript_blue_shift: Some(7.0),
            postscript_blue_fuzz: Some(2.0),
            ..Default::default()
        };
        let mut out = Vec::new();
        private_hinting(&info, &mut out);
        let entries: Vec<Entry> = dict::entries(&out, None).filter_map(|e| e.ok()).collect();
        let find = |pick: fn(&Entry) -> bool| entries.iter().find(|e| pick(e)).unwrap();
        let Entry::BlueValues(b) = find(|e| matches!(e, Entry::BlueValues(_))) else {
            unreachable!()
        };
        assert_eq!(
            b.values(),
            [
                (Fixed::from_i32(-10), Fixed::ZERO),
                (Fixed::from_i32(700), Fixed::from_i32(710))
            ]
        );
        let Entry::OtherBlues(b) = find(|e| matches!(e, Entry::OtherBlues(_))) else {
            unreachable!()
        };
        assert_eq!(b.values(), [(Fixed::from_i32(-210), Fixed::from_i32(-200))]);
        assert!(entries.contains(&Entry::StdHw(Fixed::from_i32(50))));
        assert!(entries.contains(&Entry::StdVw(Fixed::from_i32(100))));
        let Entry::StemSnapH(s) = find(|e| matches!(e, Entry::StemSnapH(_))) else {
            unreachable!()
        };
        assert_eq!(s.values(), [Fixed::from_i32(50), Fixed::from_i32(100)]);
        let Entry::StemSnapV(s) = find(|e| matches!(e, Entry::StemSnapV(_))) else {
            unreachable!()
        };
        assert_eq!(s.values(), [Fixed::from_i32(100)]);
        // Readers hold blue values at 1/65536 precision.
        let Entry::BlueScale(x) = find(|e| matches!(e, Entry::BlueScale(_))) else {
            unreachable!()
        };
        assert!((x.to_f64() - 0.05).abs() < 1.0 / 65536.0);
        assert!(entries.contains(&Entry::BlueShift(Fixed::from_i32(7))));
        assert!(entries.contains(&Entry::BlueFuzz(Fixed::from_i32(2))));
    }
}
