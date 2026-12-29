//! The Import command: reads a Glyphs, UFO or designspace source, or a compiled
//! .otf/.ttf/.ttc/.pfb/.woff2 font, on a background thread and opens it as a new, unsaved Kernest font.

use std::path::{Path, PathBuf};

use kernest_core::{geometry, Font, Shape};
use kernest_import::{
    apply_metrics_to, from_font, import, import_face, parse_afm, parse_metrics, vector_shapes,
    write_glyphs, write_metrics, KeepSide, MetricsScope, Placement, VectorKind, EXTENSIONS,
};
use serde::Serialize;
use tauri::State;

use crate::clipboard;
use crate::commands::{
    doc_mut, ensure_glyph_unlocked, lock, replace, replace_dirty, status, CmdResult, DocStatus,
    Document, FontView,
};
use crate::docs::Doc;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportView {
    view: FontView,
    /// What was left out or changed while converting.
    warnings: Vec<String>,
    /// The file or package that was imported.
    source: String,
    /// Save writes back to `source`.
    in_place: bool,
}

/// The fonts in a `.ttc` collection, to ask which one to open (SMO-477).
#[tauri::command]
pub async fn collection_faces(path: String) -> CmdResult<Vec<String>> {
    tauri::async_runtime::spawn_blocking(move || {
        kernest_import::collection_faces(Path::new(path.trim()))
    })
    .await
    .map_err(|e| format!("Import stopped unexpectedly: {e}"))?
}

/// `.ufo` and `.glyphspackage` sources are folders; accept the folder itself or any file
/// inside it (such as `fontinfo.plist`), as picked in a file dialog.
fn resolve(path: &Path) -> PathBuf {
    let is_source = |p: &Path| {
        p.extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
    };
    if is_source(path) {
        return path.to_path_buf();
    }
    path.ancestors()
        .skip(1)
        .find(|p| is_source(p))
        .map(Path::to_path_buf)
        .unwrap_or_else(|| path.to_path_buf())
}

#[tauri::command]
pub async fn import_font(
    state: Doc,
    settings: State<'_, crate::settings::SettingsState>,
    path: String,
    face: Option<u32>,
) -> CmdResult<ImportView> {
    let user = crate::script::settings_of(&settings)?.user;
    let keep_names = user.keep_imported_names;
    let source = resolve(Path::new(path.trim()));
    let src = source.clone();
    let mut imported = tauri::async_runtime::spawn_blocking(move || {
        import_with_names(&src, face.unwrap_or(0), keep_names)
    })
    .await
    .map_err(|e| format!("Import stopped unexpectedly: {e}"))??;
    if user.disable_alignment_on_import {
        kernest_core::anchors::disable_automatic_alignment(&mut imported.font);
    }
    // Custom glyph data next to the source file applies, as in Glyphs (SMO-57).
    crate::commands::load_custom_glyph_data(kernest_core::displayparams::glyph_data_dir(
        &imported.font,
        source.parent(),
    ));
    let view = replace_dirty(&state, imported.font)?;
    Ok(ImportView {
        view,
        warnings: imported.warnings,
        source: source.display().to_string(),
        in_place: false,
    })
}

