//! Writing the Glyphs 2 form of a `.glyphs` file (SMO-464): the Glyphs 3 text is
//! rewritten key by key. What Glyphs 2 has no form for is left out; saving compares
//! a round trip and says so before that happens.

use crate::plist::{Kind, Value};

type Entries = Vec<(String, Value)>;

// Glyphs 2 names instance classes: weight 100 to 900, width 1 to 9.
const WEIGHT_CLASSES: [&str; 9] = [
    "Thin",
    "ExtraLight",
    "Light",
    "Regular",
    "Medium",
    "SemiBold",
    "Bold",
    "ExtraBold",
    "Black",
];
const WIDTH_CLASSES: [&str; 9] = [
    "Ultra Condensed",
    "Extra Condensed",
    "Condensed",
    "SemiCondensed",
    "Medium (normal)",
    "Semi Expanded",
    "Expanded",
    "Extra Expanded",
    "Ultra Expanded",
];

const AXIS_VALUES: [&str; 3] = ["weightValue", "widthValue", "customValue"];
const INSTANCE_AXIS_VALUES: [&str; 3] = [
    "interpolationWeight",
    "interpolationWidth",
    "interpolationCustom",
];

/// The Glyphs 2 text for a font written as `v3`.
pub fn from_v3(v3: &str) -> Result<String, String> {
    let root = Value::parse(v3)?;
    let axes = list(root.get("axes"));
    if axes.len() > 3 {
        return Err("Glyphs 2 files hold at most three axes.".into());
    }
    let metrics = list(root.get("metrics"));
    let stems = list(root.get("stems"));
    let mut params: Vec<Value> = list(root.get("customParameters")).to_vec();
    let mut out: Entries = Vec::new();
    for (key, value) in entries(Some(&root)) {
        match key.as_str() {
            ".appVersion" => put(&mut out, ".appVersion", quoted("1357")),
            ".formatVersion" | "metrics" | "stems" | "customParameters" | "kerningRTL" => {}
            "axes" => {
                let axes = list(Some(value))
                    .iter()
                    .map(|a| {
                        let mut e = Vec::new();
                        for (from, to) in [("name", "Name"), ("tag", "Tag"), ("hidden", "Hidden")] {
                            if let Some(v) = a.get(from) {
                                put(&mut e, to, v.clone());
                            }
                        }
                        dict(e)
                    })
                    .collect();
                params.insert(0, parameter("Axes", array(axes)));
            }
            "properties" => names(value, &mut out, &mut params),
            "settings" => out.extend(entries(Some(value)).iter().cloned()),
            "fontMaster" => {
                let masters = list(Some(value))
                    .iter()
                    .map(|m| master(m, metrics, stems))
                    .collect();
                put(&mut out, key, array(masters));
            }
            "instances" => {
                // Glyphs 2 has no variable font settings, only the variable
                // font's family and file names.
                if let Some(setting) = list(Some(value)).iter().find(|i| is_variable(i)) {
                    variable_names(setting, &mut params);
                }
                let instances = list(Some(value))
                    .iter()
                    .filter(|i| !is_variable(i))
                    .map(instance)
                    .collect();
                put(&mut out, key, array(instances));
            }
            "kerningLTR" => put(&mut out, "kerning", value.clone()),
            "kerningVertical" => put(&mut out, "vertKerning", value.clone()),
            "glyphs" => {
                let glyphs = list(Some(value)).iter().map(glyph).collect();
                put(&mut out, key, array(glyphs));
            }
            _ => put(&mut out, key, value.clone()),
        }
    }
    put(&mut out, "customParameters", array(params));
    out.sort_by(|a, b| a.0.cmp(&b.0));
    let mut text = String::new();
    dict(out).write(&mut text);
    text.push('\n');
    Ok(text)
}

fn list(v: Option<&Value>) -> &[Value] {
    match v.map(|v| &v.kind) {
        Some(Kind::Array(items)) => items,
        _ => &[],
    }
}

fn entries(v: Option<&Value>) -> &[(String, Value)] {
    match v.map(|v| &v.kind) {
        Some(Kind::Dict(d)) => d,
        _ => &[],
    }
}

