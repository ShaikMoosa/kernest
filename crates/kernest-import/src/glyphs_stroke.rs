//! Stroked paths as `.glyphs` files hold them: path attributes (`attr`) for the
//! stroke itself and `penPoints` in a node's userData for the pen points on the
//! segment that ends at that node (`t` runs from its start, 1 being the node).

use std::fmt::Write as _;

use glyphs_reader::Plist;
use kernest_core::stroke::{PathStroke, PenPoint, StrokeCap, StrokeJoin};

use crate::glyphs_write::num;

/// `lineCapStart` / `lineCapEnd` numbers, in order. 0 to 3 are in the file format
/// description; 4 to 6 are the axis-aligned caps.
const CAPS: [StrokeCap; 7] = [
    StrokeCap::Butt,
    StrokeCap::Round,
    StrokeCap::Square,
    StrokeCap::RoundInset,
    StrokeCap::Align,
    StrokeCap::AlignX,
    StrokeCap::AlignY,
];

/// `lineJoin` numbers, in order.
const JOINS: [StrokeJoin; 3] = [StrokeJoin::Miter, StrokeJoin::Round, StrokeJoin::Bevel];

fn number(p: &Plist) -> Option<f64> {
    p.as_f64()
        .or_else(|| p.as_i64().map(|v| v as f64))
        .or_else(|| p.as_str()?.trim().parse().ok())
        .filter(|v| v.is_finite())
}

fn size(p: Option<&Plist>) -> Option<f64> {
    p.and_then(number).filter(|v| *v > 0.0 && *v <= 10_000.0)
}

/// Glyphs' `strokePos` (0 outside, 0.5 centred, 1 inside) as Kernest's position.
fn position_in(v: f64) -> f64 {
    ((v - 0.5) * 200.0).clamp(-100.0, 100.0)
}

fn position_out(v: f64) -> String {
    num(0.5 + v / 200.0)
}

/// A node as the file has it: whether it is on the curve, and its userData. Glyphs 3
/// writes `(x,y,type,{…})`, Glyphs 2 `"x y TYPE {…}"`.
fn node(n: &Plist) -> Option<(bool, Option<Plist>)> {
    if let Some(a) = n.as_array() {
        let kind = a.get(2)?.as_str()?;
        return Some((kind != "o", a.get(3).cloned()));
    }
    let text = n.as_str()?;
    let data = text.find('{').and_then(|i| Plist::parse(&text[i..]).ok());
    let kind = text.split_whitespace().nth(2)?;
    Some((kind != "OFFCURVE", data))
}

fn pen_points(path: &Plist) -> Vec<PenPoint> {
    let Some(nodes) = path.get("nodes").and_then(|n| n.as_array()) else {
        return Vec::new();
    };
    let closed = path.get("closed").and_then(|c| c.as_i64()).unwrap_or(1) != 0;
    let on: Vec<Option<Plist>> = nodes
        .iter()
        .filter_map(node)
        .filter(|(on, _)| *on)
        .map(|(_, data)| data)
        .collect();
    let mut out = Vec::new();
    for (k, data) in on.iter().enumerate() {
        let list = data
            .as_ref()
            .and_then(|d| d.get("penPoints"))
            .and_then(|p| p.as_array())
            .unwrap_or(&[]);
        for d in list {
            let value = |key: &str| d.get(key).and_then(number);
            let t = value("t").unwrap_or(1.0).clamp(0.0, 1.0);
            let at = if t >= 1.0 {
                k as f64
            } else if k > 0 {
                (k - 1) as f64 + t
            } else if closed {
                (on.len() - 1) as f64 + t
            } else {
                0.0
            };
            // Neutral values are left out, so straight segments stay straight.
            let turned = |key: &str| value(key).filter(|v| *v != 0.0);
            let progression = |key: &str| turned(key).map(|v| v.clamp(-1.0, 2.0));
            out.push(PenPoint {
                at,
                width: size(d.get("width")),
                height: size(d.get("height")),
                angle: turned("angle"),
                position: value("position")
                    .or_else(|| value("strokePos"))
                    .map(position_in),
                progression_in: progression("progIn"),
                progression_out: progression("progOut"),
            });
        }
    }
    out.sort_by(|a, b| a.at.total_cmp(&b.at));
    out.dedup_by(|a, b| (a.at - b.at).abs() < 1e-6);
    out
}

