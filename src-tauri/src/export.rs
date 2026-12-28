//! The Export command: compiles the open font with fontc on a background thread.

use std::path::{Path, PathBuf};

use kernest_export::{
    export, planned_files, ExportOptions, ExportReport, PlannedFile, UfoExportOptions,
    UfoExportReport,
};

use crate::commands::{doc_mut, lock, CmdResult};
use crate::docs::Doc;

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
    let font = kernest_core::presets::select_instances(&font, &instances.unwrap_or_default())?;
    opts.assets_dir = assets_dir;
    tauri::async_runtime::spawn_blocking(move || {
        crate::plugins::with_plugin_filters(&app, &font, || {
            export_without(&font, opts, &skip.unwrap_or_default())
        })
    })
    .await
    .map_err(|e| format!("Export stopped unexpectedly: {e}"))?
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
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp = std::env::temp_dir().join(format!("kernest-export-{stamp}"));
    opts.out_dir = temp.clone();
    let result = export(font, &opts).and_then(|report| keep_chosen(report, &dir, skip));
    let _ = std::fs::remove_dir_all(&temp);
    result
}

/// Copies the files of `report` that aren't in `skip` into `dir`.
fn keep_chosen(mut report: ExportReport, dir: &Path, skip: &[String]) -> CmdResult<ExportReport> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    let mut kept = Vec::new();
    for mut file in std::mem::take(&mut report.files) {
        let from = PathBuf::from(&file.path);
        let Some(name) = from.file_name() else {
            continue;
        };
        if skip
            .iter()
            .any(|s| name.to_string_lossy().eq_ignore_ascii_case(s))
        {
            continue;
        }
        let to = dir.join(name);
        std::fs::copy(&from, &to).map_err(|e| format!("could not write {}: {e}", to.display()))?;
        file.path = to.display().to_string();
        kept.push(file);
    }
    report.files = kept;
    Ok(report)
}

/// The files an export with these choices would write, for the Export screen.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn export_plan(
    state: Doc,
    variable: bool,
    statics: bool,
    ttf: bool,
    otf: bool,
    woff2: bool,
    woff: bool,
    afm: bool,
    instances: Option<Vec<String>>,
) -> CmdResult<Vec<PlannedFile>> {
    let font = {
        let mut guard = lock(&state)?;
        doc_mut(&mut guard)?.font.clone()
    };
    let font = kernest_core::presets::select_instances(&font, &instances.unwrap_or_default())?;
    let opts = ExportOptions {
        ttf,
        otf,
        woff2,
        woff,
        afm,
        ..ExportOptions::ttf(variable, statics, PathBuf::new())
    };
    Ok(planned_files(&font, &opts))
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
}
