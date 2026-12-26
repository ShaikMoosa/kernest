//! Saving a `.glyphs` file back keeps what Kernest doesn't edit (SMO-464).

use kernest_core::sample::sample_font;
use kernest_import::{glyphs_source, import, losses, InPlace};

const ID: &str = "7C1C0B8E-1111-4C3A-9B7D-000000000001";

/// A Glyphs 3 file as another app would leave it: its own master id, plug-in data
/// and saved tabs.
fn file() -> String {
    glyphs_source(&sample_font())
        .replace("m01", &format!("\"{ID}\""))
        .replace(
            ".formatVersion = 3;\n",
            ".formatVersion = 3;\nDisplayStrings = (\n\"abc\"\n);\nuserData = {\ncom.example.tool = \"keep me\";\n};\n",
        )
        .replace(
            "glyphname = H;\n",
            "glyphname = H;\nuserData = {\nmyKey = 7;\n};\n",
        )
}

fn open(
    text: &str,
) -> (
    tempfile::TempDir,
    std::path::PathBuf,
    InPlace,
    kernest_core::Font,
) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Test.glyphs");
    std::fs::write(&path, text).unwrap();
    let font = import(&path).unwrap().font;
    let kept = InPlace::new(text.into(), &font).expect("a Glyphs 3 file");
    (dir, path, kept, font)
}

#[test]
fn saving_an_unchanged_font_leaves_the_file_as_it_was() {
    let text = file();
    let (_dir, path, kept, font) = open(&text);
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert_eq!(saved.text, text);
    assert!(kept.unchanged_on_disk(&path));
    assert_eq!(losses(Some(&kept), &font).unwrap(), Vec::<String>::new());
}

#[test]
fn an_edit_changes_only_what_it_touched() {
    let text = file();
    let (_dir, path, mut kept, mut font) = open(&text);
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    h.layers[0].width += 25.0;
    let width = h.layers[0].width;

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    for data in ["keep me", "myKey = 7", "DisplayStrings", ID] {
        assert!(saved.text.contains(data), "{data} was lost");
    }
    assert!(!saved.text.contains("m01"));
    let differing = text
        .lines()
        .zip(saved.text.lines())
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(differing, 1, "only the width line");
    std::fs::write(&path, &saved.text).unwrap();
    assert_eq!(
        import(&path).unwrap().font.glyph("H").unwrap().layers[0].width,
        width
    );

    // A second save starts from the file just written.
    kept.saved(saved.text.clone(), &font);
    assert_eq!(kept.save(&font).unwrap().text, saved.text);
}

#[test]
fn removed_things_stay_removed_and_renamed_glyphs_keep_their_data() {
    let (_dir, path, kept, mut font) = open(&file());
    font.glyphs.retain(|g| g.name != "O");
    font.glyphs.iter_mut().find(|g| g.name == "H").unwrap().name = "H.alt".into();
    font.kerning.clear();

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("myKey = 7"));
    std::fs::write(&path, &saved.text).unwrap();
    let back = import(&path).unwrap().font;
    assert!(back.glyph("O").is_none() && back.glyph("H").is_none());
    assert!(back.glyph("H.alt").is_some());
    assert!(back.kerning.is_empty());
}

#[test]
fn other_format_versions_are_not_saved_in_place() {
    let text = file().replace(".formatVersion = 3;", ".formatVersion = 5;");
    assert!(InPlace::new(text, &sample_font()).is_none());
}

/// The file with its feature code laid out as Glyphs does: a class, two prefixes and
/// an automatic feature.
fn file_with_features() -> String {
    let text = file();
    let start = text.find("featurePrefixes = (").unwrap();
    let end = start + text[start..].find("\n);\n").unwrap() + 4;
    format!(
        "{}classes = (\n{{\ncode = \"H O\";\nname = Round;\n}}\n);\nfeaturePrefixes = (\n{{\ncode = \"languagesystem DFLT dflt;\";\nname = Systems;\n}},\n{{\ncode = \"# helpers\";\nname = Helpers;\n}}\n);\nfeatures = (\n{{\nautomatic = 1;\ncode = \"sub H by O;\";\ntag = ss01;\n}}\n);\n{}",
        &text[..start],
        &text[end..]
    )
}

