//! The Export command: compiles the open font with fontc on a background thread.

use std::path::{Path, PathBuf};

use kernest_export::{
    export, planned_files, ExportOptions, ExportReport, PlannedFile, UfoExportOptions,
    UfoExportReport,
};
use tauri::State;

use crate::commands::{doc_mut, lock, CmdResult};
use crate::docs::{Doc, Documents};

/// The options of an export from the Export dialog; `assets_dir` is left to the
/// caller, as each font has its own.
pub(crate) fn options(
    variable: bool,
    statics: bool,
    out_dir: &str,
    [ttf, otf, woff2, woff]: [Option<bool>; 4],
    [remove_overlaps, apply_metrics_keys, autohint]: [Option<bool>; 3],
    [production_names, afm]: [Option<bool>; 2],
) -> CmdResult<ExportOptions> {
    if !variable && !statics {
        return Err("Choose at least one kind of font to export.".into());
    }
    let out_dir = PathBuf::from(out_dir.trim());
    if out_dir.as_os_str().is_empty() {
        return Err("Choose a folder to export to.".into());
    }
    // A relative path would land wherever the app happens to run from.
    if !out_dir.is_absolute() {
        return Err(format!(
            "\"{}\" isn't a full folder path. Use Browse…, or type a path such as C:\\Fonts.",
            out_dir.display()
        ));
    }
    Ok(ExportOptions {
        variable,
        statics,
        ttf: ttf.unwrap_or(true),
        otf: otf.unwrap_or(false),
        woff2: woff2.unwrap_or(false),
        woff: woff.unwrap_or(false),
        remove_overlaps: remove_overlaps.unwrap_or(false),
        apply_metrics_keys: apply_metrics_keys.unwrap_or(true),
        autohint: autohint.unwrap_or(false),
        production_names: production_names.unwrap_or(false),
        afm: afm.unwrap_or(false),
        out_dir,
        assets_dir: None,
    })
}

/// Builds a variable font and/or static fonts into `out_dir`, as TTF, OTF and/or WOFF2.
/// The font is copied first so the editor stays responsive while compiling.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn export_font(
    app: tauri::AppHandle,
    state: Doc,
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
    instances: Option<Vec<String>>,
    skip: Option<Vec<String>>,
    leave_empty: Option<bool>,
) -> CmdResult<ExportReport> {
    let mut opts = options(
        variable,
        statics,
        &out_dir,
        [ttf, otf, woff2, woff],
        [remove_overlaps, apply_metrics_keys, autohint],
        [production_names, afm],
    )?;
    let (font, assets_dir) = {
        let mut guard = lock(&state)?;
        let doc = doc_mut(&mut guard)?;
        let dir = doc
            .path
            .as_deref()
            .and_then(|p| p.parent())
            .map(|p| p.to_path_buf());
        (doc.font.clone(), dir)
    };
    let mut font = kernest_core::presets::select_instances(&font, &instances.unwrap_or_default())?;
    // The quick check's "Leave them out": only this export goes without them.
    if leave_empty == Some(true) {
        font = kernest_core::quickcheck::without_empty(&font)?;
    }
    opts.assets_dir = assets_dir;
    tauri::async_runtime::spawn_blocking(move || {
        crate::plugins::with_plugin_filters(&app, &font, || {
            export_without(&font, opts, &skip.unwrap_or_default())
        })
    })
    .await
    .map_err(|e| format!("Export stopped unexpectedly: {e}"))?
}

/// What the Full check screen is told: the source's own findings, what stopped the
/// build and what Fontspector says about the built files.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FullCheck {
    source: kernest_core::quickcheck::QuickCheck,
    problems: Vec<String>,
    report: Option<kernest_check::QualityReport>,
    /// Why the built fonts couldn't be checked, when it isn't the export's fault.
    check_error: Option<String>,
}

