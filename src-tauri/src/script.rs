//! Scripts and plug-ins: discovery, the out-of-process runner, and reporters.
//!
//! Scripts are `.py` files in the per-user Scripts folder (folders become
//! submenus, `# MenuTitle:` sets the name). Plug-ins live in the Plugins folder,
//! each with a `plugin.json` manifest. A run sends the font snapshot to Python,
//! streams its output to the console, and applies the changed font as one undo
//! step. Reporters only return drawing instructions.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use kernest_script::{DrawItem, GlyphInfo, Kind, OutputLine, Request, RunnerConfig, Selection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, Webview};
use tauri_plugin_opener::OpenerExt;

use crate::commands::{doc_mut, lock, AppState, CmdResult};
use crate::docs::Documents;
use crate::settings::{kernest_dir, SettingsState};

/// The cancel token of the script currently running, if any.
#[derive(Default)]
pub struct ScriptState(pub Mutex<Option<Arc<AtomicBool>>>);

pub fn scripts_dir() -> PathBuf {
    kernest_dir().join("Scripts")
}

pub fn plugins_dir() -> PathBuf {
    kernest_dir().join("Plugins")
}

fn manifest_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/kernest-script")
}

/// Where bundled samples and the Python package live: the crate in development,
/// the app's resources in a shipped build.
fn resource_root(app: &AppHandle) -> CmdResult<PathBuf> {
    if cfg!(debug_assertions) {
        Ok(manifest_root())
    } else {
        app.path()
            .resource_dir()
            .map_err(|e| format!("Could not locate app resources: {e}"))
    }
}

pub(crate) fn resolve_python(
    app: &AppHandle,
    settings: &crate::settings::Settings,
) -> CmdResult<PathBuf> {
    let bundled = if cfg!(debug_assertions) || settings.python_path.is_some() {
        None
    } else {
        Some(resource_root(app)?)
    };
    choose_python(
        settings.python_path.as_deref(),
        bundled.as_deref(),
        kernest_script::find_python,
    )
}

/// Which Python runs scripts (Handbook 16.6.1): the one set in Settings › Python;
/// else the runtime bundled with the app (`resources`, in a shipped build); else, in
/// development, a Python found on the computer.
fn choose_python(
    custom: Option<&str>,
    resources: Option<&Path>,
    find: impl FnOnce() -> Option<PathBuf>,
) -> CmdResult<PathBuf> {
    if let Some(p) = custom {
        return Ok(PathBuf::from(p));
    }
    if let Some(root) = resources {
        return Ok(root.join("python/runtime/python.exe"));
    }
    find().ok_or_else(|| {
        "Python was not found. Install Python or set its path in Settings › Python.".into()
    })
}

/// The version a Python reports (`3.12.1`), or `None` if it doesn't run.
fn python_version(path: &Path) -> Option<String> {
    std::process::Command::new(path)
        .args(["-c", "import sys; print(sys.version.split()[0])"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|v| !v.is_empty())
}

fn runner_config(app: &AppHandle, settings: &crate::settings::Settings) -> CmdResult<RunnerConfig> {
    let package_dir = resource_root(app)?.join("python");
    let python = resolve_python(app, settings)?;
    let mut cfg = RunnerConfig::new(python, package_dir);
    cfg.timeout = std::time::Duration::from_secs(60);
    cfg.import_dirs = vec![crate::modules::modules_dir(), scripts_dir()];
    Ok(cfg)
}

/// The Python Kernest would run: its path and version (for Settings › Python).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonInfo {
    pub path: String,
    pub version: Option<String>,
    pub bundled: bool,
}

#[tauri::command]
pub fn python_info(app: AppHandle, settings: State<SettingsState>) -> CmdResult<PythonInfo> {
    let s = settings_of(&settings)?;
    let path = resolve_python(&app, &s)?;
    let bundled = s.python_path.is_none() && !cfg!(debug_assertions);
    let version = python_version(&path);
    Ok(PythonInfo {
        path: path.to_string_lossy().to_string(),
        version,
        bundled,
    })
}

/// `scripts.log` in the logs folder, for "Also write to the log file". Started
/// over once it passes a megabyte.
fn open_script_log() -> Option<std::fs::File> {
    let dir = crate::safety::logs_dir();
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join("scripts.log");
    let full = std::fs::metadata(&path).is_ok_and(|m| m.len() > 1_000_000);
    std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(!full)
        .truncate(full)
        .open(path)
        .ok()
}

// ---------- Discovery ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptEntry {
    pub name: String,
    pub path: String,
    /// Submenu path relative to the Scripts folder ("" at the top level).
    pub folder: String,
    /// The script's `__doc__`, shown as its menu tooltip.
    pub doc: Option<String>,
}

/// Reads `# MenuTitle:` from the head of a script, else uses the file stem.
fn menu_title(path: &Path) -> String {
    if let Ok(text) = std::fs::read_to_string(path) {
        for line in text.lines().take(30) {
            if let Some(rest) = line.trim().strip_prefix("# MenuTitle:") {
                let title = rest.trim();
                if !title.is_empty() {
                    return title.to_string();
                }
            }
        }
    }
    path.file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "Script".into())
}