/// Opens a `.glyphs` file as the document itself: Save writes it back (SMO-464).
/// Files that can't be saved in place yet open as an unsaved copy, with a note.
#[tauri::command]
pub async fn open_glyphs(
    state: Doc,
    settings: State<'_, crate::settings::SettingsState>,
    path: String,
) -> CmdResult<ImportView> {
    let user = crate::script::settings_of(&settings)?.user;
    let keep_names = user.keep_imported_names;
    let source = resolve(Path::new(path.trim()));
    let file = source.clone();
    let (mut imported, kept, ufo) = tauri::async_runtime::spawn_blocking(move || {
        let mut imported = import(&file)?;
        if user.disable_alignment_on_import {
            kernest_core::anchors::disable_automatic_alignment(&mut imported.font);
        }
        let ufo = kernest_import::UfoInPlace::open(&file, &imported.font);
        let kept = match ufo {
            Some(_) => None,
            None => kernest_import::InPlace::open(&file, &imported.font),
        };
        // A file saved in place keeps its glyph names; a copy is named like an import.
        if kept.is_none() && ufo.is_none() {
            name_glyphs(&mut imported, keep_names)?;
        }
        Ok::<_, String>((imported, kept, ufo))
    })
    .await
    .map_err(|e| format!("Opening stopped unexpectedly: {e}"))??;
    crate::commands::load_custom_glyph_data(kernest_core::displayparams::glyph_data_dir(
        &imported.font,
        source.parent(),
    ));
    let in_place = kept.is_some() || ufo.is_some();
    let view = if let Some(ufo) = ufo {
        // Saving keeps the groups Kernest doesn't edit where they are.
        imported
            .warnings
            .retain(|w| !w.contains("not kerning groups"));
        let mut doc = Document::new(imported.font, Some(source.clone()));
        doc.ufo = Some(ufo);
        replace(&state, doc)?
    } else if let Some(kept) = kept {
        let mut doc = Document::new(imported.font, Some(source.clone()));
        doc.glyphs = Some(kept);
        replace(&state, doc)?
    } else {
        imported.warnings.push(
            "This file can't be saved in place, so it opened as a copy. Save keeps it as a .kernest font."
                .into(),
        );
        replace_dirty(&state, imported.font)?
    };
    Ok(ImportView {
        view,
        warnings: imported.warnings,
        source: source.display().to_string(),
        in_place,
    })
}

/// Imports a font; unless `keep_names` (Settings › User, SMO-69), glyphs named by
/// their code point (`uni0041`) get standard names, with a note.
fn import_with_names(
    path: &Path,
    face: u32,
    keep_names: bool,
) -> CmdResult<kernest_import::Imported> {
    let mut imported = import_face(path, face)?;
    name_glyphs(&mut imported, keep_names)?;
    Ok(imported)
}

fn name_glyphs(imported: &mut kernest_import::Imported, keep_names: bool) -> CmdResult<()> {
    if !keep_names {
        let (font, n) = kernest_core::rename::standard_names(&imported.font)?;
        if n > 0 {
            imported.font = font;
            imported.warnings.push(if n == 1 {
                "1 glyph got a standard name (Keep glyph names from imported files is off in Settings › User).".into()
            } else {
                format!("{n} glyphs got standard names (Keep glyph names from imported files is off in Settings › User).")
            });
        }
    }
    Ok(())
}

/// Writes the open font as a `.glyphs` source in its format version. This is a copy out: the
/// working document stays a `.kernest` font, since Glyphs cannot hold everything
/// Kernest keeps (colour layers, guides, notes).
#[tauri::command]
pub async fn save_glyphs(state: Doc, path: String) -> CmdResult<String> {
    let mut out = PathBuf::from(path.trim());
    if out.as_os_str().is_empty() {
        return Err("Choose where to save the .glyphs file.".into());
    }
    if !out.is_absolute() {
        return Err(format!(
            "\"{}\" isn't a full file path. Use Browse…, or type a path such as C:\\Fonts\\My.glyphs.",
            out.display()
        ));
    }
    if out
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        != Some("glyphs".into())
    {
        out.set_extension("glyphs");
    }
    let (font, source) = {
        let mut guard = lock(&state)?;
        let doc = doc_mut(&mut guard)?;
        (doc.font.clone(), doc.glyphs.clone())
    };
    let written = out.clone();
    tauri::async_runtime::spawn_blocking(move || match source {
        // A copy of an opened .glyphs file keeps the file's extra data.
        Some(source) => std::fs::write(&out, source.save(&font)?.text)
            .map_err(|e| format!("could not write \"{}\": {e}", out.display())),
        None => write_glyphs(&font, &out),
    })
    .await
    .map_err(|e| format!("Saving stopped unexpectedly: {e}"))??;
    Ok(written.display().to_string())
}

