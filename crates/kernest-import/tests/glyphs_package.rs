//! Saving a `.glyphspackage` in place (SMO-464).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use kernest_core::{sample::sample_font, Font, Glyph};
use kernest_import::{glyphs_source, import, InPlace};

/// The sample font as a package, with data Kernest doesn't edit.
fn package() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Test.glyphspackage");
    std::fs::create_dir_all(pkg.join("glyphs")).unwrap();
    let text = glyphs_source(&sample_font()).replace(
        "glyphname = H;\n",
        "glyphname = H;\nuserData = {\nmyKey = 7;\n};\n",
    );
    let (head, rest) = text.split_once("glyphs = (\n").unwrap();
    let (glyphs, tail) = rest.rsplit_once("\n);\n").unwrap();
    std::fs::write(
        pkg.join("fontinfo.plist"),
        format!("{head}userData = {{\nfontKey = 1;\n}};\n{tail}"),
    )
    .unwrap();
    let mut names = Vec::new();
    for (i, body) in dictionaries(glyphs).into_iter().enumerate() {
        let name = body
            .lines()
            .find_map(|l| l.strip_prefix("glyphname = "))
            .unwrap()
            .trim_end_matches(';')
            .trim_matches('"')
            .to_string();
        std::fs::write(
            pkg.join("glyphs").join(format!("g{i:03}.glyph")),
            format!("{body}\n"),
        )
        .unwrap();
        names.push(format!("\"{name}\""));
    }
    std::fs::write(
        pkg.join("order.plist"),
        format!("(\n{}\n)\n", names.join(",\n")),
    )
    .unwrap();
    std::fs::write(
        pkg.join("UIState.plist"),
        "{\ndisplayStrings = (\nabc\n);\n}\n",
    )
    .unwrap();
    (dir, pkg)
}

/// The top-level `{...}` items of a list (the sample font has no braces in strings).
fn dictionaries(list: &str) -> Vec<&str> {
    let (mut out, mut depth, mut start) = (Vec::new(), 0, 0);
    for (i, c) in list.char_indices() {
        match c {
            '{' => {
                if depth == 0 {
                    start = i;
                }
                depth += 1;
            }
            '}' => {
                depth -= 1;
                if depth == 0 {
                    out.push(&list[start..=i]);
                }
            }
            _ => {}
        }
    }
    out
}

fn files(pkg: &Path) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    for folder in ["", "glyphs"] {
        for entry in std::fs::read_dir(pkg.join(folder)).unwrap() {
            let path = entry.unwrap().path();
            if path.is_file() {
                out.insert(
                    path.strip_prefix(pkg).unwrap().display().to_string(),
                    std::fs::read_to_string(&path).unwrap(),
                );
            }
        }
    }
    out
}

fn changed(a: &BTreeMap<String, String>, b: &BTreeMap<String, String>) -> Vec<String> {
    let names: std::collections::BTreeSet<&String> = a.keys().chain(b.keys()).collect();
    names
        .into_iter()
        .filter(|n| a.get(*n) != b.get(*n))
        .map(|n| n.replace('\\', "/"))
        .collect()
}

fn save(kept: &mut InPlace, pkg: &Path, font: &Font) {
    let saved = kept.save(font).unwrap();
    assert_eq!(saved.warning, None);
    kept.write_package(pkg, &saved.text, font).unwrap();
    kept.saved(saved.text, font);
    assert!(kept.unchanged_on_disk(pkg));
}

#[test]
fn only_changed_files_are_written() {
    let (_dir, pkg) = package();
    let mut font = import(&pkg).unwrap().font;
    let mut kept = InPlace::open(&pkg, &font).expect("a Glyphs 3 package");
    let before = files(&pkg);
    assert!(kept.unchanged_on_disk(&pkg));
    save(&mut kept, &pkg, &font);
    assert_eq!(changed(&before, &files(&pkg)), Vec::<String>::new());

    let at = font.glyphs.iter().position(|g| g.name == "H").unwrap();
    font.glyphs[at].layers[0].width += 25.0;
    save(&mut kept, &pkg, &font);
    let after = files(&pkg);
    let only = changed(&before, &after);
    assert_eq!(only.len(), 1, "{only:?}");
    let text = &after[&only[0].replace('/', std::path::MAIN_SEPARATOR_STR)];
    assert!(text.contains("myKey = 7"), "{text}");
}

#[test]
fn added_renamed_and_removed_glyphs_move_their_files() {
    let (_dir, pkg) = package();
    let mut font = import(&pkg).unwrap().font;
    let mut kept = InPlace::open(&pkg, &font).unwrap();
    let before = files(&pkg);

    font.glyphs.retain(|g| g.name != "O");
    font.glyphs.iter_mut().find(|g| g.name == "H").unwrap().name = "H.alt".into();
    let mut added: Glyph = font.glyphs[0].clone();
    added.name = "Con".into();
    added.unicodes.clear();
    font.glyphs.push(added);
    font.kerning.clear();
    save(&mut kept, &pkg, &font);

    let after = files(&pkg);
    let has = |name: &str| {
        after
            .values()
            .any(|t| t.contains(&format!("glyphname = {name};")))
    };
    assert!(has("H.alt") && has("Con") && !has("H") && !has("O"));
    // A new file, named for Windows: not the "Con" device.
    assert!(
        after.keys().any(|f| f.ends_with("C_on.glyph")),
        "{:?}",
        after.keys()
    );
    assert!(after.values().any(|t| t.contains("myKey = 7")));
    assert_eq!(after["UIState.plist"], before["UIState.plist"]);
    let back = import(&pkg).unwrap().font;
    let order = |f: &Font| f.glyphs.iter().map(|g| g.name.clone()).collect::<Vec<_>>();
    assert_eq!(order(&back), order(&font));
}

#[test]
fn another_programs_change_is_noticed() {
    let (_dir, pkg) = package();
    let font = import(&pkg).unwrap().font;
    let kept = InPlace::open(&pkg, &font).unwrap();
    std::fs::write(
        pkg.join("glyphs").join("zz.glyph"),
        "{\nglyphname = zz;\n}\n",
    )
    .unwrap();
    assert!(!kept.unchanged_on_disk(&pkg));
}
