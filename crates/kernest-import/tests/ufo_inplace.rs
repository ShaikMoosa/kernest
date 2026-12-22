//! Saving a UFO in place (SMO-464).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use kernest_core::{Anchor, Font, KernPair, Shape};
use kernest_import::{import, UfoInPlace};

fn plist(body: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\">\n{body}\n</plist>\n"
    )
}

fn glif(name: &str, format: u8, body: &str) -> String {
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<glyph name=\"{name}\" format=\"{format}\">\n{body}\n</glyph>\n")
}

const SQUARE: &str = "<outline><contour>\
<point x=\"0\" y=\"0\" type=\"line\" name=\"corner\"/>\
<point x=\"500\" y=\"0\" type=\"line\"/>\
<point x=\"500\" y=\"700\" type=\"line\"/>\
<point x=\"0\" y=\"700\" type=\"line\"/>\
</contour></outline>";

fn ufo(version: u8) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("Test.ufo");
    let put = |path: &str, text: String| {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    };
    let format = if version == 2 { 1 } else { 2 };
    let (first, second) = if version == 2 {
        ("@MMK_L_A", "@MMK_R_B")
    } else {
        ("public.kern1.A", "public.kern2.B")
    };
    put("metainfo.plist", plist(&format!("<dict><key>creator</key><string>someone</string><key>formatVersion</key><integer>{version}</integer></dict>")));
    put("fontinfo.plist", plist("<dict><key>familyName</key><string>Test</string><key>styleName</key><string>Regular</string><key>unitsPerEm</key><integer>1000</integer><key>year</key><integer>1999</integer></dict>"));
    put("groups.plist", plist(&format!("<dict><key>{first}</key><array><string>A</string></array><key>{second}</key><array><string>B</string></array><key>mine</key><array><string>A</string><string>B</string></array></dict>")));
    put(
        "kerning.plist",
        plist(&format!(
            "<dict><key>{first}</key><dict><key>{second}</key><integer>-40</integer></dict></dict>"
        )),
    );
    put("lib.plist", plist("<dict><key>com.example.tool</key><string>keep me</string><key>public.glyphOrder</key><array><string>A</string><string>B</string></array></dict>"));
    put(
        "glyphs/contents.plist",
        plist(
            "<dict><key>A</key><string>A_.glif</string><key>B</key><string>B_.glif</string></dict>",
        ),
    );
    put("glyphs/A_.glif", glif("A", format, &format!("<unicode hex=\"0041\"/><advance width=\"600\"/>{SQUARE}<lib><dict><key>com.example.glyph</key><integer>7</integer></dict></lib>")));
    put(
        "glyphs/B_.glif",
        glif(
            "B",
            format,
            &format!("<unicode hex=\"0042\"/><advance width=\"650\"/>{SQUARE}"),
        ),
    );
    if version == 3 {
        put("layercontents.plist", plist("<array><array><string>public.default</string><string>glyphs</string></array></array>"));
    }
    put("images/sketch.png", "not really an image".into());
    put("data/com.example/notes.txt", "keep".into());
    (dir, root)
}

fn files(root: &Path) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(root).unwrap().display().to_string();
                out.insert(
                    name.replace('\\', "/"),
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
        .cloned()
        .collect()
}

fn open(root: &Path) -> (Font, UfoInPlace) {
    let font = import(root).unwrap().font;
    let kept = UfoInPlace::open(root, &font).expect("saved in place");
    (font, kept)
}

fn glyph<'a>(font: &'a mut Font, name: &str) -> &'a mut kernest_core::Glyph {
    font.glyphs.iter_mut().find(|g| g.name == name).unwrap()
}

/// Saves and reads again: everything Kernest holds must be there.
fn save(kept: &mut UfoInPlace, root: &Path, font: &Font) {
    assert_eq!(kept.losses(font).unwrap(), Vec::<String>::new());
    kept.save(root, font).unwrap();
    assert!(kept.unchanged_on_disk(root));
    let back = import(root).unwrap().font;
    assert_eq!(back.kerning, font.kerning);
    assert_eq!(back.features, font.features);
    for g in &font.glyphs {
        let b = back.glyphs.iter().find(|b| b.name == g.name).unwrap();
        assert_eq!(b.layers, g.layers, "{}", g.name);
        assert_eq!(b.left_group, g.left_group, "{}", g.name);
        assert_eq!(b.right_group, g.right_group, "{}", g.name);
    }
    assert_eq!(back.glyphs.len(), font.glyphs.len());
}

#[test]
fn only_what_changed_is_written() {
    for version in [2, 3] {
        let (_dir, root) = ufo(version);
        let (mut font, mut kept) = open(&root);
        let before = files(&root);
        save(&mut kept, &root, &font);
        assert_eq!(changed(&before, &files(&root)), Vec::<String>::new());

        glyph(&mut font, "A").layers[0].width = 610.0;
        save(&mut kept, &root, &font);
        let after = files(&root);
        assert_eq!(changed(&before, &after), ["glyphs/A_.glif"]);
        let a = &after["glyphs/A_.glif"];
        assert!(
            a.contains("com.example.glyph") && a.contains("corner"),
            "{a}"
        );
        assert!(a.contains(&format!("format=\"{}\"", version - 1)), "{a}");
    }
}

