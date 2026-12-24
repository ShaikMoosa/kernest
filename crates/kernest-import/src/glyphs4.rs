//! Glyphs format 4 (SMO-464), as the published description of the format gives it.
//! Kernest reads and writes it through format 3: a version 4 file is rewritten as
//! version 3 to be read, and version 3 text is rewritten as version 4 to be saved.
//!
//! The two differ in a few places only: the family and instance names are in
//! `properties`, colours run from 0 to 1, a stroke's position runs from -1 (inside)
//! to 1 (outside), and a package keeps kerning, the font note and feature code in
//! files of their own (see [`crate::glyphs_package`]).

use std::collections::BTreeSet;

use crate::plist::{Kind, Value};

type Entries = Vec<(String, Value)>;

/// A format 4 font as format 3.
pub(crate) struct Older {
    pub root: Value,
    /// What the font holds that Kernest can't read yet.
    pub unread: BTreeSet<&'static str>,
}

/// Whether `text`, a `.glyphs` file or a `fontinfo.plist`, says it is format 4.
pub(crate) fn is_v4(text: &str) -> bool {
    // The version is one of the first keys, so only the start is looked at.
    text.lines()
        .take(20)
        .any(|l| l.trim() == ".formatVersion = 4;")
}

pub(crate) fn to_v3(v4: &Value) -> Older {
    let mut root = v4.clone();
    let mut unread = BTreeSet::new();
    older(&mut root, &mut unread);
    if let Some(e) = entries_mut(&mut root) {
        fill_axis_defaults(e);
        put(e, ".formatVersion", atom("3"));
        if find(e, "familyName").is_none() {
            if let Some(name) = find(e, "properties").and_then(|p| property(p, "familyNames")) {
                put(e, "familyName", string(&name));
            }
        }
        each(e, "axes", |axis| {
            if find(axis, "name").is_some() {
                return false;
            }
            let Some(name) = find(axis, "names").and_then(default_of) else {
                return false;
            };
            put(axis, "name", string(&name));
            true
        });
        // An instance's name is its default style name.
        each(e, "instances", |instance| {
            let Some(name) = find(instance, "properties").and_then(|p| property(p, "styleNames"))
            else {
                return false;
            };
            if find(instance, "name").is_some() {
                return false;
            }
            // Style names in other languages stay with the property.
            if !find(instance, "properties").is_some_and(|p| localized(p, "styleNames")) {
                drop_property(instance, "styleNames");
            }
            put(instance, "name", string(&name));
            true
        });
        older_palettes(e);
        // Format 4 packages name the file that holds each piece of feature code.
        for list in ["classes", "featurePrefixes", "features"] {
            each(e, list, |item| take(item, "file").is_some());
        }
    }
    root.rebuild();
    Older { root, unread }
}

/// Format 4 writes `-` in a layer's coordinates for an axis left at its default,
/// which format 3 can't say. A smart glyph gives its own axes after the font's;
/// format 3 has no place for those.
fn fill_axis_defaults(font: &mut Entries) {
    let origin = find(font, "customParameters").and_then(|p| {
        items(p)
            .iter()
            .find(|p| p.get("name").and_then(Value::text) == Some("Variable Font Origin"))
            .and_then(|p| p.get("value")?.text().map(str::to_string))
    });
    let masters = find(font, "fontMaster").map(items).unwrap_or(&[]);
    let defaults: Vec<Value> = masters
        .iter()
        .find(|m| m.get("id").and_then(Value::text) == origin.as_deref())
        .or_else(|| masters.first())
        .and_then(|m| m.get("axesValues"))
        .map(items)
        .unwrap_or(&[])
        .to_vec();
    each(font, "glyphs", |glyph| {
        let own_axes = find(glyph, "axes").is_some();
        let mut changed = false;
        each(glyph, "layers", |layer| {
            let done = fill_layer(layer, &defaults, own_axes);
            changed |= done;
            done
        });
        changed
    });
}

