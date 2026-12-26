//! S42 · Compare two fonts, or two masters of one font (SMO-64, Handbook 10.11.4). A
//! read-only report of what differs: Font Info fields, master metrics, glyphs (missing
//! on one side, different paths, nodes, outline or advance width), kerning per master
//! and feature code. Pure like the rest of the core: it only reads the fonts and
//! returns rows for the differences, so the desktop shell can show them.
//!
//! Fonts with different units per em are compared at the open font's size: the other
//! font's metrics, widths, outlines and kerning are scaled first, and the report says so.

use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::interpolate::default_master;
use crate::model::{Font, KernDirection, Layer, Shape};

/// One differing Font Info or metrics field, with both values as display strings.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldDiff {
    /// A stable key ("familyName", "ascender", …) the UI turns into a label.
    pub field: String,
    pub current: String,
    pub other: String,
}

/// A master present in one font only, or whose metrics differ. Matched by name.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterDiff {
    pub name: String,
    /// "current" or "other" when the master exists on one side only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub only_in: Option<String>,
    pub metrics: Vec<FieldDiff>,
}

/// A glyph present on one side only, or whose structure, outline or width differs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlyphDiff {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub only_in: Option<String>,
    /// (current, other) path counts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paths: Option<(usize, usize)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nodes: Option<(usize, usize)>,
    /// (current, other) component counts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub components: Option<(usize, usize)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<(f64, f64)>,
    /// Same paths, nodes and components, but points or components sit elsewhere.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub outline: bool,
}

/// A kerning pair whose value differs, or that exists on one side only.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KernDiff {
    /// The master it was found in (the current side's name).
    pub master: String,
    pub direction: KernDirection,
    pub left: String,
    pub right: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other: Option<f64>,
}

/// A block of feature code (a feature, a lookup, or the prefix before them) that
/// differs or exists on one side only, with both versions for showing side by side.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureDiff {
    /// "feature liga", "lookup ALT1", or "prefix" (classes, language systems…).
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub only_in: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other: Option<String>,
}

/// The whole comparison. Empty sections mean "no differences" there.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontComparison {
    pub info: Vec<FieldDiff>,
    pub masters: Vec<MasterDiff>,
    pub glyphs: Vec<GlyphDiff>,
    pub kerning: Vec<KernDiff>,
    pub features: Vec<FeatureDiff>,
    /// Set when the units per em differ: the other side's values were multiplied by
    /// it before comparing (and are reported scaled).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
}

/// Rounds to 0.01: scaled values are reported and compared at that precision.
fn r2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn num(v: f64) -> String {
    format!("{}", r2(v))
}

fn opt(v: &Option<String>) -> String {
    v.clone().unwrap_or_default()
}

fn info_fields(f: &Font) -> Vec<(&'static str, String)> {
    let i = &f.info;
    vec![
        ("familyName", i.family_name.clone()),
        ("unitsPerEm", i.units_per_em.to_string()),
        (
            "version",
            format!("{}.{:03}", i.version_major, i.version_minor),
        ),
        ("designer", opt(&i.designer)),
        ("designerUrl", opt(&i.designer_url)),
        ("manufacturer", opt(&i.manufacturer)),
        ("manufacturerUrl", opt(&i.manufacturer_url)),
        ("copyright", opt(&i.copyright)),
        ("license", opt(&i.license)),
        ("licenseUrl", opt(&i.license_url)),
        ("vendorId", opt(&i.vendor_id)),
        ("description", opt(&i.description)),
        ("trademark", opt(&i.trademark)),
        ("sampleText", opt(&i.sample_text)),
    ]
}

/// A master's metrics as display strings; lengths scaled by `s`, angles not.
fn metric_fields(m: &crate::model::Metrics, s: f64) -> Vec<(&'static str, String)> {
    vec![
        ("ascender", num(m.ascender * s)),
        ("capHeight", num(m.cap_height * s)),
        ("xHeight", num(m.x_height * s)),
        ("descender", num(m.descender * s)),
        ("italicAngle", num(m.italic_angle)),
    ]
}

