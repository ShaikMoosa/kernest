//! Saving a `.glyphs` file (format 2, 3 or 4) or a `.glyphspackage` back where it came
//! from (SMO-464).
//!
//! Kernest doesn't model everything a Glyphs file holds (plug-in `userData`, saved
//! tabs, and so on), so a save is a three-way merge: the file as it was read, what
//! Kernest writes for the font as it was opened, and what it writes now. Where the
//! last two agree, the file keeps its own text.

use std::collections::{BTreeSet, HashMap};
use std::fmt::Write as _;
use std::path::Path;

use kernest_core::exportparams::NAME_PROPERTIES;
use kernest_core::Font;

use crate::glyphs4;
use crate::glyphs_package::{self, Package};
use crate::glyphs_write::{glyphs_source, glyphs_source_as, version_of};
use crate::plist::{Kind, Value};

/// What is kept from a `.glyphs` file while its font is being edited.
#[derive(Clone)]
pub struct InPlace {
    /// The file's text as last read or written.
    original: String,
    /// The font as that text was read.
    opened: Font,
    /// Kernest's master ids to the file's.
    masters: Vec<(String, String)>,
    /// The format version of `original`.
    version: u8,
    /// The files, when the source is a `.glyphspackage`; `original` is them joined.
    package: Option<Package>,
}

pub struct Saved {
    pub text: String,
    /// Set when the file's own extra data couldn't be carried over.
    pub warning: Option<String>,
    /// Said beside `warning`, so that each is one message.
    pub names_warning: Option<String>,
}

impl Saved {
    pub fn warnings(self) -> impl Iterator<Item = String> {
        self.warning.into_iter().chain(self.names_warning)
    }
}

impl InPlace {
    /// Keeps `text`, which was read as `font`. `None` for files that can't be saved
    /// in place: other format versions and anything Kernest can't pair up.
    pub fn new(text: String, font: &Font) -> Option<InPlace> {
        // What is linked from other files isn't part of this one.
        let font = &*kernest_core::linked::unlinked(font);
        let root = Value::parse(&text).ok()?;
        // Glyphs 2 files don't say their version.
        let version: u8 = match root.get(".formatVersion") {
            Some(v) => v.text()?.parse().ok()?,
            None => 2,
        };
        if !matches!(version, 2..=4) {
            return None;
        }
        // Saving over a file Kernest only partly reads could damage it: such a
        // font is opened as a new one and the file is left alone.
        if version == 4 && !glyphs4::to_v3(&root).unread.is_empty() {
            return None;
        }
        let Kind::Array(masters) = &root.get("fontMaster")?.kind else {
            return None;
        };
        if masters.len() != font.masters.len() {
            return None;
        }
        let masters = font
            .masters
            .iter()
            .zip(masters)
            .map(|(m, v)| Some((m.id.clone(), v.get("id")?.text()?.to_string())))
            .collect::<Option<Vec<_>>>()?;
        Some(InPlace {
            original: text,
            opened: font.clone(),
            masters,
            version,
            package: None,
        })
    }

    /// Keeps the source at `path`, a `.glyphs` file or a `.glyphspackage` folder,
    /// which was read as `font`.
    pub fn open(path: &Path, font: &Font) -> Option<InPlace> {
        if !path.is_dir() {
            return InPlace::new(std::fs::read_to_string(path).ok()?, font);
        }
        let package = Package::read(path).ok()?;
        let kept = InPlace::new(package.joined().ok()?, font)?;
        // Glyphs 2 has no packages.
        (kept.version >= 3).then_some(InPlace {
            package: Some(package),
            ..kept
        })
    }

    pub fn is_package(&self) -> bool {
        self.package.is_some()
    }

    /// Fails when `font` can't be saved back where it came from.
    pub fn can_save(&self, font: &Font) -> Result<(), String> {
        if self.package.is_some() && version_of(font) < 3 {
            return Err("A .glyphspackage holds Glyphs 3 or 4 files. Choose one of them in Font settings, or save a .glyphs copy.".into());
        }
        Ok(())
    }

    /// Writes `saved`, the text `save` gave for `font`, into the package at `path`.
    pub fn write_package(&self, path: &Path, saved: &str, font: &Font) -> Result<(), String> {
        self.can_save(font)?;
        let package = self.package.as_ref().ok_or("this source isn't a package")?;
        glyphs_package::write(path, &package.split(saved)?.1)
    }

