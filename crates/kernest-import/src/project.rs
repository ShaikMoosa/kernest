//! Glyphs projects (`.glyphsproject`, SMO-67): instances and an export folder kept
//! apart from the font they export, so several projects can export from one source.
//!
//! A project is an OpenStep plist like a `.glyphs` file. It names its font with a
//! path relative to the project file (absolute paths are read too), the folder the
//! fonts are exported to, and an `instances` list in the Glyphs format. Glyphs doesn't
//! document the key names, so reading accepts the likely ones; writing uses
//! `fontPath` and `exportPath`.

use std::path::{Component, Path, PathBuf};

use kernest_core::{Font, Instance, VariableFontSetting};

use crate::Imported;

/// Keys that may hold the linked font's path, the first one being the one written.
const SOURCE_KEYS: &[&str] = &["fontPath", "fontURL", "fontFilePath", "filePath", "font"];
/// Keys that may hold the export folder, the first one being the one written.
const EXPORT_KEYS: &[&str] = &["exportPath", "exportFolder", "exportDestination"];

/// A `.glyphsproject` file as read.
#[derive(Debug, Clone, PartialEq)]
pub struct GlyphsProject {
    /// The linked font, as written in the file (usually relative to the project).
    pub source: String,
    /// The export folder, as written in the file.
    pub export_folder: Option<String>,
    /// The `instances` value, as plist text; `None` when the project has none yet.
    instances: Option<String>,
    /// 3 for Glyphs 3 projects, 2 for older ones.
    format_version: u32,
}

/// A project opened with its font: the font carries the project's instances.
pub struct OpenedProject {
    pub source: PathBuf,
    pub export_folder: Option<PathBuf>,
    pub imported: Imported,
}

/// Reads a project file without opening its font.
pub fn read_project(path: &Path) -> Result<GlyphsProject, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("could not read \"{}\": {e}", path.display()))?;
    parse_project(&text).map_err(|e| format!("{}: {e}", path.display()))
}

fn parse_project(text: &str) -> Result<GlyphsProject, String> {
    let root = glyphs_reader::Plist::parse(text).map_err(|e| e.to_string())?;
    let string = |keys: &[&str]| {
        keys.iter()
            .find_map(|k| root.get(k).and_then(|v| v.as_str()))
            .map(|s| file_url_path(s.trim()))
            .filter(|s| !s.is_empty())
    };
    let source = string(SOURCE_KEYS).ok_or("the project doesn't name its font.")?;
    let format_version = match root.get(".formatVersion") {
        Some(v) => v
            .as_i64()
            .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
            .unwrap_or(2) as u32,
        None => 2,
    };
    Ok(GlyphsProject {
        source,
        export_folder: string(EXPORT_KEYS),
        instances: top_level_value(text, "instances").map(|r| text[r].to_string()),
        format_version,
    })
}

