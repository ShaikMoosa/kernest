//! Several fonts open at once (SMO-465): each font window holds its own document
//! and undo history. Commands take a [`Doc`], which is the document of the window
//! that called; the preview windows see the font window that was used last.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use kernest_core::family::FamilyReport;
use kernest_core::Font;
use kernest_export::{ExportOptions, ExportReport};
use serde::Serialize;
use tauri::ipc::{CommandArg, CommandItem, InvokeError};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, Webview, WebviewWindowBuilder};

use crate::commands::{load_custom_glyph_data, lock, AppState, CmdResult};
use crate::launch::{LaunchLinks, LaunchPaths, Link};

/// A path that names an open window's font in place of a file.
const OPEN_PREFIX: &str = "open:";

#[derive(Default)]
pub struct Documents {
    docs: Mutex<HashMap<String, Arc<AppState>>>,
    /// The font window used last.
    active: Mutex<Option<String>>,
    next: AtomicU32,
}

/// Whether a window of this label holds a font (the others only preview one).
pub fn is_font_window(label: &str) -> bool {
    label == "main" || label.starts_with("font-")
}

impl Documents {
    /// The document a window works on.
    pub fn of(&self, label: &str) -> Arc<AppState> {
        let label = if is_font_window(label) {
            label.to_string()
        } else {
            self.active()
        };
        let mut docs = self.docs.lock().unwrap_or_else(|e| e.into_inner());
        docs.entry(label).or_default().clone()
    }

    pub fn active(&self) -> String {
        let active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        active.clone().unwrap_or_else(|| "main".into())
    }

    pub fn set_active(&self, label: &str) {
        *self.active.lock().unwrap_or_else(|e| e.into_inner()) = Some(label.to_string());
    }

    /// Forgets a closed window's font. When it was the active one, another open
    /// window takes over and is returned.
    pub fn remove(&self, label: &str, open: &[String]) -> Option<String> {
        self.docs
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(label);
        if self.active() != label {
            return None;
        }
        let next = open.iter().find(|l| *l != label)?;
        self.set_active(next);
        Some(next.clone())
    }

    /// Every window that has a font, the main window first, then in opening order.
    pub(crate) fn with_fonts(&self) -> Vec<(String, Font, Option<PathBuf>)> {
        let docs: Vec<(String, Arc<AppState>)> = {
            let docs = self.docs.lock().unwrap_or_else(|e| e.into_inner());
            docs.iter().map(|(l, d)| (l.clone(), d.clone())).collect()
        };
        let mut out: Vec<_> = docs
            .into_iter()
            .filter_map(|(label, state)| {
                let guard = lock(&state).ok()?;
                let doc = guard.as_ref()?;
                Some((label, doc.font.clone(), doc.path.clone()))
            })
            .collect();
        out.sort_by_key(|(label, ..)| window_number(label));
        out
    }
}

/// "main" is 0, "font-3" is 3.
fn window_number(label: &str) -> u32 {
    label
        .strip_prefix("font-")
        .and_then(|n| n.parse().ok())
        .unwrap_or(0)
}

/// The calling window's document.
pub struct Doc(Arc<AppState>);

impl std::ops::Deref for Doc {
    type Target = AppState;
    fn deref(&self) -> &AppState {
        &self.0
    }
}

impl<'de, R: Runtime> CommandArg<'de, R> for Doc {
    fn from_command(command: CommandItem<'de, R>) -> Result<Self, InvokeError> {
        let webview = command.message.webview_ref();
        Ok(Doc(webview.state::<Documents>().of(webview.label())))
    }
}

/// Reads a font to compare with or take masters from: a file, or the font another
/// window has open (`open:<window>`).
pub(crate) fn source_font(app: &AppHandle, path: &str) -> CmdResult<Font> {
    let path = path.trim();
    match path.strip_prefix(OPEN_PREFIX) {
        Some(label) => {
            let state = app.state::<Documents>().of(label);
            let guard = lock(&state)?;
            guard
                .as_ref()
                .map(|d| d.font.clone())
                .ok_or_else(|| "That font isn't open any more.".to_string())
        }
        None => crate::import::load_source_font(Path::new(path)),
    }
}