/// Builds the chosen fonts into a folder of their own, checks them and throws them
/// away: nothing of the user's is written.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn full_check(
    app: tauri::AppHandle,
    state: Doc,
    variable: bool,
    statics: bool,
    ttf: Option<bool>,
    otf: Option<bool>,
    woff2: Option<bool>,
    remove_overlaps: Option<bool>,
    apply_metrics_keys: Option<bool>,
    autohint: Option<bool>,
    production_names: Option<bool>,
    instances: Option<Vec<String>>,
    leave_empty: Option<bool>,
    profile: Option<String>,
) -> CmdResult<FullCheck> {
    let (font, assets_dir) = {
        let mut guard = lock(&state)?;
        let doc = doc_mut(&mut guard)?;
        let dir = doc
            .path
            .as_deref()
            .and_then(|p| p.parent())
            .map(|p| p.to_path_buf());
        (doc.font.clone(), dir)
    };
    let dir = scratch_dir("check");
    // Something the checker reads has to be built, whatever is chosen for the export.
    let none = ![ttf, otf, woff2].contains(&Some(true));
    let mut opts = options(
        variable,
        statics || !variable,
        &dir.to_string_lossy(),
        [Some(none || ttf == Some(true)), otf, woff2, Some(false)],
        [remove_overlaps, apply_metrics_keys, autohint],
        [production_names, None],
    )?;
    opts.assets_dir = assets_dir;
    tauri::async_runtime::spawn_blocking(move || {
        let source = kernest_core::quickcheck::quick_check(&font);
        let built = kernest_core::presets::select_instances(&font, &instances.unwrap_or_default())
            .and_then(|font| match leave_empty {
                Some(true) => kernest_core::quickcheck::without_empty(&font),
                _ => Ok(font),
            })
            .and_then(|font| {
                crate::plugins::with_plugin_filters(&app, &font, || export(&font, &opts))
            });
        let (problems, any) = match built {
            Ok(report) => (report.problems.clone(), !report.files.is_empty()),
            Err(e) => (vec![e], false),
        };
        let mut report = None;
        let mut check_error = None;
        if let (true, Some(profile)) = (any, profile) {
            match kernest_check::check_paths(std::slice::from_ref(&dir), &profile) {
                Ok(mut checked) => {
                    // The folder is about to go, so keep only the files' names.
                    for check in &mut checked.checks {
                        check.file = check.file.take().map(|f| {
                            Path::new(&f)
                                .file_name()
                                .map_or(f.clone(), |n| n.to_string_lossy().into_owned())
                        });
                    }
                    report = Some(checked);
                }
                Err(e) => check_error = Some(e),
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
        FullCheck {
            source,
            problems,
            report,
            check_error,
        }
    })
    .await
    .map_err(|e| format!("The check stopped unexpectedly: {e}"))
}

/// A path in the temporary folder that nothing else is using.
fn scratch_dir(what: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("kernest-{what}-{stamp}"))
}

/// `export`, leaving out the files named in `skip`. Those are built elsewhere and
/// never reach the folder, so an earlier export of them there stays as it was.
fn export_without(
    font: &kernest_core::Font,
    mut opts: ExportOptions,
    skip: &[String],
) -> CmdResult<ExportReport> {
    if skip.is_empty() {
        return export(font, &opts);
    }
    let dir = std::mem::take(&mut opts.out_dir);
    let temp = scratch_dir("export");
    opts.out_dir = temp.clone();
    let result = export(font, &opts).and_then(|report| keep_chosen(report, &temp, &dir, skip));
    let _ = std::fs::remove_dir_all(&temp);
    result
}

/// Copies the files of `report`, built in `built`, that aren't in `skip` into `dir`.
/// Both name files by their path inside the folder, as `planned_files` does, so
/// the folders an "Export Folder" parameter makes are kept.
fn keep_chosen(
    mut report: ExportReport,
    built: &Path,
    dir: &Path,
    skip: &[String],
) -> CmdResult<ExportReport> {
    let mut kept = Vec::new();
    for mut file in std::mem::take(&mut report.files) {
        let from = PathBuf::from(&file.path);
        let inside = from
            .strip_prefix(built)
            .map_err(|_| format!("{} was built outside the export", from.display()))?;
        let name = inside.to_string_lossy().replace('\\', "/");
        if skip.iter().any(|s| name.eq_ignore_ascii_case(s)) {
            continue;
        }
        let to = dir.join(inside);
        if let Some(folder) = to.parent() {
            std::fs::create_dir_all(folder)
                .map_err(|e| format!("Couldn't create {}: {e}", folder.display()))?;
        }
        std::fs::copy(&from, &to).map_err(|e| format!("could not write {}: {e}", to.display()))?;
        file.path = to.display().to_string();
        kept.push(file);
    }
    report.files = kept;
    Ok(report)
}

/// The files an export with these choices would write, for the Export screen.
/// With `every_font`, those of every open font, as Export all writes them.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn export_plan(
    state: Doc,
    docs: State<Documents>,
    every_font: Option<bool>,
    variable: bool,
    statics: bool,
    ttf: bool,
    otf: bool,
    woff2: bool,
    woff: bool,
    afm: bool,
    instances: Option<Vec<String>>,
) -> CmdResult<Vec<PlannedFile>> {
    let fonts = if every_font == Some(true) {
        docs.with_fonts()
            .into_iter()
            .map(|(_, font, _)| font)
            .collect()
    } else {
        let font = {
            let mut guard = lock(&state)?;
            doc_mut(&mut guard)?.font.clone()
        };
        let instances = instances.unwrap_or_default();
        vec![kernest_core::presets::select_instances(&font, &instances)?]
    };
    let opts = ExportOptions {
        ttf,
        otf,
        woff2,
        woff,
        afm,
        ..ExportOptions::ttf(variable, statics, PathBuf::new())
    };
    Ok(fonts.iter().flat_map(|f| planned_files(f, &opts)).collect())
}

