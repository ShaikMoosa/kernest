//! SMO-66 · Outlines from PDF and EPS files (Handbook 7.4.1).
//!
//! The first page of a PDF (with its form XObjects) or an EPS program is read for its
//! path operators: move, line, curve, rectangle and close, under the current
//! transformation. Filled paths are kept; stroked-only paths, clipping paths, text and
//! images are left out and listed. The result is handed to the SVG importer as path
//! data, so placement (fit to cap height, keep size, keep as is) works the same.

use std::collections::HashSet;

use crate::svg::{svg_shapes, Placement};
use kernest_core::Shape;

type Matrix = [f64; 6];
const IDENTITY: Matrix = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// `a` applied after `b` (PDF's `cm` prepends: new CTM = M × CTM).
fn mul(a: &Matrix, b: &Matrix) -> Matrix {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

fn apply(m: &Matrix, x: f64, y: f64) -> (f64, f64) {
    (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
}

fn num(v: f64) -> String {
    let r = (v * 1000.0).round() / 1000.0;
    format!("{r}")
}

/// Builds SVG path data from path operators, y flipped (PDF and PostScript are y-up).
#[derive(Default)]
struct Builder {
    ctm: Vec<Matrix>,
    /// The path being built, in SVG path data.
    current: String,
    /// The current point in user space (before the CTM), for `v`, `y` and relative ops.
    at: (f64, f64),
    start: (f64, f64),
    /// Filled paths: (path data, even-odd).
    filled: Vec<(String, bool)>,
    stroked: usize,
    /// Stroked paths with their pen width, when they are kept as strokes (PDF).
    strokes: Vec<(String, f64)>,
    keep_strokes: bool,
    line_width: f64,
    clipped: usize,
    text: bool,
    images: usize,
}

impl Builder {
    fn new() -> Self {
        Builder {
            ctm: vec![IDENTITY],
            line_width: 1.0,
            ..Default::default()
        }
    }

    fn m(&self) -> Matrix {
        *self.ctm.last().unwrap_or(&IDENTITY)
    }

    fn pt(&self, x: f64, y: f64) -> String {
        let (x, y) = apply(&self.m(), x, y);
        format!("{} {}", num(x), num(-y))
    }

    fn move_to(&mut self, x: f64, y: f64) {
        self.current.push_str(&format!("M{} ", self.pt(x, y)));
        self.at = (x, y);
        self.start = (x, y);
    }

    fn line_to(&mut self, x: f64, y: f64) {
        self.current.push_str(&format!("L{} ", self.pt(x, y)));
        self.at = (x, y);
    }

    fn curve_to(&mut self, p: [f64; 6]) {
        self.current.push_str(&format!(
            "C{} {} {} ",
            self.pt(p[0], p[1]),
            self.pt(p[2], p[3]),
            self.pt(p[4], p[5])
        ));
        self.at = (p[4], p[5]);
    }

    fn close(&mut self) {
        if !self.current.is_empty() {
            self.current.push_str("Z ");
        }
        self.at = self.start;
    }

    fn rect(&mut self, x: f64, y: f64, w: f64, h: f64) {
        self.move_to(x, y);
        self.line_to(x + w, y);
        self.line_to(x + w, y + h);
        self.line_to(x, y + h);
        self.close();
    }

    fn fill(&mut self, even_odd: bool) {
        let d = std::mem::take(&mut self.current);
        if !d.trim().is_empty() {
            self.filled.push((d, even_odd));
        }
    }

    fn stroke(&mut self) {
        let d = std::mem::take(&mut self.current);
        if d.trim().is_empty() {
            return;
        }
        let m = self.m();
        let scale = (m[0] * m[3] - m[1] * m[2]).abs().sqrt();
        if self.keep_strokes && self.line_width * scale > 0.0 {
            self.strokes.push((d, self.line_width * scale));
        } else {
            self.stroked += 1;
        }
    }

    fn discard(&mut self, clip: bool) {
        if !std::mem::take(&mut self.current).trim().is_empty() && clip {
            self.clipped += 1;
        }
    }

    fn save(&mut self) {
        let m = self.m();
        self.ctm.push(m);
    }

    fn restore(&mut self) {
        if self.ctm.len() > 1 {
            self.ctm.pop();
        }
    }

    fn concat(&mut self, t: Matrix) {
        let m = self.m();
        if let Some(top) = self.ctm.last_mut() {
            *top = mul(&t, &m);
        }
    }

    /// One path operator with its numbers; returns false for operators it ignores.
    fn op(&mut self, op: &str, n: &[f64], clip_pending: &mut bool) -> bool {
        let take = |k: usize| n.len() >= k;
        let last = |k: usize| &n[n.len() - k..];
        match op {
            "m" | "moveto" if take(2) => {
                let a = last(2);
                self.move_to(a[0], a[1]);
            }
            "rmoveto" if take(2) => {
                let a = last(2);
                self.move_to(self.at.0 + a[0], self.at.1 + a[1]);
            }
            "l" | "lineto" if take(2) => {
                let a = last(2);
                self.line_to(a[0], a[1]);
            }
            "rlineto" if take(2) => {
                let a = last(2);
                self.line_to(self.at.0 + a[0], self.at.1 + a[1]);
            }
            "c" | "curveto" if take(6) => {
                let a = last(6);
                self.curve_to([a[0], a[1], a[2], a[3], a[4], a[5]]);
            }
            "rcurveto" if take(6) => {
                let a = last(6);
                let (x, y) = self.at;
                self.curve_to([x + a[0], y + a[1], x + a[2], y + a[3], x + a[4], y + a[5]]);
            }
            // First control point at the current point.
            "v" if take(4) => {
                let a = last(4);
                let (x, y) = self.at;
                self.curve_to([x, y, a[0], a[1], a[2], a[3]]);
            }
            // Second control point at the end point.
            "y" if take(4) => {
                let a = last(4);
                self.curve_to([a[0], a[1], a[2], a[3], a[2], a[3]]);
            }
            "re" if take(4) => {
                let a = last(4);
                self.rect(a[0], a[1], a[2], a[3]);
            }
            "h" | "closepath" => self.close(),
            "f" | "F" | "fill" | "B" | "b" => {
                if matches!(op, "b") {
                    self.close();
                }
                self.fill(false);
                // Filled and stroked at once (PDF): the stroke is left out, so say so.
                if self.keep_strokes && matches!(op, "B" | "b") {
                    self.stroked += 1;
                }
                *clip_pending = false;
            }
            "f*" | "eofill" | "B*" | "b*" => {
                if op == "b*" {
                    self.close();
                }
                self.fill(true);
                if self.keep_strokes && matches!(op, "B*" | "b*") {
                    self.stroked += 1;
                }
                *clip_pending = false;
            }
            "w" | "setlinewidth" if take(1) => self.line_width = last(1)[0],
            "S" | "s" | "stroke" => {
                if op == "s" {
                    self.close();
                }
                self.stroke();
                *clip_pending = false;
            }
            "W" | "W*" | "clip" | "eoclip" => *clip_pending = true,
            "n" | "newpath" => {
                let clip = std::mem::take(clip_pending);
                self.discard(clip);
            }
            "q" | "gsave" => self.save(),
            "Q" | "grestore" => self.restore(),
            "cm" | "concat" if take(6) => {
                let a = last(6);
                self.concat([a[0], a[1], a[2], a[3], a[4], a[5]]);
            }
            "translate" if take(2) => {
                let a = last(2);
                self.concat([1.0, 0.0, 0.0, 1.0, a[0], a[1]]);
            }
            "scale" if take(2) => {
                let a = last(2);
                self.concat([a[0], 0.0, 0.0, a[1], 0.0, 0.0]);
            }
            "Tj" | "TJ" | "'" | "\"" | "show" | "ashow" | "widthshow" | "awidthshow" | "kshow" => {
                self.text = true
            }
            _ => return false,
        }
        true
    }

    /// The collected fills as SVG text, and what was left out.
    fn finish(self, empty: &str) -> Result<(String, Vec<String>), String> {
        if self.filled.is_empty() && self.strokes.is_empty() {
            return Err(empty.to_string());
        }
        let mut svg = String::from("<svg xmlns=\"http://www.w3.org/2000/svg\">");
        for (d, eo) in &self.filled {
            let rule = if *eo { " fill-rule=\"evenodd\"" } else { "" };
            svg.push_str(&format!("<path d=\"{}\"{rule}/>", d.trim()));
        }
        for (d, width) in &self.strokes {
            svg.push_str(&format!(
                "<path d=\"{}\" fill=\"none\" stroke=\"#000\" stroke-width=\"{width}\"/>",
                d.trim()
            ));
        }
        svg.push_str("</svg>");
        let mut warnings = Vec::new();
        if self.stroked > 0 {
            warnings.push(format!(
                "{} stroked path{} left out; convert strokes to outlines in your vector editor first.",
                self.stroked,
                crate::plural(self.stroked)
            ));
        }
        if self.clipped > 0 {
            warnings.push("Clipping paths were left out; only filled shapes are imported.".into());
        }
        if self.text {
            warnings.push(
                "Text was left out; convert it to outlines in your vector editor first.".into(),
            );
        }
        if self.images > 0 {
            warnings.push("Images were left out; only vector outlines can be imported.".into());
        }
        Ok((svg, warnings))
    }
}

fn number(o: &lopdf::Object) -> Option<f64> {
    match o {
        lopdf::Object::Integer(i) => Some(*i as f64),
        lopdf::Object::Real(r) => Some(*r),
        _ => None,
    }
}

/// Runs a PDF content stream (and the form XObjects it draws) through the builder.
fn run_pdf_content(
    doc: &lopdf::Document,
    content: &[u8],
    resources: Option<&lopdf::Dictionary>,
    b: &mut Builder,
    depth: usize,
    seen: &mut HashSet<lopdf::ObjectId>,
) {
    let Ok(content) = lopdf::content::Content::decode(content) else {
        return;
    };
    let mut clip = false;
    for op in &content.operations {
        if op.operator == "Do" {
            let Some(name) = op.operands.first().and_then(|o| o.as_name().ok()) else {
                continue;
            };
            draw_xobject(doc, resources, name, b, depth, seen);
            continue;
        }
        let nums: Vec<f64> = op.operands.iter().filter_map(number).collect();
        b.op(&op.operator, &nums, &mut clip);
    }
}

/// A form XObject is drawn like part of the page (under its /Matrix); an image is noted.
fn draw_xobject(
    doc: &lopdf::Document,
    resources: Option<&lopdf::Dictionary>,
    name: &[u8],
    b: &mut Builder,
    depth: usize,
    seen: &mut HashSet<lopdf::ObjectId>,
) {
    if depth > 8 {
        return;
    }
    let Some(xobjects) = resources
        .and_then(|r| r.get(b"XObject").ok())
        .and_then(|o| deref_dict(doc, o))
    else {
        return;
    };
    let Ok(lopdf::Object::Reference(id)) = xobjects.get(name) else {
        return;
    };
    if !seen.insert(*id) {
        return;
    }
    let Ok(lopdf::Object::Stream(stream)) = doc.get_object(*id) else {
        return;
    };
    let subtype = stream.dict.get(b"Subtype").and_then(|s| s.as_name()).ok();
    if subtype == Some(b"Image".as_slice()) {
        b.images += 1;
        return;
    }
    if subtype != Some(b"Form".as_slice()) {
        return;
    }
    let content = stream
        .decompressed_content()
        .unwrap_or_else(|_| stream.content.clone());
    b.save();
    if let Ok(lopdf::Object::Array(m)) = stream.dict.get(b"Matrix") {
        let v: Vec<f64> = m.iter().filter_map(number).collect();
        if v.len() == 6 {
            b.concat([v[0], v[1], v[2], v[3], v[4], v[5]]);
        }
    }
    let own = stream
        .dict
        .get(b"Resources")
        .ok()
        .and_then(|o| deref_dict(doc, o))
        .cloned();
    run_pdf_content(
        doc,
        &content,
        own.as_ref().or(resources),
        b,
        depth + 1,
        seen,
    );
    b.restore();
}

fn deref_dict<'a>(doc: &'a lopdf::Document, o: &'a lopdf::Object) -> Option<&'a lopdf::Dictionary> {
    match o {
        lopdf::Object::Dictionary(d) => Some(d),
        lopdf::Object::Reference(id) => doc.get_dictionary(*id).ok(),
        _ => None,
    }
}

/// The filled outlines of a PDF's first page, as SVG text, plus what was left out.
pub fn pdf_to_svg(bytes: &[u8]) -> Result<(String, Vec<String>), String> {
    let doc =
        lopdf::Document::load_mem(bytes).map_err(|e| format!("the PDF couldn't be read: {e}"))?;
    let pages = doc.get_pages();
    let (_, &page) = pages.iter().next().ok_or("the PDF has no pages.")?;
    let content = doc.get_page_content(page);
    let resources = doc
        .get_dictionary(page)
        .ok()
        .and_then(|p| p.get(b"Resources").ok())
        .and_then(|o| deref_dict(&doc, o))
        .cloned();
    let mut b = Builder::new();
    b.keep_strokes = true;
    let mut seen = HashSet::new();
    run_pdf_content(&doc, &content, resources.as_ref(), &mut b, 0, &mut seen);
    let mut warnings = Vec::new();
    if pages.len() > 1 {
        warnings.push("Only the PDF's first page was imported.".into());
    }
    let (svg, mut more) = b.finish("the PDF has no filled outlines to import.")?;
    warnings.append(&mut more);
    Ok((svg, warnings))
}

/// One layer's outline as a one-page PDF (Copy), for apps that paste PDF rather than
/// SVG. `d` is the path data of `geometry::svg_path`, in font units; a unit is a point,
/// and the page runs from the descender to the ascender over the glyph's width.
pub fn outline_pdf(width: f64, top: f64, bottom: f64, d: &str) -> Result<Vec<u8>, String> {
    outline_pdf_page([0.0, bottom, width.max(1.0), top], d)
}

/// The same on a page of the given left, bottom, right and top.
pub fn outline_pdf_page(page: [f64; 4], d: &str) -> Result<Vec<u8>, String> {
    use lopdf::{dictionary, Document, Object, Stream};
    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();
    let content_id = doc.add_object(Stream::new(dictionary! {}, pdf_path(d).into_bytes()));
    let edge = |v: f64| Object::Real(v);
    let page_id = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages_id,
        "Contents" => content_id,
        "MediaBox" => page.iter().map(|&v| edge(v)).collect::<Vec<_>>(),
    });
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => vec![page_id.into()],
            "Count" => 1,
        }),
    );
    let catalog_id = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    doc.trailer.set("Root", catalog_id);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes)
        .map_err(|e| format!("the PDF couldn't be written: {e}"))?;
    Ok(bytes)
}

