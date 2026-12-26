//! The Project window (SMO-67): a `.glyphsproject` file's font, instances and export
//! folder. The project's font is read, never changed; saving writes only the project.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use kernest_core::{Font, Instance, VariableFontSetting};
use kernest_export::{export, ExportOptions, ExportReport};
use serde::Serialize;
use tauri::State;

use crate::commands::CmdResult;

#[derive(Default)]
pub struct ProjectState(Mutex<Option<Project>>);

pub struct Project {
    /// Where the project is saved; `None` until it is.
    path: Option<PathBuf>,
    source: PathBuf,
    export_folder: Option<PathBuf>,
    /// The project's font with the project's instances.
    font: Font,
    dirty: bool,
    notes: Vec<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AxisView {
    tag: String,
    name: String,
    min: f64,
    default: f64,
    max: f64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    path: Option<String>,
    source: String,
    export_folder: Option<String>,
    family_name: String,
    axes: Vec<AxisView>,
    instances: Vec<Instance>,
    variable_fonts: Vec<VariableFontSetting>,
    dirty: bool,
    notes: Vec<String>,
}

fn lock(state: &ProjectState) -> CmdResult<MutexGuard<'_, Option<Project>>> {
    state
        .0
        .lock()
        .map_err(|_| "Internal error: state lock poisoned".to_string())
}

fn current(guard: &mut Option<Project>) -> CmdResult<&mut Project> {
    guard
        .as_mut()
        .ok_or_else(|| "No project is open.".to_string())
}

fn view(p: &Project) -> ProjectView {
    let text = |p: &Path| p.to_string_lossy().into_owned();
    ProjectView {
        path: p.path.as_deref().map(text),
        source: text(&p.source),
        export_folder: p.export_folder.as_deref().map(text),
        family_name: p.font.info.family_name.clone(),
        axes: p
            .font
            .axes
            .iter()
            .map(|a| AxisView {
                tag: a.tag.clone(),
                name: a.name.clone(),
                min: a.min,
                default: a.default,
                max: a.max,
            })
            .collect(),
        instances: p.font.instances.clone(),
        variable_fonts: p.font.variable_fonts.clone(),
        dirty: p.dirty,
        notes: p.notes.clone(),
    }
}

/// A full path typed or picked in the window.
fn full(path: &str) -> CmdResult<PathBuf> {
    let p = PathBuf::from(path.trim());
    if !p.is_absolute() {
        return Err(format!("\"{}\" isn't a full path.", p.display()));
    }
    Ok(p)
}

/// A picked font: a file inside a `.glyphspackage`, `.ufo` or `.kernest` folder (such
/// as `fontinfo.plist`) stands for the folder.
fn font_path(path: &str) -> CmdResult<PathBuf> {
    let p = full(path)?;
    let root = p
        .ancestors()
        .find(|a| {
            a.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                ["glyphspackage", "ufo", "kernest"].contains(&e.to_ascii_lowercase().as_str())
            })
        })
        .map(Path::to_path_buf);
    Ok(root.unwrap_or(p))
}

/// A new, unsaved project for a font, starting with the font's instances.
pub fn new_project(source: &Path) -> CmdResult<Project> {
    let imported = kernest_import::open_source(source)?;
    Ok(Project {
        path: None,
        source: source.to_path_buf(),
        export_folder: None,
        font: imported.font,
        dirty: true,
        notes: Vec::new(),
    })
}

pub fn open(path: &Path) -> CmdResult<Project> {
    let opened = kernest_import::open_project(path)?;
    Ok(Project {
        path: Some(path.to_path_buf()),
        source: opened.source,
        export_folder: opened.export_folder,
        font: opened.imported.font,
        dirty: false,
        notes: opened.imported.warnings,
    })
}

/// Links another font; the project keeps its instances. Axes the new font doesn't
/// have are dropped from the instances' locations.
pub fn set_source(p: &mut Project, source: &Path) -> CmdResult<()> {
    let imported = kernest_import::open_source(source)?;
    let mut font = imported.font;
    let tags: Vec<String> = font.axes.iter().map(|a| a.tag.clone()).collect();
    font.instances = std::mem::take(&mut p.font.instances);
    for i in &mut font.instances {
        i.location.retain(|tag, _| tags.contains(tag));
    }
    font.variable_fonts = std::mem::take(&mut p.font.variable_fonts);
    p.font = font;
    p.source = source.to_path_buf();
    p.dirty = true;
    p.notes.clear();
    Ok(())
}

/// Takes the font's own instances again (Glyphs' update button).
pub fn revert(p: &mut Project) -> CmdResult<()> {
    let imported = kernest_import::open_source(&p.source)?;
    p.font.instances = imported.font.instances;
    p.font.variable_fonts = imported.font.variable_fonts;
    p.dirty = true;
    Ok(())
}

