//! The files of a `.glyphspackage` (SMO-464). They are joined into the one text a
//! `.glyphs` file would hold, so both are merged the same way, and split again so
//! that a save touches only the files whose content changed.
//!
//! A format 4 package also keeps kerning, the font note and the code of each
//! class, prefix and feature in files of their own; the joined text holds them as
//! a format 4 `.glyphs` file does.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use crate::plist::{Kind, Value};

const FONTINFO: &str = "fontinfo.plist";
const ORDER: &str = "order.plist";
const GLYPHS: &str = "glyphs";
const KERNING: &str = "kerning.plist";
const NOTE: &str = "note.md";
const FEATURES: &str = "features";
const KERNING_KEYS: [&str; 4] = [
    "kerningContext",
    "kerningLTR",
    "kerningRTL",
    "kerningVertical",
];
/// The lists whose code a format 4 package keeps in files.
const CODE_LISTS: [&str; 3] = ["classes", "featurePrefixes", "features"];

#[derive(Clone, PartialEq)]
pub(crate) struct Package {
    fontinfo: String,
    order: Option<String>,
    /// Sorted by file name.
    glyphs: Vec<GlyphFile>,
    /// The other files of a format 4 package, by path.
    extra: BTreeMap<String, String>,
}

#[derive(Clone, PartialEq)]
struct GlyphFile {
    file: String,
    name: String,
    text: String,
}

/// A file to write (`Some`) or delete, relative to the package folder.
pub(crate) struct Change {
    path: String,
    text: Option<String>,
}

impl Change {
    pub fn write(path: &str, text: &str) -> Change {
        Change {
            path: path.to_string(),
            text: Some(text.to_string()),
        }
    }

    pub fn delete(path: &str) -> Change {
        Change {
            path: path.to_string(),
            text: None,
        }
    }
}

fn read_text(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| format!("could not read \"{}\": {e}", path.display()))
}

impl Package {
    pub fn read(dir: &Path) -> Result<Package, String> {
        let fontinfo = read_text(&dir.join(FONTINFO))?;
        let order = dir.join(ORDER);
        let order = order.exists().then(|| read_text(&order)).transpose()?;
        let mut glyphs = Vec::new();
        let folder = dir.join(GLYPHS);
        if folder.is_dir() {
            for entry in std::fs::read_dir(folder).map_err(|e| e.to_string())? {
                let path = entry.map_err(|e| e.to_string())?.path();
                if path.extension().is_none_or(|e| e != "glyph") {
                    continue;
                }
                let text = read_text(&path)?;
                let name = Value::parse(&text)?
                    .get("glyphname")
                    .and_then(Value::text)
                    .ok_or_else(|| format!("\"{}\" names no glyph", path.display()))?
                    .to_string();
                let file = path
                    .file_name()
                    .and_then(|f| f.to_str())
                    .ok_or_else(|| format!("\"{}\" has an unreadable name", path.display()))?
                    .to_string();
                glyphs.push(GlyphFile { file, name, text });
            }
        }
        glyphs.sort_by(|a, b| a.file.cmp(&b.file));
        let mut extra = BTreeMap::new();
        let root = Value::parse(&fontinfo)?;
        let v4 = is_v4(&root);
        if v4 {
            for file in [KERNING, NOTE] {
                let path = dir.join(file);
                if path.exists() {
                    extra.insert(file.to_string(), read_text(&path)?);
                }
            }
        }
        let folder = dir.join(FEATURES);
        if folder.is_dir() {
            let listed = listed_files(&root);
            for entry in std::fs::read_dir(folder).map_err(|e| e.to_string())? {
                let path = entry.map_err(|e| e.to_string())?.path();
                if path
                    .extension()
                    .is_none_or(|e| !e.eq_ignore_ascii_case("fea"))
                {
                    continue;
                }
                let file = path
                    .file_name()
                    .and_then(|f| f.to_str())
                    .ok_or_else(|| format!("\"{}\" has an unreadable name", path.display()))?;
                // Under the name the font gives it, should the case differ.
                let file = listed
                    .get(&file.to_lowercase())
                    .map_or(file, String::as_str);
                // A format 3 package has no use for these, so none can stop it opening.
                let text = if v4 {
                    read_text(&path)?
                } else {
                    let bytes = std::fs::read(&path)
                        .map_err(|e| format!("could not read \"{}\": {e}", path.display()))?;
                    String::from_utf8_lossy(&bytes).into_owned()
                };
                extra.insert(format!("{FEATURES}/{file}"), text);
            }
        }
        Ok(Package {
            fontinfo,
            order,
            glyphs,
            extra,
        })
    }

