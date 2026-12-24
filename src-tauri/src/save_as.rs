//! File › Save As into a source format (SMO-464): the document moves to the new
//! file and Save writes there from then on. Saving as a `.kernest` font is
//! [`crate::commands::save_font`].

use std::path::{Path, PathBuf};

use kernest_core::{structure::set_glyphs_version, Font};
use kernest_export::UfoExportOptions;
use kernest_import::{InPlace, UfoInPlace};
use serde::{Deserialize, Serialize};

use crate::commands::{doc_mut, listed, lock, loss_note, replace_file, CmdResult};
use crate::docs::Doc;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Glyphs,
    Glyphspackage,
    Ufo,
}

#[derive(Debug, Serialize)]
pub struct Report {
    path: String,
    /// Whether the document is now that file; otherwise a copy was written.
    moved: bool,
}

/// The open document, as Save As needs it.
struct Open {
    font: Font,
    path: Option<PathBuf>,
    glyphs: Option<InPlace>,
    ufo: Option<UfoInPlace>,
}

/// What was written, and how the document saves it from now on.
enum Kept {
    Glyphs(InPlace),
    Ufo(UfoInPlace),
    Copy,
}

fn snapshot(state: &Doc) -> CmdResult<(Open, u64)> {
    let mut guard = lock(state)?;
    let doc = doc_mut(&mut guard)?;
    let open = Open {
        font: doc.font.clone(),
        path: doc.path.clone(),
        glyphs: doc.glyphs.clone(),
        ufo: doc.ufo.clone(),
    };
    Ok((open, doc.revision))
}

/// What saving as `format` would not keep, to show before doing it. `version` is
/// the Glyphs format version and `master` the weight a UFO holds.
#[tauri::command]
pub async fn save_as_check(
    state: Doc,
    format: Format,
    version: u8,
    master: String,
) -> CmdResult<Vec<String>> {
    let (open, _) = snapshot(&state)?;
    tauri::async_runtime::spawn_blocking(move || notes(&open, format, version, &master))
        .await
        .map_err(|e| format!("Saving stopped unexpectedly: {e}"))?
}

#[tauri::command]
pub async fn save_as(
    state: Doc,
    path: String,
    format: Format,
    version: u8,
    master: String,
) -> CmdResult<Report> {
    let target = target(&path, format)?;
    let (open, revision) = snapshot(&state)?;
    let written = target.clone();
    let (font, kept) = tauri::async_runtime::spawn_blocking(move || {
        write(&open, &written, format, version, &master)
    })
    .await
    .map_err(|e| format!("Saving stopped unexpectedly: {e}"))??;

    let moved = !matches!(kept, Kept::Copy);
    if moved {
        let mut guard = lock(&state)?;
        let doc = doc_mut(&mut guard)?;
        // Edits made while the file was being written stay unsaved.
        let unedited = doc.revision == revision;
        if unedited
            && doc
                .history
                .apply_font(&mut doc.font, font)
                .map_err(|e| e.to_string())?
        {
            doc.revision += 1;
        }
        doc.path = Some(target.clone());
        (doc.glyphs, doc.ufo) = match kept {
            Kept::Glyphs(source) => (Some(source), None),
            Kept::Ufo(source) => (None, Some(source)),
            Kept::Copy => (None, None),
        };
        if unedited {
            doc.saved_revision = doc.revision;
        }
    }
    Ok(Report {
        path: target.display().to_string(),
        moved,
    })
}

/// `path` with the format's extension.
fn target(path: &str, format: Format) -> CmdResult<PathBuf> {
    let mut out = PathBuf::from(path.trim());
    if !out.is_absolute() {
        return Err(format!("\"{}\" isn't a full file path.", out.display()));
    }
    let extension = match format {
        Format::Glyphs => "glyphs",
        Format::Glyphspackage => "glyphspackage",
        Format::Ufo => "ufo",
    };
    if out
        .extension()
        .is_none_or(|e| !e.eq_ignore_ascii_case(extension))
    {
        let mut name = out.into_os_string();
        name.push(".");
        name.push(extension);
        out = PathBuf::from(name);
    }
    Ok(out)
}