    /// Whether `path` still holds what was last read or written.
    pub fn unchanged_on_disk(&self, path: &Path) -> bool {
        match &self.package {
            Some(package) => Package::read(path).is_ok_and(|p| p == *package),
            None => std::fs::read_to_string(path).is_ok_and(|t| t == self.original),
        }
    }

    /// The file's text for `font`.
    pub fn save(&self, font: &Font) -> Result<Saved, String> {
        // What is linked from other files isn't part of this one.
        let font = &*kernest_core::linked::unlinked(font);
        let version = version_of(font);
        let new = glyphs_source_as(font, version)?;
        // Formats 3 and 4 hold nearly the same: the file is rewritten in the other
        // one and then merged as usual, which keeps its other data.
        let (original, mut lost) = match (self.version, version) {
            (3, 4) => (
                Some(glyphs4::from_v3(&Value::parse(&self.original)?)),
                Vec::new(),
            ),
            (4, 3) => {
                let original = Value::parse(&self.original)?;
                let lost = only_v4(&original);
                (Some(glyphs4::to_v3(&original).root), lost)
            }
            (was, now) if was == now => (Some(Value::parse(&self.original)?), Vec::new()),
            _ => (None, Vec::new()),
        };
        let Some(original) = original else {
            return Ok(Saved {
                names_warning: None,
                text: self.converted(&new, font)?,
                warning: Some(format!(
                    "Saving as Glyphs {} rewrites the file: of the data Kernest doesn't edit, only saved tabs and the userData of the font, masters, instances, glyphs and layers are kept.",
                    version
                )),
            });
        };
        let warning = (!lost.is_empty()).then(|| {
            format!(
                "Glyphs 3 doesn't keep these parts of the file: {}.",
                std::mem::take(&mut lost).join("; ")
            )
        });
        match self.merged(&original, version, &new, font) {
            Ok((text, renamed)) => Ok(Saved {
                text,
                warning,
                names_warning: (!renamed.is_empty()).then(|| {
                    format!(
                        "The names in other languages of these instances weren't kept: {}.",
                        renamed.join(", ")
                    )
                }),
            }),
            Err(why) => Ok(Saved {
                names_warning: None,
                text: new,
                warning: Some(format!(
                    "Data in the file that Kernest doesn't edit couldn't be carried over ({why})."
                )),
            }),
        }
    }

    /// `new`, a file in the other format version, with the file's master ids and
    /// the data both versions hold the same way.
    fn converted(&self, new: &str, font: &Font) -> Result<String, String> {
        let original = Value::parse(&self.original)?;
        let mut out = Value::parse(new)?;
        self.file_ids(&mut out);
        keep(&mut out, &original, &["DisplayStrings"]);
        keep_user_data(&mut out, &original);
        drop_unwanted(&mut out, font);
        for list in ["fontMaster", "instances", "glyphs"] {
            keep_in_list(&mut out, &original, list, |item, was| {
                keep_user_data(item, was);
                keep_in_list(item, was, "layers", keep_user_data);
            });
        }
        let mut text = String::new();
        out.write(&mut text);
        text.push('\n');
        Ok(text)
    }

    /// Records that `text` was written for `font`.
    pub fn saved(&mut self, text: String, font: &Font) {
        // What is linked from other files isn't part of this one.
        let font = &*kernest_core::linked::unlinked(font);
        // The ids in the new file are the ones it was merged with.
        for m in &font.masters {
            if !self.masters.iter().any(|(k, _)| *k == m.id) {
                self.masters.push((m.id.clone(), m.id.clone()));
            }
        }
        let mut text = text;
        if let Some(package) = &self.package {
            // The text was split once already, to be written.
            if let Ok((package, _)) = package.split(&text) {
                // Format 4 names each new code file; the text has to know them too.
                if version_of(font) == 4 {
                    if let Ok(joined) = package.joined() {
                        text = joined;
                    }
                }
                self.package = Some(package);
            }
        }
        self.original = text;
        self.opened = font.clone();
        self.version = version_of(font);
    }