/// `file:///C:/a%20b/x.glyphs` → `C:/a b/x.glyphs`; plain paths pass through.
fn file_url_path(s: &str) -> String {
    let Some(rest) = s.strip_prefix("file://") else {
        return s.to_string();
    };
    let rest = rest.strip_prefix("localhost").unwrap_or(rest);
    // `/C:/…` on Windows.
    let rest = match rest.as_bytes() {
        [b'/', d, b':', ..] if d.is_ascii_alphabetic() => &rest[1..],
        _ => rest,
    };
    let bytes = rest.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&rest[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A path from a project file: relative ones count from the project's folder.
pub fn resolve(project: &Path, path: &str) -> PathBuf {
    let p = PathBuf::from(path);
    if p.is_absolute() {
        return p;
    }
    let base = project.parent().unwrap_or(Path::new("."));
    normalize(&base.join(p))
}

/// Removes `.` and `..` parts without touching the disk.
fn normalize(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// `to` written relative to the folder `from`, with forward slashes, when both are on
/// the same drive; otherwise `to` as it is.
pub fn relative_path(from: &Path, to: &Path) -> String {
    let from = normalize(from);
    let to_n = normalize(to);
    let a: Vec<Component> = from.components().collect();
    let b: Vec<Component> = to_n.components().collect();
    let same_root = |x: &Component, y: &Component| match (x, y) {
        (Component::Prefix(p), Component::Prefix(q)) => {
            p.as_os_str().eq_ignore_ascii_case(q.as_os_str())
        }
        _ => x == y,
    };
    if a.is_empty() || b.is_empty() || !same_root(&a[0], &b[0]) {
        return to.to_string_lossy().replace('\\', "/");
    }
    let eq = |x: &Component, y: &Component| {
        x.as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(&y.as_os_str().to_string_lossy())
    };
    let common = a.iter().zip(&b).take_while(|(x, y)| eq(x, y)).count();
    let mut parts: Vec<String> = vec!["..".into(); a.len() - common];
    parts.extend(
        b[common..]
            .iter()
            .map(|c| c.as_os_str().to_string_lossy().into_owned()),
    );
    if parts.is_empty() {
        ".".into()
    } else {
        parts.join("/")
    }
}

/// Opens a project: imports its font and gives it the project's instances (or the
/// font's own when the project has none yet).
pub fn open_project(path: &Path) -> Result<OpenedProject, String> {
    let project = read_project(path)?;
    let source = resolve(path, &project.source);
    let mut imported = open_source(&source)?;
    let export_folder = project.export_folder.as_deref().map(|f| resolve(path, f));
    if project.instances.is_some() {
        let (instances, variable, warnings) = project_instances(&imported.font, &project, &source)?;
        imported.font.instances = instances;
        imported.font.variable_fonts = variable;
        imported.warnings.extend(warnings);
    }
    Ok(OpenedProject {
        source,
        export_folder,
        imported,
    })
}

/// The project's font: any font Kernest opens or imports.
pub fn open_source(source: &Path) -> Result<Imported, String> {
    if !source.exists() {
        return Err(format!(
            "the project's font \"{}\" doesn't exist. It may have been moved, renamed or deleted.",
            source.display()
        ));
    }
    let is_kernest = source
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("kernest"));
    if is_kernest {
        let font = kernest_core::package::open(source).map_err(|e| e.to_string())?;
        return Ok(Imported {
            font,
            warnings: Vec::new(),
        });
    }
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if ext == "glyphsproject" {
        return Err("a project's font can't be another project.".into());
    }
    crate::import(source)
}

type ProjectInstances = (Vec<Instance>, Vec<VariableFontSetting>, Vec<String>);

/// Reads the project's instances the way the font's own would be read: they are put
/// into a copy of the font's Glyphs source (without glyphs) and imported from there.
fn project_instances(
    font: &Font,
    project: &GlyphsProject,
    source: &Path,
) -> Result<ProjectInstances, String> {
    let list = project.instances.as_deref().unwrap_or("()");
    let text = if project.format_version >= 3 {
        let mut skeleton = font.clone();
        skeleton.glyphs.clear();
        skeleton.kerning = Default::default();
        skeleton.instances.clear();
        skeleton.variable_fonts.clear();
        splice(&crate::glyphs_source(&skeleton), "instances", list)
    } else {
        // Glyphs 2 instances only read against a Glyphs 2 font.
        let is_v2_glyphs = source
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("glyphs"))
            && std::fs::read_to_string(source)
                .ok()
                .and_then(|t| top_level_value(&t, ".formatVersion").map(|r| t[r].trim() != "3"))
                .unwrap_or(true);
        if !is_v2_glyphs {
            return Err(
                "this project is in the Glyphs 2 format; Kernest reads those only with a Glyphs 2 .glyphs font. Save it in Glyphs 3 first."
                    .into(),
            );
        }
        let t = std::fs::read_to_string(source).map_err(|e| e.to_string())?;
        splice(&t, "instances", list)
    };
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file = std::env::temp_dir().join(format!(
        "kernest-project-{}-{stamp}.glyphs",
        std::process::id()
    ));
    std::fs::write(&file, text).map_err(|e| e.to_string())?;
    let read = crate::glyphs::import(&file);
    let _ = std::fs::remove_file(&file);
    let read = read.map_err(|e| format!("could not read the project's instances: {e}"))?;
    // Only notes about the instances matter here; the font's own were given already.
    let warnings = read
        .warnings
        .into_iter()
        .filter(|w| w.to_ascii_lowercase().contains("instance"))
        .collect();
    Ok((read.font.instances, read.font.variable_fonts, warnings))
}

/// The project file's text: the font's path, the export folder and the font's
/// instances and variable font settings in the Glyphs 3 format.
pub fn project_source(font: &Font, source: &str, export_folder: Option<&str>) -> String {
    let q = |s: &str| format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""));
    let mut s = String::from("{\n.appVersion = \"3260\";\n.formatVersion = 3;\n");
    if let Some(f) = export_folder.filter(|f| !f.is_empty()) {
        s.push_str(&format!("{} = {};\n", EXPORT_KEYS[0], q(f)));
    }
    s.push_str(&format!("{} = {};\n", SOURCE_KEYS[0], q(source)));
    let insts = crate::glyphs_write::instance_entries(font);
    s.push_str(&format!("instances = (\n{}\n);\n}}\n", insts.join(",\n")));
    s
}

/// Writes a project file. The font and export folder are stored relative to the
/// project when they are on the same drive.
pub fn write_project(
    path: &Path,
    font: &Font,
    source: &Path,
    export_folder: Option<&Path>,
) -> Result<(), String> {
    let dir = path.parent().unwrap_or(Path::new("."));
    let src = relative_path(dir, source);
    let out = export_folder.map(|f| relative_path(dir, f));
    let text = project_source(font, &src, out.as_deref());
    std::fs::write(path, text).map_err(|e| format!("could not save \"{}\": {e}", path.display()))
}

