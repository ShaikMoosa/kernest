//! The edit view's pixel preview: hinted and unhinted outlines at text sizes,
//! so the effect of zones and stems is visible before exporting. The hinted
//! outlines come from the same TrueType compile and hinting as a TTF export,
//! grid-fitted by skrifa; the frontend rasterises them on a pixel grid.

use std::collections::HashMap;

use kernest_core::designspace::Location;
use serde::Serialize;
use skrifa::instance::{LocationRef, Size};
use skrifa::outline::{
    pen::PathElement, DrawSettings, Engine, HintingInstance, HintingMode, HintingOptions,
    SmoothMode, Target,
};
use skrifa::{FontRef, GlyphId, MetadataProvider};

use crate::commands::{doc_mut, lock, status, CmdResult, DocStatus, Document};
use crate::docs::Doc;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PixelGlyph {
    /// The character as typed; repeats are kept so the string reads naturally.
    ch: String,
    name: String,
    /// Advance width in pixels at this size.
    advance: f64,
    /// SVG path data in pixels, y down, baseline at 0.
    hinted: String,
    unhinted: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PixelSize {
    ppem: u16,
    glyphs: Vec<PixelGlyph>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PixelPreviewView {
    units_per_em: u16,
    sizes: Vec<PixelSize>,
    /// Why hinting could not be applied (empty when it could). The hinted
    /// column then shows the unhinted outlines.
    problem: String,
    status: DocStatus,
}

/// Hinted and unhinted outlines of `text` at each pixel size, for the current
/// master or an interpolated location. Read-only: nothing to undo.
#[tauri::command]
pub fn pixel_preview(
    state: Doc,
    text: String,
    master_id: String,
    location: Option<Location>,
    sizes: Vec<u16>,
) -> CmdResult<PixelPreviewView> {
    let mut guard = lock(&state)?;
    preview(
        doc_mut(&mut guard)?,
        &text,
        &master_id,
        location.as_ref(),
        &sizes,
    )
}

fn preview(
    doc: &mut Document,
    text: &str,
    master_id: &str,
    location: Option<&Location>,
    sizes: &[u16],
) -> CmdResult<PixelPreviewView> {
    if text.is_empty() {
        return Err("Type some text to preview.".into());
    }
    if sizes.is_empty() {
        return Err("Choose at least one pixel size.".into());
    }
    if sizes.iter().any(|&s| s == 0 || s > 512) {
        return Err("Pixel sizes must be between 1 and 512.".into());
    }
    let mut ppems = Vec::new();
    for &s in sizes {
        if !ppems.contains(&s) {
            ppems.push(s);
        }
    }
    // The panel shows a sample, not a paragraph.
    let chars: Vec<char> = text.chars().take(100).collect();

    let (bytes, order) = crate::features::preview_font(doc, master_id, location)?;
    let (hinted_bytes, problem) =
        match kernest_export::hint_preview(&bytes, &doc.font, master_id, location) {
            Ok(h) => (h, String::new()),
            Err(e) => (bytes.clone(), e),
        };
    let plain =
        FontRef::new(&bytes).map_err(|e| format!("could not read the preview font: {e}"))?;
    let hinted = FontRef::new(&hinted_bytes)
        .map_err(|e| format!("could not read the hinted preview font: {e}"))?;
    let plain_outlines = plain.outline_glyphs();
    let hinted_outlines = hinted.outline_glyphs();
    let charmap = plain.charmap();

    let mut out_sizes = Vec::new();
    for ppem in ppems {
        let size = Size::new(f32::from(ppem));
        // Strong hinting matches the aliased pixel grid the panel draws.
        let instance = if problem.is_empty() {
            HintingInstance::new(
                &hinted_outlines,
                size,
                LocationRef::default(),
                HintingMode::Strong,
            )
            .ok()
        } else {
            None
        };
        let metrics = hinted.glyph_metrics(size, LocationRef::default());
        let mut drawn: HashMap<char, PixelGlyph> = HashMap::new();
        let mut glyphs = Vec::new();
        for &ch in &chars {
            if let Some(hit) = drawn.get(&ch) {
                glyphs.push(PixelGlyph {
                    ch: hit.ch.clone(),
                    name: hit.name.clone(),
                    advance: hit.advance,
                    hinted: hit.hinted.clone(),
                    unhinted: hit.unhinted.clone(),
                });
                continue;
            }
            let gid = charmap.map(ch).unwrap_or(GlyphId::new(0));
            let name = order
                .get(gid.to_u32() as usize)
                .cloned()
                .unwrap_or_else(|| format!("gid{}", gid.to_u32()));
            let advance = f64::from(metrics.advance_width(gid).unwrap_or(0.0));
            let unhinted = draw_svg(
                &plain_outlines,
                gid,
                DrawSettings::unhinted(size, LocationRef::default()),
            );
            let hinted_path = match &instance {
                Some(inst) => draw_svg(&hinted_outlines, gid, DrawSettings::hinted(inst, false)),
                None => unhinted.clone(),
            };
            let g = PixelGlyph {
                ch: ch.to_string(),
                name,
                advance,
                hinted: hinted_path,
                unhinted,
            };
            drawn.insert(ch, g.clone());
            glyphs.push(g);
        }
        out_sizes.push(PixelSize { ppem, glyphs });
    }
    Ok(PixelPreviewView {
        units_per_em: doc.font.info.units_per_em,
        sizes: out_sizes,
        problem,
        status: status(doc),
    })
}

/// One glyph hinted at one size, for the TrueType Instructor's preview on the canvas.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtPreviewView {
    ppem: u16,
    units_per_em: u16,
    /// Advance width in pixels.
    advance: f64,
    /// The hinted outline: SVG path data in pixels, y down, baseline at 0.
    hinted: String,
    /// Why hinting could not be applied (the outline is then unhinted).
    problem: String,
}

/// How the hinted outline is meant to be drawn: what the TrueType program is told.
#[derive(Clone, Copy, Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TtIntent {
    Grayscale,
    /// GDI ClearType: subpixels across, no smoothing down.
    ClearType,
    #[default]
    DirectWrite,
}

