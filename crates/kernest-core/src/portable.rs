//! The portable version (issue 107): with a `portable.txt` beside the program,
//! everything Kernest keeps for its user goes into a `data` folder there instead of
//! the Windows profile.

use std::path::{Path, PathBuf};

/// The file that makes a folder a portable copy.
pub const MARKER: &str = "portable.txt";

/// The data folder of a portable copy in `folder`.
pub fn data_dir_in(folder: &Path) -> Option<PathBuf> {
    folder.join(MARKER).is_file().then(|| folder.join("data"))
}

/// The data folder when the running program is a portable copy.
pub fn data_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    data_dir_in(exe.parent()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_folder_with_the_marker_is_portable() {
        let folder = std::env::temp_dir().join(format!("kernest-portable-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        assert_eq!(data_dir_in(&folder), None);
        std::fs::write(folder.join(MARKER), "").unwrap();
        assert_eq!(data_dir_in(&folder), Some(folder.join("data")));
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
