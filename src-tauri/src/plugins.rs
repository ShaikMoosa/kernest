//! Installing and removing plug-ins (SMO-476), and the catalogue they can be
//! installed from (SMO-74).
//!
//! A package is a plug-in's folder, or a `.zip` of it. Installing only copies files:
//! nothing in a package runs until its plug-in is used. Downloads are accepted only
//! over HTTPS and only when their SHA-256 matches the one the catalogue gives.

use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::commands::CmdResult;
use crate::script::{parse_manifest, plugins_dir, scripts_dir, PluginManifest};
use crate::settings::SettingsState;

/// Kernest's own catalogue, kept in its repository.
pub const DEFAULT_REPOSITORY: &str =
    "https://raw.githubusercontent.com/ShaikMoosa/kernest/main/plugins/catalogue.json";

const MAX_FILES: usize = 500;
const MAX_BYTES: u64 = 20 * 1024 * 1024;
const MAX_CATALOGUE: u64 = 1024 * 1024;

/// A package's files, by their path inside the plug-in folder.
type Files = Vec<(PathBuf, Vec<u8>)>;

/// Only plain names: nothing that could land outside the folder written to.
fn safe(path: &Path) -> bool {
    path.components().all(|c| match c {
        Component::Normal(n) => !n.to_string_lossy().contains(':'),
        _ => false,
    })
}

fn check_size(files: &Files) -> CmdResult<()> {
    let bytes: u64 = files.iter().map(|(_, b)| b.len() as u64).sum();
    if files.len() > MAX_FILES || bytes > MAX_BYTES {
        return Err("That package is too large to be a plug-in.".into());
    }
    Ok(())
}

fn read_folder(root: &Path, dir: &Path, out: &mut Files, total: &mut u64) -> CmdResult<()> {
    let entries = std::fs::read_dir(dir).map_err(|e| format!("Could not read the folder: {e}"))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Could not read the folder: {e}"))?;
        let kind = entry
            .file_type()
            .map_err(|e| format!("Could not read the folder: {e}"))?;
        let path = entry.path();
        // Links are left out: they could point anywhere.
        if kind.is_dir() {
            if entry.file_name() != "__pycache__" {
                read_folder(root, &path, out, total)?;
            }
        } else if kind.is_file() {
            *total += entry.metadata().map_or(0, |m| m.len());
            if *total > MAX_BYTES || out.len() >= MAX_FILES {
                return Err("That package is too large to be a plug-in.".into());
            }
            let bytes = std::fs::read(&path).map_err(|e| format!("Could not read a file: {e}"))?;
            let relative = path.strip_prefix(root).map_err(|e| e.to_string())?;
            out.push((relative.to_path_buf(), bytes));
        }
    }
    Ok(())
}

/// The files of a zip. A single folder holding everything is taken off the paths.
fn read_zip(bytes: &[u8]) -> CmdResult<Files> {
    let bad = |_| "That isn't a zip file Kernest can read.".to_string();
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(bad)?;
    if zip.len() > MAX_FILES {
        return Err("That package is too large to be a plug-in.".into());
    }
    let mut files = Files::new();
    let mut total = 0;
    for i in 0..zip.len() {
        let file = zip.by_index(i).map_err(bad)?;
        if file.is_dir() {
            continue;
        }
        let path = file
            .enclosed_name()
            .filter(|p| safe(p))
            .ok_or("The zip holds a file path that leaves its folder.")?;
        let mut data = Vec::new();
        // The size in the zip's own header isn't trusted.
        file.take(MAX_BYTES - total + 1)
            .read_to_end(&mut data)
            .map_err(|e| format!("Could not unpack the zip: {e}"))?;
        total += data.len() as u64;
        if total > MAX_BYTES {
            return Err("That package is too large to be a plug-in.".into());
        }
        files.push((path, data));
    }
    let top = files
        .first()
        .and_then(|(p, _)| p.components().next())
        .map(|c| PathBuf::from(c.as_os_str()));
    if let Some(top) = top {
        if files
            .iter()
            .all(|(p, _)| p.starts_with(&top) && p.components().count() > 1)
        {
            for (p, _) in &mut files {
                *p = p.strip_prefix(&top).map_err(|e| e.to_string())?.into();
            }
        }
    }
    Ok(files)
}

