//! Extra Python modules for scripts (SMO-475): installed with pip from the Python
//! Package Index into `%APPDATA%\Kernest\Modules`, which scripts import from.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::commands::CmdResult;
use crate::settings::{kernest_dir, SettingsState};

pub fn modules_dir() -> PathBuf {
    kernest_dir().join("Modules")
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PythonModule {
    pub name: String,
    pub version: String,
}

/// The modules installed in `dir`, read from the `<name>-<version>.dist-info`
/// folders pip leaves.
fn installed(dir: &Path) -> Vec<PythonModule> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut modules: Vec<PythonModule> = entries
        .flatten()
        .filter_map(|e| {
            let file = e.file_name().into_string().ok()?;
            let (name, version) = file.strip_suffix(".dist-info")?.rsplit_once('-')?;
            Some(PythonModule {
                name: name.to_string(),
                version: version.to_string(),
            })
        })
        .collect();
    modules.sort_by_key(|m| m.name.to_lowercase());
    modules
}

/// A package name, with `==version` if wanted. Nothing pip would read as an
/// option, a path or an address.
fn is_requirement(text: &str) -> bool {
    let word = |s: &str| {
        s.starts_with(|c: char| c.is_ascii_alphanumeric())
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
    };
    match text.split_once("==") {
        Some((name, version)) => word(name) && word(version),
        None => word(text),
    }
}

/// Runs pip for one requirement. Wheels only, so installing runs none of the
/// package's own code.
fn pip_install(python: &Path, dir: &Path, requirement: &str) -> CmdResult<()> {
    let mut cmd = std::process::Command::new(python);
    cmd.args([
        "-m",
        "pip",
        "install",
        "--upgrade",
        "--only-binary=:all:",
        "--no-input",
        "--disable-pip-version-check",
        "--target",
    ])
    .arg(dir)
    .arg(requirement);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window flashing up.
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd
        .output()
        .map_err(|e| format!("Could not start Python ({}): {e}", python.display()))?;
    if out.status.success() {
        return Ok(());
    }
    let text = String::from_utf8_lossy(&out.stderr);
    let last = text
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("pip failed.");
    Err(last.trim().to_string())
}

#[tauri::command]
pub fn list_python_modules() -> Vec<PythonModule> {
    installed(&modules_dir())
}

#[tauri::command]
pub async fn install_python_module(app: AppHandle, name: String) -> CmdResult<Vec<PythonModule>> {
    let requirement = name.trim().to_string();
    if !is_requirement(&requirement) {
        return Err("Type a module name, such as fontTools.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let settings = crate::script::settings_of(&app.state::<SettingsState>())?;
        let python = crate::script::resolve_python(&app, &settings)?;
        let dir = modules_dir();
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Could not create the modules folder: {e}"))?;
        pip_install(&python, &dir, &requirement)?;
        Ok(installed(&dir))
    })
    .await
    .map_err(|e| format!("Internal error: install task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_package_names_reach_pip() {
        for ok in ["fontTools", "uharfbuzz==0.39.0", "a.b-c_d"] {
            assert!(is_requirement(ok), "{ok}");
        }
        for bad in [
            "",
            "-r",
            "--index-url=x",
            "a b",
            "..\\pkg",
            "https://x/y.whl",
            "a==",
            "a>=1",
        ] {
            assert!(!is_requirement(bad), "{bad}");
        }
    }

    #[test]
    fn installed_modules_are_read_from_their_folders() {
        let dir = std::env::temp_dir().join(format!("kernest-modules-{}", std::process::id()));
        for name in ["zeta-2.0.dist-info", "Alpha-1.5.dist-info", "alpha"] {
            std::fs::create_dir_all(dir.join(name)).unwrap();
        }
        let got: Vec<String> = installed(&dir)
            .iter()
            .map(|m| format!("{} {}", m.name, m.version))
            .collect();
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(got, ["Alpha 1.5", "zeta 2.0"]);
    }
}
