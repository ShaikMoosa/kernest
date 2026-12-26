//! Saving a UFO back where it came from (SMO-464).
//!
//! Only what changed since the UFO was read is written: the keys of the property
//! lists and the `.glif` files concerned. The version, other layers, images, data
//! and anything Kernest doesn't edit stay as they are.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::Path;

use kernest_core::hinting::blues_from_zones;
use kernest_core::{Anchor, Font, Glyph, Guide, NodeKind, Shape};
use norad::{Name, PointType};
use plist::{Dictionary, Value};

use crate::glyphs_package::{self, file_name, Change};

const LISTS: [&str; 7] = [
    "metainfo.plist",
    "fontinfo.plist",
    "groups.plist",
    "kerning.plist",
    "lib.plist",
    "features.fea",
    "layercontents.plist",
];
const MASTER: &str = "m01";
const BACKGROUND: &str = "public.background";

/// The text files of a UFO, by their path inside it.
type Files = BTreeMap<String, String>;

/// What is kept from a UFO while its font is being edited.
#[derive(Clone)]
pub struct UfoInPlace {
    /// The files as last read or written.
    files: Files,
    /// The font as they were read.
    opened: Font,
    /// Glyphs renamed since then: the new name to the name in the files.
    renames: BTreeMap<String, String>,
}

fn read(dir: &Path) -> Result<Files, String> {
    let text = |path: &Path| {
        std::fs::read_to_string(path)
            .map_err(|e| format!("could not read \"{}\": {e}", path.display()))
    };
    let mut files = Files::new();
    for name in LISTS {
        if dir.join(name).is_file() {
            files.insert(name.to_string(), text(&dir.join(name))?);
        }
    }
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let layer = entry.map_err(|e| e.to_string())?.path();
        let Some(folder) = layer.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !layer.is_dir() || !folder.starts_with("glyphs") {
            continue;
        }
        for entry in std::fs::read_dir(&layer).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if name.ends_with(".glif") || name.ends_with(".plist") {
                files.insert(format!("{folder}/{name}"), text(&path)?);
            }
        }
    }
    Ok(files)
}

fn parse(files: &Files, name: &str) -> Result<Option<Value>, String> {
    files
        .get(name)
        .map(|t| {
            Value::from_reader_xml(t.as_bytes()).map_err(|e| format!("could not read {name}: {e}"))
        })
        .transpose()
}

fn dictionary(files: &Files, name: &str) -> Result<Dictionary, String> {
    Ok(parse(files, name)?
        .and_then(Value::into_dictionary)
        .unwrap_or_default())
}

fn xml(value: &Value) -> Result<String, String> {
    let mut out = Vec::new();
    value.to_writer_xml(&mut out).map_err(|e| e.to_string())?;
    out.push(b'\n');
    String::from_utf8(out).map_err(|e| e.to_string())
}

/// The layers as (name, folder).
fn layers(files: &Files) -> Result<Vec<(String, String)>, String> {
    let list = parse(files, "layercontents.plist")?.and_then(Value::into_array);
    Ok(match list {
        Some(list) => list
            .iter()
            .filter_map(|v| match v.as_array()?.as_slice() {
                [name, folder] => Some((
                    name.as_string()?.to_string(),
                    folder.as_string()?.to_string(),
                )),
                _ => None,
            })
            .collect(),
        None => vec![("public.default".into(), "glyphs".into())],
    })
}

fn number(v: f64) -> Value {
    if v.fract() == 0.0 && v.abs() < 1e15 {
        Value::Integer((v as i64).into())
    } else {
        Value::Real(v)
    }
}

fn numbers(list: impl IntoIterator<Item = f64>) -> Option<Value> {
    let list: Vec<Value> = list.into_iter().map(number).collect();
    (!list.is_empty()).then_some(Value::Array(list))
}

fn guideline(g: &Guide) -> Value {
    let mut d = Dictionary::new();
    let angle = g.angle.rem_euclid(180.0);
    if angle != 0.0 {
        d.insert("x".into(), number(g.x));
    }
    if angle != 90.0 {
        d.insert("y".into(), number(g.y));
    }
    if angle != 0.0 && angle != 90.0 {
        d.insert("angle".into(), number(g.angle.rem_euclid(360.0)));
    }
    if let Some(name) = &g.name {
        d.insert("name".into(), name.as_str().into());
    }
    Value::Dictionary(d)
}