#[test]
fn edits_keep_the_version_and_the_rest() {
    for version in [2, 3] {
        let (_dir, root) = ufo(version);
        let (mut font, mut kept) = open(&root);
        let before = files(&root);

        font.info.family_name = "Renamed Family".into();
        font.features = "languagesystem DFLT dflt;\n".into();
        font.kerning.get_mut("m01").unwrap()[0].value = -55.0;
        font.kerning.get_mut("m01").unwrap().push(KernPair {
            left: "B".into(),
            right: "A".into(),
            value: 12.0,
        });
        let a = &mut glyph(&mut font, "A").layers[0];
        a.anchors.push(Anchor {
            name: "top".into(),
            x: 250.0,
            y: 700.0,
        });
        let mut added = glyph(&mut font, "B").clone();
        added.name = "C".into();
        added.unicodes = vec![kernest_core::Codepoint(67)];
        added.right_group = None;
        added.left_group = None;
        added.layers[0].shapes = vec![Shape::component("A", [1.0, 0.0, 0.0, 1.0, 10.0, 0.0])];
        font.glyphs.push(added);
        save(&mut kept, &root, &font);

        let after = files(&root);
        for untouched in [
            "metainfo.plist",
            "images/sketch.png",
            "data/com.example/notes.txt",
            "glyphs/B_.glif",
        ] {
            assert_eq!(after.get(untouched), before.get(untouched), "{untouched}");
        }
        assert!(after["fontinfo.plist"].contains("Renamed Family"));
        assert!(after["fontinfo.plist"].contains("1999"));
        assert!(after["lib.plist"].contains("keep me"));
        assert!(after["groups.plist"].contains("mine"));
        let old_name = if version == 2 {
            "@MMK_L_A"
        } else {
            "public.kern1.A"
        };
        assert!(
            after["kerning.plist"].contains(old_name),
            "{}",
            after["kerning.plist"]
        );

        // Removing and renaming move the files.
        font.glyphs.retain(|g| g.name != "C");
        glyph(&mut font, "B").name = "B.alt".into();
        for p in font.kerning.get_mut("m01").unwrap() {
            for side in [&mut p.left, &mut p.right] {
                if side == "B" {
                    *side = "B.alt".into();
                }
            }
        }
        save(&mut kept, &root, &font);
        let last = files(&root);
        assert!(!last.contains_key("glyphs/C_.glif") && !last.contains_key("glyphs/B_.glif"));
        assert!(last["glyphs/contents.plist"].contains("B.alt"));
    }
}

#[test]
fn a_background_gets_its_own_layer() {
    let (_dir, root) = ufo(3);
    let (mut font, mut kept) = open(&root);
    let layer = &mut glyph(&mut font, "A").layers[0];
    layer.background = Some(kernest_core::Background {
        shapes: layer.shapes.clone(),
        anchors: Vec::new(),
    });
    save(&mut kept, &root, &font);
    assert!(files(&root).contains_key("glyphs.public.background/A_.glif"));
}

#[test]
fn what_a_ufo_cannot_hold_is_named() {
    let (_dir, root) = ufo(3);
    let (mut font, kept) = open(&root);
    font.notes = "Kept in .kernest only".into();
    assert!(!kept.losses(&font).unwrap().is_empty());
}

#[test]
fn what_is_not_read_stays_in_a_rewritten_glyph() {
    let (_dir, root) = ufo(3);
    let path = root.join("glyphs/A_.glif");
    let text = std::fs::read_to_string(&path).unwrap().replace(
        "</outline>",
        "<contour><point x=\"1\" y=\"1\"/><point x=\"9\" y=\"9\"/></contour></outline><anchor x=\"3\" y=\"4\"/>",
    );
    std::fs::write(&path, text).unwrap();
    let (mut font, mut kept) = open(&root);
    let layer = &mut glyph(&mut font, "A").layers[0];
    layer.anchors.push(Anchor {
        name: "top".into(),
        x: 250.0,
        y: 700.0,
    });
    layer.shapes.push(layer.shapes[0].clone());
    layer.background = Some(kernest_core::Background {
        shapes: layer.shapes.clone(),
        anchors: Vec::new(),
    });
    save(&mut kept, &root, &font);
    let after = files(&root);
    let a = &after["glyphs/A_.glif"];
    assert!(a.contains("x=\"9\" y=\"9\""), "{a}");
    assert!(a.contains("x=\"3\" y=\"4\""), "{a}");
    assert!(!after["glyphs.public.background/A_.glif"].contains("unicode"));
}

#[test]
fn a_glyph_renamed_and_edited_keeps_its_file() {
    let (_dir, root) = ufo(3);
    let (mut font, mut kept) = open(&root);
    kept.renamed(&[("A".to_string(), "Aa".to_string())].into());
    let g = glyph(&mut font, "A");
    g.name = "Aa".into();
    g.layers[0].width += 10.0;
    save(&mut kept, &root, &font);
    let after = files(&root);
    assert!(!after.contains_key("glyphs/A_.glif"));
    assert!(after["glyphs/A_a.glif"].contains("com.example.glyph"));

    // Undoing the rename after saving moves the file back.
    let g = glyph(&mut font, "Aa");
    g.name = "A".into();
    g.layers[0].width += 10.0;
    save(&mut kept, &root, &font);
    let after = files(&root);
    assert!(!after.contains_key("glyphs/A_a.glif"));
    assert!(after["glyphs/A_.glif"].contains("com.example.glyph"));
}
