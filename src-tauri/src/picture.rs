//! The picture formats a layer image can be. The web view draws PNG, JPEG and GIF
//! itself; TIFF, PSD and PDF are turned into PNG first.

use kernest_core::trace::Picture;
use kernest_export::bitmap::{picture_info, tiff_to_png, PictureKind};

use crate::images::image_size;

/// What to say about a file that is none of the formats.
pub(crate) const UNSUPPORTED: &str = "Kernest can show PNG, JPEG, GIF, TIFF, PSD and PDF images.";

/// PSD pictures with more pixels than this aren't decoded.
const MAX_PIXELS: u64 = 64_000_000;

/// The longer side a PDF page is rendered at, at most.
const MAX_PDF_SIDE: f32 = 4000.0;

/// A picture the web view can draw, with the size it has on the canvas.
pub(crate) struct Viewable {
    pub mime: &'static str,
    pub data: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

/// A picture's width and height, without decoding it where the format allows.
pub(crate) fn size(b: &[u8]) -> Option<(u32, u32)> {
    if let Some(s) = image_size(b) {
        return Some(s);
    }
    if b.starts_with(b"%PDF") {
        return pdf(b.to_vec(), false).ok().map(|p| (p.width, p.height));
    }
    if let Some(h) = PsdHeader::read(b) {
        return Some((h.width, h.height));
    }
    match picture_info(b) {
        Some((PictureKind::Tiff, w, h)) => Some((w, h)),
        _ => None,
    }
}

/// The picture as something the web view can draw.
pub(crate) fn viewable(b: Vec<u8>) -> Result<Viewable, String> {
    if b.starts_with(b"%PDF") {
        return pdf(b, true);
    }
    let (width, height) = size(&b).ok_or(UNSUPPORTED)?;
    let (mime, data) = if b.starts_with(b"\x89PNG") {
        ("image/png", b)
    } else if b.starts_with(b"GIF8") {
        ("image/gif", b)
    } else if b.starts_with(&[0xFF, 0xD8]) {
        ("image/jpeg", b)
    } else if b.starts_with(b"8BPS") {
        ("image/png", psd_to_png(&b)?)
    } else {
        ("image/png", tiff_to_png(&b)?)
    };
    Ok(Viewable {
        mime,
        data,
        width,
        height,
    })
}

/// The first page of a PDF, sized in Windows' 96-per-inch units and rendered sharper
/// than that, so it stays clear when zoomed. Without `render`, only the size.
#[cfg(windows)]
fn pdf(bytes: Vec<u8>, render: bool) -> Result<Viewable, String> {
    // Waiting for Windows on the window's own thread can deadlock, so use another.
    std::thread::spawn(move || pdf_page(&bytes, render))
        .join()
        .map_err(|_| "Couldn't read the PDF.".to_string())?
        .map_err(|e| format!("Couldn't read the PDF: {}", e.message()))
}

/// The most pixels along a side that tracing reads; larger pictures are scaled down.
const MAX_TRACE_SIDE: f64 = 2000.0;

/// The pixels of a picture the web view can draw, for tracing it.
#[cfg(windows)]
pub(crate) fn pixels(shown: Viewable) -> Result<Picture, String> {
    // On another thread, for the same reason as PDF pages.
    std::thread::spawn(move || decode(&shown.data))
        .join()
        .map_err(|_| "Couldn't read the picture.".to_string())?
        .map_err(|e| format!("Couldn't read the picture: {}", e.message()))
}

#[cfg(not(windows))]
pub(crate) fn pixels(_: Viewable) -> Result<Picture, String> {
    Err("Tracing needs Windows.".into())
}

#[cfg(windows)]
fn decode(bytes: &[u8]) -> windows::core::Result<Picture> {
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    };
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    let input = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&input)?;
    writer.WriteBytes(bytes)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    input.Seek(0)?;
    let decoder = BitmapDecoder::CreateAsync(&input)?.join()?;
    let (w, h) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
    let scale = (MAX_TRACE_SIDE / f64::from(w.max(h).max(1))).min(1.0);
    let scaled = |v: u32| (f64::from(v) * scale).round().max(1.0) as u32;
    let transform = BitmapTransform::new()?;
    transform.SetScaledWidth(scaled(w))?;
    transform.SetScaledHeight(scaled(h))?;
    let data = decoder
        .GetPixelDataTransformedAsync(
            BitmapPixelFormat::Rgba8,
            BitmapAlphaMode::Straight,
            &transform,
            // As the web view shows it, which follows a photo's orientation tag.
            ExifOrientationMode::RespectExifOrientation,
            ColorManagementMode::DoNotColorManage,
        )?
        .join()?
        .DetachPixelData()?;
    // A turned photo comes back with its sides swapped.
    let turned = decoder.OrientedPixelWidth()? != w;
    let (width, height) = (scaled(w), scaled(h));
    let (width, height) = if turned {
        (height, width)
    } else {
        (width, height)
    };
    Ok(Picture {
        width,
        height,
        rgba: data.to_vec(),
    })
}