// ---------- Import outlines from SVG (S23) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgTextResult {
    /// What was left out while reading the SVG (strokes, text, images).
    warnings: Vec<String>,
    status: DocStatus,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgFilesResult {
    /// Glyphs whose outlines were replaced, matched by file name.
    changed: Vec<String>,
    warnings: Vec<String>,
    /// Files whose name matches no glyph, so the glyph can be added for them.
    unmatched: Vec<String>,
    status: DocStatus,
}

fn parse_placement(s: &str) -> CmdResult<Placement> {
    Placement::parse(s).ok_or_else(|| format!("Unknown SVG placement \"{s}\"."))
}

/// The cap height of the master a layer key belongs to, for fitting the SVG's height.
fn cap_height(font: &Font, glyph: &str, key: &str) -> f64 {
    font.glyph(glyph)
        .and_then(|g| g.layer(key))
        .and_then(|l| font.master(&l.master_id))
        .map(|m| m.metrics.cap_height)
        .unwrap_or(700.0)
}

/// Replaces a layer's outlines with imported shapes and gives the glyph symmetric
/// sidebearings: the advance width becomes the right edge plus the left edge.
fn place_shapes(next: &mut Font, glyph: &str, key: &str, shapes: Vec<Shape>) {
    next.glyph_mut(glyph)
        .expect("glyph exists")
        .layer_mut(key)
        .expect("layer exists")
        .shapes = shapes;
    let bounds = geometry::bounds(next, next.glyph(glyph).unwrap().layer(key).unwrap());
    if let Some(b) = bounds {
        next.glyph_mut(glyph)
            .expect("glyph exists")
            .layer_mut(key)
            .expect("layer exists")
            .width = b.max_x + b.min_x;
    }
}

/// Pastes SVG text into one glyph's layer as a single undoable step.
fn import_svg_text_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    svg: &str,
    placement: Placement,
) -> CmdResult<SvgTextResult> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    if doc.font.glyph(glyph).and_then(|g| g.layer(key)).is_none() {
        return Err(format!("\"{glyph}\" has no layer \"{key}\""));
    }
    let cap = cap_height(&doc.font, glyph, key);
    // Pasted text is SVG, or EPS (PostScript) when it starts with %! (SMO-66).
    let kind = VectorKind::of("", svg.as_bytes()).unwrap_or(VectorKind::Svg);
    let kind = if kind == VectorKind::Pdf {
        VectorKind::Svg
    } else {
        kind
    };
    let (shapes, warnings) = vector_shapes(kind, svg.as_bytes(), placement, cap)?;
    let mut next = doc.font.clone();
    place_shapes(&mut next, glyph, key, shapes);
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(SvgTextResult {
        warnings,
        status: status(doc),
    })
}

#[tauri::command]
pub fn import_svg_text(
    state: Doc,
    glyph: String,
    master_id: String,
    svg: String,
    placement: String,
) -> CmdResult<SvgTextResult> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    import_svg_text_in(doc, &glyph, &master_id, &svg, parse_placement(&placement)?)
}

/// Vector files above this size aren't read.
const MAX_VECTOR_BYTES: u64 = 50 * 1024 * 1024;

/// The files' contents, read before the font is locked.
pub(crate) fn read_vector_files(paths: &[String]) -> Vec<(String, Result<Vec<u8>, String>)> {
    paths
        .iter()
        .map(|path| {
            let bytes = match std::fs::metadata(path) {
                Ok(m) if m.len() > MAX_VECTOR_BYTES => Err("the file is over 50 MB.".to_string()),
                Ok(_) => std::fs::read(path).map_err(|e| e.to_string()),
                Err(e) => Err(e.to_string()),
            };
            (path.clone(), bytes)
        })
        .collect()
}