#[test]
fn feature_code_is_kept_until_it_is_edited() {
    let text = file_with_features();
    let (_dir, path, mut kept, mut font) = open(&text);
    font.glyphs
        .iter_mut()
        .find(|g| g.name == "H")
        .unwrap()
        .layers[0]
        .width += 1.0;
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    for part in [
        "name = Round;",
        "name = Systems;",
        "name = Helpers;",
        "automatic = 1;",
    ] {
        assert!(saved.text.contains(part), "{part} was lost");
    }
    kept.saved(saved.text, &font);

    font.features = font.features.replace("sub H by O;", "sub O by H;");
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("keep me") && !saved.text.contains("automatic = 1;"));
    std::fs::write(&path, &saved.text).unwrap();
    let back = import(&path).unwrap().font.features;
    assert_eq!(back.matches("@Round = [").count(), 1, "{back}");
    assert_eq!(back.matches("sub O by H;").count(), 1, "{back}");
    assert_eq!(
        back.matches("languagesystem DFLT dflt;").count(),
        1,
        "{back}"
    );
}

/// Rubik names backup layers "1" and "2". Written without quotes they read back
/// as numbers, and every edit then rewrote the file without its own data.
#[test]
fn a_name_that_looks_like_a_number_stays_text() {
    let sample = sample_font();
    let (font, _) = kernest_core::layers::add_backup(&sample, "H", "m01", "1").unwrap();
    let text = glyphs_source(&font).replace(
        "glyphname = H;\n",
        "glyphname = H;\nuserData = {\nmyKey = 7;\n};\n",
    );
    assert!(text.contains("name = \"1\";"), "{text}");
    let (_dir, _path, kept, mut font) = open(&text);
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    assert!(h.layers.iter().any(|l| l.backup.as_deref() == Some("1")));
    h.layers[0].width += 25.0;
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("myKey = 7"));
}

#[test]
fn renaming_the_family_keeps_the_files_data() {
    // A variable font setting with no file name of its own, as Glyphs writes it.
    let text = file().replace(
        "instances = (\n",
        "instances = (\n{\nname = Regular;\ntype = variable;\n},\n",
    );
    let (_dir, _path, kept, mut font) = open(&text);
    font.info.family_name.push_str(" Two");

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("keep me"));
}

#[test]
fn editing_feature_code_keeps_classes_and_prefixes_apart() {
    let mut font = sample_font();
    font.features = "# automatic\n@Caps = [ H O\n];\n\n@Mine = [ n o\n];\n\n# Prefix: Languagesystems\nlanguagesystem DFLT dflt;\n\nfeature liga {\n sub n o by H;\n} liga;\n".into();
    let text = glyphs_source(&font);
    assert!(text.contains("classes = ("));
    assert!(text.contains("name = Languagesystems;"));
    let (_dir, _path, kept, mut font) = open(&text);
    font.features = font.features.replace("@Mine = [ n o", "@Mine = [ o n");

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert_eq!(
        saved.text,
        text.replace("code = \"n o\";", "code = \"o n\";")
    );
}

#[test]
fn removing_a_glyph_adds_no_glyph_order() {
    let font = sample_font();
    let mut text = glyphs_source(&font);
    let start = text.find("{\nname = glyphOrder;").unwrap();
    let end = start + text[start..].find(");\n},\n").unwrap() + 6;
    text.replace_range(start..end, "");
    let (_dir, _path, kept, mut font) = open(&text);
    font.glyphs.retain(|g| g.name != "O");

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(!saved.text.contains("glyphOrder"));
}

#[test]
fn the_family_name_in_other_languages_is_saved_and_read_back() {
    let text = file();
    let (_dir, path, mut kept, mut font) = open(&text);
    font.info
        .localized_family_names
        .insert("DEU".into(), "Zehn".into());

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("keep me"), "{}", saved.text);
    std::fs::write(&path, &saved.text).unwrap();
    let back = import(&path).unwrap().font;
    assert_eq!(back.info.family_name, font.info.family_name);
    assert_eq!(
        back.info.localized_family_names,
        font.info.localized_family_names
    );
    assert_eq!(back.info.custom_parameters, font.info.custom_parameters);

    // And removed again.
    kept.saved(saved.text, &font);
    font.info.localized_family_names.clear();
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(!saved.text.contains("Zehn"), "{}", saved.text);
}