pub fn set_instances(p: &mut Project, instances: Vec<Instance>) -> CmdResult<()> {
    let mut seen = std::collections::HashSet::new();
    for i in &instances {
        if i.name.trim().is_empty() {
            return Err("Every instance needs a name.".into());
        }
        if i.weight_class.is_some_and(|w| !(1..=1000).contains(&w)) {
            return Err(format!(
                "The weight class of \"{}\" must be between 1 and 1000.",
                i.name.trim()
            ));
        }
        if i.width_class.is_some_and(|w| !(1..=9).contains(&w)) {
            return Err(format!(
                "The width class of \"{}\" must be between 1 and 9.",
                i.name.trim()
            ));
        }
        let key = (i.family_name.clone(), i.name.trim().to_string());
        if !seen.insert(key) {
            return Err(format!("Two instances are named \"{}\".", i.name.trim()));
        }
    }
    p.font.instances = instances;
    p.dirty = true;
    Ok(())
}

pub fn set_variable_fonts(p: &mut Project, fonts: Vec<VariableFontSetting>) -> CmdResult<()> {
    let mut files = std::collections::HashSet::new();
    for v in &fonts {
        let file = v.file_name.trim();
        if v.name.trim().is_empty() || file.is_empty() {
            return Err("Every variable font needs a name and a file name.".into());
        }
        if file.contains(['/', '\\', ':']) || file.contains("..") {
            return Err(format!("\"{file}\" isn't a file name."));
        }
        if !files.insert(file.to_lowercase()) {
            return Err(format!("Two variable fonts use the file name \"{file}\"."));
        }
    }
    p.font.variable_fonts = fonts;
    p.dirty = true;
    Ok(())
}

pub fn save(p: &mut Project, path: Option<&Path>) -> CmdResult<()> {
    let target = match path {
        Some(t) => t.to_path_buf(),
        None => p.path.clone().ok_or("Choose where to save the project.")?,
    };
    kernest_import::write_project(&target, &p.font, &p.source, p.export_folder.as_deref())?;
    p.path = Some(target);
    p.dirty = false;
    Ok(())
}

#[tauri::command]
pub fn project_new(state: State<ProjectState>, source: String) -> CmdResult<ProjectView> {
    let p = new_project(&font_path(&source)?)?;
    let v = view(&p);
    *lock(&state)? = Some(p);
    Ok(v)
}

#[tauri::command]
pub fn project_open(state: State<ProjectState>, path: String) -> CmdResult<ProjectView> {
    let p = open(&full(&path)?)?;
    let v = view(&p);
    *lock(&state)? = Some(p);
    Ok(v)
}

#[tauri::command]
pub fn project_view(state: State<ProjectState>) -> CmdResult<Option<ProjectView>> {
    Ok(lock(&state)?.as_ref().map(view))
}

#[tauri::command]
pub fn project_set_source(state: State<ProjectState>, source: String) -> CmdResult<ProjectView> {
    let mut g = lock(&state)?;
    let p = current(&mut g)?;
    set_source(p, &font_path(&source)?)?;
    Ok(view(p))
}

#[tauri::command]
pub fn project_revert(state: State<ProjectState>) -> CmdResult<ProjectView> {
    let mut g = lock(&state)?;
    let p = current(&mut g)?;
    revert(p)?;
    Ok(view(p))
}

#[tauri::command]
pub fn project_set_variable_fonts(
    state: State<ProjectState>,
    fonts: Vec<VariableFontSetting>,
) -> CmdResult<ProjectView> {
    let mut g = lock(&state)?;
    let p = current(&mut g)?;
    set_variable_fonts(p, fonts)?;
    Ok(view(p))
}

#[tauri::command]
pub fn project_set_instances(
    state: State<ProjectState>,
    instances: Vec<Instance>,
) -> CmdResult<ProjectView> {
    let mut g = lock(&state)?;
    let p = current(&mut g)?;
    set_instances(p, instances)?;
    Ok(view(p))
}

#[tauri::command]
pub fn project_set_export_folder(
    state: State<ProjectState>,
    folder: Option<String>,
) -> CmdResult<ProjectView> {
    let mut g = lock(&state)?;
    let p = current(&mut g)?;
    p.export_folder = match folder.as_deref().map(str::trim) {
        Some(f) if !f.is_empty() => Some(full(f)?),
        _ => None,
    };
    p.dirty = true;
    Ok(view(p))
}

#[tauri::command]
pub fn project_save(state: State<ProjectState>, path: Option<String>) -> CmdResult<ProjectView> {
    let mut g = lock(&state)?;
    let p = current(&mut g)?;
    let path = path.as_deref().map(full).transpose()?;
    save(p, path.as_deref())?;
    Ok(view(p))
}

#[tauri::command]
pub fn project_close(state: State<ProjectState>) -> CmdResult<()> {
    *lock(&state)? = None;
    Ok(())
}

