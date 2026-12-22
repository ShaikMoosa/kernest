//! The Glyphs 2 form of a `.glyphs` file (SMO-464).

use kernest_core::{sample::sample_font, Font};
use kernest_import::{glyphs_source_as, import, losses, InPlace};

fn read(text: &str) -> (tempfile::TempDir, std::path::PathBuf, Font) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Test.glyphs");
    std::fs::write(&path, text).unwrap();
    let font = import(&path).unwrap().font;
    (dir, path, font)
}

/// A Glyphs 2 file with plug-in data.
fn file() -> String {
    glyphs_source_as(&sample_font(), 2)
        .unwrap()
        .replace(
            "familyName = ",
            "DisplayStrings = (\n\"abc\"\n);\nuserData = {\ncom.example.tool = \"keep me\";\n};\nfamilyName = ",
        )
        .replace("glyphname = H;\n", "glyphname = H;\nuserData = {\nmyKey = 7;\n};\n")
}

#[test]
fn the_sample_font_reads_back_the_same_from_version_2() {
    let text = glyphs_source_as(&sample_font(), 2).unwrap();
    assert!(!text.contains("formatVersion") && !text.contains("shapes"));
    let (_a, _, two) = read(&text);
    let (_b, _, three) = read(&glyphs_source_as(&sample_font(), 3).unwrap());
    let (two, three) = (
        serde_json::to_value(&two).unwrap(),
        serde_json::to_value(&three).unwrap(),
    );
    for (key, value) in three.as_object().unwrap() {
        if key != "info" {
            assert_eq!(&two[key], value, "{key}");
        }
    }
    let mut info = two["info"].clone();
    assert_eq!(info["glyphsVersion"], 2);
    info.as_object_mut().unwrap().remove("glyphsVersion");
    assert_eq!(info, three["info"]);
}

#[test]
fn a_version_2_file_is_saved_as_version_2() {
    let text = file();
    let (_dir, path, mut font) = read(&text);
    let mut kept = InPlace::new(text.clone(), &font).expect("a Glyphs 2 file");
    assert_eq!(font.info.glyphs_version, Some(2));
    assert_eq!(kept.save(&font).unwrap().text, text);
    assert_eq!(losses(Some(&kept), &font).unwrap(), Vec::<String>::new());

    font.glyphs
        .iter_mut()
        .find(|g| g.name == "H")
        .unwrap()
        .layers[0]
        .width += 25.0;
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    let differing = text
        .lines()
        .zip(saved.text.lines())
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(differing, 1, "only the width line");
    kept.saved(saved.text.clone(), &font);
    std::fs::write(&path, &saved.text).unwrap();

    // Changing the version rewrites the file, keeping the plug-in data.
    font.info.glyphs_version = None;
    let three = kept.save(&font).unwrap();
    assert!(three.warning.is_some());
    for data in [
        "formatVersion = 3",
        "keep me",
        "myKey = 7",
        "DisplayStrings",
    ] {
        assert!(three.text.contains(data), "{data} was lost");
    }
    kept.saved(three.text.clone(), &font);
    assert_eq!(kept.save(&font).unwrap().text, three.text);
}

#[test]
fn what_version_2_cannot_hold_is_named() {
    let mut font = sample_font();
    let id = font.masters[0].id.clone();
    font.kerning_rtl.insert(
        id,
        vec![kernest_core::KernPair {
            left: "H".into(),
            right: "O".into(),
            value: -20.0,
        }],
    );
    let text = glyphs_source_as(&sample_font(), 2).unwrap();
    let (_dir, _, plain) = read(&text);
    let kept = InPlace::new(text, &plain).unwrap();
    font.info.glyphs_version = Some(2);
    let lost = losses(Some(&kept), &font).unwrap();
    assert!(lost.iter().any(|l| l.starts_with("kerning")), "{lost:?}");
}