/// Replaces (or adds) a top-level key's value in plist text.
fn splice(text: &str, key: &str, value: &str) -> String {
    if let Some(r) = top_level_value(text, key) {
        return format!("{}{}{}", &text[..r.start], value, &text[r.end..]);
    }
    let end = text.rfind('}').unwrap_or(text.len());
    format!("{}{key} = {value};\n{}", &text[..end], &text[end..])
}

/// The byte range of a top-level key's value in OpenStep plist text (without the
/// closing `;`).
fn top_level_value(text: &str, key: &str) -> Option<std::ops::Range<usize>> {
    let b = text.as_bytes();
    let mut i = 0;
    let mut depth = 0usize;
    // At depth 1: reading a key (true) or a value (false).
    let mut want_key = false;
    let mut key_start: Option<usize> = None;
    let mut current_key: Option<String> = None;
    let mut value_start: Option<usize> = None;
    while i < b.len() {
        let c = b[i];
        match c {
            b'"' => {
                let start = i;
                i += 1;
                while i < b.len() && b[i] != b'"' {
                    if b[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
                if depth == 1 && want_key {
                    current_key = Some(text[start + 1..i.min(b.len())].to_string());
                    want_key = false;
                }
            }
            b'{' | b'(' => {
                depth += 1;
                if depth == 1 {
                    want_key = true;
                }
            }
            b'}' | b')' => {
                depth = depth.saturating_sub(1);
            }
            b'=' if depth == 1 => {
                if let Some(ks) = key_start.take() {
                    current_key = Some(text[ks..i].trim().to_string());
                }
                want_key = false;
                value_start = Some(i + 1);
            }
            b';' if depth == 1 => {
                if let (Some(k), Some(vs)) = (current_key.take(), value_start.take()) {
                    if k == key {
                        let raw = &text[vs..i];
                        let lead = raw.len() - raw.trim_start().len();
                        let trail = raw.len() - raw.trim_end().len();
                        return Some(vs + lead..i - trail);
                    }
                }
                want_key = true;
            }
            _ if depth == 1 && want_key && !c.is_ascii_whitespace() && key_start.is_none() => {
                key_start = Some(i);
            }
            _ => {}
        }
        i += 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_top_level_values_only() {
        let t = "{\n.formatVersion = 3;\nfontPath = \"a;b.glyphs\";\ninstances = (\n{\nname = \"x;\";\ninstances = 1;\n}\n);\nz = (1,2);\n}";
        assert_eq!(&t[top_level_value(t, ".formatVersion").unwrap()], "3");
        assert_eq!(
            &t[top_level_value(t, "fontPath").unwrap()],
            "\"a;b.glyphs\""
        );
        let inst = &t[top_level_value(t, "instances").unwrap()];
        assert!(inst.starts_with('(') && inst.ends_with(')'), "{inst}");
        assert_eq!(&t[top_level_value(t, "z").unwrap()], "(1,2)");
        assert!(top_level_value(t, "name").is_none());
    }

    #[test]
    fn unquoted_urls_are_values_not_comments() {
        let t = "{\nfontPath = file:///C:/Fonts/A.glyphs;\ninstances = ();\n}";
        assert_eq!(
            &t[top_level_value(t, "fontPath").unwrap()],
            "file:///C:/Fonts/A.glyphs"
        );
        assert_eq!(&t[top_level_value(t, "instances").unwrap()], "()");
    }

    #[test]
    fn splices_a_new_key_before_the_end() {
        let t = "{\na = 1;\n}\n";
        assert_eq!(splice(t, "b", "(2)"), "{\na = 1;\nb = (2);\n}\n");
        assert_eq!(splice(t, "a", "5"), "{\na = 5;\n}\n");
    }

    #[test]
    fn paths_are_relative_to_the_project() {
        let p = Path::new("C:/Fonts/Projects/web.glyphsproject");
        assert_eq!(
            resolve(p, "../Source/My.glyphs"),
            PathBuf::from("C:/Fonts/Source/My.glyphs")
        );
        assert_eq!(
            relative_path(
                Path::new("C:/Fonts/Projects"),
                Path::new("C:/Fonts/Source/My.glyphs")
            ),
            "../Source/My.glyphs"
        );
        assert_eq!(
            relative_path(Path::new("C:/Fonts"), Path::new("D:/Other/My.glyphs")),
            "D:/Other/My.glyphs"
        );
        assert_eq!(
            file_url_path("file:///C:/My%20Fonts/A.glyphs"),
            "C:/My Fonts/A.glyphs"
        );
    }

    #[test]
    fn reads_project_keys() {
        let p = parse_project(
            "{\n.appVersion = \"3260\";\nexportPath = \"~/Exports\";\nfontPath = \"../A.glyphs\";\ninstances = (\n{\nname = Bold;\n}\n);\n}",
        )
        .unwrap();
        assert_eq!(p.source, "../A.glyphs");
        assert_eq!(p.export_folder.as_deref(), Some("~/Exports"));
        assert_eq!(p.format_version, 2);
        assert!(p.instances.unwrap().contains("Bold"));
        assert!(parse_project("{\nexportPath = x;\n}").is_err());
    }
}
