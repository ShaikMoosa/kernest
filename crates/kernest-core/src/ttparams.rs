//! Font-level TrueType hinting (SMO-498, Handbook 14.2 and 14.5): the `TTFZones` and
//! `TTFStems` master parameters, and the switches and limits that steer how manual
//! hints compile. The lists stay custom parameters, in the form Glyphs writes, so they
//! survive a trip through Kernest and `.glyphs` unchanged.

use std::collections::BTreeMap;

use plist::Value;
use serde::{Deserialize, Serialize};

use crate::{CustomParameter, Font, Master};

type R<T> = Result<T, String>;

pub const ZONES: &str = "TTFZones";
pub const STEMS: &str = "TTFStems";
pub const BLUE_FUZZ: &str = "TTFBlueFuzz";
pub const SUPPRESS_BELOW: &str = "TTFOvershootSuppressionBelowPPM";
/// The handbook spells it both ways.
pub const ROUNDING: [&str; 2] = ["TTZoneRoundingThreshold", "TTFZoneRoundingThreshold"];
pub const MIN_DISTANCE: [&str; 2] = ["TTMinimumDistance", "TTFMinimumDistance"];
pub const DONT_PRESERVE_DIAGONALS: &str = "TTFDontPreserveDiagonals";
pub const FAMILY_THRESHOLD: &str = "TTFFamilyZonesThreshold";
pub const IGNORE_VERTICAL: &str = "Ignore Vertical Hints";
pub const EXPORT_HINTS: &str = "Export TrueType Hints";
pub const MAIN_MASTER: &str = "Get Hints From Master";

/// The settings a font, master or export style can set (not the two lists).
pub const SETTINGS: &[&str] = &[
    BLUE_FUZZ,
    SUPPRESS_BELOW,
    ROUNDING[0],
    ROUNDING[1],
    MIN_DISTANCE[0],
    MIN_DISTANCE[1],
    DONT_PRESERVE_DIAGONALS,
    FAMILY_THRESHOLD,
    IGNORE_VERTICAL,
    EXPORT_HINTS,
];

/// Delta steps at chosen sizes, by design location ("{20, 130, 0, 0, 0, 0}") and
/// then by ppem. A step is in eighths of a pixel: 8 is one pixel up, -8 one down.
pub type Deltas = BTreeMap<String, BTreeMap<u16, i32>>;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtZone {
    pub name: String,
    pub position: f64,
    /// Positive: a top zone; negative: a bottom zone.
    pub size: f64,
    /// Another zone this one keeps its rounded distance to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<String>,
    /// Which glyphs the zone is for, as a predicate (`name CONTAINS ".dnom"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub deltas: Deltas,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TtStem {
    pub name: String,
    /// A horizontal stem, measured up and down.
    pub horizontal: bool,
    pub width: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub deltas: Deltas,
}

/// The first switched-on parameter with one of `names`, its quotes removed.
pub fn value(params: &[CustomParameter], names: &[&str]) -> Option<String> {
    params
        .iter()
        .find(|p| !p.disabled && names.contains(&p.name.as_str()))
        .map(|p| crate::exportparams::plain(&p.value).trim().to_string())
}

pub fn number(params: &[CustomParameter], names: &[&str]) -> Option<f64> {
    value(params, names)?
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
}

/// A yes/no parameter; `None` where it isn't set.
pub fn flag(params: &[CustomParameter], name: &str) -> Option<bool> {
    let v = value(params, &[name])?;
    Some(!matches!(v.as_str(), "0" | "false" | "NO" | "no" | ""))
}

/// The master manual hints are taken from, when the font names one.
pub fn main_master(font: &Font) -> Option<&Master> {
    let id = value(&font.info.custom_parameters, &[MAIN_MASTER])?;
    font.masters.iter().find(|m| m.id == id || m.name == id)
}

/// The master whose lists hold the deltas and filters, and whose hints count.
pub fn delta_master(font: &Font) -> Option<&Master> {
    main_master(font).or_else(|| font.masters.first())
}

/// Reads Glyphs' property list text. The `plist` crate turns down bare number
/// keys, which is how a `.glyphs` file's delta sizes arrive, and empty lists.
fn parse(text: &str) -> Option<Value> {
    let mut chars = text.chars().peekable();
    let v = read_value(&mut chars, 0)?;
    skip_space(&mut chars);
    chars.next().is_none().then_some(v)
}

