//! Issue 212: outlines out to a vector app as PDF, and the edited PDFs back onto the
//! glyphs they came from.
//!
//! Each glyph is one PDF, named after it. The page is the glyph's box with a margin of a
//! quarter of the em all round, a font unit to a point, so the outline lands where it
//! was even when the other app moves the page's origin to its corner. Only the layer's
//! filled paths travel: components, strokes, masks and open paths stay as they are, and
//! strokes, text and images drawn in the other app aren't brought in.

use std::collections::HashMap;
use std::path::Path as FsPath;

use kernest_core::{geometry, model::Font, Layer, Shape};
use kernest_import::{outline_pdf_page, pdf_page_box, vector_shapes, Placement, VectorKind};
use serde::Serialize;

use crate::commands::{doc_mut, lock, status, CmdResult, DocStatus, Document};
use crate::docs::Doc;
use crate::import::read_vector_files;

/// How far apart two outlines' numbers may be and still be the same outline.
const SAME: f64 = 0.05;

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct PdfExport {
    /// PDFs written. None are when `existing` isn't empty.
    written: usize,
    /// Files already in the folder, when replacing them wasn't agreed to.
    existing: Vec<String>,
    /// Glyphs built only from components (or strokes): nothing of their own to edit.
    left_out: Vec<String>,
    /// Glyphs exported without their components, strokes, masks or open paths.
    partial: Vec<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PdfSkipped {
    file: String,
    /// "glyph", "twice", "locked", "layer", "size", "empty" or "read".
    reason: &'static str,
    /// What the reader said, for "read".
    detail: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfImport {
    changed: Vec<String>,
    unchanged: usize,
    skipped: Vec<PdfSkipped>,
    /// Files with strokes, text or images, which weren't brought in.
    ignored: Vec<String>,
    status: DocStatus,
}

/// A glyph's file name without `.pdf`: a `_` follows each capital, so `a` and `A` don't
/// share a file on Windows, and a device name gets one in front.
fn file_stem(glyph: &str) -> String {
    let mut out = String::new();
    for c in glyph.chars() {
        out.push(c);
        if c.is_uppercase() {
            out.push('_');
        }
    }
    kernest_export::safe_file_name(&out).unwrap_or_else(|| "_".into())
}

/// Every glyph's file name without `.pdf`, in font order, numbered where two would
/// still be one file. Export and import work it out the same way.
fn file_stems(font: &Font) -> HashMap<&str, String> {
    let mut used = std::collections::HashSet::new();
    font.glyphs
        .iter()
        .map(|g| {
            let base = file_stem(&g.name);
            let mut stem = base.clone();
            let mut n = 1;
            while !used.insert(stem.to_lowercase()) {
                n += 1;
                stem = format!("{base}~{n}");
            }
            (g.name.as_str(), stem)
        })
        .collect()
}

/// The part of a layer that travels.
fn travels(shape: &Shape) -> bool {
    matches!(shape, Shape::Path(p) if p.closed && !p.mask && p.stroke.is_none())
}

fn margin(font: &Font) -> f64 {
    (f64::from(font.info.units_per_em) / 4.0).round()
}

/// The bottom and top of the layer's master.
fn heights(font: &Font, layer: &Layer) -> (f64, f64) {
    font.master(&layer.master_id).map_or((-200.0, 800.0), |m| {
        (m.metrics.descender, m.metrics.ascender)
    })
}

/// The layer's travelling paths as path data.
fn path_data(font: &Font, layer: &Layer) -> String {
    let mut own = Layer::new("pdf", layer.width);
    own.shapes = layer
        .shapes
        .iter()
        .filter(|s| travels(s))
        .cloned()
        .collect();
    geometry::svg_path(font, &own)
}

fn pdf_of(font: &Font, layer: &Layer) -> Result<Vec<u8>, String> {
    let (bottom, top) = heights(font, layer);
    let m = margin(font);
    outline_pdf_page(
        [-m, bottom - m, layer.width.max(1.0) + m, top + m],
        &path_data(font, layer),
    )
}

/// A PDF's filled outlines moved back into the layer's coordinates, and whether it had
/// strokes, text or images too.
fn outlines_of(
    font: &Font,
    layer: &Layer,
    bytes: &[u8],
) -> Result<(Vec<Shape>, bool), (&'static str, String)> {
    let page = pdf_page_box(bytes).map_err(|e| ("read", e))?;
    let (bottom, top) = heights(font, layer);
    let m = margin(font);
    // A page of another height wasn't exported from here, or had its artboard changed:
    // where its outlines belong isn't known.
    if ((page[3] - page[1]) - (top - bottom + 2.0 * m)).abs() > 1.0 {
        return Err(("size", String::new()));
    }
    let (dx, dy) = (-page[0] - m, -page[1] - m + bottom);
    let (mut shapes, warnings) =
        vector_shapes(VectorKind::Pdf, bytes, Placement::KeepAsIs, top - bottom)
            .map_err(|e| ("empty", e))?;
    // Clipping paths don't count: apps add their own round the page.
    let mut ignored = warnings
        .iter()
        .any(|w| w.starts_with("Text ") || w.starts_with("Images ") || w.contains(" stroked path"));
    ignored |= shapes
        .iter()
        .any(|s| matches!(s, Shape::Path(p) if p.stroke.is_some()));
    shapes.retain(travels);
    for shape in &mut shapes {
        if let Shape::Path(p) = shape {
            for n in &mut p.nodes {
                n.x += dx;
                n.y += dy;
            }
        }
    }
    Ok((shapes, ignored))
}

/// Every segment of some path data, each the same whichever way it was drawn, so two
/// outlines compare alike whatever their start points and order.
fn segments(d: &str) -> Vec<Vec<f64>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    let (mut at, mut start) = ((0.0, 0.0), (0.0, 0.0));
    let mut rest = d;
    while let Some(op) = rest.chars().next() {
        rest = &rest[op.len_utf8()..];
        let end = rest
            .find(|c: char| c.is_ascii_alphabetic())
            .unwrap_or(rest.len());
        let n: Vec<f64> = rest[..end]
            .split_whitespace()
            .filter_map(|v| v.parse().ok())
            .collect();
        rest = &rest[end..];
        let mut points = vec![at];
        points.extend(n.as_chunks::<2>().0.iter().map(|&[x, y]| (x, y)));
        match op {
            'M' => {
                at = points[points.len() - 1];
                start = at;
                continue;
            }
            'Z' => points.push(start),
            _ => {}
        }
        at = points[points.len() - 1];
        // A closing line of no length draws nothing.
        if points.len() == 2 && close(points[0], points[1]) {
            continue;
        }
        out.push(points);
    }
    let mut flat: Vec<Vec<f64>> = out
        .into_iter()
        .map(|p| {
            let forward: Vec<f64> = p.iter().flat_map(|&(x, y)| [x, y]).collect();
            let back: Vec<f64> = p.iter().rev().flat_map(|&(x, y)| [x, y]).collect();
            if back < forward {
                back
            } else {
                forward
            }
        })
        .collect();
    flat.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    flat
}

fn close(a: (f64, f64), b: (f64, f64)) -> bool {
    (a.0 - b.0).abs() <= SAME && (a.1 - b.1).abs() <= SAME
}

/// Whether two sets of paths draw the same outline.
fn same_outline(font: &Font, layer: &Layer, imported: &[Shape]) -> bool {
    // The current outline goes through the same writing and reading as the imported
    // one, so curves and rounding match.
    let now = match pdf_of(font, layer)
        .ok()
        .map(|b| outlines_of(font, layer, &b))
    {
        Some(Ok((shapes, _))) => shapes,
        _ => Vec::new(),
    };
    let data = |shapes: &[Shape]| {
        let mut l = Layer::new("pdf", layer.width);
        l.shapes = shapes.to_vec();
        segments(&geometry::svg_path(font, &l))
    };
    let (a, mut b) = (data(&now), data(imported));
    a.len() == b.len()
        && a.iter().all(|x| {
            let found = b.iter().position(|y| {
                x.len() == y.len() && x.iter().zip(y).all(|(p, q)| (p - q).abs() <= SAME)
            });
            found.map(|i| b.swap_remove(i)).is_some()
        })
}

fn export_pdfs_in(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    folder: &FsPath,
    replace: bool,
) -> Result<PdfExport, String> {
    let mut out = PdfExport::default();
    let mut files: Vec<(String, &Layer)> = Vec::new();
    let stems = file_stems(font);
    for name in glyphs {
        let Some(layer) = font.glyph(name).and_then(|g| g.layer(master_id)) else {
            out.left_out.push(name.clone());
            continue;
        };
        let own = layer.shapes.iter().filter(|s| travels(s)).count();
        // An empty glyph goes out as a blank page to draw on.
        if own == 0 && !layer.shapes.is_empty() {
            out.left_out.push(name.clone());
            continue;
        }
        if own < layer.shapes.len() {
            out.partial.push(name.clone());
        }
        files.push((format!("{}.pdf", stems[name.as_str()]), layer));
    }
    if !replace {
        out.existing = files
            .iter()
            .filter(|(file, _)| folder.join(file).exists())
            .map(|(file, _)| file.clone())
            .collect();
        if !out.existing.is_empty() {
            return Ok(out);
        }
    }
    for (file, layer) in files {
        std::fs::write(folder.join(&file), pdf_of(font, layer)?)
            .map_err(|e| format!("Couldn't write {file}: {e}"))?;
        out.written += 1;
    }
    Ok(out)
}

/// The glyph a file belongs to: by the name it was exported under or its own name, then
/// by the exported name in another case, then by a code point such as `uni4E00` or
/// `U+4E00`. The exact names come first: `N.pdf` is `N`, though `n` goes out as `n.pdf`.
fn glyph_for<'a>(font: &'a Font, stems: &HashMap<String, &'a str>, stem: &str) -> Option<&'a str> {
    if let Some(name) = stems.get(stem) {
        return Some(name);
    }
    if let Some(g) = font.glyph(stem) {
        return Some(&g.name);
    }
    let lower = stem.to_lowercase();
    if let Some((_, name)) = stems.iter().find(|(s, _)| s.to_lowercase() == lower) {
        return Some(name);
    }
    let hex = ["uni", "U+", "u"]
        .iter()
        .find_map(|p| stem.strip_prefix(p))
        .filter(|h| (4..=6).contains(&h.len()))?;
    let code = u32::from_str_radix(hex, 16).ok()?;
    font.glyphs
        .iter()
        .find(|g| g.unicodes.iter().any(|c| c.0 == code))
        .map(|g| g.name.as_str())
}

fn import_pdfs_in(
    doc: &mut Document,
    files: Vec<(String, Result<Vec<u8>, String>)>,
    master_id: &str,
) -> CmdResult<PdfImport> {
    let mut next = doc.font.clone();
    let mut changed: Vec<String> = Vec::new();
    let mut skipped = Vec::new();
    let mut ignored = Vec::new();
    let mut unchanged = 0;
    let stems: HashMap<String, &str> = file_stems(&doc.font)
        .into_iter()
        .map(|(name, stem)| (stem, name))
        .collect();
    for (path, bytes) in files {
        let path = FsPath::new(&path);
        let file = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        let mut skip = |reason, detail| {
            skipped.push(PdfSkipped {
                file: file.clone(),
                reason,
                detail,
            });
        };
        let Some(name) = glyph_for(&doc.font, &stems, stem) else {
            skip("glyph", String::new());
            continue;
        };
        let Some(glyph) = next.glyph(name) else {
            continue;
        };
        if changed.iter().any(|n| n == name) {
            skip("twice", String::new());
            continue;
        }
        if glyph.locked {
            skip("locked", String::new());
            continue;
        }
        let Some(layer) = glyph.layer(master_id) else {
            skip("layer", String::new());
            continue;
        };
        let bytes = match bytes {
            Ok(b) => b,
            Err(e) => {
                skip("read", e);
                continue;
            }
        };
        let (shapes, left_out) = match outlines_of(&next, layer, &bytes) {
            Ok(s) => s,
            // A blank page for a glyph with nothing drawn is as it was.
            Err(("empty", _)) if !layer.shapes.iter().any(travels) => {
                unchanged += 1;
                continue;
            }
            Err((reason, detail)) => {
                skip(reason, detail);
                continue;
            }
        };
        if left_out {
            ignored.push(file.clone());
        }
        // Nothing filled is left: the glyph's own outlines aren't cleared for that.
        if shapes.is_empty() && layer.shapes.iter().any(travels) {
            skip("empty", String::new());
            continue;
        }
        if same_outline(&next, layer, &shapes) {
            unchanged += 1;
            continue;
        }
        let mut drawn = Layer::new("pdf", layer.width);
        drawn.shapes = shapes;
        kernest_core::pathops::correct_direction(&mut drawn);
        if !layer.shapes.is_empty() {
            kernest_core::layers::add_backup_in_place(
                &mut next,
                name,
                master_id,
                "Before PDF import",
            )?;
        }
        if let Some(layer) = next.glyph_mut(name).and_then(|g| g.layer_mut(master_id)) {
            // The new outlines take the old ones' place; everything else stays.
            let mut kept: Vec<Shape> = layer.shapes.drain(..).filter(|s| !travels(s)).collect();
            layer.shapes = drawn.shapes;
            layer.shapes.append(&mut kept);
            changed.push(name.to_string());
        }
    }
    if !changed.is_empty()
        && doc
            .history
            .apply_font_as(&mut doc.font, next, "Import edited PDFs")
            .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(PdfImport {
        changed,
        unchanged,
        skipped,
        ignored,
        status: status(doc),
    })
}

#[tauri::command]
pub fn export_outline_pdfs(
    state: Doc,
    glyphs: Vec<String>,
    master_id: String,
    folder: String,
    replace: bool,
) -> CmdResult<PdfExport> {
    let font = {
        let mut guard = lock(&state)?;
        doc_mut(&mut guard)?.font.clone()
    };
    export_pdfs_in(&font, &glyphs, &master_id, FsPath::new(&folder), replace)
}

#[tauri::command]
pub fn import_outline_pdfs(
    state: Doc,
    paths: Vec<String>,
    master_id: String,
) -> CmdResult<PdfImport> {
    let files = read_vector_files(&paths);
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    import_pdfs_in(doc, files, &master_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;

    fn layer<'a>(font: &'a Font, glyph: &str) -> &'a Layer {
        font.glyph(glyph).unwrap().layer("m01").unwrap()
    }

    fn export(doc: &Document, names: &[&str], folder: &FsPath, replace: bool) -> PdfExport {
        let names: Vec<String> = names.iter().map(|s| s.to_string()).collect();
        export_pdfs_in(&doc.font, &names, "m01", folder, replace).unwrap()
    }

    fn import(doc: &mut Document, folder: &FsPath, files: &[&str]) -> PdfImport {
        let paths: Vec<String> = files
            .iter()
            .map(|f| folder.join(f).display().to_string())
            .collect();
        import_pdfs_in(doc, read_vector_files(&paths), "m01").unwrap()
    }

    /// The PDF as another app might save it: the page's origin at its corner, the
    /// content moved to match and compressed, and `edit` done to the outline.
    fn resaved(bytes: &[u8], edit: &str) -> Vec<u8> {
        use lopdf::{Document as Pdf, Object};
        let mut pdf = Pdf::load_mem(bytes).unwrap();
        let page = *pdf.get_pages().values().next().unwrap();
        let b = pdf_page_box(bytes).unwrap();
        let content = String::from_utf8(pdf.get_page_content(page)).unwrap();
        let moved = format!("q 1 0 0 1 {} {} cm\n{content}{edit}Q\n", -b[0], -b[1]);
        let mut stream = lopdf::Stream::new(lopdf::Dictionary::new(), moved.into_bytes());
        stream.compress().unwrap();
        let id = pdf.add_object(stream);
        let dict = pdf.get_object_mut(page).unwrap().as_dict_mut().unwrap();
        dict.set("Contents", id);
        dict.set(
            "MediaBox",
            vec![
                Object::Real(0.0),
                Object::Real(0.0),
                Object::Real(b[2] - b[0]),
                Object::Real(b[3] - b[1]),
            ],
        );
        let mut out = Vec::new();
        pdf.save_to(&mut out).unwrap();
        out
    }

    #[test]
    fn capitals_get_their_own_files() {
        assert_eq!(file_stem("a"), "a");
        assert_eq!(file_stem("A"), "A_");
        assert_eq!(file_stem("AE.sc"), "A_E_.sc");
        assert_eq!(file_stem("con"), "_con");
        // A glyph named like another's file gets a file of its own.
        let mut font = sample_font();
        let h = font.glyph("H").unwrap().clone();
        let mut other = h.clone();
        other.name = "h_".into();
        font.glyphs.push(other);
        let stems = file_stems(&font);
        assert_eq!((&*stems["H"], &*stems["h_"]), ("H_", "h_~2"));
    }

    #[test]
    fn an_untouched_round_trip_changes_nothing() {
        let mut doc = Document::new(sample_font(), None);
        let folder = tempfile::tempdir().unwrap();
        let names = ["H", "O", "o", "n", "space"];
        let r = export(&doc, &names, folder.path(), false);
        assert_eq!(r.written, 5, "{r:?}");
        let before = doc.font.clone();
        let files = ["H_.pdf", "O_.pdf", "o.pdf", "n.pdf", "space.pdf"];
        let r = import(&mut doc, folder.path(), &files);
        assert_eq!((r.changed.len(), r.unchanged), (0, 5), "{:?}", r.skipped);
        assert_eq!(doc.font, before);
        // The same after another app moved the page's origin and compressed it.
        for f in ["H_.pdf", "O_.pdf", "o.pdf", "n.pdf"] {
            let path = folder.path().join(f);
            let bytes = std::fs::read(&path).unwrap();
            std::fs::write(&path, resaved(&bytes, "")).unwrap();
        }
        let r = import(&mut doc, folder.path(), &files);
        assert_eq!((r.changed.len(), r.unchanged), (0, 5), "{:?}", r.skipped);
        // Files already there aren't replaced unasked.
        let r = export(&doc, &names, folder.path(), false);
        assert_eq!((r.written, r.existing.len()), (0, 5));
        assert_eq!(export(&doc, &names, folder.path(), true).written, 5);
    }

    #[test]
    fn an_edited_outline_replaces_the_glyphs_own_and_keeps_the_rest() {
        let mut doc = Document::new(sample_font(), None);
        let folder = tempfile::tempdir().unwrap();
        export(&doc, &["H"], folder.path(), false);
        let path = folder.path().join("H_.pdf");
        let bytes = std::fs::read(&path).unwrap();
        // A square drawn below the baseline and left of the origin, in font units.
        std::fs::write(&path, resaved(&bytes, "-50 -100 40 40 re f\n")).unwrap();
        let before = layer(&doc.font, "H").clone();
        let r = import(&mut doc, folder.path(), &["H_.pdf"]);
        assert_eq!(r.changed, vec!["H".to_string()], "{:?}", r.skipped);
        let after = layer(&doc.font, "H");
        assert_eq!(after.width, before.width);
        assert_eq!(after.anchors, before.anchors);
        assert_eq!(after.shapes.len(), before.shapes.len() + 1);
        let b = geometry::bounds(&doc.font, after).unwrap();
        assert!(
            (b.min_x + 50.0).abs() < 0.1 && (b.min_y + 100.0).abs() < 0.1,
            "{b:?}"
        );
        let glyph = doc.font.glyph("H").unwrap();
        assert!(glyph
            .layers
            .iter()
            .any(|l| l.backup.as_deref() == Some("Before PDF import")));
        assert_eq!(
            doc.history.undo_info().map(|s| s.action),
            Some("Import edited PDFs")
        );
        doc.history.undo(&mut doc.font);
        assert_eq!(layer(&doc.font, "H").shapes, before.shapes);
    }

    #[test]
    fn a_file_named_after_a_capital_goes_to_the_capital() {
        let mut doc = Document::new(sample_font(), None);
        let folder = tempfile::tempdir().unwrap();
        export(&doc, &["H"], folder.path(), false);
        let bytes = std::fs::read(folder.path().join("H_.pdf")).unwrap();
        // The sample has both `N` and `n`, and `n` is the one that goes out as `n.pdf`.
        std::fs::write(folder.path().join("N.pdf"), &bytes).unwrap();
        let r = import(&mut doc, folder.path(), &["N.pdf"]);
        assert_eq!(r.changed, vec!["N".to_string()], "{:?}", r.skipped);
        // An app that changed the case of an exported name is still followed.
        std::fs::write(folder.path().join("h_.pdf"), &bytes).unwrap();
        assert_eq!(import(&mut doc, folder.path(), &["h_.pdf"]).unchanged, 1);
    }

    #[test]
    fn strokes_and_text_are_left_out_and_said_so() {
        let mut doc = Document::new(sample_font(), None);
        let folder = tempfile::tempdir().unwrap();
        export(&doc, &["H"], folder.path(), false);
        let path = folder.path().join("H_.pdf");
        let bytes = std::fs::read(&path).unwrap();
        let before = doc.font.clone();
        for edit in [
            "0 0 m 300 300 l S\n",
            "10 w 0 0 200 200 re S\n",
            "BT (a) Tj ET\n",
        ] {
            std::fs::write(&path, resaved(&bytes, edit)).unwrap();
            let r = import(&mut doc, folder.path(), &["H_.pdf"]);
            assert_eq!((r.unchanged, r.ignored.len()), (1, 1), "{edit}");
            assert_eq!(doc.font, before, "{edit}");
        }
        // A filled shape with a stroke round it comes in as the filled shape alone.
        std::fs::write(&path, resaved(&bytes, "10 w 0 0 40 40 re B\n")).unwrap();
        let r = import(&mut doc, folder.path(), &["H_.pdf"]);
        assert_eq!((r.changed.len(), r.ignored.len()), (1, 1));
        assert!(layer(&doc.font, "H").shapes.iter().all(travels));
        // Nothing filled at all leaves the glyph alone.
        let blank = kernest_import::outline_pdf_page(pdf_page_box(&bytes).unwrap(), "").unwrap();
        std::fs::write(&path, resaved(&blank, "0 0 m 300 300 l S\n")).unwrap();
        let r = import(&mut doc, folder.path(), &["H_.pdf"]);
        assert_eq!((r.changed.len(), r.skipped[0].reason), (0, "empty"));
    }

    #[test]
    fn components_stay_and_a_glyph_of_only_components_isnt_exported() {
        let mut doc = Document::new(sample_font(), None);
        let component = Shape::component("o", [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
        let shapes = |doc: &mut Document, glyph: &str| {
            let layer = doc.font.glyph_mut(glyph).unwrap().layer_mut("m01").unwrap();
            std::mem::take(&mut layer.shapes)
        };
        let mut mixed = shapes(&mut doc, "H");
        mixed.push(component.clone());
        doc.font
            .glyph_mut("H")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes = mixed;
        shapes(&mut doc, "O");
        doc.font
            .glyph_mut("O")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes = vec![component.clone()];
        let folder = tempfile::tempdir().unwrap();
        let r = export(&doc, &["H", "O"], folder.path(), false);
        assert_eq!(
            (r.written, r.partial, r.left_out),
            (1, vec!["H".into()], vec!["O".into()])
        );
        let path = folder.path().join("H_.pdf");
        let bytes = std::fs::read(&path).unwrap();
        std::fs::write(&path, resaved(&bytes, "0 0 40 40 re f\n")).unwrap();
        let r = import(&mut doc, folder.path(), &["H_.pdf"]);
        assert_eq!(r.changed, vec!["H".to_string()], "{:?}", r.skipped);
        assert_eq!(layer(&doc.font, "H").shapes.last(), Some(&component));
    }

    #[test]
    fn files_it_cant_place_are_left_out_and_named() {
        let mut doc = Document::new(sample_font(), None);
        let folder = tempfile::tempdir().unwrap();
        export(&doc, &["H"], folder.path(), false);
        let bytes = std::fs::read(folder.path().join("H_.pdf")).unwrap();
        std::fs::write(folder.path().join("nothing.pdf"), &bytes).unwrap();
        // A page that isn't one Kernest exported.
        let other = kernest_import::outline_pdf(600.0, 800.0, -200.0, "M0 0L10 0L10 10Z").unwrap();
        std::fs::write(folder.path().join("O_.pdf"), other).unwrap();
        std::fs::write(folder.path().join("n.pdf"), b"not a pdf").unwrap();
        let before = doc.font.clone();
        let r = import(&mut doc, folder.path(), &["nothing.pdf", "O_.pdf", "n.pdf"]);
        let reasons: Vec<&str> = r.skipped.iter().map(|s| s.reason).collect();
        assert_eq!(reasons, ["glyph", "size", "read"]);
        assert_eq!(doc.font, before);
        // Two files for one glyph: the first one counts.
        std::fs::write(
            folder.path().join("H_.pdf"),
            resaved(&bytes, "0 0 40 40 re f\n"),
        )
        .unwrap();
        std::fs::write(
            folder.path().join("uni0048.pdf"),
            resaved(&bytes, "0 0 90 90 re f\n"),
        )
        .unwrap();
        let r = import(&mut doc, folder.path(), &["H_.pdf", "uni0048.pdf"]);
        assert_eq!((r.changed.len(), r.skipped[0].reason), (1, "twice"));
        doc.history.undo(&mut doc.font);
        // A code point names its glyph too.
        std::fs::write(folder.path().join("U+0048.pdf"), &bytes).unwrap();
        assert_eq!(
            import(&mut doc, folder.path(), &["U+0048.pdf"]).unchanged,
            1
        );
    }
}