/// Imports one SVG, PDF or EPS file per glyph, matching each file's name to a glyph,
/// as a single undoable step. A single file whose name matches no glyph goes to
/// `target` (the glyph it was dropped on). Unmatched, unreadable or locked files are
/// reported and left out.
fn import_svg_files_in(
    doc: &mut Document,
    files: Vec<(String, Result<Vec<u8>, String>)>,
    master_id: &str,
    placement: Placement,
    target: Option<&str>,
    add_missing: bool,
) -> CmdResult<SvgFilesResult> {
    let mut next = doc.font.clone();
    let mut unmatched = Vec::new();
    let mut changed: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    let mut skipped_locked = false;
    let single = files.len() == 1;
    for (path, bytes) in files {
        let p = Path::new(&path);
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else {
            warnings.push(format!("\"{path}\" has no usable file name."));
            continue;
        };
        if add_missing && next.glyph(stem).is_none() {
            let added = kernest_core::glyphset::parse_glyph_list(stem)
                .and_then(|list| kernest_core::glyphset::add_glyphs(&next, &list))?;
            next = added.font;
        }
        let stem = match (next.glyph(stem), target) {
            (Some(_), _) => stem.to_string(),
            (None, Some(t)) if single && next.glyph(t).is_some() => t.to_string(),
            _ => {
                if kernest_core::glyphset::valid_name(stem) {
                    unmatched.push(path.clone());
                }
                warnings.push(format!("No glyph named \"{stem}\"; the file was left out."));
                continue;
            }
        };
        let stem = stem.as_str();
        let g = next.glyph(stem).expect("checked");
        if g.locked {
            skipped_locked = true;
            continue;
        }
        if g.layer(master_id).is_none() {
            warnings.push(format!(
                "\"{stem}\" has no layer for this master; it was left out."
            ));
            continue;
        }
        let bytes = match bytes {
            Ok(b) => b,
            Err(e) => {
                warnings.push(format!("\"{path}\" couldn't be read: {e}"));
                continue;
            }
        };
        let file_name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        let Some(kind) = VectorKind::of(file_name, &bytes) else {
            warnings.push(format!(
                "{stem}: Kernest imports outlines from SVG, PDF and EPS files."
            ));
            continue;
        };
        let cap = cap_height(&next, stem, master_id);
        match vector_shapes(kind, &bytes, placement, cap) {
            Ok((shapes, mut w)) => {
                place_shapes(&mut next, stem, master_id, shapes);
                changed.push(stem.to_string());
                for msg in w.drain(..) {
                    warnings.push(format!("{stem}: {msg}"));
                }
            }
            Err(e) => warnings.push(format!("{stem}: {e}")),
        }
    }
    if skipped_locked {
        warnings.push("Locked glyphs were skipped.".into());
    }
    if !changed.is_empty()
        && doc
            .history
            .apply_font(&mut doc.font, next)
            .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(SvgFilesResult {
        changed,
        warnings,
        unmatched,
        status: status(doc),
    })
}

/// What pasting outlines from another app did.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PastedOutlines {
    /// The outlines would land outside the glyph; nothing was pasted yet.
    outside: bool,
    /// Nothing was given and the clipboard holds no PDF.
    empty: bool,
    warnings: Vec<String>,
    status: DocStatus,
}

/// Plain paste from another app: the outlines are added to the layer. `text` is SVG or
/// EPS; without it they come from the PDF on the clipboard, when there is one.
/// When they would land outside it and `fit` isn't given, nothing changes and the
/// answer says so; `fit` then moves them to the origin, or leaves them where they are.
#[tauri::command]
pub fn paste_outlines(
    window: tauri::Window,
    state: Doc,
    glyph: String,
    master_id: String,
    text: Option<String>,
    fit: Option<bool>,
) -> CmdResult<PastedOutlines> {
    let source = match text {
        Some(t) if t.starts_with("%!") => Some((VectorKind::Eps, t.into_bytes())),
        Some(t) => Some((VectorKind::Svg, t.into_bytes())),
        None => clipboard::read_pdf(&window).map(|bytes| (VectorKind::Pdf, bytes)),
    };
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let Some((kind, bytes)) = source else {
        return Ok(PastedOutlines {
            outside: false,
            empty: true,
            warnings: Vec::new(),
            status: status(doc),
        });
    };
    paste_outlines_in(doc, &glyph, &master_id, kind, &bytes, fit)
}