fn dict(e: Entries) -> Value {
    Value::built(Kind::Dict(e))
}

fn array(items: Vec<Value>) -> Value {
    Value::built(Kind::Array(items))
}

fn string(s: impl Into<String>) -> Value {
    let text = s.into();
    let quoted = text.is_empty()
        || !text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'));
    Value::built(Kind::Atom { text, quoted })
}

fn quoted(s: &str) -> Value {
    Value::built(Kind::Atom {
        text: s.into(),
        quoted: true,
    })
}

fn put(out: &mut Entries, key: &str, value: Value) {
    out.push((key.to_string(), value));
}

fn parameter(name: &str, value: Value) -> Value {
    dict(vec![("name".into(), string(name)), ("value".into(), value)])
}

/// `(a,b,…)` as Glyphs 2 writes points and matrices: `"{a, b}"`.
fn braced(values: &[String]) -> Value {
    quoted(&format!("{{{}}}", values.join(", ")))
}

fn texts(v: &Value) -> Vec<String> {
    list(Some(v))
        .iter()
        .filter_map(|v| v.text().map(str::to_string))
        .collect()
}

fn number(v: Option<&Value>) -> Option<f64> {
    v?.text()?.parse().ok()
}

/// The default-language value of a `properties` entry.
fn default_value(p: &Value) -> Option<&Value> {
    p.get("value").or_else(|| {
        list(p.get("values"))
            .iter()
            .find(|v| v.get("language").and_then(Value::text) == Some("dflt"))?
            .get("value")
    })
}

/// Glyphs 3's `properties`: Glyphs 2 has a few as keys and the rest as parameters.
fn names(properties: &Value, out: &mut Entries, params: &mut Vec<Value>) {
    for p in list(Some(properties)) {
        let (Some(key), Some(value)) = (p.get("key").and_then(Value::text), default_value(p))
        else {
            continue;
        };
        let top = match key {
            "copyrights" => Some("copyright"),
            "designers" => Some("designer"),
            "manufacturers" => Some("manufacturer"),
            "designerURL" | "manufacturerURL" => Some(key),
            _ => None,
        };
        if let Some(top) = top {
            put(out, top, value.clone());
            continue;
        }
        // The default family name is a key of its own; only the others are kept here.
        if key == "familyNames" {
            let others: Vec<Value> = list(p.get("values"))
                .iter()
                .filter(|v| v.get("language").and_then(Value::text) != Some("dflt"))
                .cloned()
                .collect();
            params.push(parameter("Localized Family Names", array(others)));
            continue;
        }
        let name = match key {
            "descriptions" => "description",
            "licenses" => "license",
            "trademarks" => "trademark",
            "sampleTexts" => "sampleText",
            "variableStyleNames" => "variableStyleName",
            other => other,
        };
        if !params
            .iter()
            .any(|e| e.get("name").and_then(Value::text) == Some(name))
        {
            params.push(parameter(name, value.clone()));
        }
    }
}

fn master(m: &Value, metrics: &[Value], stems: &[Value]) -> Value {
    let mut out = Vec::new();
    for (key, value) in entries(Some(m)) {
        match key.as_str() {
            "axesValues" => {
                for (name, v) in AXIS_VALUES.iter().zip(list(Some(value))) {
                    put(&mut out, name, v.clone());
                }
            }
            "metricValues" => {
                let mut zones = Vec::new();
                for (def, v) in metrics.iter().zip(list(Some(value))) {
                    let pos = v.get("pos").and_then(Value::text).unwrap_or("0");
                    let name = match def.get("type").and_then(Value::text) {
                        Some("ascender") => Some("ascender"),
                        Some("cap height") => Some("capHeight"),
                        Some("x-height") => Some("xHeight"),
                        Some("descender") => Some("descender"),
                        Some("italic angle") => Some("italicAngle"),
                        _ => None,
                    };
                    if let Some(name) = name {
                        put(&mut out, name, string(pos));
                    }
                    if let Some(over) = v.get("over").and_then(Value::text) {
                        zones.push(braced(&[pos.to_string(), over.to_string()]));
                    }
                }
                if !zones.is_empty() {
                    put(&mut out, "alignmentZones", array(zones));
                }
            }
            "stemValues" => {
                let (mut across, mut down) = (Vec::new(), Vec::new());
                for (def, v) in stems.iter().zip(list(Some(value))) {
                    if number(def.get("horizontal")) == Some(1.0) {
                        across.push(v.clone());
                    } else {
                        down.push(v.clone());
                    }
                }
                for (name, list) in [("horizontalStems", across), ("verticalStems", down)] {
                    if !list.is_empty() {
                        put(&mut out, name, array(list));
                    }
                }
            }
            // Glyphs 2 names a master from its weight, width and custom names.
            "name" => {
                if value.text() != Some("Regular") {
                    put(&mut out, "custom", value.clone());
                }
            }
            "guides" => put(&mut out, "guideLines", guides(value)),
            _ => put(&mut out, key, value.clone()),
        }
    }
    dict(out)
}

