//! Metrics keys: sidebearings and widths that follow other glyphs.
//!
//! A key starts with `=` and names a glyph, optionally with arithmetic:
//!
//! | Key       | Left sidebearing           | Right sidebearing          | Width        |
//! |-----------|----------------------------|----------------------------|--------------|
//! | `=n`      | `n`'s left sidebearing     | `n`'s right sidebearing    | `n`'s width  |
//! | `=\|n`    | `n`'s right sidebearing    | `n`'s left sidebearing     | —            |
//! | `=n+10`   | plus 10 (also `-`, `*`, `/`) |                          |              |
//! | `=40`     | exactly 40                 |                            |              |
//! | `=+20`    | the automatic value + 20 on a composite placed by its anchors (Handbook 8.1.4); elsewhere exactly 20 | | |
//! | `=\|`     | the glyph's own opposite side, which centres it | | |
//! | `=n@200`  | measured 200 units above the baseline instead of at the outline's edge | | |
//! | `==n`     | a local key: it is kept for one master only (see [`is_local`]) | | |
//!
//! Keys are stored per layer and applied with [`apply_layer`] or, for a whole font
//! (for example before export), [`apply_all`].

use crate::edit::{with_metric, MetricEdit};
use crate::geometry::sidebearings;
use crate::model::{Font, Layer};

/// Which metric a key sets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Side {
    Left,
    Right,
    Width,
}

#[derive(Debug, Clone, PartialEq)]
enum Source {
    /// Same side of another glyph (`=n`).
    Same(String),
    /// Opposite side of another glyph (`=|n`).
    Opposite(String),
    Value(f64),
    /// `=+n` / `=-n`: an offset to the metrics a composite takes from its first
    /// component (Handbook 8.1.4). On other layers it is the plain value, as before.
    Auto(f64),
    /// `=|` alone: the opposite side of the glyph itself.
    Mirror,
}

#[derive(Debug, Clone, PartialEq)]
struct Key {
    source: Source,
    op: Option<(char, f64)>,
    /// `@200`: where above the baseline a sidebearing is measured.
    at: Option<f64>,
}

/// Whether `key` is a local key (`==n`), which belongs to one master.
pub fn is_local(key: &str) -> bool {
    key.trim().starts_with("==")
}

fn parse(key: &str) -> Result<Key, String> {
    let body = key
        .trim()
        .strip_prefix('=')
        .ok_or_else(|| format!("\"{key}\": a metrics key starts with \"=\", like =n or =|H"))?;
    // A second `=` makes the key local; it reads the same.
    let body = body.strip_prefix('=').unwrap_or(body).trim();
    // `@200` at the end: the height a sidebearing is measured at.
    let (body, at) = match body.rsplit_once('@') {
        Some((head, height)) => match height.trim().parse::<f64>() {
            Ok(h) if h.is_finite() => (head.trim_end(), Some(h)),
            // Not a height: an @ inside a glyph name.
            _ => (body, None),
        },
        None => (body, None),
    };
    // Split off a trailing arithmetic operation: the last + - * / followed by a number.
    let mut op = None;
    let mut name = body;
    if let Some(i) = body.rfind(['+', '-', '*', '/']).filter(|&i| i > 0) {
        if let Ok(v) = body[i + 1..].trim().parse::<f64>() {
            op = Some((body.as_bytes()[i] as char, v));
            name = body[..i].trim();
        }
    }
    if op.is_none() {
        if let Some(sign) = body.chars().next().filter(|c| *c == '+' || *c == '-') {
            if let Ok(v) = body[1..].trim().parse::<f64>() {
                let v = if sign == '-' { -v } else { v };
                return Ok(Key {
                    source: Source::Auto(v),
                    op: None,
                    at,
                });
            }
        }
    }
    if name.is_empty() {
        return Err(format!("\"{key}\" doesn't name a glyph"));
    }
    if name == "|" && op.is_some() {
        return Err(format!("\"{key}\": =| stands alone"));
    }
    if let Ok(v) = name.parse::<f64>() {
        if op.is_none() {
            return Ok(Key {
                source: Source::Value(v),
                op: None,
                at,
            });
        }
    }
    let source = match name.strip_prefix('|') {
        Some(n) if !n.trim().is_empty() => Source::Opposite(n.trim().to_string()),
        Some(_) => Source::Mirror,
        None => Source::Same(name.to_string()),
    };
    Ok(Key { source, op, at })
}