/// The files of a dropped folder, `plugin.json` or `.zip`.
fn read_package(source: &Path) -> CmdResult<Files> {
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let folder = if source.is_dir() {
        Some(source)
    } else if name == "plugin.json" {
        source.parent()
    } else {
        None
    };
    let files = match folder {
        Some(dir) => {
            let mut files = Files::new();
            read_folder(dir, dir, &mut files, &mut 0)?;
            files
        }
        None if name.ends_with(".zip") => {
            let size = std::fs::metadata(source).map_or(0, |m| m.len());
            if size > MAX_BYTES {
                return Err("That package is too large to be a plug-in.".into());
            }
            read_zip(&std::fs::read(source).map_err(|e| format!("Could not read it: {e}"))?)?
        }
        None => return Err("That isn't a plug-in: drop its folder or a .zip of it.".into()),
    };
    check_size(&files)?;
    Ok(files)
}

fn manifest_of(files: &Files) -> CmdResult<PluginManifest> {
    let (_, bytes) = files
        .iter()
        .find(|(p, _)| p == Path::new("plugin.json"))
        .ok_or("There is no plugin.json in it, so it isn't a plug-in.")?;
    let manifest = parse_manifest(&String::from_utf8_lossy(bytes))?;
    let entry = Path::new(&manifest.entry);
    if !safe(entry) || !files.iter().any(|(p, _)| p == entry) {
        return Err(format!("Its entry file \"{}\" is missing.", manifest.entry));
    }
    Ok(manifest)
}

/// A folder name for `name`; `None` if nothing usable is left of it.
fn folder_name(name: &str) -> Option<String> {
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*".contains(c) {
                '-'
            } else {
                c
            }
        })
        .collect();
    let clean = clean.trim().trim_end_matches(['.', ' ']).to_string();
    let stem = clean.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")));
    (!clean.is_empty() && !reserved).then_some(clean)
}

/// The installed plug-in called `name`: its folder and manifest.
fn installed(plugins: &Path, name: &str) -> Option<(PathBuf, PluginManifest)> {
    std::fs::read_dir(plugins)
        .ok()?
        .flatten()
        .find_map(|entry| {
            let text = std::fs::read_to_string(entry.path().join("plugin.json")).ok()?;
            let manifest = parse_manifest(&text).ok()?;
            (manifest.name == name).then(|| (entry.path(), manifest))
        })
}