/// A file as Glyphs 2 writes it: the master named by `weight`, classes by name.
#[test]
fn glyphs_2_spellings_are_read_and_kept() {
    let text = "{\n.appVersion = \"1357\";\nfamilyName = Fam;\nfontMaster = (\n{\nid = m01;\nweight = Bold;\nweightValue = 700;\n}\n);\ninstances = (\n{\nactive = 0;\ninterpolationWeight = 700;\nname = Bold;\nweightClass = Bold;\n}\n);\nunitsPerEm = 1000;\nglyphs = (\n{\nglyphname = A;\nlayers = (\n{\nlayerId = m01;\nwidth = 500;\n}\n);\nunicode = 0041;\n}\n);\n}\n";
    let (_dir, _, mut font) = read(text);
    assert_eq!(font.masters[0].name, "Bold");
    let kept = InPlace::new(text.to_string(), &font).unwrap();
    assert_eq!(kept.save(&font).unwrap().text, text);

    font.masters[0].name = "Heavy".into();
    font.instances[0].weight_class = Some(800);
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None, "{}", saved.text);
    let (_dir, _, again) = read(&saved.text);
    assert_eq!(again.masters[0].name, "Heavy");
    assert_eq!(again.instances[0].weight_class, Some(800));
    assert!(!again.instances[0].export);
    assert!(
        saved.text.contains("weightClass = ExtraBold;"),
        "{}",
        saved.text
    );
}

/// Plug-in data on masters, glyphs and layers survives a change of version.
#[test]
fn changing_the_version_keeps_user_data_everywhere() {
    let text = glyphs_source_as(&sample_font(), 2)
        .unwrap()
        .replace(
            "familyName = ",
            "userData = {\nfontKey = 1;\n};\nfamilyName = ",
        )
        .replace(
            "id = m01;\n",
            "id = m01;\nuserData = {\nmasterKey = 2;\n};\n",
        )
        .replace(
            "layerId = m01;\n",
            "layerId = m01;\nuserData = {\nlayerKey = 3;\n};\n",
        );
    let (_dir, _, mut font) = read(&text);
    let kept = InPlace::new(text.clone(), &font).unwrap();
    font.info.glyphs_version = None;
    let three = kept.save(&font).unwrap().text;
    for key in ["fontKey = 1", "masterKey = 2", "layerKey = 3"] {
        assert_eq!(
            three.matches(key).count(),
            text.matches(key).count(),
            "{key}"
        );
    }
}

/// A one-master Glyphs 2 file whose only variation is an intermediate layer.
#[test]
fn an_axis_only_a_layer_moves_along_is_kept() {
    let text = "{\nfamilyName = Fam;\nfontMaster = (\n{\nid = m01;\nweightValue = 400;\n}\n);\nunitsPerEm = 1000;\nglyphs = (\n{\nglyphname = A;\nlayers = (\n{\nlayerId = m01;\nwidth = 500;\n},\n{\nassociatedMasterId = m01;\nlayerId = L2;\nname = \"{600}\";\nwidth = 620;\n}\n);\n}\n);\n}\n";
    let (_dir, _, font) = read(text);
    assert_eq!(font.axes.len(), 1, "{:?}", font.axes);
    let layer = &font.glyphs[0].layers[1];
    assert_eq!(layer.location.as_ref().unwrap()["wght"], 600.0);
    assert_eq!(layer.location.as_ref().unwrap().len(), 1);
}

#[test]
fn layers_other_than_masters_keep_their_metrics_keys() {
    let mut font = sample_font();
    let g = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    let mut backup = g.layers[0].clone();
    backup.id = Some("backup".into());
    backup.backup = Some("Draft".into());
    backup.metrics_keys.left = Some("=O".into());
    g.layers.push(backup);
    for version in [2, 3] {
        let (_dir, _, again) = read(&glyphs_source_as(&font, version).unwrap());
        let layers = &again.glyph("H").unwrap().layers;
        let draft = layers.iter().find(|l| l.backup.is_some()).unwrap();
        assert_eq!(draft.metrics_keys.left.as_deref(), Some("=O"), "{version}");
    }
}