#[cfg(windows)]
fn pdf_page(bytes: &[u8], render: bool) -> windows::core::Result<Viewable> {
    use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
    use windows::Storage::Streams::{DataReader, DataWriter, InMemoryRandomAccessStream};

    let input = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&input)?;
    writer.WriteBytes(bytes)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    input.Seek(0)?;
    let page = PdfDocument::LoadFromStreamAsync(&input)?
        .join()?
        .GetPage(0)?;
    let size = page.Size()?;
    let (w, h) = (size.Width.max(1.0), size.Height.max(1.0));
    let mut data = Vec::new();
    if render {
        let scale = (MAX_PDF_SIDE / w.max(h)).min(4.0);
        let options = PdfPageRenderOptions::new()?;
        options.SetDestinationWidth((w * scale).round().max(1.0) as u32)?;
        options.SetDestinationHeight((h * scale).round().max(1.0) as u32)?;
        let output = InMemoryRandomAccessStream::new()?;
        page.RenderWithOptionsToStreamAsync(&output, &options)?
            .join()?;
        let len = output.Size()? as u32;
        let reader = DataReader::CreateDataReader(&output.GetInputStreamAt(0)?)?;
        reader.LoadAsync(len)?.join()?;
        data = vec![0; len as usize];
        reader.ReadBytes(&mut data)?;
    }
    Ok(Viewable {
        mime: "image/png",
        data,
        width: w.round() as u32,
        height: h.round() as u32,
    })
}

#[cfg(not(windows))]
fn pdf(_: Vec<u8>, _: bool) -> Result<Viewable, String> {
    Err("PDF images can only be shown on Windows.".into())
}

struct PsdHeader {
    /// 1 for PSD, 2 for PSB (the large document format).
    version: u16,
    channels: usize,
    width: u32,
    height: u32,
    depth: u16,
    mode: u16,
}

impl PsdHeader {
    fn read(b: &[u8]) -> Option<Self> {
        if b.len() < 26 || !b.starts_with(b"8BPS") {
            return None;
        }
        let u16_at = |i: usize| u16::from_be_bytes([b[i], b[i + 1]]);
        let u32_at = |i: usize| u32::from_be_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
        let h = Self {
            version: u16_at(4),
            channels: u16_at(12) as usize,
            height: u32_at(14),
            width: u32_at(18),
            depth: u16_at(22),
            mode: u16_at(24),
        };
        (matches!(h.version, 1 | 2) && h.width > 0 && h.height > 0).then_some(h)
    }
}

/// Reads big-endian fields one after another.
struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let (head, rest) = self.0.split_at_checked(n)?;
        self.0 = rest;
        Some(head)
    }

    fn number(&mut self, n: usize) -> Option<u64> {
        Some(
            self.take(n)?
                .iter()
                .fold(0, |v, &b| (v << 8) | u64::from(b)),
        )
    }
}

/// The flattened picture Photoshop saves beside the layers, as PNG.
fn psd_to_png(b: &[u8]) -> Result<Vec<u8>, String> {
    const UNSUPPORTED: &str =
        "This PSD isn't supported. Save it as 8-bit RGB, grey or CMYK, or as PNG.";
    let head = PsdHeader::read(b).ok_or(UNSUPPORTED)?;
    // Colour channels used; any after them (alpha, spot colours) are left out.
    let used = match head.mode {
        1 => 1,
        3 => 3,
        4 => 4,
        _ => return Err(UNSUPPORTED.into()),
    };
    if !matches!(head.depth, 8 | 16)
        || head.channels < used
        || head.channels > 56
        || u64::from(head.width) * u64::from(head.height) > MAX_PIXELS
    {
        return Err(UNSUPPORTED.into());
    }
    let planes = psd_planes(&b[26..], &head, used).ok_or("This PSD file is cut short.")?;
    let pixels = head.width as usize * head.height as usize;
    let step = usize::from(head.depth / 8);
    // 16-bit samples are big-endian: the first byte is the one that shows.
    let sample = |c: usize, i: usize| planes[c][i * step];
    let mut out = Vec::with_capacity(pixels * if used == 1 { 1 } else { 3 });
    for i in 0..pixels {
        match used {
            1 => out.push(sample(0, i)),
            3 => out.extend([sample(0, i), sample(1, i), sample(2, i)]),
            // CMYK is stored inverted: 255 is no ink.
            _ => {
                let k = u16::from(sample(3, i));
                out.extend((0..3).map(|c| (u16::from(sample(c, i)) * k / 255) as u8));
            }
        }
    }
    let mut png_data = Vec::new();
    let mut encoder = png::Encoder::new(&mut png_data, head.width, head.height);
    encoder.set_color(if used == 1 {
        png::ColorType::Grayscale
    } else {
        png::ColorType::Rgb
    });
    encoder.set_depth(png::BitDepth::Eight);
    encoder
        .write_header()
        .and_then(|mut w| w.write_image_data(&out))
        .map_err(|e| format!("Couldn't read the PSD: {e}"))?;
    Ok(png_data)
}