fn notes(open: &Open, format: Format, version: u8, master: &str) -> CmdResult<Vec<String>> {
    let mut notes = Vec::new();
    if format == Format::Ufo {
        match &open.ufo {
            Some(source) => {
                let lost = source.losses(&open.font)?;
                if !lost.is_empty() {
                    notes.push(format!("A UFO can't hold these changes: {}.", listed(lost)));
                }
            }
            None => {
                let work = Scratch::new(&std::env::temp_dir().join("kernest-save-as"))?;
                let (ufo, problems) = export_ufo(&open.font, master, &work.0)?;
                notes.extend(problems);
                // A copy of one weight is meant to hold only that one.
                if open.font.masters.len() == 1 {
                    let back = kernest_import::import(&ufo)?.font;
                    let lost = UfoInPlace::open(&ufo, &back)
                        .ok_or("the UFO couldn't be read back")?
                        .losses(&open.font)?;
                    if !lost.is_empty() {
                        notes.push(format!("A UFO can't hold these changes: {}.", listed(lost)));
                    }
                }
            }
        }
        return Ok(notes);
    }
    if format == Format::Glyphspackage && version < 3 {
        return Err("A .glyphspackage holds Glyphs 3 or 4 files. Choose one of them in Font settings, or save a .glyphs copy.".into());
    }
    let font = set_glyphs_version(&open.font, version)?;
    if let Some(source) = &open.glyphs {
        notes.extend(source.save(&font)?.warning);
    }
    notes.extend(loss_note(open.glyphs.as_ref(), &font)?);
    Ok(notes)
}

/// Writes the font as `target`, and returns it as written.
fn write(
    open: &Open,
    target: &Path,
    format: Format,
    version: u8,
    master: &str,
) -> CmdResult<(Font, Kept)> {
    match format {
        Format::Ufo => write_ufo(open, target, master),
        _ => write_glyphs_source(open, target, format, version),
    }
}

fn write_glyphs_source(
    open: &Open,
    target: &Path,
    format: Format,
    version: u8,
) -> CmdResult<(Font, Kept)> {
    let font = set_glyphs_version(&open.font, version)?;
    // A font that was opened from a Glyphs source keeps its extra data.
    let text = match &open.glyphs {
        Some(source) => source.save(&font)?.text,
        None => kernest_import::glyphs_source_as(&font, version)?,
    };
    if format == Format::Glyphs {
        if target.is_dir() {
            return Err(format!("\"{}\" is a folder.", target.display()));
        }
        replace_file(target, &text)?;
    } else {
        if version < 3 {
            return Err("A .glyphspackage holds Glyphs 3 or 4 files. Choose one of them in Font settings, or save a .glyphs copy.".into());
        }
        replaceable(target, "fontinfo.plist")?;
        // The package's other files (what was open in it, say) go along.
        let from = open
            .path
            .as_deref()
            .filter(|p| open.glyphs.as_ref().is_some_and(InPlace::is_package) && *p != target);
        if let (Some(from), false) = (from, target.exists()) {
            copy_folder(from, target)?;
        }
        kernest_import::write_glyphs_package(target, &text)?;
    }
    let source = InPlace::open(target, &font).ok_or_else(|| {
        format!(
            "\"{}\" was written, but it can't be saved in place.",
            target.display()
        )
    })?;
    Ok((font, Kept::Glyphs(source)))
}