/// Exports the project's instances (and variable font settings, with `variable`) to
/// its export folder. Like Glyphs, the project must be saved and its font found.
#[tauri::command]
pub async fn project_export(
    app: tauri::AppHandle,
    state: State<'_, ProjectState>,
    ttf: bool,
    otf: bool,
    woff2: bool,
    variable: bool,
) -> CmdResult<ExportReport> {
    let (font, out_dir, assets_dir) = {
        let mut g = lock(&state)?;
        let p = current(&mut g)?;
        if p.path.is_none() || p.dirty {
            return Err("Save the project before exporting it.".into());
        }
        if !p.source.exists() {
            return Err(format!(
                "The project's font \"{}\" doesn't exist. It may have been moved, renamed or deleted.",
                p.source.display()
            ));
        }
        let out = p
            .export_folder
            .clone()
            .ok_or("Choose an export destination first.")?;
        (
            p.font.clone(),
            out,
            p.source.parent().map(Path::to_path_buf),
        )
    };
    if !ttf && !otf && !woff2 && !variable {
        return Err("Choose at least one format to export.".into());
    }
    std::fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::plugins::with_plugin_filters(&app, &font, || {
            export(
                &font,
                &ExportOptions {
                    variable,
                    statics: ttf || otf || woff2,
                    ttf: ttf || (variable && !otf && !woff2),
                    otf,
                    woff2,
                    woff: false,
                    remove_overlaps: true,
                    apply_metrics_keys: true,
                    autohint: false,
                    production_names: false,
                    afm: false,
                    out_dir,
                    assets_dir,
                },
            )
        })
    })
    .await
    .map_err(|e| format!("Export stopped unexpectedly: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(dir: &Path) -> PathBuf {
        let path = dir.join("Sample.glyphs");
        kernest_import::write_glyphs(&kernest_core::sample::sample_font(), &path).unwrap();
        path
    }

    fn named(name: &str) -> Instance {
        serde_json::from_value(serde_json::json!({ "name": name })).unwrap()
    }

    #[test]
    fn a_new_project_saves_and_opens_again() {
        let dir = tempfile::tempdir().unwrap();
        let src = source(dir.path());
        let mut p = new_project(&src).unwrap();
        assert!(p.dirty);
        set_instances(&mut p, vec![named("Display"), named("Text")]).unwrap();
        p.export_folder = Some(dir.path().join("out"));
        let path = dir.path().join("p.glyphsproject");
        save(&mut p, Some(&path)).unwrap();
        assert!(!p.dirty);
        let q = open(&path).unwrap();
        let names: Vec<&str> = q.font.instances.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(names, ["Display", "Text"]);
        assert_eq!(q.export_folder, Some(dir.path().join("out")));
        assert_eq!(q.source, src);
    }

    #[test]
    fn instances_need_distinct_names() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = new_project(&source(dir.path())).unwrap();
        assert!(set_instances(&mut p, vec![named(" ")]).is_err());
        let err = set_instances(&mut p, vec![named("A"), named("A ")]).unwrap_err();
        assert!(err.contains("Two instances"), "{err}");
        let mut other = named("A");
        other.family_name = Some("Other".into());
        set_instances(&mut p, vec![named("A"), other]).unwrap();
    }

    #[test]
    fn classes_must_be_in_range() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = new_project(&source(dir.path())).unwrap();
        let mut a = named("A");
        a.weight_class = Some(0);
        assert!(set_instances(&mut p, vec![a.clone()])
            .unwrap_err()
            .contains("weight class"));
        a.weight_class = Some(1000);
        a.width_class = Some(10);
        assert!(set_instances(&mut p, vec![a.clone()])
            .unwrap_err()
            .contains("width class"));
        a.width_class = Some(9);
        set_instances(&mut p, vec![a]).unwrap();
    }

    #[test]
    fn revert_takes_the_fonts_instances_again() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = new_project(&source(dir.path())).unwrap();
        let own = p.font.instances.len();
        set_instances(&mut p, vec![named("Only")]).unwrap();
        revert(&mut p).unwrap();
        assert_eq!(p.font.instances.len(), own);
    }

    #[test]
    fn a_file_inside_a_package_stands_for_the_package() {
        let root = if cfg!(windows) { "C:/f" } else { "/f" };
        assert_eq!(
            font_path(&format!("{root}/A.glyphspackage/fontinfo.plist")).unwrap(),
            PathBuf::from(format!("{root}/A.glyphspackage"))
        );
        assert_eq!(
            font_path(&format!("{root}/A.glyphs")).unwrap(),
            PathBuf::from(format!("{root}/A.glyphs"))
        );
        assert!(font_path("A.glyphs").is_err());
    }

    #[test]
    fn saving_needs_a_path() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = new_project(&source(dir.path())).unwrap();
        assert!(save(&mut p, None).is_err());
    }
}