    /// The glyphs as the package orders them: by `order.plist`, then by name.
    fn ordered(&self) -> Result<Vec<&GlyphFile>, String> {
        let mut left: HashMap<&str, &GlyphFile> =
            self.glyphs.iter().map(|g| (g.name.as_str(), g)).collect();
        let mut out = Vec::new();
        if let Some(order) = &self.order {
            if let Kind::Array(names) = Value::parse(order)?.kind {
                out.extend(
                    names
                        .iter()
                        .filter_map(|n| n.text().and_then(|n| left.remove(n))),
                );
            }
        }
        let mut rest: Vec<&GlyphFile> = left.into_values().collect();
        rest.sort_by(|a, b| a.name.cmp(&b.name));
        out.extend(rest);
        Ok(out)
    }

    /// The package as the text of one `.glyphs` file.
    pub fn joined(&self) -> Result<String, String> {
        let mut root = Value::parse(&self.fontinfo)?;
        let glyphs = self
            .ordered()?
            .iter()
            .map(|g| Value::parse(&g.text))
            .collect::<Result<Vec<_>, _>>()?;
        let Kind::Dict(entries) = &mut root.kind else {
            return Err("fontinfo.plist isn't a dictionary".into());
        };
        if let Some(kerning) = self.extra.get(KERNING) {
            if let Kind::Dict(tables) = Value::parse(kerning)?.kind {
                entries.extend(tables);
            }
        }
        if let Some(note) = self.extra.get(NOTE) {
            entries.push(("note".to_string(), text_value(note)));
        }
        for (key, list) in entries.iter_mut() {
            if !CODE_LISTS.contains(&key.as_str()) {
                continue;
            }
            let Kind::Array(items) = &mut list.kind else {
                continue;
            };
            for item in items {
                let Some(code) = item
                    .get("file")
                    .and_then(Value::text)
                    .and_then(|f| self.extra.get(&format!("{FEATURES}/{f}")))
                else {
                    continue;
                };
                let code = text_value(code);
                if let Kind::Dict(d) = &mut item.kind {
                    d.retain(|(k, _)| k != "code");
                    d.push(("code".to_string(), code));
                    item.rebuild();
                }
            }
            list.rebuild();
        }
        entries.push((GLYPHS.to_string(), Value::built(Kind::Array(glyphs))));
        root.rebuild();
        let mut text = String::new();
        root.write(&mut text);
        text.push('\n');
        Ok(text)
    }