/// (path count, node count) of a layer's outline; components are not paths.
fn outline_counts(layer: &Layer) -> (usize, usize) {
    let mut paths = 0;
    let mut nodes = 0;
    for s in &layer.shapes {
        if let Shape::Path(p) = s {
            paths += 1;
            nodes += p.nodes.len();
        }
    }
    (paths, nodes)
}

fn component_count(layer: &Layer) -> usize {
    layer
        .shapes
        .iter()
        .filter(|s| matches!(s, Shape::Component { .. }))
        .count()
}

/// Whether two layers with the same structure differ in where their points and
/// components sit (`b` scaled by `s` first), by more than half a unit.
fn outline_moved(a: &Layer, b: &Layer, s: f64) -> bool {
    let close = |x: f64, y: f64| (x - y * s).abs() > 0.5;
    a.shapes
        .iter()
        .zip(&b.shapes)
        .any(|(sa, sb)| match (sa, sb) {
            (Shape::Path(pa), Shape::Path(pb)) => pa
                .nodes
                .iter()
                .zip(&pb.nodes)
                .any(|(na, nb)| na.kind != nb.kind || close(na.x, nb.x) || close(na.y, nb.y)),
            (
                Shape::Component {
                    base: ba,
                    transform: ta,
                    ..
                },
                Shape::Component {
                    base: bb,
                    transform: tb,
                    ..
                },
            ) => {
                ba != bb
                    || (0..4).any(|i| (ta[i] - tb[i]).abs() > 1e-6)
                    || close(ta[4], tb[4])
                    || close(ta[5], tb[5])
            }
            _ => true,
        })
}

/// Compares the glyph layers `a(name)` and `b(name)` of every glyph name on either side.
fn glyph_rows<'a>(
    names: Vec<String>,
    a: impl Fn(&str) -> Option<&'a Layer>,
    b: impl Fn(&str) -> Option<&'a Layer>,
    s: f64,
    outlines: bool,
) -> Vec<GlyphDiff> {
    let mut out = Vec::new();
    for name in names {
        let row = |only_in: &str| GlyphDiff {
            name: name.clone(),
            only_in: Some(only_in.into()),
            paths: None,
            nodes: None,
            components: None,
            width: None,
            outline: false,
        };
        match (a(&name), b(&name)) {
            (Some(c), Some(o)) => {
                let (cp, cn) = outline_counts(c);
                let (op, on) = outline_counts(o);
                let (cc, oc) = (component_count(c), component_count(o));
                let ow = r2(o.width * s);
                let same_structure = cp == op && cn == on && cc == oc;
                let moved = outlines && same_structure && outline_moved(c, o, s);
                if !same_structure || (c.width - ow).abs() > 0.01 || moved {
                    out.push(GlyphDiff {
                        name: name.clone(),
                        only_in: None,
                        paths: Some((cp, op)),
                        nodes: Some((cn, on)),
                        components: Some((cc, oc)),
                        width: Some((c.width, ow)),
                        outline: moved,
                    });
                }
            }
            (Some(_), None) => out.push(row("current")),
            (None, Some(_)) => out.push(row("other")),
            (None, None) => {}
        }
    }
    out
}

fn kerning_map(
    f: &Font,
    direction: KernDirection,
    master: &str,
    s: f64,
) -> BTreeMap<(String, String), f64> {
    f.kerning_in(direction)
        .get(master)
        .map(|pairs| {
            pairs
                .iter()
                .map(|p| ((p.left.clone(), p.right.clone()), r2(p.value * s)))
                .collect()
        })
        .unwrap_or_default()
}