/// The text a script describes itself with: `__doc__ = """…"""`, else the
/// docstring it opens with.
fn script_doc(text: &str) -> Option<String> {
    let mut opening = true;
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let trimmed = line.trim();
        let value = match trimmed.strip_prefix("__doc__") {
            Some(rest) => rest.trim_start().strip_prefix('='),
            None => opening.then_some(trimmed),
        };
        if let Some(value) = value {
            let start = at + line.find(value.trim_start()).unwrap_or(0);
            let quoted = &text[start..];
            let quoted = quoted.strip_prefix(['r', 'u']).unwrap_or(quoted);
            for quote in ["\"\"\"", "'''"] {
                if let Some(body) = quoted.strip_prefix(quote) {
                    let doc = body.split(quote).next()?.trim();
                    let lines: Vec<&str> = doc.lines().map(str::trim).collect();
                    return (!doc.is_empty()).then(|| lines.join("\n"));
                }
            }
        }
        // A docstring only counts before the first statement.
        opening &= trimmed.is_empty()
            || trimmed.starts_with('#')
            || trimmed.starts_with("from __future__");
        at += line.len();
    }
    None
}

fn walk_scripts(dir: &Path, base: &Path, out: &mut Vec<ScriptEntry>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_scripts(&path, base, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("py") {
            let folder = path
                .parent()
                .and_then(|p| p.strip_prefix(base).ok())
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_default();
            out.push(ScriptEntry {
                name: menu_title(&path),
                doc: std::fs::read_to_string(&path)
                    .ok()
                    .and_then(|text| script_doc(&text)),
                path: path.to_string_lossy().to_string(),
                folder,
            });
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginParam {
    pub name: String,
    #[serde(default)]
    pub label: String,
    #[serde(rename = "type", default = "default_param_type")]
    pub kind: String,
    #[serde(default)]
    pub default: serde_json::Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

fn default_param_type() -> String {
    "number".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub entry: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub min_kernest: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub parameters: Vec<PluginParam>,
    /// A file-format plug-in's extension, without the dot.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub extension: String,
    /// A file-format plug-in opens files of its extension into the font…
    #[serde(default)]
    pub imports: bool,
    /// …and/or writes the font to one.
    #[serde(default)]
    pub exports: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInfo {
    #[serde(flatten)]
    pub manifest: PluginManifest,
    pub enabled: bool,
    /// Folder name under Plugins, used as the stable id.
    pub id: String,
}

pub fn parse_manifest(json: &str) -> CmdResult<PluginManifest> {
    let m: PluginManifest =
        serde_json::from_str(json).map_err(|e| format!("Bad plugin.json: {e}"))?;
    if m.name.trim().is_empty() {
        return Err("plugin.json needs a name.".into());
    }
    let kinds = [
        "filter",
        "reporter",
        "general",
        "palette",
        "tool",
        "fileformat",
    ];
    if !kinds.contains(&m.kind.as_str()) {
        return Err(format!("Unknown plug-in type \"{}\".", m.kind));
    }
    if m.kind == "fileformat" {
        if m.extension.is_empty() || !m.extension.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err("A file-format plug-in needs an extension, such as \"ttx\".".into());
        }
        if !m.imports && !m.exports {
            return Err("A file-format plug-in needs \"imports\" or \"exports\".".into());
        }
    }
    if m.entry.trim().is_empty() {
        return Err("plugin.json needs an entry file.".into());
    }
    Ok(m)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let dest = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &dest)?;
        } else {
            std::fs::copy(entry.path(), dest)?;
        }
    }
    Ok(())
}

/// Copies the bundled sample scripts and plug-ins into the user folders the
/// first time, so the menus are not empty on a fresh install.
fn seed_samples(app: &AppHandle) {
    let root = resource_root(app).ok();
    let Some(root) = root else { return };
    let samples = root.join("samples");
    let scripts_from = samples.join("scripts");
    let plugins_from = samples.join("plugins");
    let scripts_to = scripts_dir();
    let plugins_to = plugins_dir();
    if scripts_from.is_dir() && !scripts_to.exists() {
        let _ = copy_dir(&scripts_from, &scripts_to);
    }
    seed_plugins(&plugins_from, &plugins_to);
}

/// Copies each sample plug-in once, and notes it in `.seeded`: one the user has
/// removed stays removed, and one that a later version adds still arrives.
fn seed_plugins(from: &Path, to: &Path) {
    let Ok(entries) = std::fs::read_dir(from) else {
        return;
    };
    let note = to.join(".seeded");
    let mut seeded: Vec<String> = std::fs::read_to_string(&note)
        .unwrap_or_default()
        .lines()
        .map(String::from)
        .collect();
    let before = seeded.len();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !entry.path().is_dir() || seeded.contains(&name) {
            continue;
        }
        let dest = to.join(&name);
        // Anything already there is the user's, a link to nowhere included.
        if dest.symlink_metadata().is_err() && copy_dir(&entry.path(), &dest).is_err() {
            // Leave nothing half copied, so it is tried again next time.
            let _ = std::fs::remove_dir_all(&dest);
            continue;
        }
        seeded.push(name);
    }
    if seeded.len() > before {
        let _ = std::fs::write(note, seeded.join("\n"));
    }
}