    /// The package that holds `joined`, and what to write to get there from here.
    /// Files that would mean the same keep their text.
    pub fn split(&self, joined: &str) -> Result<(Package, Vec<Change>), String> {
        let mut root = Value::parse(joined)?;
        let Kind::Dict(entries) = &mut root.kind else {
            return Err("the font isn't a dictionary".into());
        };
        let glyphs = match entries.iter().position(|(k, _)| k == GLYPHS) {
            Some(at) => match entries.remove(at).1.kind {
                Kind::Array(list) => list,
                _ => return Err("the glyphs aren't a list".into()),
            },
            None => Vec::new(),
        };
        // A file in `features` that no entry names isn't the font's to change:
        // it stays, and no new entry takes its name.
        let listed = listed_files(&Value::parse(&self.fontinfo)?);
        let unlisted: BTreeMap<&String, &String> = self
            .extra
            .iter()
            .filter(|(path, _)| {
                path.strip_prefix("features/")
                    .is_some_and(|file| !listed.contains_key(&file.to_lowercase()))
            })
            .collect();
        let mut extra = if is_v4(&root) {
            let taken = unlisted
                .keys()
                .filter_map(|path| path.strip_prefix("features/"))
                .map(str::to_lowercase)
                .collect();
            self.take_extra(&mut root, taken)?
        } else {
            BTreeMap::new()
        };
        for (path, text) in &unlisted {
            extra
                .entry((*path).clone())
                .or_insert_with(|| (*text).clone());
        }
        root.rebuild();
        let mut changes = Vec::new();
        let mut put = |path: String, text: &str| {
            changes.push(Change {
                path,
                text: Some(text.to_string()),
            });
        };

        let fontinfo = if Value::parse(&self.fontinfo)?.same(&root) {
            self.fontinfo.clone()
        } else {
            let mut text = String::new();
            root.write(&mut text);
            text.push('\n');
            put(FONTINFO.into(), &text);
            text
        };

        let old: HashMap<&str, &GlyphFile> =
            self.glyphs.iter().map(|g| (g.name.as_str(), g)).collect();
        // Compared without case, as Windows and macOS do.
        let mut taken: HashSet<String> =
            self.glyphs.iter().map(|g| g.file.to_lowercase()).collect();
        let mut names = Vec::new();
        let mut files = Vec::new();
        for value in &glyphs {
            let name = value
                .get("glyphname")
                .and_then(Value::text)
                .ok_or("a glyph has no name")?
                .to_string();
            let was = old.get(name.as_str());
            let file = match was {
                Some(was) if Value::parse(&was.text)?.same(value) => (*was).clone(),
                _ => {
                    let file = match was {
                        Some(was) => was.file.clone(),
                        None => file_name(&name, "glyph", &mut taken),
                    };
                    let mut text = String::new();
                    value.write(&mut text);
                    if was.is_none_or(|w| w.text.ends_with('\n')) {
                        text.push('\n');
                    }
                    put(format!("{GLYPHS}/{file}"), &text);
                    GlyphFile {
                        file,
                        name: name.clone(),
                        text,
                    }
                }
            };
            names.push(name);
            files.push(file);
        }

        let before: Vec<&str> = self.ordered()?.iter().map(|g| g.name.as_str()).collect();
        let order = if names == before {
            self.order.clone()
        } else {
            let lines: Vec<String> = names
                .iter()
                .map(|n| {
                    let mut line = String::new();
                    Value::built(Kind::Atom {
                        text: n.clone(),
                        quoted: !n
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.')),
                    })
                    .write(&mut line);
                    line
                })
                .collect();
            let text = format!("(\n{}\n)\n", lines.join(",\n"));
            put(ORDER.into(), &text);
            Some(text)
        };

        for (path, text) in &extra {
            if self.extra.get(path) != Some(text) {
                put(path.clone(), text);
            }
        }
        for path in self
            .extra
            .keys()
            .filter(|p| !extra.contains_key(*p) && !unlisted.contains_key(p))
        {
            changes.push(Change::delete(path));
        }

        files.sort_by(|a, b| a.file.cmp(&b.file));
        for gone in &self.glyphs {
            if !files
                .iter()
                .any(|f| f.file.eq_ignore_ascii_case(&gone.file))
            {
                changes.push(Change {
                    path: format!("{GLYPHS}/{}", gone.file),
                    text: None,
                });
            }
        }
        let package = Package {
            fontinfo,
            order,
            glyphs: files,
            extra,
        };
        Ok((package, changes))
    }

