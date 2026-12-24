//! Glyphs format 4 files and packages (SMO-464).

use std::collections::BTreeMap;
use std::path::PathBuf;

use kernest_core::structure::{self, set_glyphs_version};
use kernest_core::{sample::sample_font, Font, Instance, KernPair};
use kernest_import::{glyphs_source_as, import, losses, write_glyphs_package, InPlace};

/// A v3 instance may name its style in a property too, which format 4 keeps as
/// its only name.
#[test]
fn a_renamed_instance_keeps_its_new_name_in_version_4() {
    let mut font = rich();
    font.instances[0]
        .custom_parameters
        .push(kernest_core::CustomParameter {
            name: "styleNames".into(),
            value: "Medium".into(),
            disabled: false,
        });
    font.instances[0].name_properties = vec!["styleNames".into()];
    font.instances[0].name = "Heavy".into();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("A.glyphs");
    std::fs::write(&path, glyphs_source_as(&font, 4).unwrap()).unwrap();
    let back = import(&path).unwrap().font;
    assert_eq!(back.instances[0].name, "Heavy");
}

#[test]
fn style_names_in_other_languages_survive_version_4() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("A.glyphs");
    let text = glyphs_source_as(&rich(), 4).unwrap();
    let one = "language = dflt;\nvalue = Medium;\n";
    assert!(text.contains(one), "{text}");
    let two = "language = ZHS;\nvalue = \"Zhong\";\n},\n{\nlanguage = dflt;\nvalue = Medium;\n";
    std::fs::write(&path, text.replace(one, two)).unwrap();

    let mut font = import(&path).unwrap().font;
    let source = InPlace::open(&path, &font).unwrap();
    font.instances[0].name = "Heavy".into();
    let saved = source.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("Zhong"), "{}", saved.text);
    std::fs::write(&path, &saved.text).unwrap();
    assert_eq!(import(&path).unwrap().font.instances[0].name, "Heavy");
}

/// The sample font with a second master, kerning and an instance.
fn rich() -> Font {
    let (mut f, bold) = structure::add_master(
        &sample_font(),
        "m01",
        "Bold",
        &BTreeMap::from([("wght".into(), 700.0)]),
    )
    .unwrap();
    for n in ["O", "o"] {
        let g = f.glyph_mut(n).unwrap();
        g.left_group = Some("round".into());
        g.right_group = Some("round".into());
    }
    f.kerning.insert(
        bold,
        vec![KernPair {
            left: "T".into(),
            right: "@round".into(),
            value: -90.0,
        }],
    );
    f.instances.push(Instance {
        name_properties: Vec::new(),
        autohint: true,
        processing: Default::default(),
        feature_parameters: Vec::new(),
        names: Default::default(),
        name: "Medium".into(),
        location: BTreeMap::from([("wght".into(), 550.0)]),
        export: true,
        weight_class: None,
        width_class: None,
        style_link: None,
        rename_glyphs: Vec::new(),
        remove_glyphs: Vec::new(),
        disabled_masters: Vec::new(),
        family_name: None,
        localized_family_names: Default::default(),
        custom_parameters: Vec::new(),
    });
    f
}

fn read(text: &str) -> (tempfile::TempDir, PathBuf, Font) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Test.glyphs");
    std::fs::write(&path, text).unwrap();
    let font = import(&path).unwrap().font;
    (dir, path, font)
}

/// A format 4 file as another app would leave it, with data Kernest doesn't edit.
fn file() -> String {
    glyphs_source_as(&rich(), 4)
        .unwrap()
        .replace(
            ".formatVersion = 4;\n",
            ".formatVersion = 4;\nkerningContext = {\n};\nuserData = {\ncom.example.tool = \"keep me\";\nflag = :true;\n};\n",
        )
        .replace(
            "glyphname = H;\n",
            "glyphname = H;\nkeepAlternatesTogether = :true;\n",
        )
}

fn lines_changed(a: &str, b: &str) -> usize {
    assert_eq!(
        a.lines().count(),
        b.lines().count(),
        "lines added or removed"
    );
    a.lines().zip(b.lines()).filter(|(a, b)| a != b).count()
}

