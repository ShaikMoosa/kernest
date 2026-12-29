//! Makes h, m, u and r from the parts of n (SMO-541): a start to adjust, not a
//! finished letter.
//!
//! - h is n with its left stem taken up to the ascender.
//! - m is n with its arch and right stem repeated.
//! - u is n turned round.
//! - r is n cut partway along its arch.

use kurbo::{BezPath, Shape as _};
use linesweeper::{binary_op, BinaryOp, FillRule};

use crate::model::{Codepoint, Font, Glyph, Layer, Node, NodeKind, Path, Shape};
use crate::overlap::{from_bez, to_bez};
use crate::pathops::correct_direction;

/// The letters made from n, in the order they are offered.
pub const LETTERS: [&str; 4] = ["h", "m", "u", "r"];

const NO_N: &str = "Draw n first, with two upright stems.";

/// Far enough past any glyph to cut everything on one side of a line.
const FAR: f64 = 100_000.0;

/// The font's glyph for `letter`: the one that carries its character, whatever it
/// is called (`uni0068`), or else the one with that name.
pub fn name_of(font: &Font, letter: &str) -> String {
    let cp = letter.chars().next().map(u32::from);
    font.glyphs
        .iter()
        .find(|g| g.unicodes.iter().any(|c| Some(c.0) == cp))
        .map_or_else(|| letter.to_string(), |g| g.name.clone())
}

/// Whether a layer draws a glyph at another place in the design space, or in colour.
/// Backup layers are saved copies and don't count.
fn extra(layer: &Layer) -> bool {
    layer.location.is_some()
        || !layer.bracket.is_empty()
        || layer.smart.is_some()
        || layer.color.is_some()
}

/// Whether making the glyph again would remove layers.
pub fn has_extra_layers(glyph: &Glyph) -> bool {
    glyph.layers.iter().any(extra)
}

/// n in one master, stood upright, its overlaps merged, and its two stems.
struct N {
    ink: BezPath,
    width: f64,
    /// The right edge of the outline.
    right_edge: f64,
    left: (f64, f64),
    right: (f64, f64),
    x_height: f64,
    ascender: f64,
    tan: f64,
}

fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> BezPath {
    kurbo::Rect::new(x0, y0, x1, y1).to_path(0.1)
}

fn combine(a: &BezPath, b: &BezPath, op: BinaryOp) -> Result<BezPath, String> {
    let result = binary_op(a, b, FillRule::NonZero, op)
        .map_err(|e| format!("The paths couldn't be combined: {e:?}"))?;
    let mut out = BezPath::new();
    for c in result.contours() {
        // Slivers left where two cuts meet are not part of the letter.
        if c.path.area().abs() > 50.0 {
            out.extend(c.path.elements().iter().copied());
        }
    }
    Ok(out)
}

fn contours(ink: &BezPath) -> Vec<BezPath> {
    let mut out: Vec<BezPath> = Vec::new();
    for el in ink.elements() {
        if matches!(el, kurbo::PathEl::MoveTo(_)) || out.is_empty() {
            out.push(BezPath::new());
        }
        if let Some(last) = out.last_mut() {
            last.push(*el);
        }
    }
    out
}

/// Drops points that only split a straight edge, as cutting and joining leave behind.
fn straighten(path: &mut Path) {
    let mut i = 0;
    while path.nodes.len() > 3 && i < path.nodes.len() {
        let n = path.nodes.len();
        let (a, b, c) = (
            path.nodes[(i + n - 1) % n],
            path.nodes[i],
            path.nodes[(i + 1) % n],
        );
        let straight = a.on_curve()
            && b.kind == NodeKind::Line
            && c.kind == NodeKind::Line
            && ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)).abs()
                <= (c.x - a.x).hypot(c.y - a.y) * 0.5;
        if straight {
            path.nodes.remove(i);
        } else {
            i += 1;
        }
    }
}

fn sheared(p: &Path, tan: f64) -> Path {
    let mut p = p.clone();
    for node in &mut p.nodes {
        node.x += node.y * tan;
    }
    p
}