/// The font info keys Kernest edits, with their values for `font`.
fn info(font: &Font) -> BTreeMap<&'static str, Option<Value>> {
    let i = &font.info;
    let m = &font.masters[0];
    let text = |v: &Option<String>| v.as_deref().map(Value::from);
    let mut out: BTreeMap<&'static str, Option<Value>> = BTreeMap::new();
    out.insert("familyName", Some(i.family_name.as_str().into()));
    out.insert("styleName", Some(m.name.as_str().into()));
    out.insert("unitsPerEm", Some(number(i.units_per_em.into())));
    out.insert("versionMajor", Some(number(i.version_major.into())));
    out.insert("versionMinor", Some(number(i.version_minor.into())));
    for (key, value) in [
        ("openTypeNameDesigner", &i.designer),
        ("copyright", &i.copyright),
        ("openTypeOS2VendorID", &i.vendor_id),
        ("openTypeNameDesignerURL", &i.designer_url),
        ("openTypeNameManufacturer", &i.manufacturer),
        ("openTypeNameManufacturerURL", &i.manufacturer_url),
        ("openTypeNameLicense", &i.license),
        ("openTypeNameLicenseURL", &i.license_url),
        ("openTypeNameDescription", &i.description),
        ("trademark", &i.trademark),
        ("openTypeNameSampleText", &i.sample_text),
    ] {
        out.insert(key, text(value));
    }
    out.insert(
        "openTypeHeadCreated",
        i.date
            .as_deref()
            .map(|d| kernest_core::fontdate::to_ufo(d).into()),
    );
    out.insert("ascender", Some(number(m.metrics.ascender)));
    out.insert("capHeight", Some(number(m.metrics.cap_height)));
    out.insert("xHeight", Some(number(m.metrics.x_height)));
    out.insert("descender", Some(number(m.metrics.descender)));
    out.insert("italicAngle", Some(number(0.0 - m.metrics.italic_angle)));
    let v = &m.vertical;
    for (key, value) in [
        ("openTypeOS2TypoAscender", v.typo_ascender),
        ("openTypeOS2TypoDescender", v.typo_descender),
        ("openTypeOS2TypoLineGap", v.typo_line_gap),
        ("openTypeHheaAscender", v.hhea_ascender),
        ("openTypeHheaDescender", v.hhea_descender),
        ("openTypeHheaLineGap", v.hhea_line_gap),
        ("openTypeOS2WinAscent", v.win_ascent),
        ("openTypeOS2WinDescent", v.win_descent),
        ("postscriptUnderlineThickness", v.underline_thickness),
        ("postscriptUnderlinePosition", v.underline_position),
        ("openTypeVheaVertTypoAscender", v.vhea_ascender),
        ("openTypeVheaVertTypoDescender", v.vhea_descender),
        ("openTypeVheaVertTypoLineGap", v.vhea_line_gap),
    ] {
        out.insert(key, value.map(number));
    }
    out.insert(
        "guidelines",
        (!m.guides.is_empty()).then(|| Value::Array(m.guides.iter().map(guideline).collect())),
    );
    let (blue, other) = blues_from_zones(&m.alignment_zones);
    out.insert("postscriptBlueValues", numbers(blue));
    out.insert("postscriptOtherBlues", numbers(other));
    for (key, horizontal) in [
        ("postscriptStemSnapH", true),
        ("postscriptStemSnapV", false),
    ] {
        out.insert(
            key,
            numbers(
                m.stems
                    .iter()
                    .filter(|s| s.horizontal == horizontal)
                    .map(|s| s.value),
            ),
        );
    }
    let hinting = i.ps_hinting.clone().unwrap_or_default();
    out.insert("postscriptBlueScale", Some(number(hinting.blue_scale)));
    out.insert("postscriptBlueShift", Some(number(hinting.blue_shift)));
    out.insert("postscriptBlueFuzz", Some(number(hinting.blue_fuzz)));
    out
}

fn set(d: &mut Dictionary, key: &str, value: Option<Value>) {
    match value {
        Some(v) => {
            d.insert(key.to_string(), v);
        }
        None => {
            d.remove(key);
        }
    }
}

/// Kerning groups as `public.kern1.*` / `public.kern2.*` with their members.
fn groups(font: &Font) -> BTreeMap<String, Vec<String>> {
    let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for g in &font.glyphs {
        for (prefix, group) in [
            ("public.kern1.", &g.right_group),
            ("public.kern2.", &g.left_group),
        ] {
            if let Some(group) = group {
                out.entry(format!("{prefix}{group}"))
                    .or_default()
                    .push(g.name.clone());
            }
        }
    }
    out
}