#[test]
fn a_font_written_as_version_4_reads_back_the_same() {
    let text = glyphs_source_as(&rich(), 4).unwrap();
    assert!(text.contains(".formatVersion = 4;"));
    // Version 4 keeps the family and instance names in properties.
    assert!(!text.contains("familyName = "), "{text}");
    assert!(text.contains("familyNames") && text.contains("styleNames"));

    let (_a, _, four) = read(&text);
    let (_b, _, three) = read(&glyphs_source_as(&rich(), 3).unwrap());
    assert_eq!(four.info.glyphs_version, Some(4));
    let mut plain = four.clone();
    plain.info.glyphs_version = None;
    assert_eq!(
        serde_json::to_value(&plain).unwrap(),
        serde_json::to_value(&three).unwrap()
    );
    assert_eq!(losses(None, &four).unwrap(), Vec::<String>::new());
}

#[test]
fn the_names_colours_and_nodes_of_version_4_are_read() {
    let text = glyphs_source_as(&rich(), 4)
        .unwrap()
        // Another language first: the default one is the name.
        .replace(
            "key = familyNames;\nvalues = (\n",
            "key = familyNames;\nvalues = (\n{\nlanguage = DEU;\nvalue = Muster;\n},\n",
        )
        .replace("glyphname = H;\n", "glyphname = H;\ncolor = (1,0.5,0,1);\n")
        // A locked, smooth curve point.
        .replace(",cs)", ",csX)");
    let (_dir, _, font) = read(&text);
    assert_eq!(font.info.family_name, rich().info.family_name);
    let names = |f: &Font| {
        f.instances
            .iter()
            .map(|i| i.name.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(&font), names(&rich()));
    let label = serde_json::to_value(font.glyph("H").unwrap().color_label).unwrap();
    assert!(
        label.to_string().contains("255") && label.to_string().contains("128"),
        "{label}"
    );
}

#[test]
fn saving_an_unchanged_version_4_file_leaves_it_as_it_was() {
    let text = file();
    let (_dir, path, font) = read(&text);
    let kept = InPlace::new(text.clone(), &font).expect("a Glyphs 4 file");
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert_eq!(saved.text, text);
    assert!(kept.unchanged_on_disk(&path));
}

#[test]
fn an_edit_to_a_version_4_file_changes_only_what_it_touched() {
    let text = file();
    let (_dir, path, mut font) = read(&text);
    let mut kept = InPlace::new(text.clone(), &font).unwrap();
    let h = font.glyphs.iter_mut().find(|g| g.name == "H").unwrap();
    h.layers[0].width += 25.0;
    let width = h.layers[0].width;

    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    assert_eq!(lines_changed(&text, &saved.text), 1, "only the width line");
    kept.saved(saved.text.clone(), &font);
    std::fs::write(&path, &saved.text).unwrap();
    let back = import(&path).unwrap().font;
    assert_eq!(back.glyph("H").unwrap().layers[0].width, width);

    // A renamed instance keeps its place and takes the new style name.
    font.instances[0].name = "Hairline".into();
    let saved = kept.save(&font).unwrap();
    assert!(saved.text.contains("Hairline"));
    std::fs::write(&path, &saved.text).unwrap();
    let back = import(&path).unwrap().font;
    assert_eq!(back.instances[0].name, "Hairline");
    assert_eq!(back.instances.len(), font.instances.len());
    assert!(saved.text.contains("keep me"));
}

#[test]
fn switching_between_3_and_4_keeps_the_other_data() {
    let three = glyphs_source_as(&rich(), 3).unwrap().replace(
        "glyphname = H;\n",
        "glyphname = H;\nfromAPlugin = 7;\nuserData = {\nmyKey = 7;\n};\n",
    );
    let (_dir, path, font) = read(&three);
    let mut kept = InPlace::new(three, &font).unwrap();
    let font = set_glyphs_version(&font, 4).unwrap();
    let saved = kept.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    for data in [".formatVersion = 4;", "fromAPlugin = 7", "myKey = 7"] {
        assert!(saved.text.contains(data), "{data} is missing");
    }
    kept.saved(saved.text.clone(), &font);
    std::fs::write(&path, &saved.text).unwrap();
    assert_eq!(import(&path).unwrap().font.info.glyphs_version, Some(4));

    let font = set_glyphs_version(&font, 3).unwrap();
    let back = kept.save(&font).unwrap();
    assert_eq!(back.warning, None);
    for data in [
        ".formatVersion = 3;",
        "familyName = ",
        "fromAPlugin = 7",
        "myKey = 7",
    ] {
        assert!(back.text.contains(data), "{data} is missing");
    }
}

#[test]
fn going_back_to_version_3_says_what_it_cannot_keep() {
    let text = file().replace("glyphname = H;\n", "glyphname = H;\ngroup = Caps;\n");
    let (_dir, _, font) = read(&text);
    let kept = InPlace::new(text, &font).unwrap();
    let saved = kept.save(&set_glyphs_version(&font, 3).unwrap()).unwrap();
    assert_eq!(
        saved.warning.as_deref(),
        Some("Glyphs 3 doesn't keep these parts of the file: kerning contexts; glyph groups.")
    );
}

#[test]
fn a_file_kernest_only_partly_reads_is_never_saved_over() {
    let text = glyphs_source_as(&rich(), 4)
        .unwrap()
        .replace("shapes = (\n", "shapes = (\n{\ngroupId = outer;\n},\n");
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Test.glyphs");
    std::fs::write(&path, &text).unwrap();
    let imported = import(&path).unwrap();
    assert!(
        imported
            .warnings
            .iter()
            .any(|w| w.contains("shape groups and image shapes")),
        "{:?}",
        imported.warnings
    );
    assert!(InPlace::new(text, &imported.font).is_none());
}

#[test]
fn a_package_moves_between_3_and_4() {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Test.glyphspackage");
    std::fs::create_dir_all(pkg.join("glyphs")).unwrap();
    let text = glyphs_source_as(&rich(), 3).unwrap();
    let (head, rest) = text.split_once("glyphs = (\n").unwrap();
    let (glyphs, tail) = rest.rsplit_once("\n);\n").unwrap();
    std::fs::write(pkg.join("fontinfo.plist"), format!("{head}{tail}")).unwrap();
    let mut rest = glyphs;
    let mut i = 0;
    while let Some(start) = rest.find('{') {
        let end = start + closing(&rest[start..]);
        let body = format!("{}\n", &rest[start..end]);
        std::fs::write(pkg.join("glyphs").join(format!("g{i:03}.glyph")), body).unwrap();
        rest = &rest[end..];
        i += 1;
    }

    let font = import(&pkg).unwrap().font;
    let mut kept = InPlace::open(&pkg, &font).expect("a Glyphs 3 package");
    let save = |kept: &mut InPlace, font: &Font| {
        let saved = kept.save(font).unwrap();
        assert_eq!(saved.warning, None);
        kept.write_package(&pkg, &saved.text, font).unwrap();
        kept.saved(saved.text, font);
        assert!(kept.unchanged_on_disk(&pkg));
    };
    let four = set_glyphs_version(&font, 4).unwrap();
    save(&mut kept, &four);
    assert!(pkg.join("kerning.plist").is_file());
    assert!(pkg.join("features/_Prefix.fea").is_file());
    let back = import(&pkg).unwrap().font;
    assert_eq!(back.info.glyphs_version, Some(4));
    assert_eq!(back.kerning, font.kerning);
    assert_eq!(back.features, font.features);

    save(&mut kept, &font);
    assert!(!pkg.join("kerning.plist").exists());
    assert!(!pkg.join("features/_Prefix.fea").exists());
    let fontinfo = std::fs::read_to_string(pkg.join("fontinfo.plist")).unwrap();
    assert!(!fontinfo.contains("file = "), "{fontinfo}");
    let back = import(&pkg).unwrap().font;
    assert_eq!(back.info.glyphs_version, None);
    assert_eq!(back.kerning, font.kerning);
    assert_eq!(back.features, font.features);
}

/// Where the first `{...}` of `text` ends.
fn closing(text: &str) -> usize {
    let mut depth = 0;
    for (i, c) in text.char_indices() {
        match c {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return i + 1;
                }
            }
            _ => {}
        }
    }
    panic!("unclosed: {text}")
}