type Chars<'a> = std::iter::Peekable<std::str::Chars<'a>>;

fn skip_space(c: &mut Chars) {
    while c.next_if(|c| c.is_whitespace()).is_some() {}
}

fn read_value(c: &mut Chars, depth: usize) -> Option<Value> {
    if depth > 16 {
        return None;
    }
    skip_space(c);
    match *c.peek()? {
        '{' => {
            c.next();
            let mut out = plist::Dictionary::new();
            loop {
                skip_space(c);
                if c.next_if_eq(&'}').is_some() {
                    return Some(Value::Dictionary(out));
                }
                let key = read_string(c)?;
                skip_space(c);
                c.next_if_eq(&'=')?;
                let value = read_value(c, depth + 1)?;
                skip_space(c);
                c.next_if_eq(&';')?;
                out.insert(key, value);
            }
        }
        '(' => {
            c.next();
            let mut out = Vec::new();
            loop {
                skip_space(c);
                if c.next_if_eq(&')').is_some() {
                    return Some(Value::Array(out));
                }
                out.push(read_value(c, depth + 1)?);
                skip_space(c);
                c.next_if_eq(&',');
            }
        }
        _ => read_string(c).map(Value::String),
    }
}

fn read_string(c: &mut Chars) -> Option<String> {
    skip_space(c);
    let mut out = String::new();
    if c.next_if_eq(&'"').is_none() {
        while let Some(ch) = c.next_if(|c| !c.is_whitespace() && !"{}()=;,\"".contains(*c)) {
            out.push(ch);
        }
        return (!out.is_empty()).then_some(out);
    }
    loop {
        match c.next()? {
            '"' => return Some(out),
            '\\' => match c.next()? {
                'n' => out.push('\n'),
                't' => out.push('\t'),
                // An octal escape, such as \012.
                d @ '0'..='7' => {
                    let mut code = d.to_digit(8)?;
                    for _ in 0..2 {
                        if let Some(n) = c.next_if(|c| c.is_digit(8)) {
                            code = code * 8 + n.to_digit(8)?;
                        }
                    }
                    out.push(char::from_u32(code)?);
                }
                other => out.push(other),
            },
            ch => out.push(ch),
        }
    }
}

fn text_of(v: &Value) -> Option<String> {
    v.as_string()
        .map(str::to_string)
        .or_else(|| v.as_signed_integer().map(|i| i.to_string()))
        .or_else(|| v.as_real().map(|f| f.to_string()))
}

fn number_of(v: &Value) -> Option<f64> {
    text_of(v)?
        .trim()
        .parse()
        .ok()
        .filter(|v: &f64| v.is_finite())
}

fn deltas_of(v: Option<&Value>, out: &mut Deltas) {
    let Some(by_location) = v.and_then(Value::as_dictionary) else {
        return;
    };
    for (location, sizes) in by_location {
        for (ppem, step) in sizes.as_dictionary().into_iter().flatten() {
            if let (Ok(ppem), Some(step)) = (ppem.trim().parse::<u16>(), number_of(step)) {
                out.entry(location.clone())
                    .or_default()
                    .insert(ppem, step.clamp(-64.0, 64.0) as i32);
            }
        }
    }
}

/// One list entry: its own keys, plus those Glyphs put in an `options` string.
struct Entry {
    keys: plist::Dictionary,
    options: plist::Dictionary,
}

impl Entry {
    fn new(v: &Value) -> Option<Self> {
        let keys = v.as_dictionary()?.clone();
        let options = keys
            .get("options")
            .and_then(Value::as_string)
            .and_then(parse)
            .and_then(Value::into_dictionary)
            .unwrap_or_default();
        Some(Self { keys, options })
    }

    fn get(&self, key: &str) -> Option<&Value> {
        self.keys.get(key).or_else(|| self.options.get(key))
    }

    fn text(&self, key: &str) -> Option<String> {
        self.get(key).and_then(text_of).filter(|s| !s.is_empty())
    }

    fn number(&self, key: &str) -> f64 {
        self.get(key).and_then(number_of).unwrap_or(0.0)
    }

