//! When a font on disk was last changed, for Home's cards.

use std::path::Path;
use std::time::UNIX_EPOCH;

/// Milliseconds since 1970 of the newest change to a font file, or to any file in a
/// font folder (.kernest, .ufo, .glyphspackage). `None` when it is not there.
fn newest_change(path: &Path, depth: u8) -> Option<u64> {
    let meta = std::fs::metadata(path).ok()?;
    let own = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64);
    if !meta.is_dir() || depth == 0 {
        return own;
    }
    // A folder's own time moves only when a file is added or removed.
    std::fs::read_dir(path)
        .ok()?
        .flatten()
        .filter_map(|e| newest_change(&e.path(), depth - 1))
        .max()
        .or(own)
}

#[tauri::command(async)]
pub fn font_changed_times(paths: Vec<String>) -> Vec<Option<u64>> {
    paths
        .iter()
        .map(|p| newest_change(Path::new(p), 4))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_font_folder_is_as_new_as_its_newest_file() {
        let dir = std::env::temp_dir().join(format!("kernest-changed-{}", std::process::id()));
        let glyph = dir.join("glyphs").join("a.json");
        std::fs::create_dir_all(glyph.parent().unwrap()).unwrap();
        std::fs::write(&glyph, "{}").unwrap();
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
        std::fs::File::options()
            .write(true)
            .open(&glyph)
            .unwrap()
            .set_modified(later)
            .unwrap();
        let at = later.duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
        let got = newest_change(&dir, 4).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(got.abs_diff(at) < 2000);
        assert_eq!(newest_change(&dir, 4), None);
    }
}
