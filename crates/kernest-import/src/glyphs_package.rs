//! The files of a `.glyphspackage` (SMO-464). They are joined into the one text a
//! `.glyphs` file would hold, so both are merged the same way, and split again so
//! that a save touches only the files whose content changed.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use crate::plist::{Kind, Value};

const FONTINFO: &str = "fontinfo.plist";
const ORDER: &str = "order.plist";
const GLYPHS: &str = "glyphs";

#[derive(Clone, PartialEq)]
pub(crate) struct Package {
    fontinfo: String,
    order: Option<String>,
    /// Sorted by file name.
    glyphs: Vec<GlyphFile>,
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
        Ok(Package {
            fontinfo,
            order,
            glyphs,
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
                        None => file_name(&name, &mut taken),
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
        };
        Ok((package, changes))
    }
}

/// A file for a new glyph, named as Glyphs does: `A_.glyph`, `_notdef.glyph`.
fn file_name(glyph: &str, taken: &mut HashSet<String>) -> String {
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
    let mut name = format!("{stem}.glyph");
    let mut n = 1;
    while !taken.insert(name.to_lowercase()) {
        name = format!("{stem}{n:02}.glyph");
        n += 1;
    }
    name
}

/// Writes `changes` into the package at `dir`. Every new file is written beside its
/// target first, so a failure there changes nothing.
pub(crate) fn write(dir: &Path, changes: &[Change]) -> Result<(), String> {
    let fail =
        |path: &Path, e: std::io::Error| format!("could not write \"{}\": {e}", path.display());
    let mut ready = Vec::new();
    let staged = changes.iter().try_for_each(|c| {
        let Some(text) = &c.text else { return Ok(()) };
        let target = dir.join(&c.path);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| fail(parent, e))?;
        }
        let mut temp = target.clone().into_os_string();
        temp.push(".saving");
        std::fs::write(&temp, text).map_err(|e| fail(&target, e))?;
        ready.push((temp, target));
        Ok::<_, String>(())
    });
    if let Err(e) = staged {
        for (temp, _) in ready {
            let _ = std::fs::remove_file(temp);
        }
        return Err(e);
    }
    for (temp, target) in ready {
        std::fs::rename(temp, &target).map_err(|e| fail(&target, e))?;
    }
    for c in changes.iter().filter(|c| c.text.is_none()) {
        let target = dir.join(&c.path);
        std::fs::remove_file(&target).map_err(|e| fail(&target, e))?;
    }
    Ok(())
}
