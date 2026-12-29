//! SMO-542: the open font's automatic backups, listed and restored.

use std::path::{Path, PathBuf};

use kernest_core::Font;
use serde::Serialize;
use tauri::State;

use crate::commands::{doc_mut, lock, status, CmdResult, DocStatus, Document};
use crate::docs::Doc;
use crate::safety::{backups_dir, folder_name, write_backup};
use crate::settings::SettingsState;

/// What a backup holds that the one before it didn't.
#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    /// The oldest backup kept: nothing to compare it with.
    First,
    Glyphs,
    Spacing,
    Colour,
    Features,
    Other,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    path: String,
    /// When it was made, in seconds since 1970.
    time: u64,
    change: Change,
    /// Glyphs whose drawing changed, or all of them for the oldest.
    glyphs: usize,
}

fn change(older: &Font, newer: &Font) -> (Change, usize) {
    let mut drawings = 0;
    let mut widths = false;
    for glyph in &newer.glyphs {
        let Some(before) = older.glyph(&glyph.name) else {
            drawings += 1;
            continue;
        };
        let shapes = |g: &kernest_core::Glyph| {
            g.layers
                .iter()
                .filter(|l| l.is_master())
                .map(|l| l.shapes.clone())
                .collect::<Vec<_>>()
        };
        if shapes(before) != shapes(glyph) {
            drawings += 1;
        }
        widths |= before
            .layers
            .iter()
            .map(|l| l.width)
            .ne(glyph.layers.iter().map(|l| l.width));
    }
    drawings += older
        .glyphs
        .iter()
        .filter(|g| newer.glyph(&g.name).is_none())
        .count();
    let kind = if drawings > 0 {
        Change::Glyphs
    } else if widths || older.kerning != newer.kerning || older.kerning_rtl != newer.kerning_rtl {
        Change::Spacing
    } else if older.palettes != newer.palettes || older.master_palettes != newer.master_palettes {
        Change::Colour
    } else if older.features != newer.features {
        Change::Features
    } else {
        Change::Other
    };
    (kind, drawings)
}

/// The backups in `dir`, newest first. One that can't be read is left out.
fn list(dir: &Path) -> Vec<Backup> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_dir() && p.extension().is_some_and(|x| x == "kernest"))
        .collect();
    // Their names carry the time, so this is oldest first.
    paths.sort();
    let mut older: Option<Font> = None;
    let mut out = Vec::new();
    for path in paths {
        let Ok((font, _)) = kernest_import::open_package(&path) else {
            continue;
        };
        let (kind, glyphs) = match &older {
            Some(before) => change(before, &font),
            None => (Change::First, font.glyphs.len()),
        };
        let time = std::fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        out.push(Backup {
            path: path.display().to_string(),
            time,
            change: kind,
            glyphs,
        });
        older = Some(font);
    }
    out.reverse();
    out
}

fn folder(doc: &Document) -> PathBuf {
    backups_dir().join(folder_name(doc.path.as_deref(), &doc.font.info.family_name))
}

#[tauri::command]
pub async fn list_backups(state: Doc) -> CmdResult<Vec<Backup>> {
    let dir = {
        let mut guard = lock(&state)?;
        folder(doc_mut(&mut guard)?)
    };
    tauri::async_runtime::spawn_blocking(move || list(&dir))
        .await
        .map_err(|e| format!("Reading the backups stopped unexpectedly: {e}"))
}

/// Puts a backup's content into the open font as one undoable step. The file is not
/// written, and what is being replaced is backed up first when it isn't saved.
#[tauri::command]
pub fn restore_backup(
    state: Doc,
    settings: State<SettingsState>,
    path: String,
) -> CmdResult<DocStatus> {
    let keep = settings
        .0
        .lock()
        .map_err(|_| "Internal error: settings lock poisoned")?
        .user
        .keep_backups as usize;
    let from = PathBuf::from(&path);
    let (font, _) = kernest_import::open_package(&from)?;
    let mut guard = lock(&state)?;
    let doc = doc_mut(&mut guard)?;
    if from.parent() != Some(folder(doc).as_path()) {
        return Err("That isn't one of this font's backups.".into());
    }
    if doc.needs_backup() {
        // One more than is kept, so the backup being restored isn't the one dropped.
        let unix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() as i64);
        let name = folder_name(doc.path.as_deref(), &doc.font.info.family_name);
        write_backup(&backups_dir(), &name, &doc.font, keep + 1, unix)?;
        let revision = doc.revision;
        doc.backed_up(revision);
    }
    if doc
        .history
        .apply_font(&mut doc.font, font)
        .map_err(|e| e.to_string())?
    {
        doc.revision += 1;
    }
    Ok(status(doc))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernest_core::sample::sample_font;

    #[test]
    fn says_what_changed_since_the_one_before() {
        let before = sample_font();
        assert_eq!(change(&before, &before), (Change::Other, 0));
        let mut after = before.clone();
        after.features.push_str("\n# note");
        assert_eq!(change(&before, &after).0, Change::Features);
        after.glyph_mut("H").unwrap().layers[0].width += 10.0;
        assert_eq!(change(&before, &after).0, Change::Spacing);
        after.glyph_mut("H").unwrap().layers[0].shapes.clear();
        assert_eq!(change(&before, &after), (Change::Glyphs, 1));
    }

    #[test]
    fn lists_newest_first_and_leaves_out_what_cant_be_read() {
        let root = tempfile::tempdir().unwrap();
        let mut font = sample_font();
        write_backup(root.path(), "F", &font, 10, 1_000).unwrap();
        font.glyph_mut("H").unwrap().layers[0].shapes.clear();
        write_backup(root.path(), "F", &font, 10, 2_000).unwrap();
        std::fs::create_dir_all(root.path().join("F").join("broken.kernest")).unwrap();
        let found = list(&root.path().join("F"));
        let kinds: Vec<_> = found.iter().map(|b| b.change).collect();
        assert_eq!(kinds, vec![Change::Glyphs, Change::First]);
    }
}