impl TtIntent {
    fn options(self) -> HintingOptions {
        HintingOptions {
            engine: Engine::Interpreter,
            target: Target::Smooth {
                mode: match self {
                    TtIntent::Grayscale => SmoothMode::Normal,
                    _ => SmoothMode::Lcd,
                },
                symmetric_rendering: matches!(self, TtIntent::DirectWrite),
                preserve_linear_metrics: true,
            },
        }
    }
}

/// One size of the waterfall: the hinted outline in pixels.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtSize {
    ppem: u16,
    advance: f64,
    hinted: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtWaterfall {
    units_per_em: u16,
    /// The unhinted outline in font units, y down.
    unhinted: String,
    sizes: Vec<TtSize>,
    problem: String,
}

/// SMO-72 part 4 · `glyph` in `master_id`, hinted at `ppem` as a TTF export hints
/// it: with its manual hints, or else by the autohinter.
#[tauri::command]
pub fn tt_preview(
    state: Doc,
    glyph: String,
    master_id: String,
    ppem: u16,
    intent: Option<TtIntent>,
) -> CmdResult<TtPreviewView> {
    let mut guard = lock(&state)?;
    let intent = intent.unwrap_or_default();
    tt_preview_in(doc_mut(&mut guard)?, &glyph, &master_id, ppem, intent)
}

fn tt_preview_in(
    doc: &mut Document,
    glyph: &str,
    master_id: &str,
    ppem: u16,
    intent: TtIntent,
) -> CmdResult<TtPreviewView> {
    let mut all = waterfall(doc, glyph, master_id, &[ppem], intent)?;
    let size = all.sizes.pop().ok_or("Choose at least one pixel size.")?;
    Ok(TtPreviewView {
        ppem,
        units_per_em: all.units_per_em,
        advance: size.advance,
        hinted: size.hinted,
        problem: all.problem,
    })
}

/// The glyph at each size of the Instructor's waterfall.
#[tauri::command]
pub fn tt_waterfall(
    state: Doc,
    glyph: String,
    master_id: String,
    sizes: Vec<u16>,
    intent: TtIntent,
) -> CmdResult<TtWaterfall> {
    let mut guard = lock(&state)?;
    waterfall(doc_mut(&mut guard)?, &glyph, &master_id, &sizes, intent)
}