/// The stroke of a path as the file writes it; `None` for a filled path. A stroke
/// width given as an expression can't be read.
pub(crate) fn read(path: &Plist) -> Option<PathStroke> {
    let attr = path.get("attr")?;
    let width = size(attr.get("strokeWidth"))?;
    let value = |key: &str| attr.get(key).and_then(number);
    let cap = |key: &str| {
        value(key)
            .and_then(|v| CAPS.get(v as usize).copied())
            .unwrap_or_default()
    };
    Some(PathStroke {
        width,
        height: size(attr.get("strokeHeight")),
        position: value("strokePos").map_or(0.0, position_in),
        join: value("lineJoin")
            .and_then(|v| JOINS.get(v as usize).copied())
            .unwrap_or(StrokeJoin::Miter),
        start_cap: cap("lineCapStart"),
        end_cap: cap("lineCapEnd"),
        fill: value("fill").is_some_and(|v| v != 0.0),
        points: pen_points(path),
        ..Default::default()
    })
}

/// The `attr` lines of a stroke.
pub(crate) fn attributes(s: &PathStroke) -> Vec<String> {
    let mut out = Vec::new();
    if s.fill {
        out.push("fill = 1;".to_string());
    }
    for (key, cap) in [("lineCapEnd", s.end_cap), ("lineCapStart", s.start_cap)] {
        match CAPS.iter().position(|c| *c == cap) {
            Some(0) | None => {}
            Some(n) => out.push(format!("{key} = {n};")),
        }
    }
    if let Some(n) = JOINS.iter().position(|j| *j == s.join) {
        out.push(format!("lineJoin = {n};"));
    }
    if let Some(h) = s.height {
        out.push(format!("strokeHeight = {};", num(h)));
    }
    if s.position != 0.0 {
        out.push(format!("strokePos = {};", position_out(s.position)));
    }
    out.push(format!("strokeWidth = {};", num(s.width)));
    out
}

/// The userData of each on-curve node (of `nodes`) that carries pen points, as
/// the node's fourth value.
pub(crate) fn node_data(s: &PathStroke, nodes: usize, closed: bool) -> Vec<Option<String>> {
    let mut lists: Vec<String> = vec![String::new(); nodes];
    for q in s.pen_points(nodes) {
        if nodes == 0 {
            break;
        }
        // The node ending the segment the point is on, and how far along it is.
        let (k, t) = if q.at.fract() == 0.0 {
            (q.at as usize, 1.0)
        } else {
            let next = q.at.floor() as usize + 1;
            (if closed { next % nodes } else { next }, q.at.fract())
        };
        let Some(list) = lists.get_mut(k) else {
            continue;
        };
        list.push_str("{\n");
        let mut put = |key: &str, value: Option<String>| {
            if let Some(v) = value {
                let _ = writeln!(list, "{key} = {v};");
            }
        };
        put("angle", q.angle.map(num));
        put("height", q.height.map(num));
        put("position", q.position.map(position_out));
        put("progIn", q.progression_in.map(num));
        put("progOut", q.progression_out.map(num));
        put("t", Some(num(t)));
        put("width", q.width.map(num));
        list.push_str("},\n");
    }
    lists
        .into_iter()
        .map(|l| {
            (!l.is_empty())
                .then(|| format!("{{\npenPoints = (\n{}\n);\n}}", l.trim_end_matches(",\n")))
        })
        .collect()
}