fn write_ufo(open: &Open, target: &Path, master: &str) -> CmdResult<(Font, Kept)> {
    let font = open.font.clone();
    let same = open.path.as_deref() == Some(target);
    // A font that was opened from a UFO keeps its version and extra files.
    if let (Some(source), Some(from)) = (&open.ufo, &open.path) {
        let mut source = source.clone();
        if !same {
            replaceable(target, "metainfo.plist")?;
            let work = Scratch::new(target)?;
            let copy = work.0.join("copy.ufo");
            copy_folder(from, &copy)?;
            source.save(&copy, &font)?;
            move_over(&copy, target)?;
        } else {
            source.save(target, &font)?;
        }
        return Ok((font, Kept::Ufo(source)));
    }
    replaceable(target, "metainfo.plist")?;
    let work = Scratch::new(target)?;
    let (ufo, _) = export_ufo(&font, master, &work.0)?;
    move_over(&ufo, target)?;
    // A UFO holds one weight: with more, the document stays as it is.
    let kept = match UfoInPlace::open(target, &font) {
        Some(source) => Kept::Ufo(source),
        None => Kept::Copy,
    };
    Ok((font, kept))
}

/// Writes `master` of `font` as a UFO inside `dir`, and says what was left out.
fn export_ufo(font: &Font, master: &str, dir: &Path) -> CmdResult<(PathBuf, Vec<String>)> {
    let master = font
        .masters
        .iter()
        .find(|m| m.id == master)
        .or_else(|| font.masters.first())
        .ok_or("the font has no master")?;
    let options = UfoExportOptions {
        masters: vec![master.id.clone()],
        decompose_smart: false,
        color_layers: true,
        production_names: false,
    };
    let report = kernest_export::export_ufo(font, dir, &options)?;
    let ufo = report
        .files
        .iter()
        .map(PathBuf::from)
        .find(|f| f.extension().is_some_and(|e| e == "ufo"))
        .ok_or("no UFO was written")?;
    Ok((ufo, report.problems))
}

/// Fails unless `target` is free to write: absent, empty, or a folder of the same
/// kind (one holding `marker`).
fn replaceable(target: &Path, marker: &str) -> CmdResult<()> {
    let empty = || std::fs::read_dir(target).is_ok_and(|mut d| d.next().is_none());
    if !target.exists() || (target.is_dir() && (target.join(marker).is_file() || empty())) {
        return Ok(());
    }
    Err(format!(
        "\"{}\" already holds something else. Choose another name.",
        target.display()
    ))
}

/// A folder beside `target` to build in, removed when done with.
struct Scratch(PathBuf);

impl Scratch {
    fn new(target: &Path) -> CmdResult<Scratch> {
        let mut name = target.as_os_str().to_owned();
        name.push(format!(
            ".{}-{:?}.saving",
            std::process::id(),
            std::thread::current().id()
        ));
        let dir = PathBuf::from(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("could not write \"{}\": {e}", dir.display()))?;
        Ok(Scratch(dir))
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn copy_folder(from: &Path, to: &Path) -> CmdResult<()> {
    let fail = |e: std::io::Error| format!("could not copy \"{}\": {e}", from.display());
    std::fs::create_dir_all(to).map_err(fail)?;
    for entry in std::fs::read_dir(from).map_err(fail)? {
        let entry = entry.map_err(fail)?;
        let target = to.join(entry.file_name());
        if entry.file_type().map_err(fail)?.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target).map_err(fail)?;
        }
    }
    Ok(())
}