    fn deltas(&self) -> Deltas {
        let mut out = Deltas::new();
        deltas_of(self.options.get("delta"), &mut out);
        deltas_of(self.keys.get("deltas"), &mut out);
        out
    }
}

fn entries(params: &[CustomParameter], name: &str) -> Option<Vec<Entry>> {
    let p = params.iter().find(|p| !p.disabled && p.name == name)?;
    let list = parse(&p.value)?.into_array()?;
    Some(list.iter().filter_map(Entry::new).collect())
}

/// The `TTFZones` of a master's (or the font's) parameters, if it has them.
pub fn zones(params: &[CustomParameter]) -> Option<Vec<TtZone>> {
    Some(
        entries(params, ZONES)?
            .iter()
            .map(|e| TtZone {
                name: e.text("name").unwrap_or_default(),
                position: e.number("pos"),
                size: e.number("size"),
                align: e.text("alignToZone"),
                filter: e.text("filter"),
                deltas: e.deltas(),
            })
            .collect(),
    )
}

pub fn stems(params: &[CustomParameter]) -> Option<Vec<TtStem>> {
    Some(
        entries(params, STEMS)?
            .iter()
            .map(|e| TtStem {
                name: e.text("name").unwrap_or_default(),
                horizontal: e.get("horizontal").and_then(number_of) == Some(1.0),
                width: e.number("width"),
                filter: e.text("filter"),
                deltas: e.deltas(),
            })
            .collect(),
    )
}

/// A string as Glyphs writes it: bare when it can be, quoted otherwise.
fn quoted(s: &str) -> String {
    let bare = !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_')
        // A bare number would read back as a number.
        && s.parse::<f64>().is_err();
    if bare {
        s.to_string()
    } else {
        format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
    }
}

fn deltas_text(deltas: &Deltas) -> Option<String> {
    let mut out = String::from("{\n");
    let mut any = false;
    for (location, sizes) in deltas {
        let sizes: Vec<_> = sizes.iter().filter(|(_, &step)| step != 0).collect();
        if sizes.is_empty() {
            continue;
        }
        any = true;
        out.push_str(&format!("{} = {{\n", quoted(location)));
        for (ppem, step) in sizes {
            out.push_str(&format!("\"{ppem}\" = \"{step}\";\n"));
        }
        out.push_str("};\n");
    }
    out.push('}');
    any.then_some(out)
}

fn list_text(items: impl Iterator<Item = Vec<(&'static str, String)>>) -> String {
    let dicts: Vec<String> = items
        .map(|mut keys| {
            keys.sort_by_key(|k| k.0);
            let body: String = keys.iter().map(|(k, v)| format!("{k} = {v};\n")).collect();
            format!("{{\n{body}}}")
        })
        .collect();
    format!("(\n{}\n)", dicts.join(",\n"))
}

pub fn zones_text(zones: &[TtZone]) -> String {
    list_text(zones.iter().map(|z| {
        let mut keys = vec![
            ("name", quoted(&z.name)),
            ("pos", z.position.to_string()),
            ("size", z.size.to_string()),
        ];
        if let Some(a) = z.align.as_deref().filter(|a| !a.is_empty()) {
            let options = format!("{{\nalignToZone = {};\n}}", quoted(a));
            keys.push(("options", quoted(&options)));
        }
        if let Some(f) = z.filter.as_deref().filter(|f| !f.is_empty()) {
            keys.push(("filter", quoted(f)));
        }
        if let Some(d) = deltas_text(&z.deltas) {
            keys.push(("deltas", d));
        }
        keys
    }))
}

pub fn stems_text(stems: &[TtStem]) -> String {
    list_text(stems.iter().map(|s| {
        let mut keys = vec![
            ("horizontal", u8::from(s.horizontal).to_string()),
            ("name", quoted(&s.name)),
            ("width", s.width.to_string()),
        ];
        if let Some(f) = s.filter.as_deref().filter(|f| !f.is_empty()) {
            keys.push(("filter", quoted(f)));
        }
        if let Some(d) = deltas_text(&s.deltas) {
            keys.push(("deltas", d));
        }
        keys
    }))
}

fn unique(taken: &mut std::collections::BTreeSet<String>, name: String) -> String {
    let mut out = name.clone();
    let mut n = 2;
    while !taken.insert(out.clone()) {
        out = format!("{name} {n}");
        n += 1;
    }
    out
}

/// The master's PostScript zones and stems as TrueType ones ("Get PS values").
pub fn from_postscript(master: &Master) -> (Vec<TtZone>, Vec<TtStem>) {
    let m = &master.metrics;
    let named = |position: f64| {
        [
            ("baseline", 0.0),
            ("xHeight", m.x_height),
            ("capHeight", m.cap_height),
            ("ascender", m.ascender),
            ("descender", m.descender),
        ]
        .into_iter()
        .find(|(_, at)| *at == position)
        .map(|(n, _)| n.to_string())
        .unwrap_or_else(|| format!("zone {position}"))
    };
    // Names must differ, and two PostScript values may share one.
    let mut taken = std::collections::BTreeSet::new();
    let zones = master
        .alignment_zones
        .iter()
        .map(|z| TtZone {
            name: unique(&mut taken, named(z.position)),
            position: z.position,
            size: z.size,
            ..Default::default()
        })
        .collect();
    taken.clear();
    let stems = master
        .stems
        .iter()
        .map(|s| TtStem {
            name: unique(&mut taken, s.name.clone()),
            horizontal: s.horizontal,
            width: s.value,
            ..Default::default()
        })
        .collect();
    (zones, stems)
}

fn check_names<'a>(names: impl Iterator<Item = &'a str>, empty: &str, twice: &str) -> R<()> {
    let mut seen = std::collections::BTreeSet::new();
    for n in names {
        if n.trim().is_empty() {
            return Err(empty.into());
        }
        if !seen.insert(n) {
            return Err(twice.into());
        }
    }
    Ok(())
}