fn kerning_rows(
    master: &str,
    direction: KernDirection,
    ck: BTreeMap<(String, String), f64>,
    ok: BTreeMap<(String, String), f64>,
    out: &mut Vec<KernDiff>,
) {
    let keys: BTreeSet<(String, String)> = ck.keys().chain(ok.keys()).cloned().collect();
    for (left, right) in keys {
        let cv = ck.get(&(left.clone(), right.clone())).copied();
        let ov = ok.get(&(left.clone(), right.clone())).copied();
        let differs = match (cv, ov) {
            (Some(c), Some(o)) => (c - o).abs() > 0.01,
            _ => true,
        };
        if differs {
            out.push(KernDiff {
                master: master.to_string(),
                direction,
                left,
                right,
                current: cv,
                other: ov,
            });
        }
    }
}

/// Feature code split into named blocks: each `feature xxxx { … } xxxx;` and top-level
/// `lookup NAME { … } NAME;`, and everything else as "prefix". Comments are dropped.
pub fn feature_blocks(code: &str) -> BTreeMap<String, String> {
    let mut blocks: BTreeMap<String, String> = BTreeMap::new();
    let mut prefix = String::new();
    let mut current: Option<(String, String)> = None;
    let mut depth = 0i32;
    // `feature liga` with its `{` on the next line: the header waits for it.
    let mut header: Option<(String, String)> = None;
    for raw in code.lines() {
        let line = raw.split('#').next().unwrap_or("").trim_end();
        if line.trim().is_empty() {
            continue;
        }
        if current.is_none() {
            if let Some((name, first)) = header.take() {
                if line.trim_start().starts_with('{') {
                    current = Some((name, first));
                    depth = 0;
                } else {
                    // Not a block after all: the header line is prefix.
                    prefix.push_str(&first);
                }
            }
        }
        if current.is_none() {
            let mut words = line.split_whitespace();
            let kind = words.next().unwrap_or("");
            if kind == "feature" || kind == "lookup" {
                let name = words.next().unwrap_or("").trim_end_matches('{');
                if line.contains('{') {
                    current = Some((format!("{kind} {name}"), String::new()));
                    depth = 0;
                } else if !name.is_empty() && !line.contains(';') {
                    header = Some((format!("{kind} {name}"), format!("{}\n", line.trim())));
                    continue;
                }
            }
        }
        match &mut current {
            Some((_, body)) => {
                body.push_str(line.trim());
                body.push('\n');
                depth += line.matches('{').count() as i32 - line.matches('}').count() as i32;
                if depth <= 0 {
                    let (name, body) = current.take().expect("in a block");
                    // A name used twice (a feature split in two) keeps both parts.
                    blocks.entry(name).or_default().push_str(&body);
                }
            }
            None => {
                prefix.push_str(line.trim());
                prefix.push('\n');
            }
        }
    }
    if let Some((name, body)) = current {
        blocks.entry(name).or_default().push_str(&body);
    }
    if let Some((_, first)) = header {
        prefix.push_str(&first);
    }
    if !prefix.is_empty() {
        blocks.insert("prefix".into(), prefix);
    }
    blocks
}

/// Feature code compared block by block; whitespace inside lines doesn't count.
fn feature_rows(current: &str, other: &str) -> Vec<FeatureDiff> {
    let squash = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ");
    let cb = feature_blocks(current);
    let ob = feature_blocks(other);
    let names: BTreeSet<&String> = cb.keys().chain(ob.keys()).collect();
    let mut out = Vec::new();
    for name in names {
        match (cb.get(name), ob.get(name)) {
            (Some(c), Some(o)) if squash(c) == squash(o) => {}
            (c, o) => out.push(FeatureDiff {
                name: name.clone(),
                only_in: match (c, o) {
                    (Some(_), None) => Some("current".into()),
                    (None, Some(_)) => Some("other".into()),
                    _ => None,
                },
                current: c.cloned(),
                other: o.cloned(),
            }),
        }
    }
    out
}

