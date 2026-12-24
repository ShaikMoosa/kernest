//! Bitmap and SVG colour glyphs (S63): the `sbix` and `SVG ` tables.
//!
//! sbix holds PNG, JPEG or TIFF pictures of glyphs at fixed pixel sizes. The SVG table holds one SVG
//! document per glyph: from the glyph's own SVG file, from its colour layers ("Color
//! Layers to SVG") or from one of its bitmaps ("SBIX to SVG"). Pictures and SVG files
//! are referenced by path, relative to the font file.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

use kernest_core::color::{effective_palettes, Color, ColorGlyph, ColorStop, Paint, TEXT_COLOR};
use kernest_core::model::{Font, GlyphSvg};
use write_fonts::read::{FontRef, TableProvider};
use write_fonts::types::Tag;
use write_fonts::FontBuilder;

/// The export switches, read from the font's custom parameters (as in Glyphs).
#[derive(Debug, Clone, PartialEq)]
pub struct Switches {
    /// "Export sbix Table": on unless set to 0/false.
    pub sbix: bool,
    /// "SBIX to SVG": the pixel size whose bitmaps become SVG documents.
    pub sbix_to_svg: Option<u16>,
    /// "Color Layers to SVG": build SVG documents from colour layers.
    pub color_to_svg: bool,
}

pub fn switches(font: &Font) -> Switches {
    let param = |name: &str| {
        font.info
            .custom_parameters
            .iter()
            .find(|p| !p.disabled && p.name.eq_ignore_ascii_case(name))
            .map(|p| p.value.trim().to_string())
    };
    let truthy = |v: &str| {
        !matches!(
            v.to_ascii_lowercase().as_str(),
            "0" | "false" | "no" | "off"
        )
    };
    Switches {
        sbix: param("Export sbix Table").is_none_or(|v| truthy(&v)),
        sbix_to_svg: param("SBIX to SVG")
            .and_then(|v| v.parse().ok())
            .filter(|&p| p > 0),
        color_to_svg: param("Color Layers to SVG").is_some_and(|v| truthy(&v)),
    }
}

/// Whether the font needs any of these tables.
pub fn needed(font: &Font, colored: &[ColorGlyph]) -> bool {
    let s = switches(font);
    font.glyphs
        .iter()
        .any(|g| g.svg.is_some() || (s.sbix && !g.bitmaps.is_empty()))
        || (s.color_to_svg && !colored.is_empty())
        || (s.sbix_to_svg.is_some() && font.glyphs.iter().any(|g| !g.bitmaps.is_empty()))
}

/// A referenced file: as stored if absolute, otherwise next to the font file.
pub fn resolve(base: Option<&Path>, stored: &str) -> PathBuf {
    let p = Path::new(stored);
    match base {
        Some(b) if p.is_relative() => b.join(p),
        _ => p.to_path_buf(),
    }
}

fn read(base: Option<&Path>, stored: &str) -> Result<Vec<u8>, String> {
    let path = resolve(base, stored);
    std::fs::read(&path).map_err(|e| format!("could not read {}: {e}", path.display()))
}

/// Width and height of a PNG, from its header.
pub fn png_size(data: &[u8]) -> Option<(u32, u32)> {
    if data.len() < 24 || &data[..8] != b"\x89PNG\r\n\x1a\n" || &data[12..16] != b"IHDR" {
        return None;
    }
    let be = |i: usize| u32::from_be_bytes([data[i], data[i + 1], data[i + 2], data[i + 3]]);
    Some((be(16), be(20)))
}

/// The picture formats an sbix strike can hold.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PictureKind {
    Png,
    Jpeg,
    Tiff,
}

impl PictureKind {
    /// The sbix `graphicType`.
    fn tag(self) -> &'static [u8; 4] {
        match self {
            Self::Png => b"png ",
            Self::Jpeg => b"jpg ",
            Self::Tiff => b"tiff",
        }
    }
}

/// A picture's format and its width and height in pixels, or `None` when it isn't a
/// PNG, JPEG or TIFF file.
pub fn picture_info(data: &[u8]) -> Option<(PictureKind, u32, u32)> {
    if let Some((w, h)) = png_size(data) {
        return Some((PictureKind::Png, w, h));
    }
    if data.starts_with(&[0xFF, 0xD8]) {
        let (w, h) = jpeg_size(data)?;
        return Some((PictureKind::Jpeg, w, h));
    }
    if data.starts_with(b"II*\0") || data.starts_with(b"MM\0*") {
        let mut t = tiff::decoder::Decoder::new(std::io::Cursor::new(data)).ok()?;
        let (w, h) = t.dimensions().ok()?;
        return Some((PictureKind::Tiff, w, h));
    }
    None
}