#[test]
fn a_version_4_package_keeps_its_own_files() {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Test.glyphspackage");
    std::fs::create_dir_all(pkg.join("glyphs")).unwrap();
    std::fs::create_dir_all(pkg.join("features")).unwrap();
    let text = glyphs_source_as(&rich(), 4).unwrap();
    let (head, rest) = text.split_once("glyphs = (\n").unwrap();
    let (glyphs, tail) = rest.rsplit_once("\n);\n").unwrap();
    // The kerning and each feature's code move out of fontinfo.plist.
    let mut fontinfo = format!("{head}{tail}");
    let kerning_at = fontinfo.find("kerningLTR = ").expect("the sample kerns");
    let end = kerning_at + closing(&fontinfo[kerning_at..]) + ";\n".len();
    let kerning = format!("{{\n{}}}\n", &fontinfo[kerning_at..end]);
    fontinfo.replace_range(kerning_at..end, "");
    std::fs::write(pkg.join("kerning.plist"), &kerning).unwrap();
    // As does the sample's feature prefix.
    let code_at = fontinfo.find("code = \"").expect("the sample has a prefix");
    let end = code_at + fontinfo[code_at..].find("\";\n").unwrap() + 3;
    let code = fontinfo[code_at + "code = \"".len()..end - 3].replace("\\n", "\n");
    fontinfo.replace_range(code_at..end, "file = _Prefix.fea;\n");
    std::fs::write(pkg.join("features/_Prefix.fea"), code).unwrap();
    std::fs::write(pkg.join("note.md"), "A *note*.").unwrap();
    let mut rest = glyphs;
    let mut i = 0;
    while let Some(start) = rest.find('{') {
        let end = start + closing(&rest[start..]);
        std::fs::write(
            pkg.join("glyphs").join(format!("g{i:03}.glyph")),
            format!("{}\n", &rest[start..end]),
        )
        .unwrap();
        rest = &rest[end..];
        i += 1;
    }
    std::fs::write(pkg.join("fontinfo.plist"), &fontinfo).unwrap();

    let mut font = import(&pkg).unwrap().font;
    assert!(!font.kerning.is_empty());
    let mut kept = InPlace::open(&pkg, &font).expect("a Glyphs 4 package");
    assert!(kept.unchanged_on_disk(&pkg));
    let read = |name: &str| std::fs::read_to_string(pkg.join(name)).unwrap();
    let save = |kept: &mut InPlace, font: &Font| {
        let saved = kept.save(font).unwrap();
        assert_eq!(saved.warning, None);
        kept.write_package(&pkg, &saved.text, font).unwrap();
        kept.saved(saved.text, font);
        assert!(kept.unchanged_on_disk(&pkg));
    };

    save(&mut kept, &font);
    assert_eq!(read("fontinfo.plist"), fontinfo);
    assert_eq!(read("kerning.plist"), kerning);
    assert_eq!(read("note.md"), "A *note*.");

    // Only the kerning file changes for a kerning edit.
    font.kerning.values_mut().next().unwrap()[0].value -= 7.0;
    save(&mut kept, &font);
    assert_eq!(read("fontinfo.plist"), fontinfo);
    assert_ne!(read("kerning.plist"), kerning);
    assert_eq!(import(&pkg).unwrap().font.kerning, font.kerning);

    // New feature code goes in a file, and the next save leaves it there.
    font.features =
        "languagesystem DFLT dflt;\n\nfeature liga {\n    sub H by O;\n} liga;\n".into();
    save(&mut kept, &font);
    assert_eq!(read("features/liga.fea").trim(), "sub H by O;");
    let after = read("fontinfo.plist");
    assert!(
        after.contains("file = liga.fea") || after.contains("file = \"liga.fea\""),
        "{after}"
    );
    assert!(!after.contains("sub H by O"), "{after}");
    save(&mut kept, &font);
    assert_eq!(read("fontinfo.plist"), after);
    assert!(import(&pkg).unwrap().font.features.contains("sub H by O"));
}