    /// `original`, the file in format `version`, after the edits that make it `new`,
    /// and the instances whose translated names it lost.
    fn merged(
        &self,
        original: &Value,
        version: u8,
        new: &str,
        font: &Font,
    ) -> Result<(String, Vec<String>), String> {
        let mut base = Value::parse(&glyphs_source_as(&self.opened, version)?)?;
        let mut now = Value::parse(new)?;
        self.file_ids(&mut base);
        self.file_ids(&mut now);
        for written in [&mut base, &mut now] {
            use_file_languages(written, original);
            keep_in_list(written, original, "instances", use_file_languages);
        }
        let mut merged = merge(original, &base, &now);
        keep_implied_order(&mut merged, original);
        if version == 2 {
            master_names(&mut merged, &base, &now);
        }
        if version == 4 {
            let removed =
                glyphs4::has_palettes_parameter(&base) && !glyphs4::has_palettes_parameter(&now);
            glyphs4::keep_palettes(&mut merged, removed);
        }
        drop_unwanted(&mut merged, font);
        let mut text = String::new();
        merged.write(&mut text);
        if self.original.ends_with('\n') {
            text.push('\n');
        }
        // The merged file must mean what Kernest would have written on its own.
        if text != self.original && manual(&reread(&text)?) != manual(&reread(new)?) {
            return Err("the merged file didn't read back the same".into());
        }
        Ok((text, lost_translations(original, &merged)))
    }

    /// Puts the file's master ids where Kernest writes its own.
    fn file_ids(&self, v: &mut Value) {
        let ids: HashMap<&str, &str> = self
            .masters
            .iter()
            .map(|(k, f)| (k.as_str(), f.as_str()))
            .collect();
        fn walk(v: &mut Value, key: &str, ids: &HashMap<&str, &str>) {
            // Strings keep their source text unless they are replaced.
            if let Kind::Atom { text, .. } = &mut v.kind {
                if matches!(key, "id" | "layerId" | "associatedMasterId") {
                    if let Some(id) = ids.get(text.as_str()) {
                        *text = (*id).to_string();
                        v.rebuild();
                    }
                }
                return;
            }
            v.rebuild();
            match &mut v.kind {
                Kind::Atom { .. } => {}
                Kind::Array(items) => items.iter_mut().for_each(|i| walk(i, key, ids)),
                Kind::Dict(entries) => {
                    let kerning = key.starts_with("kerning") || key == "vertKerning";
                    // Glyphs names a variable font's origin master by its id.
                    let origin = entries
                        .iter()
                        .any(|(k, v)| k == "name" && v.text() == Some("Variable Font Origin"));
                    for (k, value) in entries {
                        if kerning {
                            if let Some(id) = ids.get(k.as_str()) {
                                *k = (*id).to_string();
                            }
                        }
                        let k = if origin && k == "value" {
                            "id".to_string()
                        } else {
                            k.clone()
                        };
                        walk(value, &k, ids);
                    }
                }
                Kind::Data(_) => {}
            }
        }
        walk(v, "", &ids);
    }
}

/// A file without a `glyphOrder` parameter is in the order of its glyphs, which
/// the merge keeps, so none is added when glyphs are renamed or removed.
fn keep_implied_order(merged: &mut Value, original: &Value) {
    fn is_order(p: &Value) -> bool {
        p.get("name").and_then(Value::text) == Some("glyphOrder")
    }
    if let Some(Kind::Array(list)) = original.get("customParameters").map(|v| &v.kind) {
        if list.iter().any(is_order) {
            return;
        }
    }
    let Kind::Dict(entries) = &mut merged.kind else {
        return;
    };
    let Some((_, params)) = entries.iter_mut().find(|(k, _)| k == "customParameters") else {
        return;
    };
    let Kind::Array(list) = &mut params.kind else {
        return;
    };
    let before = list.len();
    list.retain(|p| !is_order(p));
    if list.len() == before {
        return;
    }
    if list.is_empty() {
        entries.retain(|(k, _)| k != "customParameters");
    } else {
        params.rebuild();
    }
    merged.rebuild();
}

/// A Glyphs 2 master is named by `weight`, `width` and `custom` together, so a
/// renamed one keeps only the `custom` Kernest writes.
fn master_names(merged: &mut Value, base: &Value, new: &Value) {
    fn find<'a>(root: &'a Value, id: &str) -> Option<&'a Value> {
        match &root.get("fontMaster")?.kind {
            Kind::Array(list) => list
                .iter()
                .find(|m| m.get("id").and_then(Value::text) == Some(id)),
            _ => None,
        }
    }
    let Kind::Dict(entries) = &mut merged.kind else {
        return;
    };
    let Some((_, masters)) = entries.iter_mut().find(|(k, _)| k == "fontMaster") else {
        return;
    };
    let mut changed = false;
    if let Kind::Array(list) = &mut masters.kind {
        for m in list {
            let Some(id) = m.get("id").and_then(Value::text).map(str::to_string) else {
                continue;
            };
            let name = |root| find(root, &id).and_then(|m| m.get("custom")?.text());
            if name(base) == name(new) {
                continue;
            }
            if let Kind::Dict(d) = &mut m.kind {
                d.retain(|(k, _)| k != "weight" && k != "width");
                m.rebuild();
                changed = true;
            }
        }
    }
    if changed {
        masters.rebuild();
        merged.rebuild();
    }
}