// ---------- Running ----------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptResult {
    pub ok: bool,
    pub output: Vec<OutputLine>,
    pub error: Option<String>,
    pub applied: bool,
    pub revision: u64,
    pub draw: Vec<DrawItem>,
    /// Lines of text the script asked to open in new tabs.
    pub tabs: Vec<String>,
}

/// What Glyphs scripts read off a glyph that the saved font doesn't hold.
fn glyph_info(font: &kernest_core::Font) -> std::collections::BTreeMap<String, GlyphInfo> {
    use kernest_core::glyphdata::Category as C;
    font.glyphs
        .iter()
        .map(|g| {
            // Glyphs calls every letter "Letter", whatever its case.
            let category = match g.category() {
                C::Uppercase | C::Lowercase | C::Letter => "Letter",
                C::Number => "Number",
                C::Punctuation => "Punctuation",
                C::Symbol => "Symbol",
                C::Separator => "Separator",
                C::Mark => "Mark",
                C::Other => "Other",
                C::Custom(name) => name,
            };
            let info = GlyphInfo {
                category: category.into(),
                sub_category: g.subcategory(),
                script: g.script().to_lowercase(),
                case: g
                    .case_override
                    .clone()
                    .unwrap_or_else(|| kernest_core::featuretokens::case_of(g).into()),
            };
            (g.name.clone(), info)
        })
        .collect()
}

fn selection(
    font: &kernest_core::Font,
    current: Option<String>,
    master_id: Option<String>,
    glyphs: Vec<String>,
) -> Selection {
    let master_id = master_id
        .filter(|m| !m.is_empty())
        .or_else(|| font.masters.first().map(|m| m.id.clone()))
        .unwrap_or_default();
    Selection {
        glyphs,
        current_glyph: current,
        layers: vec![master_id.clone()],
        master_id,
    }
}

/// Runs a request, streaming output to the console, and applies the changed font
/// (unless it is a reporter). Holds the cancel token so `cancel_script` can stop it.
#[allow(clippy::too_many_arguments)]
fn execute(
    app: &AppHandle,
    label: &str,
    state: &AppState,
    script_state: &State<ScriptState>,
    config: &RunnerConfig,
    request: Request,
    apply: bool,
    log: bool,
) -> CmdResult<ScriptResult> {
    let token = Arc::new(AtomicBool::new(false));
    {
        let mut slot = script_state
            .0
            .lock()
            .map_err(|_| "Internal error: script lock poisoned")?;
        if slot.is_some() {
            return Err("A script is already running. Cancel it first.".into());
        }
        *slot = Some(token.clone());
    }

    let mut log = log.then(open_script_log).flatten();
    let outcome = kernest_script::run(config, &request, token.clone(), |line| {
        if let Some(file) = log.as_mut() {
            // A full disk mustn't stop the script.
            let _ = writeln!(file, "{}", line.text);
        }
        let _ = app.emit_to(label, "script-output", &line);
    });

    {
        let mut slot = script_state
            .0
            .lock()
            .map_err(|_| "Internal error: script lock poisoned")?;
        *slot = None;
    }

    let outcome = outcome?;
    let ok = outcome.ok();
    let mut result = ScriptResult {
        ok,
        output: outcome.output,
        error: outcome.error.clone(),
        applied: false,
        revision: 0,
        draw: outcome.draw,
        tabs: if apply { outcome.tabs } else { Vec::new() },
    };

    if ok && apply {
        if let Some(next) = outcome.font {
            let mut guard = lock(state)?;
            let doc = doc_mut(&mut guard)?;
            let changed = doc
                .history
                .apply_font(&mut doc.font, next)
                .map_err(|e| e.to_string())?;
            if changed {
                doc.revision += 1;
                doc.preview = None;
                result.applied = true;
            }
            result.revision = doc.revision;
        }
    }
    Ok(result)
}

pub(crate) fn settings_of(state: &State<SettingsState>) -> CmdResult<crate::settings::Settings> {
    Ok(state
        .0
        .lock()
        .map_err(|_| "Internal error: settings lock poisoned")?
        .clone())
}

#[tauri::command]
pub fn list_scripts(app: AppHandle) -> CmdResult<Vec<ScriptEntry>> {
    seed_samples(&app);
    let dir = scripts_dir();
    let mut out = Vec::new();
    walk_scripts(&dir, &dir, &mut out);
    out.sort_by(|a, b| a.folder.cmp(&b.folder).then(a.name.cmp(&b.name)));
    Ok(out)
}