/// Width and height from a JPEG's start-of-frame marker.
fn jpeg_size(b: &[u8]) -> Option<(u32, u32)> {
    let mut i = 2;
    while i + 9 < b.len() {
        if b[i] != 0xFF {
            i += 1;
            continue;
        }
        let marker = b[i + 1];
        // Extra 0xFF bytes may pad the space before a marker.
        if marker == 0xFF {
            i += 1;
            continue;
        }
        // Start-of-frame markers (not DHT, JPG or DAC).
        if (0xC0..=0xCF).contains(&marker) && ![0xC4, 0xC8, 0xCC].contains(&marker) {
            let h = u16::from_be_bytes([b[i + 5], b[i + 6]]) as u32;
            let w = u16::from_be_bytes([b[i + 7], b[i + 8]]) as u32;
            return Some((w, h));
        }
        i += 2 + u16::from_be_bytes([b[i + 2], b[i + 3]]) as usize;
    }
    None
}

/// A colour value that was multiplied by its alpha, divided back.
fn straight(color: u32, alpha: u32, max: u32) -> u32 {
    (color * max + alpha / 2)
        .checked_div(alpha)
        .map_or(0, |c| c.min(max))
}

/// A TIFF picture as PNG, for where TIFF can't be shown (the canvas and SVG glyphs).
pub fn tiff_to_png(data: &[u8]) -> Result<Vec<u8>, String> {
    use tiff::decoder::{Decoder, DecodingResult};
    use tiff::ColorType;
    const UNSUPPORTED: &str =
        "This TIFF's colour format isn't supported. Save it as 8-bit RGB or grey, or as PNG.";
    let fail = |e: tiff::TiffError| format!("Couldn't read the TIFF: {e}");
    let mut t = Decoder::new(std::io::Cursor::new(data)).map_err(fail)?;
    let (w, h) = t.dimensions().map_err(fail)?;
    let (color, depth, channels) = match t.colortype().map_err(fail)? {
        ColorType::Gray(d) => (png::ColorType::Grayscale, d, 1),
        ColorType::GrayA(d) => (png::ColorType::GrayscaleAlpha, d, 2),
        ColorType::RGB(d) => (png::ColorType::Rgb, d, 3),
        ColorType::RGBA(d) => (png::ColorType::Rgba, d, 4),
        _ => return Err(UNSUPPORTED.into()),
    };
    // "Associated" alpha has the colours already multiplied by it; PNG's are not.
    let premultiplied = matches!(channels, 2 | 4)
        && t.find_tag(tiff::tags::Tag::ExtraSamples)
            .map_err(fail)?
            .and_then(|v| v.into_u16_vec().ok())
            .is_some_and(|v| v.first() == Some(&1));
    let (depth, pixels) = match (depth, t.read_image().map_err(fail)?) {
        (8, DecodingResult::U8(mut v)) => {
            if premultiplied {
                for px in v.chunks_exact_mut(channels) {
                    let (alpha, colors) = px.split_last_mut().expect("has alpha");
                    for c in colors {
                        *c = straight(*c as u32, *alpha as u32, u8::MAX as u32) as u8;
                    }
                }
            }
            (png::BitDepth::Eight, v)
        }
        (16, DecodingResult::U16(mut v)) => {
            if premultiplied {
                for px in v.chunks_exact_mut(channels) {
                    let (alpha, colors) = px.split_last_mut().expect("has alpha");
                    for c in colors {
                        *c = straight(*c as u32, *alpha as u32, u16::MAX as u32) as u16;
                    }
                }
            }
            (
                png::BitDepth::Sixteen,
                v.into_iter().flat_map(u16::to_be_bytes).collect(),
            )
        }
        _ => return Err(UNSUPPORTED.into()),
    };
    let bytes = if depth == png::BitDepth::Sixteen {
        2
    } else {
        1
    };
    // Planar files only give their first plane here.
    if pixels.len() != w as usize * h as usize * channels * bytes {
        return Err(UNSUPPORTED.into());
    }
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, w, h);
    encoder.set_color(color);
    encoder.set_depth(depth);
    encoder
        .write_header()
        .and_then(|mut w| w.write_image_data(&pixels))
        .map_err(|e| format!("Couldn't read the TIFF: {e}"))?;
    Ok(out)
}

/// One glyph's picture in a strike: origin offset in pixels, format and file.
type Picture = (i16, i16, PictureKind, Vec<u8>);