/// Writes `font` as a format 4 package at `dir`, edits it in Kernest and saves it.
fn resave(dir: &std::path::Path, edit: impl FnOnce(&mut Font)) {
    let mut font = import(dir).unwrap().font;
    let mut kept = InPlace::open(dir, &font).expect("a Glyphs 4 package");
    edit(&mut font);
    let saved = kept.save(&font).unwrap();
    kept.write_package(dir, &saved.text, &font).unwrap();
    kept.saved(saved.text, &font);
    // A second save must not undo what the first left alone.
    let saved = kept.save(&font).unwrap();
    kept.write_package(dir, &saved.text, &font).unwrap();
}

#[test]
fn a_package_save_leaves_feature_files_it_does_not_list() {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Test.glyphspackage");
    write_glyphs_package(&pkg, &glyphs_source_as(&rich(), 4).unwrap()).unwrap();
    std::fs::write(pkg.join("features/tables.fea"), "# mine\n").unwrap();
    std::fs::write(pkg.join("features/liga.fea"), "# also mine\n").unwrap();

    resave(&pkg, |f| {
        f.features = "feature liga {\n    sub H by O;\n} liga;\n".into()
    });
    let read = |name: &str| std::fs::read_to_string(pkg.join("features").join(name)).unwrap();
    assert_eq!(read("tables.fea"), "# mine\n");
    // The new feature takes another name.
    assert_eq!(read("liga.fea"), "# also mine\n");
    assert_eq!(read("liga.2.fea").trim(), "sub H by O;");

    // A removed feature takes the file it listed with it, and no other.
    resave(&pkg, |f| f.features.clear());
    assert!(!pkg.join("features/liga.2.fea").exists());
    assert_eq!(read("tables.fea"), "# mine\n");
    assert_eq!(read("liga.fea"), "# also mine\n");
}