/// The kerning as (first, second) → value, groups under their UFO names.
fn pairs(font: &Font) -> BTreeMap<(String, String), f64> {
    let side = |s: &str, prefix: &str| match s.strip_prefix('@') {
        Some(group) => format!("{prefix}{group}"),
        None => s.to_string(),
    };
    font.kerning
        .get(MASTER)
        .into_iter()
        .flatten()
        .map(|p| {
            (
                (
                    side(&p.left, "public.kern1."),
                    side(&p.right, "public.kern2."),
                ),
                p.value,
            )
        })
        .collect()
}

/// UFO 2 groups keep their old names (`@MMK_L_A`), which are read as
/// `public.kern1.A`. This gives the name the file uses.
fn file_group(name: &str, in_file: &Dictionary) -> String {
    if in_file.contains_key(name) {
        return name.to_string();
    }
    for (prefix, old) in [("public.kern1.", "@MMK_L_"), ("public.kern2.", "@MMK_R_")] {
        if let Some(short) = name.strip_prefix(prefix) {
            if let Some(key) = in_file.keys().find(|k| k.replace(old, "") == short) {
                return key.clone();
            }
        }
    }
    name.to_string()
}

fn group_changes(files: &Files, opened: &Font, font: &Font, out: &mut Files) -> Result<(), String> {
    let (was, now) = (groups(opened), groups(font));
    let (old_pairs, new_pairs) = (pairs(opened), pairs(font));
    if was == now && old_pairs == new_pairs {
        return Ok(());
    }
    let original = dictionary(files, "groups.plist")?;
    let mut file = original.clone();
    let known: HashSet<&str> = opened.glyphs.iter().map(|g| g.name.as_str()).collect();
    for name in was.keys().chain(now.keys()).collect::<BTreeSet<_>>() {
        if was.get(name) == now.get(name) {
            continue;
        }
        let key = file_group(name, &original);
        let wanted = now.get(name).cloned().unwrap_or_default();
        // The file's order, members that aren't glyphs included, then the new ones.
        let mut members: Vec<String> = original
            .get(&key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_string)
            .filter(|m| wanted.iter().any(|w| w == m) || !known.contains(m))
            .map(String::from)
            .collect();
        for m in &wanted {
            if !members.contains(m) {
                members.push(m.clone());
            }
        }
        let value = (!members.is_empty())
            .then(|| Value::Array(members.iter().map(|m| Value::from(m.as_str())).collect()));
        set(&mut file, &key, value);
    }
    if file != original {
        out.insert("groups.plist".into(), xml(&Value::Dictionary(file))?);
    }

    if old_pairs == new_pairs {
        return Ok(());
    }
    let mut kerning = dictionary(files, "kerning.plist")?;
    for (first, second) in old_pairs.keys() {
        if !new_pairs.contains_key(&(first.clone(), second.clone())) {
            let first = file_group(first, &original);
            if let Some(Value::Dictionary(row)) = kerning.get_mut(&first) {
                row.remove(&file_group(second, &original));
                if row.is_empty() {
                    kerning.remove(&first);
                }
            }
        }
    }
    for ((first, second), value) in &new_pairs {
        if old_pairs.get(&(first.clone(), second.clone())) == Some(value) {
            continue;
        }
        let first = file_group(first, &original);
        if !kerning.contains_key(&first) {
            kerning.insert(first.clone(), Value::Dictionary(Dictionary::new()));
        }
        if let Some(Value::Dictionary(row)) = kerning.get_mut(&first) {
            row.insert(file_group(second, &original), number(*value));
        }
    }
    out.insert("kerning.plist".into(), xml(&Value::Dictionary(kerning))?);
    Ok(())
}