/// Whether `key` follows one of the named glyphs (`=n`, `=|n+10`, `==n@200`).
pub fn follows_any(key: &str, names: &std::collections::HashSet<&str>) -> bool {
    match parse(key).map(|k| k.source) {
        Ok(Source::Same(n) | Source::Opposite(n)) => names.contains(n.as_str()),
        _ => false,
    }
}

/// Checks that `key` is a well-formed metrics key.
pub fn validate(key: &str) -> Result<(), String> {
    parse(key).map(|_| ())
}

/// The offset of an `=+n` / `=-n` key, if `key` is one.
pub fn auto_offset(key: &str) -> Option<f64> {
    match parse(key).ok()?.source {
        Source::Auto(v) => Some(v),
        _ => None,
    }
}

/// The `=+n` / `=-n` key for an offset (`None` for no offset).
pub fn auto_key(offset: f64) -> Option<String> {
    let v = (offset * 100.0).round() / 100.0;
    if v == 0.0 {
        return None;
    }
    let n = v.abs();
    let text = if n.fract() == 0.0 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    };
    Some(format!("={}{text}", if v < 0.0 { '-' } else { '+' }))
}

/// Rewrites the glyph a metrics key follows when that glyph is renamed, keeping
/// the opposite-side mark and any arithmetic. `None` when the key is a fixed value
/// or follows a glyph that is not being renamed.
pub fn rename_in_key(
    key: &str,
    renames: &std::collections::BTreeMap<String, String>,
) -> Option<String> {
    let parsed = parse(key).ok()?;
    let (name, opposite) = match &parsed.source {
        Source::Same(n) => (n, false),
        Source::Opposite(n) => (n, true),
        Source::Value(_) | Source::Auto(_) | Source::Mirror => return None,
    };
    let new = renames.get(name)?;
    let mut out = String::from("=");
    if opposite {
        out.push('|');
    }
    out.push_str(new);
    if let Some((op, v)) = parsed.op {
        out.push(op);
        if v.fract() == 0.0 && v.abs() < 1e15 {
            out.push_str(&format!("{}", v as i64));
        } else {
            out.push_str(&format!("{v}"));
        }
    }
    if let Some(h) = parsed.at {
        out.push_str(&format!("@{h}"));
    }
    // A local key stays local.
    if is_local(key) {
        out.insert(0, '=');
    }
    Some(out)
}

/// The sides of other glyphs that `side` of a layer depends on: `=n` reads the same
/// side of `n`, `=|n` the opposite one.
fn references(layer: &Layer, side: Side) -> Vec<(String, Side)> {
    let k = &layer.metrics_keys;
    let text = match side {
        Side::Left => &k.left,
        Side::Right => &k.right,
        Side::Width => &k.width,
    };
    let Some(key) = text.as_deref().and_then(|t| parse(t).ok()) else {
        return Vec::new();
    };
    match key.source {
        Source::Same(n) => vec![(n, side)],
        Source::Opposite(n) => {
            let other = match side {
                Side::Left => Side::Right,
                Side::Right => Side::Left,
                Side::Width => Side::Width,
            };
            vec![(n, other)]
        }
        Source::Value(_) | Source::Auto(_) | Source::Mirror => Vec::new(),
    }
}

/// A sidebearing of `layer` measured at `height` above the baseline: the gap between
/// the advance's edge and where a horizontal line at that height first meets ink.
fn sidebearing_at(font: &Font, layer: &Layer, left: bool, height: f64) -> Option<f64> {
    const FAR: f64 = 100_000.0;
    let m = crate::measure::measure(font, layer, (-FAR, height), (FAR, height));
    let xs = m.hits.iter().map(|h| h.x);
    if left {
        xs.reduce(f64::min)
    } else {
        xs.reduce(f64::max).map(|x| layer.width - x)
    }
}