/// Kernest writes a naming property as its `dflt` language. Where the file has no
/// `dflt`, that is the one read from it (English, else the first), so the entry
/// takes that language and an edit changes it, not a second one beside it.
fn use_file_languages(into: &mut Value, from: &Value) {
    fn language(v: &Value) -> Option<&str> {
        v.get("language").and_then(Value::text)
    }
    fn values<'a>(properties: &'a Value, key: &str) -> Option<&'a [Value]> {
        let Kind::Array(list) = &properties.kind else {
            return None;
        };
        let entry = list
            .iter()
            .find(|p| p.get("key").and_then(Value::text) == Some(key))?;
        match &entry.get("values")?.kind {
            Kind::Array(values) => Some(values),
            _ => None,
        }
    }
    let Some(theirs) = from.get("properties") else {
        return;
    };
    let Kind::Dict(entries) = &mut into.kind else {
        return;
    };
    let Some((_, properties)) = entries.iter_mut().find(|(k, _)| k == "properties") else {
        return;
    };
    let Kind::Array(list) = &mut properties.kind else {
        return;
    };
    let mut changed = false;
    for entry in list {
        let Some(key) = entry.get("key").and_then(Value::text).map(str::to_string) else {
            continue;
        };
        if !NAME_PROPERTIES.iter().any(|(k, _)| *k == key) {
            continue;
        }
        let Some(old) = values(theirs, &key) else {
            continue;
        };
        let tags: BTreeSet<&str> = old.iter().filter_map(language).collect();
        let read = if tags.contains("ENG") {
            Some("ENG")
        } else {
            tags.first().copied()
        };
        let Some(read) = read.filter(|_| !tags.contains("dflt")) else {
            continue;
        };
        let Kind::Dict(fields) = &mut entry.kind else {
            continue;
        };
        let Some((_, mine)) = fields.iter_mut().find(|(k, _)| k == "values") else {
            continue;
        };
        let Kind::Array(mine_list) = &mut mine.kind else {
            continue;
        };
        for value in mine_list {
            let Kind::Dict(pair) = &mut value.kind else {
                continue;
            };
            let Some((_, tag)) = pair.iter_mut().find(|(k, _)| k == "language") else {
                continue;
            };
            if let Kind::Atom { text, .. } = &mut tag.kind {
                if text == "dflt" {
                    *text = read.to_string();
                    tag.rebuild();
                    value.rebuild();
                    changed = true;
                }
            }
        }
        mine.rebuild();
        entry.rebuild();
    }
    if changed {
        properties.rebuild();
        into.rebuild();
    }
}

/// Runs `each` on every item of the list `key` in `into` and its counterpart in
/// `from`.
fn keep_in_list(into: &mut Value, from: &Value, key: &str, each: impl Fn(&mut Value, &Value)) {
    let Some(Kind::Array(old)) = from.get(key).map(|v| &v.kind) else {
        return;
    };
    let Kind::Dict(entries) = &mut into.kind else {
        return;
    };
    let Some((_, list)) = entries.iter_mut().find(|(k, _)| k == key) else {
        return;
    };
    if let Kind::Array(items) = &mut list.kind {
        let pairs = pair(items, old);
        for (item, at) in items.iter_mut().zip(pairs) {
            if let Some(at) = at {
                each(item, &old[at]);
            }
        }
        list.rebuild();
        into.rebuild();
    }
}

/// Adds the `userData` `from` holds to `into`'s. What Kernest writes there itself
/// stays as it wrote it, including by leaving it out.
fn keep_user_data(into: &mut Value, from: &Value) {
    let Some(Kind::Dict(old)) = from.get("userData").map(|v| &v.kind) else {
        return;
    };
    let mut data = match into.get("userData").map(|v| &v.kind) {
        Some(Kind::Dict(d)) => d.clone(),
        _ => Vec::new(),
    };
    for (k, v) in old {
        let kernest = k.starts_with("com.kernest.") || k == "PartSelection";
        if !kernest && !data.iter().any(|(n, _)| n == k) {
            data.push((k.clone(), v.clone()));
        }
    }
    let Kind::Dict(entries) = &mut into.kind else {
        return;
    };
    if !data.is_empty() {
        entries.retain(|(k, _)| k != "userData");
        entries.push(("userData".to_string(), Value::built(Kind::Dict(data))));
        into.rebuild();
    }
}