/// The first page's box (its CropBox, else its MediaBox, which a parent may hold), as
/// left, bottom, right and top.
pub fn pdf_page_box(bytes: &[u8]) -> Result<[f64; 4], String> {
    let doc =
        lopdf::Document::load_mem(bytes).map_err(|e| format!("the PDF couldn't be read: {e}"))?;
    let page = *doc
        .get_pages()
        .values()
        .next()
        .ok_or("the PDF has no pages.")?;
    for key in [b"CropBox".as_slice(), b"MediaBox".as_slice()] {
        let mut at = doc.get_dictionary(page).ok();
        // A page tree is shallow; the bound only guards against a loop.
        for _ in 0..32 {
            let Some(dict) = at else { break };
            if let Ok(value) = dict.get(key) {
                let value = match value {
                    lopdf::Object::Reference(id) => doc.get_object(*id).ok(),
                    v => Some(v),
                };
                let v: Vec<f64> = value
                    .and_then(|v| v.as_array().ok())
                    .map(|a| a.iter().filter_map(number).collect())
                    .unwrap_or_default();
                if let [a, b, c, d] = v[..] {
                    return Ok([a.min(c), b.min(d), a.max(c), b.max(d)]);
                }
            }
            at = dict
                .get(b"Parent")
                .and_then(|p| p.as_reference())
                .ok()
                .and_then(|id| doc.get_dictionary(id).ok());
        }
    }
    Err("the PDF's page has no size.".into())
}