#[test]
fn a_metric_for_one_script_leaves_the_masters_own_value() {
    // Whichever is listed first: the plain ascender or the Arabic one.
    let plain = "{type = ascender;},";
    let arabic = "{filter = \"script == \\\"arabic\\\"\"; type = ascender;},";
    let own = sample_font().masters[0].metrics.ascender;
    for scoped_first in [true, false] {
        let both = if scoped_first {
            format!("{arabic}\n{plain}")
        } else {
            format!("{plain}\n{arabic}")
        };
        let mut text = glyphs_source(&sample_font()).replacen(plain, &both, 1);
        // The scoped metric's value, at the same place in every master's list.
        let mut from = 0;
        while let Some(i) = text[from..].find("metricValues = (\n") {
            let mut at = from + i + "metricValues = (\n".len();
            if !scoped_first {
                at += text[at..].find("},\n").unwrap() + 3;
            }
            text.insert_str(at, "{pos = 999;},\n");
            from = at + 1;
        }
        let (_dir, path, _, _) = open(&text);
        let font = import(&path).unwrap().font;
        assert_eq!(font.masters[0].metrics.ascender, own, "{scoped_first}");
        let named = &font.info.named_metrics;
        assert_eq!(named.len(), 1);
        assert_eq!(named[0].filter, "script == \"arabic\"");
        assert_eq!(named[0].values.values().next().unwrap().position, 999.0);
    }
}

#[test]
fn a_glyphs_2_save_keeps_the_family_name_in_other_languages() {
    let mut font = sample_font();
    font.info.glyphs_version = Some(2);
    font.info
        .localized_family_names
        .insert("DEU".into(), "Zehn".into());
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Two.glyphs");
    kernest_import::write_glyphs(&font, &path).unwrap();
    let text = std::fs::read_to_string(&path).unwrap();
    assert!(!text.contains(".formatVersion"), "{text}");
    let back = import(&path).unwrap().font;
    assert_eq!(back.info.family_name, font.info.family_name);
    assert_eq!(
        back.info.localized_family_names,
        font.info.localized_family_names
    );
}

/// Glyphs names backup layers by date, so two weights often hold one of the same
/// name: each must stay with its own weight when the file is saved.
#[test]
fn backup_layers_of_the_same_name_stay_apart() {
    let (mut font, bold) = kernest_core::structure::add_master(
        &sample_font(),
        "m01",
        "Bold",
        &std::collections::BTreeMap::from([("wght".into(), 700.0)]),
    )
    .unwrap();
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    // Two on the first weight too: their order tells them apart.
    for (master, n, width) in [("m01", 1, 301.0), ("m01", 2, 302.0), (&*bold, 1, 303.0)] {
        let mut layer = h.layer(master).unwrap().clone();
        layer.id = Some(format!("{master}~{n}"));
        layer.backup = Some("Draft".into());
        layer.width = width;
        h.layers.push(layer);
    }
    // Other apps give these layers ids of their own.
    let ids = [
        "m01~1".to_string(),
        "m01~2".to_string(),
        format!("{bold}~1"),
    ];
    let mut text = glyphs_source(&font);
    for (n, id) in ids.iter().enumerate() {
        assert!(text.contains(id.as_str()), "{text}");
        text = text.replace(&format!("\"{id}\""), &format!("\"AAAA-{n}\""));
    }
    let (_dir, path, kept, mut font) = open(&text);
    font.glyphs
        .iter_mut()
        .find(|g| g.name == "H")
        .unwrap()
        .layers[0]
        .width += 25.0;

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    for n in 0..3 {
        assert!(
            saved.text.contains(&format!("\"AAAA-{n}\"")),
            "{}",
            saved.text
        );
    }
    std::fs::write(&path, &saved.text).unwrap();
    let back = import(&path).unwrap().font;
    let h = back.glyphs.iter().find(|g| g.name == "H").unwrap();
    let widths: Vec<(&str, f64)> = h
        .layers
        .iter()
        .filter(|l| l.backup.is_some())
        .map(|l| (l.master_id.as_str(), l.width))
        .collect();
    assert_eq!(
        widths,
        [("m01", 301.0), ("m01", 302.0), (bold.as_str(), 303.0)]
    );
}