/// What to call a source: its file name, or the open font's family name.
pub(crate) fn source_name(path: &str, font: &Font) -> String {
    let path = path.trim();
    if path.starts_with(OPEN_PREFIX) {
        return font.info.family_name.clone();
    }
    Path::new(path)
        .file_name()
        .map_or_else(|| path.to_string(), |s| s.to_string_lossy().into_owned())
}

/// Whether two paths name the same font: the same file or package, or a file inside
/// a package folder that is open.
fn same_font(open: &Path, asked: &str) -> bool {
    let norm = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_lowercase();
    let (open, asked) = (norm(&open.display().to_string()), norm(asked));
    asked == open
        || asked
            .strip_prefix(&open)
            .is_some_and(|rest| rest.starts_with('/') && open.ends_with(".kernest"))
}

/// The copied glyphs, kept here so that every font window can paste them without
/// asking the webview for the system clipboard.
#[derive(Default)]
pub struct Clipboard(Mutex<Option<String>>);

#[tauri::command]
pub fn set_glyph_clipboard(clipboard: State<Clipboard>, text: String) -> CmdResult<()> {
    *clipboard.0.lock().map_err(|e| e.to_string())? = Some(text);
    Ok(())
}

#[tauri::command]
pub fn glyph_clipboard(clipboard: State<Clipboard>) -> CmdResult<Option<String>> {
    Ok(clipboard.0.lock().map_err(|e| e.to_string())?.clone())
}

/// Brings forward the window that already has the font at `path`, if one does,
/// and hands another window the `link` to follow.
#[tauri::command]
pub fn focus_font(
    app: AppHandle,
    webview: Webview,
    path: String,
    link: Option<Link>,
) -> CmdResult<bool> {
    let open = app.state::<Documents>().with_fonts();
    let already = open
        .iter()
        .find(|(_, _, p)| p.as_deref().is_some_and(|p| same_font(p, &path)));
    let Some(window) = already.and_then(|(label, ..)| app.get_webview_window(label)) else {
        return Ok(false);
    };
    let _ = window.unminimize();
    window.set_focus().map_err(|e| e.to_string())?;
    if let Some(link) = link {
        // Not to the caller itself, which would ask again.
        if window.label() != webview.label() {
            app.emit_to(window.label(), "open-link", link)
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(true)
}

/// Opens another font window. Once it has loaded it opens `request` (a path,
/// `kernest:new` or `kernest:sample`) or follows `link`. Async on purpose:
/// building a window from a synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn open_font_window(
    app: AppHandle,
    request: Option<String>,
    link: Option<Link>,
) -> CmdResult<()> {
    let docs = app.state::<Documents>();
    let number = docs.next.fetch_add(1, Ordering::Relaxed) + 1;
    let label = format!("font-{number}");
    let mut config = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or("the app has no window settings")?;
    config.label = label.clone();
    // Offset from the window it came from, so it doesn't hide it exactly.
    config.center = false;
    let step = f64::from(number % 8) * 32.0;
    (config.x, config.y) = (Some(40.0 + step), Some(40.0 + step));
    if let Some(request) = request {
        app.state::<LaunchPaths>().add(&label, request);
    }
    if let Some(link) = link {
        if let Ok(mut all) = app.state::<LaunchLinks>().0.lock() {
            all.entry(label.clone()).or_default().push(link);
        }
    }
    docs.set_active(&label);
    WebviewWindowBuilder::from_config(&app, &config)
        .and_then(|b| b.build())
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenFont {
    /// Stands for this font where a file path is asked for.
    path: String,
    family_name: String,
    /// The file it was opened from, if it has one.
    file_name: Option<String>,
}

/// The fonts open in the other windows.
#[tauri::command]
pub fn open_fonts(webview: Webview, docs: State<Documents>) -> Vec<OpenFont> {
    docs.with_fonts()
        .into_iter()
        .filter(|(label, ..)| label != webview.label())
        .map(|(label, font, path)| OpenFont {
            path: format!("{OPEN_PREFIX}{label}"),
            family_name: font.info.family_name,
            file_name: path.and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned())),
        })
        .collect()
}

/// Whether the calling window is the font window used last: only that one drives
/// the preview windows.
#[tauri::command]
pub fn is_active_document(webview: Webview, docs: State<Documents>) -> bool {
    docs.active() == webview.label()
}