/// Takes out what `Write DisplayStrings` and `Write lastChange` say not to write,
/// which carrying data over from the file would otherwise keep.
fn drop_unwanted(file: &mut Value, font: &Font) {
    let off = |name| kernest_core::displayparams::flag(font, name) == Some(false);
    let (tabs, dates) = (off("Write DisplayStrings"), off("Write lastChange"));
    if !tabs && !dates {
        return;
    }
    let Kind::Dict(top) = &mut file.kind else {
        return;
    };
    if tabs {
        top.retain(|(k, _)| k != "DisplayStrings");
    }
    if dates {
        for (_, list) in top.iter_mut().filter(|(k, _)| k == "glyphs") {
            if let Kind::Array(glyphs) = &mut list.kind {
                for g in glyphs {
                    if let Kind::Dict(d) = &mut g.kind {
                        d.retain(|(k, _)| k != "lastChange");
                        g.rebuild();
                    }
                }
            }
            list.rebuild();
        }
    }
    file.rebuild();
}

/// Sets `keys` of the dictionary `into` to what `from` holds for them.
fn keep(into: &mut Value, from: &Value, keys: &[&str]) {
    let Kind::Dict(entries) = &mut into.kind else {
        return;
    };
    for key in keys {
        if let Some(v) = from.get(key) {
            entries.retain(|(k, _)| k != key);
            entries.push((key.to_string(), v.clone()));
        }
    }
    into.rebuild();
}

/// `text` without the marks of generated code: an edited class or prefix loses its
/// mark in the file, though the comment saying so is still in Kernest's code.
fn manual(text: &str) -> String {
    round_noise(&text.replace("automatic = 1;\n", ""))
}

/// `text` with its long decimals cut to 9 places: a component's scale and angle are
/// worked out from its transform, and differ in the last digits from one read to
/// the next.
fn round_noise(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(dot) = rest.find('.') {
        let (head, tail) = rest.split_at(dot + 1);
        let digits = tail.bytes().take_while(u8::is_ascii_digit).count();
        let whole = head[..dot]
            .bytes()
            .rev()
            .take_while(u8::is_ascii_digit)
            .count();
        let start = dot - whole;
        match head[start..]
            .len()
            .checked_add(digits)
            .and_then(|n| rest.get(start..start + n)?.parse::<f64>().ok())
        {
            Some(v) if whole > 0 && digits > 9 => {
                out.push_str(&head[..start]);
                let _ = write!(out, "{v:.9}");
            }
            _ => {
                out.push_str(head);
                out.push_str(&tail[..digits]);
            }
        }
        rest = &tail[digits..];
    }
    out.push_str(rest);
    out
}

/// A style name that only repeats the instance's name is not data of its own:
/// format 4 has one place for the two, format 3 may have both.
fn drop_repeated_name(i: &mut kernest_core::Instance) {
    i.custom_parameters
        .retain(|p| !(p.name == "styleNames" && p.value == i.name));
}

fn drop_repeated_names(font: &mut Font) {
    font.instances.iter_mut().for_each(drop_repeated_name);
}

/// `text` as Kernest reads and writes it again.
fn reread(text: &str) -> Result<String, String> {
    let file = std::env::temp_dir().join(format!(
        "kernest-check-{}-{:?}.glyphs",
        std::process::id(),
        std::thread::current().id()
    ));
    std::fs::write(&file, text).map_err(|e| e.to_string())?;
    let read = crate::import(&file).map(|mut i| {
        drop_repeated_names(&mut i.font);
        glyphs_source(&i.font)
    });
    let _ = std::fs::remove_file(&file);
    read
}