    /// Moves what a format 4 package keeps outside `fontinfo.plist` out of `root`,
    /// and returns those files. One that means the same keeps its text.
    fn take_extra(
        &self,
        root: &mut Value,
        mut taken: HashSet<String>,
    ) -> Result<BTreeMap<String, String>, String> {
        let mut extra = BTreeMap::new();
        let Kind::Dict(entries) = &mut root.kind else {
            return Ok(extra);
        };
        let mut kerning = Vec::new();
        for key in KERNING_KEYS {
            if let Some(at) = entries.iter().position(|(k, _)| k == key) {
                kerning.push(entries.remove(at));
            }
        }
        if !kerning.is_empty() {
            let kerning = Value::built(Kind::Dict(kerning));
            let text = match self.extra.get(KERNING) {
                Some(was) if Value::parse(was)?.same(&kerning) => was.clone(),
                _ => {
                    let mut text = String::new();
                    kerning.write(&mut text);
                    text.push('\n');
                    text
                }
            };
            extra.insert(KERNING.to_string(), text);
        }
        if let Some(at) = entries.iter().position(|(k, _)| k == "note") {
            if let Some(note) = entries.remove(at).1.text().filter(|n| !n.is_empty()) {
                extra.insert(NOTE.to_string(), note.to_string());
            }
        }

        // Names already in use, compared without case.
        taken.extend(
            entries
                .iter()
                .filter(|(k, _)| CODE_LISTS.contains(&k.as_str()))
                .flat_map(|(_, v)| match &v.kind {
                    Kind::Array(items) => items.as_slice(),
                    _ => &[],
                })
                .filter_map(|i| i.get("file").and_then(Value::text))
                .map(str::to_lowercase),
        );
        for (key, list) in entries.iter_mut() {
            if !CODE_LISTS.contains(&key.as_str()) {
                continue;
            }
            let Kind::Array(items) = &mut list.kind else {
                continue;
            };
            for item in items {
                let code = item
                    .get("code")
                    .and_then(Value::text)
                    .unwrap_or_default()
                    .to_string();
                // A name that leads out of the folder is replaced, never written to.
                let held = item
                    .get("file")
                    .and_then(Value::text)
                    .filter(|f| is_fea_file(f))
                    .map(str::to_string);
                let file = held.unwrap_or_else(|| {
                    let name = item
                        .get(if key == "features" { "tag" } else { "name" })
                        .and_then(Value::text)
                        .unwrap_or("feature");
                    let prefix = match key.as_str() {
                        "classes" => "@",
                        "featurePrefixes" => "_",
                        _ => "",
                    };
                    fea_name(&format!("{prefix}{name}"), &mut taken)
                });
                if let Kind::Dict(d) = &mut item.kind {
                    d.retain(|(k, _)| k != "code" && k != "file");
                    d.push(("file".to_string(), text_value(&file)));
                    d.sort_by(|a, b| a.0.cmp(&b.0));
                    item.rebuild();
                }
                extra.insert(format!("{FEATURES}/{file}"), code);
            }
            list.rebuild();
        }
        Ok(extra)
    }
}

/// Whether `name` is a `.fea` file directly in a folder, not a path.
fn is_fea_file(name: &str) -> bool {
    !name.contains(['/', '\\', ':'])
        && Path::new(name)
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("fea"))
}

/// The files the classes, prefixes and features of `root` name, by their name in
/// lower case.
fn listed_files(root: &Value) -> HashMap<String, String> {
    CODE_LISTS
        .iter()
        .filter_map(|key| match &root.get(key)?.kind {
            Kind::Array(items) => Some(items),
            _ => None,
        })
        .flatten()
        .filter_map(|i| i.get("file").and_then(Value::text))
        .map(|file| (file.to_lowercase(), file.to_string()))
        .collect()
}

fn is_v4(fontinfo: &Value) -> bool {
    fontinfo.get(".formatVersion").and_then(Value::text) == Some("4")
}

fn text_value(text: &str) -> Value {
    Value::built(Kind::Atom {
        text: text.to_string(),
        quoted: true,
    })
}

/// A file for a class, prefix or feature: `@Upper.fea`, `_Languages.fea`,
/// `calt.fea`, then `calt.2.fea`.
fn fea_name(stem: &str, taken: &mut HashSet<String>) -> String {
    let stem: String = stem
        .chars()
        .map(|c| {
            if c.is_control() || r#"\/:*?"<>|"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let stem = match stem.strip_prefix('.') {
        Some(rest) => format!("_{rest}"),
        None => stem,
    };
    let mut name = format!("{stem}.fea");
    let mut n = 2;
    while !taken.insert(name.to_lowercase()) {
        name = format!("{stem}.{n}.fea");
        n += 1;
    }
    name
}

/// Writes `text`, a `.glyphs` file's, as the package at `dir`. A package already
/// there keeps the text of the files that don't change, and its other files.
pub fn write_package(dir: &Path, text: &str) -> Result<(), String> {
    let held = if dir.join(FONTINFO).is_file() {
        Package::read(dir)?
    } else {
        Package {
            fontinfo: "{\n}\n".into(),
            order: None,
            glyphs: Vec::new(),
            extra: BTreeMap::new(),
        }
    };
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("could not write \"{}\": {e}", dir.display()))?;
    write(dir, &held.split(text)?.1)
}