#[test]
fn a_package_save_never_writes_outside_the_package() {
    let dir = tempfile::tempdir().unwrap();
    for bad in [
        "../../escaped.fea",
        "..\\\\..\\\\escaped.fea",
        "C:escaped.fea",
        "../note.md",
    ] {
        let pkg = dir.path().join("in").join("Test.glyphspackage");
        write_glyphs_package(&pkg, &glyphs_source_as(&rich(), 4).unwrap()).unwrap();
        let info = pkg.join("fontinfo.plist");
        let text = std::fs::read_to_string(&info).unwrap();
        let at = text.find("file = ").expect("a code file");
        let end = at + text[at..].find(';').unwrap();
        let text = format!("{}file = \"{bad}\"{}", &text[..at], &text[end..]);
        std::fs::write(&info, text).unwrap();

        resave(&pkg, |f| f.glyphs[1].layers[0].width += 1.0);
        for outside in [
            dir.path().join("escaped.fea"),
            dir.path().join("in/escaped.fea"),
        ] {
            assert!(!outside.exists(), "{bad}");
        }
        assert!(!pkg.join("note.md").exists(), "{bad}");
        // The entry got a file name of its own.
        let after = std::fs::read_to_string(&info).unwrap();
        assert!(
            !after.contains("escaped") && !after.contains(".."),
            "{after}"
        );
        std::fs::remove_dir_all(&pkg).unwrap();
    }
}

#[test]
fn removing_the_colour_palettes_of_a_version_4_file_stays_removed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("A.glyphs");
    let text = glyphs_source_as(&rich(), 4).unwrap().replacen(
        ".formatVersion = 4;\n",
        ".formatVersion = 4;\npalettes = (\n{\ncolors = (\n(1,0,0,1)\n);\n}\n);\n",
        1,
    );
    std::fs::write(&path, text).unwrap();
    let mut font = import(&path).unwrap().font;
    assert_eq!(font.palettes.len(), 1);
    let source = InPlace::open(&path, &font).unwrap();
    font.palettes.clear();
    let saved = source.save(&font).unwrap();
    assert_eq!(saved.warning, None);
    std::fs::write(&path, &saved.text).unwrap();
    assert!(
        import(&path).unwrap().font.palettes.is_empty(),
        "{}",
        saved.text
    );
}