/// Every glyph name on either side, the current font's order first.
fn all_names(a: &Font, b: &Font) -> Vec<String> {
    let mut names: Vec<String> = a.glyphs.iter().map(|g| g.name.clone()).collect();
    let seen: BTreeSet<&str> = a.glyphs.iter().map(|g| g.name.as_str()).collect();
    names.extend(
        b.glyphs
            .iter()
            .filter(|g| !seen.contains(g.name.as_str()))
            .map(|g| g.name.clone()),
    );
    names
}

/// Reports every difference between `current` (the open font) and `other`.
pub fn compare_fonts(current: &Font, other: &Font) -> FontComparison {
    let mut out = FontComparison::default();
    let s = if current.info.units_per_em != other.info.units_per_em && other.info.units_per_em > 0 {
        let s = f64::from(current.info.units_per_em) / f64::from(other.info.units_per_em);
        out.scale = Some(s);
        s
    } else {
        1.0
    };

    let cf = info_fields(current);
    let of = info_fields(other);
    for ((key, cv), (_, ov)) in cf.iter().zip(of.iter()) {
        if cv != ov {
            out.info.push(FieldDiff {
                field: (*key).to_string(),
                current: cv.clone(),
                other: ov.clone(),
            });
        }
    }

    // Masters matched by name; report metric differences and one-sided masters.
    let mut names: Vec<String> = current.masters.iter().map(|m| m.name.clone()).collect();
    for m in &other.masters {
        if !names.contains(&m.name) {
            names.push(m.name.clone());
        }
    }
    let mut pairs: Vec<(&crate::model::Master, &crate::model::Master)> = Vec::new();
    for name in names {
        let cm = current.masters.iter().find(|m| m.name == name);
        let om = other.masters.iter().find(|m| m.name == name);
        match (cm, om) {
            (Some(c), Some(o)) => {
                pairs.push((c, o));
                let metrics: Vec<FieldDiff> = metric_fields(&c.metrics, 1.0)
                    .into_iter()
                    .zip(metric_fields(&o.metrics, s))
                    .filter(|((_, cv), (_, ov))| cv != ov)
                    .map(|((key, cv), (_, ov))| FieldDiff {
                        field: key.to_string(),
                        current: cv,
                        other: ov,
                    })
                    .collect();
                if !metrics.is_empty() {
                    out.masters.push(MasterDiff {
                        name,
                        only_in: None,
                        metrics,
                    });
                }
            }
            (Some(_), None) => out.masters.push(MasterDiff {
                name,
                only_in: Some("current".into()),
                metrics: Vec::new(),
            }),
            (None, Some(_)) => out.masters.push(MasterDiff {
                name,
                only_in: Some("other".into()),
                metrics: Vec::new(),
            }),
            (None, None) => {}
        }
    }
    // Two family members (Regular and Italic) usually name their masters
    // differently: their default masters are compared then.
    if pairs.is_empty() {
        pairs.push((default_master(current), default_master(other)));
    }

    // Glyphs on the default masters: one-sided, different structure, outline or width.
    let (cd, od) = (&default_master(current).id, &default_master(other).id);
    out.glyphs = glyph_rows(
        all_names(current, other),
        |n| current.glyph(n).and_then(|g| g.layer(cd)),
        |n| other.glyph(n).and_then(|g| g.layer(od)),
        s,
        true,
    );

    // Kerning in every pair of masters.
    for (c, o) in pairs {
        for direction in KernDirection::ALL {
            kerning_rows(
                &c.name,
                direction,
                kerning_map(current, direction, &c.id, 1.0),
                kerning_map(other, direction, &o.id, s),
                &mut out.kerning,
            );
        }
    }

    out.features = feature_rows(&current.features, &other.features);
    out
}