/// Puts the folder `new` where `target` is, keeping the old one until that worked.
fn move_over(new: &Path, target: &Path) -> CmdResult<()> {
    let fail = |e: std::io::Error| format!("could not write \"{}\": {e}", target.display());
    if !target.exists() {
        return std::fs::rename(new, target).map_err(fail);
    }
    let mut name = target.as_os_str().to_owned();
    name.push(".replaced");
    let old = PathBuf::from(name);
    let _ = std::fs::remove_dir_all(&old);
    std::fs::rename(target, &old).map_err(fail)?;
    if let Err(e) = std::fs::rename(new, target) {
        let _ = std::fs::rename(&old, target);
        return Err(fail(e));
    }
    let _ = std::fs::remove_dir_all(&old);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;
    use kernest_core::structure::add_master;
    use std::collections::BTreeMap;

    fn open(font: Font) -> Open {
        Open {
            font,
            path: None,
            glyphs: None,
            ufo: None,
        }
    }

    /// The document after it moved to `path`.
    fn moved(font: Font, path: &Path, kept: Kept) -> Open {
        let mut out = open(font);
        out.path = Some(path.to_path_buf());
        match kept {
            Kept::Glyphs(source) => out.glyphs = Some(source),
            Kept::Ufo(source) => out.ufo = Some(source),
            Kept::Copy => panic!("the document should have moved"),
        }
        out
    }

    #[test]
    fn a_font_moves_from_glyphs_to_package_and_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("A.glyphs");
        let (font, kept) = write(&open(sample_font()), &file, Format::Glyphs, 3, "m01").unwrap();
        assert!(kernest_import::import(&file).is_ok());
        let doc = moved(font, &file, kept);

        for version in [4, 3] {
            let pkg = dir.path().join(format!("B{version}.glyphspackage"));
            let (font, kept) = write(&doc, &pkg, Format::Glyphspackage, version, "m01").unwrap();
            let back = kernest_import::import(&pkg).unwrap().font;
            assert_eq!(back.glyphs.len(), font.glyphs.len());
            assert_eq!(back.info.glyphs_version, font.info.glyphs_version);
            let Kept::Glyphs(source) = kept else {
                panic!("the document should have moved")
            };
            assert!(source.is_package() && source.unchanged_on_disk(&pkg));
        }
        assert!(notes(&doc, Format::Glyphspackage, 2, "m01").is_err());
    }

    #[test]
    fn a_font_moves_to_a_ufo_and_a_ufo_to_another_name() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("A.ufo");
        let (font, kept) = write(&open(sample_font()), &first, Format::Ufo, 3, "m01").unwrap();
        let mut doc = moved(font, &first, kept);
        std::fs::write(first.join("extra.txt"), "kept").unwrap();
        doc.ufo = UfoInPlace::open(&first, &doc.font);
        doc.font.glyphs[1].layers[0].width += 10.0;

        let second = dir.path().join("B.ufo");
        let (_, kept) = write(&doc, &second, Format::Ufo, 3, "m01").unwrap();
        assert!(matches!(kept, Kept::Ufo(_)));
        assert_eq!(
            std::fs::read_to_string(second.join("extra.txt")).unwrap(),
            "kept"
        );
        let back = kernest_import::import(&second).unwrap().font;
        let name = &doc.font.glyphs[1].name;
        assert_eq!(
            back.glyph(name).unwrap().layers[0].width,
            doc.font.glyphs[1].layers[0].width
        );
        // Nothing is left behind beside the files.
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
    }

    #[test]
    fn a_font_with_two_masters_saves_a_copy_of_one_as_ufo() {
        let (font, bold) = add_master(
            &sample_font(),
            "m01",
            "Bold",
            &BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Bold.ufo");
        let (_, kept) = write(&open(font), &path, Format::Ufo, 3, &bold).unwrap();
        assert!(matches!(kept, Kept::Copy));
        assert_eq!(kernest_import::import(&path).unwrap().font.masters.len(), 1);
    }

    #[test]
    fn a_folder_holding_something_else_is_not_replaced() {
        let dir = tempfile::tempdir().unwrap();
        for (name, format) in [
            ("A.ufo", Format::Ufo),
            ("B.glyphspackage", Format::Glyphspackage),
        ] {
            let path = dir.path().join(name);
            std::fs::create_dir(&path).unwrap();
            std::fs::write(path.join("photo.jpg"), "mine").unwrap();
            assert!(write(&open(sample_font()), &path, format, 3, "m01").is_err());
            assert!(path.join("photo.jpg").is_file());
        }
    }

    #[test]
    fn the_sample_font_loses_nothing_as_a_glyphs_file() {
        let doc = open(sample_font());
        for version in [2, 3, 4] {
            assert_eq!(
                notes(&doc, Format::Glyphs, version, "m01").unwrap(),
                Vec::<String>::new(),
                "version {version}"
            );
        }
        assert_eq!(
            notes(&doc, Format::Ufo, 3, "m01").unwrap(),
            Vec::<String>::new()
        );
    }
}