fn lib_changes(files: &Files, opened: &Font, font: &Font, out: &mut Files) -> Result<(), String> {
    let order = |f: &Font| f.glyphs.iter().map(|g| g.name.clone()).collect::<Vec<_>>();
    let skipped = |f: &Font| {
        f.glyphs
            .iter()
            .filter(|g| !g.export)
            .map(|g| g.name.clone())
            .collect::<BTreeSet<_>>()
    };
    let production = |f: &Font| {
        f.glyphs
            .iter()
            .filter_map(|g| Some((g.name.clone(), g.production_name.clone()?)))
            .collect::<BTreeMap<_, _>>()
    };
    let original = dictionary(files, "lib.plist")?;
    let mut lib = original.clone();
    let strings = |list: Vec<String>| {
        (!list.is_empty())
            .then(|| Value::Array(list.into_iter().map(Value::from).collect::<Vec<_>>()))
    };
    if order(opened) != order(font) {
        set(&mut lib, "public.glyphOrder", strings(order(font)));
    }
    if skipped(opened) != skipped(font) {
        set(
            &mut lib,
            "public.skipExportGlyphs",
            strings(skipped(font).into_iter().collect()),
        );
    }
    if production(opened) != production(font) {
        let names: Dictionary = production(font)
            .into_iter()
            .map(|(k, v)| (k, Value::from(v)))
            .collect();
        set(
            &mut lib,
            "public.postscriptNames",
            (!names.is_empty()).then_some(Value::Dictionary(names)),
        );
    }
    if lib != original {
        out.insert("lib.plist".into(), xml(&Value::Dictionary(lib))?);
    }
    Ok(())
}

fn points(path: &kernest_core::Path) -> Vec<norad::ContourPoint> {
    path.nodes
        .iter()
        .enumerate()
        .map(|(i, n)| {
            let typ = match n.kind {
                NodeKind::Line if i == 0 && !path.closed => PointType::Move,
                NodeKind::Line => PointType::Line,
                NodeKind::Curve => PointType::Curve,
                NodeKind::QCurve => PointType::QCurve,
                NodeKind::OffCurve => PointType::OffCurve,
            };
            norad::ContourPoint::new(n.x, n.y, typ, n.smooth, None, None)
        })
        .collect()
}

/// The master layer of a glyph, or its background as a layer of its own.
struct Drawing<'a> {
    width: f64,
    vert_width: Option<f64>,
    vert_origin: Option<f64>,
    shapes: &'a [Shape],
    anchors: &'a [Anchor],
    guides: &'a [Guide],
}

fn drawing<'a>(g: &'a Glyph, background: bool) -> Option<Drawing<'a>> {
    let l = g
        .layers
        .iter()
        .find(|l| l.master_id == MASTER && l.id.is_none())?;
    if background {
        let b = l.background.as_ref()?;
        return Some(Drawing {
            width: l.width,
            vert_width: None,
            vert_origin: None,
            shapes: &b.shapes,
            anchors: &b.anchors,
            guides: &[],
        });
    }
    Some(Drawing {
        width: l.width,
        vert_width: l.vert_width,
        vert_origin: l.vert_origin,
        shapes: &l.shapes,
        anchors: &l.anchors,
        guides: &l.guides,
    })
}