fn is_variable(instance: &Value) -> bool {
    instance.get("type").and_then(Value::text) == Some("variable")
}

fn variable_names(setting: &Value, params: &mut Vec<Value>) {
    let family = list(setting.get("properties"))
        .iter()
        .find(|p| p.get("key").and_then(Value::text) == Some("familyNames"))
        .and_then(default_value);
    let file = list(setting.get("customParameters"))
        .iter()
        .find(|p| p.get("name").and_then(Value::text) == Some("fileName"))
        .and_then(|p| p.get("value"));
    for (name, value) in [
        ("Variable Font Family Name", family),
        ("Variable Font File Name", file),
    ] {
        if let Some(value) = value {
            params.push(parameter(name, value.clone()));
        }
    }
}

fn instance(i: &Value) -> Value {
    let mut out = Vec::new();
    let mut params: Vec<Value> = list(i.get("customParameters")).to_vec();
    for (key, value) in entries(Some(i)) {
        match key.as_str() {
            "axesValues" => {
                for (name, v) in INSTANCE_AXIS_VALUES.iter().zip(list(Some(value))) {
                    put(&mut out, name, v.clone());
                }
            }
            "customParameters" => {}
            "exports" => put(&mut out, "active", value.clone()),
            "weightClass" | "widthClass" => {
                let (names, step) = if key == "weightClass" {
                    (&WEIGHT_CLASSES, 100)
                } else {
                    (&WIDTH_CLASSES, 1)
                };
                let name = value
                    .text()
                    .and_then(|v| v.parse::<usize>().ok())
                    .filter(|v| v % step == 0)
                    .and_then(|v| names.get((v / step).checked_sub(1)?));
                // A number between two names is a parameter instead.
                match name {
                    Some(name) => put(&mut out, key, string(*name)),
                    None => params.push(parameter(key, value.clone())),
                }
            }
            "properties" => {
                for p in list(Some(value)) {
                    let (Some(key), Some(value)) =
                        (p.get("key").and_then(Value::text), default_value(p))
                    else {
                        continue;
                    };
                    let name = match key {
                        "familyNames" => "familyName",
                        "postscriptFullNames" => "postscriptFullName",
                        "styleMapFamilyNames" => "styleMapFamilyName",
                        "compatibleFullNames" => "compatibleFullName",
                        "variableStyleNames" => "variableStyleName",
                        other => other,
                    };
                    params.push(parameter(name, value.clone()));
                    let others: Vec<Value> = list(p.get("values"))
                        .iter()
                        .filter(|v| v.get("language").and_then(Value::text) != Some("dflt"))
                        .cloned()
                        .collect();
                    if key == "familyNames" && !others.is_empty() {
                        params.push(parameter("Localized Family Names", array(others)));
                    }
                }
            }
            _ => put(&mut out, key, value.clone()),
        }
    }
    if !params.is_empty() {
        put(&mut out, "customParameters", array(params));
    }
    dict(out)
}