/// Builds the sbix table: one strike per pixel size used by any glyph.
pub fn sbix_table(
    font: &Font,
    ids: &HashMap<String, u16>,
    num_glyphs: u16,
    base: Option<&Path>,
) -> Result<Option<Vec<u8>>, String> {
    let upm = font.info.units_per_em.max(1) as f64;
    // ppem -> glyph id -> (x, y, png)
    let mut strikes: BTreeMap<u16, BTreeMap<u16, Picture>> = BTreeMap::new();
    for g in font.glyphs.iter().filter(|g| g.export) {
        let Some(&gid) = ids.get(&g.name) else {
            continue;
        };
        for b in &g.bitmaps {
            let data = read(base, &b.path)?;
            let Some((kind, ..)) = picture_info(&data) else {
                return Err(format!(
                    "{}: {} is not a PNG, JPEG or TIFF picture",
                    g.name, b.path
                ));
            };
            let px = |v: f64| (v * b.ppem as f64 / upm).round().clamp(-32768.0, 32767.0) as i16;
            strikes
                .entry(b.ppem)
                .or_default()
                .insert(gid, (px(b.x), px(b.y), kind, data));
        }
    }
    if strikes.is_empty() {
        return Ok(None);
    }
    let n = num_glyphs as usize;
    let mut out = Vec::new();
    out.extend(1u16.to_be_bytes()); // version
    out.extend(1u16.to_be_bytes()); // flags: bit 0 must be set; outlines are not drawn
    out.extend((strikes.len() as u32).to_be_bytes());
    let header = 8 + 4 * strikes.len();
    let mut bodies: Vec<Vec<u8>> = Vec::new();
    for (ppem, glyphs) in &strikes {
        let mut s = Vec::new();
        s.extend(ppem.to_be_bytes());
        s.extend(72u16.to_be_bytes());
        let offsets_len = 4 + 4 * (n + 1);
        let mut data = Vec::new();
        let mut offsets = Vec::with_capacity(n + 1);
        for gid in 0..n as u16 {
            offsets.push((offsets_len + data.len()) as u32);
            if let Some((x, y, kind, picture)) = glyphs.get(&gid) {
                data.extend(x.to_be_bytes());
                data.extend(y.to_be_bytes());
                data.extend(kind.tag());
                data.extend(picture);
            }
        }
        offsets.push((offsets_len + data.len()) as u32);
        for o in offsets {
            s.extend(o.to_be_bytes());
        }
        s.extend(data);
        bodies.push(s);
    }
    let mut at = header;
    for b in &bodies {
        out.extend((at as u32).to_be_bytes());
        at += b.len();
    }
    for b in bodies {
        out.extend(b);
    }
    Ok(Some(out))
}

fn n(v: f64) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    if r.fract() == 0.0 {
        format!("{}", r as i64)
    } else {
        format!("{r}")
    }
}

fn hex(c: &Color) -> (String, f64) {
    (
        format!("#{:02x}{:02x}{:02x}", c.r, c.g, c.b),
        c.a as f64 / 255.0,
    )
}

/// An attribute value from an SVG start tag (`name="…"` or `name='…'`).
fn attr(tag: &str, name: &str) -> Option<String> {
    let mut rest = tag;
    while let Some(i) = rest.find(name) {
        let before = rest[..i].chars().last();
        let after = &rest[i + name.len()..];
        let after = after.trim_start();
        if before.is_some_and(|c| c.is_whitespace()) && after.starts_with('=') {
            let v = after[1..].trim_start();
            let q = v.chars().next()?;
            if q == '"' || q == '\'' {
                let end = v[1..].find(q)?;
                return Some(v[1..1 + end].to_string());
            }
        }
        rest = &rest[i + name.len()..];
    }
    None
}

fn length(v: &str) -> Option<f64> {
    let v = v.trim().trim_end_matches("px");
    v.parse().ok()
}

/// The inner markup of an SVG file and its user-space box (x, y, width, height).
pub fn svg_contents(text: &str) -> Result<(String, [f64; 4]), String> {
    let start = text.find("<svg").ok_or("this file has no <svg> element")?;
    let open_end = start
        + text[start..]
            .find('>')
            .ok_or("the <svg> element is not closed")?;
    let tag = &text[start..open_end];
    if tag.ends_with('/') {
        return Ok((String::new(), [0.0, 0.0, 0.0, 0.0]));
    }
    let close = text
        .rfind("</svg>")
        .ok_or("the <svg> element is not closed")?;
    let inner = text[open_end + 1..close].to_string();
    let vb = attr(tag, "viewBox").and_then(|v| {
        let p: Vec<f64> = v
            .split(|c: char| c == ',' || c.is_whitespace())
            .filter(|s| !s.is_empty())
            .filter_map(|s| s.parse().ok())
            .collect();
        (p.len() == 4).then(|| [p[0], p[1], p[2], p[3]])
    });
    let w = attr(tag, "width").and_then(|v| length(&v));
    let h = attr(tag, "height").and_then(|v| length(&v));
    let bx = match (vb, w, h) {
        (Some(v), _, _) => v,
        (None, Some(w), Some(h)) => [0.0, 0.0, w, h],
        _ => return Err("the SVG needs a viewBox or a width and height".into()),
    };
    if bx[2] <= 0.0 || bx[3] <= 0.0 {
        return Err("the SVG has no size".into());
    }
    let lower = inner.to_ascii_lowercase();
    if lower.contains("<script") || lower.contains("<foreignobject") {
        return Err("the SVG contains scripts or embedded HTML, which fonts can't use".into());
    }
    Ok((inner, bx))
}

/// The SVG table document for a glyph's own SVG file. Font units are y-up with the
/// origin on the baseline; the document's y axis points down.
fn file_document(gid: u16, svg: &GlyphSvg, text: &str) -> Result<String, String> {
    let (inner, [vx, vy, _, vh]) = svg_contents(text)?;
    let s = svg.scale;
    // SVG point (u, v) -> font (x + s(u - vx), y + s(vy + vh - v)) -> doc (X, -Y).
    let tx = svg.x - s * vx;
    let ty = -(svg.y + s * (vy + vh));
    Ok(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\"><g id=\"glyph{gid}\" transform=\"matrix({} 0 0 {} {} {})\">{inner}</g></svg>",
        n(s),
        n(s),
        n(tx),
        n(ty)
    ))
}