/// Sets what differs between `was` and `now` in `file`. Outlines, anchors and guides
/// that didn't change keep what the file holds about them.
fn edit_glif(
    file: &mut norad::Glyph,
    was: Option<(&Glyph, Drawing)>,
    now: (&Glyph, Drawing),
    ascender: f64,
) -> Result<(), String> {
    let (glyph, d) = now;
    let old = was.as_ref();
    let changed = |f: &dyn Fn(&Glyph) -> Option<String>| old.map(|(g, _)| f(g)) != Some(f(glyph));
    if old.map(|(g, _)| &g.unicodes) != Some(&glyph.unicodes) {
        file.codepoints =
            norad::Codepoints::new(glyph.unicodes.iter().filter_map(|c| char::from_u32(c.0)));
    }
    if changed(&|g| g.note.clone()) {
        file.note = glyph.note.clone();
    }
    if old.map(|(g, _)| g.color_label.map(|c| c.rgba()))
        != Some(glyph.color_label.map(|c| c.rgba()))
    {
        let mark = glyph.color_label.map(|c| {
            let [r, g, b, a] = c.rgba().map(|v| format!("{:.4}", f64::from(v) / 255.0));
            Value::from(format!("{r},{g},{b},{a}"))
        });
        set(&mut file.lib, "public.markColor", mark);
    }
    type Property = fn(&Glyph) -> &Option<String>;
    let properties: [(&str, Property); 4] = [
        ("category", |g| &g.category_override),
        ("subCategory", |g| &g.subcategory_override),
        ("case", |g| &g.case_override),
        ("script", |g| &g.script_override),
    ];
    for (key, get) in properties {
        if old.map(|(g, _)| get(g)) != Some(get(glyph)) {
            set(
                &mut file.lib,
                &format!("com.schriftgestaltung.Glyphs.{key}"),
                get(glyph).as_deref().map(Value::from),
            );
        }
    }
    let old = old.map(|(_, d)| d);
    if old.map(|o| o.width) != Some(d.width) {
        file.width = d.width;
    }
    if old.map(|o| o.vert_width) != Some(d.vert_width) {
        file.height = d.vert_width.unwrap_or(0.0);
    }
    if old.map(|o| o.vert_origin) != Some(d.vert_origin) {
        set(
            &mut file.lib,
            "public.verticalOrigin",
            d.vert_origin.map(|o| number(ascender - o)),
        );
    }

    if old.map(|o| o.shapes) != Some(d.shapes) {
        let before = old.map(|o| o.shapes).unwrap_or_default();
        // The file's contours in the order they were read. Ones that weren't (only
        // off-curve points) stay as they are.
        let (contours, unread): (Vec<norad::Contour>, Vec<norad::Contour>) =
            std::mem::take(&mut file.contours)
                .into_iter()
                .partition(|c| c.points.iter().any(|p| p.typ != PointType::OffCurve));
        let components = file.components.clone();
        let old_paths: Vec<_> = before
            .iter()
            .filter(|s| matches!(s, Shape::Path(_)))
            .collect();
        let old_parts: Vec<_> = before
            .iter()
            .filter(|s| matches!(s, Shape::Component { .. }))
            .collect();
        file.contours.clear();
        file.components.clear();
        for shape in d.shapes {
            match shape {
                Shape::Path(path) => {
                    let kept = old_paths
                        .iter()
                        .position(|s| *s == shape)
                        .and_then(|i| contours.get(i).cloned());
                    file.contours
                        .push(kept.unwrap_or_else(|| norad::Contour::new(points(path), None)));
                }
                Shape::Component {
                    base, transform, ..
                } => {
                    let kept = old_parts
                        .iter()
                        .position(|s| *s == shape)
                        .and_then(|i| components.get(i).cloned());
                    let part = match kept {
                        Some(part) => part,
                        None => {
                            let [x_scale, xy_scale, yx_scale, y_scale, x_offset, y_offset] =
                                *transform;
                            norad::Component::new(
                                Name::new(base).map_err(|e| e.to_string())?,
                                norad::AffineTransform {
                                    x_scale,
                                    xy_scale,
                                    yx_scale,
                                    y_scale,
                                    x_offset,
                                    y_offset,
                                },
                                None,
                            )
                        }
                    };
                    file.components.push(part);
                }
            }
        }
        file.contours.extend(unread);
    }
    if old.map(|o| o.anchors) != Some(d.anchors) {
        let before = old.map(|o| o.anchors).unwrap_or_default();
        // Anchors without a name aren't read, so they stay as they are.
        let (held, unnamed): (Vec<norad::Anchor>, Vec<norad::Anchor>) =
            std::mem::take(&mut file.anchors)
                .into_iter()
                .partition(|a| a.name.is_some());
        file.anchors = d
            .anchors
            .iter()
            .map(|a| {
                let kept = before
                    .iter()
                    .position(|b| b == a)
                    .and_then(|i| held.get(i).cloned());
                kept.unwrap_or_else(|| {
                    norad::Anchor::new(a.x, a.y, Name::new(&a.name).ok(), None, None)
                })
            })
            .collect();
        file.anchors.extend(unnamed);
    }
    if old.map(|o| o.guides) != Some(d.guides) {
        file.guidelines = d
            .guides
            .iter()
            .map(|g| {
                let angle = g.angle.rem_euclid(180.0);
                let line = if angle == 0.0 {
                    norad::Line::Horizontal(g.y)
                } else if angle == 90.0 {
                    norad::Line::Vertical(g.x)
                } else {
                    norad::Line::Angle {
                        x: g.x,
                        y: g.y,
                        degrees: g.angle.rem_euclid(360.0),
                    }
                };
                let name = g.name.as_deref().and_then(|n| Name::new(n).ok());
                norad::Guideline::new(line, name, None, None)
            })
            .collect();
    }
    Ok(())
}