/// The value `key` gives for `side`, looking at the other glyph's layer for the same
/// master (`master_id`); `own` is the layer being set, for `=|`. `None` if the other
/// glyph is empty there.
fn value(
    font: &Font,
    side: Side,
    key: &Key,
    master_id: &str,
    own: &Layer,
) -> Result<Option<f64>, String> {
    let (layer, opposite) = match &key.source {
        Source::Value(v) | Source::Auto(v) => return Ok(Some(*v)),
        Source::Mirror => (own, true),
        Source::Same(n) | Source::Opposite(n) => {
            let g = font
                .glyph(n)
                .ok_or_else(|| format!("there is no glyph \"{n}\""))?;
            let l = g
                .layer(master_id)
                .ok_or_else(|| format!("\"{n}\" has no layer for this master"))?;
            (l, matches!(key.source, Source::Opposite(_)))
        }
    };
    let l = layer;
    let base = match side {
        Side::Width => Some(l.width),
        Side::Left | Side::Right => {
            let want_left = (side == Side::Left) != opposite;
            match key.at {
                Some(h) => sidebearing_at(font, l, want_left, h),
                None => sidebearings(font, l).map(|(lsb, rsb)| if want_left { lsb } else { rsb }),
            }
        }
    };
    Ok(base.map(|v| match key.op {
        Some(('+', n)) => v + n,
        Some(('-', n)) => v - n,
        Some(('*', n)) => v * n,
        Some(('/', n)) if n != 0.0 => v / n,
        _ => v,
    }))
}

/// Applies the metrics keys of one layer (found by `key`) using the font as it is.
/// Returns the updated layer, or `None` if nothing changes.
pub fn apply_layer(font: &Font, glyph: &str, key: &str) -> Result<Option<Layer>, String> {
    apply_layer_sides(font, glyph, key, &[Side::Width, Side::Left, Side::Right])
}

/// Like [`apply_layer`], for some sides only.
fn apply_layer_sides(
    font: &Font,
    glyph: &str,
    key: &str,
    sides: &[Side],
) -> Result<Option<Layer>, String> {
    let layer = font
        .glyph(glyph)
        .and_then(|g| g.layer(key))
        .ok_or_else(|| format!("\"{glyph}\" has no layer \"{key}\""))?;
    let keys = layer.metrics_keys.clone();
    // A linked master takes its spacing from its source, not from keys (SMO-500).
    if keys.is_empty() || crate::linkmetrics::is_linked(font, &layer.master_id) {
        return Ok(None);
    }
    let mut f = font.clone();
    for (side, k) in [
        (Side::Width, &keys.width),
        (Side::Left, &keys.left),
        (Side::Right, &keys.right),
    ] {
        let Some(k) = k else { continue };
        if !sides.contains(&side) {
            continue;
        }
        let parsed = parse(k).map_err(|e| format!("{glyph}: {e}"))?;
        // An offset on a composite that takes its metrics from its first component is
        // applied by the alignment, not here.
        if matches!(parsed.source, Source::Auto(_))
            && crate::anchors::auto_metrics_base(layer).is_some()
        {
            continue;
        }
        let current = f
            .glyph(glyph)
            .and_then(|g| g.layer(key))
            .expect("layer exists");
        let Some(v) = value(&f, side, &parsed, &layer.master_id, current)
            .map_err(|e| format!("{glyph}: {k}: {e}"))?
        else {
            continue;
        };
        // Sidebearings can't be set on an empty layer; widths can.
        if side != Side::Width && sidebearings(&f, current).is_none() {
            continue;
        }
        let edit = match side {
            Side::Left => MetricEdit::Lsb(v),
            Side::Right => MetricEdit::Rsb(v),
            Side::Width => MetricEdit::Width(v),
        };
        let next = with_metric(&f, glyph, key, edit).map_err(|e| format!("{glyph}: {e}"))?;
        *f.glyph_mut(glyph)
            .and_then(|g| g.layer_mut(key))
            .expect("layer exists") = next;
    }
    let out = f
        .glyph(glyph)
        .and_then(|g| g.layer(key))
        .expect("layer exists")
        .clone();
    Ok((&out != layer).then_some(out))
}