/// Puts `value` in the master's parameter `name`, or takes the parameter away.
fn put(params: &mut Vec<CustomParameter>, name: &str, value: Option<String>) {
    let at = params.iter().position(|p| p.name == name);
    params.retain(|p| p.name != name);
    if let Some(value) = value {
        let p = CustomParameter {
            name: name.into(),
            value,
            disabled: false,
        };
        params.insert(at.unwrap_or(params.len()).min(params.len()), p);
    }
}

fn master_mut<'a>(font: &'a mut Font, id: &str) -> R<&'a mut Master> {
    font.masters
        .iter_mut()
        .find(|m| m.id == id)
        .ok_or_else(|| format!("No master with id \"{id}\""))
}

/// Replaces a master's TrueType zones; `None` goes back to its PostScript zones.
/// An empty `master_id` sets the font's family zones.
pub fn set_zones(font: &Font, master_id: &str, zones: Option<&[TtZone]>) -> R<Font> {
    if let Some(zones) = zones {
        check_names(
            zones.iter().map(|z| z.name.as_str()),
            "Every TrueType zone needs a name.",
            "Two TrueType zones have the same name.",
        )?;
        if zones
            .iter()
            .any(|z| !z.position.is_finite() || !z.size.is_finite())
        {
            return Err("Zone positions and sizes must be numbers.".into());
        }
    }
    let mut f = font.clone();
    let params = if master_id.is_empty() {
        &mut f.info.custom_parameters
    } else {
        &mut master_mut(&mut f, master_id)?.custom_parameters
    };
    put(params, ZONES, zones.map(zones_text));
    Ok(f)
}