fn paste_outlines_in(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    kind: VectorKind,
    bytes: &[u8],
    fit: Option<bool>,
) -> CmdResult<PastedOutlines> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let Some(layer) = doc.font.glyph(glyph).and_then(|g| g.layer(key)) else {
        return Err(format!("\"{glyph}\" has no layer \"{key}\""));
    };
    let placement = if fit == Some(true) {
        Placement::KeepSizeAtOrigin
    } else if kind == VectorKind::Svg {
        Placement::Pasted
    } else {
        Placement::KeepAsIs
    };
    let cap = cap_height(&doc.font, glyph, key);
    let (mut shapes, warnings) = vector_shapes(kind, bytes, placement, cap)?;
    if fit.is_none() {
        let mut alone = kernest_core::Layer::new("paste", layer.width);
        alone.shapes = shapes.clone();
        let metrics = doc.font.master(&layer.master_id).map(|m| m.metrics);
        let upm = f64::from(doc.font.info.units_per_em);
        let outside = geometry::bounds(&doc.font, &alone).is_some_and(|b| {
            let (top, bottom) = metrics.map_or((upm, -upm), |m| (m.ascender, m.descender));
            let room = upm * 0.2;
            b.max_y > top + room
                || b.min_y < bottom - room
                || b.max_x > layer.width + upm
                || b.min_x < -upm
        });
        if outside {
            return Ok(PastedOutlines {
                outside: true,
                empty: false,
                warnings,
                status: status(doc),
            });
        }
    }
    let mut next = doc.font.clone();
    if let Some(l) = next.glyph_mut(glyph).and_then(|g| g.layer_mut(key)) {
        l.shapes.append(&mut shapes);
    }
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(PastedOutlines {
        outside: false,
        empty: false,
        warnings,
        status: status(doc),
    })
}

/// The system clipboard's text, empty when it holds none. Reading it here keeps the
/// web view from asking for permission on every first paste.
#[tauri::command]
pub fn clipboard_text(window: tauri::Window) -> String {
    clipboard::read_text(&window).unwrap_or_default()
}

/// Copy outlines: the layer goes on the clipboard as SVG text and as PDF, for pasting
/// into a vector app.
#[tauri::command]
pub fn copy_outlines(
    window: tauri::Window,
    state: Doc,
    glyph: String,
    master_id: String,
) -> CmdResult<()> {
    let (svg, pdf) = outline_files(state, &glyph, &master_id)?;
    clipboard::write(&window, &svg, &pdf)
}

/// A layer as an SVG document and a PDF. The box runs from the ascender to the
/// descender over the glyph's width.
fn outline_files(state: Doc, glyph: &str, master_id: &str) -> CmdResult<(String, Vec<u8>)> {
    let mut guard = lock(&state)?;
    let font = &doc_mut(&mut guard)?.font;
    let layer = font
        .glyph(glyph)
        .and_then(|g| g.layer(master_id))
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{master_id}\""))?;
    let (top, bottom) = font.master(&layer.master_id).map_or((800.0, -200.0), |m| {
        (m.metrics.ascender, m.metrics.descender)
    });
    // Strokes are written as the outlines they draw.
    let drawn = kernest_core::stroke::expand_font(font);
    let layer = drawn
        .glyph(glyph)
        .and_then(|g| g.layer(master_id))
        .unwrap_or(layer);
    let d = geometry::svg_path(&drawn, layer);
    Ok((
        kernest_import::outline_svg(layer.width, top, bottom, &d),
        kernest_import::outline_pdf(layer.width, top, bottom, &d)?,
    ))
}

