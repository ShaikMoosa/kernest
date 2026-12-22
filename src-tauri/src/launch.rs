//! Opening fonts from outside the app: paths given on the command line (Explorer's
//! "Open in Kernest" and "Open with"), paths sent by a second launch while Kernest
//! is already running (single instance), and `kernest://` links (SMO-75, registered by
//! the installer), which Windows passes the same way.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, Webview};

use crate::docs::Documents;

/// What each window is to open (paths Kernest was started with, or what a new
/// window was opened for), until its UI picks them up.
#[derive(Default)]
pub struct LaunchPaths(pub Mutex<HashMap<String, Vec<String>>>);

impl LaunchPaths {
    pub fn add(&self, label: &str, path: String) {
        if let Ok(mut all) = self.0.lock() {
            all.entry(label.to_string()).or_default().push(path);
        }
    }
}

/// `kernest://` links Kernest was started with, until the UI picks them up.
#[derive(Default)]
pub struct LaunchLinks(pub Mutex<HashMap<String, Vec<Link>>>);

/// A `kernest://` link: the font to open, the glyphs to show in tabs, and whether
/// the file is missing (the UI says so instead of opening it).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub path: String,
    pub glyphs: Vec<String>,
    pub missing: bool,
}

/// Reads a `kernest://` link: `kernest://show/<path>?glyphs=a,b` or
/// `kernest://open/<path>` (percent-encoded parts are decoded; `/` or `\` in the path
/// both work). `None` for anything else.
pub fn parse_link(arg: &str) -> Option<Link> {
    let rest = arg
        .get(..10)
        .filter(|p| p.eq_ignore_ascii_case("kernest://"))?;
    let rest = &arg[rest.len()..];
    let (action, rest) = rest.split_once('/')?;
    if !action.eq_ignore_ascii_case("show") && !action.eq_ignore_ascii_case("open") {
        return None;
    }
    let (path, query) = rest.split_once('?').unwrap_or((rest, ""));
    // Some browsers add a slash at the end of a link.
    let path = decode(path.trim_end_matches('/'));
    if path.is_empty() {
        return None;
    }
    let glyphs = query
        .split('&')
        .filter_map(|kv| kv.split_once('='))
        .filter(|(k, _)| k.eq_ignore_ascii_case("glyphs"))
        // Glyph names hold no commas, so an encoded one (%2C) separates names too.
        .flat_map(|(_, v)| decode(v).split(',').map(str::to_string).collect::<Vec<_>>())
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty())
        .collect();
    let missing = !Path::new(&path).exists();
    Some(Link {
        path,
        glyphs,
        missing,
    })
}

/// Percent-decoding (UTF-8); `+` stays a plus, as in paths. Works on the bytes, so
/// a `%` next to a character of several bytes can't split it.
fn decode(s: &str) -> String {
    let hex = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The `kernest://` links in a command line.
pub fn links_from_args(args: impl IntoIterator<Item = String>) -> Vec<Link> {
    args.into_iter()
        .skip(1)
        .filter_map(|a| parse_link(&a))
        .collect()
}

/// The links the calling window was started with (once; later calls return nothing).
#[tauri::command]
pub fn take_launch_links(webview: Webview, state: State<LaunchLinks>) -> Vec<Link> {
    state
        .0
        .lock()
        .ok()
        .and_then(|mut l| l.remove(webview.label()))
        .unwrap_or_default()
}

/// The font paths in a command line (the program itself and switches are skipped).
pub fn paths_from_args(args: impl IntoIterator<Item = String>) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-') && Path::new(a).exists())
        .collect()
}

/// What the calling window was started to open (once; later calls return nothing).
#[tauri::command]
pub fn take_launch_paths(webview: Webview, state: State<LaunchPaths>) -> Vec<String> {
    state
        .0
        .lock()
        .ok()
        .and_then(|mut p| p.remove(webview.label()))
        .unwrap_or_default()
}

/// A second launch (for example "Open in Kernest" while Kernest is open): bring the
/// window forward and hand its paths to the running app.
pub fn on_second_instance(app: &AppHandle, argv: Vec<String>) {
    // The font window used last takes what was asked for.
    let target = app.state::<Documents>().active();
    if let Some(w) = app.get_webview_window(&target) {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    for link in links_from_args(argv.clone()) {
        let _ = app.emit_to(&target, "open-link", link);
    }
    let paths = paths_from_args(argv);
    if !paths.is_empty() {
        let _ = app.emit_to(&target, "open-paths", paths);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// SMO-75: `kernest://` links, as Windows passes them.
    #[test]
    fn kernest_links_name_a_font_and_its_glyphs() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("My Font.glyphs");
        std::fs::write(&file, "{}").unwrap();
        let fwd = file.display().to_string().replace('\\', "/");
        // The ticket's form, with a space encoded and two glyphs.
        let link = parse_link(&format!(
            "kernest://show/{}?glyphs=a,b",
            fwd.replace(' ', "%20")
        ))
        .unwrap();
        assert_eq!(
            link,
            Link {
                path: fwd.clone(),
                glyphs: vec!["a".into(), "b".into()],
                missing: false
            }
        );
        // Open without glyphs, any case, a trailing slash, an encoded glyph name.
        let link = parse_link(&format!("KERNEST://Open/{fwd}/")).unwrap();
        assert_eq!((link.path.as_str(), link.glyphs.len()), (fwd.as_str(), 0));
        let link = parse_link(&format!("kernest://show/{fwd}?glyphs=a.ss01%2Cb%20&x=1")).unwrap();
        assert_eq!(link.glyphs, ["a.ss01", "b"]);
        // A file that isn't there is reported, not opened.
        let gone = parse_link("kernest://show/C:/definitely/not/here.glyphs?glyphs=a").unwrap();
        assert!(gone.missing);
        // A % beside characters of several bytes, or not followed by two hex
        // digits, stays as it is (no crash).
        let odd = parse_link("kernest://show/C:/a%aé/%é/%g1/x%?glyphs=%e2%82%ac,%zz").unwrap();
        assert_eq!(odd.path, "C:/a%aé/%é/%g1/x%");
        assert_eq!(odd.glyphs, ["€", "%zz"]);
        // Not links.
        for bad in [
            "kernest://",
            "kernest://show/",
            "kernest://delete/C:/x",
            "http://show/x",
            "C:/f.glyphs",
        ] {
            assert_eq!(parse_link(bad), None, "{bad}");
        }
        // From a command line: only the links, after the program.
        let args = vec![
            "kernest.exe".to_string(),
            format!("kernest://show/{fwd}"),
            fwd.clone(),
        ];
        assert_eq!(links_from_args(args.clone()).len(), 1);
        assert_eq!(paths_from_args(args), vec![fwd]);
    }

    #[test]
    fn keeps_existing_paths_only() {
        let here = std::env::current_dir().unwrap().display().to_string();
        let args = vec![
            "kernest.exe".to_string(),
            "--flag".into(),
            here.clone(),
            r"C:\definitely\not\here.kernest".into(),
        ];
        assert_eq!(paths_from_args(args), vec![here]);
    }
}