/// Returns whether the layer's coordinates were rewritten.
fn fill_layer(layer: &mut Entries, defaults: &[Value], own_axes: bool) -> bool {
    let unset = |c: &Value| c.text() == Some("-");
    let Some(mut attr) = find(layer, "attr").cloned() else {
        return false;
    };
    let Some(entries) = entries_mut(&mut attr) else {
        return false;
    };
    let Some(mut coordinates) = find(entries, "coordinates").map(|c| items(c).to_vec()) else {
        return false;
    };
    if !coordinates.iter().any(unset) {
        return false;
    }
    coordinates.truncate(defaults.len());
    // All at their defaults on a smart glyph: the layer is one of its master's
    // settings, not an intermediate drawing.
    if own_axes && coordinates.iter().all(unset) {
        take(entries, "coordinates");
    } else {
        for (c, default) in coordinates.iter_mut().zip(defaults) {
            if unset(c) {
                *c = default.clone();
            }
        }
        put(
            entries,
            "coordinates",
            Value::built(Kind::Array(coordinates)),
        );
    }
    if entries.is_empty() {
        take(layer, "attr");
    } else {
        attr.rebuild();
        put(layer, "attr", attr);
    }
    true
}

/// `v3`, a font in format 3, as format 4.
pub(crate) fn from_v3(v3: &Value) -> Value {
    let mut root = v3.clone();
    newer(&mut root);
    if let Some(e) = entries_mut(&mut root) {
        put(e, ".appVersion", quoted("4012"));
        put(e, ".formatVersion", atom("4"));
        if let Some(name) = take(e, "familyName").and_then(|v| v.text().map(str::to_string)) {
            if find(e, "properties")
                .and_then(|p| property(p, "familyNames"))
                .is_none()
            {
                add_property(e, "familyNames", &name);
            }
        }
        each(e, "instances", |instance| {
            let Some(name) = take(instance, "name").and_then(|v| v.text().map(str::to_string))
            else {
                return false;
            };
            // The name is the default style name, also over a property that
            // still holds the one from before a rename.
            match find(instance, "properties").and_then(|p| property(p, "styleNames")) {
                None => add_property(instance, "styleNames", &name),
                Some(old) if old != name => set_default(instance, "styleNames", &name),
                Some(_) => {}
            }
            true
        });
    }
    root.rebuild();
    root
}

/// Whether `root` has a "Color Palettes" custom parameter.
pub(crate) fn has_palettes_parameter(root: &Value) -> bool {
    root.get("customParameters")
        .is_some_and(|p| items(p).iter().any(is_palettes_parameter))
}

/// The colour palettes of a format 4 file are a key of their own. Puts the colours
/// of a "Color Palettes" parameter saved beside it back into it, and takes the key
/// out when the palettes were `removed`.
pub(crate) fn keep_palettes(root: &mut Value, removed: bool) {
    let Some(e) = entries_mut(root) else {
        return;
    };
    if find(e, "palettes").is_none() {
        return;
    }
    if removed {
        take(e, "palettes");
        root.rebuild();
        return;
    }
    let mut colors = None;
    each_list(e, "customParameters", |list| {
        let at = list.iter().position(is_palettes_parameter)?;
        colors = list.remove(at).get("value").cloned();
        Some(())
    });
    if find(e, "customParameters").is_some_and(|p| items(p).is_empty()) {
        take(e, "customParameters");
    }
    let Some(colors) = colors else {
        root.rebuild();
        return;
    };
    let colors = items(&colors).to_vec();
    let Some(palettes) = e.iter_mut().find(|(k, _)| k == "palettes") else {
        return;
    };
    set_palettes(&mut palettes.1, &colors);
    root.rebuild();
}

/// Puts `colors`, a list of palettes, into the value of a `palettes` key.
fn set_palettes(palettes: &mut Value, colors: &[Value]) {
    let list = match &mut palettes.kind {
        Kind::Array(list) => list,
        Kind::Dict(d) => match d.iter_mut().find(|(k, _)| k == "palettes") {
            Some((_, v)) => {
                set_palettes(v, colors);
                palettes.rebuild();
                return;
            }
            None => return,
        },
        _ => return,
    };
    let had = list.len();
    list.truncate(colors.len());
    for (palette, colors) in list.iter_mut().zip(colors) {
        match &mut palette.kind {
            Kind::Dict(d) => put(d, "colors", colors.clone()),
            _ => *palette = colors.clone(),
        }
        palette.rebuild();
    }
    for colors in colors.iter().skip(had) {
        list.push(Value::built(Kind::Dict(vec![(
            "colors".into(),
            colors.clone(),
        )])));
    }
    palettes.rebuild();
}

