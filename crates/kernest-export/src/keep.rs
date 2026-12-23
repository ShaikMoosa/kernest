//! Writing back the TrueType hinting a compiled font came with (SMO-477): its `cvt`,
//! `fpgm` and `prep`, the `maxp` limits they need, and the instructions of every glyph
//! whose outline is still the same.

use kernest_core::truetype as kept;
use kernest_core::Font;
use write_fonts::read::tables::glyf::{CompositeGlyph, SimpleGlyph};
use write_fonts::read::{FontData, FontRead, FontRef, TableProvider};
use write_fonts::types::Tag;
use write_fonts::FontBuilder;

pub(crate) struct Restored {
    pub bytes: Vec<u8>,
    pub warnings: Vec<String>,
}

/// A contour without its implied points (on-curve points halfway between two
/// off-curve ones), from a fixed start: two ways of storing one shape compare equal.
fn canonical(points: &[(i32, i32, bool)]) -> Vec<(i32, i32, bool)> {
    let n = points.len();
    let mut kept: Vec<_> = (0..n)
        .filter(|&i| {
            let ((x, y, on), a, b) = (points[i], points[(i + n - 1) % n], points[(i + 1) % n]);
            !(on && !a.2
                && !b.2
                && (2 * x - a.0 - b.0).abs() <= 1
                && (2 * y - a.1 - b.1).abs() <= 1)
        })
        .map(|i| points[i])
        .collect();
    if let Some(start) = (0..kept.len()).min_by_key(|&i| kept[i]) {
        kept.rotate_left(start);
    }
    kept
}

/// Whether two `glyf` entries are the same outline: the same points, or the same
/// components placed the same way. Instructions don't count. With `exact` the points
/// must also be numbered alike, as a variable font's deltas name them by number.
fn same_outline(a: &[u8], b: &[u8], exact: bool) -> bool {
    let composite = |d: &[u8]| d.first().is_some_and(|&c| c & 0x80 != 0);
    if a.len() < 10 || b.len() < 10 || composite(a) != composite(b) {
        return false;
    }
    if composite(a) {
        let parts = |d: &[u8]| {
            CompositeGlyph::read(FontData::new(d)).ok().map(|c| {
                c.components()
                    .map(|c| (c.glyph, c.anchor, c.transform))
                    .collect::<Vec<_>>()
            })
        };
        parts(a).is_some_and(|p| Some(p) == parts(b))
    } else {
        let outline = |d: &[u8]| {
            SimpleGlyph::read(FontData::new(d)).ok().map(|s| {
                let points: Vec<_> = s
                    .points()
                    .map(|p| (i32::from(p.x), i32::from(p.y), p.on_curve))
                    .collect();
                let mut start = 0;
                s.end_pts_of_contours()
                    .iter()
                    .filter_map(|end| {
                        let contour = points.get(start..=usize::from(end.get()))?;
                        start = usize::from(end.get()) + 1;
                        Some(if exact {
                            contour.to_vec()
                        } else {
                            canonical(contour)
                        })
                    })
                    .collect::<Vec<_>>()
            })
        };
        outline(a).is_some_and(|o| Some(o) == outline(b))
    }
}

/// Puts the font's own hinting into the compiled TrueType `bytes`. `None` when the
/// font keeps none.
pub(crate) fn restore(
    bytes: &[u8],
    font: &Font,
    variable: bool,
) -> Result<Option<Restored>, String> {
    if !kept::is_kept(&font.info) {
        return Ok(None);
    }
    let unchanged = |why: &str| {
        Ok(Some(Restored {
            bytes: bytes.to_vec(),
            warnings: vec![why.to_string()],
        }))
    };
    let limits = kept::table(&font.info, kept::LIMITS).filter(|l| l.len() == 16);
    if let Some(l) = &limits {
        if u16::from_be_bytes([l[0], l[1]]) != font.info.units_per_em {
            return unchanged(
                "The font's own TrueType hinting was left out: the units per em changed.",
            );
        }
    }
    let f = FontRef::new(bytes).map_err(|e| format!("not a valid font: {e}"))?;
    let num_glyphs = f.maxp().map_err(|e| format!("maxp: {e}"))?.num_glyphs();
    let loca = f.loca(None).map_err(|e| format!("loca: {e}"))?;
    let glyf = f
        .table_data(Tag::new(b"glyf"))
        .ok_or("the font has no glyf table")?;
    let glyf = glyf.as_bytes();
    let order = crate::compiled_order(bytes, font);
    let (mut new_glyf, mut new_loca) = (Vec::new(), Vec::new());
    let mut changed = 0usize;
    for gid in 0..usize::from(num_glyphs) {
        new_loca.extend((new_glyf.len() as u32).to_be_bytes());
        let start = loca.get_raw(gid).unwrap_or(0) as usize;
        let end = loca.get_raw(gid + 1).unwrap_or(0) as usize;
        let built = glyf.get(start..end).unwrap_or_default();
        let own = order
            .as_ref()
            .and_then(|o| o.get(gid))
            .and_then(|name| font.glyph(name))
            .and_then(|g| g.tt_code.as_deref())
            .and_then(kept::decode);
        match own {
            Some(own) if same_outline(&own, built, variable) => new_glyf.extend(own),
            own => {
                changed += usize::from(own.is_some());
                new_glyf.extend(built);
            }
        }
        if new_glyf.len() % 2 == 1 {
            new_glyf.push(0);
        }
    }
    new_loca.extend((new_glyf.len() as u32).to_be_bytes());

    let table = |tag: &[u8; 4]| f.table_data(Tag::new(tag)).map(|d| d.as_bytes().to_vec());
    let mut head = table(b"head").ok_or("the font has no head table")?;
    if head.len() < 54 {
        return Err("the head table is cut short".into());
    }
    head[50..52].copy_from_slice(&1u16.to_be_bytes());
    let mut maxp = table(b"maxp").ok_or("the font has no maxp table")?;
    if let Some(l) = limits.as_ref().filter(|_| maxp.len() >= 32) {
        // maxZones … maxSizeOfInstructions: at least what the font was made with.
        for at in (14..28).step_by(2) {
            let old = [l[at - 12], l[at - 11]];
            if u16::from_be_bytes(old) > u16::from_be_bytes([maxp[at], maxp[at + 1]]) {
                maxp[at..at + 2].copy_from_slice(&old);
            }
        }
    }

    let mut new: Vec<(Tag, Vec<u8>)> = vec![
        (Tag::new(b"glyf"), new_glyf),
        (Tag::new(b"loca"), new_loca),
        (Tag::new(b"head"), head),
        (Tag::new(b"maxp"), maxp),
    ];
    for (tag, name) in [
        (b"cvt ", kept::CVT),
        (b"fpgm", kept::FPGM),
        (b"prep", kept::PREP),
    ] {
        if let Some(d) = kept::table(&font.info, name) {
            new.push((Tag::new(tag), d));
        }
    }
    let mut b = FontBuilder::new();
    for r in f.table_directory.table_records() {
        let t = r.tag();
        if new.iter().any(|(n, _)| *n == t) {
            continue;
        }
        if let Some(d) = f.table_data(t) {
            b.add_raw(t, d.as_bytes().to_vec());
        }
    }
    for (t, d) in new {
        b.add_raw(t, d);
    }
    let mut warnings = Vec::new();
    if changed > 0 {
        warnings.push(format!(
            "Glyphs changed since the font was opened, so their TrueType instructions were left out: {changed}."
        ));
    }
    Ok(Some(Restored {
        bytes: b.build(),
        warnings,
    }))
}