/// SMO-479: a TrueType hint anchored to a sidebearing (`origin = lsb;`) doesn't stop
/// the file from opening, and stays in it.
#[test]
fn a_hint_anchored_to_a_sidebearing_opens_and_is_kept() {
    let hint = "hints = (\n{\norigin = lsb;\ntarget = (0,0);\ntype = Stem;\n}\n);\n";
    let plain = file();
    let at = plain.find("glyphname = H;\n").unwrap();
    let layer = at + plain[at..].find("layerId = ").unwrap();
    let text = format!("{}{hint}{}", &plain[..layer], &plain[layer..]);
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Test.glyphs");
    std::fs::write(&path, &text).unwrap();

    let imported = import(&path).unwrap();
    assert!(
        imported.warnings.iter().any(|w| w.contains("sidebearing")),
        "{:?}",
        imported.warnings
    );
    let kept = InPlace::new(text.clone(), &imported.font).unwrap();
    let mut font = imported.font;
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    h.layers[0].width += 25.0;
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("origin = lsb;"));

    // A hint added in Kernest joins the one it couldn't read.
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    h.layers[0].tt_hints.push(kernest_core::TtHint {
        kind: kernest_core::TtHintKind::Anchor,
        horizontal: false,
        origin: [0, 0],
        target: None,
        direction: None,
        other1: None,
        other2: None,
        rounding: Default::default(),
        stem: None,
        triple: false,
        extra: String::new(),
    });
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("origin = lsb;"));
    assert!(saved.text.contains("type = TTSnap;"), "{}", saved.text);

    // Removing it again leaves the one Kernest doesn't show.
    let mut kept = kept;
    kept.saved(saved.text, &font);
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    h.layers[0].tt_hints.clear();
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("origin = lsb;"), "{}", saved.text);
    assert!(!saved.text.contains("type = TTSnap;"));
}

/// SMO-479: a glyph-wide metrics key reaches a colour layer the same way whether the
/// file or Kernest wrote it, so saving keeps the file's data.
#[test]
fn a_glyph_wide_metrics_key_with_a_colour_layer_saves_in_place() {
    use kernest_core::color::{add_color_layer, set_palettes, Color};
    let font = set_palettes(&sample_font(), vec![vec![Color::BLACK]]).unwrap();
    let (font, _) = add_color_layer(&font, "H", "m01").unwrap();
    let text = glyphs_source(&font)
        .replace("glyphname = H;\n", "glyphname = H;\nmetricLeft = \"=O\";\n")
        .replace(
            ".formatVersion = 3;\n",
            ".formatVersion = 3;\nuserData = {\ncom.example.tool = \"keep me\";\n};\n",
        );
    let (_dir, _path, kept, mut font) = open(&text);
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    h.layers[0].width += 25.0;
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("keep me"));
}

#[test]
fn parameters_choose_what_the_file_keeps() {
    let text = file();
    let (_dir, _path, kept, mut font) = open(&text);
    let set = |font: &mut kernest_core::Font, name: &str, value: &str| {
        font.info
            .custom_parameters
            .push(kernest_core::CustomParameter {
                name: name.into(),
                value: value.into(),
                disabled: false,
            })
    };
    font.glyphs[0].last_change = Some("2026-12-26T00:00:00Z".into());
    font.features = "feature liga {\nsub f i by f_i;\n} liga;\n".into();
    let saved = kept.save(&font).unwrap();
    assert!(saved.text.contains("lastChange = "), "{}", saved.text);
    assert!(saved.text.contains("sub f i by f_i;"));

    set(&mut font, "Write DisplayStrings", "0");
    set(&mut font, "Write lastChange", "0");
    set(&mut font, "Use Line Breaks", "1");
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(!saved.text.contains("DisplayStrings = "));
    assert!(!saved.text.contains("lastChange = "));
    assert!(saved.text.contains("keep me"));
    // The feature's lines are written as lines, not as escapes.
    assert!(!glyphs_source(&font).contains("\\n"));
}

#[test]
fn an_instances_preview_glyphs_are_read() {
    let text = glyphs_source(&sample_font()).replace(
        ".formatVersion = 3;\n",
        ".formatVersion = 3;\ninstances = (\n{\ncustomParameters = (\n{\nname = \"Instance Preview\";\nvalue = (\nH,\nO\n);\n}\n);\nname = Display;\n}\n);\n",
    );
    let (_dir, path, _kept, _font) = open(&text);
    let font = import(&path).unwrap().font;
    let params = &font.instances[0].custom_parameters;
    assert_eq!(params[0].name, "Instance Preview");
}