fn waterfall(
    doc: &mut Document,
    glyph: &str,
    master_id: &str,
    sizes: &[u16],
    intent: TtIntent,
) -> CmdResult<TtWaterfall> {
    if sizes.len() > 100 || sizes.iter().any(|&s| s == 0 || s > 512) {
        return Err("Pixel sizes must be between 1 and 512.".into());
    }
    let (bytes, order) = crate::features::preview_font(doc, master_id, None)?;
    let gid = order
        .iter()
        .position(|n| n == glyph)
        .map(|i| GlyphId::new(i as u32))
        .ok_or("This glyph doesn't export, so it has no hinted preview.")?;
    let (hinted_bytes, problem) =
        match kernest_export::hint_preview(&bytes, &doc.font, master_id, None) {
            Ok(h) => (h, String::new()),
            Err(e) => (bytes.clone(), e),
        };
    let font = FontRef::new(&hinted_bytes)
        .map_err(|e| format!("could not read the hinted preview font: {e}"))?;
    let outlines = font.outline_glyphs();
    let units_per_em = doc.font.info.units_per_em;
    let unhinted = draw_svg(
        &outlines,
        gid,
        DrawSettings::unhinted(Size::unscaled(), LocationRef::default()),
    );
    let sizes = sizes
        .iter()
        .map(|&ppem| {
            let size = Size::new(f32::from(ppem));
            let instance = problem
                .is_empty()
                .then(|| {
                    HintingInstance::new(&outlines, size, LocationRef::default(), intent.options())
                        .ok()
                })
                .flatten();
            let hinted = match &instance {
                Some(inst) => draw_svg(&outlines, gid, DrawSettings::hinted(inst, false)),
                None => draw_svg(
                    &outlines,
                    gid,
                    DrawSettings::unhinted(size, LocationRef::default()),
                ),
            };
            let advance = f64::from(
                font.glyph_metrics(size, LocationRef::default())
                    .advance_width(gid)
                    .unwrap_or(0.0),
            );
            TtSize {
                ppem,
                advance,
                hinted,
            }
        })
        .collect();
    Ok(TtWaterfall {
        units_per_em,
        unhinted,
        sizes,
        problem,
    })
}

/// "Show Point Indexes": each node's number in the exported TrueType outline.
#[tauri::command]
pub fn tt_points(
    state: Doc,
    glyph: String,
    master_id: String,
) -> CmdResult<Vec<(usize, usize, usize)>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let (bytes, _) = crate::features::preview_font(doc, &master_id, None)?;
    kernest_export::point_indexes(&bytes, &doc.font, &glyph, &master_id)
}

