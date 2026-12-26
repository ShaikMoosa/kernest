//! `Import Font` and `Import Master` (SMO-502).

use std::path::Path;

use kernest_core::{CustomParameter, Font};
use kernest_import::{glyphs_source_as, import, open_package, InPlace};

fn font(master: &str, glyphs: &[&str]) -> Font {
    let mut f = kernest_core::sample::sample_font();
    f.masters[0].name = master.into();
    f.glyphs.retain(|g| glyphs.contains(&g.name.as_str()));
    f
}

fn parameter(name: &str, value: String) -> CustomParameter {
    CustomParameter {
        name: name.into(),
        value,
        disabled: false,
    }
}

fn write(path: &Path, f: &Font) {
    std::fs::write(path, glyphs_source_as(f, 3).unwrap()).unwrap();
}

#[test]
fn glyphs_and_masters_are_linked_and_never_saved() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir(dir.path().join("files")).unwrap();
    let mut bold = font("Bold", &["H", "O"]);
    bold.glyph_mut("H").unwrap().layers[0].width = 900.0;
    write(&dir.path().join("files/bold.glyphs"), &bold);

    let mut host = font("Regular", &["H"]);
    host.info.custom_parameters = vec![
        parameter("Import Font", "{\nPath = \"files/bold.glyphs\";\n}".into()),
        parameter(
            "Import Master",
            "{\nMaster = Bold;\nPath = \"files/bold.glyphs\";\n}".into(),
        ),
        parameter("Import Font", "{\nPath = \"missing.glyphs\";\n}".into()),
    ];
    let main = dir.path().join("main.glyphs");
    write(&main, &host);

    let opened = import(&main).unwrap();
    let f = opened.font;
    assert_eq!(f.masters.len(), 2);
    assert!(f.masters[1].linked.is_some());
    let h = f.glyph("H").unwrap();
    assert!(h.linked.is_none());
    assert_eq!(h.layer(&f.masters[1].id).unwrap().width, 900.0);
    let o = f.glyph("O").unwrap();
    assert!(o.linked.is_some() && o.locked);
    assert_eq!(o.layers.len(), 2);
    assert!(opened.warnings.iter().any(|w| w.contains("missing.glyphs")));

    // The file still saves in place, without what it links.
    let kept = InPlace::open(&main, &f).expect("saves in place");
    let in_place = kept.save(&f).unwrap().text;
    assert!(!in_place.contains("glyphname = O;") && !in_place.contains("name = Bold;"));

    // Neither the source nor a package keeps the linked parts; both link them again.
    let saved = glyphs_source_as(&f, 3).unwrap();
    assert!(!saved.contains("glyphname = O;"), "{saved}");
    assert!(saved.contains("Import Master"));
    let package = dir.path().join("main.kernest");
    kernest_core::package::save(&f, &package).unwrap();
    assert!(kernest_core::package::open(&package)
        .unwrap()
        .glyph("O")
        .is_none());
    let (again, _) = open_package(&package).unwrap();
    assert_eq!(again.masters.len(), 2);
    assert!(again.glyph("O").is_some());
}

#[test]
fn network_paths_are_not_opened() {
    let dir = tempfile::tempdir().unwrap();
    let mut host = font("Regular", &["H"]);
    host.info.custom_parameters = vec![parameter("Import Font", "//server/share/a.glyphs".into())];
    let main = dir.path().join("main.glyphs");
    write(&main, &host);
    let opened = import(&main).unwrap();
    assert!(opened.warnings.iter().any(|w| w.contains("network paths")));
}