#[tauri::command]
pub fn import_svg_files(
    state: Doc,
    paths: Vec<String>,
    master_id: String,
    placement: String,
    target: Option<String>,
    add_missing: Option<bool>,
) -> CmdResult<SvgFilesResult> {
    let placement = parse_placement(&placement)?;
    let files = read_vector_files(&paths);
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    import_svg_files_in(
        doc,
        files,
        &master_id,
        placement,
        target.as_deref(),
        add_missing.unwrap_or(false),
    )
}

// ---------- Import metrics (S24) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsMaster {
    id: String,
    name: String,
}

/// What a metrics source offers, so the dialog can show a master choice for fonts.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsSourceInfo {
    /// "afm" or "font".
    kind: String,
    masters: Vec<MetricsMaster>,
    glyphs: usize,
    kerning_pairs: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsResult {
    changed: Vec<String>,
    warnings: Vec<String>,
    status: DocStatus,
}

/// The `.kernest` package folder at or above `path` (the folder itself, or a file inside it).
fn kernest_dir(path: &Path) -> Option<PathBuf> {
    path.ancestors()
        .find(|p| {
            p.extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("kernest"))
        })
        .map(Path::to_path_buf)
}

/// Loads a metrics source font: a `.kernest` package, or any source/compiled font the
/// importer reads.
pub(crate) fn load_source_font(path: &Path) -> CmdResult<Font> {
    if let Some(dir) = kernest_dir(path) {
        return Ok(kernest_import::open_package(&dir)?.0);
    }
    let src = resolve(path);
    Ok(import(&src)?.font)
}

fn read_afm(path: &Path) -> CmdResult<kernest_import::SourceMetrics> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("\"{}\" couldn't be read: {e}", path.display()))?;
    parse_afm(&text)
}

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default()
}

fn read_metrics_file(path: &Path) -> CmdResult<kernest_import::SourceMetrics> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("\"{}\" couldn't be read: {e}", path.display()))?;
    parse_metrics(&text)
}

/// File › Export Metrics: one master's spacing and kerning as a `.kmetrics` file.
#[tauri::command]
pub fn export_metrics(state: Doc, master_id: String, path: String) -> CmdResult<()> {
    let text = {
        let mut guard = lock(&state)?;
        write_metrics(&doc_mut(&mut guard)?.font, &master_id)?
    };
    std::fs::write(&path, text).map_err(|e| format!("\"{path}\" couldn't be written: {e}"))
}

/// Reads a metrics source without touching the open font, for the import dialog.
#[tauri::command]
pub async fn read_metrics_source(path: String) -> CmdResult<MetricsSourceInfo> {
    let p = PathBuf::from(path.trim());
    if extension(&p) == "afm" || extension(&p) == "kmetrics" {
        let (kind, m) = if extension(&p) == "afm" {
            ("afm", read_afm(&p)?)
        } else {
            ("metrics", read_metrics_file(&p)?)
        };
        return Ok(MetricsSourceInfo {
            kind: kind.into(),
            masters: Vec::new(),
            glyphs: m.widths.len(),
            kerning_pairs: m.kerning.len(),
        });
    }
    let font = tauri::async_runtime::spawn_blocking(move || load_source_font(&p))
        .await
        .map_err(|e| format!("Import stopped unexpectedly: {e}"))??;
    Ok(MetricsSourceInfo {
        kind: "font".into(),
        masters: font
            .masters
            .iter()
            .map(|m| MetricsMaster {
                id: m.id.clone(),
                name: m.name.clone(),
            })
            .collect(),
        glyphs: font.glyphs.len(),
        kerning_pairs: font.kerning.values().map(Vec::len).sum(),
    })
}