/// Replaces a master's TrueType stems; `None` goes back to its PostScript stems.
/// Manual hints that name a stem by its place keep naming the same one.
pub fn set_stems(font: &Font, master_id: &str, list: Option<&[TtStem]>) -> R<Font> {
    if let Some(list) = list {
        check_names(
            list.iter().map(|s| s.name.as_str()),
            "Every stem needs a name.",
            "Two TrueType stems have the same name.",
        )?;
        if list.iter().any(|s| !s.width.is_finite() || s.width <= 0.0) {
            return Err("Stem widths must be greater than 0.".into());
        }
    }
    let mut f = font.clone();
    let main = delta_master(font).filter(|m| m.id == master_id);
    put(
        &mut master_mut(&mut f, master_id)?.custom_parameters,
        STEMS,
        list.map(stems_text),
    );
    // Hints count stems by place in the main master's list: its TrueType stems,
    // or its PostScript ones without those.
    if let Some(master) = main {
        let postscript: Vec<&str> = master.stems.iter().map(|s| s.name.as_str()).collect();
        let had = stems(&master.custom_parameters);
        let names = |l: &'_ [TtStem]| l.iter().map(|s| s.name.clone()).collect::<Vec<_>>();
        let own = || postscript.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let old = had.as_deref().map_or_else(own, names);
        let new = list.map_or_else(own, names);
        // In the same list, a stem renamed where it stands is still the same stem.
        let renames = had.is_some() && list.is_some() && old.len() == new.len();
        let moved: Vec<Option<i64>> = old
            .iter()
            .enumerate()
            .map(|(i, name)| {
                new.iter()
                    .position(|n| n == name)
                    .or_else(|| (renames && !old.contains(&new[i])).then_some(i))
                    .map(|j| j as i64)
            })
            .collect();
        if moved.iter().enumerate().any(|(i, j)| *j != Some(i as i64)) {
            for g in &mut f.glyphs {
                for l in &mut g.layers {
                    for h in &mut l.tt_hints {
                        if let Some(i) = h.stem.and_then(|i| usize::try_from(i).ok()) {
                            if let Some(to) = moved.get(i) {
                                h.stem = *to;
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(f)
}

/// A design location as a delta key: the axis values in axis order, to six places.
pub fn location_key(font: &Font, location: &BTreeMap<String, f64>) -> String {
    let mut values: Vec<String> = font
        .axes
        .iter()
        .map(|a| {
            location
                .get(&a.tag)
                .copied()
                .unwrap_or(a.default)
                .to_string()
        })
        .collect();
    values.resize(values.len().max(6), "0".into());
    format!("{{{}}}", values.join(", "))
}

/// The delta steps written for `location`, matching keys by their numbers.
pub fn deltas_at(
    font: &Font,
    deltas: &Deltas,
    location: &BTreeMap<String, f64>,
) -> Vec<(u16, i32)> {
    let numbers = |key: &str| -> Vec<f64> {
        let mut v: Vec<f64> = key
            .trim_matches(['{', '}'])
            .split(',')
            .filter_map(|n| n.trim().parse().ok())
            .collect();
        v.resize(v.len().max(6), 0.0);
        v
    };
    let want = numbers(&location_key(font, location));
    deltas
        .iter()
        .find(|(k, _)| numbers(k) == want)
        .map(|(_, sizes)| sizes.iter().map(|(&p, &s)| (p, s)).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn param(name: &str, value: &str) -> CustomParameter {
        CustomParameter {
            name: name.into(),
            value: value.into(),
            disabled: false,
        }
    }

    #[test]
    fn zones_read_as_glyphs_writes_them_and_round_trip() {
        let text = r#"(
{
deltas = {
"{20, 130, 0, 0, 0, 0}" = {
"25" = "-8";
};
};
name = capHeight;
pos = 700;
size = 13;
},
{
filter = "name CONTAINS \".dnom\"";
name = "d nom";
options = "{\nalignToZone = capHeight;\ndelta = {\n\"{1, 0, 0, 0, 0, 0}\" = {\n\"18\" = \"8\";\n};\n};\n}";
pos = -10;
size = -12.5;
}
)"#;
        let z = zones(&[param(ZONES, text)]).unwrap();
        assert_eq!((z.len(), z[0].position, z[0].size), (2, 700.0, 13.0));
        assert_eq!(z[0].deltas["{20, 130, 0, 0, 0, 0}"][&25], -8);
        assert_eq!(z[1].align.as_deref(), Some("capHeight"));
        assert_eq!(z[1].filter.as_deref(), Some("name CONTAINS \".dnom\""));
        assert_eq!(z[1].deltas["{1, 0, 0, 0, 0, 0}"][&18], 8);
        let again = zones(&[param(ZONES, &zones_text(&z))]).unwrap();
        assert_eq!(again, z);
    }

    #[test]
    fn stems_round_trip() {
        let s = vec![
            TtStem {
                name: "*a".into(),
                horizontal: true,
                width: 60.0,
                ..Default::default()
            },
            TtStem {
                name: "12".into(),
                horizontal: false,
                width: 80.0,
                filter: Some("category == \"Number\"".into()),
                deltas: [("{4}".to_string(), [(12, -8)].into())].into(),
            },
        ];
        assert_eq!(stems(&[param(STEMS, &stems_text(&s))]).unwrap(), s);
        let none = stems(&[param(STEMS, &stems_text(&[]))]);
        assert_eq!(none, Some(Vec::new()));
        assert!(stems(&[]).is_none());
    }

    #[test]
    fn editing_the_lists_keeps_hints_on_their_stem() {
        let mut f = crate::sample::sample_font();
        let id = f.masters[0].id.clone();
        let stem = |name: &str| TtStem {
            name: name.into(),
            horizontal: true,
            width: 80.0,
            ..Default::default()
        };
        f = set_stems(&f, &id, Some(&[stem("a"), stem("b")])).unwrap();
        let hint = crate::TtHint {
            kind: crate::TtHintKind::Stem,
            horizontal: true,
            origin: [0, 0],
            target: Some([0, 1]),
            direction: None,
            other1: None,
            other2: None,
            rounding: Default::default(),
            stem: Some(1),
            triple: false,
            extra: String::new(),
        };
        f.glyph_mut("H").unwrap().layer_mut(&id).unwrap().tt_hints = vec![hint];
        let of = |f: &Font| f.glyph("H").unwrap().layer(&id).unwrap().tt_hints[0].stem;
        let removed = set_stems(&f, &id, Some(&[stem("b")])).unwrap();
        assert_eq!(of(&removed), Some(0));
        let renamed = set_stems(&f, &id, Some(&[stem("a"), stem("c")])).unwrap();
        assert_eq!(of(&renamed), Some(1));
        let gone = set_stems(&f, &id, Some(&[stem("a")])).unwrap();
        assert_eq!(of(&gone), None);
        assert!(set_stems(&f, &id, Some(&[stem("a"), stem("a")])).is_err());
        // Between the PostScript list and the TrueType one, hints follow the name.
        let ps = |name: &str| crate::Stem {
            name: name.into(),
            horizontal: true,
            value: 80.0,
        };
        let mut only = f.clone();
        only.masters[0].custom_parameters.clear();
        only.masters[0].stems = vec![ps("x"), ps("b")];
        let added = set_stems(&only, &id, Some(&[stem("b")])).unwrap();
        assert_eq!(of(&added), Some(0));
        let other = set_stems(&only, &id, Some(&[stem("c"), stem("d")])).unwrap();
        assert_eq!(of(&other), None);
        let mut both = f.clone();
        both.masters[0].stems = vec![ps("b")];
        assert_eq!(of(&set_stems(&both, &id, None).unwrap()), Some(0));
        let back = set_stems(&f, &id, None).unwrap();
        assert!(stems(&back.masters[0].custom_parameters).is_none());
    }

    #[test]
    fn postscript_values_get_names_of_their_own() {
        let mut f = crate::sample::sample_font();
        let zone = crate::Zone {
            position: 0.0,
            size: -10.0,
        };
        f.masters[0].alignment_zones = vec![zone, zone];
        let (zones, _) = from_postscript(&f.masters[0]);
        let names: Vec<_> = zones.iter().map(|z| z.name.as_str()).collect();
        assert_eq!(names, ["baseline", "baseline 2"]);
    }

    #[test]
    fn a_fonts_setting_leaves_the_masters_own() {
        let mut f = crate::sample::sample_font();
        f.info.custom_parameters = vec![param(BLUE_FUZZ, "2")];
        f.masters[0].custom_parameters = vec![param(BLUE_FUZZ, "5")];
        let (out, _, _) = crate::exportparams::apply(&f, &f.info.custom_parameters);
        assert_eq!(
            number(&out.masters[0].custom_parameters, &[BLUE_FUZZ]),
            Some(5.0)
        );
        // A style's setting takes the place of both.
        let (out, _, _) = crate::exportparams::apply(&f, &[param(BLUE_FUZZ, "3")]);
        assert_eq!(number(&out.info.custom_parameters, &[BLUE_FUZZ]), Some(3.0));
        assert!(out.masters[0].custom_parameters.is_empty());
    }

    #[test]
    fn settings_read_numbers_and_switches() {
        let p = [param(BLUE_FUZZ, "\"2\""), param(IGNORE_VERTICAL, "0")];
        assert_eq!(number(&p, &[BLUE_FUZZ]), Some(2.0));
        assert_eq!(flag(&p, IGNORE_VERTICAL), Some(false));
        assert_eq!(flag(&p, EXPORT_HINTS), None);
    }
}