/// The sides ("lsb", "rsb", "width") of a layer whose metrics key gives a different
/// value than the layer has now (Handbook 8.1.3 shows them in red). A key that can't
/// be read or whose glyph is missing counts as in sync, since there's nothing to update.
pub fn out_of_sync(font: &Font, glyph: &str, key: &str) -> Vec<&'static str> {
    let Some(layer) = font.glyph(glyph).and_then(|g| g.layer(key)) else {
        return Vec::new();
    };
    if layer.metrics_keys.is_empty() {
        return Vec::new();
    }
    let keys = &layer.metrics_keys;
    let mut out = Vec::new();
    // Each side on its own: setting the left side also moves the width.
    for (side, name, set) in [
        (Side::Width, "width", keys.width.is_some()),
        (Side::Left, "lsb", keys.left.is_some()),
        (Side::Right, "rsb", keys.right.is_some()),
    ] {
        if !set {
            continue;
        }
        let Ok(Some(next)) = apply_layer_sides(font, glyph, key, &[side]) else {
            continue;
        };
        let differs = match side {
            Side::Width => (next.width - layer.width).abs() >= 0.5,
            Side::Left | Side::Right => {
                match (sidebearings(font, &next), sidebearings(font, layer)) {
                    (Some(a), Some(b)) => {
                        let (a, b) = if side == Side::Left {
                            (a.0, b.0)
                        } else {
                            (a.1, b.1)
                        };
                        (a - b).abs() >= 0.5
                    }
                    _ => false,
                }
            }
        };
        if differs {
            out.push(name);
        }
    }
    out
}

/// Applies every metrics key in the font, glyphs that others depend on first.
/// Returns the updated font and the problems found (missing glyphs, loops, bad keys);
/// keys with problems are skipped.
pub fn apply_all(font: &Font) -> (Font, Vec<String>) {
    apply_some(font, None)
}