/// The colour lists of a `palettes` value, as format 3's "Color Palettes" has them.
fn older_palettes(e: &mut Entries) {
    let Some(palettes) = find(e, "palettes") else {
        return;
    };
    let list = match &palettes.kind {
        Kind::Dict(_) => palettes.get("palettes").map(items).unwrap_or(&[]),
        _ => items(palettes),
    };
    let colors: Vec<Value> = list
        .iter()
        .map(|p| {
            let mut colors = p.get("colors").unwrap_or(p).clone();
            if let Kind::Array(list) = &mut colors.kind {
                for c in list {
                    scale(c, to_byte);
                }
            }
            colors.rebuild();
            colors
        })
        .collect();
    if colors.is_empty() {
        return;
    }
    let parameter = Value::built(Kind::Dict(vec![
        ("name".into(), string("Color Palettes")),
        ("value".into(), Value::built(Kind::Array(colors))),
    ]));
    let mut params = find(e, "customParameters")
        .map(|p| items(p).to_vec())
        .unwrap_or_default();
    if !params.iter().any(is_palettes_parameter) {
        params.push(parameter);
        put(e, "customParameters", Value::built(Kind::Array(params)));
    }
}

fn is_palettes_parameter(p: &Value) -> bool {
    p.get("name").and_then(Value::text) == Some("Color Palettes")
}

/// Rewrites what format 4 writes its own way, everywhere in `v`. Returns whether
/// anything changed.
fn older(v: &mut Value, unread: &mut BTreeSet<&'static str>) -> bool {
    let changed = match &mut v.kind {
        Kind::Atom {
            text,
            quoted: false,
        } if text == ":true" || text == ":false" => {
            *text = if text == ":true" { "1" } else { "0" }.into();
            true
        }
        Kind::Atom { .. } | Kind::Data(_) => false,
        Kind::Array(list) => {
            let mut changed = false;
            for item in list {
                changed |= older(item, unread);
            }
            changed
        }
        Kind::Dict(d) => {
            let palettes = d
                .iter()
                .any(|(k, x)| k == "name" && x.text() == Some("Color Palettes"));
            let mut changed = false;
            for (key, value) in d.iter_mut() {
                // Plug-ins' own data is theirs.
                if key == "userData" {
                    continue;
                }
                changed |= match key.as_str() {
                    "nodes" => older_nodes(value, unread),
                    "shapes" => older_shapes(value, unread) | older(value, unread),
                    "color" | "fillColor" | "strokeColor" => {
                        if items(value).first().and_then(Value::text) == Some("p") {
                            unread.insert("palette colour references");
                        }
                        scale(value, to_byte) | older(value, unread)
                    }
                    "gradient" => older_gradient(value, unread) | older(value, unread),
                    "value" if palettes => scale_palettes(value, to_byte),
                    "strokePos" => match number(value) {
                        Some(p) => {
                            *value = decimal((1.0 - p) / 2.0);
                            true
                        }
                        None => {
                            unread.insert("strokes set by expressions");
                            false
                        }
                    },
                    "strokeWidth" | "strokeHeight" => {
                        if number(value).is_none() {
                            unread.insert("strokes set by expressions");
                        }
                        false
                    }
                    "lineCapStart" | "lineCapEnd" => {
                        if number(value).is_some_and(|n| n > 3.0) {
                            unread.insert("line caps");
                        }
                        false
                    }
                    "coordinates" => {
                        if items(value).iter().any(|c| c.text() == Some("-")) {
                            unread.insert("layers at an axis's default");
                        }
                        false
                    }
                    "gradientColors" => {
                        unread.insert("shared gradient colours");
                        false
                    }
                    _ => older(value, unread),
                };
            }
            // A glyph with axes of its own is a smart glyph without the format 3 settings.
            if find(d, "glyphname").is_some()
                && find(d, "axes").is_some()
                && find(d, "partsSettings").is_none()
            {
                unread.insert("smart glyph axes");
            }
            changed
        }
    };
    if changed {
        v.rebuild();
    }
    changed
}