/// The first `used` channels of the flattened picture, one after another. `rest` is
/// the file after its header.
fn psd_planes(rest: &[u8], head: &PsdHeader, used: usize) -> Option<Vec<Vec<u8>>> {
    let mut r = Reader(rest);
    let psb = head.version == 2;
    // Colour mode data, image resources, then layers and masks.
    for wide in [false, false, psb] {
        let len = r.number(if wide { 8 } else { 4 })?;
        r.take(usize::try_from(len).ok()?)?;
    }
    let row = head.width as usize * usize::from(head.depth / 8);
    let rows = head.height as usize;
    match r.number(2)? {
        0 => (0..used)
            .map(|_| r.take(row * rows).map(<[u8]>::to_vec))
            .collect(),
        // PackBits, each row by itself; the row lengths of every channel come first.
        1 => {
            let mut lengths = Vec::new();
            for _ in 0..head.channels * rows {
                lengths.push(r.number(if psb { 4 } else { 2 })? as usize);
            }
            (0..used)
                .map(|c| {
                    let mut plane = Vec::new();
                    for y in 0..rows {
                        let start = plane.len();
                        unpack(r.take(lengths[c * rows + y])?, &mut plane, start + row)?;
                        if plane.len() != start + row {
                            return None;
                        }
                    }
                    Some(plane)
                })
                .collect()
        }
        _ => None,
    }
}

/// Undoes PackBits, never writing past `end`.
fn unpack(data: &[u8], out: &mut Vec<u8>, end: usize) -> Option<()> {
    let mut r = Reader(data);
    while !r.0.is_empty() {
        let n = r.number(1)? as usize;
        match n {
            0..=127 => out.extend_from_slice(r.take(n + 1)?),
            128 => {}
            _ => {
                let byte = r.take(1)?[0];
                out.extend(std::iter::repeat_n(byte, 257 - n));
            }
        }
        if out.len() > end {
            return None;
        }
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A PSD with no layers: header, three empty sections, then the picture.
    fn psd(mode: u16, channels: u16, (w, h): (u32, u32), body: &[u8]) -> Vec<u8> {
        let mut b = b"8BPS".to_vec();
        b.extend(1u16.to_be_bytes());
        b.extend([0; 6]);
        b.extend(channels.to_be_bytes());
        b.extend(h.to_be_bytes());
        b.extend(w.to_be_bytes());
        b.extend(8u16.to_be_bytes());
        b.extend(mode.to_be_bytes());
        b.extend([0; 12]);
        b.extend(body);
        b
    }

    fn pixels(png_data: &[u8]) -> Vec<u8> {
        let mut r = png::Decoder::new(std::io::Cursor::new(png_data))
            .read_info()
            .unwrap();
        let mut buf = vec![0; r.output_buffer_size().unwrap()];
        r.next_frame(&mut buf).unwrap();
        buf
    }

    #[test]
    fn raw_rgb_psd_interleaves_its_channels() {
        let mut body = vec![0, 0];
        body.extend([1, 2, 3, 4, 5, 6]);
        let file = psd(3, 3, (2, 1), &body);
        assert_eq!(size(&file), Some((2, 1)));
        let shown = viewable(file).unwrap();
        assert_eq!(shown.mime, "image/png");
        assert_eq!(pixels(&shown.data), vec![1, 3, 5, 2, 4, 6]);
    }

    #[test]
    fn packed_grey_psd_is_unpacked_row_by_row() {
        let mut body = vec![0, 1];
        // Two rows of two bytes: a run, then two literal bytes.
        body.extend([0, 2, 0, 3]);
        body.extend([255, 9]);
        body.extend([1, 7, 8]);
        let shown = viewable(psd(1, 1, (2, 2), &body)).unwrap();
        assert_eq!(pixels(&shown.data), vec![9, 9, 7, 8]);
    }

    #[test]
    fn cmyk_psd_is_converted_and_a_short_one_refused() {
        let mut body = vec![0, 0];
        body.extend([255, 0, 255, 255]);
        let shown = viewable(psd(4, 4, (1, 1), &body)).unwrap();
        assert_eq!(pixels(&shown.data), vec![255, 0, 255]);
        assert!(viewable(psd(3, 3, (2, 2), &[0, 0, 1])).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn pixels_are_read_for_tracing() {
        let mut data = Vec::new();
        let mut enc = png::Encoder::new(&mut data, 3, 2);
        enc.set_color(png::ColorType::Grayscale);
        let mut writer = enc.write_header().unwrap();
        writer
            .write_image_data(&[0, 128, 255, 255, 128, 0])
            .unwrap();
        writer.finish().unwrap();
        let picture = super::pixels(viewable(data).unwrap()).unwrap();
        assert_eq!((picture.width, picture.height), (3, 2));
        assert_eq!(picture.rgba[..8], [0, 0, 0, 255, 128, 128, 128, 255]);
    }
}