#[tauri::command]
pub fn list_plugins(app: AppHandle, settings: State<SettingsState>) -> CmdResult<Vec<PluginInfo>> {
    seed_samples(&app);
    let s = settings_of(&settings)?;
    let dir = plugins_dir();
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let manifest_path = path.join("plugin.json");
            if !manifest_path.is_file() {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&manifest_path) else {
                continue;
            };
            match parse_manifest(&text) {
                Ok(manifest) => {
                    let id = entry.file_name().to_string_lossy().to_string();
                    let enabled = s.plugin_enabled(&manifest.name);
                    out.push(PluginInfo {
                        manifest,
                        enabled,
                        id,
                    });
                }
                Err(_) => continue,
            }
        }
    }
    out.sort_by(|a, b| a.manifest.name.cmp(&b.manifest.name));
    Ok(out)
}

/// Runs off the main thread so the IPC loop stays free to process `cancel_script`
/// while a script blocks; a sync command would queue the cancel behind the run.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn run_script(
    app: AppHandle,
    webview: Webview,
    code: Option<String>,
    path: Option<String>,
    current: Option<String>,
    master_id: Option<String>,
    glyphs: Vec<String>,
    log: Option<bool>,
) -> CmdResult<ScriptResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Documents>().of(webview.label());
        let settings = app.state::<SettingsState>();
        let script_state = app.state::<ScriptState>();
        let config = runner_config(&app, &settings_of(&settings)?)?;
        let (font, sel) = {
            let mut guard = lock(&state)?;
            let doc = doc_mut(&mut guard)?;
            (
                doc.font.clone(),
                selection(&doc.font, current, master_id, glyphs),
            )
        };
        let kind = if code.is_some() {
            Kind::Macro
        } else {
            Kind::Script
        };
        let info = glyph_info(&font);
        let mut request = Request::new(kind, font, sel);
        request.glyph_info = info;
        request.code = code;
        request.path = path;
        execute(
            &app,
            webview.label(),
            &state,
            &script_state,
            &config,
            request,
            true,
            log.unwrap_or(false),
        )
    })
    .await
    .map_err(|e| format!("Internal error: script task failed: {e}"))?
}

#[tauri::command]
pub fn cancel_script(script_state: State<ScriptState>) -> CmdResult<()> {
    if let Some(token) = script_state
        .0
        .lock()
        .map_err(|_| "Internal error: script lock poisoned")?
        .as_ref()
    {
        token.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// The entry file of the filter plug-in called `name`; `None` when no plug-in has
/// that name, and why it can't run when it is one.
pub(crate) fn filter_entry(app: &AppHandle, name: &str) -> Option<CmdResult<PathBuf>> {
    let settings = app.state::<SettingsState>();
    match find_plugin(app, &settings, name) {
        Ok((entry, manifest)) => (manifest.kind == "filter").then_some(Ok(entry)),
        Err(why) => why.contains("disabled").then_some(Err(why)),
    }
}

/// `font` after a filter plug-in ran on `glyphs` (export's Filter parameters).
pub(crate) fn filter_font(
    app: &AppHandle,
    font: kernest_core::Font,
    master_id: &str,
    glyphs: Vec<String>,
    entry: &Path,
    params: serde_json::Map<String, serde_json::Value>,
) -> CmdResult<kernest_core::Font> {
    let settings = app.state::<SettingsState>();
    let config = runner_config(app, &settings_of(&settings)?)?;
    let sel = Selection {
        glyphs,
        current_glyph: None,
        master_id: master_id.to_string(),
        layers: vec![master_id.to_string()],
    };
    let info = glyph_info(&font);
    let mut request = Request::new(Kind::Filter, font, sel);
    request.glyph_info = info;
    request.path = Some(entry.to_string_lossy().to_string());
    request.params = params.into();
    let token = Arc::new(AtomicBool::new(false));
    let outcome = kernest_script::run(&config, &request, token, |_| {})?;
    if let Some(error) = outcome.error {
        return Err(error);
    }
    outcome
        .font
        .ok_or_else(|| "The filter returned no font.".into())
}

fn find_plugin(
    app: &AppHandle,
    settings: &State<SettingsState>,
    name: &str,
) -> CmdResult<(PathBuf, PluginManifest)> {
    seed_samples(app);
    let s = settings_of(settings)?;
    let dir = plugins_dir();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let manifest_path = path.join("plugin.json");
            if !manifest_path.is_file() {
                continue;
            }
            let Ok(text) = std::fs::read_to_string(&manifest_path) else {
                continue;
            };
            let Ok(manifest) = parse_manifest(&text) else {
                continue;
            };
            if manifest.name == name {
                if !s.plugin_enabled(&manifest.name) {
                    return Err(format!("The plug-in \"{}\" is disabled.", name));
                }
                let id = entry.file_name().to_string_lossy().to_string();
                let entry_path = dir.join(id).join(&manifest.entry);
                return Ok((entry_path, manifest));
            }
        }
    }
    Err(format!("No plug-in named \"{}\".", name))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn run_filter_plugin(
    app: AppHandle,
    webview: Webview,
    name: String,
    params: serde_json::Value,
    current: Option<String>,
    master_id: Option<String>,
    glyphs: Vec<String>,
    apply: Option<bool>,
    log: Option<bool>,
) -> CmdResult<ScriptResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Documents>().of(webview.label());
        let settings = app.state::<SettingsState>();
        let script_state = app.state::<ScriptState>();
        let (entry, _manifest) = find_plugin(&app, &settings, &name)?;
        let config = runner_config(&app, &settings_of(&settings)?)?;
        let (font, sel) = {
            let mut guard = lock(&state)?;
            let doc = doc_mut(&mut guard)?;
            (
                doc.font.clone(),
                selection(&doc.font, current, master_id, glyphs),
            )
        };
        let info = glyph_info(&font);
        let mut request = Request::new(Kind::Filter, font, sel);
        request.glyph_info = info;
        request.path = Some(entry.to_string_lossy().to_string());
        request.params = params;
        execute(
            &app,
            webview.label(),
            &state,
            &script_state,
            &config,
            request,
            apply.unwrap_or(true),
            log.unwrap_or(false),
        )
    })
    .await
    .map_err(|e| format!("Internal error: script task failed: {e}"))?
}

