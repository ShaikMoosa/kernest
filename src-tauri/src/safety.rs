//! SMO-69: automatic backups of the open font and the local crash log. Both stay on
//! this computer, in the Kernest folder; nothing is sent anywhere.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::commands::{lock, CmdResult};
use crate::docs::Doc;
use crate::settings::{change, kernest_dir, SettingsState};

pub fn logs_dir() -> PathBuf {
    kernest_dir().join("Logs")
}

pub fn backups_dir() -> PathBuf {
    kernest_dir().join("Backups")
}

/// `2026-12-12 08-30-05` (UTC), sortable and safe in file names.
fn stamp(unix: i64) -> String {
    kernest_core::fontdate::from_unix_seconds(unix)
        .trim_end_matches('Z')
        .replace('T', " ")
        .replace(':', "-")
}

fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// A crash report: Kernest's version, the thread, the message and where it happened,
/// and a backtrace.
fn crash_text(info: &std::panic::PanicHookInfo<'_>) -> String {
    let message = info
        .payload()
        .downcast_ref::<&str>()
        .map(|s| s.to_string())
        .or_else(|| info.payload().downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "(no message)".into());
    let location = info
        .location()
        .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
        .unwrap_or_else(|| "(unknown)".into());
    let thread = std::thread::current()
        .name()
        .unwrap_or("unnamed")
        .to_string();
    format!(
        "Kernest {} crash log\nTime (UTC): {}\nPlatform: {} {}\nThread: {thread}\nMessage: {message}\nLocation: {location}\n\nBacktrace:\n{}\n",
        env!("CARGO_PKG_VERSION"),
        kernest_core::fontdate::from_unix_seconds(now_unix()),
        std::env::consts::OS,
        std::env::consts::ARCH,
        std::backtrace::Backtrace::force_capture()
    )
}

/// Writes `text` as `crash-<time>.log` in `dir`.
fn write_crash_log(dir: &Path, text: &str) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_millis())
        .unwrap_or(0);
    let path = dir.join(format!("crash-{} {nanos:03}.log", stamp(now_unix())));
    std::fs::write(&path, text)?;
    Ok(path)
}

/// Every panic also writes a crash log (the default hook still runs).
pub fn install_crash_log() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let _ = write_crash_log(&logs_dir(), &crash_text(info));
        default(info);
    }));
}

/// The newest crash log in `dir`, by name (they sort by time).
fn newest_crash_log(dir: &Path) -> Option<String> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| n.starts_with("crash-") && n.ends_with(".log"))
        .max()
}

/// A crash log written since the last one offered, once: the app offers to open the
/// Logs folder at launch.
#[tauri::command]
pub fn take_crash_log(state: State<SettingsState>) -> CmdResult<Option<String>> {
    let Some(newest) = newest_crash_log(&logs_dir()) else {
        return Ok(None);
    };
    let seen = state
        .0
        .lock()
        .map_err(|_| "Internal error: settings lock poisoned")?
        .user
        .crash_seen
        .clone();
    if seen.as_deref() == Some(newest.as_str()) {
        return Ok(None);
    }
    change(&state, |s| {
        s.user.crash_seen = Some(newest.clone());
        Ok(())
    })?;
    Ok(Some(newest))
}

/// Opens the Logs or Backups folder in Explorer.
#[tauri::command]
pub fn open_kernest_folder(app: AppHandle, which: String) -> CmdResult<()> {
    let (dir, label) = match which.as_str() {
        "logs" => (logs_dir(), "Logs"),
        "backups" => (backups_dir(), "Backups"),
        _ => return Err(format!("Unknown folder \"{which}\"")),
    };
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create the {label} folder: {e}"))?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Could not open the {label} folder: {e}"))
}

/// A short tag for a font's full path (FNV-1a), so fonts with the same file name in
/// different folders keep separate backups.
fn path_tag(path: &Path) -> String {
    let text = path.to_string_lossy().to_lowercase().replace('\\', "/");
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{:06x}", h & 0xff_ffff)
}