/// Applies source metrics to the open font's master as a single undoable step.
fn import_metrics_in(
    doc: &mut Document,
    src: &kernest_import::SourceMetrics,
    master_id: &str,
    keep: KeepSide,
    widths: bool,
    kerning: bool,
    scope: &MetricsScope,
) -> CmdResult<MetricsResult> {
    let (next, changed, warnings) =
        apply_metrics_to(&doc.font, master_id, src, keep, widths, kerning, scope)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(MetricsResult {
        changed,
        warnings,
        status: status(doc),
    })
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn import_metrics(
    state: Doc,
    path: String,
    master_id: String,
    source_master_id: String,
    keep: String,
    widths: bool,
    kerning: bool,
    only: Option<Vec<String>>,
    keep_aligned: Option<bool>,
) -> CmdResult<MetricsResult> {
    let keep =
        KeepSide::parse(&keep).ok_or_else(|| format!("Unknown sidebearing option \"{keep}\"."))?;
    let p = PathBuf::from(path.trim());
    let src = if extension(&p) == "kmetrics" {
        read_metrics_file(&p)?
    } else if extension(&p) == "afm" {
        read_afm(&p)?
    } else {
        let font = tauri::async_runtime::spawn_blocking(move || load_source_font(&p))
            .await
            .map_err(|e| format!("Import stopped unexpectedly: {e}"))??;
        let sm = if source_master_id.is_empty() {
            font.masters[0].id.clone()
        } else {
            source_master_id
        };
        from_font(&font, &sm)?
    };
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    import_metrics_in(
        doc,
        &src,
        &master_id,
        keep,
        widths,
        kerning,
        &MetricsScope {
            only: only.unwrap_or_default(),
            keep_aligned: keep_aligned.unwrap_or(false),
        },
    )
}

#[cfg(test)]
mod tests {

    /// SMO-69: Keep glyph names from imported files.
    #[test]
    fn imported_code_point_names_follow_the_keep_names_setting() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Names.glyphs");
        let mut f = kernest_core::sample::sample_font();
        f.glyph_mut("A").unwrap().name = "uni0041".into();
        kernest_import::write_glyphs(&f, &path).unwrap();
        let kept = import_with_names(&path, 0, true).unwrap();
        assert!(kept.font.glyph("uni0041").is_some());
        let renamed = import_with_names(&path, 0, false).unwrap();
        assert!(renamed.font.glyph("A").is_some());
        assert!(renamed.font.glyph("uni0041").is_none());
        assert!(
            renamed.warnings.iter().any(|w| w.contains("standard name")),
            "{:?}",
            renamed.warnings
        );
    }
    use super::*;

    #[test]
    fn resolves_files_inside_packages() {
        let p = Path::new(r"C:\fonts\My Sans.ufo\fontinfo.plist");
        assert_eq!(resolve(p), Path::new(r"C:\fonts\My Sans.ufo"));
        let p = Path::new(r"C:\fonts\My.glyphspackage\glyphs\A.glyph");
        assert_eq!(resolve(p), Path::new(r"C:\fonts\My.glyphspackage"));
        let p = Path::new(r"C:\fonts\My.glyphs");
        assert_eq!(resolve(p), p);
    }
}

#[cfg(test)]
mod svg_tests {
    use super::*;
    use kernest_core::sample::sample_font;