/// Runs a plug-in that only looks: nothing it changes is kept and nothing goes to
/// the console. It doesn't take the script lock, so reporters and palettes can run
/// beside each other and beside a script.
fn look(
    app: &AppHandle,
    state: &AppState,
    name: &str,
    kind: Kind,
    glyph: String,
    master_id: String,
    params: serde_json::Value,
) -> CmdResult<kernest_script::RunOutcome> {
    let settings = app.state::<SettingsState>();
    let (entry, _manifest) = find_plugin(app, &settings, name)?;
    let config = runner_config(app, &settings_of(&settings)?)?;
    let font = {
        let mut guard = lock(state)?;
        let doc = doc_mut(&mut guard)?;
        doc.font.clone()
    };
    let sel = Selection {
        glyphs: vec![glyph.clone()],
        current_glyph: Some(glyph),
        master_id: master_id.clone(),
        layers: vec![master_id],
    };
    let info = glyph_info(&font);
    let mut request = Request::new(kind, font, sel);
    request.glyph_info = info;
    request.path = Some(entry.to_string_lossy().to_string());
    request.params = params;
    let token = Arc::new(AtomicBool::new(false));
    kernest_script::run(&config, &request, token, |_| {})
}

#[tauri::command]
pub async fn reporter_draw(
    app: AppHandle,
    webview: Webview,
    name: String,
    glyph: String,
    master_id: String,
) -> CmdResult<Vec<DrawItem>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Documents>().of(webview.label());
        let outcome = look(
            &app,
            &state,
            &name,
            Kind::Reporter,
            glyph,
            master_id,
            serde_json::Value::Null,
        )?;
        if !outcome.ok() {
            return Err(outcome
                .error
                .unwrap_or_else(|| "The reporter failed.".into()));
        }
        Ok(outcome.draw)
    })
    .await
    .map_err(|e| format!("Internal error: script task failed: {e}"))?
}

/// What a palette shows for a glyph.
#[tauri::command]
pub async fn palette_preview(
    app: AppHandle,
    webview: Webview,
    name: String,
    glyph: String,
    master_id: String,
    params: serde_json::Value,
) -> CmdResult<ScriptResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Documents>().of(webview.label());
        let outcome = look(&app, &state, &name, Kind::Filter, glyph, master_id, params)?;
        Ok(ScriptResult {
            ok: outcome.ok(),
            output: outcome.output,
            error: outcome.error,
            applied: false,
            revision: 0,
            draw: Vec::new(),
            tabs: Vec::new(),
        })
    })
    .await
    .map_err(|e| format!("Internal error: script task failed: {e}"))?
}

#[tauri::command]
pub fn open_scripts_folder(app: AppHandle) -> CmdResult<()> {
    seed_samples(&app);
    let dir = scripts_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create Scripts folder: {e}"))?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Could not open the Scripts folder: {e}"))
}

/// The script editor reads and writes `.py` files only.
fn py_file(path: &str) -> CmdResult<&Path> {
    let p = Path::new(path);
    if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("py")) {
        Ok(p)
    } else {
        Err("A script's file name ends in .py.".into())
    }
}

#[tauri::command]
pub fn scripts_folder(app: AppHandle) -> CmdResult<String> {
    seed_samples(&app);
    let dir = scripts_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create Scripts folder: {e}"))?;
    Ok(dir.display().to_string())
}

#[tauri::command]
pub fn read_script(path: String) -> CmdResult<String> {
    let file = py_file(&path)?;
    if std::fs::metadata(file).is_ok_and(|m| m.len() > 1_000_000) {
        return Err("That script is too big to edit.".into());
    }
    std::fs::read_to_string(file).map_err(|e| format!("Could not read the script: {e}"))
}