fn read(font: &Font, master_id: &str) -> Result<N, String> {
    let master = font
        .masters
        .iter()
        .find(|m| m.id == master_id)
        .ok_or("That master doesn't exist.")?;
    let missing = || NO_N.to_string();
    let layer = font
        .glyph(&name_of(font, "n"))
        .and_then(|g| g.layer(master_id))
        .ok_or_else(missing)?;
    let tan = crate::stems::slant(font, master_id);
    let mut all = BezPath::new();
    for shape in &layer.shapes {
        match shape {
            Shape::Component { .. } => {
                return Err("n is built from components. Decompose it first.".into())
            }
            Shape::Path(p) if p.closed && p.stroke.is_none() && !p.mask => {
                if let Some(b) = to_bez(&sheared(p, -tan)) {
                    all.extend(b.elements().iter().copied());
                }
            }
            Shape::Path(_) => {}
        }
    }
    if all.is_empty() {
        return Err(missing());
    }
    let ink = combine(&all, &BezPath::new(), BinaryOp::Union)?;
    let upright = Layer {
        shapes: paths(&ink, 0.0).into_iter().map(Shape::Path).collect(),
        ..layer.clone()
    };
    let x_height = master.metrics.x_height;
    let spans = crate::stems::spans(font, &upright, 0.0, x_height * 0.15, x_height * 0.1);
    let left = spans
        .iter()
        .min_by(|a, b| a.left.total_cmp(&b.left).then(a.width.total_cmp(&b.width)))
        .ok_or_else(missing)?;
    let right = spans
        .iter()
        .max_by(|a, b| {
            a.right
                .total_cmp(&b.right)
                .then(b.width.total_cmp(&a.width))
        })
        .ok_or_else(missing)?;
    if right.left <= left.right {
        return Err(missing());
    }
    Ok(N {
        right_edge: ink.bounding_box().max_x(),
        ink,
        width: layer.width,
        left: (left.left, left.right),
        right: (right.left, right.right),
        x_height,
        ascender: master.metrics.ascender,
        tan,
    })
}

/// The outlines of `ink` as paths, leant back by `tan`.
fn paths(ink: &BezPath, tan: f64) -> Vec<Path> {
    contours(ink)
        .iter()
        .filter_map(|c| from_bez(c, true))
        .map(|mut p| {
            straighten(&mut p);
            if tan != 0.0 {
                for Node { x, y, .. } in &mut p.nodes {
                    *x = (*x + *y * tan).round();
                }
            }
            p
        })
        .collect()
}

/// The ink crossed by an upright line at `x`: the top piece's bottom and top.
fn top_piece(ink: &BezPath, x: f64) -> Result<(f64, f64), String> {
    let strip = combine(
        ink,
        &rect(x - 0.5, -FAR, x + 0.5, FAR),
        BinaryOp::Intersection,
    )?;
    contours(&strip)
        .iter()
        .map(|c| c.bounding_box())
        .max_by(|a, b| a.max_y().total_cmp(&b.max_y()))
        .map(|b| (b.min_y(), b.max_y()))
        .ok_or_else(|| NO_N.to_string())
}

/// What ties m's second arch to its middle stem. The arch leaves the left stem of n
/// higher than the first arch comes down, so this runs straight from one to the other.
fn crotch(n: &N) -> Result<BezPath, String> {
    let (low, high) = top_piece(&n.ink, n.left.1 + 1.0)?;
    let x0 = (n.right.0 + n.right.1) / 2.0;
    let x1 = n.right.1;
    let (_, shoulder) = top_piece(&n.ink, x0)?;
    let low = low.min(shoulder - 1.0);
    let mut b = BezPath::new();
    b.move_to((x0, low));
    b.line_to((x1 + 1.0, low));
    b.line_to((x1 + 1.0, high));
    b.line_to((x0, shoulder));
    b.close_path();
    Ok(b)
}

/// The outline and width of `letter`, made from n.
fn build(n: &N, letter: &str) -> Result<(BezPath, f64), String> {
    let (stem_left, stem_right) = n.left;
    let counter = n.right.0 - stem_right;
    Ok(match letter {
        "h" => {
            let rise = n.ascender - n.x_height;
            if rise <= 0.0 {
                return Err("The ascender must be above the x-height.".into());
            }
            // The top of the left stem goes up, serif and all, and a stem fills the gap.
            let cut = n.x_height * 0.8;
            let above = rect(-FAR, cut, stem_right, FAR);
            let top = kurbo::Affine::translate((0.0, rise))
                * combine(&n.ink, &above, BinaryOp::Intersection)?;
            let rest = combine(&n.ink, &above, BinaryOp::Difference)?;
            let stem = rect(stem_left, cut - 1.0, stem_right, cut + rise + 1.0);
            let joined = combine(&rest, &stem, BinaryOp::Union)?;
            (combine(&joined, &top, BinaryOp::Union)?, n.width)
        }
        "m" => {
            // Everything right of the left stem, again, one stem further on.
            let pitch = n.right.0 - stem_left;
            let arch = combine(
                &n.ink,
                &rect(stem_right, -FAR, FAR, FAR),
                BinaryOp::Intersection,
            )?;
            let second = kurbo::Affine::translate((pitch, 0.0)) * arch;
            let both = combine(&n.ink, &second, BinaryOp::Union)?;
            (
                combine(&both, &crotch(n)?, BinaryOp::Union)?,
                n.width + pitch,
            )
        }
        "u" => {
            // Half a turn about the middle of the letter. Stood upright, a slanted
            // letter's spacing is measured from half the x-height's lean to the left.
            let across = n.width - n.x_height * n.tan;
            let turn = kurbo::Affine::new([-1.0, 0.0, 0.0, -1.0, across, n.x_height]);
            (turn * n.ink.clone(), n.width)
        }
        "r" => {
            let cut = stem_right + counter * 0.7;
            let ink = combine(&n.ink, &rect(-FAR, -FAR, cut, FAR), BinaryOp::Intersection)?;
            // An open arm needs less room on its right than a stem does.
            let lean = n.x_height / 2.0 * n.tan;
            let right = (n.width - lean - n.right_edge) * 0.5;
            let width = (ink.bounding_box().max_x() + right + lean).round();
            (ink, width)
        }
        other => return Err(format!("There is no glyph named \"{other}\".")),
    })
}