fn stops(stops: &[ColorStop], palette: &[Color]) -> String {
    let mut out = String::new();
    for st in stops {
        let (h, a) = fill_color(palette, st.color);
        out.push_str(&format!(
            "<stop offset=\"{}\" stop-color=\"{h}\" stop-opacity=\"{}\"/>",
            n(st.offset),
            n(a * st.alpha)
        ));
    }
    out
}

/// A palette colour as an SVG colour and opacity. The text colour is the one the app
/// hands the glyph, which OpenType-SVG calls `currentColor`.
fn fill_color(palette: &[Color], index: u16) -> (String, f64) {
    if index == TEXT_COLOR {
        return ("currentColor".into(), 1.0);
    }
    hex(&palette.get(index as usize).copied().unwrap_or(Color::BLACK))
}

/// The SVG document drawn from a colour glyph's layers (its default-master paints).
fn color_document(font: &Font, gid: u16, cg: &ColorGlyph, master_id: &str) -> String {
    let palette: Vec<Color> = effective_palettes(font, master_id)
        .first()
        .cloned()
        .unwrap_or_default();
    let mut defs = String::new();
    let mut body = String::new();
    for (i, layer) in cg.layers.iter().enumerate() {
        let Some(g) = font.glyph(&layer.glyph) else {
            continue;
        };
        let Some(l) = g.layer(master_id).or_else(|| g.layers.first()) else {
            continue;
        };
        let d = kernest_core::geometry::svg_path(font, l);
        if d.is_empty() {
            continue;
        }
        let paint = layer
            .paint(master_id)
            .or_else(|| layer.paints.first().map(|(_, p)| p));
        let fill = match paint {
            Some(Paint::Solid { color, alpha }) => {
                let (h, a) = fill_color(&palette, *color);
                format!("fill=\"{h}\" fill-opacity=\"{}\"", n(a * alpha))
            }
            Some(Paint::Linear {
                start,
                end,
                stops: s,
            }) => {
                defs.push_str(&format!(
                    "<linearGradient id=\"g{gid}p{i}\" gradientUnits=\"userSpaceOnUse\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">{}</linearGradient>",
                    n(start[0]), n(start[1]), n(end[0]), n(end[1]), stops(s, &palette)
                ));
                format!("fill=\"url(#g{gid}p{i})\"")
            }
            Some(Paint::Radial {
                center,
                radius,
                focus,
                stops: s,
            }) => {
                let f = focus.unwrap_or(*center);
                defs.push_str(&format!(
                    "<radialGradient id=\"g{gid}p{i}\" gradientUnits=\"userSpaceOnUse\" cx=\"{}\" cy=\"{}\" r=\"{}\" fx=\"{}\" fy=\"{}\">{}</radialGradient>",
                    n(center[0]), n(center[1]), n(*radius), n(f[0]), n(f[1]), stops(s, &palette)
                ));
                format!("fill=\"url(#g{gid}p{i})\"")
            }
            None => "fill=\"#000000\"".into(),
        };
        body.push_str(&format!("<path d=\"{d}\" {fill}/>"));
    }
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\"><defs>{defs}</defs><g id=\"glyph{gid}\" transform=\"scale(1 -1)\">{body}</g></svg>"
    )
}

