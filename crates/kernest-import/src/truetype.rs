//! What a TrueType (`glyf`) font keeps beyond drawn outlines (SMO-477): composite
//! glyphs as components, and the hinting programs.

use kernest_core::truetype as kept;
use kernest_core::{CustomParameter, GaspRange};
use skrifa::instance::Location;
use skrifa::raw::tables::glyf::{Anchor, Glyf, Glyph};
use skrifa::raw::tables::loca::Loca;
use skrifa::raw::types::Tag;
use skrifa::raw::TableProvider;
use skrifa::{FontRef, GlyphId};

pub(crate) struct TrueType<'a> {
    font: FontRef<'a>,
    glyf: Glyf<'a>,
    loca: Loca<'a>,
}

/// One component of a composite glyph: the glyph it draws and its transform
/// `[xx, xy, yx, yy, dx, dy]`.
pub(crate) struct Part {
    pub gid: u32,
    pub transform: [f64; 6],
}

pub(crate) enum Composite {
    /// Not a composite glyph.
    No,
    Parts(Vec<Part>),
    /// A composite Kernest's components can't express (placed by matching points).
    PointMatched,
}

impl<'a> TrueType<'a> {
    pub fn new(font: &FontRef<'a>) -> Option<Self> {
        Some(TrueType {
            font: font.clone(),
            glyf: font.glyf().ok()?,
            loca: font.loca(None).ok()?,
        })
    }

    /// The components of `gid` at a location of a variable font.
    pub fn composite(&self, gid: u32, location: &Location) -> Composite {
        let Ok(Some(Glyph::Composite(c))) = self.loca.get_glyf(GlyphId::new(gid), &self.glyf)
        else {
            return Composite::No;
        };
        let count = self.font.maxp().map(|m| m.num_glyphs()).unwrap_or(0);
        let mut parts = Vec::new();
        for part in c.components() {
            let Anchor::Offset { x, y } = part.anchor else {
                return Composite::PointMatched;
            };
            if part.glyph.to_u16() >= count || u32::from(part.glyph.to_u16()) == gid {
                return Composite::PointMatched;
            }
            let t = part.transform;
            parts.push(Part {
                gid: u32::from(part.glyph.to_u16()),
                transform: [
                    f64::from(t.xx.to_f32()),
                    f64::from(t.yx.to_f32()),
                    f64::from(t.xy.to_f32()),
                    f64::from(t.yy.to_f32()),
                    f64::from(x),
                    f64::from(y),
                ],
            });
        }
        // A variable font moves a composite's components: gvar has one "point" each.
        let coords = location.coords();
        if coords.iter().any(|c| c.to_f32() != 0.0) {
            if let Ok(Some(data)) = self
                .font
                .gvar()
                .and_then(|g| g.glyph_variation_data(GlyphId::new(gid)))
            {
                let mut deltas = vec![(0.0, 0.0); parts.len()];
                for (tuple, scalar) in data.active_tuples_at(coords) {
                    for d in tuple.deltas() {
                        if let Some(sum) = deltas.get_mut(usize::from(d.position)) {
                            sum.0 += f64::from(d.x_delta) * scalar.to_f64();
                            sum.1 += f64::from(d.y_delta) * scalar.to_f64();
                        }
                    }
                }
                for (p, (dx, dy)) in parts.iter_mut().zip(deltas) {
                    p.transform[4] = (p.transform[4] + dx).round();
                    p.transform[5] = (p.transform[5] + dy).round();
                }
            }
        }
        // Offsets are in the composite's units unless the font asks for them to be
        // scaled with the component.
        for (p, part) in parts.iter_mut().zip(c.components()) {
            use skrifa::raw::tables::glyf::CompositeGlyphFlags as F;
            if part.flags.contains(F::SCALED_COMPONENT_OFFSET)
                && !part.flags.contains(F::UNSCALED_COMPONENT_OFFSET)
            {
                let [xx, xy, yx, yy, dx, dy] = p.transform;
                p.transform[4] = xx * dx + yx * dy;
                p.transform[5] = xy * dx + yy * dy;
            }
        }
        Composite::Parts(parts)
    }

    /// The `glyf` entry of a glyph that has instructions.
    pub fn program(&self, gid: u32) -> Option<Vec<u8>> {
        let id = GlyphId::new(gid);
        let instructions = match self.loca.get_glyf(id, &self.glyf).ok()?? {
            Glyph::Simple(s) => s.instructions().len(),
            Glyph::Composite(c) => c.instructions().map_or(0, <[u8]>::len),
        };
        if instructions == 0 {
            return None;
        }
        let (start, end) = (
            self.loca.get_raw(gid as usize)? as usize,
            self.loca.get_raw(gid as usize + 1)? as usize,
        );
        let glyf = self.font.table_data(Tag::new(b"glyf"))?;
        glyf.as_bytes().get(start..end).map(<[u8]>::to_vec)
    }

    /// The font's `cvt`, `fpgm` and `prep` and the limits they need, as font custom
    /// parameters; empty when the font has no programs.
    pub fn hinting(&self) -> Vec<CustomParameter> {
        let table = |tag: &[u8; 4]| {
            self.font
                .table_data(Tag::new(tag))
                .map(|d| d.as_bytes().to_vec())
                .filter(|d| !d.is_empty())
        };
        let (fpgm, prep) = (table(b"fpgm"), table(b"prep"));
        if fpgm.is_none() && prep.is_none() {
            return Vec::new();
        }
        let mut out = Vec::new();
        for (name, data) in [
            (kept::CVT, table(b"cvt ")),
            (kept::FPGM, fpgm),
            (kept::PREP, prep),
        ] {
            if let Some(d) = data {
                out.push(kept::parameter(name, &d));
            }
        }
        // units-per-em, then maxp 1.0 from maxZones to maxSizeOfInstructions.
        let upm = self.font.head().map(|h| h.units_per_em()).unwrap_or(0);
        if let Some(maxp) = table(b"maxp").filter(|m| m.len() >= 28) {
            let mut limits = upm.to_be_bytes().to_vec();
            limits.extend(&maxp[14..28]);
            out.push(kept::parameter(kept::LIMITS, &limits));
        }
        out
    }
}

/// The font's `gasp` table as Kernest's ranges.
pub(crate) fn gasp(font: &FontRef) -> Vec<GaspRange> {
    let Some(data) = font.table_data(Tag::new(b"gasp")) else {
        return Vec::new();
    };
    let words: Vec<u16> = data
        .as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| u16::from_be_bytes(*c))
        .collect();
    let count = usize::from(words.get(1).copied().unwrap_or(0));
    words
        .get(2..)
        .unwrap_or_default()
        .as_chunks::<2>()
        .0
        .iter()
        .take(count)
        .map(|[max_ppem, flags]| GaspRange {
            max_ppem: *max_ppem,
            flags: *flags,
        })
        .collect()
}