/// Takes out the shapes format 3 has no form for.
fn older_shapes(shapes: &mut Value, unread: &mut BTreeSet<&'static str>) -> bool {
    let Kind::Array(list) = &mut shapes.kind else {
        return false;
    };
    let before = list.len();
    list.retain(|s| {
        s.get("nodes").is_some() || s.get("ref").is_some() || s.get("closed").is_some()
    });
    if list.len() == before {
        return false;
    }
    unread.insert("shape groups and image shapes");
    shapes.rebuild();
    true
}

/// Format 3 nodes are lines, curves and quadratic curves, smooth or not.
fn older_nodes(nodes: &mut Value, unread: &mut BTreeSet<&'static str>) -> bool {
    let Kind::Array(list) = &mut nodes.kind else {
        return false;
    };
    let mut changed = false;
    for node in list {
        let Kind::Array(parts) = &mut node.kind else {
            continue;
        };
        if parts.get(3).is_some_and(|a| a.get("hoi").is_some()) {
            unread.insert("higher-order interpolation");
        }
        let Some(Kind::Atom { text, .. }) = parts.get_mut(2).map(|p| &mut p.kind) else {
            continue;
        };
        let mut letters = text.chars();
        let kind = match letters.next() {
            Some(k @ ('l' | 'c' | 'q' | 'o')) => k,
            Some('m') => 'l',
            _ => {
                unread.insert("quartic, Hobby and spiral curves");
                'c'
            }
        };
        // Tangent points are smooth; orientation and locks don't change the outline.
        let smooth = kind != 'o' && letters.any(|c| c == 's' || c == 't');
        let plain = if smooth {
            format!("{kind}s")
        } else {
            kind.to_string()
        };
        if *text != plain {
            *text = plain;
            parts[2].rebuild();
            node.rebuild();
            changed = true;
        }
    }
    if changed {
        nodes.rebuild();
    }
    changed
}

fn older_gradient(gradient: &mut Value, unread: &mut BTreeSet<&'static str>) -> bool {
    let mut changed = false;
    if let Some(e) = entries_mut(gradient) {
        match find(e, "type").and_then(Value::text) {
            Some("radial") => {
                put(e, "type", atom("circle"));
                changed = true;
            }
            Some("conic") => {
                unread.insert("conic gradients");
            }
            _ => {}
        }
        changed |= each_list(e, "colors", |stops| {
            for stop in stops {
                if let Kind::Array(pair) = &mut stop.kind {
                    if let Some(color) = pair.first_mut() {
                        scale(color, to_byte);
                        stop.rebuild();
                    }
                }
            }
            Some(())
        });
    }
    if changed {
        gradient.rebuild();
    }
    changed
}

/// The reverse of [`older`] for what Kernest and format 3 files write.
fn newer(v: &mut Value) -> bool {
    let changed = match &mut v.kind {
        Kind::Atom { .. } | Kind::Data(_) => false,
        Kind::Array(list) => {
            let mut changed = false;
            for item in list {
                changed |= newer(item);
            }
            changed
        }
        Kind::Dict(d) => {
            let palettes = d
                .iter()
                .any(|(k, x)| k == "name" && x.text() == Some("Color Palettes"));
            let mut changed = false;
            for (key, value) in d.iter_mut() {
                if key == "userData" {
                    continue;
                }
                changed |= match key.as_str() {
                    "color" | "fillColor" | "strokeColor" => scale(value, to_fraction),
                    "gradient" => newer_gradient(value),
                    "value" if palettes => scale_palettes(value, to_fraction),
                    "strokePos" => match number(value) {
                        Some(p) => {
                            *value = decimal(1.0 - 2.0 * p);
                            true
                        }
                        None => false,
                    },
                    _ => newer(value),
                };
            }
            changed
        }
    };
    if changed {
        v.rebuild();
    }
    changed
}