/// The file's value after Kernest's view of it went from `base` to `new`.
fn merge(original: &Value, base: &Value, new: &Value) -> Value {
    if base.same(new) {
        return original.clone();
    }
    match (&original.kind, &base.kind, &new.kind) {
        (Kind::Dict(o), Kind::Dict(_), Kind::Dict(n)) => {
            let mut out: Vec<(String, Value)> = Vec::new();
            // The file's keys, in its order.
            for (k, value) in o {
                match (base.get(k), new.get(k)) {
                    (Some(b), Some(n)) => out.push((k.clone(), merge(value, b, n))),
                    // Kernest doesn't know the key.
                    (None, None) => out.push((k.clone(), value.clone())),
                    // Hints Kernest didn't read stay beside the ones now added.
                    (None, Some(n)) if k == "hints" => {
                        let none = Value::built(Kind::Array(Vec::new()));
                        out.push((k.clone(), merge(value, &none, n)));
                    }
                    (None, Some(n)) => out.push((k.clone(), n.clone())),
                    // Removing the last hint Kernest shows leaves those it can't.
                    (Some(_), None) if k == "hints" => {
                        out.extend(sidebearing_hints(value).map(|v| (k.clone(), v)));
                    }
                    // Kernest wrote it before and doesn't now: it was removed.
                    (Some(_), None) => {}
                }
            }
            // Edited code is no longer the generated one, or Glyphs would replace it.
            if base
                .get("code")
                .zip(new.get("code"))
                .is_some_and(|(b, n)| !b.same(n))
            {
                out.retain(|(k, _)| k != "automatic");
            }
            // Keys the file didn't have, unless Kernest always adds them.
            for (k, value) in n {
                if original.get(k).is_none() && !base.get(k).is_some_and(|b| b.same(value)) {
                    let at = out
                        .iter()
                        .position(|(other, _)| other > k)
                        .unwrap_or(out.len());
                    out.insert(at, (k.clone(), value.clone()));
                }
            }
            Value::built(Kind::Dict(out))
        }
        (Kind::Array(o), Kind::Array(b), Kind::Array(n)) => {
            let from_file = pair(o, b);
            let from_base = pair(n, b);
            let mut out: Vec<Value> = n
                .iter()
                .enumerate()
                .filter_map(|(i, value)| match from_base[i] {
                    Some(bi) => match from_file.iter().position(|p| *p == Some(bi)) {
                        Some(oi) => Some(merge(&o[oi], &b[bi], value)),
                        // Added by Kernest itself, not by an edit.
                        None => (!b[bi].same(value)).then(|| value.clone()),
                    },
                    None => Some(value.clone()),
                })
                .collect();
            // Entries Kernest didn't read stay where they were.
            for (i, value) in o.iter().enumerate() {
                if from_file[i].is_none() {
                    out.insert(i.min(out.len()), value.clone());
                }
            }
            Value::built(Kind::Array(out))
        }
        _ => new.clone(),
    }
}

/// The hints of the list `hints` that are anchored to a sidebearing, when it has any.
fn sidebearing_hints(hints: &Value) -> Option<Value> {
    let Kind::Array(items) = &hints.kind else {
        return None;
    };
    let kept: Vec<Value> = items
        .iter()
        .filter(|h| matches!(h.get("origin").and_then(Value::text), Some("lsb" | "rsb")))
        .cloned()
        .collect();
    (!kept.is_empty()).then(|| Value::built(Kind::Array(kept)))
}

/// For each of `items`, the entry of `others` it stands for: by name or id, then by
/// equal content, then in order when the same number are left on both sides.
fn pair(items: &[Value], others: &[Value]) -> Vec<Option<usize>> {
    let mut out = vec![None; items.len()];
    let mut taken = BTreeSet::new();
    for key in ["glyphname", "layerId", "id", "tag", "name", "key"] {
        // Each weight may hold a backup layer of the same name.
        let owner = |v: &'_ Value| {
            (key == "name")
                .then(|| v.get("associatedMasterId")?.text().map(str::to_string))
                .flatten()
        };
        let mut index: HashMap<(&str, Option<String>), Vec<usize>> = HashMap::new();
        for (j, v) in others.iter().enumerate() {
            if let Some(name) = named_by(v, key) {
                index.entry((name, owner(v))).or_default().push(j);
            }
        }
        for (i, v) in items.iter().enumerate() {
            if out[i].is_some() {
                continue;
            }
            let Some(same) = named_by(v, key).and_then(|t| index.get(&(t, owner(v)))) else {
                continue;
            };
            // Of several of one name, an equal one, or else the next in order.
            let mut free = same.iter().copied().filter(|j| !taken.contains(j));
            let found = free
                .clone()
                .find(|j| others[*j].same(v))
                .or_else(|| free.next());
            if let Some(j) = found {
                out[i] = Some(j);
                taken.insert(j);
            }
        }
    }
    // Equal content, then equal but for the name (a renamed glyph or master).
    for renamed in [false, true] {
        for (i, v) in items.iter().enumerate() {
            if out[i].is_none() {
                let mut found = (0..others.len()).filter(|j| {
                    !taken.contains(j)
                        && if renamed {
                            same_but_name(&others[*j], v)
                        } else {
                            others[*j].same(v)
                        }
                });
                let first = found.next();
                // Instances that differ only in name can't be told apart: taking
                // one would give it the other's translated names.
                let guess = renamed && style_name(v).is_some() && found.next().is_some();
                if let Some(j) = first.filter(|_| !guess) {
                    out[i] = Some(j);
                    taken.insert(j);
                }
            }
        }
    }
    let left: Vec<usize> = (0..items.len()).filter(|i| out[*i].is_none()).collect();
    let free: Vec<usize> = (0..others.len()).filter(|j| !taken.contains(j)).collect();
    if left.len() == free.len() {
        for (i, j) in left.into_iter().zip(free) {
            out[i] = Some(j);
        }
    }
    out
}