/// SVG path data (absolute M, L, Q, C and Z only) as filled PDF path operators.
fn pdf_path(d: &str) -> String {
    let mut out = String::new();
    let mut at = (0.0, 0.0);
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
        match (op, n.as_slice()) {
            ('M', &[x, y]) | ('L', &[x, y]) => {
                let code = if op == 'M' { 'm' } else { 'l' };
                out.push_str(&format!("{} {} {code}\n", num(x), num(y)));
                at = (x, y);
            }
            // PDF has no quadratic curve: the cubic with the same shape.
            ('Q', &[cx, cy, x, y]) => {
                let a = (
                    at.0 + (cx - at.0) * 2.0 / 3.0,
                    at.1 + (cy - at.1) * 2.0 / 3.0,
                );
                let b = (x + (cx - x) * 2.0 / 3.0, y + (cy - y) * 2.0 / 3.0);
                out.push_str(&format!(
                    "{} {} {} {} {} {} c\n",
                    num(a.0),
                    num(a.1),
                    num(b.0),
                    num(b.1),
                    num(x),
                    num(y)
                ));
                at = (x, y);
            }
            ('C', &[ax, ay, bx, by, x, y]) => {
                out.push_str(&format!(
                    "{} {} {} {} {} {} c\n",
                    num(ax),
                    num(ay),
                    num(bx),
                    num(by),
                    num(x),
                    num(y)
                ));
                at = (x, y);
            }
            ('Z', _) => out.push_str("h\n"),
            _ => {}
        }
    }
    out.push_str("f\n");
    out
}