#[tauri::command]
pub fn write_script(path: String, code: String) -> CmdResult<()> {
    std::fs::write(py_file(&path)?, code).map_err(|e| format!("Could not save the script: {e}"))
}

/// Opens the folder of starting points for new plug-ins, one for each type.
#[tauri::command]
pub fn open_templates_folder(app: AppHandle) -> CmdResult<()> {
    let dir = resource_root(&app)?.join("samples").join("templates");
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Could not open the templates folder: {e}"))
}

#[tauri::command]
pub fn open_plugins_folder(app: AppHandle) -> CmdResult<()> {
    seed_samples(&app);
    let dir = plugins_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create Plugins folder: {e}"))?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Could not open the Plugins folder: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_removed_sample_plug_in_stays_removed() {
        let root = tempfile::tempdir().unwrap();
        let (from, to) = (root.path().join("samples"), root.path().join("Plugins"));
        let sample = |name: &str| {
            std::fs::create_dir_all(from.join(name)).unwrap();
            std::fs::write(from.join(name).join("plugin.json"), "{}").unwrap();
        };
        sample("One");
        seed_plugins(&from, &to);
        assert!(to.join("One").join("plugin.json").is_file());

        std::fs::remove_dir_all(to.join("One")).unwrap();
        sample("Two");
        seed_plugins(&from, &to);
        assert!(!to.join("One").exists());
        assert!(to.join("Two").is_dir());
    }

    #[cfg(windows)]
    #[test]
    fn a_sample_plug_in_that_fails_to_copy_is_tried_again() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = tempfile::tempdir().unwrap();
        let (from, to) = (root.path().join("samples"), root.path().join("Plugins"));
        std::fs::create_dir_all(from.join("One")).unwrap();
        std::fs::write(from.join("One").join("plugin.json"), "{}").unwrap();
        // Held open with no sharing, so the copy fails after making the folder.
        let lock = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(from.join("One").join("plugin.json"))
            .unwrap();
        seed_plugins(&from, &to);
        assert!(!to.join("One").exists());

        drop(lock);
        seed_plugins(&from, &to);
        assert!(to.join("One").join("plugin.json").is_file());
    }

    #[cfg(windows)]
    #[test]
    fn a_broken_link_in_a_sample_s_place_is_left_alone() {
        let root = tempfile::tempdir().unwrap();
        let (from, to) = (root.path().join("samples"), root.path().join("Plugins"));
        std::fs::create_dir_all(from.join("One")).unwrap();
        std::fs::create_dir_all(&to).unwrap();
        let (link, target) = (to.join("One"), root.path().join("elsewhere"));
        std::fs::create_dir(&target).unwrap();
        // A junction needs no special rights, unlike a symbolic link.
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&target)
            .output()
            .unwrap();
        assert!(made.status.success());
        std::fs::remove_dir(&target).unwrap();

        seed_plugins(&from, &to);
        assert!(link.symlink_metadata().is_ok());
    }

    #[test]
    fn manifest_parses_and_validates() {
        let m = parse_manifest(
            r#"{"name":"Round Widths","type":"filter","entry":"filter.py","version":"1.0","minKernest":"2.0","parameters":[{"name":"step","label":"Step","type":"number","default":10,"min":1}]}"#,
        )
        .unwrap();
        assert_eq!(m.name, "Round Widths");
        assert_eq!(m.kind, "filter");
        assert_eq!(m.parameters.len(), 1);
        assert_eq!(m.parameters[0].name, "step");
        assert_eq!(m.min_kernest, "2.0");
    }

    #[test]
    fn bad_manifests_are_refused() {
        assert!(parse_manifest("{}").is_err());
        assert!(parse_manifest(r#"{"name":"X","type":"nope","entry":"x.py"}"#).is_err());
        assert!(parse_manifest(r#"{"name":"X","type":"filter"}"#).is_err());
        assert!(parse_manifest("not json").is_err());
    }

    /// Handbook 5.5.6 (Plug-ins & Scripts): scripts in subfolders become submenus,
    /// other files are ignored, and a script sees the selection and the master.
    #[test]
    fn scripts_menu_follows_folders_and_scripts_get_the_selection() {
        let dir = std::env::temp_dir().join(format!("kernest-menu-{}", std::process::id()));
        let deep = dir.join("Spacing").join("Metrics");
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(dir.join("top.py"), "print(1)\n").unwrap();
        std::fs::write(deep.join("deep.py"), "# MenuTitle: Check Widths\n").unwrap();
        std::fs::write(deep.join("notes.txt"), "not a script").unwrap();
        let mut out = Vec::new();
        walk_scripts(&dir, &dir, &mut out);
        out.sort_by(|a, b| a.folder.cmp(&b.folder));
        let got: Vec<(&str, &str)> = out
            .iter()
            .map(|e| (e.folder.as_str(), e.name.as_str()))
            .collect();
        assert_eq!(got, [("", "top"), ("Spacing/Metrics", "Check Widths")]);
        let _ = std::fs::remove_dir_all(&dir);

        let font = kernest_core::sample::sample_font();
        let names = vec!["H".to_string(), "O".to_string()];
        let s = selection(&font, Some("H".into()), None, names.clone());
        assert_eq!(s.glyphs, names);
        assert_eq!(s.current_glyph.as_deref(), Some("H"));
        assert_eq!(s.master_id, font.masters[0].id);
        assert_eq!(s.layers, [font.masters[0].id.clone()]);
        let s = selection(&font, None, Some("m09".into()), Vec::new());
        assert_eq!(s.master_id, "m09");
        assert!(s.glyphs.is_empty());
    }

    #[test]
    fn menu_title_from_comment_or_stem() {
        for (text, doc) in [
            (
                "#MenuTitle: A\n__doc__ = \"\"\"\n  Fixes A.\n\"\"\"\n",
                Some("Fixes A."),
            ),
            ("# c\n'''Opens\n  both.'''\n", Some("Opens\nboth.")),
            ("import x\n__doc__=\"\"\"Later\"\"\"\n", Some("Later")),
            ("import x\n\"\"\"not it\"\"\"\n", None),
            ("__doc__ = \"\"\"never closed", Some("never closed")),
            ("print(1)\n", None),
        ] {
            assert_eq!(super::script_doc(text).as_deref(), doc, "{text}");
        }
        let dir = std::env::temp_dir().join(format!("kernest-scripts-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let named = dir.join("a.py");
        std::fs::write(&named, "# MenuTitle: My Script\nprint(1)\n").unwrap();
        assert_eq!(menu_title(&named), "My Script");
        let plain = dir.join("plain_name.py");
        std::fs::write(&plain, "print(1)\n").unwrap();
        assert_eq!(menu_title(&plain), "plain_name");
        let mut out = Vec::new();
        walk_scripts(&dir, &dir, &mut out);
        assert_eq!(out.len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---- SMO-82: scripts and plug-ins, by Glyphs Handbook section ----

    use kernest_script::{run_blocking, Kind, Request, RunnerConfig, Selection};

    fn samples() -> PathBuf {
        manifest_root().join("samples")
    }

    /// A runner like the app's in development, or `None` when there's no Python.
    fn runner() -> Option<RunnerConfig> {
        let python = kernest_script::find_python()?;
        Some(RunnerConfig::new(python, manifest_root().join("python")))
    }

    fn selection_of(font: &kernest_core::Font, glyphs: &[&str]) -> Selection {
        Selection {
            glyphs: glyphs.iter().map(|g| g.to_string()).collect(),
            current_glyph: glyphs.first().map(|g| g.to_string()),
            master_id: font.masters[0].id.clone(),
            layers: vec![font.masters[0].id.clone()],
        }
    }

    /// 16.6.1 Python version: Settings › Python wins; a shipped build uses its own
    /// runtime; development finds one, or says how to set it.
    #[test]
    fn python_is_chosen_by_setting_then_bundle_then_search() {
        let found = || Some(PathBuf::from(r"C:\Found\python.exe"));
        let none = || None;
        let res = Path::new(r"C:\App\resources");
        assert_eq!(
            choose_python(Some(r"D:\Py\python.exe"), Some(res), found).unwrap(),
            PathBuf::from(r"D:\Py\python.exe")
        );
        assert_eq!(
            choose_python(None, Some(res), none).unwrap(),
            res.join("python/runtime/python.exe")
        );
        assert_eq!(
            choose_python(None, None, found).unwrap(),
            PathBuf::from(r"C:\Found\python.exe")
        );
        assert!(choose_python(None, None, none)
            .unwrap_err()
            .contains("Settings › Python"));
        // The version shown in Settings › Python comes from running it.
        if let Some(py) = kernest_script::find_python() {
            let v = python_version(&py).expect("a found Python runs");
            assert!(v.starts_with('3'), "{v}");
        }
        assert_eq!(python_version(Path::new(r"C:\nowhere\python.exe")), None);
    }

    /// 17.2.2 The Scripts Folder: the bundled samples show in the Script menu by
    /// their MenuTitle.
    #[test]
    fn sample_scripts_appear_by_their_menu_titles() {
        let dir = samples().join("scripts");
        let mut out = Vec::new();
        walk_scripts(&dir, &dir, &mut out);
        let mut names: Vec<&str> = out.iter().map(|e| e.name.as_str()).collect();
        names.sort();
        assert_eq!(names, ["Report Metrics Keys", "Set Sidebearings to Grid"]);
        assert!(out.iter().all(|e| e.folder.is_empty()));
    }

    /// 17.2.1 Run Scripts: a script from the Script menu runs on the selection and
    /// hands back the changed font (here: sidebearings snapped to a 10-unit grid).
    #[test]
    fn running_a_sample_script_changes_the_selected_glyphs() {
        let Some(cfg) = runner() else {
            eprintln!("skipping: no Python");
            return;
        };
        let mut font = kernest_core::sample::sample_font();
        let m = font.masters[0].id.clone();
        font.glyph_mut("H").unwrap().layer_mut(&m).unwrap().width += 3.0;
        let mut req = Request::new(Kind::Script, font.clone(), selection_of(&font, &["H"]));
        req.path = Some(
            samples()
                .join("scripts/Set Sidebearings to Grid.py")
                .display()
                .to_string(),
        );
        let out = run_blocking(&cfg, &req).expect("run");
        assert!(out.ok(), "{:?}", out.error);
        let after = out.font.expect("a changed font");
        let l = after.glyph("H").unwrap().layer(&m).unwrap();
        assert_eq!(l.width % 10.0, 0.0, "{}", l.width);
        // Only the selection: O is as it was.
        assert_eq!(after.glyph("O"), font.glyph("O"));
    }

    /// 17.3.2 Creating Plug-ins: the samples in PYTHON_API.md are the bundled ones,
    /// their manifests load, the filter runs with its dialog values and the reporter
    /// draws.
    /// Every template and catalogue plug-in loads, and runs as its type does.
    #[test]
    fn templates_and_catalogue_plugins_run() {
        let repo = manifest_root().join("../..");
        let mut folders = Vec::new();
        for root in [samples().join("templates"), repo.join("plugins/src")] {
            for entry in std::fs::read_dir(root).unwrap() {
                folders.push(entry.unwrap().path());
            }
        }
        assert_eq!(folders.len(), 10);
        let runner = runner();
        let font = kernest_core::sample::sample_font();
        let out_dir = tempfile::tempdir().unwrap();
        for dir in folders {
            let json = std::fs::read_to_string(dir.join("plugin.json")).unwrap();
            let m = parse_manifest(&json).unwrap();
            let Some(cfg) = &runner else { continue };
            let kind = if m.kind == "reporter" {
                Kind::Reporter
            } else {
                Kind::Filter
            };
            let mut req = Request::new(kind, font.clone(), selection_of(&font, &["H", "O"]));
            req.path = Some(dir.join(&m.entry).display().to_string());
            let file = out_dir.path().join(format!("{}.{}", m.name, m.extension));
            let actions: &[&str] = if m.kind == "fileformat" {
                &["export", "import"]
            } else {
                &["run"]
            };
            for action in actions {
                req.params = serde_json::json!({
                    "action": action, "path": file, "x": 10, "y": 20, "apply": true, "width": 500
                });
                let out = run_blocking(cfg, &req).expect("run");
                assert!(out.ok(), "{} {action}: {:?}", m.name, out.error);
            }
        }
    }

    #[test]
    fn sdk_sample_plugins_match_the_docs_load_and_run() {
        let doc = std::fs::read_to_string(manifest_root().join("../../docs/PYTHON_API.md"))
            .unwrap()
            .replace("\r\n", "\n");
        for (folder, entry) in [
            ("Round Widths", "filter.py"),
            ("Show Bounds", "reporter.py"),
        ] {
            let dir = samples().join("plugins").join(folder);
            let json = std::fs::read_to_string(dir.join("plugin.json")).unwrap();
            let m = parse_manifest(&json).unwrap();
            assert_eq!((m.name.as_str(), m.entry.as_str()), (folder, entry));
            let code = std::fs::read_to_string(dir.join(entry))
                .unwrap()
                .replace("\r\n", "\n");
            assert!(
                doc.contains(code.trim()),
                "PYTHON_API.md shows {folder}/{entry} as it is"
            );
            assert!(
                doc.contains(json.replace("\r\n", "\n").trim()),
                "PYTHON_API.md shows {folder}/plugin.json"
            );
        }
        let Some(cfg) = runner() else {
            eprintln!("skipping: no Python");
            return;
        };
        let font = kernest_core::sample::sample_font();
        let m = font.masters[0].id.clone();
        let mut req = Request::new(Kind::Filter, font.clone(), selection_of(&font, &["H", "O"]));
        req.path = Some(
            samples()
                .join("plugins/Round Widths/filter.py")
                .display()
                .to_string(),
        );
        req.params = serde_json::json!({ "step": 50 });
        let out = run_blocking(&cfg, &req).expect("run");
        assert!(out.ok(), "{:?}", out.error);
        let after = out.font.expect("a changed font");
        for g in ["H", "O"] {
            let w = after.glyph(g).unwrap().layer(&m).unwrap().width;
            assert_eq!(w % 50.0, 0.0, "{g}: {w}");
        }

        let mut req = Request::new(Kind::Reporter, font.clone(), selection_of(&font, &["H"]));
        req.path = Some(
            samples()
                .join("plugins/Show Bounds/reporter.py")
                .display()
                .to_string(),
        );
        let out = run_blocking(&cfg, &req).expect("run");
        assert!(out.ok(), "{:?}", out.error);
        assert_eq!(
            out.draw.len(),
            5,
            "four edges and a size label: {:?}",
            out.draw
        );
    }
}