/// What `v` holds under `key`. A format 4 instance has no `name` key: its name is
/// its style name.
fn named_by<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    if let Some(found) = v.get(key) {
        return found.text();
    }
    if key != "name" {
        return None;
    }
    style_name(v)
}

fn is_style_names(property: &Value) -> bool {
    property.get("key").and_then(Value::text) == Some("styleNames")
}

/// The default style name in the `properties` of an instance.
fn style_name(v: &Value) -> Option<&str> {
    let Kind::Array(properties) = &v.get("properties")?.kind else {
        return None;
    };
    let style = properties.iter().find(|p| is_style_names(p))?;
    glyphs4::default_value(style.get("values")?)
}

fn same_but_name(a: &Value, b: &Value) -> bool {
    let (Kind::Dict(x), Kind::Dict(y)) = (&a.kind, &b.kind) else {
        return false;
    };
    let named = |k: &str| matches!(k, "glyphname" | "name");
    // A format 4 instance is named by a property, the others by a key.
    let others = |v: &Value| -> Vec<Value> {
        match v.get("properties").map(|p| &p.kind) {
            Some(Kind::Array(list)) => list
                .iter()
                .filter(|p| !is_style_names(p))
                .cloned()
                .collect(),
            _ => Vec::new(),
        }
    };
    let same_properties = || {
        let (p, q) = (others(a), others(b));
        p.len() == q.len() && p.iter().zip(&q).all(|(v, w)| v.same(w))
    };
    x.len() == y.len()
        && (x.iter().any(|(k, _)| named(k)) || style_name(a).is_some())
        && x.iter().all(|(k, v)| {
            named(k)
                || b.get(k)
                    .is_some_and(|w| v.same(w) || (k == "properties" && same_properties()))
        })
}

/// The instances of `original` whose style names in other languages `merged` no
/// longer holds, by their default names.
fn lost_translations(original: &Value, merged: &Value) -> Vec<String> {
    fn translated(instance: &Value) -> Vec<(&str, &str)> {
        let Some(Kind::Array(properties)) = instance.get("properties").map(|p| &p.kind) else {
            return Vec::new();
        };
        properties
            .iter()
            .filter(|p| is_style_names(p))
            .filter_map(|p| p.get("values"))
            .flat_map(|values| {
                let default = glyphs4::default_value(values);
                let all = match &values.kind {
                    Kind::Array(all) => all.as_slice(),
                    _ => &[],
                };
                all.iter()
                    .filter_map(|v| Some((v.get("language")?.text()?, v.get("value")?.text()?)))
                    // The default one follows the instance's name.
                    .filter(move |(language, value)| {
                        !matches!(*language, "dflt" | "default") && Some(*value) != default
                    })
            })
            .collect()
    }
    fn instances(root: &Value) -> &[Value] {
        match root.get("instances").map(|v| &v.kind) {
            Some(Kind::Array(items)) => items,
            _ => &[],
        }
    }
    let kept: BTreeSet<(&str, &str)> = instances(merged).iter().flat_map(translated).collect();
    instances(original)
        .iter()
        .filter(|i| translated(i).iter().any(|name| !kept.contains(name)))
        .filter_map(|i| named_by(i, "name").map(str::to_string))
        .collect()
}

/// The parts of a format 4 file that format 3 has no place for.
fn only_v4(root: &Value) -> Vec<&'static str> {
    fn list<'a>(v: &'a Value, key: &str) -> &'a [Value] {
        match v.get(key).map(|v| &v.kind) {
            Some(Kind::Array(items)) => items,
            _ => &[],
        }
    }
    let inactive = |v: &Value| v.get("active").and_then(Value::text) == Some("0");
    let glyphs = list(root, "glyphs");
    let mut lost = Vec::new();
    if root.get("kerningContext").is_some() {
        lost.push("kerning contexts");
    }
    if glyphs.iter().any(|g| g.get("group").is_some()) {
        lost.push("glyph groups");
    }
    if list(root, "fontMaster").iter().any(inactive)
        || glyphs.iter().flat_map(|g| list(g, "layers")).any(inactive)
    {
        lost.push("which masters and layers are switched off");
    }
    lost
}