/// A name for a font's backup folder: its file name and a tag for its full path, or
/// its family name when unsaved.
pub(crate) fn folder_name(path: Option<&Path>, family: &str) -> String {
    let raw = path
        .and_then(|p| p.file_stem())
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| family.to_string());
    let clean: String = raw
        .chars()
        .map(|c| {
            if "<>:\"/\\|?*".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let clean = clean.trim().trim_end_matches('.').to_string();
    let clean = if clean.is_empty() {
        "Untitled".to_string()
    } else {
        clean
    };
    match path {
        Some(p) => format!("{clean} ({})", path_tag(p)),
        None => clean,
    }
}

/// Writes a backup copy of `font` into `root/<folder>/` and deletes all but the
/// `keep` newest there. Returns the new backup's path.
pub(crate) fn write_backup(
    root: &Path,
    folder: &str,
    font: &kernest_core::Font,
    keep: usize,
    unix: i64,
) -> CmdResult<PathBuf> {
    let dir = root.join(folder);
    std::fs::create_dir_all(&dir).map_err(|e| {
        format!(
            "Could not back up the font: {} can't be written ({e}).",
            dir.display()
        )
    })?;
    let target = dir.join(format!("{folder} {}.kernest", stamp(unix)));
    kernest_core::package::save(font, &target)
        .map_err(|e| format!("Could not back up the font: {e}"))?;
    let mut backups: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_dir() && p.extension().is_some_and(|x| x == "kernest"))
        .collect();
    backups.sort();
    let extra = backups.len().saturating_sub(keep.max(1));
    for old in &backups[..extra] {
        let _ = std::fs::remove_dir_all(old);
    }
    Ok(target)
}

/// Backs up the open font if it has changes not yet backed up (or saved). The
/// frontend calls this every few minutes (Settings › User).
#[tauri::command]
pub async fn backup_font(
    state: Doc,
    settings: State<'_, SettingsState>,
) -> CmdResult<Option<String>> {
    let keep = settings
        .0
        .lock()
        .map_err(|_| "Internal error: settings lock poisoned")?
        .user
        .keep_backups as usize;
    let (font, folder, revision) = {
        let guard = lock(&state)?;
        let Some(doc) = guard.as_ref() else {
            return Ok(None);
        };
        if !doc.needs_backup() {
            return Ok(None);
        }
        (
            doc.font.clone(),
            folder_name(doc.path.as_deref(), &doc.font.info.family_name),
            doc.revision,
        )
    };
    let unix = now_unix();
    let path = tauri::async_runtime::spawn_blocking(move || {
        write_backup(&backups_dir(), &folder, &font, keep, unix)
    })
    .await
    .map_err(|e| format!("Backup stopped unexpectedly: {e}"))??;
    if let Some(doc) = lock(&state)?.as_mut() {
        doc.backed_up(revision);
    }
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backups_keep_only_the_newest() {
        let dir = tempfile::tempdir().unwrap();
        let font = kernest_core::sample::sample_font();
        for i in 0..4 {
            write_backup(dir.path(), "My Font", &font, 2, 1_800_000_000 + i * 60).unwrap();
        }
        let mut left: Vec<String> = std::fs::read_dir(dir.path().join("My Font"))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left.len(), 2, "{left:?}");
        assert!(left[1].starts_with("My Font 2027-01-15 08-"), "{left:?}");
        // A backup opens as a font.
        let back = kernest_core::package::open(&dir.path().join("My Font").join(&left[1])).unwrap();
        assert_eq!(back.info.family_name, font.info.family_name);
    }

    #[test]
    fn an_unwritable_backup_folder_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join("file");
        std::fs::write(&blocker, "x").unwrap();
        let font = kernest_core::sample::sample_font();
        let err = write_backup(&blocker, "F", &font, 3, 0).unwrap_err();
        assert!(err.contains("Could not back up the font"), "{err}");
    }

    #[test]
    fn crash_logs_are_found_newest_first() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(newest_crash_log(dir.path()), None);
        let a = write_crash_log(dir.path(), "one").unwrap();
        std::fs::write(
            dir.path().join("crash-2099-01-01 00-00-00 000.log"),
            "later",
        )
        .unwrap();
        std::fs::write(dir.path().join("notes.txt"), "x").unwrap();
        assert!(a.exists());
        assert_eq!(
            newest_crash_log(dir.path()).as_deref(),
            Some("crash-2099-01-01 00-00-00 000.log")
        );
    }

    #[test]
    fn folder_names_are_safe_and_tell_same_named_fonts_apart() {
        let a = folder_name(Some(Path::new("C:/f/My:Font.kernest")), "X");
        assert!(a.starts_with("My_Font ("), "{a}");
        assert_eq!(a.len(), "My_Font (123456)".len());
        assert_eq!(folder_name(None, "Family"), "Family");
        assert_eq!(folder_name(None, " . "), "Untitled");
        let one = folder_name(Some(Path::new("C:/a/Regular.kernest")), "R");
        let two = folder_name(Some(Path::new("C:/b/Regular.kernest")), "R");
        assert_ne!(one, two);
        // The same font always gets the same folder, whatever the slashes or case.
        assert_eq!(
            one,
            folder_name(Some(Path::new("c:\\A\\Regular.kernest")), "R")
        );
    }
}