fn glyph(g: &Value) -> Value {
    let mut out = Vec::new();
    for (key, value) in entries(Some(g)) {
        match key.as_str() {
            "unicode" => {
                let codes = match value.text() {
                    Some(one) => vec![one.to_string()],
                    None => texts(value),
                };
                let hex: Vec<String> = codes
                    .iter()
                    .filter_map(|c| c.parse::<u32>().ok())
                    .map(|c| format!("{c:04X}"))
                    .collect();
                let joined = hex.join(",");
                put(
                    &mut out,
                    key,
                    if hex.len() > 1 {
                        quoted(&joined)
                    } else {
                        string(joined)
                    },
                );
            }
            "kernLeft" => put(&mut out, "leftKerningGroup", value.clone()),
            "kernRight" => put(&mut out, "rightKerningGroup", value.clone()),
            "kernTop" => put(&mut out, "topKerningGroup", value.clone()),
            "kernBottom" => put(&mut out, "bottomKerningGroup", value.clone()),
            "layers" => {
                let layers = list(Some(value)).iter().map(layer).collect();
                put(&mut out, key, array(layers));
            }
            _ => put(&mut out, key, value.clone()),
        }
    }
    dict(out)
}

fn layer(l: &Value) -> Value {
    let mut out: Entries = Vec::new();
    // Entries added to `userData`, and the name an intermediate or alternate layer
    // carries its place in.
    let mut data: Entries = entries(l.get("userData")).to_vec();
    let mut name: Option<String> = None;
    let paths_before = path_numbers(l);
    for (key, value) in entries(Some(l)) {
        match key.as_str() {
            "shapes" => shapes(value, &mut out),
            "anchors" => put(&mut out, key, anchors(value)),
            "guides" => put(&mut out, "guideLines", guides(value)),
            "annotations" => put(&mut out, key, positioned(value)),
            "background" => {
                let mut bg = Vec::new();
                for (key, value) in entries(Some(value)) {
                    match key.as_str() {
                        "shapes" => shapes(value, &mut bg),
                        "anchors" => put(&mut bg, key, anchors(value)),
                        _ => put(&mut bg, key, value.clone()),
                    }
                }
                put(&mut out, key, dict(bg));
            }
            "hints" => put(&mut out, key, hints(value, &paths_before)),
            "metricLeft" => put(&mut out, "leftMetricsKey", value.clone()),
            "metricRight" => put(&mut out, "rightMetricsKey", value.clone()),
            "metricWidth" => put(&mut out, "widthMetricsKey", value.clone()),
            "partSelection" => put(&mut data, "PartSelection", value.clone()),
            "userData" => {}
            "attr" => {
                let mut rest = Vec::new();
                for (key, value) in entries(Some(value)) {
                    match key.as_str() {
                        "coordinates" => name = Some(format!("{{{}}}", texts(value).join(", "))),
                        // Only the first axis, from one side, has a Glyphs 2 form.
                        "axisRules" => {
                            let rule = list(Some(value)).first();
                            name = rule.and_then(|r| {
                                let text = |k: &str| r.get(k).and_then(Value::text);
                                text("min")
                                    .map(|v| format!("[{v}]"))
                                    .or_else(|| text("max").map(|v| format!("]{v}]")))
                            });
                        }
                        _ => put(&mut rest, key, value.clone()),
                    }
                }
                if !rest.is_empty() {
                    put(&mut out, key, dict(rest));
                }
            }
            _ => put(&mut out, key, value.clone()),
        }
    }
    if let Some(name) = name {
        out.retain(|(k, _)| k != "name");
        put(&mut out, "name", quoted(&name));
    }
    if !data.is_empty() {
        put(&mut out, "userData", dict(data));
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    dict(out)
}

/// For each shape of a layer, the number of paths before it: Glyphs 2 hints count
/// paths, Glyphs 3 hints count shapes.
fn path_numbers(l: &Value) -> Vec<usize> {
    let mut n = 0;
    list(l.get("shapes"))
        .iter()
        .map(|s| {
            let at = n;
            if s.get("ref").is_none() {
                n += 1;
            }
            at
        })
        .collect()
}

/// Glyphs 3's `shapes` as Glyphs 2's `components` and `paths`.
fn shapes(value: &Value, out: &mut Entries) {
    let (mut paths, mut components) = (Vec::new(), Vec::new());
    for s in list(Some(value)) {
        if s.get("ref").is_some() {
            components.push(component(s));
        } else {
            paths.push(path(s));
        }
    }
    if !components.is_empty() {
        put(out, "components", array(components));
    }
    if !paths.is_empty() {
        put(out, "paths", array(paths));
    }
}

fn path(p: &Value) -> Value {
    let mut out = Vec::new();
    for (key, value) in entries(Some(p)) {
        if key != "nodes" {
            put(&mut out, key, value.clone());
            continue;
        }
        let nodes = list(Some(value))
            .iter()
            .map(|n| {
                // A node's userData (pen points) goes inside its string.
                let mut data = String::new();
                if let Some(d) = list(Some(n)).get(3) {
                    data.push(' ');
                    d.write(&mut data);
                }
                let n = texts(n);
                let [x, y, kind] = [0, 1, 2].map(|i| n.get(i).map_or("", String::as_str));
                let smooth = if kind.ends_with('s') { " SMOOTH" } else { "" };
                let kind = match kind.trim_end_matches('s') {
                    "l" => "LINE",
                    "c" => "CURVE",
                    "q" => "QCURVE",
                    _ => "OFFCURVE",
                };
                quoted(&format!("{x} {y} {kind}{smooth}{data}"))
            })
            .collect();
        put(&mut out, key, array(nodes));
    }
    dict(out)
}

fn component(c: &Value) -> Value {
    let pair = |key: &str, dflt: f64| -> [f64; 2] {
        let v = list(c.get(key));
        [0, 1].map(|i| number(v.get(i)).unwrap_or(dflt))
    };
    let mut out = Vec::new();
    for (key, value) in entries(Some(c)) {
        match key.as_str() {
            "ref" => put(&mut out, "name", value.clone()),
            "pos" | "scale" | "angle" => {}
            _ => put(&mut out, key, value.clone()),
        }
    }
    let [dx, dy] = pair("pos", 0.0);
    let [sx, sy] = pair("scale", 1.0);
    let (sin, cos) = number(c.get("angle")).unwrap_or(0.0).to_radians().sin_cos();
    let matrix = [cos * sx, sin * sx, -sin * sy, cos * sy, dx, dy];
    if matrix != [1.0, 0.0, 0.0, 1.0, 0.0, 0.0] {
        // Five decimals, as Glyphs writes them: a right angle stays a right angle.
        let values: Vec<String> = matrix
            .iter()
            .map(|v| crate::glyphs_write::num((v * 1e5).round() / 1e5 + 0.0))
            .collect();
        put(&mut out, "transform", braced(&values));
    }
    dict(out)
}

/// A dictionary's `pos = (x,y)` as `position = "{x, y}"`.
fn positioned(value: &Value) -> Value {
    let items = list(Some(value))
        .iter()
        .map(|item| {
            let mut out: Entries = entries(Some(item))
                .iter()
                .map(|(k, v)| match k.as_str() {
                    "pos" => ("position".to_string(), braced(&texts(v))),
                    _ => (k.clone(), v.clone()),
                })
                .collect();
            out.sort_by(|a, b| a.0.cmp(&b.0));
            dict(out)
        })
        .collect();
    array(items)
}

fn anchors(value: &Value) -> Value {
    positioned(value)
}

fn guides(value: &Value) -> Value {
    positioned(value)
}

/// Hints with their node numbers in Glyphs 2's form.
fn hints(value: &Value, paths_before: &[usize]) -> Value {
    let node = |v: &Value| -> Value {
        let mut n = texts(v);
        if n.len() < 2 {
            return v.clone();
        }
        // (shape, node) pairs; a corner on an extra node has two.
        for at in (0..n.len()).step_by(2) {
            if let Some(p) = n[at].parse().ok().and_then(|s: usize| paths_before.get(s)) {
                n[at] = p.to_string();
            }
        }
        if n.len() == 2 {
            braced(&n)
        } else {
            array(n.into_iter().map(string).collect())
        }
    };
    let items = list(Some(value))
        .iter()
        .map(|h| {
            dict(
                entries(Some(h))
                    .iter()
                    .map(|(k, v)| {
                        let v = match k.as_str() {
                            "origin" | "target" | "other1" | "other2" => node(v),
                            "scale" => braced(&texts(v)),
                            _ => v.clone(),
                        };
                        (k.clone(), v)
                    })
                    .collect(),
            )
        })
        .collect();
    array(items)
}