/// What a `.glyphs` file can't hold of `font`: the parts that don't come back from
/// writing and reading it, beyond those that didn't when the file was opened.
pub fn losses(file: Option<&InPlace>, font: &Font) -> Result<Vec<String>, String> {
    let now = differences(font)?;
    if now.is_empty() {
        return Ok(Vec::new());
    }
    let before = match file {
        Some(f) => differences(&f.opened)?,
        None => BTreeSet::new(),
    };
    Ok(now.difference(&before).cloned().collect())
}

/// The parts of `font` that change in a round trip through a `.glyphs` file.
fn differences(font: &Font) -> Result<BTreeSet<String>, String> {
    let file = std::env::temp_dir().join(format!(
        "kernest-losses-{}-{:?}.glyphs",
        std::process::id(),
        std::thread::current().id()
    ));
    crate::write_glyphs(font, &file)?;
    let back = crate::import(&file).map(|i| i.font);
    let _ = std::fs::remove_file(&file);
    let json = |f: &Font| {
        // Alignment zones are a set; the file lists them metric by metric.
        let mut f = f.clone();
        for m in &mut f.masters {
            m.alignment_zones
                .sort_by(|a, b| b.position.total_cmp(&a.position));
        }
        sort_kerning(&mut f);
        // The file keeps feature code in pieces: the comment that names a prefix
        // and the blank lines between pieces are how Kernest joins them.
        f.features = f
            .features
            .lines()
            .map(str::trim_end)
            .filter(|l| !l.is_empty() && !l.starts_with("# Prefix: "))
            .collect::<Vec<_>>()
            .join("\n");
        // Which form a naming parameter takes in the file isn't font data.
        f.info.name_properties.clear();
        for i in &mut f.instances {
            i.name_properties.clear();
            drop_repeated_name(i);
        }
        serde_json::to_value(f).map_err(|e| e.to_string())
    };
    let mut out = BTreeSet::new();
    compare(&json(font)?, &json(&back?)?, &mut Vec::new(), &mut out);
    Ok(out)
}

/// Kerning pairs are a set, and a file has its own order for them.
pub(crate) fn sort_kerning(font: &mut Font) {
    for table in font.kerning_tables_mut() {
        for list in table.values_mut() {
            list.sort_by(|a, b| (&a.left, &a.right).cmp(&(&b.left, &b.right)));
        }
    }
}

/// Adds the name of each part that differs, two levels deep ("glyph A: color").
pub(crate) fn compare(
    a: &serde_json::Value,
    b: &serde_json::Value,
    path: &mut Vec<String>,
    out: &mut BTreeSet<String>,
) {
    use serde_json::Value as Json;
    if a == b {
        return;
    }
    match (a, b) {
        (Json::Object(x), Json::Object(y)) => {
            for key in x.keys().chain(y.keys()).collect::<BTreeSet<_>>() {
                path.push(key.clone());
                compare(
                    x.get(key).unwrap_or(&Json::Null),
                    y.get(key).unwrap_or(&Json::Null),
                    path,
                    out,
                );
                path.pop();
            }
        }
        (Json::Array(x), Json::Array(y)) if x.len() == y.len() => {
            for (x, y) in x.iter().zip(y) {
                let name = x.get("name").and_then(Json::as_str);
                if let Some(name) = name {
                    path.push(name.to_string());
                }
                compare(x, y, path, out);
                if name.is_some() {
                    path.pop();
                }
            }
        }
        _ => {
            let part = match path.as_slice() {
                [top, name, field, ..] if top == "glyphs" => format!("glyph {name}: {field}"),
                [top, rest @ ..] => match rest.first() {
                    Some(next) => format!("{top}: {next}"),
                    None => top.clone(),
                },
                [] => "the font".into(),
            };
            out.insert(part);
        }
    }
}

#[cfg(test)]
mod noise_tests {
    use super::round_noise;

    #[test]
    fn only_long_decimals_are_cut() {
        let a = "scale = (0.8454973555262767,0.8000000000000003);\nangle = 19.999999999999996;";
        let b = "scale = (0.8454973555262769,0.8000000000000004);\nangle = 19.999999999999993;";
        assert_eq!(round_noise(a), round_noise(b));
        let short = "name = A.ss01;\nwidth = 600.5;\ntransform = \"{1, 0, 0, 1, -0.25, 3}\";";
        assert_eq!(round_noise(short), short);
    }
}