    const RECT: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="200"><rect x="0" y="0" width="100" height="200" fill="black"/></svg>"#;

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.5
    }

    #[test]
    fn paste_svg_replaces_outlines_in_one_step() {
        let mut doc = Document::new(sample_font(), None);
        let original = doc.font.clone();
        let cap = doc.font.master("m01").unwrap().metrics.cap_height;
        let r = import_svg_text_in(&mut doc, "A", "m01", RECT, Placement::FitCapHeight).unwrap();
        assert!(r.status.can_undo && r.status.dirty);
        let layer = doc.font.glyph("A").unwrap().layer("m01").unwrap();
        assert!(!layer.shapes.is_empty());
        let b = geometry::bounds(&doc.font, layer).unwrap();
        assert!(near(b.max_y - b.min_y, cap));
        assert!(near(b.min_x, 0.0) && near(b.min_y, 0.0));
        assert!(near(layer.width, b.max_x + b.min_x));
        doc.history.undo(&mut doc.font);
        assert_eq!(
            crate::commands::plain(&doc.font),
            crate::commands::plain(&original)
        );
    }

    #[test]
    fn paste_svg_refuses_a_locked_glyph() {
        let mut doc = Document::new(sample_font(), None);
        doc.font.glyph_mut("A").unwrap().locked = true;
        assert!(import_svg_text_in(&mut doc, "A", "m01", RECT, Placement::FitCapHeight).is_err());
    }

    #[test]
    fn svg_files_match_by_name_and_warn_about_unmatched() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("A.svg");
        let nope = dir.path().join("nope.svg");
        std::fs::write(&a, RECT).unwrap();
        std::fs::write(&nope, RECT).unwrap();
        let mut doc = Document::new(sample_font(), None);
        let paths = vec![a.display().to_string(), nope.display().to_string()];
        let r = import_svg_files_in(
            &mut doc,
            read_vector_files(&paths),
            "m01",
            Placement::FitCapHeight,
            None,
            false,
        )
        .unwrap();
        assert_eq!(r.changed, vec!["A".to_string()]);
        assert!(r
            .warnings
            .iter()
            .any(|w| w.contains("No glyph named \"nope\"")));
        assert!(r.status.can_undo);
    }

    #[test]
    fn svg_files_batch_is_one_undo_step() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("A.svg");
        let h = dir.path().join("H.svg");
        std::fs::write(&a, RECT).unwrap();
        std::fs::write(&h, RECT).unwrap();
        let mut doc = Document::new(sample_font(), None);
        let original = doc.font.clone();
        let paths = vec![a.display().to_string(), h.display().to_string()];
        let r = import_svg_files_in(
            &mut doc,
            read_vector_files(&paths),
            "m01",
            Placement::KeepSizeAtOrigin,
            None,
            false,
        )
        .unwrap();
        assert_eq!(r.changed.len(), 2);
        doc.history.undo(&mut doc.font);
        assert_eq!(
            crate::commands::plain(&doc.font),
            crate::commands::plain(&original)
        );
    }
}

#[cfg(test)]
mod metrics_tests {
    use super::*;
    use kernest_core::sample::sample_font;

    #[test]
    fn kernest_dir_finds_the_package_at_or_above_a_file() {
        let dir = Path::new(r"C:\fonts\My.kernest");
        assert_eq!(kernest_dir(dir), Some(dir.to_path_buf()));
        let inside = Path::new(r"C:\fonts\My.kernest\font.json");
        assert_eq!(kernest_dir(inside), Some(dir.to_path_buf()));
        assert_eq!(kernest_dir(Path::new(r"C:\fonts\My.glyphs")), None);
    }

    #[test]
    fn import_metrics_from_afm_is_one_undo_step() {
        let afm = "StartCharMetrics 1\nC 72 ; WX 720 ; N H ; B 80 0 640 700 ;\nEndCharMetrics\n";
        let src = parse_afm(afm).unwrap();
        let mut doc = Document::new(sample_font(), None);
        let original = doc.font.clone();
        let r = import_metrics_in(
            &mut doc,
            &src,
            "m01",
            KeepSide::Left,
            true,
            true,
            &MetricsScope::default(),
        )
        .unwrap();
        assert_eq!(r.changed, vec!["H".to_string()]);
        assert!(r.status.can_undo && r.status.dirty);
        assert_eq!(
            doc.font.glyph("H").unwrap().layer("m01").unwrap().width,
            720.0
        );
        doc.history.undo(&mut doc.font);
        assert_eq!(
            crate::commands::plain(&doc.font),
            crate::commands::plain(&original)
        );
    }
}