/// The `.glif` text, in format 1 for UFO 2: anchors are then one-point contours, and
/// there are no guidelines.
fn glif(mut file: norad::Glyph, version: u8) -> Result<String, String> {
    if version == 2 {
        for a in std::mem::take(&mut file.anchors) {
            file.contours.push(norad::Contour::new(
                vec![norad::ContourPoint::new(
                    a.x,
                    a.y,
                    PointType::Move,
                    false,
                    a.name,
                    None,
                )],
                None,
            ));
        }
        file.guidelines.clear();
    }
    let text = String::from_utf8(file.encode_xml().map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    Ok(if version == 2 {
        text.replacen("format=\"2\"", "format=\"1\"", 1)
    } else {
        text
    })
}

fn renamed(glif: &norad::Glyph, name: &str) -> norad::Glyph {
    let mut out = norad::Glyph::new(name);
    out.height = glif.height;
    out.width = glif.width;
    out.codepoints = glif.codepoints.clone();
    out.note = glif.note.clone();
    out.guidelines = glif.guidelines.clone();
    out.anchors = glif.anchors.clone();
    out.components = glif.components.clone();
    out.contours = glif.contours.clone();
    out.image = glif.image.clone();
    out.lib = glif.lib.clone();
    out
}

fn glyph_changes(
    files: &Files,
    version: u8,
    opened: &Font,
    font: &Font,
    renamed_from: &BTreeMap<String, String>,
    out: &mut Files,
    gone: &mut Vec<String>,
) -> Result<(), String> {
    let old: BTreeMap<&str, &Glyph> = opened.glyphs.iter().map(|g| (g.name.as_str(), g)).collect();
    let new: HashSet<&str> = font.glyphs.iter().map(|g| g.name.as_str()).collect();
    let removed: Vec<&Glyph> = opened
        .glyphs
        .iter()
        .filter(|g| !new.contains(g.name.as_str()))
        .collect();
    // New names of glyphs, so their files move along: the renames Kernest made, then
    // any glyph that otherwise stayed the same.
    let mut renames: BTreeMap<&str, &str> = BTreeMap::new();
    for g in &font.glyphs {
        let was = renamed_from
            .get(&g.name)
            .and_then(|name| removed.iter().find(|r| &r.name == name));
        if let Some(was) = was.filter(|_| !old.contains_key(g.name.as_str())) {
            renames.insert(&g.name, &was.name);
        }
    }
    for g in &font.glyphs {
        if old.contains_key(g.name.as_str()) || renames.contains_key(g.name.as_str()) {
            continue;
        }
        let was = removed.iter().find(|r| {
            r.unicodes == g.unicodes
                && r.layers == g.layers
                && !renames.values().any(|n| *n == r.name)
        });
        if let Some(was) = was {
            renames.insert(&g.name, &was.name);
        }
    }

    let mut layers = layers(files)?;
    let needs_background = font
        .glyphs
        .iter()
        .any(|g| drawing(g, true).is_some_and(|d| !d.shapes.is_empty() || !d.anchors.is_empty()));
    if version == 3 && needs_background && !layers.iter().any(|(n, _)| n == BACKGROUND) {
        layers.push((BACKGROUND.into(), "glyphs.public.background".into()));
        let list = layers
            .iter()
            .map(|(n, f)| Value::Array(vec![n.as_str().into(), f.as_str().into()]))
            .collect();
        out.insert("layercontents.plist".into(), xml(&Value::Array(list))?);
    }

    for (at, (layer, folder)) in layers.iter().enumerate() {
        let background = layer == BACKGROUND;
        let default = folder == "glyphs" || (at == 0 && !layers.iter().any(|l| l.1 == "glyphs"));
        let contents_path = format!("{folder}/contents.plist");
        let original = dictionary(files, &contents_path)?;
        let mut contents = original.clone();
        let mut taken: HashSet<String> = original
            .values()
            .filter_map(Value::as_string)
            .map(str::to_lowercase)
            .collect();
        let file_of = |name: &str| {
            original
                .get(name)
                .and_then(Value::as_string)
                .map(String::from)
        };
        let load = |file: &str| -> Result<norad::Glyph, String> {
            let path = format!("{folder}/{file}");
            let text = files.get(&path).ok_or(format!("{path} is missing"))?;
            norad::Glyph::parse_raw(text.as_bytes()).map_err(|e| format!("{path}: {e}"))
        };
        for g in &removed {
            if let Some(file) = file_of(&g.name) {
                contents.remove(&g.name);
                gone.push(format!("{folder}/{file}"));
            }
        }
        for g in &font.glyphs {
            let previous = renames.get(g.name.as_str()).copied();
            let name = previous.unwrap_or(&g.name);
            let was = old.get(name).copied();
            let held = file_of(name);
            let edited = default || background;
            let before = was.and_then(|w| Some((w, drawing(w, background)?)));
            let after = drawing(g, background);
            if previous.is_none() {
                if !edited {
                    continue;
                }
                let same = match (&before, &after) {
                    (Some((w, a)), Some(b)) => {
                        w.unicodes == g.unicodes
                            && a.shapes == b.shapes
                            && a.anchors == b.anchors
                            && (background
                                || (w.note == g.note
                                    && w.color_label.map(|c| c.rgba())
                                        == g.color_label.map(|c| c.rgba())
                                    && w.category_override == g.category_override
                                    && w.subcategory_override == g.subcategory_override
                                    && w.case_override == g.case_override
                                    && w.script_override == g.script_override
                                    && a.width == b.width
                                    && a.vert_width == b.vert_width
                                    && a.vert_origin == b.vert_origin
                                    && a.guides == b.guides))
                    }
                    (None, None) => true,
                    _ => false,
                };
                // A glyph the layer doesn't hold is only added when there's something to hold.
                if same
                    || (background
                        && held.is_none()
                        && after
                            .as_ref()
                            .is_none_or(|d| d.shapes.is_empty() && d.anchors.is_empty()))
                {
                    continue;
                }
            } else if held.is_none() && !edited {
                continue;
            }
            let mut file = match &held {
                Some(file) => load(file)?,
                None if background && after.is_none() => continue,
                None => norad::Glyph::new(&g.name),
            };
            if previous.is_some() {
                file = renamed(&file, &g.name);
            }
            if edited {
                let empty = Drawing {
                    width: 0.0,
                    vert_width: None,
                    vert_origin: None,
                    shapes: &[],
                    anchors: &[],
                    guides: &[],
                };
                let ascender = font.masters[0]
                    .vertical
                    .typo_ascender
                    .unwrap_or(font.masters[0].metrics.ascender);
                edit_glif(
                    &mut file,
                    // A glyph new to this layer is written whole.
                    before.filter(|_| held.is_some()),
                    (g, after.unwrap_or(empty)),
                    ascender,
                )?;
                // A new background drawing is only a drawing.
                if background && held.is_none() {
                    file.codepoints = norad::Codepoints::new(std::iter::empty());
                    file.note = None;
                    file.lib.clear();
                }
            }
            let target = match (&held, previous) {
                (Some(file), None) => file.clone(),
                _ => {
                    if let Some(file) = &held {
                        contents.remove(name);
                        gone.push(format!("{folder}/{file}"));
                    }
                    file_name(&g.name, "glif", &mut taken)
                }
            };
            contents.insert(g.name.clone(), target.as_str().into());
            out.insert(format!("{folder}/{target}"), glif(file, version)?);
        }
        if contents != original {
            out.insert(contents_path, xml(&Value::Dictionary(contents))?);
        }
    }
    Ok(())
}

impl UfoInPlace {
    /// Keeps the UFO at `path`, which was read as `font`. `None` for UFOs that can't
    /// be saved in place: version 1, and anything that doesn't read cleanly.
    pub fn open(path: &Path, font: &Font) -> Option<UfoInPlace> {
        let font = &*kernest_core::linked::unlinked(font);
        if !path.is_dir() || font.masters.len() != 1 {
            return None;
        }
        let ufo = UfoInPlace {
            files: read(path).ok()?,
            opened: font.clone(),
            renames: BTreeMap::new(),
        };
        matches!(ufo.version().ok()?, 2 | 3).then_some(ufo)
    }

    fn version(&self) -> Result<u8, String> {
        dictionary(&self.files, "metainfo.plist")?
            .get("formatVersion")
            .and_then(Value::as_unsigned_integer)
            .and_then(|v| u8::try_from(v).ok())
            .ok_or_else(|| "metainfo.plist names no format version".into())
    }

    /// Whether `path` still holds what was last read or written.
    pub fn unchanged_on_disk(&self, path: &Path) -> bool {
        read(path).is_ok_and(|files| files == self.files)
    }

    /// The files to write (with their new text) and to delete for `font`.
    fn changes(&self, font: &Font) -> Result<(Files, Vec<String>), String> {
        if font.masters.is_empty() {
            return Err("the font has no master".into());
        }
        let (files, opened) = (&self.files, &self.opened);
        let mut out = Files::new();
        let mut gone = Vec::new();

        let (was, now) = (info(opened), info(font));
        let original = dictionary(files, "fontinfo.plist")?;
        let mut fontinfo = original.clone();
        for (key, value) in now {
            if was.get(key) != Some(&value) {
                set(&mut fontinfo, key, value);
            }
        }
        if opened.info.use_typo_metrics != font.info.use_typo_metrics {
            let mut bits: Vec<u64> = fontinfo
                .get("openTypeOS2Selection")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_unsigned_integer)
                .filter(|b| *b != 7)
                .collect();
            if font.info.use_typo_metrics {
                bits.push(7);
            }
            let bits = bits.into_iter().map(|b| Value::Integer(b.into())).collect();
            fontinfo.insert("openTypeOS2Selection".into(), Value::Array(bits));
        }
        if fontinfo != original {
            out.insert("fontinfo.plist".into(), xml(&Value::Dictionary(fontinfo))?);
        }

        if opened.features != font.features {
            if font.features.is_empty() {
                if files.contains_key("features.fea") {
                    gone.push("features.fea".into());
                }
            } else {
                out.insert("features.fea".into(), font.features.clone());
            }
        }
        group_changes(files, opened, font, &mut out)?;
        lib_changes(files, opened, font, &mut out)?;
        glyph_changes(
            files,
            self.version()?,
            opened,
            font,
            &self.renames,
            &mut out,
            &mut gone,
        )?;
        // A name can move to another file and back within one save.
        gone.retain(|path| !out.contains_key(path));
        Ok((out, gone))
    }

    /// Writes `font` into the UFO at `path`.
    /// Notes glyphs renamed in the font (old name to new), so that saving moves their
    /// files, with what Kernest doesn't read, even when they were also edited.
    pub fn renamed(&mut self, renames: &BTreeMap<String, String>) {
        let added: Vec<(String, String)> = renames
            .iter()
            .map(|(old, new)| {
                let origin = self.renames.get(old).unwrap_or(old);
                (new.clone(), origin.clone())
            })
            .collect();
        self.renames.extend(added);
    }

    pub fn save(&mut self, path: &Path, font: &Font) -> Result<(), String> {
        let font = &*kernest_core::linked::unlinked(font);
        let (written, gone) = self.changes(font)?;
        let changes: Vec<Change> = written
            .iter()
            .map(|(p, t)| Change::write(p, t))
            .chain(gone.iter().map(|p| Change::delete(p)))
            .collect();
        glyphs_package::write(path, &changes)?;
        for p in gone {
            self.files.remove(&p);
        }
        self.files.extend(written);
        // The files now have the font's names, so a rename that is undone later
        // runs the other way.
        let has = |name: &str| font.glyphs.iter().any(|g| g.name == name);
        self.renames = std::mem::take(&mut self.renames)
            .into_iter()
            .filter_map(|(new, old)| match (has(&new), has(&old)) {
                (true, false) => Some((old, new)),
                (false, true) => Some((new, old)),
                _ => None,
            })
            .collect();
        self.opened = font.clone();
        Ok(())
    }

    /// What `font` holds that saving would not keep.
    pub fn losses(&self, font: &Font) -> Result<Vec<String>, String> {
        let now = self.differences(font)?;
        if now.is_empty() {
            return Ok(Vec::new());
        }
        let before = self.differences(&self.opened)?;
        Ok(now.difference(&before).cloned().collect())
    }

    /// The parts of `font` that change when it is saved here and read again.
    fn differences(&self, font: &Font) -> Result<BTreeSet<String>, String> {
        let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
        let copy = dir.path().join("copy.ufo");
        let (written, gone) = self.changes(font)?;
        for (path, text) in self.files.iter().chain(&written) {
            if gone.contains(path) {
                continue;
            }
            let target = copy.join(path);
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(target, text).map_err(|e| e.to_string())?;
        }
        let back = crate::import(&copy)?.font;
        let json = |f: &Font| {
            let mut f = f.clone();
            // A UFO holds no edit times.
            f.glyphs.iter_mut().for_each(|g| g.last_change = None);
            crate::inplace::sort_kerning(&mut f);
            serde_json::to_value(f).map_err(|e| e.to_string())
        };
        let mut out = BTreeSet::new();
        crate::inplace::compare(&json(font)?, &json(&back)?, &mut Vec::new(), &mut out);
        Ok(out)
    }
}