fn base64(data: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let b = [c[0], *c.get(1).unwrap_or(&0), *c.get(2).unwrap_or(&0)];
        let v = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        out.push(A[(v >> 18) as usize & 63] as char);
        out.push(A[(v >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 {
            A[(v >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if c.len() > 2 {
            A[v as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// The SVG document showing one bitmap ("SBIX to SVG").
fn bitmap_document(
    font: &Font,
    gid: u16,
    ppem: u16,
    x: f64,
    y: f64,
    data: &[u8],
) -> Result<String, String> {
    // SVG glyphs may only embed PNG and JPEG, so TIFF is converted.
    let converted;
    let (kind, w, h) = picture_info(data).ok_or("not a PNG, JPEG or TIFF picture")?;
    let (mime, data) = match kind {
        PictureKind::Png => ("image/png", data),
        PictureKind::Jpeg => ("image/jpeg", data),
        PictureKind::Tiff => {
            converted = tiff_to_png(data)?;
            ("image/png", &converted[..])
        }
    };
    let unit = font.info.units_per_em as f64 / ppem.max(1) as f64;
    let (w, h) = (w as f64 * unit, h as f64 * unit);
    Ok(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\"><image id=\"glyph{gid}\" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" xlink:href=\"data:{mime};base64,{}\"/></svg>",
        n(x),
        n(-(y + h)),
        n(w),
        n(h),
        base64(data)
    ))
}

/// Builds the SVG table, or `None` when no glyph has an SVG document.
pub fn svg_table(
    font: &Font,
    colored: &[ColorGlyph],
    ids: &HashMap<String, u16>,
    master_id: &str,
    base: Option<&Path>,
) -> Result<Option<Vec<u8>>, String> {
    let s = switches(font);
    let mut docs: BTreeMap<u16, String> = BTreeMap::new();
    for g in font.glyphs.iter().filter(|g| g.export) {
        let Some(&gid) = ids.get(&g.name) else {
            continue;
        };
        if let Some(svg) = &g.svg {
            let bytes = read(base, &svg.path)?;
            let text = String::from_utf8(bytes)
                .map_err(|_| format!("{}: {} is not a text SVG file", g.name, svg.path))?;
            let doc = file_document(gid, svg, &text).map_err(|e| format!("{}: {e}", g.name))?;
            docs.insert(gid, doc);
        } else if let Some(ppem) = s.sbix_to_svg {
            // The bitmap at that size, or the nearest larger (else the largest).
            let mut bs: Vec<_> = g.bitmaps.iter().collect();
            bs.sort_by_key(|b| b.ppem);
            if let Some(b) = bs.iter().find(|b| b.ppem >= ppem).or(bs.last()) {
                let data = read(base, &b.path)?;
                let doc = bitmap_document(font, gid, b.ppem, b.x, b.y, &data)
                    .map_err(|e| format!("{}: {e}", g.name))?;
                docs.insert(gid, doc);
            }
        }
    }
    if s.color_to_svg {
        for cg in colored {
            if let Some(&gid) = ids.get(&cg.glyph) {
                docs.entry(gid)
                    .or_insert_with(|| color_document(font, gid, cg, master_id));
            }
        }
    }
    if docs.is_empty() {
        return Ok(None);
    }
    let count = docs.len();
    let list_header = 2 + 12 * count;
    let mut records: Vec<u8> = Vec::new();
    let mut bodies: Vec<u8> = Vec::new();
    for (gid, doc) in &docs {
        let offset = list_header + bodies.len();
        records.extend(gid.to_be_bytes());
        records.extend(gid.to_be_bytes());
        records.extend((offset as u32).to_be_bytes());
        records.extend((doc.len() as u32).to_be_bytes());
        bodies.extend(doc.as_bytes());
    }
    let mut out = Vec::new();
    out.extend(0u16.to_be_bytes());
    out.extend(10u32.to_be_bytes());
    out.extend(0u32.to_be_bytes());
    out.extend((count as u16).to_be_bytes());
    out.extend(records);
    out.extend(bodies);
    Ok(Some(out))
}

/// The font with these tables added (or replaced).
pub fn add_tables(font: &[u8], tables: &[(Tag, Vec<u8>)]) -> Result<Vec<u8>, String> {
    let f = FontRef::new(font).map_err(|e| format!("not a valid font: {e}"))?;
    let mut b = FontBuilder::new();
    for r in f.table_directory.table_records() {
        let t = r.tag();
        if tables.iter().any(|(tag, _)| *tag == t) {
            continue;
        }
        if let Some(d) = f.table_data(t) {
            b.add_raw(t, d.as_bytes().to_vec());
        }
    }
    for (t, d) in tables {
        b.add_raw(*t, d.clone());
    }
    Ok(b.build())
}

/// Adds sbix and SVG tables to a compiled font, when the font has any.
pub fn add_to(
    font: &Font,
    colored: &[ColorGlyph],
    ids_from: &[u8],
    bytes: Vec<u8>,
    master_id: &str,
    base: Option<&Path>,
) -> Result<Vec<u8>, String> {
    if !needed(font, colored) {
        return Ok(bytes);
    }
    let ids = crate::colr::glyph_ids(ids_from)?;
    let num_glyphs = FontRef::new(&bytes)
        .and_then(|f| f.maxp())
        .map(|m| m.num_glyphs())
        .map_err(|e| format!("could not read the compiled font: {e}"))?;
    let mut tables = Vec::new();
    if switches(font).sbix {
        if let Some(t) = sbix_table(font, &ids, num_glyphs, base)? {
            tables.push((Tag::new(b"sbix"), t));
        }
    }
    if let Some(t) = svg_table(font, colored, &ids, master_id, base)? {
        tables.push((Tag::new(b"SVG "), t));
    }
    if tables.is_empty() {
        return Ok(bytes);
    }
    add_tables(&bytes, &tables)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// SMO-500: JPEG and TIFF bitmaps keep their format in sbix; SVG glyphs get TIFF
    /// as PNG.
    #[test]
    fn jpeg_and_tiff_bitmaps() {
        let jpeg = [
            0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x0B, 8, 0x00, 0x20, 0x00, 0x40, 1, 1, 0x11, 0, 0xFF,
            0xD9,
        ];
        assert_eq!(picture_info(&jpeg), Some((PictureKind::Jpeg, 64, 32)));
        let mut file = std::io::Cursor::new(Vec::new());
        tiff::encoder::TiffEncoder::new(&mut file)
            .unwrap()
            .write_image::<tiff::encoder::colortype::RGBA8>(2, 1, &[255, 0, 0, 255, 0, 0, 0, 0])
            .unwrap();
        let tiff = file.into_inner();
        assert_eq!(picture_info(&tiff), Some((PictureKind::Tiff, 2, 1)));
        assert_eq!(png_size(&tiff_to_png(&tiff).unwrap()), Some((2, 1)));
        assert_eq!(picture_info(b"GIF89a"), None);
        // Fill bytes before a marker.
        let mut padded = jpeg.to_vec();
        padded.splice(2..2, [0xFF, 0xFF]);
        assert_eq!(picture_info(&padded), Some((PictureKind::Jpeg, 64, 32)));
        // Premultiplied red at half alpha comes out as full red at half alpha.
        let mut file = std::io::Cursor::new(Vec::new());
        {
            use tiff::encoder::{colortype::RGBA8, TiffEncoder};
            let mut enc = TiffEncoder::new(&mut file).unwrap();
            let mut image = enc.new_image::<RGBA8>(1, 1).unwrap();
            image
                .encoder()
                .write_tag(tiff::tags::Tag::ExtraSamples, &[1u16][..])
                .unwrap();
            image.write_data(&[128, 0, 0, 128]).unwrap();
        }
        let out = tiff_to_png(&file.into_inner()).unwrap();
        let mut reader = png::Decoder::new(std::io::Cursor::new(out))
            .read_info()
            .unwrap();
        let mut pixel = [0; 4];
        reader.next_frame(&mut pixel).unwrap();
        assert_eq!(pixel, [255, 0, 0, 128]);

        let mut f = kernest_core::sample::sample_font();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("h.jpg"), jpeg).unwrap();
        std::fs::write(dir.path().join("h.tif"), &tiff).unwrap();
        let glyph = f.glyph_mut("H").unwrap();
        for (ppem, path) in [(32, "h.jpg"), (64, "h.tif")] {
            glyph.bitmaps.push(kernest_core::GlyphBitmap {
                ppem,
                path: path.into(),
                x: 0.0,
                y: 0.0,
            });
        }
        let ids = HashMap::from([("H".to_string(), 1u16)]);
        let table = sbix_table(&f, &ids, 2, Some(dir.path())).unwrap().unwrap();
        for tag in [b"jpg ", b"tiff"] {
            assert!(table.windows(4).any(|w| w == tag), "{tag:?}");
        }
        let doc = bitmap_document(&f, 1, 64, 0.0, 0.0, &tiff).unwrap();
        assert!(doc.contains("data:image/png;base64,"), "{doc}");
        let doc = bitmap_document(&f, 1, 32, 0.0, 0.0, &jpeg).unwrap();
        assert!(doc.contains("data:image/jpeg;base64,"), "{doc}");
    }

    #[test]
    fn reads_png_size() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        png.extend(128u32.to_be_bytes());
        png.extend(64u32.to_be_bytes());
        assert_eq!(png_size(&png), Some((128, 64)));
        assert_eq!(png_size(b"GIF89a"), None);
    }

    #[test]
    fn svg_contents_uses_the_view_box() {
        let (inner, bx) =
            svg_contents("<?xml version=\"1.0\"?><svg xmlns=\"x\" viewBox=\"0 0 100 50\"><rect width=\"10\" height=\"10\"/></svg>")
                .unwrap();
        assert_eq!(bx, [0.0, 0.0, 100.0, 50.0]);
        assert!(inner.contains("<rect"));
        let (_, bx) = svg_contents("<svg width=\"20px\" height='30'></svg>").unwrap();
        assert_eq!(bx, [0.0, 0.0, 20.0, 30.0]);
        assert!(svg_contents("<svg viewBox=\"0 0 1 1\"><script/></svg>").is_err());
    }

    #[test]
    fn file_document_places_the_drawing() {
        let svg = GlyphSvg {
            path: "a.svg".into(),
            x: 50.0,
            y: -100.0,
            scale: 2.0,
        };
        let doc = file_document(
            3,
            &svg,
            "<svg viewBox=\"0 0 100 400\"><path d=\"M0 0\"/></svg>",
        )
        .unwrap();
        // Top edge: y + scale * height = -100 + 800 = 700 font units -> -700.
        assert!(
            doc.contains("id=\"glyph3\" transform=\"matrix(2 0 0 2 50 -700)\""),
            "{doc}"
        );
    }

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
    }

    #[test]
    fn export_adds_sbix_and_svg_tables() {
        use kernest_core::model::{CustomParameter, GlyphBitmap};
        let assets = tempfile::tempdir().unwrap();
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        png.extend(16u32.to_be_bytes());
        png.extend(16u32.to_be_bytes());
        png.extend([8, 6, 0, 0, 0]);
        std::fs::write(assets.path().join("a16.png"), &png).unwrap();
        std::fs::write(
            assets.path().join("b.svg"),
            "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><rect width=\"10\" height=\"10\" fill=\"red\"/></svg>",
        )
        .unwrap();
        let mut f = kernest_core::sample::sample_font();
        f.glyph_mut("A").unwrap().bitmaps.push(GlyphBitmap {
            ppem: 16,
            path: "a16.png".into(),
            x: 0.0,
            y: 0.0,
        });
        f.glyph_mut("B").unwrap().svg = Some(GlyphSvg {
            path: "b.svg".into(),
            x: 0.0,
            y: 0.0,
            scale: 50.0,
        });
        f.info.custom_parameters.push(CustomParameter {
            name: "SBIX to SVG".into(),
            value: "16".into(),
            disabled: false,
        });
        let out = tempfile::tempdir().unwrap();
        let mut opts = crate::ExportOptions::ttf(false, true, out.path());
        opts.assets_dir = Some(assets.path().to_path_buf());
        let r = crate::export(&f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        let bytes = std::fs::read(&r.files[0].path).unwrap();
        let font = FontRef::new(&bytes).unwrap();
        let ids = crate::colr::glyph_ids(&bytes).unwrap();
        let sbix = font.table_data(Tag::new(b"sbix")).expect("sbix table");
        let sbix = sbix.as_bytes();
        assert_eq!(&sbix[0..4], &[0, 1, 0, 1]);
        assert_eq!(u32::from_be_bytes(sbix[4..8].try_into().unwrap()), 1);
        let svg = font.table_data(Tag::new(b"SVG ")).expect("SVG table");
        let svg = String::from_utf8_lossy(svg.as_bytes()).to_string();
        assert!(svg.contains(&format!("id=\"glyph{}\"", ids["B"])));
        assert!(
            svg.contains(&format!("id=\"glyph{}\"", ids["A"])),
            "SBIX to SVG"
        );
        assert!(svg.contains("data:image/png;base64,"));
    }
}

/// SMO-82 · Colour-font export, one test per Glyphs Handbook section.
#[cfg(test)]
mod colour_format_tests {
    use kernest_core::color::{self, Color};
    use kernest_core::model::GlyphBitmap;
    use kernest_core::GlyphSvg;
    use write_fonts::read::{FontRef, TableProvider};
    use write_fonts::types::Tag;

    /// A PNG header for a picture `size` pixels square (enough for the exporter).
    fn png(size: u32) -> Vec<u8> {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        png.extend(size.to_be_bytes());
        png.extend(size.to_be_bytes());
        png.extend([8, 6, 0, 0, 0]);
        png
    }

    fn export_with(
        f: &kernest_core::Font,
        assets: Option<&std::path::Path>,
        formats: [bool; 3],
    ) -> Vec<(String, Vec<u8>)> {
        let out = tempfile::tempdir().unwrap();
        let mut opts = crate::ExportOptions::ttf(false, true, out.path());
        [opts.ttf, opts.otf, opts.woff2] = formats;
        opts.assets_dir = assets.map(|p| p.to_path_buf());
        let r = crate::export(f, &opts).unwrap();
        assert!(r.problems.is_empty(), "{:?}", r.problems);
        r.files
            .iter()
            .map(|x| (x.format.to_string(), std::fs::read(&x.path).unwrap()))
            .collect()
    }

    /// 15.4.2 Preparing Images and 15.4.3 Adding Images to Glyphs: one sbix strike
    /// per pixel size the glyphs have pictures for, smallest first.
    #[test]
    fn sbix_has_one_strike_per_pixel_size() {
        let assets = tempfile::tempdir().unwrap();
        for size in [16u32, 32, 64] {
            std::fs::write(assets.path().join(format!("a{size}.png")), png(size)).unwrap();
        }
        let mut f = kernest_core::sample::sample_font();
        for (glyph, sizes) in [("A", [16u16, 64].as_slice()), ("B", [32u16].as_slice())] {
            for &ppem in sizes {
                f.glyph_mut(glyph).unwrap().bitmaps.push(GlyphBitmap {
                    ppem,
                    path: format!("a{ppem}.png"),
                    x: 0.0,
                    y: 0.0,
                });
            }
        }
        let files = export_with(&f, Some(assets.path()), [true, false, false]);
        let font = FontRef::new(&files[0].1).unwrap();
        let sbix = font.table_data(Tag::new(b"sbix")).expect("sbix table");
        let sbix = sbix.as_bytes();
        let strikes = u32::from_be_bytes(sbix[4..8].try_into().unwrap()) as usize;
        assert_eq!(strikes, 3);
        let ppems: Vec<u16> = (0..strikes)
            .map(|i| {
                let off = u32::from_be_bytes(sbix[8 + 4 * i..12 + 4 * i].try_into().unwrap());
                u16::from_be_bytes(sbix[off as usize..off as usize + 2].try_into().unwrap())
            })
            .collect();
        assert_eq!(ppems, [16, 32, 64]);
    }

    /// 15.5.2 Importing Existing SVG Files: a glyph's SVG file goes into the SVG
    /// table under that glyph's id, placed by its position and scale.
    #[test]
    fn svg_files_go_into_the_svg_table() {
        let assets = tempfile::tempdir().unwrap();
        std::fs::write(
            assets.path().join("o.svg"),
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="tomato"/></svg>"#,
        )
        .unwrap();
        let mut f = kernest_core::sample::sample_font();
        f.glyph_mut("O").unwrap().svg = Some(GlyphSvg {
            path: "o.svg".into(),
            x: 20.0,
            y: 0.0,
            scale: 70.0,
        });
        let files = export_with(&f, Some(assets.path()), [true, false, false]);
        let bytes = &files[0].1;
        let ids = crate::colr::glyph_ids(bytes).unwrap();
        let font = FontRef::new(bytes).unwrap();
        let svg = font.table_data(Tag::new(b"SVG ")).expect("SVG table");
        let svg = String::from_utf8_lossy(svg.as_bytes()).to_string();
        assert!(svg.contains(&format!("id=\"glyph{}\"", ids["O"])), "{svg}");
        assert!(svg.contains("fill=\"tomato\""));
        // 10 units tall at scale 70 is 700: its top sits at -700 in SVG space.
        assert!(svg.contains("matrix(70 0 0 70 20 -700)"), "{svg}");
    }

    /// 15.3.1 Defining the Color Palette: every palette goes into CPAL, in order,
    /// with its colours (and their opacity).
    #[test]
    fn cpal_holds_every_palette_in_order() {
        let pal = |cs: [&str; 2]| cs.map(|c| Color::parse(c).unwrap()).to_vec();
        let f = color::set_palettes(
            &kernest_core::sample::sample_font(),
            vec![pal(["#e63946", "#2a9d8f80"]), pal(["#ffffff", "#000000"])],
        )
        .unwrap();
        let (f, _) = color::add_color_layer(&f, "O", "m01").unwrap();
        let files = export_with(&f, None, [true, false, false]);
        let font = FontRef::new(&files[0].1).unwrap();
        let cpal = font.cpal().unwrap();
        assert_eq!(cpal.num_palettes(), 2);
        assert_eq!(cpal.num_palette_entries(), 2);
        let records = cpal.color_records_array().unwrap().unwrap();
        let first = cpal.color_record_indices()[0].get() as usize;
        let c = records[first + 1];
        // CPAL stores BGRA.
        assert_eq!(
            (c.red(), c.green(), c.blue(), c.alpha()),
            (0x2a, 0x9d, 0x8f, 0x80)
        );
        let second = cpal.color_record_indices()[1].get() as usize;
        assert_eq!(records[second].red(), 0xff);
    }

    /// 15.1.3 Exporting Color Fonts: TTF, OTF and WOFF2 all carry COLR and CPAL.
    #[test]
    fn every_format_carries_colr_and_cpal() {
        let f = color::set_palettes(
            &kernest_core::sample::sample_font(),
            vec![vec![Color::parse("#264653").unwrap()]],
        )
        .unwrap();
        let (f, _) = color::add_color_layer(&f, "O", "m01").unwrap();
        let files = export_with(&f, None, [true, true, true]);
        let mut formats: Vec<&str> = files.iter().map(|(fmt, _)| fmt.as_str()).collect();
        formats.sort();
        assert_eq!(formats, ["otf", "ttf", "woff2"]);
        for (fmt, bytes) in &files {
            let tags: Vec<[u8; 4]> = if fmt == "woff2" {
                woff2_tags(bytes)
            } else {
                let font = FontRef::new(bytes).unwrap();
                font.table_directory
                    .table_records()
                    .iter()
                    .map(|r| r.tag().to_be_bytes())
                    .collect()
            };
            for tag in [*b"COLR", *b"CPAL"] {
                assert!(tags.contains(&tag), "{fmt} has {tag:?}");
            }
        }
    }

    /// The table tags in a WOFF2 file's table directory.
    fn woff2_tags(w: &[u8]) -> Vec<[u8; 4]> {
        assert_eq!(&w[0..4], b"wOF2");
        let count = u16::from_be_bytes([w[12], w[13]]) as usize;
        let mut at = 48;
        let base128 = |at: &mut usize| {
            let mut v = 0u32;
            loop {
                let b = w[*at];
                *at += 1;
                v = (v << 7) | u32::from(b & 0x7F);
                if b & 0x80 == 0 {
                    return v;
                }
            }
        };
        let mut tags = Vec::new();
        for _ in 0..count {
            let flags = w[at];
            at += 1;
            let index = usize::from(flags & 0x3F);
            let tag = if index == 63 {
                let t = [w[at], w[at + 1], w[at + 2], w[at + 3]];
                at += 4;
                t
            } else {
                *crate::woff2::KNOWN_TAGS[index]
            };
            base128(&mut at);
            // glyf and loca carry a transformed length unless their transform is 3;
            // other tables only when it isn't 0.
            let version = flags >> 6;
            let transformed = if &tag == b"glyf" || &tag == b"loca" {
                version == 0
            } else {
                version != 0
            };
            if transformed {
                base128(&mut at);
            }
            tags.push(tag);
        }
        tags
    }
}