/// The PostScript part of an EPS file (a DOS EPS keeps it after a binary header).
fn eps_program(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() >= 12 && bytes[..4] == [0xC5, 0xD0, 0xD3, 0xC6] {
        let off = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
        let len = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize;
        let ps = bytes
            .get(off..off.saturating_add(len))
            .ok_or("the EPS file is damaged.")?;
        return Ok(String::from_utf8_lossy(ps).into_owned());
    }
    if !bytes.starts_with(b"%!") {
        return Err("this isn't an EPS (PostScript) file.".into());
    }
    Ok(String::from_utf8_lossy(bytes).into_owned())
}

/// The filled outlines of an EPS program, as SVG text, plus what was left out. Only
/// path drawing is followed: procedure definitions (`{…}`) are skipped, and drawing
/// starts after the prolog when there is one.
pub fn eps_to_svg(bytes: &[u8]) -> Result<(String, Vec<String>), String> {
    let program = eps_program(bytes)?;
    let body = program
        .split_once("%%EndSetup")
        .or_else(|| program.split_once("%%EndProlog"))
        .map(|(_, rest)| rest)
        .unwrap_or(&program);
    let mut b = Builder::new();
    let mut stack: Vec<f64> = Vec::new();
    let mut clip = false;
    let mut braces = 0usize;
    for raw in body.lines() {
        let line = raw.split('%').next().unwrap_or("");
        for tok in line.split_whitespace() {
            // Procedure bodies and arrays only hold definitions here.
            let opens = tok.matches('{').count();
            let closes = tok.matches('}').count();
            if opens > 0 || braces > 0 {
                braces = (braces + opens).saturating_sub(closes);
                continue;
            }
            let tok = tok.trim_matches(|c| c == '[' || c == ']');
            if tok.is_empty() || tok.starts_with('/') || tok.starts_with('(') {
                continue;
            }
            if let Ok(v) = tok.parse::<f64>() {
                stack.push(v);
                continue;
            }
            b.op(tok, &stack, &mut clip);
            stack.clear();
        }
    }
    b.finish("the EPS file has no filled outlines to import.")
}