/// What `letter` would look like in one master.
pub fn layer(font: &Font, letter: &str, master_id: &str) -> Result<Layer, String> {
    let n = read(font, master_id)?;
    let (ink, width) = build(&n, letter)?;
    let mut layer = Layer::new(master_id, width.round());
    layer.shapes = paths(&ink, n.tan).into_iter().map(Shape::Path).collect();
    correct_direction(&mut layer);
    Ok(layer)
}

/// Makes `letters` from n in every master, adding the glyphs the font lacks.
/// A glyph already drawn is replaced, along with its intermediate, alternate, smart
/// and colour layers, which would no longer match it.
pub fn make(font: &Font, letters: &[String]) -> Result<Font, String> {
    let lacking: Vec<crate::glyphset::NewGlyph> = letters
        .iter()
        .filter(|l| font.glyph(&name_of(font, l)).is_none())
        .map(|l| crate::glyphset::NewGlyph {
            name: l.clone(),
            codepoint: l.chars().next().map(|c| Codepoint(u32::from(c)).0),
        })
        .collect();
    let mut next = crate::glyphset::add_glyphs(font, &lacking)
        .map_err(|e| e.to_string())?
        .font;
    let names: Vec<String> = letters.iter().map(|l| name_of(&next, l)).collect();
    for (letter, name) in letters.iter().zip(&names) {
        let glyph = next
            .glyph_mut(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        glyph.layers.retain(|l| !extra(l));
        glyph.smart_axes.clear();
        glyph.tt_code = None;
        for master in &font.masters {
            // A master whose n can't be used says which one it is.
            let made = layer(font, letter, &master.id).map_err(|e| {
                if font.masters.len() > 1 && e == NO_N {
                    format!(
                        "Draw n first in the master \"{}\", with two upright stems.",
                        master.name
                    )
                } else {
                    e
                }
            })?;
            if let Some(old) = glyph.layer_mut(&master.id) {
                old.shapes = made.shapes;
                old.width = made.width;
                // These point at the old outline.
                old.hints.clear();
                old.tt_hints.clear();
                old.parts.clear();
                old.hoi.clear();
            } else {
                glyph.layers.push(made);
            }
        }
    }
    // Accented letters built on the new ones follow them.
    let made: Vec<&str> = names.iter().map(String::as_str).collect();
    crate::anchors::align_dependents_in_place(&mut next, &made)?;
    Ok(next)
}

/// Makes n `width` wide by opening or closing the space between its two stems,
/// so both stems and both sidebearings keep their size.
pub fn widen(font: &Font, master_id: &str, width: f64) -> Result<Font, String> {
    let n = read(font, master_id)?;
    let (from, to) = (n.left.1, n.right.0);
    let change = width - n.width;
    if !width.is_finite() || (to - from) + change < 10.0 || width > n.width * 3.0 {
        return Err("That width leaves no room between the stems of n. Try another.".into());
    }
    let tan = n.tan;
    let moved = |x: f64, y: f64| {
        let upright = x - y * tan;
        let shift = if upright <= from {
            0.0
        } else if upright >= to {
            change
        } else {
            change * (upright - from) / (to - from)
        };
        (x + shift).round()
    };
    let name = name_of(font, "n");
    let mut next = font.clone();
    if let Some(layer) = next.glyph_mut(&name).and_then(|g| g.layer_mut(master_id)) {
        for shape in &mut layer.shapes {
            if let Shape::Path(p) = shape {
                for node in &mut p.nodes {
                    node.x = moved(node.x, node.y);
                }
            }
        }
        for anchor in &mut layer.anchors {
            anchor.x = moved(anchor.x, anchor.y);
        }
        layer.width = width.round();
    }
    crate::anchors::align_dependents_in_place(&mut next, &[name.as_str()])?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::bounds;
    use crate::sample::sample_font;

    fn made(font: &Font, letter: &str) -> (crate::geometry::Rect, f64, usize) {
        let l = layer(font, letter, &font.masters[0].id).unwrap();
        (bounds(font, &l).unwrap(), l.width, l.shapes.len())
    }

    #[test]
    fn h_is_n_with_a_taller_left_stem() {
        let font = sample_font();
        let (b, width, shapes) = made(&font, "h");
        let m = &font.masters[0].metrics;
        assert_eq!((b.min_x, b.max_x, b.max_y), (75.0, 525.0, m.ascender));
        assert_eq!((width, shapes), (600.0, 1));
        // Only the left stem goes up.
        let l = layer(&font, "h", &font.masters[0].id).unwrap();
        let Shape::Path(p) = &l.shapes[0] else {
            panic!("a path")
        };
        assert!(p.nodes.iter().all(|n| n.y <= m.x_height || n.x <= 160.0));
    }

    #[test]
    fn m_repeats_the_arch_one_stem_further_on() {
        let font = sample_font();
        let (b, width, shapes) = made(&font, "m");
        assert_eq!((b.min_x, b.max_x, width, shapes), (75.0, 890.0, 965.0, 1));
        assert_eq!(b.max_y, font.masters[0].metrics.x_height);
    }

    #[test]
    fn m_has_no_spike_where_the_arches_meet() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        let xh = font.masters[0].metrics.x_height;
        // A round arch that leaves the left stem below the x-height.
        let mut b = BezPath::new();
        b.move_to((75.0, 0.0));
        b.line_to((160.0, 0.0));
        b.line_to((160.0, 350.0));
        b.curve_to((190.0, 400.0), (240.0, 420.0), (300.0, 420.0));
        b.curve_to((380.0, 420.0), (440.0, 390.0), (440.0, 320.0));
        b.line_to((440.0, 0.0));
        b.line_to((525.0, 0.0));
        b.line_to((525.0, 320.0));
        b.curve_to((525.0, 440.0), (430.0, xh), (320.0, xh));
        b.curve_to((250.0, xh), (190.0, 480.0), (160.0, 450.0));
        b.line_to((160.0, xh));
        b.line_to((75.0, xh));
        b.close_path();
        font.glyph_mut("n").unwrap().layers[0].shapes =
            vec![Shape::Path(from_bez(&b, true).unwrap())];
        let m = layer(&font, "m", &id).unwrap();
        assert_eq!(m.shapes.len(), 1);
        let ink = to_bez(match &m.shapes[0] {
            Shape::Path(p) => p,
            _ => panic!("a path"),
        })
        .unwrap();
        // Just right of the middle stem, nothing reaches above the second arch.
        assert!(top_piece(&ink, 525.5).unwrap().1 < 455.0);
    }

    #[test]
    fn u_is_n_turned_round() {
        let font = sample_font();
        let (b, width, shapes) = made(&font, "u");
        assert_eq!((b.min_x, b.max_x, b.min_y), (75.0, 525.0, 0.0));
        assert_eq!((width, shapes), (600.0, 1));
        // Turning it twice gives n back.
        let mut again = font.clone();
        let u = layer(&font, "u", &font.masters[0].id).unwrap();
        again.glyph_mut("n").unwrap().layers[0].shapes = u.shapes;
        let (back, n) = (
            made(&again, "u").0,
            font.glyph("n").unwrap().layer("m01").unwrap(),
        );
        assert_eq!(back, bounds(&font, n).unwrap());
    }

    #[test]
    fn r_is_cut_partway_along_the_arch() {
        let font = sample_font();
        let (b, width, shapes) = made(&font, "r");
        // 70% of the way from the left stem to the right one, then half of n's right space.
        assert_eq!((b.min_x, b.max_x, width, shapes), (75.0, 356.0, 394.0, 1));
    }

    #[test]
    fn make_draws_every_master_and_adds_missing_glyphs() {
        let mut font = sample_font();
        let mut bold = font.masters[0].clone();
        bold.id = "m02".into();
        bold.name = "Bold".into();
        font.masters.push(bold);
        for g in &mut font.glyphs {
            let mut copy = g.layers[0].clone();
            copy.master_id = "m02".into();
            g.layers.push(copy);
        }
        font.glyphs.retain(|g| g.name != "h");
        let names: Vec<String> = LETTERS.iter().map(|s| s.to_string()).collect();
        let next = make(&font, &names).unwrap();
        next.validate().unwrap();
        for letter in LETTERS {
            let g = next.glyph(letter).unwrap();
            assert!(["m01", "m02"]
                .iter()
                .all(|m| !g.layer(m).unwrap().shapes.is_empty()));
        }
        assert_eq!(next.glyph("h").unwrap().unicodes, vec![Codepoint(0x68)]);
    }

    #[test]
    fn refuses_without_a_usable_n() {
        let mut font = sample_font();
        let id = font.masters[0].id.clone();
        font.glyph_mut("n").unwrap().layers[0].shapes.truncate(1);
        assert!(layer(&font, "h", &id)
            .unwrap_err()
            .starts_with("Draw n first"));
        font.glyph_mut("n").unwrap().layers[0].shapes =
            vec![Shape::component("l", [1.0, 0.0, 0.0, 1.0, 0.0, 0.0])];
        assert!(layer(&font, "h", &id).unwrap_err().contains("components"));
    }

    #[test]
    fn widening_n_keeps_its_stems_and_sidebearings() {
        let font = sample_font();
        let id = font.masters[0].id.clone();
        let next = widen(&font, &id, 660.0).unwrap();
        let l = next.glyph("n").unwrap().layer(&id).unwrap();
        let b = bounds(&next, l).unwrap();
        assert_eq!((b.min_x, b.max_x, l.width), (75.0, 585.0, 660.0));
        assert!(widen(&font, &id, 100.0).is_err());
    }

    /// The sample with its n leant by 12 degrees.
    fn italic_font() -> Font {
        let mut font = sample_font();
        font.masters[0].metrics.italic_angle = 12.0;
        let tan = 12f64.to_radians().tan();
        for shape in &mut font.glyph_mut("n").unwrap().layers[0].shapes {
            if let Shape::Path(p) = shape {
                *p = sheared(p, tan);
                for node in &mut p.nodes {
                    node.x = node.x.round();
                }
            }
        }
        font
    }

    #[test]
    fn italic_u_and_r_are_spaced_along_the_slant() {
        let font = italic_font();
        let id = font.masters[0].id.clone();
        let spacing = |l: &Layer| crate::geometry::sidebearings(&font, l).unwrap();
        let n = spacing(font.glyph("n").unwrap().layer(&id).unwrap());
        // u swaps n's two sides; r keeps the left and takes half the right.
        let u = spacing(&layer(&font, "u", &id).unwrap());
        assert!(
            (u.0 - n.1).abs() < 2.0 && (u.1 - n.0).abs() < 2.0,
            "{n:?} {u:?}"
        );
        let r = spacing(&layer(&font, "r", &id).unwrap());
        assert!(
            (r.0 - n.0).abs() < 2.0 && (r.1 - n.1 / 2.0).abs() < 2.0,
            "{n:?} {r:?}"
        );
    }

    #[test]
    fn making_again_removes_layers_that_no_longer_match() {
        let h = ["h".to_string()];
        let mut font = make(&sample_font(), &h).unwrap();
        let glyph = font.glyph_mut("h").unwrap();
        let mut brace = glyph.layers[0].clone();
        brace.id = Some("m01~1".into());
        brace.location = Some([("wght".to_string(), 500.0)].into());
        let mut backup = glyph.layers[0].clone();
        backup.id = Some("m01~2".into());
        backup.backup = Some("First try".into());
        glyph.layers.extend([brace, backup]);
        assert!(has_extra_layers(glyph));
        let next = make(&font, &h).unwrap();
        let ids: Vec<_> = next
            .glyph("h")
            .unwrap()
            .layers
            .iter()
            .map(|l| l.id.clone())
            .collect();
        assert_eq!(ids, [None, Some("m01~2".to_string())]);
    }

    #[test]
    fn letters_are_found_by_their_character() {
        let mut font = sample_font();
        font.glyph_mut("h").unwrap().name = "uni0068".into();
        font.glyph_mut("n").unwrap().name = "uni006E".into();
        let count = font.glyphs.len();
        let next = make(&font, &["h".to_string()]).unwrap();
        assert_eq!(next.glyphs.len(), count);
        assert!(!next.glyph("uni0068").unwrap().layers[0].shapes.is_empty());
        let id = font.masters[0].id.clone();
        assert!(widen(&font, &id, 660.0).is_ok());
    }
}