fn newer_gradient(gradient: &mut Value) -> bool {
    let mut changed = false;
    if let Some(e) = entries_mut(gradient) {
        if find(e, "type").and_then(Value::text) == Some("circle") {
            put(e, "type", atom("radial"));
            changed = true;
        }
        changed |= each_list(e, "colors", |stops| {
            for stop in stops {
                if let Kind::Array(pair) = &mut stop.kind {
                    if let Some(color) = pair.first_mut() {
                        scale(color, to_fraction);
                        stop.rebuild();
                    }
                }
            }
            Some(())
        });
    }
    if changed {
        gradient.rebuild();
    }
    changed
}

fn to_byte(n: f64) -> f64 {
    (n * 255.0).round()
}

fn to_fraction(n: f64) -> f64 {
    // Four decimals hold every one of the 256 steps.
    (n / 255.0 * 10_000.0).round() / 10_000.0
}

/// Rescales a colour, a list of two to five numbers. A colour label (a single
/// number) and anything else is left alone.
fn scale(color: &mut Value, by: fn(f64) -> f64) -> bool {
    let Kind::Array(parts) = &mut color.kind else {
        return false;
    };
    if !(2..=5).contains(&parts.len()) {
        return false;
    }
    let Some(numbers) = parts.iter().map(number).collect::<Option<Vec<_>>>() else {
        return false;
    };
    // Format 4 colours never pass 1; one that does is already in steps.
    if by(1.0) == 255.0 && numbers.iter().any(|n| *n > 1.0) {
        return false;
    }
    for (part, n) in parts.iter_mut().zip(numbers) {
        *part = decimal(by(n));
    }
    color.rebuild();
    true
}

/// A "Color Palettes" value: palettes of colours.
fn scale_palettes(value: &mut Value, by: fn(f64) -> f64) -> bool {
    let Kind::Array(palettes) = &mut value.kind else {
        return false;
    };
    let mut changed = false;
    for palette in palettes {
        if let Kind::Array(colors) = &mut palette.kind {
            let mut any = false;
            for c in colors {
                any |= scale(c, by);
            }
            if any {
                palette.rebuild();
                changed = true;
            }
        }
    }
    if changed {
        value.rebuild();
    }
    changed
}

fn number(v: &Value) -> Option<f64> {
    v.text()?.parse().ok()
}

fn decimal(n: f64) -> Value {
    atom(&n.to_string())
}

fn atom(text: &str) -> Value {
    Value::built(Kind::Atom {
        text: text.into(),
        quoted: false,
    })
}

fn quoted(text: &str) -> Value {
    Value::built(Kind::Atom {
        text: text.into(),
        quoted: true,
    })
}

/// A string as Glyphs writes it: quoted unless it is a plain word that can't be
/// read as a number.
fn string(s: &str) -> Value {
    let plain = !s.is_empty()
        && s.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.'));
    if plain {
        atom(s)
    } else {
        quoted(s)
    }
}

fn items(v: &Value) -> &[Value] {
    match &v.kind {
        Kind::Array(list) => list,
        _ => &[],
    }
}

fn entries_mut(v: &mut Value) -> Option<&mut Entries> {
    match &mut v.kind {
        Kind::Dict(d) => Some(d),
        _ => None,
    }
}

fn find<'a>(e: &'a Entries, key: &str) -> Option<&'a Value> {
    e.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

fn take(e: &mut Entries, key: &str) -> Option<Value> {
    let at = e.iter().position(|(k, _)| k == key)?;
    Some(e.remove(at).1)
}

/// Sets `key`, adding it where the keys' order puts it.
fn put(e: &mut Entries, key: &str, value: Value) {
    match e.iter_mut().find(|(k, _)| k == key) {
        Some((_, v)) => *v = value,
        None => {
            let at = e
                .iter()
                .position(|(k, _)| k.as_str() > key)
                .unwrap_or(e.len());
            e.insert(at, (key.to_string(), value));
        }
    }
}