/// Which kind of vector file a path or its first bytes are.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VectorKind {
    Svg,
    Pdf,
    Eps,
}

impl VectorKind {
    pub fn of(file_name: &str, bytes: &[u8]) -> Option<Self> {
        let lower = file_name.to_ascii_lowercase();
        if lower.ends_with(".pdf") || bytes.starts_with(b"%PDF") {
            Some(Self::Pdf)
        } else if lower.ends_with(".eps")
            || (lower.ends_with(".ai") && bytes.starts_with(b"%!"))
            || bytes.starts_with(&[0xC5, 0xD0, 0xD3, 0xC6])
            || bytes.starts_with(b"%!PS")
        {
            Some(Self::Eps)
        } else if lower.ends_with(".svg") || bytes.trim_ascii_start().starts_with(b"<") {
            Some(Self::Svg)
        } else {
            None
        }
    }
}

/// Outlines from an SVG, PDF or EPS file's bytes, placed in font units.
pub fn vector_shapes(
    kind: VectorKind,
    bytes: &[u8],
    placement: Placement,
    cap_height: f64,
) -> Result<(Vec<Shape>, Vec<String>), String> {
    let (svg, mut warnings) = match kind {
        VectorKind::Svg => (String::from_utf8_lossy(bytes).into_owned(), Vec::new()),
        VectorKind::Pdf => pdf_to_svg(bytes)?,
        VectorKind::Eps => eps_to_svg(bytes)?,
    };
    let (shapes, mut more) = if kind == VectorKind::Pdf {
        crate::svg::shapes(&svg, placement, cap_height, true)?
    } else {
        svg_shapes(&svg, placement, cap_height)?
    };
    warnings.append(&mut more);
    Ok((shapes, warnings))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::Path as KPath;

    fn paths(shapes: &[Shape]) -> Vec<&KPath> {
        shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some(p),
                _ => None,
            })
            .collect()
    }

    fn corners(p: &KPath) -> Vec<(f64, f64)> {
        let mut v: Vec<(f64, f64)> = p.nodes.iter().map(|n| (n.x, n.y)).collect();
        v.sort_by(|a, b| a.partial_cmp(b).unwrap());
        v
    }

    #[test]
    fn copied_pdf_pastes_back_where_it_was() {
        let d = "M100 0L400 0Q500 0 500 100C500 600 400 700 100 700Z";
        let bytes = outline_pdf(600.0, 800.0, -200.0, d).unwrap();
        let (shapes, warnings) =
            vector_shapes(VectorKind::Pdf, &bytes, Placement::KeepAsIs, 700.0).unwrap();
        assert!(warnings.is_empty(), "{warnings:?}");
        let p = paths(&shapes);
        assert_eq!(p.len(), 1);
        let on: Vec<(f64, f64)> = corners(p[0])
            .into_iter()
            .filter(|&(x, y)| [(100.0, 0.0), (100.0, 700.0), (500.0, 100.0)].contains(&(x, y)))
            .collect();
        assert_eq!(on.len(), 3, "{:?}", corners(p[0]));
    }

    /// A one-page PDF whose content stream is `content` (uncompressed).
    fn pdf(content: &str) -> Vec<u8> {
        use lopdf::{dictionary, Document, Object, Stream};
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.as_bytes().to_vec()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "MediaBox" => vec![0.into(), 0.into(), 500.into(), 500.into()],
        });
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![page_id.into()],
                "Count" => 1,
            }),
        );
        let catalog = doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog);
        let mut out = Vec::new();
        doc.save_to(&mut out).unwrap();
        out
    }

    #[test]
    fn pdf_fills_become_outlines_strokes_stay_strokes_and_clips_dont() {
        let bytes = pdf("q 1 0 0 1 10 20 cm 0 0 100 50 re f Q\n\
             0 0 m 40 0 l S\n\
             0 0 300 300 re W n\n\
             200 0 m 300 0 l 300 100 l h 220 10 m 280 10 l 280 80 l h f*\n\
             BT /F1 12 Tf (Hi) Tj ET");
        assert_eq!(VectorKind::of("logo.pdf", &bytes), Some(VectorKind::Pdf));
        let (shapes, warnings) =
            vector_shapes(VectorKind::Pdf, &bytes, Placement::KeepAsIs, 700.0).unwrap();
        let ps = paths(&shapes);
        assert_eq!(ps.len(), 4, "{ps:?}");
        // The stroked line keeps its width, 1 by default.
        assert_eq!(ps[3].stroke.as_ref().map(|s| s.width), Some(1.0));
        assert!(!ps[3].closed);
        // The rectangle, moved by the cm transform.
        assert_eq!(
            corners(ps[0]),
            vec![(10.0, 20.0), (10.0, 70.0), (110.0, 20.0), (110.0, 70.0)]
        );
        assert!(
            warnings.iter().any(|w| w.contains("Clipping paths")),
            "{warnings:?}"
        );
        assert!(
            warnings.iter().any(|w| w.contains("Text was left out")),
            "{warnings:?}"
        );
    }

    #[test]
    fn a_pdf_without_fills_is_refused() {
        let bytes = pdf("0 0 m 40 0 l n");
        assert_eq!(
            vector_shapes(VectorKind::Pdf, &bytes, Placement::KeepAsIs, 700.0).unwrap_err(),
            "the PDF has no filled outlines to import."
        );
        assert!(pdf_to_svg(b"not a pdf").is_err());
    }

    #[test]
    fn eps_paths_follow_after_the_prolog() {
        let eps = "%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 200 200\n\
                   /m {moveto} def /l {lineto} def\n%%EndProlog\n\
                   newpath 0 0 moveto 100 0 lineto 100 100 lineto 0 100 lineto closepath fill\n\
                   0 0 moveto 50 50 lineto stroke\n\
                   gsave 200 0 translate 0 0 m 50 0 l 50 50 50 50 v 0 50 0 50 y h f grestore\n";
        let bytes = eps.as_bytes();
        assert_eq!(VectorKind::of("x.eps", bytes), Some(VectorKind::Eps));
        let (shapes, warnings) =
            vector_shapes(VectorKind::Eps, bytes, Placement::KeepAsIs, 700.0).unwrap();
        let ps = paths(&shapes);
        assert_eq!(ps.len(), 2, "{ps:?}");
        assert_eq!(
            corners(ps[0]),
            vec![(0.0, 0.0), (0.0, 100.0), (100.0, 0.0), (100.0, 100.0)]
        );
        // The second square was translated 200 units right.
        assert!(
            ps[1].nodes.iter().all(|n| n.x >= 200.0 - 1e-9),
            "{:?}",
            ps[1]
        );
        assert!(
            warnings.iter().any(|w| w.contains("stroked path")),
            "{warnings:?}"
        );
        assert!(eps_to_svg(b"plain text").is_err());
    }

    #[test]
    fn fit_cap_height_scales_pdf_outlines_like_svg() {
        let bytes = pdf("0 0 50 100 re f");
        let (shapes, _) =
            vector_shapes(VectorKind::Pdf, &bytes, Placement::FitCapHeight, 700.0).unwrap();
        let ps = paths(&shapes);
        assert_eq!(
            corners(ps[0]),
            vec![(0.0, 0.0), (0.0, 700.0), (350.0, 0.0), (350.0, 700.0)]
        );
    }
}