/// Like [`apply_all`] but only the glyphs in `only` are updated (`None` means all).
/// Referenced glyphs are still visited first so a key reads up-to-date values, but
/// their own keys are left alone when they are outside the selection.
pub fn apply_some(font: &Font, only: Option<&[String]>) -> (Font, Vec<String>) {
    let mut f = font.clone();
    let mut problems = Vec::new();
    // Glyphs with keys, ordered so that references come before the glyphs using them.
    // Locked glyphs keep their metrics as they are.
    let in_scope = |name: &str| only.is_none_or(|o| o.iter().any(|n| n == name));
    let with_keys: Vec<String> = font
        .glyphs
        .iter()
        .filter(|g| {
            !g.locked && in_scope(&g.name) && g.layers.iter().any(|l| !l.metrics_keys.is_empty())
        })
        .map(|g| g.name.clone())
        .collect();
    // Each side is its own step: a glyph may follow another on the left while that
    // one follows it on the right. Within a glyph the width comes first, then the
    // left side, then the right side (setting the width moves the right side).
    type Step = (String, Side);
    let mut order: Vec<Step> = Vec::new();
    let mut state = std::collections::HashMap::<Step, u8>::new(); // 1 visiting, 2 done
    fn visit(
        font: &Font,
        step: Step,
        state: &mut std::collections::HashMap<Step, u8>,
        order: &mut Vec<Step>,
        problems: &mut Vec<String>,
    ) {
        match state.get(&step) {
            Some(2) => return,
            Some(1) => {
                problems.push(format!("{}: its metrics keys go round in a loop", step.0));
                return;
            }
            _ => {}
        }
        state.insert(step.clone(), 1);
        if let Some(g) = font.glyph(&step.0) {
            let mut deps: Vec<Step> = g
                .layers
                .iter()
                .flat_map(|l| references(l, step.1))
                .collect();
            match step.1 {
                Side::Width => {}
                Side::Left => deps.push((step.0.clone(), Side::Width)),
                Side::Right => {
                    deps.push((step.0.clone(), Side::Width));
                    deps.push((step.0.clone(), Side::Left));
                }
            }
            deps.sort_by(|a, b| (&a.0, a.1 as u8).cmp(&(&b.0, b.1 as u8)));
            deps.dedup();
            for d in deps {
                if d != step {
                    visit(font, d, state, order, problems);
                }
            }
        }
        state.insert(step.clone(), 2);
        order.push(step);
    }
    for n in &with_keys {
        for side in [Side::Width, Side::Left, Side::Right] {
            visit(
                font,
                (n.clone(), side),
                &mut state,
                &mut order,
                &mut problems,
            );
        }
    }
    for (name, side) in order.iter().filter(|(n, _)| with_keys.contains(n)) {
        let keys: Vec<String> = f
            .glyph(name)
            .map(|g| g.layers.iter().map(|l| l.key().to_string()).collect())
            .unwrap_or_default();
        for key in keys {
            match apply_layer_sides(&f, name, &key, &[*side]) {
                Ok(Some(l)) => {
                    let before = std::mem::replace(
                        f.glyph_mut(name)
                            .and_then(|g| g.layer_mut(&key))
                            .expect("layer"),
                        l,
                    );
                    crate::linkmetrics::follow_shift(&mut f, name, &key, &before);
                }
                Ok(None) => {}
                Err(e) => problems.push(e),
            }
        }
    }
    // Composites placed by their first component take its metrics (Handbook 8.1.4),
    // after the keys have set the base glyphs.
    let f = crate::anchors::sync_auto_metrics(&f, only);
    let mut seen = std::collections::HashSet::new();
    problems.retain(|p| seen.insert(p.clone()));
    (f, problems)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    /// Handbook 8.1.4: `=+n` / `=-n` read as offsets; elsewhere they still set the
    /// value itself, as they did before offsets existed.
    #[test]
    fn offset_keys_parse_and_fall_back_to_plain_values() {
        assert_eq!(parse("=+20").unwrap().source, Source::Auto(20.0));
        assert_eq!(parse("=- 7.5").unwrap().source, Source::Auto(-7.5));
        assert_eq!(auto_offset("=+20"), Some(20.0));
        assert_eq!(auto_offset("=n+20"), None);
        assert_eq!(auto_key(0.0), None);
        assert_eq!(auto_key(12.0).as_deref(), Some("=+12"));
        assert_eq!(auto_key(-0.5).as_deref(), Some("=-0.5"));
        // On a glyph with its own outline, =+30 still sets the sidebearing to 30.
        let mut f = sample_font();
        f.glyph_mut("H").unwrap().layers[0].metrics_keys.right = Some("=+30".into());
        let (f, problems) = apply_all(&f);
        assert!(problems.is_empty());
        let l = f.glyph("H").unwrap().layer("m01").unwrap();
        assert_eq!(sidebearings(&f, l).unwrap().1, 30.0);
        assert_eq!(rename_in_key("=+30", &Default::default()), None);
    }

    #[test]
    fn parses_keys() {
        assert_eq!(parse("=n").unwrap().source, Source::Same("n".into()));
        assert_eq!(parse("=|H").unwrap().source, Source::Opposite("H".into()));
        let k = parse("=o+10").unwrap();
        assert_eq!(
            (k.source, k.op),
            (Source::Same("o".into()), Some(('+', 10.0)))
        );
        assert_eq!(parse("= 40").unwrap().source, Source::Value(40.0));
        assert_eq!(parse("=a.sc*1.5").unwrap().op, Some(('*', 1.5)));
        assert!(parse("n").is_err());
        assert!(parse("=").is_err());
        assert_eq!(parse("=|").unwrap().source, Source::Mirror);
        assert!(parse("=|+10").is_err());
    }

    #[test]
    fn renames_the_glyph_a_key_follows() {
        let mut m = std::collections::BTreeMap::new();
        m.insert("H".to_string(), "Hh".to_string());
        assert_eq!(rename_in_key("=H", &m).as_deref(), Some("=Hh"));
        assert_eq!(rename_in_key("=|H+10", &m).as_deref(), Some("=|Hh+10"));
        assert_eq!(rename_in_key("=H*1.5", &m).as_deref(), Some("=Hh*1.5"));
        // Fixed values and unrelated glyphs are left alone.
        assert_eq!(rename_in_key("=40", &m), None);
        assert_eq!(rename_in_key("=o", &m), None);
    }

    #[test]
    fn local_and_offset_keys_parse() {
        assert!(is_local("==m") && !is_local("=m"));
        assert_eq!(parse("==m+5").unwrap().source, Source::Same("m".into()));
        let k = parse("=A@200").unwrap();
        assert_eq!((k.source, k.at), (Source::Same("A".into()), Some(200.0)));
        let k = parse("=|A+10@-20").unwrap();
        assert_eq!((k.op, k.at), (Some(('+', 10.0)), Some(-20.0)));
        // An @ that isn't followed by a height belongs to the glyph name.
        assert_eq!(parse("=A@x").unwrap().source, Source::Same("A@x".into()));
        let mut m = std::collections::BTreeMap::new();
        m.insert("A".to_string(), "Aa".to_string());
        assert_eq!(rename_in_key("==A@200", &m).as_deref(), Some("==Aa@200"));
    }

    /// A triangle's edge leans, so its sidebearing depends on the height it's read at.
    fn triangle(f: &mut Font, name: &str) {
        use crate::model::{Node, NodeKind, Path, Shape};
        let l = &mut f.glyph_mut(name).unwrap().layers[0];
        l.width = 500.0;
        l.shapes = vec![Shape::Path(Path {
            name: String::new(),
            locked: false,
            stroke: None,
            mask: false,
            closed: true,
            nodes: vec![
                Node::new(50.0, 0.0, NodeKind::Line),
                Node::new(450.0, 0.0, NodeKind::Line),
                Node::new(250.0, 400.0, NodeKind::Line),
            ],
        })];
    }

    #[test]
    fn keys_measure_at_a_height_and_centre_on_themselves() {
        let mut f = sample_font();
        triangle(&mut f, "I");
        // At 200 the left edge has moved in to x = 150; the right edge to 350.
        f.glyph_mut("H").unwrap().layers[0].metrics_keys.left = Some("=I@200".into());
        f.glyph_mut("H").unwrap().layers[0].metrics_keys.right = Some("=|I@200".into());
        let (f, problems) = apply_all(&f);
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!(sb(&f, "H"), (150.0, 150.0));
        // =| alone centres a glyph: its left side takes its right side's value.
        let mut g = sample_font();
        let (l, r) = sb(&g, "H");
        assert_ne!(l, r + 20.0);
        let layer = &mut g.glyph_mut("H").unwrap().layers[0];
        layer.metrics_keys.left = Some("=|".into());
        layer.width += 20.0;
        let (g, problems) = apply_all(&g);
        assert!(problems.is_empty(), "{problems:?}");
        let (l, r) = sb(&g, "H");
        assert_eq!(l, r);
    }

    #[test]
    fn stale_keys_are_found() {
        let mut f = sample_font();
        assert!(out_of_sync(&f, "H", "m01").is_empty());
        f.glyph_mut("H").unwrap().layers[0].metrics_keys.left = Some("=40".into());
        assert_eq!(out_of_sync(&f, "H", "m01"), ["lsb"]);
        let (f, _) = apply_all(&f);
        assert!(out_of_sync(&f, "H", "m01").is_empty());
    }

    fn sb(f: &Font, g: &str) -> (f64, f64) {
        sidebearings(f, f.glyph(g).unwrap().layer("m01").unwrap()).unwrap()
    }

    #[test]
    fn applies_keys_in_dependency_order() {
        let mut f = sample_font();
        let (h_l, h_r) = sb(&f, "H");
        let o_r = sb(&f, "o").1;
        // n follows H on the left and o (+5) on the right; l follows n on both sides.
        let set = |f: &mut Font, g: &str, l: Option<&str>, r: Option<&str>| {
            let k = &mut f
                .glyph_mut(g)
                .unwrap()
                .layer_mut("m01")
                .unwrap()
                .metrics_keys;
            k.left = l.map(String::from);
            k.right = r.map(String::from);
        };
        set(&mut f, "l", Some("=n"), Some("=n"));
        set(&mut f, "n", Some("=H"), Some("=o+5"));
        let (f2, problems) = apply_all(&f);
        assert!(problems.is_empty(), "{problems:?}");
        let (n_l, n_r) = sb(&f2, "n");
        assert!((n_l - h_l).abs() < 1e-9);
        assert!((n_r - (o_r + 5.0)).abs() < 1e-9);
        let (m_l, m_r) = sb(&f2, "l");
        assert!(
            (m_l - n_l).abs() < 1e-9 && (m_r - n_r).abs() < 1e-9,
            "l used n's new values"
        );
        // Opposite side, and fixed values.
        set(&mut f, "n", Some("=|H"), Some("=40"));
        set(&mut f, "l", None, None);
        let (f3, _) = apply_all(&f);
        let (n_l, n_r) = sb(&f3, "n");
        assert!((n_l - h_r).abs() < 1e-9 && (n_r - 40.0).abs() < 1e-9);
    }

    #[test]
    fn applies_only_the_selection() {
        let mut f = sample_font();
        f.glyph_mut("n").unwrap().layers[0].metrics_keys.left = Some("=H".into());
        f.glyph_mut("l").unwrap().layers[0].metrics_keys.left = Some("=n".into());
        let n_before = sb(&f, "n");
        let (f2, problems) = apply_some(&f, Some(&["l".into()]));
        assert!(problems.is_empty(), "{problems:?}");
        // n is outside the selection, so its own key is not applied.
        assert_eq!(sb(&f2, "n"), n_before);
        assert!((sb(&f2, "l").0 - n_before.0).abs() < 1e-9);
    }

    #[test]
    fn reports_missing_glyphs_and_loops() {
        let mut f = sample_font();
        f.glyph_mut("n").unwrap().layers[0].metrics_keys.left = Some("=nothere".into());
        f.glyph_mut("a").unwrap().layers[0].metrics_keys.left = Some("=b".into());
        f.glyph_mut("b").unwrap().layers[0].metrics_keys.left = Some("=a".into());
        let (_, problems) = apply_all(&f);
        assert!(
            problems.iter().any(|p| p.contains("nothere")),
            "{problems:?}"
        );
        assert!(problems.iter().any(|p| p.contains("loop")), "{problems:?}");
    }

    #[test]
    fn following_each_other_on_different_sides_is_not_a_loop() {
        let mut f = sample_font();
        let (o_l, _) = sb(&f, "o");
        let (_, h_r) = sb(&f, "H");
        // n's left follows o; o's right follows n, whose right follows H.
        f.glyph_mut("n").unwrap().layers[0].metrics_keys.left = Some("=o".into());
        f.glyph_mut("n").unwrap().layers[0].metrics_keys.right = Some("=H".into());
        f.glyph_mut("o").unwrap().layers[0].metrics_keys.right = Some("=n".into());
        let (f2, problems) = apply_all(&f);
        assert!(problems.is_empty(), "{problems:?}");
        assert!((sb(&f2, "n").0 - o_l).abs() < 1e-9);
        assert!((sb(&f2, "n").1 - h_r).abs() < 1e-9);
        assert!((sb(&f2, "o").1 - h_r).abs() < 1e-9);
    }
}
