//! Images placed on glyph layers (S33) and annotations (S32).
//!
//! An image is stored by path, relative to the font file where it sits next to it,
//! so a folder of scans travels with the font. The editor gets the picture as a
//! data URL, since the web view can't read local files itself.

use std::path::{Path, PathBuf};

use kernest_core::{Annotation, GlyphBitmap, GlyphSvg, LayerImage, Shape};
use kernest_export::bitmap::{picture_info, tiff_to_png, PictureKind};
use serde::{Deserialize, Serialize};

use crate::commands::{
    doc_mut, ensure_glyph_unlocked, layer_view_of, lock, status, CmdResult, DocStatus, Document,
    LayerView,
};
use crate::docs::Doc;
use crate::picture;

/// Replaces one layer's annotations (one undoable step).
#[tauri::command]
pub fn set_annotations(
    state: Doc,
    glyph: String,
    master_id: String,
    annotations: Vec<Annotation>,
) -> CmdResult<LayerView> {
    if annotations.iter().any(|a| {
        !a.x.is_finite()
            || !a.y.is_finite()
            || !a.angle.is_finite()
            || !a.size.is_finite()
            || a.size < 0.0
    }) {
        return Err("An annotation has an invalid position or size.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    edit_layer(doc, &glyph, &master_id, |l| l.annotations = annotations)
}

/// Sets or (with `None`) removes a layer's image.
#[tauri::command]
pub fn set_layer_image(
    state: Doc,
    glyph: String,
    master_id: String,
    image: Option<LayerImage>,
) -> CmdResult<LayerView> {
    if let Some(i) = &image {
        let nums = [i.x, i.y, i.scale_x, i.scale_y, i.angle];
        if nums.iter().any(|v| !v.is_finite()) || i.scale_x == 0.0 || i.scale_y == 0.0 {
            return Err("The image needs a size above 0.".into());
        }
        if i.fade.is_some_and(|f| !(0.0..=95.0).contains(&f)) {
            return Err("The fade must be between 0 and 95.".into());
        }
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    edit_layer(doc, &glyph, &master_id, |l| l.image = image)
}

/// Glyph › Add Image…: places the image file at the origin, one image point per
/// font unit.
#[tauri::command]
pub fn add_layer_image(
    state: Doc,
    glyph: String,
    master_id: String,
    file: String,
) -> CmdResult<LayerView> {
    let bytes = std::fs::read(&file).map_err(|e| format!("Couldn't read the image: {e}"))?;
    // Decoded once here, so a kind that can't be drawn is refused with the reason.
    picture::viewable(bytes)?;
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    let stored = relative_to_font(doc.path.as_deref(), Path::new(&file));
    // Images carry no reliable resolution here, so one pixel is one font unit.
    let image = LayerImage {
        path: stored,
        x: 0.0,
        y: 0.0,
        scale_x: 1.0,
        scale_y: 1.0,
        angle: 0.0,
        crop: None,
        locked: false,
        fade: None,
    };
    edit_layer(doc, &glyph, &master_id, |l| l.image = Some(image))
}

/// Image files larger than this aren't placed (the editor reads the whole file).
const MAX_DROP_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDrop {
    glyph: String,
    file: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropImagesResult {
    status: DocStatus,
    /// Glyphs that got an image.
    placed: Vec<String>,
    /// One line for each file that wasn't placed, and why.
    problems: Vec<String>,
}

/// Where a dropped picture goes: one image point per font unit at the origin, like
/// Glyph › Add Image…; a picture over twice the em tall or wide is scaled down to
/// the master's ascender-to-descender height and set on the descender instead.
pub(crate) fn placed_image(
    path: String,
    (w, h): (u32, u32),
    upm: f64,
    ascender: f64,
    descender: f64,
) -> LayerImage {
    let (w, h) = (w as f64, h as f64);
    let fits = w <= 2.0 * upm && h <= 2.0 * upm;
    let height = ascender - descender;
    let (scale, y) = if fits || h <= 0.0 || height <= 0.0 {
        (1.0, 0.0)
    } else {
        (height / h, descender)
    };
    LayerImage {
        path,
        x: 0.0,
        y,
        scale_x: scale,
        scale_y: scale,
        angle: 0.0,
        crop: None,
        locked: false,
        fade: None,
    }
}

/// How much of a picture is read to find its size: enough for the PNG and GIF headers
/// and for JPEG frame headers behind ordinary metadata.
const PROBE_BYTES: u64 = 1024 * 1024;

/// A dropped picture's pixel size, read from the start of the file (the whole file
/// only when a JPEG's frame header lies further in), or why it can't be placed.
fn probe_image(file: &Path) -> Result<(u32, u32), String> {
    use std::io::Read;
    let len = std::fs::metadata(file)
        .map_err(|e| format!("couldn't read it ({e})."))?
        .len();
    if len > MAX_DROP_BYTES {
        return Err("the file is over 50 MB.".into());
    }
    let mut head = Vec::new();
    std::fs::File::open(file)
        .and_then(|f| f.take(PROBE_BYTES).read_to_end(&mut head))
        .map_err(|e| format!("couldn't read it ({e})."))?;
    let size = match picture::size(&head) {
        Some(s) => Some(s),
        None if len > PROBE_BYTES => std::fs::read(file)
            .map_err(|e| format!("couldn't read it ({e})."))
            .map(|b| picture::size(&b))?,
        None => None,
    };
    let size = size.ok_or(picture::UNSUPPORTED)?;
    // PSD and TIFF come in kinds that have a size but can't be drawn.
    if [&b"8BPS"[..], b"II", b"MM"]
        .iter()
        .any(|m| head.starts_with(m))
    {
        let bytes = std::fs::read(file).map_err(|e| format!("couldn't read it ({e})."))?;
        picture::viewable(bytes)?;
    }
    Ok(size)
}

/// Font View: image files dropped on the grid become the layer images of the glyphs
/// they're matched to (by file name, or the cell they were dropped on), on the
/// active master, in one undoable step. Unreadable, unsupported, too large or
/// locked ones are listed instead.
#[tauri::command]
pub fn drop_images_on_glyphs(
    state: Doc,
    master_id: String,
    drops: Vec<ImageDrop>,
) -> CmdResult<DropImagesResult> {
    // The files are measured before the font is locked, so a slow disk or a big
    // picture doesn't hold up everything else.
    let probed: Vec<Result<(u32, u32), String>> = drops
        .iter()
        .map(|d| probe_image(Path::new(&d.file)))
        .collect();
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let (ascender, descender) = doc
        .font
        .master(&master_id)
        .map(|m| (m.metrics.ascender, m.metrics.descender))
        .ok_or("That master doesn't exist.")?;
    let upm = doc.font.info.units_per_em as f64;
    let mut next = doc.font.clone();
    let mut placed = Vec::new();
    let mut problems = Vec::new();
    for (d, size) in drops.into_iter().zip(probed) {
        let file = Path::new(&d.file);
        let shown = file
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| d.file.clone());
        let Some(g) = next.glyph_mut(&d.glyph) else {
            problems.push(format!("{shown}: there is no glyph named \"{}\".", d.glyph));
            continue;
        };
        if g.locked {
            problems.push(format!("{shown}: \"{}\" is locked.", d.glyph));
            continue;
        }
        let size = match size {
            Ok(size) => size,
            Err(why) => {
                problems.push(format!("{shown}: {why}"));
                continue;
            }
        };
        let Some(layer) = g.layer_mut(&master_id) else {
            problems.push(format!(
                "{shown}: \"{}\" has no layer for this master.",
                d.glyph
            ));
            continue;
        };
        let stored = relative_to_font(doc.path.as_deref(), file);
        layer.image = Some(placed_image(stored, size, upm, ascender, descender));
        placed.push(d.glyph);
    }
    if !placed.is_empty()
        && doc
            .history
            .apply_font(&mut doc.font, next)
            .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(DropImagesResult {
        status: status(doc),
        placed,
        problems,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageData {
    /// The picture as a data URL, or `None` when the file can't be found.
    data_url: Option<String>,
    width: u32,
    height: u32,
    /// The file it was looked for at.
    file: String,
}

/// The layer image's picture and pixel size, for drawing.
#[tauri::command]
pub fn layer_image_data(
    state: Doc,
    glyph: String,
    master_id: String,
) -> CmdResult<Option<ImageData>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let Some(img) = doc
        .font
        .glyph(&glyph)
        .and_then(|g| g.layer(&master_id))
        .and_then(|l| l.image.clone())
    else {
        return Ok(None);
    };
    let file = resolve(doc.path.as_deref(), &img.path);
    // A big picture doesn't hold up everything else while it is decoded.
    drop(guard);
    let shown = std::fs::read(&file)
        .ok()
        .and_then(|b| picture::viewable(b).ok());
    let (data_url, (width, height)) = match shown {
        Some(p) => (
            Some(format!("data:{};base64,{}", p.mime, base64(&p.data))),
            (p.width, p.height),
        ),
        None => (None, (0, 0)),
    };
    Ok(Some(ImageData {
        data_url,
        width,
        height,
        file: file.display().to_string(),
    }))
}

/// Traces the layer's picture and adds the outlines to the layer (SMO-541). The
/// picture stays; `detail` runs from 0 (smoothest) to 100.
#[tauri::command]
pub fn trace_layer_image(
    state: Doc,
    glyph: String,
    master_id: String,
    detail: u8,
) -> CmdResult<LayerView> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    let image = doc
        .font
        .glyph(&glyph)
        .and_then(|g| g.layer(&master_id))
        .and_then(|l| l.image.clone())
        .ok_or("This layer has no picture to trace.")?;
    let file = resolve(doc.path.as_deref(), &image.path);
    // Reading and tracing a big scan doesn't hold up everything else.
    drop(guard);
    let bytes = std::fs::read(&file).map_err(|e| format!("Couldn't read the image: {e}"))?;
    let shown = picture::viewable(bytes)?;
    let points = (f64::from(shown.width), f64::from(shown.height));
    let paths = kernest_core::trace::trace(&picture::pixels(shown)?, &image, points, detail)?;
    if paths.is_empty() {
        return Err("Nothing was found to trace. Try more detail, or a clearer picture.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    ensure_glyph_unlocked(&doc.font, &glyph)?;
    edit_layer(doc, &glyph, &master_id, |l| {
        l.shapes.extend(paths.into_iter().map(Shape::Path))
    })
}

// --- sbix bitmaps and SVG drawings (S63) ----------------------------------------

/// One of a glyph's colour pictures, for the editor: where it sits and what it shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphPicture {
    /// "bitmap" or "svg".
    kind: &'static str,
    /// For bitmaps: the pixel size.
    ppem: u16,
    path: String,
    x: f64,
    y: f64,
    /// Size in font units.
    width: f64,
    height: f64,
    /// The SVG's scale (1 for bitmaps).
    scale: f64,
    /// The picture as a data URL, or `None` when the file can't be read.
    data_url: Option<String>,
    file: String,
}

/// A bitmap file as the webview can show it, with its size. TIFF is converted.
fn bitmap_preview(data: Vec<u8>) -> CmdResult<(Vec<u8>, u32, u32)> {
    let (kind, w, h) =
        picture_info(&data).ok_or("sbix bitmaps must be PNG, JPEG or TIFF pictures.")?;
    Ok(match kind {
        PictureKind::Tiff => (tiff_to_png(&data)?, w, h),
        _ => (data, w, h),
    })
}

/// A glyph's sbix bitmaps (smallest first) and its SVG drawing.
#[tauri::command]
pub fn glyph_pictures(state: Doc, glyph: String) -> CmdResult<Vec<GlyphPicture>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    pictures(doc, &glyph)
}

fn pictures(doc: &Document, glyph: &str) -> CmdResult<Vec<GlyphPicture>> {
    let g = doc
        .font
        .glyph(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    let upm = doc.font.info.units_per_em as f64;
    let mut out = Vec::new();
    let mut bitmaps = g.bitmaps.clone();
    bitmaps.sort_by_key(|b| b.ppem);
    for b in bitmaps {
        let file = resolve(doc.path.as_deref(), &b.path);
        let bytes = std::fs::read(&file).ok();
        let shown = bytes
            .and_then(|d| bitmap_preview(d).ok())
            .map(|(d, w, h)| (format!("data:{};base64,{}", mime(&d), base64(&d)), w, h));
        let (data_url, w, h) = match shown {
            Some((url, w, h)) => (Some(url), w, h),
            None => (None, 0, 0),
        };
        let unit = upm / b.ppem.max(1) as f64;
        out.push(GlyphPicture {
            kind: "bitmap",
            ppem: b.ppem,
            path: b.path,
            x: b.x,
            y: b.y,
            width: w as f64 * unit,
            height: h as f64 * unit,
            scale: 1.0,
            data_url,
            file: file.display().to_string(),
        });
    }
    if let Some(svg) = &g.svg {
        let file = resolve(doc.path.as_deref(), &svg.path);
        let text = std::fs::read_to_string(&file).ok();
        let parsed = text
            .as_deref()
            .and_then(|t| kernest_export::bitmap::svg_contents(t).ok());
        let (data_url, w, h) = match (text, parsed) {
            (Some(t), Some((_, b))) => (
                Some(format!(
                    "data:image/svg+xml;base64,{}",
                    base64(t.as_bytes())
                )),
                b[2],
                b[3],
            ),
            _ => (None, 0.0, 0.0),
        };
        out.push(GlyphPicture {
            kind: "svg",
            ppem: 0,
            path: svg.path.clone(),
            x: svg.x,
            y: svg.y,
            width: w * svg.scale,
            height: h * svg.scale,
            scale: svg.scale,
            data_url,
            file: file.display().to_string(),
        });
    }
    Ok(out)
}

fn edit_glyph(
    doc: &mut Document,
    glyph: &str,
    f: impl FnOnce(&mut kernest_core::Glyph) -> CmdResult<()>,
) -> CmdResult<Vec<GlyphPicture>> {
    ensure_glyph_unlocked(&doc.font, glyph)?;
    let mut next = doc.font.clone();
    let g = next
        .glyph_mut(glyph)
        .ok_or_else(|| format!("There is no glyph named \"{glyph}\"."))?;
    f(g)?;
    if doc
        .history
        .apply_font(&mut doc.font, next)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    pictures(doc, glyph)
}

/// Changes a bitmap's iColor pixel size: the same file, shown larger at a smaller
/// size and smaller at a larger one.
#[tauri::command]
pub fn resize_glyph_bitmap(
    state: Doc,
    glyph: String,
    ppem: u16,
    to: u16,
) -> CmdResult<Vec<GlyphPicture>> {
    if !(1..=2048).contains(&to) {
        return Err("Choose a pixel size between 1 and 2048.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    edit_glyph(doc, &glyph, |g| {
        if to != ppem && g.bitmaps.iter().any(|b| b.ppem == to) {
            return Err("This glyph already has a bitmap at that pixel size.".into());
        }
        let b = g.bitmaps.iter_mut().find(|b| b.ppem == ppem);
        b.ok_or("This glyph has no bitmap at that size.")?.ppem = to;
        g.bitmaps.sort_by_key(|b| b.ppem);
        Ok(())
    })
}

/// Adds a PNG, JPEG or TIFF file as the glyph's bitmap for one pixel size (replacing one already there),
/// standing on the baseline at the left edge.
#[tauri::command]
pub fn add_glyph_bitmap(
    state: Doc,
    glyph: String,
    file: String,
    ppem: u16,
) -> CmdResult<Vec<GlyphPicture>> {
    if !(1..=2048).contains(&ppem) {
        return Err("Choose a pixel size between 1 and 2048.".into());
    }
    let bytes = std::fs::read(&file).map_err(|e| format!("Couldn't read the picture: {e}"))?;
    // Also refuses a TIFF that couldn't be shown or converted.
    bitmap_preview(bytes)?;
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let stored = relative_to_font(doc.path.as_deref(), Path::new(&file));
    edit_glyph(doc, &glyph, |g| {
        g.bitmaps.retain(|b| b.ppem != ppem);
        g.bitmaps.push(GlyphBitmap {
            ppem,
            path: stored,
            x: 0.0,
            y: 0.0,
        });
        Ok(())
    })
}

/// Sets the glyph's SVG drawing from a file, scaled so it is as tall as the em.
#[tauri::command]
pub fn add_glyph_svg(state: Doc, glyph: String, file: String) -> CmdResult<Vec<GlyphPicture>> {
    let text = std::fs::read_to_string(&file).map_err(|e| format!("Couldn't read the SVG: {e}"))?;
    let (_, bx) = kernest_export::bitmap::svg_contents(&text)?;
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    let stored = relative_to_font(doc.path.as_deref(), Path::new(&file));
    let master = doc.font.masters.first().map(|m| m.metrics);
    let (desc, asc) = master.map_or((-200.0, 800.0), |m| (m.descender, m.ascender));
    let scale = if bx[3] > 0.0 {
        (asc - desc) / bx[3]
    } else {
        1.0
    };
    edit_glyph(doc, &glyph, |g| {
        g.svg = Some(GlyphSvg {
            path: stored,
            x: 0.0,
            y: desc,
            scale,
        });
        Ok(())
    })
}

/// Moves a picture: the bitmap for `ppem`, or the SVG when `ppem` is 0. For the SVG,
/// `scale` (when given) resizes it.
#[tauri::command]
pub fn place_glyph_picture(
    state: Doc,
    glyph: String,
    ppem: u16,
    x: f64,
    y: f64,
    scale: Option<f64>,
) -> CmdResult<Vec<GlyphPicture>> {
    if !x.is_finite() || !y.is_finite() || scale.is_some_and(|s| !s.is_finite() || s <= 0.0) {
        return Err("Enter a position and a size above 0.".into());
    }
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    edit_glyph(doc, &glyph, |g| {
        if ppem == 0 {
            let svg = g.svg.as_mut().ok_or("This glyph has no SVG drawing.")?;
            svg.x = x;
            svg.y = y;
            if let Some(s) = scale {
                svg.scale = s;
            }
        } else {
            let b = g
                .bitmaps
                .iter_mut()
                .find(|b| b.ppem == ppem)
                .ok_or("This glyph has no bitmap at that size.")?;
            b.x = x;
            b.y = y;
        }
        Ok(())
    })
}

/// Removes a picture: the bitmap for `ppem`, or the SVG when `ppem` is 0.
#[tauri::command]
pub fn remove_glyph_picture(state: Doc, glyph: String, ppem: u16) -> CmdResult<Vec<GlyphPicture>> {
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    edit_glyph(doc, &glyph, |g| {
        if ppem == 0 {
            g.svg = None;
        } else {
            g.bitmaps.retain(|b| b.ppem != ppem);
        }
        Ok(())
    })
}

fn edit_layer(
    doc: &mut Document,
    glyph: &str,
    key: &str,
    f: impl FnOnce(&mut kernest_core::Layer),
) -> CmdResult<LayerView> {
    let mut layer = doc
        .font
        .glyph(glyph)
        .and_then(|g| g.layer(key))
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{key}\"."))?
        .clone();
    f(&mut layer);
    if doc
        .history
        .apply(&mut doc.font, glyph, key, layer)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    layer_view_of(doc, glyph, key)
}

/// The folder a font's relative image paths start from: next to the `.kernest`
/// package (or other source file).
fn base_dir(font_path: Option<&Path>) -> Option<PathBuf> {
    font_path.and_then(|p| p.parent()).map(Path::to_path_buf)
}

/// The image path to store: relative to the font's folder when the image is inside
/// it, otherwise as given.
pub(crate) fn relative_to_font(font_path: Option<&Path>, image: &Path) -> String {
    if let Some(base) = base_dir(font_path) {
        if let Ok(rel) = image.strip_prefix(&base) {
            return rel.to_string_lossy().replace('\\', "/");
        }
    }
    image.to_string_lossy().to_string()
}

fn resolve(font_path: Option<&Path>, stored: &str) -> PathBuf {
    let p = Path::new(stored);
    if p.is_absolute() {
        return p.to_path_buf();
    }
    match base_dir(font_path) {
        Some(base) => base.join(p),
        None => p.to_path_buf(),
    }
}

fn mime(b: &[u8]) -> &'static str {
    if b.starts_with(b"\x89PNG") {
        "image/png"
    } else if b.starts_with(b"GIF8") {
        "image/gif"
    } else {
        "image/jpeg"
    }
}

/// Pixel width and height of a PNG, JPEG or GIF file.
pub(crate) fn image_size(b: &[u8]) -> Option<(u32, u32)> {
    if b.len() >= 24 && b.starts_with(b"\x89PNG\r\n\x1a\n") {
        let w = u32::from_be_bytes(b[16..20].try_into().ok()?);
        let h = u32::from_be_bytes(b[20..24].try_into().ok()?);
        return Some((w, h));
    }
    if b.len() >= 10 && b.starts_with(b"GIF8") {
        return Some((
            u16::from_le_bytes([b[6], b[7]]) as u32,
            u16::from_le_bytes([b[8], b[9]]) as u32,
        ));
    }
    if b.len() >= 4 && b[0] == 0xFF && b[1] == 0xD8 {
        let mut i = 2;
        while i + 9 < b.len() {
            if b[i] != 0xFF {
                i += 1;
                continue;
            }
            let marker = b[i + 1];
            let len = u16::from_be_bytes([b[i + 2], b[i + 3]]) as usize;
            // Start-of-frame markers (not DHT, JPG or DAC).
            if (0xC0..=0xCF).contains(&marker) && ![0xC4, 0xC8, 0xCC].contains(&marker) {
                let h = u16::from_be_bytes([b[i + 5], b[i + 6]]) as u32;
                let w = u16::from_be_bytes([b[i + 7], b[i + 8]]) as u32;
                return Some((w, h));
            }
            i += 2 + len;
        }
    }
    None
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let n = match chunk.len() {
            3 => (chunk[0] as u32) << 16 | (chunk[1] as u32) << 8 | chunk[2] as u32,
            2 => (chunk[0] as u32) << 16 | (chunk[1] as u32) << 8,
            _ => (chunk[0] as u32) << 16,
        };
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            T[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            T[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dropped_images_keep_their_size_unless_far_bigger_than_the_em() {
        let small = placed_image("a.png".into(), (800, 1200), 1000.0, 800.0, -200.0);
        assert_eq!((small.scale_x, small.y), (1.0, 0.0));
        let big = placed_image("a.png".into(), (3000, 5000), 1000.0, 800.0, -200.0);
        assert!((big.scale_x - 0.2).abs() < 1e-12 && big.scale_y == big.scale_x);
        assert_eq!((big.x, big.y), (0.0, -200.0));
    }

    #[test]
    fn dropped_files_are_measured_or_explained() {
        let dir = std::env::temp_dir().join(format!("kernest-probe-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend(300u32.to_be_bytes());
        png.extend(200u32.to_be_bytes());
        std::fs::write(dir.join("a.png"), &png).unwrap();
        std::fs::write(dir.join("b.bmp"), b"BM nope").unwrap();
        assert_eq!(probe_image(&dir.join("a.png")), Ok((300, 200)));
        assert_eq!(
            probe_image(&dir.join("b.bmp")).unwrap_err(),
            "Kernest can show PNG, JPEG, GIF, TIFF, PSD and PDF images."
        );
        // A 32-bit PSD has a size, but can't be drawn.
        let mut psd = b"8BPS\x00\x01\0\0\0\0\0\0\x00\x03".to_vec();
        psd.extend([0, 0, 0, 1, 0, 0, 0, 1, 0, 32, 0, 3]);
        std::fs::write(dir.join("c.psd"), psd).unwrap();
        assert!(probe_image(&dir.join("c.psd"))
            .unwrap_err()
            .starts_with("This PSD isn't supported."));
        assert!(probe_image(&dir.join("missing.png"))
            .unwrap_err()
            .starts_with("couldn't read it"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn reads_png_and_gif_sizes() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend(300u32.to_be_bytes());
        png.extend(200u32.to_be_bytes());
        assert_eq!(image_size(&png), Some((300, 200)));
        let gif = b"GIF89a\x40\x01\xc8\x00";
        assert_eq!(image_size(gif), Some((320, 200)));
        assert_eq!(image_size(b"nope"), None);
    }

    #[test]
    fn paths_next_to_the_font_are_stored_relative() {
        let font = Path::new("C:/fonts/Sans.kernest");
        assert_eq!(
            relative_to_font(Some(font), Path::new("C:/fonts/scans/g.jpg")),
            "scans/g.jpg"
        );
        assert_eq!(
            relative_to_font(Some(font), Path::new("D:/other/g.jpg")),
            "D:/other/g.jpg"
        );
        assert_eq!(
            resolve(Some(font), "scans/g.jpg"),
            PathBuf::from("C:/fonts/scans/g.jpg")
        );
    }
}