/// Writes `files` as the folder `target`, replacing what was there only once all
/// of them are written.
fn write_folder(files: &Files, target: &Path) -> CmdResult<()> {
    let fail = |e: std::io::Error| format!("Could not install it: {e}");
    let parent = target.parent().ok_or("Internal error: no parent folder")?;
    let staging = parent.join(format!(".installing-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&staging);
    for (path, bytes) in files {
        let to = staging.join(path);
        if let Some(dir) = to.parent() {
            std::fs::create_dir_all(dir).map_err(fail)?;
        }
        std::fs::write(to, bytes).map_err(fail)?;
    }
    if target.exists() {
        std::fs::remove_dir_all(target).map_err(fail)?;
    }
    std::fs::rename(&staging, target).map_err(fail)
}

fn install_files(files: &Files, plugins: &Path, replace: bool) -> CmdResult<PluginManifest> {
    let manifest = manifest_of(files)?;
    std::fs::create_dir_all(plugins).map_err(|e| format!("Could not install it: {e}"))?;
    let target = match installed(plugins, &manifest.name) {
        Some((folder, _)) if replace => folder,
        Some(_) => return Err(format!("\"{}\" is already installed.", manifest.name)),
        None => {
            let folder = folder_name(&manifest.name).ok_or("The plug-in's name can't be used.")?;
            let target = plugins.join(folder);
            if target.exists() {
                return Err(format!(
                    "There is already a folder called \"{}\" in Plugins.",
                    manifest.name
                ));
            }
            target
        }
    };
    write_folder(files, &target)?;
    Ok(manifest)
}

/// Installs a catalogue's script package as its own folder. Only a folder a
/// catalogue made (it has a `.version`) is ever replaced.
fn install_script(mut files: Files, scripts: &Path, name: &str, version: String) -> CmdResult<()> {
    let target = scripts.join(folder_name(name).ok_or("The script's name can't be used.")?);
    if target.exists() && !target.join(".version").is_file() {
        return Err(format!(
            "There is already a folder called \"{name}\" in Scripts."
        ));
    }
    files.push((".version".into(), version.into_bytes()));
    std::fs::create_dir_all(scripts).map_err(|e| format!("Could not install it: {e}"))?;
    write_folder(&files, &target)
}

/// What a package is, to ask about before installing it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageInfo {
    manifest: PluginManifest,
    /// The version already installed, if the plug-in is.
    installed_version: Option<String>,
}

#[tauri::command]
pub fn inspect_plugin(path: String) -> CmdResult<PackageInfo> {
    let manifest = manifest_of(&read_package(Path::new(&path))?)?;
    let installed_version = installed(&plugins_dir(), &manifest.name).map(|(_, m)| m.version);
    Ok(PackageInfo {
        manifest,
        installed_version,
    })
}

#[tauri::command]
pub fn install_plugin(path: String, replace: bool) -> CmdResult<PluginManifest> {
    install_files(&read_package(Path::new(&path))?, &plugins_dir(), replace)
}

#[tauri::command]
pub fn remove_plugin(name: String) -> CmdResult<()> {
    let (folder, _) =
        installed(&plugins_dir(), &name).ok_or_else(|| format!("No plug-in named \"{name}\"."))?;
    std::fs::remove_dir_all(folder).map_err(|e| format!("Could not remove it: {e}"))
}

/// Removes a script package that was installed from a catalogue.
#[tauri::command]
pub fn remove_script(name: String) -> CmdResult<()> {
    let folder = folder_name(&name)
        .map(|n| scripts_dir().join(n))
        .filter(|f| f.join(".version").is_file())
        .ok_or_else(|| format!("\"{name}\" wasn't installed from a catalogue."))?;
    std::fs::remove_dir_all(folder).map_err(|e| format!("Could not remove it: {e}"))
}

// ---------- Export filters ----------

/// A Filter or PreFilter value naming a plug-in: `Name;key=value;include:A,B`.
#[derive(Debug, PartialEq)]
struct FilterText {
    name: String,
    params: serde_json::Map<String, serde_json::Value>,
    include: Vec<String>,
    exclude: Vec<String>,
}

fn filter_text(text: &str) -> FilterText {
    let mut parts = text.split(';').map(str::trim);
    let mut out = FilterText {
        name: parts.next().unwrap_or("").to_string(),
        params: Default::default(),
        include: Vec::new(),
        exclude: Vec::new(),
    };
    let names = |list: &str| -> Vec<String> {
        list.split(',')
            .map(|n| n.trim().to_string())
            .filter(|n| !n.is_empty())
            .collect()
    };
    for part in parts {
        if let Some(list) = part.strip_prefix("include:") {
            out.include = names(list);
        } else if let Some(list) = part.strip_prefix("exclude:") {
            out.exclude = names(list);
        } else if let Some((key, value)) = part.split_once('=') {
            let value = value.trim();
            let value = match value.parse::<f64>() {
                Ok(n) if n.is_finite() => serde_json::json!(n),
                _ => match value {
                    "true" => true.into(),
                    "false" => false.into(),
                    other => other.into(),
                },
            };
            out.params.insert(key.trim().to_string(), value);
        }
    }
    out
}

/// Runs `work` (an export of `font`) with the installed filter plug-ins standing by
/// for its Filter and PreFilter parameters.
pub fn with_plugin_filters<T>(
    app: &tauri::AppHandle,
    font: &kernest_core::Font,
    work: impl FnOnce() -> T,
) -> T {
    let app = app.clone();
    let base = font.clone();
    let hook: kernest_core::processing::ExternalFilter = Box::new(move |text, layers| {
        let filter = filter_text(text);
        let entry = crate::script::filter_entry(&app, &filter.name)?;
        if layers.is_empty() {
            return Some(Ok(()));
        }
        Some(entry.and_then(|entry| run_filter(&app, &base, &entry, &filter, layers)))
    });
    kernest_core::processing::with_external_filters(hook, work)
}

/// Runs a filter plug-in on an instance's layers: they stand in for the first
/// master's in a copy of the font, which the plug-in then changes.
fn run_filter(
    app: &tauri::AppHandle,
    base: &kernest_core::Font,
    entry: &Path,
    filter: &FilterText,
    layers: &mut [(String, kernest_core::Layer)],
) -> CmdResult<()> {
    let mut font = base.clone();
    let master = font
        .masters
        .first()
        .ok_or("The font has no master.")?
        .id
        .clone();
    for (name, layer) in layers.iter() {
        if let Some(slot) = font.glyph_mut(name).and_then(|g| g.layer_mut(&master)) {
            *slot = layer.clone();
            slot.master_id = master.clone();
            slot.id = None;
        }
    }
    let applies = |name: &str| {
        let listed = |list: &[String]| {
            let (matched, _) = kernest_core::processing::expand(&font, list);
            matched.iter().any(|n| n == name)
        };
        (filter.include.is_empty() || listed(&filter.include)) && !listed(&filter.exclude)
    };
    let glyphs: Vec<String> = layers
        .iter()
        .map(|(n, _)| n.clone())
        .filter(|n| applies(n))
        .collect();
    if glyphs.is_empty() {
        return Ok(());
    }
    let changed = crate::script::filter_font(
        app,
        font,
        &master,
        glyphs.clone(),
        entry,
        filter.params.clone(),
    )?;
    for (name, layer) in layers.iter_mut() {
        if !glyphs.contains(name) {
            continue;
        }
        if let Some(new) = changed.glyph(name).and_then(|g| g.layer(&master)) {
            let (master_id, id) = (layer.master_id.clone(), layer.id.clone());
            *layer = new.clone();
            layer.master_id = master_id;
            layer.id = id;
        }
    }
    Ok(())
}

// ---------- Catalogue ----------

/// One thing a catalogue offers.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CatalogueEntry {
    pub name: String,
    /// `plugin`, `script` or `module`.
    pub kind: String,
    /// The plug-in's type, such as `filter`.
    #[serde(rename = "type")]
    pub plugin_type: String,
    pub version: String,
    pub description: String,
    pub homepage: String,
    /// The oldest Kernest it runs in.
    pub min_kernest: String,
    /// The zip to download; relative to the catalogue's own address.
    pub url: String,
    pub sha256: String,
    /// Filled in here, not read: the repository it came from and what is installed.
    pub repository: String,
    pub installed_version: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Catalogue {
    entries: Vec<CatalogueEntry>,
    /// Repositories that couldn't be read, and why.
    problems: Vec<String>,
}

/// HTTPS, or a server on this PC (for trying a catalogue out).
fn allowed(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        || (url.scheme() == "http" && matches!(url.host_str(), Some("127.0.0.1" | "localhost")))
}

fn download(url: &reqwest::Url, limit: u64) -> CmdResult<Vec<u8>> {
    if !allowed(url) {
        return Err("Only https addresses are read.".into());
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && allowed(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .user_agent(concat!("Kernest/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Could not download: {e}"))?;
    let response = client
        .get(url.clone())
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Could not download: {e}"))?;
    let mut bytes = Vec::new();
    response
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Could not download: {e}"))?;
    if bytes.len() as u64 > limit {
        return Err("The download is too large.".into());
    }
    Ok(bytes)
}

fn parse_url(address: &str) -> CmdResult<reqwest::Url> {
    reqwest::Url::parse(address.trim()).map_err(|_| format!("\"{address}\" isn't an address."))
}

/// The entries of one catalogue file, with their addresses made absolute.
fn parse_catalogue(bytes: &[u8], base: &reqwest::Url) -> CmdResult<Vec<CatalogueEntry>> {
    #[derive(Deserialize)]
    struct File {
        plugins: Vec<CatalogueEntry>,
    }
    let file: File =
        serde_json::from_slice(bytes).map_err(|_| "It isn't a Kernest catalogue.".to_string())?;
    Ok(file
        .plugins
        .into_iter()
        .filter(|e| !e.name.trim().is_empty())
        .filter_map(|mut e| {
            if e.kind.is_empty() {
                e.kind = "plugin".into();
            }
            // A module comes from Python's own index, not from a zip.
            if e.kind != "module" {
                e.url = base.join(&e.url).ok()?.to_string();
            }
            e.repository = base.to_string();
            Some(e)
        })
        .collect())
}

fn installed_version(entry: &CatalogueEntry) -> Option<String> {
    match entry.kind.as_str() {
        "plugin" => installed(&plugins_dir(), &entry.name).map(|(_, m)| m.version),
        "script" => {
            let folder = scripts_dir().join(folder_name(&entry.name)?);
            folder
                .is_dir()
                .then(|| std::fs::read_to_string(folder.join(".version")).unwrap_or_default())
        }
        _ => None,
    }
}

/// Reads Kernest's catalogue and those the user added. Only called when the user
/// opens the catalogue: Kernest works offline.
#[tauri::command]
pub async fn fetch_catalogue(settings: State<'_, SettingsState>) -> CmdResult<Catalogue> {
    let mut addresses = vec![DEFAULT_REPOSITORY.to_string()];
    addresses.extend(crate::script::settings_of(&settings)?.repositories);
    tauri::async_runtime::spawn_blocking(move || {
        let mut entries: Vec<CatalogueEntry> = Vec::new();
        let mut problems = Vec::new();
        for address in addresses {
            let read = parse_url(&address)
                .and_then(|url| parse_catalogue(&download(&url, MAX_CATALOGUE)?, &url));
            match read {
                Ok(found) => {
                    for mut e in found {
                        // The first repository to name something keeps it.
                        if !entries.iter().any(|x| x.kind == e.kind && x.name == e.name) {
                            e.installed_version = installed_version(&e);
                            entries.push(e);
                        }
                    }
                }
                Err(why) => problems.push(format!("{address}: {why}")),
            }
        }
        Ok(Catalogue { entries, problems })
    })
    .await
    .map_err(|e| format!("Reading the catalogue stopped unexpectedly: {e}"))?
}

fn verify(bytes: &[u8], sha256: &str) -> CmdResult<()> {
    let actual: String = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if sha256.trim().eq_ignore_ascii_case(&actual) {
        Ok(())
    } else {
        Err("The download doesn't match the catalogue's checksum, so it wasn't installed.".into())
    }
}

/// Whether this Kernest is new enough for `minimum` ("" for any).
fn runs_here(minimum: &str) -> bool {
    let full = match minimum.trim().split('.').count() {
        _ if minimum.trim().is_empty() => return true,
        1 => format!("{}.0.0", minimum.trim()),
        2 => format!("{}.0", minimum.trim()),
        _ => minimum.trim().to_string(),
    };
    match (
        semver::Version::parse(&full),
        semver::Version::parse(env!("CARGO_PKG_VERSION")),
    ) {
        (Ok(needed), Ok(here)) => here >= needed,
        _ => true,
    }
}

/// Downloads a catalogue entry, checks it and installs it (or its newer version).
#[tauri::command]
pub async fn install_from_catalogue(entry: CatalogueEntry) -> CmdResult<()> {
    if !runs_here(&entry.min_kernest) {
        return Err(format!(
            "\"{}\" needs Kernest {} or newer.",
            entry.name, entry.min_kernest
        ));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = download(&parse_url(&entry.url)?, MAX_BYTES)?;
        verify(&bytes, &entry.sha256)?;
        let files = read_zip(&bytes)?;
        check_size(&files)?;
        match entry.kind.as_str() {
            "plugin" => {
                if manifest_of(&files)?.name != entry.name {
                    return Err("The package isn't the plug-in the catalogue names.".into());
                }
                install_files(&files, &plugins_dir(), true).map(|_| ())
            }
            "script" => install_script(files, &scripts_dir(), &entry.name, entry.version),
            other => Err(format!("Kernest can't install a \"{other}\".")),
        }
    })
    .await
    .map_err(|e| format!("Installing stopped unexpectedly: {e}"))?
}

/// The extra repositories, one address each.
#[tauri::command]
pub fn set_repositories(
    settings: State<SettingsState>,
    repositories: Vec<String>,
) -> CmdResult<crate::settings::Settings> {
    let mut clean = Vec::new();
    for address in repositories {
        let address = address.trim().to_string();
        if address.is_empty() || clean.contains(&address) {
            continue;
        }
        if !allowed(&parse_url(&address)?) {
            return Err(format!("\"{address}\" isn't an https address."));
        }
        clean.push(address);
    }
    crate::settings::change(&settings, |s| {
        s.repositories = clean;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zip_of(entries: &[(&str, &str)]) -> Vec<u8> {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, text) in entries {
            zip.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    const MANIFEST: &str = r#"{"name":"Ruler","type":"tool","entry":"ruler.py","version":"1.0"}"#;

    #[test]
    fn a_zip_or_folder_installs_once_and_replaces_only_when_asked() {
        let dir = tempfile::tempdir().unwrap();
        let plugins = dir.path().join("Plugins");
        let zipped = dir.path().join("ruler.zip");
        std::fs::write(
            &zipped,
            zip_of(&[("Ruler/plugin.json", MANIFEST), ("Ruler/ruler.py", "pass")]),
        )
        .unwrap();
        let files = read_package(&zipped).unwrap();
        assert_eq!(
            install_files(&files, &plugins, false).unwrap().name,
            "Ruler"
        );
        assert!(plugins.join("Ruler/ruler.py").is_file());
        assert!(install_files(&files, &plugins, false)
            .unwrap_err()
            .contains("already installed"));
        // Its own folder installs again over it.
        let again = read_package(&plugins.join("Ruler/plugin.json")).unwrap();
        install_files(&again, &plugins, true).unwrap();
        assert_eq!(std::fs::read_dir(&plugins).unwrap().count(), 1);
    }

    #[test]
    fn a_script_replaces_only_what_a_catalogue_installed() {
        let dir = tempfile::tempdir().unwrap();
        let files = vec![(PathBuf::from("a.py"), b"pass".to_vec())];
        install_script(files.clone(), dir.path(), "Mine", "1.0".into()).unwrap();
        install_script(files.clone(), dir.path(), "Mine", "1.1".into()).unwrap();
        std::fs::remove_file(dir.path().join("Mine/.version")).unwrap();
        std::fs::write(dir.path().join("Mine/own.py"), "keep").unwrap();
        assert!(install_script(files, dir.path(), "Mine", "1.2".into()).is_err());
        assert!(dir.path().join("Mine/own.py").is_file());
    }

    #[test]
    fn packages_that_reach_outside_or_lack_their_parts_are_refused() {
        for entries in [
            vec![("../out.py", "x"), ("plugin.json", MANIFEST)],
            vec![("plugin.json", MANIFEST)],
            vec![("ruler.py", "pass")],
        ] {
            let zip = zip_of(&entries);
            assert!(
                read_zip(&zip).and_then(|f| manifest_of(&f)).is_err(),
                "{entries:?}"
            );
        }
        for name in ["con", "LPT1.x", "  ", ".."] {
            assert_eq!(folder_name(name), None, "{name}");
        }
        assert_eq!(folder_name("a/b: c.").as_deref(), Some("a-b- c"));
    }

    #[test]
    fn a_filter_value_splits_into_name_parameters_and_glyphs() {
        let f = filter_text("Round Widths; step=50 ;keep=true;include:A,B*;exclude:C");
        assert_eq!(f.name, "Round Widths");
        assert_eq!(f.params["step"], serde_json::json!(50.0));
        assert_eq!(f.params["keep"], serde_json::json!(true));
        assert_eq!(
            (f.include, f.exclude),
            (vec!["A".into(), "B*".into()], vec!["C".into()])
        );
    }

    #[test]
    fn a_catalogue_is_read_and_its_downloads_checked() {
        let base = parse_url("https://example.com/repo/catalogue.json").unwrap();
        let entries = parse_catalogue(
            br#"{"plugins":[{"name":"Ruler","version":"1.0","url":"packages/ruler.zip","sha256":"00"},
                {"name":"fontTools","kind":"module"}]}"#,
            &base,
        )
        .unwrap();
        assert_eq!(
            entries[0].url,
            "https://example.com/repo/packages/ruler.zip"
        );
        assert_eq!(
            (entries[0].kind.as_str(), entries[1].url.as_str()),
            ("plugin", "")
        );
        assert!(parse_catalogue(b"<html>", &base).is_err());

        let empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        assert!(verify(b"", &empty.to_uppercase()).is_ok());
        assert!(verify(b"x", empty).unwrap_err().contains("checksum"));
        assert!(allowed(&parse_url("http://127.0.0.1:8000/c.json").unwrap()));
        for bad in ["http://example.com/c.json", "file:///C:/c.json"] {
            assert!(!allowed(&parse_url(bad).unwrap()), "{bad}");
        }
        assert!(runs_here("") && runs_here("2.0") && !runs_here("999.0"));
    }

    /// The catalogue in the repository offers packages that are what it says.
    #[test]
    fn the_shipped_catalogue_matches_its_packages() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../plugins");
        let base = parse_url(DEFAULT_REPOSITORY).unwrap();
        let bytes = std::fs::read(root.join("catalogue.json")).unwrap();
        let entries = parse_catalogue(&bytes, &base).unwrap();
        assert!(!entries.is_empty());
        for e in entries.iter().filter(|e| e.kind == "plugin") {
            let file = e.url.rsplit('/').next().unwrap();
            let zip = std::fs::read(root.join("packages").join(file)).unwrap();
            verify(&zip, &e.sha256).unwrap_or_else(|why| panic!("{}: {why}", e.name));
            let manifest = manifest_of(&read_zip(&zip).unwrap()).unwrap();
            assert_eq!(
                (manifest.name, manifest.version, manifest.kind),
                (e.name.clone(), e.version.clone(), e.plugin_type.clone())
            );
        }
    }
}
