//! The Import page's drawings (SMO-542): many SVG, PDF or EPS files, or pasted text,
//! each into the glyph chosen for it, as one undoable step.

use std::path::Path;

use kernest_core::{geometry, model::Background, Layer, Shape};
use kernest_import::{vector_shapes, Placement, VectorKind};
use serde::{Deserialize, Serialize};

use crate::commands::{doc_mut, lock, status, CmdResult, DocStatus, Document};
use crate::docs::Doc;
use crate::import::read_vector_files;

/// One drawing and the glyph it goes into. `fit` is the bottom and top to scale it
/// between; without it the drawing keeps its own size.
#[derive(Deserialize)]
pub struct Drawing {
    path: Option<String>,
    text: Option<String>,
    #[serde(default)]
    glyph: String,
    fit: Option<[f64; 2]>,
}

/// What to do with a glyph that already has an outline.
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Existing {
    Replace,
    Background,
    Skip,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct DrawingOptions {
    /// Keeping size: leave the drawing where it was drawn, not on the baseline.
    as_drawn: bool,
    direction: bool,
    extremes: bool,
    existing: Existing,
    backup: bool,
}

/// A drawing as the page shows it before anything is imported.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawingPreview {
    d: String,
    /// Left, bottom, width and height of the outline, in the drawing's own units.
    bounds: [f64; 4],
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawingsResult {
    changed: Vec<String>,
    warnings: Vec<String>,
    status: DocStatus,
}

/// Each drawing's bytes and a name to report it by, read before the font is locked.
fn read(drawings: &[Drawing]) -> Vec<(String, Result<Vec<u8>, String>)> {
    drawings
        .iter()
        .map(|d| match (&d.path, &d.text) {
            (Some(path), _) => read_vector_files(std::slice::from_ref(path)).remove(0),
            (None, text) => (
                String::new(),
                Ok(text.clone().unwrap_or_default().into_bytes()),
            ),
        })
        .collect()
}

fn shapes_of(
    path: &str,
    bytes: Result<Vec<u8>, String>,
    placement: Placement,
    height: f64,
) -> Result<(Vec<Shape>, Vec<String>), String> {
    let bytes = bytes?;
    let name = Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    let kind = VectorKind::of(name, &bytes)
        .ok_or("Kernest imports outlines from SVG, PDF and EPS files.")?;
    vector_shapes(kind, &bytes, placement, height)
}

#[tauri::command]
pub fn preview_drawings(state: Doc, drawings: Vec<Drawing>) -> CmdResult<Vec<DrawingPreview>> {
    let files = read(&drawings);
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    Ok(files
        .into_iter()
        .map(
            |(path, bytes)| match shapes_of(&path, bytes, Placement::KeepSizeAtOrigin, 700.0) {
                Ok((shapes, _)) => {
                    let mut layer = Layer::new("preview", 0.0);
                    layer.shapes = shapes;
                    let b = geometry::bounds(&doc.font, &layer);
                    DrawingPreview {
                        d: geometry::svg_path(&doc.font, &layer),
                        bounds: b.map_or([0.0; 4], |b| {
                            [b.min_x, b.min_y, b.max_x - b.min_x, b.max_y - b.min_y]
                        }),
                        error: None,
                    }
                }
                Err(e) => DrawingPreview {
                    d: String::new(),
                    bounds: [0.0; 4],
                    error: Some(e),
                },
            },
        )
        .collect())
}

fn import_drawings_in(
    doc: &mut Document,
    drawings: &[Drawing],
    files: Vec<(String, Result<Vec<u8>, String>)>,
    master_id: &str,
    options: DrawingOptions,
) -> CmdResult<DrawingsResult> {
    let mut next = doc.font.clone();
    let mut changed: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    for (drawing, (path, bytes)) in drawings.iter().zip(files) {
        let name = drawing.glyph.as_str();
        if name.is_empty() {
            continue;
        }
        if changed.iter().any(|n| n == name) {
            warnings.push(format!(
                "\"{name}\" was given two drawings; only the first was used."
            ));
            continue;
        }
        // The drawing is read before a glyph is added, so a bad file adds nothing.
        let placement = match drawing.fit {
            Some(_) => Placement::FitCapHeight,
            None if options.as_drawn => Placement::KeepAsIs,
            None => Placement::KeepSizeAtOrigin,
        };
        let [bottom, top] = drawing.fit.unwrap_or([0.0, 700.0]);
        let (shapes, notes) = match shapes_of(&path, bytes, placement, top - bottom) {
            Ok(x) => x,
            Err(e) => {
                warnings.push(format!("{name}: {e}"));
                continue;
            }
        };
        if next.glyph(name).is_none() {
            next = kernest_core::glyphset::parse_glyph_list(name)
                .and_then(|list| kernest_core::glyphset::add_glyphs(&next, &list))?
                .font;
        }
        let Some(glyph) = next.glyph(name) else {
            warnings.push(format!("No glyph named \"{name}\"; the file was left out."));
            continue;
        };
        if glyph.locked {
            warnings.push("Locked glyphs were skipped.".into());
            continue;
        }
        let Some(layer) = glyph.layer(master_id) else {
            warnings.push(format!(
                "\"{name}\" has no layer for this master; it was left out."
            ));
            continue;
        };
        let drawn = !layer.shapes.is_empty();
        if drawn && options.existing == Existing::Skip {
            warnings.push(format!(
                "\"{name}\" already has a drawing; it was left out."
            ));
            continue;
        }
        if drawn && options.backup {
            next = kernest_core::layers::add_backup(&next, name, master_id, "Before import")?.0;
        }
        let layer = next
            .glyph_mut(name)
            .and_then(|g| g.layer_mut(master_id))
            .expect("checked");
        if drawn && options.existing == Existing::Background {
            layer.background = Some(Background {
                shapes: layer.shapes.clone(),
                anchors: layer.anchors.clone(),
            });
        }
        layer.shapes = shapes;
        if drawing.fit.is_some() && bottom != 0.0 {
            for shape in &mut layer.shapes {
                if let Shape::Path(p) = shape {
                    p.nodes.iter_mut().for_each(|n| n.y += bottom);
                }
            }
        }
        if options.direction {
            kernest_core::pathops::correct_direction(layer);
        }
        if options.extremes {
            kernest_core::pathops::add_extremes(layer, None);
        }
        // The same sidebearing on both sides.
        let layer = next.glyph(name).and_then(|g| g.layer(master_id));
        if let Some(b) = layer.and_then(|l| geometry::bounds(&next, l)) {
            next.glyph_mut(name)
                .and_then(|g| g.layer_mut(master_id))
                .expect("checked")
                .width = b.max_x + b.min_x;
        }
        changed.push(name.to_string());
        warnings.extend(notes.into_iter().map(|n| format!("{name}: {n}")));
    }
    warnings.dedup();
    if !changed.is_empty()
        && doc
            .history
            .apply_font(&mut doc.font, next)
            .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(DrawingsResult {
        changed,
        warnings,
        status: status(doc),
    })
}

#[tauri::command]
pub fn import_drawings(
    state: Doc,
    drawings: Vec<Drawing>,
    master_id: String,
    options: DrawingOptions,
) -> CmdResult<DrawingsResult> {
    let files = read(&drawings);
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    import_drawings_in(doc, &drawings, files, &master_id, options)
}

/// The files directly inside a folder, by name, for the Import page.
#[tauri::command]
pub fn list_import_files(folder: String) -> CmdResult<Vec<String>> {
    let mut files: Vec<String> = std::fs::read_dir(&folder)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path().display().to_string())
        .collect();
    files.sort_by_key(|f| f.to_lowercase());
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;

    const RECT: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="200"><rect x="0" y="0" width="100" height="200" fill="black"/></svg>"#;

    fn drawing(glyph: &str, fit: Option<[f64; 2]>) -> Drawing {
        Drawing {
            path: None,
            text: Some(RECT.into()),
            glyph: glyph.into(),
            fit,
        }
    }

    fn run(
        doc: &mut Document,
        list: &[Drawing],
        existing: Existing,
        backup: bool,
    ) -> DrawingsResult {
        let options = DrawingOptions {
            as_drawn: false,
            direction: true,
            extremes: true,
            existing,
            backup,
        };
        import_drawings_in(doc, list, read(list), "m01", options).unwrap()
    }

    #[test]
    fn fits_between_the_heights_given_and_keeps_the_old_drawing() {
        let mut doc = Document::new(sample_font(), None);
        let before = doc
            .font
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .shapes
            .clone();
        let r = run(
            &mut doc,
            &[drawing("H", Some([-200.0, 500.0]))],
            Existing::Background,
            true,
        );
        assert_eq!(r.changed, vec!["H".to_string()]);
        let g = doc.font.glyph("H").unwrap();
        let layer = g.layer("m01").unwrap();
        let b = geometry::bounds(&doc.font, layer).unwrap();
        assert!((b.min_y + 200.0).abs() < 0.5 && (b.max_y - 500.0).abs() < 0.5);
        assert_eq!(layer.background.as_ref().unwrap().shapes, before);
        assert!(g
            .layers
            .iter()
            .any(|l| l.backup.as_deref() == Some("Before import")));
        doc.history.undo(&mut doc.font);
        assert_eq!(
            doc.font.glyph("H").unwrap().layer("m01").unwrap().shapes,
            before
        );
    }

    #[test]
    fn skip_leaves_a_drawn_glyph_and_a_missing_one_is_added() {
        let mut doc = Document::new(sample_font(), None);
        let before = doc
            .font
            .glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .shapes
            .clone();
        let r = run(
            &mut doc,
            &[
                drawing("H", None),
                drawing("Omega", None),
                drawing("", None),
            ],
            Existing::Skip,
            false,
        );
        assert_eq!(r.changed, vec!["Omega".to_string()]);
        assert_eq!(
            doc.font.glyph("H").unwrap().layer("m01").unwrap().shapes,
            before
        );
    }
}