/// One glyph's outline as SVG path data in pixels, y down (screen space).
fn draw_svg(
    outlines: &skrifa::outline::OutlineGlyphCollection,
    gid: GlyphId,
    settings: DrawSettings,
) -> String {
    let Some(g) = outlines.get(gid) else {
        return String::new();
    };
    let mut elems: Vec<PathElement> = Vec::new();
    if g.draw(settings, &mut elems).is_err() {
        return String::new();
    }
    let n = |v: f32| format!("{v:.2}");
    let mut s = String::new();
    for e in &elems {
        match e {
            PathElement::MoveTo { x, y } => s.push_str(&format!("M{} {} ", n(*x), n(-y))),
            PathElement::LineTo { x, y } => s.push_str(&format!("L{} {} ", n(*x), n(-y))),
            PathElement::QuadTo { cx0, cy0, x, y } => {
                s.push_str(&format!("Q{} {} {} {} ", n(*cx0), n(-cy0), n(*x), n(-y)))
            }
            PathElement::CurveTo {
                cx0,
                cy0,
                cx1,
                cy1,
                x,
                y,
            } => s.push_str(&format!(
                "C{} {} {} {} {} {} ",
                n(*cx0),
                n(-cy0),
                n(*cx1),
                n(-cy1),
                n(*x),
                n(-y)
            )),
            PathElement::Close => s.push('Z'),
        }
    }
    s.trim_end().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;
    use kernest_core::{Stem, Zone};

    fn hinted_doc() -> Document {
        let mut f = sample_font();
        let id = f.masters[0].id.clone();
        f = kernest_core::hinting::set_stems(
            &f,
            &id,
            vec![Stem {
                name: "h".into(),
                horizontal: true,
                value: 100.0,
            }],
        )
        .unwrap();
        f = kernest_core::hinting::set_alignment_zones(
            &f,
            &id,
            vec![
                Zone {
                    position: 0.0,
                    size: -10.0,
                },
                Zone {
                    position: 700.0,
                    size: 10.0,
                },
            ],
        )
        .unwrap();
        Document::new(f, None)
    }

    #[test]
    fn hinted_outlines_differ_from_unhinted_at_12_ppem() {
        let mut doc = hinted_doc();
        let v = preview(&mut doc, "H", "m01", None, &[12]).unwrap();
        assert!(v.problem.is_empty(), "{}", v.problem);
        assert_eq!(v.sizes.len(), 1);
        let g = &v.sizes[0].glyphs[0];
        assert_eq!(g.name, "H");
        assert!(!g.unhinted.is_empty());
        assert_ne!(g.hinted, g.unhinted, "hinting must move edges at 12 ppem");
        assert!(g.advance > 0.0);
    }

    #[test]
    fn bad_control_instructions_report_a_problem() {
        let mut doc = hinted_doc();
        doc.font.info.control_instructions = "H point 9999 @ 12".into();
        let v = preview(&mut doc, "H", "m01", None, &[12]).unwrap();
        assert!(!v.problem.is_empty());
        let g = &v.sizes[0].glyphs[0];
        assert_eq!(g.hinted, g.unhinted, "the hinted column falls back");
    }

    /// The x edges of a hinted outline (SVG path data in pixels), sorted, unique.
    fn xs(path: &str) -> Vec<f64> {
        let mut xs: Vec<f64> = path
            .split(|c: char| c.is_ascii_alphabetic())
            .filter_map(|seg| seg.split_whitespace().next()?.parse().ok())
            .collect();
        xs.sort_by(f64::total_cmp);
        xs.dedup();
        xs
    }

    /// Handbook 14.3.2 (Pixel Size, SMO-82): the TrueType Instructor's preview hints
    /// the glyph at the chosen size, and refuses sizes it can't show.
    #[test]
    fn tt_preview_hints_the_glyph_at_its_pixel_size() {
        let mut doc = hinted_doc();
        let v = tt_preview_in(&mut doc, "H", "m01", 12, TtIntent::Grayscale).unwrap();
        assert_eq!((v.ppem, v.units_per_em), (12, 1000));
        assert!(v.problem.is_empty(), "{}", v.problem);
        assert!(v.hinted.starts_with('M') && v.hinted.ends_with('Z'));
        // Hinted at 12 px, the baseline and the cap-height zone land on whole
        // pixels (0 and 8: 700 units is 8.4 px).
        let ys: Vec<f64> = v
            .hinted
            .split(|c: char| c.is_ascii_alphabetic())
            .filter_map(|seg| seg.split_whitespace().nth(1)?.parse().ok())
            .collect();
        let (top, bottom) = (
            ys.iter().copied().fold(f64::MAX, f64::min),
            ys.iter().copied().fold(f64::MIN, f64::max),
        );
        assert_eq!((top, bottom), (-8.0, 0.0), "{}", v.hinted);
        // Twice the size, twice the advance.
        let big = tt_preview_in(&mut doc, "H", "m01", 24, TtIntent::Grayscale).unwrap();
        assert!((big.advance - 2.0 * v.advance).abs() <= 1.0);
        assert!(tt_preview_in(&mut doc, "H", "m01", 0, TtIntent::Grayscale).is_err());
        assert!(tt_preview_in(&mut doc, "H", "m01", 513, TtIntent::Grayscale).is_err());
        doc.font.glyph_mut("H").unwrap().export = false;
        doc.preview = None;
        let Err(e) = tt_preview_in(&mut doc, "H", "m01", 12, TtIntent::Grayscale) else {
            panic!("a glyph that doesn't export has no preview")
        };
        assert!(e.contains("doesn't export"), "{e}");
    }

    /// Handbook 14.3.6 (Hinting Preview, SMO-82): the preview shows the glyph's manual
    /// TrueType hints. A stem hint on H's left stem makes it a whole number of pixels
    /// wide; the snapshot is its edges at 11 px.
    #[test]
    fn tt_preview_shows_manual_hints() {
        let mut doc = hinted_doc();
        let plain = tt_preview_in(&mut doc, "H", "m01", 11, TtIntent::Grayscale).unwrap();
        let h = doc.font.glyph("H").unwrap().layer("m01").unwrap().clone();
        let kernest_core::Shape::Path(p) = &h.shapes[0] else {
            panic!("H starts with a path")
        };
        // The two bottom nodes of the first path: its left stem's edges.
        let mut bottom: Vec<usize> = (0..p.nodes.len())
            .filter(|&i| p.nodes[i].y == 0.0)
            .collect();
        bottom.sort_by(|&a, &b| p.nodes[a].x.total_cmp(&p.nodes[b].x));
        let hint = kernest_core::TtHint {
            kind: kernest_core::TtHintKind::Stem,
            horizontal: false,
            origin: [0, bottom[0]],
            target: Some([0, bottom[1]]),
            direction: None,
            other1: None,
            other2: None,
            rounding: kernest_core::TtRounding::Round,
            stem: None,
            triple: false,
            extra: String::new(),
        };
        doc.font = kernest_core::tthints::set_hints(&doc.font, "H", "m01", vec![hint]).unwrap();
        let hinted = tt_preview_in(&mut doc, "H", "m01", 11, TtIntent::Grayscale).unwrap();
        assert!(hinted.problem.is_empty(), "{}", hinted.problem);
        assert_ne!(
            hinted.hinted, plain.hinted,
            "the manual hint changes the preview"
        );
        // The left stem is the first contour.
        let edges = xs(hinted.hinted.split('Z').next().unwrap());
        let stem = (p.nodes[bottom[1]].x - p.nodes[bottom[0]].x) * 11.0 / 1000.0;
        assert!(
            (edges[1] - edges[0] - stem.round().max(1.0)).abs() < 1e-9,
            "{edges:?}"
        );
    }

    /// SMO-499: the waterfall, point numbers, and a hint that rounds under GDI
    /// ClearType only.
    #[test]
    fn the_instructor_gets_sizes_points_and_gdi_rounding() {
        let mut doc = hinted_doc();
        let w = waterfall(&mut doc, "H", "m01", &[8, 80], TtIntent::Grayscale).unwrap();
        assert_eq!(w.sizes.len(), 2);
        assert!(w.unhinted.starts_with('M') && w.sizes[1].advance > w.sizes[0].advance);
        let (bytes, _) = crate::features::preview_font(&mut doc, "m01", None).unwrap();
        let points = kernest_export::point_indexes(&bytes, &doc.font, "H", "m01").unwrap();
        let mut numbers: Vec<usize> = points.iter().map(|p| p.2).collect();
        numbers.sort_unstable();
        numbers.dedup();
        assert!(
            numbers.len() == points.len() && !points.is_empty(),
            "{points:?}"
        );

        // Snap the top of the left stem (700 units is 7.7 px at 11 ppem).
        let layer = doc.font.glyph("H").unwrap().layer("m01").unwrap().clone();
        let kernest_core::Shape::Path(p) = &layer.shapes[0] else {
            panic!("H starts with a path")
        };
        let top = (0..p.nodes.len())
            .max_by(|&a, &b| p.nodes[a].y.total_cmp(&p.nodes[b].y))
            .unwrap();
        doc.font.masters[0].alignment_zones.clear();
        let hint = kernest_core::TtHint {
            kind: kernest_core::TtHintKind::Anchor,
            horizontal: true,
            origin: [0, top],
            target: None,
            direction: None,
            other1: None,
            other2: None,
            rounding: kernest_core::TtRounding::GdiOnly,
            stem: None,
            triple: false,
            extra: String::new(),
        };
        doc.font = kernest_core::tthints::set_hints(&doc.font, "H", "m01", vec![hint]).unwrap();
        doc.revision += 1;
        let gdi = tt_preview_in(&mut doc, "H", "m01", 11, TtIntent::ClearType).unwrap();
        let dw = tt_preview_in(&mut doc, "H", "m01", 11, TtIntent::DirectWrite).unwrap();
        assert_ne!(gdi.hinted, dw.hinted, "only GDI ClearType rounds");
    }

    #[test]
    fn text_and_sizes_are_checked() {
        let mut doc = hinted_doc();
        assert!(preview(&mut doc, "", "m01", None, &[12]).is_err());
        assert!(preview(&mut doc, "H", "m01", None, &[]).is_err());
        assert!(preview(&mut doc, "H", "m01", None, &[0]).is_err());
        assert!(preview(&mut doc, "H", "m01", None, &[600]).is_err());
    }

    #[test]
    fn repeated_characters_and_spaces_keep_their_place() {
        let mut doc = hinted_doc();
        let v = preview(&mut doc, "H H", "m01", None, &[12, 12, 24]).unwrap();
        assert_eq!(v.sizes.len(), 2, "duplicate sizes are merged");
        let names: Vec<&str> = v.sizes[0].glyphs.iter().map(|g| g.name.as_str()).collect();
        assert_eq!(names, ["H", "space", "H"]);
        assert!(v.sizes[0].glyphs[1].hinted.is_empty());
        assert!(v.sizes[0].glyphs[1].advance > 0.0);
        assert_eq!(v.sizes[0].glyphs[0].hinted, v.sizes[0].glyphs[2].hinted);
    }
}