#[tauri::command]
pub async fn export_preset(
    app: tauri::AppHandle,
    state: Doc,
    name: String,
    out_dir: Option<String>,
) -> CmdResult<ExportReport> {
    let out = out_dir
        .filter(|p| !p.trim().is_empty())
        .map(|p| PathBuf::from(p.trim()));
    if out.as_ref().is_some_and(|p| !p.is_absolute()) {
        return Err("Choose a full folder path for the export.".into());
    }
    let (font, source_dir) = {
        let mut guard = lock(&state)?;
        let doc = doc_mut(&mut guard)?;
        let source_dir = doc
            .path
            .as_deref()
            .and_then(|p| p.parent())
            .map(|p| p.to_path_buf())
            .or_else(|| out.clone())
            .ok_or("Choose a folder to export to.")?;
        (doc.font.clone(), source_dir)
    };
    tauri::async_runtime::spawn_blocking(move || {
        crate::plugins::with_plugin_filters(&app, &font, || {
            kernest_export::export_preset(&font, &name, &source_dir, out.as_deref())
        })
    })
    .await
    .map_err(|e| format!("Export stopped unexpectedly: {e}"))?
}

/// Writes editable UFO sources and a designspace into `out_dir`, honouring the
/// user's master selection, smart-component and colour-layer choices.
#[tauri::command]
pub async fn export_ufo(
    state: Doc,
    out_dir: String,
    masters: Option<Vec<String>>,
    decompose_smart: Option<bool>,
    color_layers: Option<bool>,
    production_names: Option<bool>,
) -> CmdResult<UfoExportReport> {
    let out_dir = PathBuf::from(out_dir.trim());
    if out_dir.as_os_str().is_empty() {
        return Err("Choose a folder to export to.".into());
    }
    if !out_dir.is_absolute() {
        return Err(format!(
            "\"{}\" isn't a full folder path. Use Browse…, or type a path such as C:\\Fonts.",
            out_dir.display()
        ));
    }
    let font = {
        let mut guard = lock(&state)?;
        doc_mut(&mut guard)?.font.clone()
    };
    let opts = UfoExportOptions {
        masters: masters.unwrap_or_default(),
        decompose_smart: decompose_smart.unwrap_or(false),
        color_layers: color_layers.unwrap_or(false),
        production_names: production_names.unwrap_or(false),
    };
    tauri::async_runtime::spawn_blocking(move || kernest_export::export_ufo(&font, &out_dir, &opts))
        .await
        .map_err(|e| format!("Export stopped unexpectedly: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_left_out_keeps_its_earlier_copy() {
        let font = kernest_core::sample::sample_font();
        let dir = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, dir.path());
        opts.woff2 = true;
        let names: Vec<String> = planned_files(&font, &opts)
            .into_iter()
            .map(|f| f.file)
            .collect();
        let left = names[0].clone();
        std::fs::write(dir.path().join(&left), b"earlier").unwrap();
        let report = export_without(&font, opts, std::slice::from_ref(&left)).unwrap();
        assert_eq!(std::fs::read(dir.path().join(&left)).unwrap(), b"earlier");
        assert_eq!(report.files.len(), names.len() - 1);
        assert!(report
            .files
            .iter()
            .all(|f| Path::new(&f.path).starts_with(dir.path())));
    }

    #[test]
    fn leaving_a_file_out_keeps_the_export_folder() {
        let mut font = kernest_core::sample::sample_font();
        font.info
            .custom_parameters
            .push(kernest_core::CustomParameter {
                name: "Export Folder".into(),
                value: "Fonts".into(),
                disabled: false,
            });
        let dir = tempfile::tempdir().unwrap();
        let mut opts = ExportOptions::ttf(false, true, dir.path());
        opts.woff2 = true;
        let names: Vec<String> = planned_files(&font, &opts)
            .into_iter()
            .map(|f| f.file)
            .collect();
        assert!(names[0].starts_with("Fonts/"), "{names:?}");
        let report = export_without(&font, opts, &names[..1]).unwrap();
        assert!(!dir.path().join(&names[0]).exists());
        assert!(dir.path().join(&names[1]).exists());
        assert_eq!(report.files.len(), names.len() - 1);
    }
}