/// Runs `change` on the list `key` holds, and marks it rewritten if it says so.
fn each_list(
    e: &mut Entries,
    key: &str,
    change: impl FnOnce(&mut Vec<Value>) -> Option<()>,
) -> bool {
    let Some((_, value)) = e.iter_mut().find(|(k, _)| k == key) else {
        return false;
    };
    let Kind::Array(list) = &mut value.kind else {
        return false;
    };
    if change(list).is_none() {
        return false;
    }
    value.rebuild();
    true
}

/// Runs `change` on each dictionary of the list `key` holds.
fn each(e: &mut Entries, key: &str, mut change: impl FnMut(&mut Entries) -> bool) {
    each_list(e, key, |list| {
        let mut changed = false;
        for item in list {
            if entries_mut(item).is_some_and(&mut change) {
                item.rebuild();
                changed = true;
            }
        }
        changed.then_some(())
    });
}

/// The default-language text of a list of `{language, value}` entries.
fn default_of(values: &Value) -> Option<String> {
    default_value(values).map(str::to_string)
}

pub(crate) fn default_value(values: &Value) -> Option<&str> {
    let list = items(values);
    let tagged = |tag: &str| {
        list.iter()
            .find(|v| v.get("language").and_then(Value::text) == Some(tag))
    };
    ["dflt", "default", "ENG"]
        .iter()
        .find_map(|tag| tagged(tag))
        .or_else(|| list.first())?
        .get("value")?
        .text()
}

/// The default text of the `properties` entry named `key`.
fn property(properties: &Value, key: &str) -> Option<String> {
    let entry = items(properties)
        .iter()
        .find(|p| p.get("key").and_then(Value::text) == Some(key))?;
    match entry.get("value") {
        Some(v) => v.text().map(str::to_string),
        None => default_of(entry.get("values")?),
    }
}

/// Whether the `properties` entry named `key` has values in named languages.
fn localized(properties: &Value, key: &str) -> bool {
    items(properties)
        .iter()
        .filter(|p| p.get("key").and_then(Value::text) == Some(key))
        .any(|p| {
            p.get("values").is_some_and(|all| {
                items(all).iter().any(|v| {
                    !matches!(
                        v.get("language").and_then(Value::text),
                        Some("dflt" | "default")
                    )
                })
            })
        })
}

/// Sets the default text of the `properties` entry named `key`.
fn set_default(e: &mut Entries, key: &str, name: &str) {
    each_list(e, "properties", |list| {
        let entry = list
            .iter_mut()
            .find(|p| p.get("key").and_then(Value::text) == Some(key))?;
        let fields = entries_mut(entry)?;
        if find(fields, "value").is_some() {
            put(fields, "value", string(name));
        } else {
            let values = &mut fields.iter_mut().find(|(k, _)| k == "values")?.1;
            let Kind::Array(all) = &mut values.kind else {
                return None;
            };
            let at = ["dflt", "default", "ENG"]
                .iter()
                .find_map(|tag| {
                    all.iter()
                        .position(|v| v.get("language").and_then(Value::text) == Some(tag))
                })
                .unwrap_or(0);
            let one = all.get_mut(at)?;
            put(entries_mut(one)?, "value", string(name));
            // Each edited level is written again, not copied from the file.
            one.rebuild();
            values.rebuild();
        }
        entry.rebuild();
        Some(())
    });
}

fn drop_property(e: &mut Entries, key: &str) {
    each_list(e, "properties", |list| {
        list.retain(|p| p.get("key").and_then(Value::text) != Some(key));
        Some(())
    });
    if find(e, "properties").is_some_and(|p| items(p).is_empty()) {
        take(e, "properties");
    }
}

fn add_property(e: &mut Entries, key: &str, name: &str) {
    let value = Value::built(Kind::Dict(vec![
        ("language".into(), atom("dflt")),
        ("value".into(), string(name)),
    ]));
    let property = Value::built(Kind::Dict(vec![
        ("key".into(), atom(key)),
        ("values".into(), Value::built(Kind::Array(vec![value]))),
    ]));
    let mut list = find(e, "properties")
        .map(|p| items(p).to_vec())
        .unwrap_or_default();
    list.push(property);
    put(e, "properties", Value::built(Kind::Array(list)));
}