/// A file for a new glyph, named as Glyphs and UFOs do: `A_.glyph`, `_notdef.glif`.
pub(crate) fn file_name(glyph: &str, extension: &str, taken: &mut HashSet<String>) -> String {
    let mut stem = String::new();
    for (i, c) in glyph.chars().enumerate() {
        if c.is_control() || r#"\/:*?"<>|"#.contains(c) || (i == 0 && c == '.') {
            stem.push('_');
        } else {
            stem.push(c);
            if c.is_uppercase() {
                stem.push('_');
            }
        }
    }
    // Windows keeps these names for devices, with any extension.
    let device = stem.split('.').next().unwrap_or("").to_ascii_lowercase();
    let numbered = |p: &str| {
        device
            .strip_prefix(p)
            .is_some_and(|n| n.len() == 1 && n.chars().all(|c| c.is_ascii_digit()))
    };
    if matches!(device.as_str(), "con" | "prn" | "aux" | "nul")
        || numbered("com")
        || numbered("lpt")
    {
        stem.insert(0, '_');
    }
    let mut name = format!("{stem}.{extension}");
    let mut n = 1;
    while !taken.insert(name.to_lowercase()) {
        name = format!("{stem}{n:02}.{extension}");
        n += 1;
    }
    name
}

/// Writes `changes` into the package at `dir`. Every new file is written beside its
/// target first; if anything fails, the files already changed are put back.
pub(crate) fn write(dir: &Path, changes: &[Change]) -> Result<(), String> {
    let fail =
        |path: &Path, e: std::io::Error| format!("could not write \"{}\": {e}", path.display());
    let mut temps = Vec::new();
    // What each target held before, for the ones changed so far.
    let mut done: Vec<(PathBuf, Option<Vec<u8>>)> = Vec::new();
    // Only a missing file counts as new: one that can't be read can't be put back.
    let held = |path: &Path| match std::fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(fail(path, e)),
    };
    let mut apply = || {
        for c in changes {
            let Some(text) = &c.text else { continue };
            let target = dir.join(&c.path);
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| fail(parent, e))?;
            }
            let mut temp = target.clone().into_os_string();
            temp.push(".saving");
            temps.push((PathBuf::from(temp), target));
            let (temp, target) = &temps[temps.len() - 1];
            std::fs::write(temp, text).map_err(|e| fail(target, e))?;
        }
        for (temp, target) in &temps {
            let before = held(target)?;
            std::fs::rename(temp, target).map_err(|e| fail(target, e))?;
            done.push((target.clone(), before));
        }
        for c in changes.iter().filter(|c| c.text.is_none()) {
            let target = dir.join(&c.path);
            let before = held(&target)?;
            match std::fs::remove_file(&target) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                    return Err(fail(&target, e));
                }
                _ => done.push((target, before)),
            }
        }
        Ok(())
    };
    let result: Result<(), String> = apply();
    if result.is_err() {
        for (target, before) in done.iter().rev() {
            // The first error is the one to report.
            let _ = match before {
                Some(bytes) => std::fs::write(target, bytes),
                None => std::fs::remove_file(target),
            };
        }
        for (temp, _) in &temps {
            let _ = std::fs::remove_file(temp);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn change(path: &str, text: Option<&str>) -> Change {
        Change {
            path: path.to_string(),
            text: text.map(str::to_string),
        }
    }

    #[test]
    fn a_failed_save_leaves_the_package_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a"), "old a").unwrap();
        std::fs::write(root.join("gone"), "old gone").unwrap();
        // A folder where a file is expected, so that step fails.
        std::fs::create_dir(root.join("stuck")).unwrap();
        for last in [change("stuck", None), change("stuck", Some("x"))] {
            let changes = [
                change("a", Some("new a")),
                change("new", Some("new file")),
                change("gone", None),
                last,
            ];
            assert!(write(root, &changes).is_err());
            assert_eq!(std::fs::read_to_string(root.join("a")).unwrap(), "old a");
            assert_eq!(
                std::fs::read_to_string(root.join("gone")).unwrap(),
                "old gone"
            );
            // Only ours are checked: other programs can leave files here for a moment.
            assert!(!root.join("new").exists());
            let temps = std::fs::read_dir(root)
                .unwrap()
                .filter(|e| {
                    let name = e.as_ref().unwrap().file_name();
                    name.to_string_lossy().ends_with(".saving")
                })
                .count();
            assert_eq!(temps, 0);
        }
    }
}