#[test]
fn a_broken_version_4_file_is_named_in_the_error() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Broken.glyphs");
    for text in [
        "{\n.formatVersion = 4;\nfontMaster = (\n",
        "{\n.formatVersion = 4;\nunitsPerEm = abc;\n}\n",
    ] {
        std::fs::write(&path, text).unwrap();
        let Err(error) = import(&path) else {
            panic!("a broken file was read");
        };
        assert!(error.contains("Broken.glyphs"), "{error}");
        assert!(!error.contains("kernest-v4"), "{error}");
    }
}

/// Instances with a Chinese style name, at different places in the design space.
fn translated(path: &std::path::Path, places: [f64; 3]) -> Font {
    let axis = serde_json::from_value(serde_json::json!({
        "name": "Weight", "tag": "wght", "min": 300.0, "default": 400.0, "max": 700.0
    }))
    .unwrap();
    let mut font = structure::set_axes(&rich(), vec![axis]).unwrap();
    font.instances = ["Light", "Medium", "Bold"]
        .into_iter()
        .zip(places)
        .map(|(name, wght)| {
            serde_json::from_value(serde_json::json!({
                "name": name, "location": {"wght": wght}, "export": true
            }))
            .unwrap()
        })
        .collect();
    let mut text = glyphs_source_as(&font, 4).unwrap();
    for name in ["Light", "Medium", "Bold"] {
        let one = format!("language = dflt;\nvalue = {name};\n");
        assert!(text.contains(&one), "{text}");
        let two = format!("language = ZHS;\nvalue = \"Z-{name}\";\n}},\n{{\n{one}");
        text = text.replacen(&one, &two, 1);
    }
    std::fs::write(path, text).unwrap();
    import(path).unwrap().font
}

#[test]
fn a_renamed_instance_keeps_its_names_when_another_is_removed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("A.glyphs");
    let mut font = translated(&path, [300.0, 500.0, 700.0]);
    let source = InPlace::open(&path, &font).unwrap();
    font.instances.remove(0);
    font.instances[0].name = "Regular".into();
    let saved = source.save(&font).unwrap();
    assert!(saved.text.contains("Z-Medium"), "{}", saved.text);
    assert!(saved.text.contains("Z-Bold") && !saved.text.contains("Z-Light"));
    assert_eq!(
        saved.names_warning.as_deref(),
        Some("The names in other languages of these instances weren't kept: Light.")
    );
}

#[test]
fn instances_that_differ_only_in_name_do_not_swap_translated_names() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("A.glyphs");
    let mut font = translated(&path, [400.0, 400.0, 700.0]);
    let source = InPlace::open(&path, &font).unwrap();
    font.instances.remove(0);
    font.instances[0].name = "Regular".into();
    let saved = source.save(&font).unwrap();
    // Which of the two became Regular can't be told, so neither's names are used.
    assert!(!saved.text.contains("Z-Light"), "{}", saved.text);
    let warning = saved.names_warning.expect("names were lost");
    assert!(warning.contains("Medium"), "{warning}");
}

#[test]
fn converting_a_package_to_3_and_back_leaves_unlisted_feature_files() {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Test.glyphspackage");
    write_glyphs_package(&pkg, &glyphs_source_as(&rich(), 4).unwrap()).unwrap();
    std::fs::write(pkg.join("features/tables.fea"), "# mine\n").unwrap();
    std::fs::write(pkg.join("features/liga.fea"), "# also mine\n").unwrap();
    let read = |name: &str| std::fs::read_to_string(pkg.join("features").join(name)).unwrap();

    resave(&pkg, |f| *f = set_glyphs_version(f, 3).unwrap());
    assert!(!pkg.join("kerning.plist").exists());
    assert!(!pkg.join("features/_Prefix.fea").exists());
    assert_eq!(read("tables.fea"), "# mine\n");
    assert_eq!(read("liga.fea"), "# also mine\n");

    resave(&pkg, |f| {
        *f = set_glyphs_version(f, 4).unwrap();
        f.features = "feature liga {\n    sub H by O;\n} liga;\n".into();
    });
    assert_eq!(read("liga.fea"), "# also mine\n");
    assert_eq!(read("liga.2.fea").trim(), "sub H by O;");
}