/// File › Compare Family: where the open fonts differ.
#[tauri::command]
pub fn compare_family(docs: State<Documents>) -> CmdResult<FamilyReport> {
    let open = docs.with_fonts();
    if open.len() < 2 {
        return Err("Open at least two fonts to compare a family.".into());
    }
    let fonts: Vec<&Font> = open.iter().map(|(_, f, _)| f).collect();
    Ok(kernest_core::family::compare(&fonts))
}

/// Exports every open font into one folder. Nothing is written when two fonts
/// would go to the same file.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn export_all(
    docs: State<'_, Documents>,
    variable: bool,
    statics: bool,
    out_dir: String,
    ttf: Option<bool>,
    otf: Option<bool>,
    woff2: Option<bool>,
    woff: Option<bool>,
    remove_overlaps: Option<bool>,
    apply_metrics_keys: Option<bool>,
    autohint: Option<bool>,
    production_names: Option<bool>,
    afm: Option<bool>,
    leave_empty: Option<bool>,
) -> CmdResult<ExportReport> {
    let opts = crate::export::options(
        variable,
        statics,
        &out_dir,
        [ttf, otf, woff2, woff],
        [remove_overlaps, apply_metrics_keys, autohint],
        [production_names, afm],
    )?;
    let mut fonts: Vec<(Font, ExportOptions)> = docs
        .with_fonts()
        .into_iter()
        .map(|(_, font, path)| {
            let mut opts = opts.clone();
            opts.assets_dir = path.and_then(|p| p.parent().map(Path::to_path_buf));
            (font, opts)
        })
        .collect();
    if leave_empty == Some(true) {
        for (font, _) in &mut fonts {
            *font = kernest_core::quickcheck::without_empty(font)?;
        }
    }
    tauri::async_runtime::spawn_blocking(move || kernest_export::export_all(&fonts))
        .await
        .map_err(|e| format!("Export stopped unexpectedly: {e}"))?
}

/// File › Exit: every font window is asked to close, so each can offer to save.
#[tauri::command]
pub fn exit_app(app: AppHandle) {
    for (label, window) in app.webview_windows() {
        if is_font_window(&label) {
            let _ = window.close();
        }
    }
}

/// A font window came to the front.
pub(crate) fn focused(app: &AppHandle, label: &str) {
    let docs = app.state::<Documents>();
    let changed = docs.active() != label;
    docs.set_active(label);
    activated(app, label, changed);
}

/// Follows the window that is now the active one.
pub(crate) fn activated(app: &AppHandle, label: &str, changed: bool) {
    let docs = app.state::<Documents>();
    // Custom glyph data belongs to the folder of the font being worked on.
    let folder = {
        let state = docs.of(label);
        let guard = lock(&state);
        guard.ok().and_then(|g| {
            g.as_ref().and_then(|d| {
                kernest_core::displayparams::glyph_data_dir(&d.font, d.path.as_deref()?.parent())
                    .map(Path::to_path_buf)
            })
        })
    };
    load_custom_glyph_data(folder.as_deref());
    if changed {
        let _ = app.emit("document-active", label);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_window_has_its_own_document() {
        let docs = Documents::default();
        let (main, second) = (docs.of("main"), docs.of("font-1"));
        assert!(!Arc::ptr_eq(&main, &second));
        assert!(Arc::ptr_eq(&main, &docs.of("main")));
        // A preview window sees the window used last.
        docs.set_active("font-1");
        assert!(Arc::ptr_eq(&docs.of("preview"), &second));
        let next = docs.remove("font-1", &["main".into(), "preview".into()]);
        assert_eq!(next.as_deref(), Some("main"));
        assert_eq!(docs.active(), "main");
        assert!(!Arc::ptr_eq(&docs.of("font-1"), &second));
    }

    #[test]
    fn a_font_already_open_is_recognised() {
        let open = Path::new(r"C:\Fonts\My.kernest");
        assert!(same_font(open, "c:/fonts/my.kernest"));
        assert!(same_font(open, r"C:\Fonts\My.kernest\font.json"));
        assert!(!same_font(open, r"C:\Fonts\My.kernest2"));
        assert!(!same_font(Path::new(r"C:\a.glyphs"), r"C:\a.glyphs\x"));
    }
}
