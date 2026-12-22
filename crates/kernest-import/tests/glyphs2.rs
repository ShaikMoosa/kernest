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