#[test]
fn a_feature_file_named_in_another_case_is_kept() {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Test.glyphspackage");
    write_glyphs_package(&pkg, &glyphs_source_as(&rich(), 4).unwrap()).unwrap();
    std::fs::rename(
        pkg.join("features/_Prefix.fea"),
        pkg.join("features/_PREFIX.fea"),
    )
    .unwrap();
    let before = std::fs::read_to_string(pkg.join("features/_PREFIX.fea")).unwrap();
    resave(&pkg, |f| f.glyphs[1].layers[0].width += 1.0);
    let after = std::fs::read_to_string(pkg.join("features/_PREFIX.fea")).unwrap();
    assert_eq!(after, before);
    assert!(!import(&pkg).unwrap().font.features.is_empty());
}

#[test]
fn renaming_an_instance_named_in_english_says_nothing_about_other_languages() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("A.glyphs");
    let text = glyphs_source_as(&rich(), 4).unwrap().replace(
        "language = dflt;\nvalue = Medium;\n",
        "language = DEU;\nvalue = Mittel;\n},\n{\nlanguage = ENG;\nvalue = Medium;\n",
    );
    std::fs::write(&path, text).unwrap();
    let mut font = import(&path).unwrap().font;
    let source = InPlace::open(&path, &font).unwrap();
    font.instances[0].name = "Heavy".into();
    let saved = source.save(&font).unwrap();
    assert_eq!(saved.names_warning, None);
    assert!(saved.text.contains("Mittel"), "{}", saved.text);
}

/// `rich`, as format 4, with a layer of H placed by `coordinates`.
fn with_coordinates(coordinates: &str) -> String {
    let axis = serde_json::from_value(serde_json::json!({
        "name": "Weight", "tag": "wght", "min": 400.0, "default": 400.0, "max": 700.0
    }))
    .unwrap();
    let mut font = structure::set_axes(&rich(), vec![axis]).unwrap();
    let h = font.glyph_mut("H").unwrap();
    let mut brace = h.layers[0].clone();
    brace.id = Some("m01~1".into());
    brace.location = Some(BTreeMap::from([("wght".into(), 550.0)]));
    brace.width = 555.0;
    h.layers.push(brace);
    let text = glyphs_source_as(&font, 4).unwrap();
    let written = "coordinates = (\n550\n);";
    assert!(text.contains(written), "{text}");
    text.replace(written, &format!("coordinates = (\n{coordinates}\n);"))
}

/// Format 4 writes `-` for an axis left at its default.
#[test]
fn a_layer_at_an_axis_default_opens() {
    let (_dir, _, font) = read(&with_coordinates("\"-\""));
    // The default is the first master, which already has a drawing there.
    assert_eq!(font.glyph("H").unwrap().brace_layers().count(), 0);
}

/// A smart glyph's layers give its own axes after the font's. With the font's all
/// at their default, the layer belongs to its master and is no intermediate one.
#[test]
fn a_smart_glyph_layer_at_the_axis_defaults_opens() {
    let text = with_coordinates("\"-\",\n100").replace(
        "glyphname = H;\n",
        "axes = (\n{\nname = height;\n}\n);\nglyphname = H;\n",
    );
    let (_dir, path, font) = read(&text);
    let h = font.glyph("H").unwrap();
    assert_eq!(h.brace_layers().count(), 0);
    // Smart glyphs of format 4 aren't kept whole, so the file is left alone.
    assert!(InPlace::open(&path, &font).is_none());
}