/// Two masters of one font compared: their metrics, each glyph's layer in both
/// (missing layers, structure and width; outlines are expected to differ), and their
/// kerning. `a` is reported as the current side, `b` as the other.
pub fn compare_masters(font: &Font, a: &str, b: &str) -> Result<FontComparison, String> {
    let ma = font
        .masters
        .iter()
        .find(|m| m.id == a)
        .ok_or("That master doesn't exist.")?;
    let mb = font
        .masters
        .iter()
        .find(|m| m.id == b)
        .ok_or("That master doesn't exist.")?;
    let mut out = FontComparison::default();
    let metrics: Vec<FieldDiff> = metric_fields(&ma.metrics, 1.0)
        .into_iter()
        .zip(metric_fields(&mb.metrics, 1.0))
        .filter(|((_, cv), (_, ov))| cv != ov)
        .map(|((key, cv), (_, ov))| FieldDiff {
            field: key.to_string(),
            current: cv,
            other: ov,
        })
        .collect();
    if !metrics.is_empty() {
        out.masters.push(MasterDiff {
            name: format!("{} / {}", ma.name, mb.name),
            only_in: None,
            metrics,
        });
    }
    out.glyphs = glyph_rows(
        font.glyphs.iter().map(|g| g.name.clone()).collect(),
        |n| font.glyph(n).and_then(|g| g.layer(a)),
        |n| font.glyph(n).and_then(|g| g.layer(b)),
        1.0,
        false,
    );
    for direction in KernDirection::ALL {
        kerning_rows(
            &ma.name,
            direction,
            kerning_map(font, direction, a, 1.0),
            kerning_map(font, direction, b, 1.0),
            &mut out.kerning,
        );
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Glyph, KernPair, Layer, Path};
    use crate::sample::sample_font;

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
        Shape::Path(Path {
            name: String::new(),
            closed: true,
            locked: false,
            stroke: None,
            mask: false,
            nodes: vec![
                crate::model::Node::new(x0, y0, crate::model::NodeKind::Line),
                crate::model::Node::new(x1, y0, crate::model::NodeKind::Line),
                crate::model::Node::new(x1, y1, crate::model::NodeKind::Line),
                crate::model::Node::new(x0, y1, crate::model::NodeKind::Line),
            ],
        })
    }

    #[test]
    fn identical_fonts_have_no_differences() {
        let a = sample_font();
        let r = compare_fonts(&a, &a);
        assert!(
            r.info.is_empty()
                && r.masters.is_empty()
                && r.glyphs.is_empty()
                && r.kerning.is_empty()
        );
    }

    #[test]
    fn compare_reports_info_metrics_glyphs_and_kerning() {
        let current = sample_font();
        let mut other = sample_font();
        other.info.family_name = "Other Family".into();
        other.masters[0].metrics.ascender = 850.0;
        // H: different node count and width on the default master.
        let h = other.glyph_mut("H").unwrap();
        let hl = h.layer_mut("m01").unwrap();
        hl.width = 700.0;
        hl.shapes = vec![rect(0.0, 0.0, 100.0, 700.0)];
        // I only in current; a new glyph only in other.
        other.glyphs.retain(|g| g.name != "I");
        let mut z = Glyph::new("foo", vec![]);
        z.layers.push(Layer::new("m01", 500.0));
        other.glyphs.push(z);
        // Kerning: change one value, add one pair.
        let k = other.kerning.get_mut("m01").unwrap();
        k[0].value -= 10.0;
        k.push(KernPair {
            left: "H".into(),
            right: "O".into(),
            value: -40.0,
        });

        let r = compare_fonts(&current, &other);
        assert!(r.info.iter().any(|d| d.field == "familyName"
            && d.current == "Kernest Sample"
            && d.other == "Other Family"));
        let m = r.masters.iter().find(|m| m.name == "Regular").unwrap();
        assert!(m.only_in.is_none());
        assert!(m
            .metrics
            .iter()
            .any(|d| d.field == "ascender" && d.current == "800" && d.other == "850"));
        let h = r.glyphs.iter().find(|g| g.name == "H").unwrap();
        assert_eq!(h.paths, Some((3, 1)));
        assert_eq!(h.nodes, Some((12, 4)));
        assert_eq!(h.width, Some((680.0, 700.0)));
        assert!(r
            .glyphs
            .iter()
            .any(|g| g.name == "I" && g.only_in.as_deref() == Some("current")));
        assert!(r
            .glyphs
            .iter()
            .any(|g| g.name == "foo" && g.only_in.as_deref() == Some("other")));
        // Unchanged glyphs are not listed.
        assert!(!r.glyphs.iter().any(|g| g.name == "O"));
        assert!(r.kerning.iter().any(|d| d.left == "H"
            && d.right == "O"
            && d.current.is_none()
            && d.other == Some(-40.0)));
        assert!(r.kerning.iter().any(|d| d.left == "T"
            && d.right == "o"
            && d.current == Some(-60.0)
            && d.other == Some(-70.0)));
    }

    /// A second master "Bold" (m02), a copy of the Regular one.
    fn two_masters() -> Font {
        let mut f = sample_font();
        let mut m2 = f.masters[0].clone();
        m2.id = "m02".into();
        m2.name = "Bold".into();
        f.masters.push(m2);
        for g in &mut f.glyphs {
            let mut l = g.layer("m01").unwrap().clone();
            l.master_id = "m02".into();
            g.layers.push(l);
        }
        let k = f.kerning["m01"].clone();
        f.kerning.insert("m02".into(), k);
        f
    }

    fn is_empty_but_glyphs(r: &FontComparison) -> bool {
        r.info.is_empty() && r.masters.is_empty() && r.kerning.is_empty() && r.features.is_empty()
    }

    #[test]
    fn one_width_change_is_exactly_one_difference() {
        // SMO-64 acceptance: two fonts differing in one glyph's width.
        let current = sample_font();
        let mut other = sample_font();
        other
            .glyph_mut("H")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .width += 20.0;
        let r = compare_fonts(&current, &other);
        assert!(is_empty_but_glyphs(&r), "{r:?}");
        assert_eq!(r.glyphs.len(), 1);
        let h = &r.glyphs[0];
        assert_eq!((h.name.as_str(), h.width), ("H", Some((680.0, 700.0))));
        assert_eq!(
            (h.paths, h.nodes, h.outline),
            (Some((3, 3)), Some((12, 12)), false)
        );
    }

    #[test]
    fn moved_points_count_beyond_half_a_unit() {
        let current = sample_font();
        let mut other = sample_font();
        let nudge = |f: &mut Font, by: f64| {
            if let Some(Shape::Path(p)) = f
                .glyph_mut("H")
                .unwrap()
                .layer_mut("m01")
                .unwrap()
                .shapes
                .first_mut()
            {
                p.nodes[0].x += by;
            }
        };
        nudge(&mut other, 0.2);
        assert!(compare_fonts(&current, &other).glyphs.is_empty());
        nudge(&mut other, 10.0);
        let r = compare_fonts(&current, &other);
        assert_eq!(r.glyphs.len(), 1);
        assert!(r.glyphs[0].outline);
    }

    #[test]
    fn different_units_per_em_are_compared_scaled() {
        // The same design at 2000 units per em: only the UPM differs.
        let current = sample_font();
        let mut other = sample_font();
        other.info.units_per_em = 2000;
        for m in &mut other.masters {
            let mt = &mut m.metrics;
            mt.ascender *= 2.0;
            mt.cap_height *= 2.0;
            mt.x_height *= 2.0;
            mt.descender *= 2.0;
        }
        for g in &mut other.glyphs {
            for l in &mut g.layers {
                l.width *= 2.0;
                for sh in &mut l.shapes {
                    match sh {
                        Shape::Path(p) => p.nodes.iter_mut().for_each(|n| {
                            n.x *= 2.0;
                            n.y *= 2.0;
                        }),
                        Shape::Component { transform, .. } => {
                            transform[4] *= 2.0;
                            transform[5] *= 2.0;
                        }
                    }
                }
            }
        }
        for pairs in other.kerning.values_mut() {
            pairs.iter_mut().for_each(|p| p.value *= 2.0);
        }
        let r = compare_fonts(&current, &other);
        assert_eq!(r.scale, Some(0.5));
        assert_eq!(r.info.len(), 1, "{:?}", r.info);
        assert_eq!(r.info[0].field, "unitsPerEm");
        assert!(
            r.masters.is_empty() && r.glyphs.is_empty() && r.kerning.is_empty(),
            "{r:?}"
        );
        // A real difference is reported at this font's size.
        other
            .glyph_mut("H")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .width += 40.0;
        let r = compare_fonts(&current, &other);
        assert_eq!(r.glyphs[0].width, Some((680.0, 700.0)));
    }

    #[test]
    fn kerning_is_compared_in_every_master() {
        let current = two_masters();
        let mut other = two_masters();
        other.kerning.get_mut("m02").unwrap()[0].value -= 5.0;
        let r = compare_fonts(&current, &other);
        assert_eq!(r.kerning.len(), 1, "{:?}", r.kerning);
        assert_eq!(r.kerning[0].master, "Bold");
    }

    #[test]
    fn differently_named_masters_compare_their_defaults() {
        // Regular vs Italic: one master each, named differently.
        let current = sample_font();
        let mut other = sample_font();
        other.masters[0].name = "Italic".into();
        other.kerning.get_mut("m01").unwrap()[0].value -= 5.0;
        let r = compare_fonts(&current, &other);
        assert_eq!(r.masters.len(), 2, "both masters are one-sided by name");
        assert_eq!(r.kerning.len(), 1);
        assert_eq!(r.kerning[0].master, "Regular");
    }

    #[test]
    fn feature_code_is_compared_block_by_block() {
        let code = "languagesystem DFLT dflt; # default\n@caps = [A B];\n\nfeature liga {\n  sub f i by f_i;\n} liga;\nlookup ALT1 {\n  sub a by a.alt;\n} ALT1;\n";
        let blocks = feature_blocks(code);
        assert_eq!(
            blocks.keys().collect::<Vec<_>>(),
            ["feature liga", "lookup ALT1", "prefix"]
        );
        assert_eq!(
            blocks["prefix"],
            "languagesystem DFLT dflt;\n@caps = [A B];\n"
        );
        // A brace on the line after the header opens the block too.
        let split = feature_blocks("feature liga\n{\n  sub f i by f_i;\n} liga;\n");
        assert_eq!(split.keys().collect::<Vec<_>>(), ["feature liga"]);
        assert_eq!(
            split["feature liga"],
            "feature liga\n{\nsub f i by f_i;\n} liga;\n"
        );
        // `feature aalt;` on its own (a reference inside aalt) stays prefix.
        assert_eq!(
            feature_blocks("feature aalt;\n").keys().collect::<Vec<_>>(),
            ["prefix"]
        );
        let mut current = sample_font();
        let mut other = sample_font();
        current.features = code.into();
        other.features = code
            .replace("sub f i by f_i;", "sub f l by f_l;")
            .replace("  sub a by a.alt;", "      sub   a  by  a.alt;")
            + "feature kern {\n  pos T o -60;\n} kern;\n";
        let r = compare_fonts(&current, &other);
        let names: Vec<(&str, Option<&str>)> = r
            .features
            .iter()
            .map(|f| (f.name.as_str(), f.only_in.as_deref()))
            .collect();
        // Spacing alone doesn't count (ALT1); liga changed; kern is new.
        assert_eq!(
            names,
            [("feature kern", Some("other")), ("feature liga", None)]
        );
        assert!(r.features[1].current.as_deref().unwrap().contains("f_i"));
        assert!(r.features[1].other.as_deref().unwrap().contains("f_l"));
    }

    #[test]
    fn two_masters_of_one_font_are_compared() {
        let mut f = two_masters();
        f.masters[1].metrics.x_height = 520.0;
        f.glyph_mut("H").unwrap().layer_mut("m02").unwrap().width = 720.0;
        // Bold's O differs only in where its points sit: expected between masters.
        if let Some(Shape::Path(p)) = f
            .glyph_mut("O")
            .unwrap()
            .layer_mut("m02")
            .unwrap()
            .shapes
            .first_mut()
        {
            p.nodes[0].x += 30.0;
        }
        f.glyph_mut("I")
            .unwrap()
            .layers
            .retain(|l| l.master_id != "m02");
        f.kerning.get_mut("m02").unwrap().pop();
        let r = compare_masters(&f, "m01", "m02").unwrap();
        assert_eq!(r.masters.len(), 1);
        assert_eq!(r.masters[0].name, "Regular / Bold");
        assert_eq!(r.masters[0].metrics[0].field, "xHeight");
        let names: Vec<(&str, Option<&str>)> = r
            .glyphs
            .iter()
            .map(|g| (g.name.as_str(), g.only_in.as_deref()))
            .collect();
        assert_eq!(names, [("H", None), ("I", Some("current"))]);
        assert_eq!(r.kerning.len(), 1);
        assert!(r.kerning[0].other.is_none());
        assert!(compare_masters(&f, "m01", "nope").is_err());
    }

    #[test]
    fn one_sided_masters_are_reported() {
        let current = sample_font();
        let mut other = sample_font();
        other.masters.push(crate::model::Master {
            linked: None,
            id: "m02".into(),
            name: "Bold".into(),
            location: Default::default(),
            metrics: Default::default(),
            guides: Vec::new(),
            alignment_zones: Vec::new(),
            stems: Vec::new(),
            vertical: Default::default(),
            custom_parameters: Vec::new(),
            icon_name: None,
        });
        let r = compare_fonts(&current, &other);
        assert!(r
            .masters
            .iter()
            .any(|m| m.name == "Bold" && m.only_in.as_deref() == Some("other")));
    }

    #[test]
    fn empty_layer_counts_as_zero_paths() {
        let current = sample_font();
        let mut other = sample_font();
        let h = other.glyph_mut("H").unwrap();
        h.layer_mut("m01").unwrap().shapes = Vec::new();
        let r = compare_fonts(&current, &other);
        let h = r.glyphs.iter().find(|g| g.name == "H").unwrap();
        assert_eq!(h.paths, Some((3, 0)));
        assert_eq!(h.nodes, Some((12, 0)));
    }

    #[test]
    fn layer_with_no_outline_on_one_side_is_one_sided() {
        let current = sample_font();
        let mut other = sample_font();
        // Remove H's default layer entirely from other.
        let h = other.glyph_mut("H").unwrap();
        h.layers.retain(|l| l.master_id != "m01" || l.id.is_some());
        let r = compare_fonts(&current, &other);
        assert!(r
            .glyphs
            .iter()
            .any(|g| g.name == "H" && g.only_in.as_deref() == Some("current")));
    }

    #[test]
    fn kerning_only_on_one_side_is_reported() {
        let current = sample_font();
        let mut other = sample_font();
        other.kerning.remove("m01");
        let r = compare_fonts(&current, &other);
        assert!(!r.kerning.is_empty());
        assert!(r
            .kerning
            .iter()
            .all(|d| d.current.is_some() && d.other.is_none()));
    }

    #[test]
    fn unused_layer_helper_keeps_counts_to_paths() {
        let l = Layer {
            master_id: "m01".into(),
            id: None,
            location: None,
            bracket: Vec::new(),
            smart: None,
            color: None,
            width: 500.0,
            vert_width: None,
            vert_origin: None,
            color_label: None,
            shapes: vec![rect(0.0, 0.0, 10.0, 10.0)],
            anchors: Vec::new(),
            metrics_keys: Default::default(),
            guides: Vec::new(),
            hints: Vec::new(),
            background: None,
            backup: None,
            parts: Vec::new(),
            annotations: Vec::new(),
            anchor_contexts: Default::default(),
            image: None,
            hoi: Vec::new(),
            tt_hints: Vec::new(),
        };
        assert_eq!(outline_counts(&l), (1, 4));
    }
}
