use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use kernest_core::sample::sample_font;
use kernest_core::{
    geometry, layers, structure, Axis, AxisRange, AxisValue, Font, Instance, KernPair, NodeKind,
    Shape, VariableAxisSubset, VariableFontSetting,
};
use kernest_import::import;

/// The sample font with a Bold master, kerning groups and an instance.
fn two_masters() -> Font {
    let wght = Axis {
        name: "Weight".into(),
        tag: "wght".into(),
        min: 400.0,
        default: 400.0,
        max: 700.0,
        hidden: false,
        map: Vec::new(),
        labels: Vec::new(),
    };
    let f = structure::set_axes(&sample_font(), vec![wght]).unwrap();
    let (mut f, bold) =
        structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
            .unwrap();
    f.glyph_mut("H").unwrap().layer_mut(&bold).unwrap().width += 100.0;
    for n in ["O", "o"] {
        let g = f.glyph_mut(n).unwrap();
        g.left_group = Some("round".into());
        g.right_group = Some("round".into());
    }
    f.glyph_mut("A").unwrap().export = false;
    f.kerning.insert(
        bold.clone(),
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
    // A brace layer for H and an alternate for o.
    let (mut f, brace) =
        layers::add_brace_layer(&f, "H", "m01", &BTreeMap::from([("wght".into(), 550.0)])).unwrap();
    f.glyph_mut("H").unwrap().layer_mut(&brace).unwrap().width += 20.0;
    let ranges = [AxisRange {
        tag: "wght".into(),
        min: Some(600.0),
        max: None,
    }];
    let (mut f, _) = layers::add_bracket_layers(&f, "o", "m02", &ranges).unwrap();
    for l in f
        .glyph_mut("o")
        .unwrap()
        .layers
        .iter_mut()
        .filter(|l| !l.bracket.is_empty())
    {
        l.width += 50.0;
    }
    f
}

#[test]
fn designspace_round_trip() {
    let src = two_masters();
    let dir = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, dir.path()).unwrap();
    let imp = import(&ds).unwrap();
    let f = &imp.font;
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);

    assert_eq!(f.info.family_name, src.info.family_name);
    assert_eq!(f.axes, src.axes);
    assert_eq!(f.masters.len(), 2);
    for (a, b) in f.masters.iter().zip(&src.masters) {
        assert_eq!((&a.id, &a.name, &a.location), (&b.id, &b.name, &b.location));
        assert_eq!(a.metrics, b.metrics);
    }
    assert_eq!(f.instances, src.instances);
    assert_eq!(f.features, src.features);

    // The exporter adds a .notdef; everything else comes back in the same order.
    assert_eq!(f.glyphs[0].name, ".notdef");
    let names: Vec<&str> = f.glyphs[1..].iter().map(|g| g.name.as_str()).collect();
    let expected: Vec<&str> = src.glyphs.iter().map(|g| g.name.as_str()).collect();
    assert_eq!(names, expected);
    for g in &src.glyphs {
        let got = f.glyph(&g.name).unwrap();
        assert_eq!(got.unicodes, g.unicodes, "{}", g.name);
        assert_eq!(got.layers, g.layers, "{}", g.name);
        assert_eq!(got.export, g.export, "{}", g.name);
        assert_eq!(
            (&got.left_group, &got.right_group),
            (&g.left_group, &g.right_group),
            "{}",
            g.name
        );
    }
    let mut want = src.kerning.clone();
    for v in want.values_mut() {
        v.sort_by(|a, b| (&a.left, &a.right).cmp(&(&b.left, &b.right)));
    }
    assert_eq!(f.kerning, want);
}

/// A Glyphs 3 source with one font family and instances in two more families: the
/// `familyNames` property (with a German name) and the `familyName` parameter. Two
/// instances share the name "Bold".
fn multi_family_glyphs() -> String {
    let inst = |name: &str, w: f64, extra: &str| {
        format!("{{\naxesValues = (\n{w}\n);\n{extra}name = {name};\n}}")
    };
    format!(
        "{{\n.appVersion = \"3260\";\n.formatVersion = 3;\naxes = (\n{{\nname = Weight;\ntag = wght;\n}}\n);\nfamilyName = Fam;\nfontMaster = (\n{{\naxesValues = (\n400\n);\nid = m01;\nname = Regular;\n}},\n{{\naxesValues = (\n700\n);\nid = m02;\nname = Bold;\n}}\n);\nunitsPerEm = 1000;\nglyphs = (\n{{\nglyphname = A;\nlayers = (\n{{\nlayerId = m01;\nwidth = 500;\n}},\n{{\nlayerId = m02;\nwidth = 600;\n}}\n);\n}}\n);\ninstances = (\n{},\n{},\n{},\n{}\n);\n}}",
        inst("Regular", 400.0, ""),
        inst("Bold", 700.0, ""),
        inst(
            "Bold",
            700.0,
            "properties = (\n{\nkey = familyNames;\nvalues = (\n{\nlanguage = dflt;\nvalue = \"Fam Deca\";\n},\n{\nlanguage = DEU;\nvalue = \"Fam Zehn\";\n}\n);\n}\n);\n",
        ),
        inst(
            "Light",
            400.0,
            "customParameters = (\n{\nname = familyName;\nvalue = \"Fam Text\";\n}\n);\n",
        ),
    )
}

#[test]
fn glyphs_instance_family_names() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Multi.glyphs");
    fs::write(&path, multi_family_glyphs()).unwrap();
    let f = import(&path).unwrap().font;
    let fams: Vec<(Option<&str>, &str)> = f
        .instances
        .iter()
        .map(|i| (i.family_name.as_deref(), i.name.as_str()))
        .collect();
    assert_eq!(
        fams,
        vec![
            (None, "Regular"),
            (None, "Bold"),
            (Some("Fam Deca"), "Bold"),
            (Some("Fam Text"), "Light"),
        ]
    );
    assert_eq!(
        f.instances[2].localized_family_names,
        BTreeMap::from([("DEU".to_string(), "Fam Zehn".to_string())])
    );

    // Saved as .glyphs and opened again, the names are kept.
    let out = dir.path().join("Again.glyphs");
    kernest_import::write_glyphs(&f, &out).unwrap();
    let again = import(&out).unwrap().font;
    assert_eq!(again.instances, f.instances);
}

/// SMO-26: naming parameters on a Glyphs 3 instance (properties), a Glyphs 2-style
/// instance (custom parameters) and a variable instance.
#[test]
fn glyphs_instance_naming_parameters() {
    let inst = |name: &str, w: f64, extra: &str| {
        format!("{{\naxesValues = (\n{w}\n);\n{extra}name = {name};\n}}")
    };
    let localized = |key: &str, v: &str| {
        format!("{{\nkey = {key};\nvalues = (\n{{\nlanguage = dflt;\nvalue = \"{v}\";\n}}\n);\n}}")
    };
    let g3 = format!(
        "customParameters = (\n{{\nname = fileName;\nvalue = \"Fam-Heavy\";\n}},\n{{\nname = \"Name Table Entry\";\nvalue = \"0; © 2026 Me\";\n}},\n{{\nname = \"Name Table Entry\";\nvalue = \"9 1; Mac Designer\";\n}},\n{{\nname = \"Name Table Entry\";\nvalue = \"6; not allowed\";\n}}\n);\nproperties = (\n{},\n{{\nkey = postscriptFontName;\nvalue = \"FamPS-Heavy\";\n}},\n{},\n{}\n);\n",
        localized("compatibleFullNames", "Fam Compat Heavy"),
        localized("postscriptFullNames", "Fam Full Heavy"),
        localized("styleMapFamilyNames", "Fam Heavy"),
    );
    let g2 = "customParameters = (\n{\nname = postscriptFontName;\nvalue = \"FamPS-Light\";\n},\n{\nname = postscriptFullName;\nvalue = \"Fam Full Light\";\n},\n{\nname = compatibleFullName;\nvalue = \"Fam Compat Light\";\n},\n{\nname = styleMapFamilyName;\nvalue = \"Fam Light\";\n}\n);\n";
    let variable = format!(
        "{{\ncustomParameters = (\n{{\nname = fileName;\nvalue = \"FamVar\";\n}},\n{{\nname = \"Name Table Entry\";\nvalue = \"0; VF ©\";\n}}\n);\nname = Variable;\nproperties = (\n{}\n);\ntype = variable;\n}}",
        localized("familyNames", "Fam Variable"),
    );
    let src = format!(
        "{{\n.appVersion = \"3260\";\n.formatVersion = 3;\naxes = (\n{{\nname = Weight;\ntag = wght;\n}}\n);\nfamilyName = Fam;\nfontMaster = (\n{{\naxesValues = (\n400\n);\nid = m01;\nname = Regular;\n}},\n{{\naxesValues = (\n700\n);\nid = m02;\nname = Bold;\n}}\n);\nunitsPerEm = 1000;\nglyphs = (\n{{\nglyphname = A;\nlayers = (\n{{\nlayerId = m01;\nwidth = 500;\n}},\n{{\nlayerId = m02;\nwidth = 600;\n}}\n);\n}}\n);\ninstances = (\n{},\n{},\n{}\n);\n}}",
        inst("Heavy", 700.0, &g3),
        inst("Light", 400.0, g2),
        variable,
    );
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Names.glyphs");
    fs::write(&path, src).unwrap();
    let imported = import(&path).unwrap();
    let f = imported.font;
    let heavy = &f.instances[0].names;
    assert_eq!(heavy.postscript_font_name.as_deref(), Some("FamPS-Heavy"));
    assert_eq!(heavy.full_name.as_deref(), Some("Fam Full Heavy"));
    assert_eq!(
        heavy.compatible_full_name.as_deref(),
        Some("Fam Compat Heavy")
    );
    assert_eq!(heavy.style_map_family_name.as_deref(), Some("Fam Heavy"));
    assert_eq!(heavy.file_name.as_deref(), Some("Fam-Heavy"));
    let records: Vec<String> = heavy.records.iter().map(|r| r.to_glyphs()).collect();
    assert_eq!(records, ["0; © 2026 Me", "9 1; Mac Designer"]);
    // Name ID 6 can't be set by an entry; the import says so.
    assert!(
        imported
            .warnings
            .iter()
            .any(|w| w.contains("Name Table Entry") && w.contains("Name ID 6")),
        "{:?}",
        imported.warnings
    );
    let light = &f.instances[1].names;
    assert_eq!(light.postscript_font_name.as_deref(), Some("FamPS-Light"));
    assert_eq!(light.full_name.as_deref(), Some("Fam Full Light"));
    assert_eq!(
        light.compatible_full_name.as_deref(),
        Some("Fam Compat Light")
    );
    assert_eq!(light.style_map_family_name.as_deref(), Some("Fam Light"));
    let vf = &f.variable_fonts[0];
    assert_eq!(vf.file_name, "FamVar");
    assert_eq!(vf.family_name.as_deref(), Some("Fam Variable"));
    assert_eq!(vf.name_records[0].to_glyphs(), "0; VF ©");

    // Saved as .glyphs and opened again, everything is kept.
    let out = dir.path().join("Again.glyphs");
    kernest_import::write_glyphs(&f, &out).unwrap();
    let again = import(&out).unwrap().font;
    assert_eq!(again.instances, f.instances);
    assert_eq!(again.variable_fonts, f.variable_fonts);
}

/// Glyphs 2 names the variable font with font parameters.
#[test]
fn glyphs2_variable_font_parameters() {
    let src = "{\n.appVersion = \"1342\";\nfamilyName = Fam;\ncustomParameters = (\n{\nname = \"Variable Font Family Name\";\nvalue = \"Fam VF\";\n},\n{\nname = \"Variable Font File Name\";\nvalue = \"FamVF-Roman\";\n}\n);\nfontMaster = (\n{\nid = m01;\nweightValue = 400;\n}\n);\nunitsPerEm = 1000;\nglyphs = (\n{\nglyphname = A;\nlayers = (\n{\nlayerId = m01;\nwidth = 500;\n}\n);\n}\n);\n}";
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("G2.glyphs");
    fs::write(&path, src).unwrap();
    let f = import(&path).unwrap().font;
    assert_eq!(f.variable_fonts.len(), 1);
    assert_eq!(f.variable_fonts[0].family_name.as_deref(), Some("Fam VF"));
    assert_eq!(f.variable_fonts[0].file_name, "FamVF-Roman");
    assert!(f
        .info
        .custom_parameters
        .iter()
        .all(|p| !p.name.starts_with("Variable Font")));
}

/// The audit's two-master test font (SMO-17): rectangles whose stems are 100 units
/// wide in Regular and 200 in Bold.
fn square_glyphs() -> String {
    let glyph = |name: &str, unicode: u32| {
        format!(
            "{{glyphname = \"{name}\";unicode = {unicode};layers = ({{layerId = m1;shapes = ({{closed = 1;nodes = ((50,0,l),(150,0,l),(150,700,l),(50,700,l));}});width = 500;}},{{layerId = m2;shapes = ({{closed = 1;nodes = ((50,0,l),(250,0,l),(250,700,l),(50,700,l));}});width = 600;}});}}"
        )
    };
    let glyphs: Vec<String> = [("A", 65), ("B", 66), ("a", 97), ("b", 98)]
        .iter()
        .map(|(n, u)| glyph(n, *u))
        .collect();
    format!(
        "{{\n.formatVersion = 3;\nfamilyName = \"Square Test\";\nunitsPerEm = 1000;\naxes = ({{name = Weight;tag = wght;}});\nfontMaster = ({{id = m1;name = Regular;axesValues = (400);metricValues = ({{pos = 700;}},{{pos = 500;}},{{}},{{pos = 0;}},{{pos = -200;}});}},{{id = m2;name = Bold;axesValues = (700);metricValues = ({{pos = 700;}},{{pos = 500;}},{{}},{{pos = 0;}},{{pos = -200;}});}});\nmetrics = ({{type = ascender;}},{{type = \"cap height\";}},{{type = \"x-height\";}},{{type = baseline;}},{{type = descender;}});\nglyphs = ({});\n}}",
        glyphs.join(",")
    )
}

#[test]
fn hinted_variable_font_has_no_empty_cvar() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Square.glyphs");
    fs::write(&path, square_glyphs()).unwrap();
    let f = import(&path).unwrap().font;
    let out = dir.path().join("out");
    let mut opts = kernest_export::ExportOptions::ttf(true, false, &out);
    opts.autohint = true;
    let r = kernest_export::export(&f, &opts).unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    // The autohinter's variation with no deltas was dropped, and said so.
    assert!(
        r.warnings
            .iter()
            .any(|w| w.contains("cvar: dropped 1 empty variation")),
        "{:?}",
        r.warnings
    );
    let vf = fs::read(&r.files[0].path).unwrap();
    // The table tags in the font's table directory.
    let tags: Vec<&[u8]> = (0..usize::from(u16::from_be_bytes([vf[4], vf[5]])))
        .map(|i| &vf[12 + 16 * i..16 + 16 * i])
        .collect();
    for t in [b"fpgm", b"prep", b"cvt "] {
        assert!(tags.contains(&&t[..]), "still hinted: {t:?}");
    }
    // Whatever cvar is left decodes in full.
    let (_, repair) = kernest_export::cvar::repair(&vf).unwrap();
    assert_eq!(repair, kernest_export::cvar::Repair::Unchanged);
}

/// A variable font whose axis minimum equals its default (wght 400–700, default 400)
/// imports as two masters, not a third "Weight min" on top of the default.
#[test]
fn compiled_variable_font_skips_extreme_at_default() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Square.glyphs");
    fs::write(&path, square_glyphs()).unwrap();
    let f = import(&path).unwrap().font;
    let out = dir.path().join("out");
    let r =
        kernest_export::export(&f, &kernest_export::ExportOptions::ttf(true, false, &out)).unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    let imp = import(Path::new(&r.files[0].path)).unwrap();
    let names: Vec<&str> = imp.font.masters.iter().map(|m| m.name.as_str()).collect();
    assert_eq!(names, ["Default", "Weight max"]);
    let locs: Vec<_> = imp.font.masters.iter().map(|m| &m.location).collect();
    assert_ne!(locs[0], locs[1]);
    assert!(
        imp.warnings
            .iter()
            .any(|w| w.contains("Kernest drew 2 masters")),
        "{:?}",
        imp.warnings
    );
    // Every glyph has one layer per master.
    assert!(imp.font.glyphs.iter().all(|g| g.layers.len() == 2));
}

#[test]
fn glyphs_disable_masters_round_trip() {
    let mut src = two_masters();
    src.instances[0].disabled_masters = vec!["Bold".into()];
    src.variable_fonts = vec![VariableFontSetting {
        axis_mappings: Default::default(),
        origin: None,
        export_stat: true,
        processing: Default::default(),
        feature_parameters: Vec::new(),
        family_name: None,
        name_records: Vec::new(),
        name: "Light only".into(),
        file_name: "Sample-Light-VF".into(),
        axes: Vec::new(),
        glyphs: Vec::new(),
        rename_glyphs: Vec::new(),
        remove_glyphs: Vec::new(),
        disabled_masters: vec!["Bold".into()],
    }];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Disable.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("name = \"Disable Masters\";"), "{text}");
    let f = import(&path).unwrap().font;
    assert_eq!(f.instances[0].disabled_masters, vec!["Bold".to_string()]);
    assert_eq!(f.variable_fonts.len(), 1);
    assert_eq!(
        f.variable_fonts[0].disabled_masters,
        vec!["Bold".to_string()]
    );
}

#[test]
fn glyphs_variable_setting_axis_mappings_round_trip() {
    let mut src = two_masters();
    let mappings = BTreeMap::from([("wght".to_string(), vec![(1.0, 400.0), (9.0, 700.0)])]);
    src.variable_fonts = vec![VariableFontSetting {
        axis_mappings: mappings.clone(),
        origin: None,
        export_stat: true,
        processing: Default::default(),
        feature_parameters: Vec::new(),
        family_name: None,
        name_records: Vec::new(),
        name: "Mapped".into(),
        file_name: "Sample-Mapped-VF".into(),
        axes: Vec::new(),
        glyphs: Vec::new(),
        rename_glyphs: Vec::new(),
        remove_glyphs: Vec::new(),
        disabled_masters: Vec::new(),
    }];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Mapped.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let f = import(&path).unwrap().font;
    assert_eq!(f.variable_fonts[0].axis_mappings, mappings);
}

/// The creation date (Glyphs `date`) survives a trip through `.glyphs` (SMO-32).
#[test]
fn glyphs_date_round_trip() {
    let mut src = two_masters();
    src.info.date = Some("2026-01-01T09:30:00Z".into());
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Date.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(
        text.contains("date = \"2026-01-01 09:30:00 +0000\";"),
        "{text}"
    );
    let f = import(&path).unwrap().font;
    assert_eq!(f.info.date.as_deref(), Some("2026-01-01T09:30:00Z"));
    // Glyphs' own local time with an offset reads as UTC.
    let text = text.replace("2026-01-01 09:30:00 +0000", "2026-01-01 11:30:00 +0200");
    std::fs::write(&path, text).unwrap();
    let f = import(&path).unwrap().font;
    assert_eq!(f.info.date.as_deref(), Some("2026-01-01T09:30:00Z"));
}

/// Glyphs' "Disable Automatic Alignment" (`alignment = -1`) is a component placed by
/// hand in Kernest, both ways (SMO-86).
#[test]
fn glyphs_component_alignment_round_trip() {
    let mut src = two_masters();
    let l = src.glyph_mut("B").unwrap().layer_mut("m01").unwrap();
    l.shapes = vec![
        kernest_core::Shape::component("A", [1.0, 0.0, 0.0, 1.0, 40.0, 0.0]),
        kernest_core::Shape::Component {
            base: "H".into(),
            transform: [1.0, 0.0, 0.0, 1.0, 300.0, 0.0],
            smart: Default::default(),
            align: false,
            anchor: None,
            locked: false,
        },
    ];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Align.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert_eq!(text.matches("alignment = -1;").count(), 1, "{text}");
    let f = import(&path).unwrap().font;
    let aligns: Vec<bool> = f
        .glyph("B")
        .unwrap()
        .layer("m01")
        .unwrap()
        .shapes
        .iter()
        .filter_map(|s| match s {
            kernest_core::Shape::Component { align, .. } => Some(*align),
            _ => None,
        })
        .collect();
    assert_eq!(aligns, [true, false]);
}

#[test]
fn glyphs_feature_parameters_round_trip() {
    // SMO-23: export-specific feature code on an instance and a variable font.
    let param = |name: &str, value: &str, disabled| kernest_core::CustomParameter {
        name: name.into(),
        value: value.into(),
        disabled,
    };
    let mut src = two_masters();
    src.instances[0].feature_parameters = vec![
        param("Replace Feature", "liga;\nsub f i by f_i.alt;", false),
        param("Remove Features", "dlig, salt", false),
        param("Replace Class", "Figures; one.osf two.osf", true),
    ];
    src.variable_fonts = vec![VariableFontSetting {
        axis_mappings: Default::default(),
        origin: None,
        export_stat: true,
        processing: Default::default(),
        feature_parameters: vec![param("Remove Prefixes", "Lookups", false)],
        family_name: None,
        name_records: Vec::new(),
        name: "Variable".into(),
        file_name: "Sample-VF".into(),
        axes: Vec::new(),
        glyphs: Vec::new(),
        rename_glyphs: Vec::new(),
        remove_glyphs: Vec::new(),
        disabled_masters: Vec::new(),
    }];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Features.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    // Lists are written as arrays, as Glyphs does.
    assert!(
        text.contains("name = \"Remove Features\";\nvalue = (\ndlig,\nsalt\n);"),
        "{text}"
    );
    let f = import(&path).unwrap().font;
    assert_eq!(
        f.instances[0].feature_parameters,
        src.instances[0].feature_parameters
    );
    assert_eq!(
        f.variable_fonts[0].feature_parameters,
        src.variable_fonts[0].feature_parameters
    );
}

#[test]
fn glyphs_processing_parameters_round_trip() {
    // SMO-28: Keep/Decompose Glyphs, Filter, PreFilter and Remove Overlap off on an
    // instance; Decompose Components in Variable Font on a variable font.
    let mut src = two_masters();
    src.instances[0].remove_glyphs = vec!["*.ss01".into()];
    src.instances[0].processing = kernest_core::GlyphProcessing {
        keep_glyphs: vec!["A*".into(), "H".into()],
        decompose_glyphs: vec!["Aacute".into()],
        decompose_components: false,
        pre_filters: vec!["RoundCorner;10".into()],
        filters: vec!["OffsetCurve;5;5".into(), "Transformations;Slant:8".into()],
        keep_overlaps: true,
    };
    src.variable_fonts = vec![VariableFontSetting {
        axis_mappings: Default::default(),
        origin: None,
        export_stat: true,
        feature_parameters: Vec::new(),
        processing: kernest_core::GlyphProcessing {
            decompose_glyphs: vec!["O".into()],
            decompose_components: true,
            ..Default::default()
        },
        family_name: None,
        name_records: Vec::new(),
        name: "Variable".into(),
        file_name: "Sample-VF".into(),
        axes: Vec::new(),
        glyphs: Vec::new(),
        rename_glyphs: Vec::new(),
        remove_glyphs: Vec::new(),
        disabled_masters: Vec::new(),
    }];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Processing.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(
        text.contains("name = \"Remove Overlap\";\nvalue = 0;"),
        "{text}"
    );
    let f = import(&path).unwrap().font;
    assert_eq!(f.instances[0].processing, src.instances[0].processing);
    assert_eq!(f.instances[0].remove_glyphs, src.instances[0].remove_glyphs);
    assert_eq!(
        f.variable_fonts[0].processing,
        src.variable_fonts[0].processing
    );
}

#[test]
fn glyphs_variable_font_parameters_round_trip() {
    // SMO-29: Variable Font Origin (by master id in Glyphs) and Export STAT Table off
    // on a variable font; Elidable STAT Axis Value Name on an instance.
    let mut src = two_masters();
    let bold = src.masters[1].name.clone();
    src.instances[0].names.elidable_stat_axes = vec!["wght".into()];
    src.instances[0].names.style_name_stat_axis = Some("wght".into());
    src.variable_fonts = vec![VariableFontSetting {
        axis_mappings: Default::default(),
        origin: Some(bold.clone()),
        export_stat: false,
        feature_parameters: Vec::new(),
        processing: Default::default(),
        family_name: None,
        name_records: Vec::new(),
        name: "Variable".into(),
        file_name: "Sample-VF".into(),
        axes: Vec::new(),
        glyphs: Vec::new(),
        rename_glyphs: Vec::new(),
        remove_glyphs: Vec::new(),
        disabled_masters: Vec::new(),
    }];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("VariableParams.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(
        text.contains(
            "name = \"Export STAT Table\";
value = 0;"
        ),
        "{text}"
    );
    assert!(
        text.contains(&format!(
            "name = \"Variable Font Origin\";
value = {};",
            src.masters[1].id
        )),
        "{text}"
    );
    let f = import(&path).unwrap().font;
    assert_eq!(f.variable_fonts[0].origin.as_deref(), Some(bold.as_str()));
    assert!(!f.variable_fonts[0].export_stat);
    assert_eq!(f.instances[0].names.elidable_stat_axes, vec!["wght"]);
    assert_eq!(
        f.instances[0].names.style_name_stat_axis.as_deref(),
        Some("wght")
    );
}

#[test]
fn ttfautohint_options_parse_fully() {
    // SMO-30: every option Kernest keeps, in short, attached and long forms; the
    // rest are reported.
    let (h, unsupported) = kernest_import::ttfautohint_options(
        "-l 7 -r48 --hinting-limit=180 -H 60 -a nsn -D cyrl -f latn -x 0 \
         -X \"8-12, 15\" -W -s -p -S -t -n -c -F Foo --reference=x.ttf -I",
    );
    let h = h.unwrap();
    assert_eq!((h.range_min, h.range_max, h.increase_x_height), (7, 48, 0));
    assert_eq!(h.hinting_limit, Some(180));
    assert_eq!(h.fallback_stem_width, Some(60));
    assert_eq!(h.stem_width_mode.as_deref(), Some("nsn"));
    assert_eq!(h.default_script.as_deref(), Some("cyrl"));
    assert_eq!(h.fallback_script.as_deref(), Some("latn"));
    assert_eq!(h.x_height_snapping_exceptions.as_deref(), Some("8-12, 15"));
    assert!(h.windows_compatibility && h.symbol && h.adjust_subglyphs);
    assert!(h.fallback_scaling && h.ttfa_table && h.no_info && h.hint_composites);
    assert_eq!(unsupported, vec!["-F", "--reference"]);
    // The old strong stem letters become a stem width mode; defaults stay unset.
    let (h, _) = kernest_import::ttfautohint_options("-w gD -G 200 -D latn -f none");
    let h = h.unwrap();
    assert_eq!(h.stem_width_mode.as_deref(), Some("sqs"));
    assert_eq!(h.hinting_limit, None);
    assert_eq!((h.default_script, h.fallback_script), (None, None));
}

#[test]
fn glyphs_hinting_parameters_round_trip() {
    // SMO-30: TTFAutohint options, PostScript family blues and stem snaps, the gasp
    // table and Autohint off on an instance survive Save As .glyphs.
    let mut src = two_masters();
    src.info.hinting = Some(kernest_core::Hinting {
        range_min: 9,
        range_max: 45,
        hinting_limit: Some(120),
        fallback_stem_width: Some(70),
        default_script: Some("grek".into()),
        x_height_snapping_exceptions: Some("10-12".into()),
        windows_compatibility: true,
        ..Default::default()
    });
    src.info.ps_hinting = Some(PsHinting {
        blue_fuzz: 0.0,
        family_blues: vec![-10.0, 0.0, 500.0, 510.0],
        family_other_blues: vec![-200.0, -190.0],
        stem_snap_h: vec![40.0],
        stem_snap_v: vec![80.0, 90.0],
        ..Default::default()
    });
    src.info.gasp = vec![
        kernest_core::GaspRange {
            max_ppem: 8,
            flags: 2,
        },
        kernest_core::GaspRange {
            max_ppem: 65535,
            flags: 15,
        },
    ];
    src.instances[0].autohint = false;
    // SMO-31: the legacy kern table switch travels the same way.
    src.info.export_kern_table = true;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Hinting.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("name = Autohint;\nvalue = 0;"), "{text}");
    let imp = import(&path).unwrap();
    let f = imp.font;
    assert_eq!(f.info.hinting, src.info.hinting);
    assert_eq!(f.info.ps_hinting, src.info.ps_hinting);
    assert_eq!(f.info.gasp, src.info.gasp);
    assert!(!f.instances[0].autohint);
    assert!(f.info.export_kern_table);
    assert!(
        text.contains(
            "name = \"Export kern Table\";
value = 1;"
        ),
        "{text}"
    );
    // They're Kernest settings now, not kept custom parameters.
    assert!(
        !f.info
            .custom_parameters
            .iter()
            .any(|p| p.name.contains("gasp") || p.name.contains("Blues")),
        "{:?}",
        f.info.custom_parameters
    );
}

/// The two-master font with vertical metrics: H's own advance and origin, a writing
/// direction and vhea values on the default master.
fn vertical_font() -> Font {
    let mut f = two_masters();
    f.masters[0].vertical.vhea_ascender = Some(500.0);
    f.masters[0].vertical.vhea_descender = Some(-500.0);
    f.masters[0].vertical.vhea_line_gap = Some(0.0);
    let h = f.glyph_mut("H").unwrap();
    for l in &mut h.layers {
        l.vert_width = Some(1000.0);
        l.vert_origin = Some(-40.0);
    }
    h.direction = Some(kernest_core::WritingDirection::Rtl);
    f
}

#[test]
fn glyphs_vertical_metrics_round_trip() {
    let src = vertical_font();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Vertical.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    for key in [
        "vertWidth = 1000;",
        "vertOrigin = -40;",
        "direction = RTL;",
        "name = vheaVertAscender;",
    ] {
        assert!(text.contains(key), "{key}");
    }
    let f = import(&path).unwrap().font;
    let h = f.glyph("H").unwrap();
    assert_eq!(h.direction, Some(kernest_core::WritingDirection::Rtl));
    assert!(h
        .layers
        .iter()
        .filter(|l| l.location.is_none() && l.bracket.is_empty())
        .all(|l| l.vert_width == Some(1000.0) && l.vert_origin == Some(-40.0)));
    assert_eq!(f.masters[0].vertical.vhea_ascender, Some(500.0));
    assert_eq!(f.masters[0].vertical.vhea_descender, Some(-500.0));
    // Glyphs without vertical values keep none.
    assert!(f
        .glyph("A")
        .unwrap()
        .layers
        .iter()
        .all(|l| l.vert_width.is_none()));
}

#[test]
fn ufo_vertical_metrics_round_trip() {
    let src = vertical_font();
    let dir = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, dir.path()).unwrap();
    let f = import(&ds).unwrap().font;
    let h = f.glyph("H").unwrap();
    let l = h.layer(&f.masters[0].id).unwrap();
    assert_eq!((l.vert_width, l.vert_origin), (Some(1000.0), Some(-40.0)));
    assert_eq!(f.masters[0].vertical.vhea_ascender, Some(500.0));
    // A UFO without vertical metrics gives no vertical values.
    let plain = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&two_masters(), plain.path()).unwrap();
    assert!(!import(&ds).unwrap().font.uses_vertical_metrics());
}

/// SMO-27: OS/2 parameters on masters survive Save As .glyphs and come back from UFO
/// sources (written by Kernest's UFO export) as master parameters.
#[test]
fn os2_parameters_round_trip_through_glyphs_and_ufo() {
    let p = |name: &str, value: &str| kernest_core::CustomParameter {
        name: name.into(),
        value: value.into(),
        disabled: false,
    };
    let mut src = two_masters();
    src.masters[1].custom_parameters = vec![p("strikeoutSize", "90"), p("fsType", "(2)")];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Os2.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let f = import(&path).unwrap().font;
    let names: Vec<(String, String)> = f.masters[1]
        .custom_parameters
        .iter()
        .map(|c| (c.name.clone(), c.value.trim().replace(['\n', ' '], "")))
        .collect();
    assert!(
        names.contains(&("strikeoutSize".into(), "90".into())),
        "{names:?}"
    );
    assert!(
        names.contains(&("fsType".into(), "(2)".into())),
        "{names:?}"
    );
    assert!(f.masters[0].custom_parameters.is_empty());

    let ufo = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, ufo.path()).unwrap();
    let f = import(&ds).unwrap().font;
    let bold = &f.masters[1].custom_parameters;
    assert!(
        bold.iter()
            .any(|c| c.name == "strikeoutSize" && c.value == "90"),
        "{bold:?}"
    );
    assert!(
        bold.iter().any(|c| c.name == "fsType" && c.value == "(2)"),
        "{bold:?}"
    );
}

/// SMO-89: the anchor a component attaches to (`top_viet`) survives Save As .glyphs
/// and reopening, in every master; components without one stay without.
#[test]
fn component_anchor_choice_round_trips_through_glyphs() {
    let mut src = two_masters();
    for l in &mut src.glyph_mut("H").unwrap().layers {
        l.shapes.push(kernest_core::Shape::Component {
            base: "O".into(),
            transform: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            smart: BTreeMap::new(),
            align: true,
            anchor: Some("top_viet".into()),
            locked: false,
        });
        l.shapes
            .push(kernest_core::Shape::component("I", kernest_core::IDENTITY));
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Viet.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let f = import(&path).unwrap().font;
    let g = f.glyph("H").unwrap();
    for m in &f.masters {
        let anchors: Vec<Option<String>> = g
            .layer(&m.id)
            .unwrap()
            .shapes
            .iter()
            .filter_map(|s| match s {
                kernest_core::Shape::Component { anchor, .. } => Some(anchor.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(anchors, [Some("top_viet".to_string()), None], "{}", m.name);
    }
}

/// SMO-88 (Handbook 9.1.6): a Glyphs file with a component on a deleted glyph and
/// two glyphs that use each other still opens, keeps the components, lists them as
/// problems, and exports without them.
#[test]
fn missing_and_circular_components_open_and_export() {
    let comp = |base: &str| kernest_core::Shape::Component {
        base: base.into(),
        transform: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        smart: BTreeMap::new(),
        align: false,
        anchor: None,
        locked: false,
    };
    let mut src = two_masters();
    for l in &mut src.glyph_mut("H").unwrap().layers {
        l.shapes.push(comp("deleted"));
    }
    for l in &mut src.glyph_mut("O").unwrap().layers {
        l.shapes.push(comp("I"));
    }
    for l in &mut src.glyph_mut("I").unwrap().layers {
        l.shapes.push(comp("O"));
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Broken.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let f = import(&path).unwrap().font;
    let uses = |g: &str, base: &str| {
        f.glyph(g).unwrap().layers[0]
            .shapes
            .iter()
            .any(|s| matches!(s, kernest_core::Shape::Component { base: b, .. } if b == base))
    };
    assert!(
        uses("H", "deleted") && uses("O", "I") && uses("I", "O"),
        "{:?}",
        (uses("H", "deleted"), uses("O", "I"), uses("I", "O"))
    );
    let warnings = structure::warnings(&f);
    for w in [
        "\"H\" uses the component \"deleted\", but there is no glyph with that name.",
        "\"I\" uses \"O\" as a component, which contains it in turn.",
        "\"O\" uses \"I\" as a component, which contains it in turn.",
    ] {
        assert!(warnings.iter().any(|x| x == w), "{w}: {warnings:?}");
    }

    // Export leaves those components out (and says so) instead of failing or looping.
    let out = tempfile::tempdir().unwrap();
    let r = kernest_export::export(
        &f,
        &kernest_export::ExportOptions::ttf(true, true, out.path()),
    )
    .unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    assert_eq!(
        r.warnings
            .iter()
            .filter(
                |w| w.starts_with("Components: ") && w.ends_with("It was left out of the export.")
            )
            .count(),
        3,
        "{:?}",
        r.warnings
    );
    assert!(r.files.iter().any(|x| x.kind == "variable"));
}

/// SMO-169: an instance's OS/2 parameters survive Save As .glyphs and reopening.
#[test]
fn instance_os2_parameters_round_trip_through_glyphs() {
    let p = |name: &str, value: &str| kernest_core::CustomParameter {
        name: name.into(),
        value: value.into(),
        disabled: false,
    };
    let mut src = two_masters();
    let mut bold = src.instances.first().cloned().expect("an instance");
    bold.name = "Bold".into();
    bold.custom_parameters = vec![p("fsType", "(2)"), p("strikeoutSize", "90")];
    let mut plain = bold.clone();
    plain.name = "Light".into();
    plain.custom_parameters.clear();
    src.instances = vec![plain, bold];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Inst.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let f = import(&path).unwrap().font;
    let bold = f.instances.iter().find(|i| i.name == "Bold").unwrap();
    let names: Vec<(String, String)> = bold
        .custom_parameters
        .iter()
        .map(|c| (c.name.clone(), c.value.trim().replace(['\n', ' '], "")))
        .collect();
    assert_eq!(
        names,
        [
            ("fsType".to_string(), "(2)".to_string()),
            ("strikeoutSize".to_string(), "90".to_string())
        ]
    );
    let light = f.instances.iter().find(|i| i.name == "Light").unwrap();
    assert!(light.custom_parameters.is_empty());
}

/// SMO-50: a contextual anchor's context survives Save As .glyphs and reopening.
#[test]
fn glyphs_anchor_contexts_round_trip() {
    let mut src = two_masters();
    for key in ["m01".to_string(), src.masters[1].id.clone()] {
        let l = src.glyph_mut("H").unwrap().layer_mut(&key).unwrap();
        l.anchors = vec![
            kernest_core::Anchor {
                name: "top".into(),
                x: 340.0,
                y: 700.0,
            },
            kernest_core::Anchor {
                name: "*top".into(),
                x: 140.0,
                y: 760.0,
            },
        ];
        l.anchor_contexts.insert("*top".into(), "I *".into());
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Context.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("GPOS_Context = \"I *\";"), "{text}");
    let f = import(&path).unwrap().font;
    let l = f.glyph("H").unwrap().layer(&f.masters[0].id).unwrap();
    assert!(l.anchors.iter().any(|a| a.name == "*top"));
    assert_eq!(
        l.anchor_contexts.get("*top").map(String::as_str),
        Some("I *")
    );
}

#[test]
fn designspace_instance_family_name() {
    let mut src = two_masters();
    src.instances[0].family_name = Some("Sample Display".into());
    let dir = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, dir.path()).unwrap();
    let f = import(&ds).unwrap().font;
    assert_eq!(
        f.instances[0].family_name.as_deref(),
        Some("Sample Display")
    );
    // The font's own family stays the instance default.
    let src = two_masters();
    let plain = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, plain.path()).unwrap();
    assert_eq!(import(&ds).unwrap().font.instances[0].family_name, None);
}

#[test]
fn designspace_axis_map_round_trip() {
    let mut src = two_masters();
    // User 400..700 maps to design 400..900, with a bend at user 550 → design 600.
    src.axes[0].map = vec![(400.0, 400.0), (550.0, 600.0), (700.0, 900.0)];
    let dir = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, dir.path()).unwrap();
    let xml = fs::read_to_string(&ds).unwrap();
    assert!(xml.contains("<map input=\"550\" output=\"600\"/>"), "{xml}");
    let imp = import(&ds).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let f = &imp.font;
    assert_eq!(f.axes, src.axes);
    for (a, b) in f.masters.iter().zip(&src.masters) {
        assert_eq!(a.location, b.location, "{}", a.name);
    }
    assert_eq!(f.instances, src.instances);
    for g in &src.glyphs {
        assert_eq!(f.glyph(&g.name).unwrap().layers, g.layers, "{}", g.name);
    }
}

#[test]
fn glyphs_axis_map_round_trip() {
    let mut src = two_masters();
    src.axes[0].map = vec![(400.0, 400.0), (550.0, 600.0), (700.0, 900.0)];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Mapped.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let f = &imp.font;
    assert_eq!(f.axes, src.axes);
    assert_eq!(f.masters, src.masters);
    assert_eq!(f.instances, src.instances);
    for g in &src.glyphs {
        assert_eq!(f.glyph(&g.name).unwrap().layers, g.layers, "{}", g.name);
    }
}

#[test]
fn glyphs_axis_location_import() {
    // Masters carry user locations ("Axis Location") instead of a font-wide mapping.
    let master = |id: &str, name: &str, design: f64, user: f64| {
        format!(
            "{{\naxesValues = (\n{design}\n);\ncustomParameters = (\n{{\nname = \"Axis Location\";\nvalue = (\n{{\nAxis = Weight;\nLocation = {user};\n}}\n);\n}}\n);\nid = {id};\nname = {name};\n}}"
        )
    };
    let file = format!(
        "{{\n.appVersion = \"3260\";\n.formatVersion = 3;\naxes = (\n{{\nname = Weight;\ntag = wght;\n}}\n);\nfamilyName = LocTest;\nfontMaster = (\n{},\n{}\n);\nunitsPerEm = 1000;\nglyphs = (\n{{\nglyphname = A;\nlayers = (\n{{\nlayerId = m01;\nwidth = 500;\n}},\n{{\nlayerId = m02;\nwidth = 600;\n}}\n);\n}}\n);\n}}",
        master("m01", "Regular", 400.0, 400.0),
        master("m02", "Bold", 900.0, 700.0),
    );
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Loc.glyphs");
    fs::write(&path, file).unwrap();
    let f = import(&path).unwrap().font;
    assert_eq!(f.axes.len(), 1);
    let a = &f.axes[0];
    assert_eq!((a.min, a.default, a.max), (400.0, 400.0, 700.0));
    assert_eq!(a.map, vec![(400.0, 400.0), (700.0, 900.0)]);
    // Master locations stay in design units.
    assert_eq!(f.masters[1].location.get("wght"), Some(&900.0));
}

#[test]
fn ufo_export_round_trip() {
    let mut src = two_masters();
    src.glyph_mut("H").unwrap().production_name = Some("Hprod".into());
    let dir = tempfile::tempdir().unwrap();
    let opts = kernest_export::UfoExportOptions {
        masters: vec![],
        decompose_smart: false,
        color_layers: false,
        production_names: false,
    };
    let report = kernest_export::export_ufo(&src, dir.path(), &opts).unwrap();
    assert!(report.problems.is_empty(), "{:?}", report.problems);
    assert_eq!(report.files.len(), 3);
    let imp = import(&dir.path().join("font.designspace")).unwrap();
    let f = &imp.font;
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    assert_eq!(f.axes, src.axes);
    assert_eq!(f.masters.len(), 2);
    assert_eq!(f.instances, src.instances);
    assert_eq!(f.features, src.features);
    for g in &src.glyphs {
        let got = f.glyph(&g.name).unwrap();
        assert_eq!(got.layers, g.layers, "{}", g.name);
        assert_eq!(got.unicodes, g.unicodes, "{}", g.name);
        assert_eq!(got.production_name, g.production_name, "{}", g.name);
    }
    let mut want = src.kerning.clone();
    for v in want.values_mut() {
        v.sort_by(|a, b| (&a.left, &a.right).cmp(&(&b.left, &b.right)));
    }
    assert_eq!(f.kerning, want);
}

#[test]
fn single_ufo() {
    let src = sample_font();
    let dir = tempfile::tempdir().unwrap();
    kernest_export::write_sources(&src, dir.path()).unwrap();
    let imp = import(&dir.path().join("master0.ufo")).unwrap();
    assert_eq!(imp.font.masters.len(), 1);
    assert_eq!(imp.font.masters[0].name, "Regular");
    assert!(imp.font.axes.is_empty());
    assert_eq!(imp.font.glyphs.len(), src.glyphs.len() + 1);
    assert_eq!(
        imp.font.glyph("H").unwrap().layers,
        src.glyph("H").unwrap().layers
    );
}

#[test]
fn glyphs_round_trip() {
    let mut src = two_masters();
    src.info.designer = Some("Test Designer".into());
    src.info.copyright = Some("Copyright 2026".into());
    src.info.vendor_id = Some("KRNS".into());
    src.info.license = Some("Open Font License".into());
    src.info.description = Some("A test font.".into());
    src.info.hinting = Some(kernest_core::Hinting {
        range_min: 9,
        range_max: 45,
        increase_x_height: 14,
        hint_composites: true,
        ..Default::default()
    });
    src.features = "languagesystem DFLT dflt;\nfeature salt {\nsub A by A.alt;\n} salt;\n".into();
    src.glyph_mut("H")
        .unwrap()
        .layer_mut("m01")
        .unwrap()
        .metrics_keys
        .left = Some("=T".into());
    src.glyph_mut("H")
        .unwrap()
        .layer_mut("m02")
        .unwrap()
        .metrics_keys
        .right = Some("=|T+10".into());
    src.glyph_mut("H").unwrap().production_name = Some("Hprod".into());

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("RoundTrip.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    let f = &imp.font;
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);

    assert_eq!(f.info.family_name, src.info.family_name);
    assert_eq!(
        (f.info.version_major, f.info.version_minor),
        (src.info.version_major, src.info.version_minor)
    );
    assert_eq!(f.info.designer, src.info.designer);
    assert_eq!(f.info.copyright, src.info.copyright);
    assert_eq!(f.info.vendor_id, src.info.vendor_id);
    assert_eq!(f.info.license, src.info.license);
    assert_eq!(f.info.description, src.info.description);
    assert_eq!(f.info.hinting, src.info.hinting);
    assert_eq!(f.axes, src.axes);
    assert_eq!(f.masters, src.masters);
    assert_eq!(f.instances, src.instances);
    assert!(f.features.contains("sub A by A.alt;"), "{}", f.features);
    assert!(
        f.features.contains("languagesystem DFLT dflt;"),
        "{}",
        f.features
    );

    let names: Vec<&str> = f.glyphs.iter().map(|g| g.name.as_str()).collect();
    let expected: Vec<&str> = src.glyphs.iter().map(|g| g.name.as_str()).collect();
    assert_eq!(names, expected);
    for g in &src.glyphs {
        let got = f.glyph(&g.name).unwrap();
        assert_eq!(got.unicodes, g.unicodes, "{}", g.name);
        assert_eq!(got.export, g.export, "{}", g.name);
        assert_eq!(
            (&got.left_group, &got.right_group),
            (&g.left_group, &g.right_group),
            "{}",
            g.name
        );
        assert_eq!(got.production_name, g.production_name, "{}", g.name);
        assert_eq!(got.layers, g.layers, "{}", g.name);
    }
    let mut want = src.kerning.clone();
    for v in want.values_mut() {
        v.sort_by(|a, b| (&a.left, &a.right).cmp(&(&b.left, &b.right)));
    }
    assert_eq!(f.kerning, want);
    assert_eq!(
        f.glyph("H")
            .unwrap()
            .layer("m01")
            .unwrap()
            .metrics_keys
            .left
            .as_deref(),
        Some("=T")
    );
    assert_eq!(
        f.glyph("H")
            .unwrap()
            .layer("m02")
            .unwrap()
            .metrics_keys
            .right
            .as_deref(),
        Some("=|T+10")
    );
}

#[test]
fn glyphs_smart_round_trip() {
    let dir = tempfile::tempdir().unwrap();
    let p1 = dir.path().join("Src.glyphs");
    fs::write(&p1, glyphs_file()).unwrap();
    let src = import(&p1).unwrap().font;
    let p2 = dir.path().join("Out.glyphs");
    kernest_import::write_glyphs(&src, &p2).unwrap();
    let f = &import(&p2).unwrap().font;

    let stem = f.glyph("_stem").unwrap();
    assert_eq!(stem.smart_axes.len(), 1);
    assert_eq!(
        (
            stem.smart_axes[0].name.as_str(),
            stem.smart_axes[0].min,
            stem.smart_axes[0].max
        ),
        ("Height", 0.0, 100.0)
    );
    assert_eq!(stem.smart_layers().count(), 2, "one tall pole per master");
    for pole in stem.smart_layers() {
        assert_eq!(pole.smart.as_ref().unwrap()["Height"], 100.0);
        let Shape::Path(p) = &pole.shapes[0] else {
            panic!("pole is a path")
        };
        assert_eq!(p.nodes[2].y, 700.0, "the tall pole");
    }
    let il = f.glyph("I").unwrap().layer("m01").unwrap();
    let Shape::Component {
        base,
        transform,
        smart,
        ..
    } = &il.shapes[0]
    else {
        panic!(
            "I should use the smart stem as a component: {:?}",
            il.shapes
        )
    };
    assert_eq!(
        (base.as_str(), transform[4], smart.get("Height").copied()),
        ("_stem", 85.0, Some(50.0))
    );
}

#[test]
fn unknown_extension() {
    let e = import(Path::new("font.xyz")).unwrap_err();
    assert!(e.contains(".glyphs"), "{e}");
}

// ---- Glyphs ----------------------------------------------------------------

const FONTINFO: &str = r#"
.appVersion = "3260";
.formatVersion = 3;
axes = (
{
name = Weight;
tag = wght;
}
);
customParameters = (
{
name = vendorID;
value = KRNS;
},
{
name = "TTFAutohint options";
value = "-l 9 --hinting-range-max=45 -x0 -c -D latn";
}
);
familyName = "Import Test";
features = (
{
code = "sub A by A.alt;";
tag = salt;
}
);
fontMaster = (
{
axesValues = (
400
);
id = "M-REG";
metricValues = (
{
pos = 780;
},
{
pos = 690;
},
{
pos = 510;
},
{
},
{
pos = -210;
}
);
name = Regular;
},
{
axesValues = (
800
);
id = "M-BLD";
metricValues = (
{
pos = 790;
},
{
pos = 700;
},
{
pos = 520;
},
{
},
{
pos = -220;
}
);
name = Black;
}
);
instances = (
{
axesValues = (
600
);
name = SemiBold;
},
{
axesValues = (
800
);
exports = 0;
name = Black;
}
);
kerningLTR = {
"M-REG" = {
"@MMK_L_A" = {
V = -80;
};
};
"M-BLD" = {
"@MMK_L_A" = {
V = -100;
};
};
};
metrics = (
{
type = ascender;
},
{
type = "cap height";
},
{
type = "x-height";
},
{
type = baseline;
},
{
type = descender;
}
);
unitsPerEm = 1000;
versionMajor = 2;
versionMinor = 3;
"#;

fn a_layer(id: &str, w: u32, top: u32) -> String {
    format!(
        r#"{{
anchors = (
{{
name = top;
pos = ({top},700);
}}
);
layerId = "{id}";
shapes = (
{{
closed = 1;
nodes = (
(0,0,l),
({top},700,l),
({w},0,l)
);
}},
{{
closed = 0;
nodes = (
(100,100,l),
(150,200,o),
(250,200,o),
(300,100,cs)
);
}}
);
width = {w};
}}"#
    )
}

fn glyph_a() -> String {
    format!(
        r#"{{
glyphname = A;
kernRight = A;
metricLeft = "=V";
metricRight = V;
layers = (
{},
{},
{},
{{
associatedMasterId = "M-REG";
layerId = "BACKUP-1";
name = "Jan 1 26, 10:00";
width = 600;
}},
{{
associatedMasterId = "M-REG";
attr = {{
axisRules = (
{{
min = 600;
}}
);
}};
layerId = "BRACKET-R";
name = "[600]";
width = 610;
}},
{{
associatedMasterId = "M-BLD";
attr = {{
axisRules = (
{{
min = 600;
}}
);
}};
layerId = "BRACKET-B";
name = "[600]";
width = 710;
}}
);
unicode = 65;
}}"#,
        a_layer("M-REG", 600, 300),
        a_layer("M-BLD", 700, 350).replacen("{\n", "{\nmetricRight = \"=|V+10\";\n", 1),
        a_layer("BRACE-1", 650, 320).replacen(
            "{
",
            "{
associatedMasterId = \"M-REG\";
attr = {
coordinates = (
600
);
};
name = \"{600}\";
",
            1
        )
    )
}

fn glyph_aacute() -> String {
    let layer = |id: &str, w: u32| {
        format!(
            r#"{{
layerId = "{id}";
shapes = (
{{
ref = A;
}},
{{
pos = (200,120);
ref = acutecomb;
}}
);
width = {w};
}}"#
        )
    };
    format!(
        "{{\nglyphname = Aacute;\nlayers = (\n{},\n{}\n);\nunicode = 193;\n}}",
        layer("M-REG", 600),
        layer("M-BLD", 700)
    )
}

fn simple_glyph(name: &str, unicode: Option<u32>, export: bool, kern_left: Option<&str>) -> String {
    let layer = |id: &str| format!("{{\nlayerId = \"{id}\";\nwidth = 500;\n}}");
    let mut s = String::from("{\n");
    if !export {
        s.push_str("export = 0;\n");
    }
    s.push_str(&format!("glyphname = {name};\n"));
    if let Some(k) = kern_left {
        s.push_str(&format!("kernLeft = {k};\n"));
    }
    s.push_str(&format!(
        "layers = (\n{},\n{}\n);\n",
        layer("M-REG"),
        layer("M-BLD")
    ));
    if let Some(u) = unicode {
        s.push_str(&format!("unicode = {u};\n"));
    }
    s.push('}');
    s
}

/// A smart glyph: an 80-unit stem, Height 0 → 300 tall, Height 100 → 700 tall.
fn smart_stem() -> String {
    let rect = |h: u32| {
        format!("{{\nclosed = 1;\nnodes = (\n(0,0,l),\n(80,0,l),\n(80,{h},l),\n(0,{h},l)\n);\n}}")
    };
    let layer = |id: &str, master: Option<&str>, pole: u32, h: u32| {
        let assoc = master
            .map(|m| format!("associatedMasterId = \"{m}\";\n"))
            .unwrap_or_default();
        format!(
            "{{\n{assoc}layerId = \"{id}\";\nname = \"pole\";\npartSelection = {{\nHeight = {pole};\n}};\nshapes = (\n{}\n);\nwidth = 80;\n}}",
            rect(h)
        )
    };
    format!(
        "{{\nexport = 0;\nglyphname = _stem;\nlayers = (\n{},\n{},\n{},\n{}\n);\npartsSettings = (\n{{\nbottomValue = 0;\nname = Height;\ntopValue = 100;\n}}\n);\n}}",
        layer("M-REG", None, 1, 300),
        layer("POLE-R", Some("M-REG"), 2, 700),
        layer("M-BLD", None, 1, 300),
        layer("POLE-B", Some("M-BLD"), 2, 700),
    )
}

/// I: the smart stem at Height 50.
fn glyph_i() -> String {
    let layer = |id: &str| {
        format!("{{\nlayerId = \"{id}\";\nshapes = (\n{{\npiece = {{\nHeight = 50;\n}};\npos = (85,0);\nref = _stem;\n}}\n);\nwidth = 250;\n}}")
    };
    format!(
        "{{\nglyphname = I;\nlayers = (\n{},\n{}\n);\nunicode = 73;\n}}",
        layer("M-REG"),
        layer("M-BLD")
    )
}

fn glyphs() -> Vec<(&'static str, String)> {
    vec![
        ("_stem", smart_stem()),
        ("I", glyph_i()),
        ("A", glyph_a()),
        ("Aacute", glyph_aacute()),
        ("V", simple_glyph("V", Some(86), true, Some("V"))),
        (
            "acutecomb",
            simple_glyph("acutecomb", Some(769), true, None),
        ),
        ("A.alt", simple_glyph("A.alt", None, true, None)),
        ("_part", simple_glyph("_part", None, false, None)),
    ]
}

fn glyphs_file() -> String {
    let body = FONTINFO.trim_start().trim_end();
    let gl: Vec<String> = glyphs().into_iter().map(|(_, g)| g).collect();
    format!("{{\n{body}\nglyphs = (\n{}\n);\n}}\n", gl.join(",\n"))
}

fn check_glyphs_font(imp: &kernest_import::Imported) {
    let f = &imp.font;
    assert_eq!(f.info.family_name, "Import Test");
    assert_eq!((f.info.version_major, f.info.version_minor), (2, 3));
    assert_eq!(f.info.vendor_id.as_deref(), Some("KRNS"));
    assert_eq!(
        f.info.hinting,
        Some(kernest_core::Hinting {
            range_min: 9,
            range_max: 45,
            increase_x_height: 0,
            hint_composites: true,
            ..Default::default()
        }),
        "from the TTFAutohint options custom parameter"
    );
    assert_eq!(f.axes.len(), 1);
    let a = &f.axes[0];
    assert_eq!(
        (a.tag.as_str(), a.min, a.default, a.max),
        ("wght", 400.0, 400.0, 800.0)
    );

    assert_eq!(f.masters.len(), 2);
    assert_eq!(f.masters[0].id, "m01");
    assert_eq!(f.masters[1].name, "Black");
    assert_eq!(f.masters[1].location["wght"], 800.0);
    let m = f.masters[0].metrics;
    assert_eq!(
        (m.ascender, m.cap_height, m.x_height, m.descender),
        (780.0, 690.0, 510.0, -210.0)
    );

    let names: Vec<&str> = f.glyphs.iter().map(|g| g.name.as_str()).collect();
    assert_eq!(
        names,
        [
            "_stem",
            "I",
            "A",
            "Aacute",
            "V",
            "acutecomb",
            "A.alt",
            "_part"
        ]
    );
    // Smart components stay smart: the stem's axis and poles, and I's value on it.
    let stem = f.glyph("_stem").unwrap();
    assert_eq!(stem.smart_axes.len(), 1);
    assert_eq!(
        (
            stem.smart_axes[0].name.as_str(),
            stem.smart_axes[0].min,
            stem.smart_axes[0].max
        ),
        ("Height", 0.0, 100.0)
    );
    assert_eq!(stem.smart_layers().count(), 2, "one tall pole per master");
    let il = f.glyph("I").unwrap().layer("m01").unwrap();
    let Shape::Component {
        base,
        transform,
        smart,
        ..
    } = &il.shapes[0]
    else {
        panic!(
            "I should use the smart stem as a component: {:?}",
            il.shapes
        )
    };
    assert_eq!(
        (base.as_str(), transform[4], smart.get("Height").copied()),
        ("_stem", 85.0, Some(50.0))
    );
    let b = kernest_core::geometry::bounds(f, il).unwrap();
    assert_eq!(
        (b.min_x, b.max_y),
        (85.0, 500.0),
        "drawn halfway between the poles"
    );
    let ga = f.glyph("A").unwrap();
    assert_eq!(ga.unicodes[0].0, 65);
    assert_eq!(ga.right_group.as_deref(), Some("A"));
    assert_eq!(
        ga.layers.len(),
        6,
        "2 masters, a brace, 2 bracket layers and the backup"
    );
    assert_eq!(
        ga.layers.iter().filter(|l| l.backup.is_some()).count(),
        1,
        "the fixture's backup layer is kept as a backup"
    );
    let brace = ga.brace_layers().next().unwrap();
    assert_eq!((brace.master_id.as_str(), brace.width), ("m01", 650.0));
    assert_eq!(brace.location.as_ref().unwrap()["wght"], 600.0);
    let brackets: Vec<_> = ga.bracket_layers().collect();
    assert_eq!(brackets.len(), 2);
    assert_eq!(
        (brackets[1].master_id.as_str(), brackets[1].width),
        ("m02", 710.0)
    );
    assert_eq!(
        brackets[0].bracket,
        [AxisRange {
            tag: "wght".into(),
            min: Some(600.0),
            max: None
        }]
    );
    let bold = ga.layer("m02").unwrap();
    assert_eq!(bold.width, 700.0);
    assert_eq!(bold.anchors[0].x, 350.0);
    let Shape::Path(open) = &bold.shapes[1] else {
        panic!("expected a path")
    };
    assert!(!open.closed);
    assert_eq!(open.nodes.len(), 4);
    assert_eq!(open.nodes[1].kind, NodeKind::OffCurve);
    assert_eq!(open.nodes[3].kind, NodeKind::Curve);
    assert!(open.nodes[3].smooth);

    let Shape::Component {
        base, transform, ..
    } = &f.glyph("Aacute").unwrap().layers[0].shapes[1]
    else {
        panic!("expected a component")
    };
    assert_eq!(base, "acutecomb");
    assert_eq!(*transform, [1.0, 0.0, 0.0, 1.0, 200.0, 120.0]);

    assert_eq!(f.glyph("V").unwrap().left_group.as_deref(), Some("V"));
    assert!(f.glyph("A.alt").unwrap().export);
    assert!(!f.glyph("_part").unwrap().export);

    assert_eq!(
        f.kerning["m02"],
        vec![KernPair {
            left: "@A".into(),
            right: "V".into(),
            value: -100.0
        }]
    );
    assert_eq!(f.instances.len(), 2);
    assert_eq!(f.instances[0].name, "SemiBold");
    assert_eq!(f.instances[0].location["wght"], 600.0);
    assert!(f.instances[0].export);
    assert!(!f.instances[1].export);
    assert!(f.features.contains("sub A by A.alt;"), "{}", f.features);
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    // Metrics keys: glyph-wide on every master layer (with "=" added where the
    // file leaves it out), and a layer's own key overriding it.
    let ka = &f.glyph("A").unwrap().layer("m01").unwrap().metrics_keys;
    assert_eq!(
        (ka.left.as_deref(), ka.right.as_deref()),
        (Some("=V"), Some("=V"))
    );
    let kb = &f.glyph("A").unwrap().layer("m02").unwrap().metrics_keys;
    assert_eq!(kb.right.as_deref(), Some("=|V+10"));
}

#[test]
fn glyphs_file_import() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ImportTest.glyphs");
    fs::write(&path, glyphs_file()).unwrap();
    check_glyphs_font(&import(&path).unwrap());
}

#[test]
fn glyphspackage_import() {
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("ImportTest.glyphspackage");
    fs::create_dir_all(pkg.join("glyphs")).unwrap();
    fs::write(
        pkg.join("fontinfo.plist"),
        format!("{{\n{}\n}}\n", FONTINFO.trim()),
    )
    .unwrap();
    let mut order = Vec::new();
    for (name, g) in glyphs() {
        fs::write(pkg.join("glyphs").join(format!("{name}.glyph")), g).unwrap();
        order.push(format!("\"{name}\""));
    }
    fs::write(
        pkg.join("order.plist"),
        format!("(\n{}\n)\n", order.join(",\n")),
    )
    .unwrap();
    check_glyphs_font(&import(&pkg).unwrap());
}

#[test]
fn imported_glyphs_font_exports() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ImportTest.glyphs");
    fs::write(&path, glyphs_file()).unwrap();
    let font = import(&path).unwrap().font;
    let out = dir.path().join("out");
    let r = kernest_export::export(&font, &kernest_export::ExportOptions::ttf(false, true, out))
        .unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    assert_eq!(r.files.len(), 1, "one exported instance: SemiBold");
}

// ---- Hinting: alignment zones and stems ------------------------------------

use kernest_core::{PsHinting, Stem, Zone};

/// Two masters with zones, stems and hinting settings on the regular master.
fn hinted_font() -> Font {
    let mut f = two_masters();
    let m = &mut f.masters[0];
    m.alignment_zones = vec![
        Zone {
            position: 690.0,
            size: 10.0,
        },
        Zone {
            position: 510.0,
            size: 12.0,
        },
        Zone {
            position: 0.0,
            size: -10.0,
        },
        Zone {
            position: -210.0,
            size: -10.0,
        },
    ];
    m.stems = vec![
        Stem {
            name: "hStem0".into(),
            horizontal: true,
            value: 80.0,
        },
        Stem {
            name: "vStem0".into(),
            horizontal: false,
            value: 90.0,
        },
    ];
    f.info.control_instructions = "0x0025 touch 0-5 y".into();
    f.info.ps_hinting = Some(PsHinting {
        blue_scale: 0.05,
        blue_shift: 7.0,
        blue_fuzz: 2.0,
        ..Default::default()
    });
    f
}

const V3_HINTING: &str = r#"
.appVersion = "3260";
.formatVersion = 3;
customParameters = (
{
name = "TTFAutohint control instructions";
value = "0x0025 touch 0-5 y";
},
{
name = BlueScale;
value = 0.05;
},
{
name = BlueFuzz;
value = 2;
}
);
familyName = "Hint Test";
fontMaster = (
{
id = "M-REG";
metricValues = (
{
pos = 780;
},
{
pos = 690;
over = 10;
},
{
pos = 510;
over = 12;
},
{
over = -10;
},
{
pos = -210;
over = -10;
},
{
}
);
name = Regular;
stemValues = (
80,
90
);
}
);
metrics = (
{
type = ascender;
},
{
type = "cap height";
},
{
type = "x-height";
},
{
type = baseline;
},
{
type = descender;
},
{
type = "italic angle";
}
);
stems = (
{
name = hStem0;
horizontal = 1;
},
{
name = vStem0;
}
);
unitsPerEm = 1000;
"#;

const V2_HINTING: &str = r#"
.appVersion = "895";
customParameters = (
{
name = "TTFAutohint control instructions";
value = "0x0025 touch 0-5 y";
}
);
familyName = "Hint Test";
fontMaster = (
{
alignmentZones = (
"{690, 10}",
"{510, 12}",
"{0, -10}",
"{-210, -10}"
);
ascender = 780;
capHeight = 690;
descender = -210;
horizontalStems = (
80
);
id = "M-REG";
name = Regular;
verticalStems = (
90
);
xHeight = 510;
}
);
unitsPerEm = 1000;
"#;

fn hinting_glyphs_file(info: &str) -> String {
    let g = "{\nglyphname = A;\nlayers = (\n{\nlayerId = \"M-REG\";\nwidth = 500;\n}\n);\nunicode = 65;\n}";
    format!("{{\n{}\nglyphs = (\n{g}\n);\n}}\n", info.trim())
}

fn check_hinting_import(imp: &kernest_import::Imported) {
    let f = &imp.font;
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let m = &f.masters[0];
    assert_eq!(
        m.alignment_zones,
        vec![
            Zone {
                position: 690.0,
                size: 10.0
            },
            Zone {
                position: 510.0,
                size: 12.0
            },
            Zone {
                position: 0.0,
                size: -10.0
            },
            Zone {
                position: -210.0,
                size: -10.0
            },
        ]
    );
    assert_eq!(m.stems.len(), 2);
    assert!(m.stems.iter().any(|s| s.horizontal && s.value == 80.0));
    assert!(m.stems.iter().any(|s| !s.horizontal && s.value == 90.0));
    assert_eq!(f.info.control_instructions, "0x0025 touch 0-5 y");
}

#[test]
fn glyphs_v3_hinting_import() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Hint.glyphs");
    fs::write(&path, hinting_glyphs_file(V3_HINTING)).unwrap();
    let imp = import(&path).unwrap();
    check_hinting_import(&imp);
    assert_eq!(
        imp.font.info.ps_hinting,
        Some(PsHinting {
            blue_scale: 0.05,
            blue_shift: 7.0,
            blue_fuzz: 2.0,
            ..Default::default()
        })
    );
}

#[test]
fn glyphs_v2_hinting_import() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Hint.glyphs");
    fs::write(&path, hinting_glyphs_file(V2_HINTING)).unwrap();
    check_hinting_import(&import(&path).unwrap());
}

#[test]
fn glyphs_hinting_round_trip() {
    let src = hinted_font();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Hint.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let f = &imp.font;
    // Glyphs stores zones on metrics, so their order is normalised; compare as a set.
    let key = |z: &Zone| (z.position as i64, z.size as i64);
    let mut want = src.masters[0].alignment_zones.clone();
    let mut got = f.masters[0].alignment_zones.clone();
    want.sort_by_key(key);
    got.sort_by_key(key);
    assert_eq!(got, want);
    assert_eq!(f.masters[0].stems, src.masters[0].stems);
    assert_eq!(f.info.control_instructions, src.info.control_instructions);
    assert_eq!(f.info.ps_hinting, src.info.ps_hinting);
}

#[test]
fn ufo_hinting_round_trip() {
    let src = hinted_font();
    let dir = tempfile::tempdir().unwrap();
    let opts = kernest_export::UfoExportOptions {
        masters: vec![],
        decompose_smart: false,
        color_layers: false,
        production_names: false,
    };
    kernest_export::export_ufo(&src, dir.path(), &opts).unwrap();
    let imp = import(&dir.path().join("font.designspace")).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let m = &imp.font.masters[0];
    // UFO keeps zones as blue pairs; compare as a set (order is normalised on read).
    let mut want = src.masters[0].alignment_zones.clone();
    let mut got = m.alignment_zones.clone();
    let key = |z: &Zone| (z.position as i64, z.size as i64);
    want.sort_by_key(key);
    got.sort_by_key(key);
    assert_eq!(got, want);
    assert!(m.stems.iter().any(|s| s.horizontal && s.value == 80.0));
    assert!(m.stems.iter().any(|s| !s.horizontal && s.value == 90.0));
    assert_eq!(imp.font.info.ps_hinting, src.info.ps_hinting);
}

// ---- Compiled fonts --------------------------------------------------------

/// Exports the font as one static file in the given format ("ttf", "otf", "woff2").
fn export_static(src: &Font, dir: &Path, fmt: &str) -> std::path::PathBuf {
    let opts = kernest_export::ExportOptions {
        woff: false,
        variable: false,
        statics: true,
        ttf: fmt == "ttf",
        otf: fmt == "otf",
        woff2: fmt == "woff2",
        remove_overlaps: false,
        apply_metrics_keys: true,
        autohint: false,
        production_names: false,
        afm: false,
        out_dir: dir.to_path_buf(),
        assets_dir: None,
    };
    let r = kernest_export::export(src, &opts).unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    assert_eq!(r.files.len(), 1, "{fmt}");
    std::path::PathBuf::from(&r.files[0].path)
}

/// The effective kerning for a glyph pair, resolving any kerning groups.
fn kern_value(f: &Font, left: &str, right: &str) -> f64 {
    let lg = f.glyph(left).and_then(|g| g.right_group.clone());
    let rg = f.glyph(right).and_then(|g| g.left_group.clone());
    for pairs in f.kerning.values() {
        for p in pairs {
            let l = p.left == left || lg.as_ref().is_some_and(|g| p.left == format!("@{g}"));
            let r = p.right == right || rg.as_ref().is_some_and(|g| p.right == format!("@{g}"));
            if l && r {
                return p.value;
            }
        }
    }
    0.0
}

#[test]
fn compiled_ttf_round_trip() {
    let src = sample_font();
    let dir = tempfile::tempdir().unwrap();
    let path = export_static(&src, dir.path(), "ttf");
    let imp = import(&path).unwrap();
    let f = &imp.font;
    assert_eq!(f.info.family_name, "Kernest Sample");
    assert_eq!(f.info.units_per_em, 1000);
    assert_eq!(f.masters.len(), 1);
    assert!(f.axes.is_empty());
    let m = f.masters[0].metrics;
    assert_eq!(
        (m.ascender, m.cap_height, m.x_height, m.descender),
        (800.0, 700.0, 500.0, -200.0)
    );
    let mid = f.masters[0].id.clone();
    for g in &src.glyphs {
        let got = f
            .glyph(&g.name)
            .unwrap_or_else(|| panic!("missing {}", g.name));
        assert_eq!(got.unicodes, g.unicodes, "{}", g.name);
        assert_eq!(
            got.layer(&mid).unwrap().width,
            g.layer("m01").unwrap().width,
            "{} width",
            g.name
        );
    }
    // H is three rectangles: the outline comes back as twelve line nodes.
    let h = f.glyph("H").unwrap().layer(&mid).unwrap();
    let hb = geometry::bounds(f, h).unwrap();
    assert_eq!(
        (hb.min_x, hb.min_y, hb.max_x, hb.max_y),
        (80.0, 0.0, 600.0, 700.0)
    );
    let nodes: Vec<&kernest_core::Node> = h
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .flat_map(|p| &p.nodes)
        .collect();
    assert_eq!(nodes.len(), 12);
    assert!(nodes.iter().all(|n| n.kind == NodeKind::Line));
    // O keeps its size (the cubic→quadratic approximation stays within a unit).
    let o = f.glyph("O").unwrap().layer(&mid).unwrap();
    let ob = geometry::bounds(f, o).unwrap();
    assert!(
        (ob.min_x - 60.0).abs() < 2.0 && (ob.max_y - 712.0).abs() < 2.0,
        "{ob:?}"
    );
    assert_eq!(kern_value(f, "T", "o"), -60.0);
    assert_eq!(kern_value(f, "L", "T"), -80.0);
}

#[test]
fn compiled_variable_avar_round_trip() {
    let mut src = two_masters();
    src.axes[0].map = vec![(400.0, 400.0), (550.0, 600.0), (700.0, 900.0)];
    let dir = tempfile::tempdir().unwrap();
    let opts = kernest_export::ExportOptions {
        woff: false,
        variable: true,
        statics: false,
        ttf: true,
        otf: false,
        woff2: false,
        remove_overlaps: false,
        apply_metrics_keys: true,
        autohint: false,
        production_names: false,
        afm: false,
        out_dir: dir.path().to_path_buf(),
        assets_dir: None,
    };
    let r = kernest_export::export(&src, &opts).unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    let path = std::path::PathBuf::from(&r.files[0].path);
    let imp = import(&path).unwrap();
    let f = &imp.font;
    assert_eq!(f.axes.len(), 1);
    let a = &f.axes[0];
    assert_eq!((a.min, a.default, a.max), (400.0, 400.0, 700.0));
    assert!(!a.map.is_empty(), "avar was lost");

    // A compiled font keeps only the normalized avar, not the original design scale,
    // so the map comes back on the user scale. What must survive is the normalized
    // user -> design shape: compare it at several points across the axis.
    let norm_shape = |ax: &Axis, t: f64| -> f64 {
        let user = if t < 0.0 {
            ax.default + t * (ax.default - ax.min)
        } else {
            ax.default + t * (ax.max - ax.default)
        };
        let d = kernest_core::designspace::user_to_design(ax, user);
        let (dmin, dflt, dmax) = kernest_core::designspace::design_bounds(ax);
        if d < dflt {
            (d - dflt) / (dflt - dmin)
        } else if d > dflt {
            (d - dflt) / (dmax - dflt)
        } else {
            0.0
        }
    };
    for t in [-1.0, -0.5, 0.0, 0.5, 1.0] {
        let want = norm_shape(&src.axes[0], t);
        let got = norm_shape(a, t);
        assert!((want - got).abs() < 0.01, "t={t}: want {want}, got {got}");
    }
    // The bend is preserved: normalized user 0.5 lands at normalized design 0.4.
    assert!((norm_shape(a, 0.5) - 0.4).abs() < 0.01);
    // Masters sit at the reimported design extremes (the user scale here).
    let bold = f
        .masters
        .iter()
        .find(|m| m.name.contains("max"))
        .expect("a max master");
    assert!(
        (bold.location["wght"] - 700.0).abs() < 0.05,
        "{:?}",
        bold.location
    );
}

#[test]
fn designspace_stat_labels_round_trip() {
    let mut src = two_masters();
    src.axes[0].labels = vec![
        AxisValue {
            name: "Regular".into(),
            value: 400.0,
            min: None,
            max: None,
            elidable: true,
            linked_value: Some(700.0),
        },
        AxisValue {
            name: "Bold".into(),
            value: 700.0,
            min: None,
            max: None,
            elidable: false,
            linked_value: None,
        },
        AxisValue {
            name: "Semibold".into(),
            value: 600.0,
            min: Some(550.0),
            max: Some(650.0),
            elidable: false,
            linked_value: None,
        },
    ];
    let dir = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, dir.path()).unwrap();
    let xml = fs::read_to_string(&ds).unwrap();
    assert!(xml.contains("<labels>"), "{xml}");
    assert!(xml.contains("uservalue=\"400\""), "{xml}");
    assert!(xml.contains("linkeduservalue=\"700\""), "{xml}");
    assert!(xml.contains("elidable=\"true\""), "{xml}");
    let imp = import(&ds).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    assert_eq!(imp.font.axes, src.axes);
}

#[test]
fn designspace_variable_fonts_round_trip() {
    let mut src = two_masters();
    src.variable_fonts = vec![
        VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            family_name: None,
            name_records: Vec::new(),
            name: "Light".into(),
            file_name: "Sample-Light".into(),
            axes: vec![VariableAxisSubset {
                tag: "wght".into(),
                min: Some(400.0),
                max: Some(500.0),
            }],
            glyphs: Vec::new(),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        },
        VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            family_name: None,
            name_records: Vec::new(),
            name: "Bold".into(),
            file_name: "Sample-Bold".into(),
            axes: vec![VariableAxisSubset {
                tag: "wght".into(),
                min: Some(500.0),
                max: Some(700.0),
            }],
            glyphs: Vec::new(),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        },
    ];
    let dir = tempfile::tempdir().unwrap();
    let ds = kernest_export::write_sources(&src, dir.path()).unwrap();
    let xml = fs::read_to_string(&ds).unwrap();
    assert!(xml.contains("<variable-fonts>"), "{xml}");
    assert!(xml.contains("filename=\"Sample-Light\""), "{xml}");
    assert!(xml.contains("userminimum=\"400\""), "{xml}");
    assert!(xml.contains("usermaximum=\"500\""), "{xml}");
    let imp = import(&ds).unwrap();
    assert_eq!(imp.font.variable_fonts, src.variable_fonts);
}

#[test]
fn compiled_variable_stat_round_trip() {
    let mut src = two_masters();
    src.axes[0].labels = vec![
        AxisValue {
            name: "Regular".into(),
            value: 400.0,
            min: None,
            max: None,
            elidable: true,
            linked_value: Some(700.0),
        },
        AxisValue {
            name: "Bold".into(),
            value: 700.0,
            min: None,
            max: None,
            elidable: false,
            linked_value: None,
        },
        AxisValue {
            name: "Semibold".into(),
            value: 600.0,
            min: Some(550.0),
            max: Some(650.0),
            elidable: false,
            linked_value: None,
        },
    ];
    let dir = tempfile::tempdir().unwrap();
    let opts = kernest_export::ExportOptions {
        woff: false,
        variable: true,
        statics: false,
        ttf: true,
        otf: false,
        woff2: false,
        remove_overlaps: false,
        apply_metrics_keys: true,
        autohint: false,
        production_names: false,
        afm: false,
        out_dir: dir.path().to_path_buf(),
        assets_dir: None,
    };
    let r = kernest_export::export(&src, &opts).unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    let path = std::path::PathBuf::from(&r.files[0].path);
    let imp = import(&path).unwrap();
    let f = &imp.font;
    assert_eq!(f.axes.len(), 1);
    assert_eq!(f.axes[0].labels, src.axes[0].labels);
}

#[test]
fn compiled_otf_and_woff2_round_trip() {
    let src = sample_font();
    for fmt in ["otf", "woff2"] {
        let dir = tempfile::tempdir().unwrap();
        let path = export_static(&src, dir.path(), fmt);
        let imp = import(&path).unwrap();
        let f = &imp.font;
        assert_eq!(f.info.family_name, "Kernest Sample", "{fmt}");
        assert_eq!(f.info.units_per_em, 1000, "{fmt}");
        let mid = f.masters[0].id.clone();
        for g in &src.glyphs {
            let got = f
                .glyph(&g.name)
                .unwrap_or_else(|| panic!("{fmt} missing {}", g.name));
            assert_eq!(got.unicodes, g.unicodes, "{fmt} {}", g.name);
            assert_eq!(
                got.layer(&mid).unwrap().width,
                g.layer("m01").unwrap().width,
                "{fmt} {} width",
                g.name
            );
        }
        let h = f.glyph("H").unwrap().layer(&mid).unwrap();
        let hb = geometry::bounds(f, h).unwrap();
        assert_eq!(
            (hb.min_x, hb.min_y, hb.max_x, hb.max_y),
            (80.0, 0.0, 600.0, 700.0),
            "{fmt}"
        );
        assert_eq!(kern_value(f, "T", "o"), -60.0, "{fmt}");
        assert_eq!(kern_value(f, "L", "T"), -80.0, "{fmt}");
    }
}

#[test]
fn woff2_transformed_fixture() {
    // A real web font with the standard glyf transform (not Kernest's null transform).
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/lato.woff2");
    let imp = import(&path).unwrap();
    let f = &imp.font;
    assert!(
        f.info.family_name.contains("Lato"),
        "{}",
        f.info.family_name
    );
    assert!(f.glyphs.len() > 100, "{}", f.glyphs.len());
    let a = f.glyph("A").unwrap();
    assert!(a.unicodes.iter().any(|c| c.0 == 65));
    let l = a.layer(&f.masters[0].id).unwrap();
    assert!(l.width > 0.0);
    assert!(!l.shapes.is_empty(), "A should have a drawn outline");
}

#[test]
fn glyphs_round_trip_keeps_guides_backgrounds_metrics_and_colour() {
    use kernest_core::color::{self, Color, ColorStop, Paint};
    use kernest_core::{Background, Guide};
    let mut src = two_masters();
    src.info.use_typo_metrics = true;
    let red = Color {
        r: 255,
        g: 0,
        b: 0,
        a: 255,
    };
    let blue = Color {
        r: 0,
        g: 0,
        b: 255,
        a: 200,
    };
    let green = Color {
        r: 0,
        g: 128,
        b: 0,
        a: 255,
    };
    src = color::set_palettes(&src, vec![vec![red, blue, green]]).unwrap();
    src.master_palettes
        .insert("m02".into(), vec![vec![green, red, blue]]);
    let stops = vec![
        ColorStop {
            offset: 0.0,
            color: 0,
            alpha: 1.0,
        },
        ColorStop {
            offset: 1.0,
            color: 2,
            alpha: 0.5,
        },
    ];
    let paints = vec![
        Paint::Solid {
            color: 0,
            alpha: 1.0,
        },
        Paint::Solid {
            color: 1,
            alpha: 0.5,
        },
        Paint::Linear {
            start: [10.0, 20.0],
            end: [300.0, 600.0],
            stops: stops.clone(),
        },
        Paint::Radial {
            center: [250.0, 350.0],
            radius: 120.0,
            focus: None,
            stops,
        },
    ];
    let outline = src.glyph("H").unwrap().layer("m01").unwrap().shapes.clone();
    for p in &paints {
        let (f, key) = color::add_color_layer(&src, "H", "m01").unwrap();
        src = color::set_paint(&f, "H", &key, p.clone()).unwrap();
        for l in src
            .glyph_mut("H")
            .unwrap()
            .layers
            .iter_mut()
            .filter(|l| l.color.is_some())
        {
            l.shapes = outline.clone();
        }
    }
    // Strokes, on a solid and on a gradient fill (SMO-500).
    use color::{ColorStroke, StrokeAlign};
    for (i, align) in [
        (0, StrokeAlign::Left),
        (2, StrokeAlign::Right),
        (3, StrokeAlign::Center),
    ] {
        let h = src.glyph("H").unwrap();
        let key = h.color_layers("m01").nth(i).unwrap().key().to_string();
        let stroke = ColorStroke {
            color: 2,
            alpha: 1.0,
            width: 12.0 + i as f64,
            align,
        };
        src = color::set_stroke(&src, "H", &key, None, Some(stroke)).unwrap();
    }
    {
        let m = &mut src.masters[0];
        m.guides = vec![Guide {
            x: 0.0,
            y: 500.0,
            angle: 0.0,
            name: Some("mid".into()),
            locked: true,
            show_measurement: true,
            ..Default::default()
        }];
        m.vertical.typo_ascender = Some(800.0);
        m.vertical.win_ascent = Some(1100.0);
        m.vertical.win_descent = Some(300.0);
        m.vertical.underline_position = Some(-100.0);
    }
    let g = src.glyph_mut("H").unwrap();
    g.tags = vec!["latin".into(), "upper case".into()];
    g.note = Some("Check the crossbar".into());
    g.last_change = Some("2026-12-08T09:30:15Z".into());
    g.locked = true;
    let l = g.layer_mut("m01").unwrap();
    l.guides = vec![Guide {
        x: 100.0,
        y: 0.0,
        angle: 90.0,
        name: None,
        locked: false,
        show_measurement: false,
        ..Default::default()
    }];
    l.background = Some(Background {
        shapes: outline.clone(),
        anchors: Vec::new(),
    });

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Extras.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let f = &imp.font;

    assert!(f.info.use_typo_metrics);
    assert_eq!(f.masters[0].guides, src.masters[0].guides);
    assert_eq!(f.masters[0].vertical, src.masters[0].vertical);
    assert_eq!(f.palettes, src.palettes);
    assert_eq!(f.master_palettes, src.master_palettes);
    let (a, b) = (f.glyph("H").unwrap(), src.glyph("H").unwrap());
    assert_eq!((&a.tags, &a.note, a.locked), (&b.tags, &b.note, b.locked));
    // SMO-55: written as Glyphs' `lastChange = "2026-12-08 09:30:15 +0000"`.
    assert_eq!(a.last_change, b.last_change);
    let text = std::fs::read_to_string(&path).unwrap();
    assert!(
        text.contains("lastChange = \"2026-12-08 09:30:15 +0000\";"),
        "lastChange missing"
    );
    // A shape with a stroke and no fill stays unfilled.
    let mut unfilled = text.clone();
    while let Some(at) = unfilled.find("fillColor = (") {
        let end = at + unfilled[at..].find(");").unwrap() + 2;
        unfilled.replace_range(at..end, "");
    }
    let bare = dir.path().join("Unfilled.glyphs");
    std::fs::write(&bare, unfilled).unwrap();
    let bare = import(&bare).unwrap().font;
    let stroked: Vec<_> = bare
        .glyph("H")
        .unwrap()
        .layers
        .iter()
        .filter_map(|l| l.color.as_ref())
        .filter(|c| c.stroke.is_some())
        .collect();
    assert!(!stroked.is_empty());
    assert!(stroked.iter().all(
        |c| matches!(c.paint, Paint::Solid { alpha, .. } if alpha == 0.0)
            || !matches!(c.paint, Paint::Solid { .. })
    ));

    let (la, lb) = (a.layer("m01").unwrap(), b.layer("m01").unwrap());
    assert_eq!(la.guides, lb.guides);
    assert_eq!(la.background, lb.background);
    for m in ["m01", "m02"] {
        let got: Vec<&Paint> = a
            .color_layers(m)
            .map(|l| &l.color.as_ref().unwrap().paint)
            .collect();
        let strokes = |g: &kernest_core::Glyph| -> Vec<Option<ColorStroke>> {
            g.color_layers(m)
                .map(|l| l.color.as_ref().unwrap().stroke)
                .collect()
        };
        assert_eq!(strokes(a), strokes(src.glyph("H").unwrap()), "{m}");
        assert_eq!(got.len(), paints.len(), "{m}");
        for (g, want) in got.iter().zip(&paints) {
            let close = |x: f64, y: f64| (x - y).abs() < 1e-6;
            match (g, want) {
                (
                    Paint::Linear { start, end, .. },
                    Paint::Linear {
                        start: s2, end: e2, ..
                    },
                ) => {
                    assert!(
                        close(start[0], s2[0])
                            && close(start[1], s2[1])
                            && close(end[0], e2[0])
                            && close(end[1], e2[1]),
                        "{g:?}"
                    );
                }
                (
                    Paint::Radial { center, radius, .. },
                    Paint::Radial {
                        center: c2,
                        radius: r2,
                        ..
                    },
                ) => {
                    assert!(
                        close(center[0], c2[0]) && close(center[1], c2[1]) && close(*radius, *r2),
                        "{g:?}"
                    );
                }
                (
                    Paint::Solid { color, alpha },
                    Paint::Solid {
                        color: c2,
                        alpha: a2,
                    },
                ) => {
                    assert_eq!(color, c2);
                    assert!((alpha - a2).abs() < 0.01, "{g:?}");
                }
                _ => panic!("{g:?} vs {want:?}"),
            }
        }
        assert!(a.color_layers(m).all(|l| !l.shapes.is_empty()));
    }
}

#[test]
fn glyphs_round_trip_keeps_custom_parameters_and_variable_settings() {
    use kernest_core::{CustomParameter, VariableFontSetting};
    let mut src = two_masters();
    src.info.custom_parameters = vec![
        CustomParameter {
            name: "fsType".into(),
            value: "(\n)".into(),
            disabled: false,
        },
        CustomParameter {
            name: "Write lastChange".into(),
            value: "0".into(),
            disabled: true,
        },
        CustomParameter {
            name: "panose".into(),
            value: "(\n2,\n0,\n5\n)".into(),
            disabled: false,
        },
    ];
    src.variable_fonts = vec![
        VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            family_name: None,
            name_records: Vec::new(),
            name: "Upright".into(),
            file_name: "Test-VF".into(),
            axes: vec![],
            glyphs: vec![],
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        },
        VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            family_name: None,
            name_records: Vec::new(),
            name: "Text".into(),
            file_name: "TestText-VF".into(),
            axes: vec![],
            glyphs: vec!["H".into(), "T".into()],
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        },
    ];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Params.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    assert_eq!(imp.font.info.custom_parameters, src.info.custom_parameters);
    assert_eq!(imp.font.variable_fonts, src.variable_fonts);
}

#[test]
fn glyphs_right_to_left_kerning_is_imported() {
    let text = r#"{
.formatVersion = 3;
familyName = RTL;
fontMaster = (
{
id = m1;
name = Regular;
}
);
glyphs = (
{
glyphname = beh;
kernLeft = beh;
kernRight = beh;
layers = (
{
layerId = m1;
width = 500;
}
);
unicode = 1576;
},
{
glyphname = alef;
layers = (
{
layerId = m1;
width = 300;
}
);
unicode = 1575;
}
);
kerningLTR = {
m1 = {
alef = {
beh = 5;
};
};
};
kerningRTL = {
m1 = {
"@MMK_R_beh" = {
alef = -40;
};
alef = {
beh = -12;
};
};
};
unitsPerEm = 1000;
}
"#;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Rtl.glyphs");
    fs::write(&path, text).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let value = |pairs: &[KernPair], l: &str, r: &str| {
        pairs
            .iter()
            .find(|p| p.left == l && p.right == r)
            .map(|p| p.value)
    };
    // Each direction keeps its own list, so the same sides can differ.
    assert_eq!(value(&imp.font.kerning["m01"], "alef", "beh"), Some(5.0));
    let rtl = &imp.font.kerning_rtl["m01"];
    assert_eq!(value(rtl, "@beh", "alef"), Some(-40.0));
    assert_eq!(value(rtl, "alef", "beh"), Some(-12.0));
}

#[test]
fn custom_parameter_values_must_be_glyphs_syntax() {
    use kernest_import::check_parameter_value as check;
    for ok in [
        "1",
        "\"some text\"",
        "(\n)",
        "(a, b)",
        "{key = value;}",
        "word",
    ] {
        assert!(check("p", ok).is_ok(), "{ok}");
    }
    for bad in ["(a, b", "\"open", "{key = value"] {
        assert!(check("p", bad).is_err(), "{bad}");
    }
}

#[test]
fn glyphs_round_trip_keeps_backup_layers() {
    let src = two_masters();
    let (src, key) = kernest_core::layers::add_backup(&src, "H", "m02", "legacy").unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Backups.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let g = imp.font.glyph("H").unwrap();
    let backups: Vec<_> = g.layers.iter().filter(|l| l.backup.is_some()).collect();
    assert_eq!(backups.len(), 1);
    let want = src.glyph("H").unwrap().layer(&key).unwrap();
    assert_eq!(
        (
            backups[0].backup.as_deref(),
            &backups[0].master_id,
            &backups[0].shapes
        ),
        (Some("legacy"), &want.master_id, &want.shapes)
    );
}

#[test]
fn ufo_round_trip_keeps_guides_and_backgrounds() {
    use kernest_core::{Background, Guide};
    let mut src = two_masters();
    src.masters[1].guides = vec![Guide {
        x: 0.0,
        y: 620.0,
        angle: 0.0,
        name: Some("overshoot".into()),
        locked: false,
        show_measurement: false,
        ..Default::default()
    }];
    let outline = src.glyph("H").unwrap().layer("m01").unwrap().shapes.clone();
    let l = src.glyph_mut("H").unwrap().layer_mut("m02").unwrap();
    l.guides = vec![
        Guide {
            x: 120.0,
            y: 0.0,
            angle: 90.0,
            name: None,
            locked: false,
            show_measurement: false,
            ..Default::default()
        },
        Guide {
            x: 10.0,
            y: 20.0,
            angle: 30.0,
            name: Some("slant".into()),
            locked: false,
            show_measurement: false,
            ..Default::default()
        },
    ];
    l.background = Some(Background {
        shapes: outline,
        anchors: Vec::new(),
    });
    let dir = tempfile::tempdir().unwrap();
    let opts = kernest_export::UfoExportOptions {
        masters: vec![],
        decompose_smart: false,
        color_layers: false,
        production_names: false,
    };
    kernest_export::export_ufo(&src, dir.path(), &opts).unwrap();
    let imp = import(&dir.path().join("font.designspace")).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let f = &imp.font;
    let m = f
        .masters
        .iter()
        .find(|m| m.name == src.masters[1].name)
        .unwrap();
    assert_eq!(m.guides, src.masters[1].guides);
    let (a, b) = (
        f.glyph("H").unwrap().layer(&m.id).unwrap(),
        src.glyph("H").unwrap().layer("m02").unwrap(),
    );
    assert_eq!(a.guides, b.guides);
    assert_eq!(a.background, b.background);
}

#[test]
fn glyphs_round_trip_keeps_strokes() {
    use kernest_core::stroke::{PathStroke, PenPoint, StrokeCap, StrokeJoin};
    let mut src = two_masters();
    for (m, width) in [("m01", 30.0), ("m02", 70.0)] {
        if let Shape::Path(p) = &mut src.glyph_mut("H").unwrap().layer_mut(m).unwrap().shapes[0] {
            p.stroke = Some(PathStroke {
                width,
                height: Some(width / 2.0),
                position: 50.0,
                join: StrokeJoin::Bevel,
                start_cap: StrokeCap::RoundInset,
                end_cap: StrokeCap::AlignY,
                fill: true,
                points: vec![
                    PenPoint {
                        at: 1.0,
                        width: Some(50.0),
                        ..Default::default()
                    },
                    PenPoint {
                        at: 1.5,
                        width: Some(width),
                        height: Some(12.0),
                        angle: Some(30.0),
                        position: Some(-25.0),
                        progression_in: Some(-0.5),
                        progression_out: Some(1.5),
                    },
                    // On the segment that closes the path.
                    PenPoint {
                        at: 3.25,
                        angle: Some(10.0),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            });
        }
    }
    let dir = tempfile::tempdir().unwrap();
    for version in [3, 2] {
        let mut src = src.clone();
        src.info.glyphs_version = (version == 2).then_some(2);
        let path = dir.path().join(format!("Strokes{version}.glyphs"));
        kernest_import::write_glyphs(&src, &path).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        for part in [
            "strokeWidth = 30;",
            "strokeHeight = 15;",
            "lineCapStart = 3;",
            "penPoints",
        ] {
            assert!(text.contains(part), "{version}: {part}");
        }
        // Glyphs' own attributes hold it all: nothing of Kernest's is needed.
        assert!(!text.contains("com.kernest.strokes"), "{version}");
        let imp = import(&path).unwrap();
        assert!(imp.warnings.is_empty(), "{version}: {:?}", imp.warnings);
        for m in imp.font.masters.iter().zip(["m01", "m02"]) {
            let stroke =
                |f: &Font, id: &str| match &f.glyph("H").unwrap().layer(id).unwrap().shapes[0] {
                    Shape::Path(p) => p.stroke.clone(),
                    _ => None,
                };
            assert_eq!(
                stroke(&imp.font, &m.0.id),
                stroke(&src, m.1),
                "{version} {}",
                m.1
            );
        }
    }
}

#[test]
fn glyphs_stroke_attributes_are_read_and_brushes_kept() {
    use kernest_core::stroke::{PathStroke, StrokeCap, StrokeJoin};
    let mut src = two_masters();
    let stroke = PathStroke {
        width: 30.0,
        brush: Some("_brush.a".into()),
        join: StrokeJoin::Miter,
        start_cap: StrokeCap::Align,
        ..Default::default()
    };
    if let Shape::Path(p) = &mut src.glyph_mut("H").unwrap().layer_mut("m01").unwrap().shapes[0] {
        p.stroke = Some(stroke.clone());
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Brush.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("lineCapStart = 4;"));
    let read = |path: &std::path::Path| {
        let f = import(path).unwrap().font;
        let id = f.masters[0].id.clone();
        match &f.glyph("H").unwrap().layer(&id).unwrap().shapes[0] {
            Shape::Path(p) => p.stroke.clone(),
            _ => None,
        }
    };
    assert_eq!(read(&path), Some(stroke.clone()));
    // As Glyphs would leave it: no userData of Kernest's, only the attributes.
    let plain = text.replace("com.kernest.strokes", "com.example.none");
    fs::write(&path, plain).unwrap();
    assert_eq!(
        read(&path),
        Some(PathStroke {
            brush: None,
            ..stroke
        })
    );
}

#[test]
fn glyphs_round_trip_keeps_corner_components_live() {
    use kernest_core::parts::{add_part, apply, PartKind, PathPart};
    let mut src = two_masters();
    // A cut corner glyph: from 20 up the y axis to 20 back along the x axis.
    let mut g = kernest_core::Glyph::new("_corner.cut", vec![]);
    g.export = false;
    for m in src.masters.clone() {
        let mut l = kernest_core::Layer::new(m.id.clone(), 0.0);
        l.shapes.push(Shape::Path(kernest_core::Path {
            name: String::new(),
            closed: false,
            nodes: vec![
                kernest_core::Node::new(0.0, 20.0, NodeKind::Line),
                kernest_core::Node::new(-20.0, 0.0, NodeKind::Line),
            ],
            locked: false,
            stroke: None,
            mask: false,
        }));
        g.layers.push(l);
    }
    src.glyphs.push(g);
    let src = add_part(
        &src,
        "H",
        "m01",
        PathPart::new(PartKind::Corner, "_corner.cut", 0, 1),
    )
    .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Corners.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    assert!(fs::read_to_string(&path)
        .unwrap()
        .contains("type = Corner;"));
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    for m in ["m01", "m02"] {
        let (a, b) = (
            imp.font.glyph("H").unwrap().layer(m).unwrap(),
            src.glyph("H").unwrap().layer(m).unwrap(),
        );
        assert_eq!(a.parts, b.parts, "{m}: the corner is live again");
        assert_eq!(
            a.shapes, b.shapes,
            "{m}: the outline is the one drawn, without the corner"
        );
        let drawn = |f: &Font, l: &kernest_core::Layer| apply(f, l).shapes;
        assert_eq!(drawn(&imp.font, a), drawn(&src, b));
    }
}

#[test]
fn glyphs_round_trip_keeps_masks_annotations_images_virtual_masters_and_swaps() {
    use kernest_core::{Annotation, AnnotationKind, LayerImage, VirtualMaster};
    let mut src = two_masters();
    let axis_tag = src.axes[0].tag.clone();
    {
        let l = src.glyph_mut("H").unwrap().layer_mut("m01").unwrap();
        if let Some(Shape::Path(p)) = l.shapes.iter_mut().find(|s| matches!(s, Shape::Path(_))) {
            p.mask = true;
        }
        l.annotations = vec![
            Annotation {
                kind: AnnotationKind::Text,
                x: 10.0,
                y: 600.0,
                text: "Bowl too light".into(),
                angle: 0.0,
                size: 220.0,
            },
            Annotation {
                kind: AnnotationKind::Arrow,
                x: 100.0,
                y: 300.0,
                text: String::new(),
                angle: 225.0,
                size: 0.0,
            },
            Annotation {
                kind: AnnotationKind::Plus,
                x: 50.0,
                y: 50.0,
                text: String::new(),
                angle: 0.0,
                size: 0.0,
            },
        ];
        l.image = Some(LayerImage {
            path: "scans/H.png".into(),
            x: 20.0,
            y: -100.0,
            scale_x: 0.5,
            scale_y: 0.5,
            angle: 0.0,
            crop: Some([0.0, 0.0, 400.0, 900.0]),
            locked: true,
            fade: None,
        });
        l.hoi = vec![kernest_core::hoi::HoiCurve {
            axis: axis_tag.clone(),
            path: 0,
            node: 1,
            kind: kernest_core::hoi::HoiKind::Through { x: 120.0, y: 40.0 },
        }];
    }
    let wght = src.axes[0].clone();
    src.info.virtual_masters = vec![VirtualMaster {
        name: "Virtual master 1".into(),
        location: BTreeMap::from([(wght.tag.clone(), wght.max)]),
    }];
    src.instances[0].rename_glyphs = vec![["H".into(), "T".into()]];
    src.instances[0].remove_glyphs = vec!["T".into()];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Extras29.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let (a, b) = (
        imp.font.glyph("H").unwrap().layer("m01").unwrap(),
        src.glyph("H").unwrap().layer("m01").unwrap(),
    );
    let masks = |l: &kernest_core::Layer| {
        l.shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some(p.mask),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(masks(a), masks(b));
    assert_eq!(a.annotations, b.annotations);
    assert_eq!(a.hoi, b.hoi);
    let (ia, ib) = (a.image.clone().unwrap(), b.image.clone().unwrap());
    assert_eq!((ia.path, ia.crop, ia.locked), (ib.path, ib.crop, ib.locked));
    assert!(
        (ia.x - ib.x).abs() < 1e-6
            && (ia.scale_x - ib.scale_x).abs() < 1e-6
            && ia.angle.abs() < 1e-6
    );
    assert_eq!(imp.font.info.virtual_masters, src.info.virtual_masters);
    let inst = imp
        .font
        .instances
        .iter()
        .find(|i| i.name == src.instances[0].name)
        .unwrap();
    assert_eq!(
        (&inst.rename_glyphs, &inst.remove_glyphs),
        (
            &src.instances[0].rename_glyphs,
            &src.instances[0].remove_glyphs
        )
    );
}

#[test]
fn glyphs_round_trip_keeps_sbix_bitmaps_and_svg() {
    use kernest_core::{GlyphBitmap, GlyphSvg};
    let mut src = two_masters();
    {
        let g = src.glyph_mut("H").unwrap();
        g.bitmaps = vec![
            GlyphBitmap {
                ppem: 32,
                path: "Images/H 32.png".into(),
                x: 0.0,
                y: -200.0,
            },
            GlyphBitmap {
                ppem: 128,
                path: "Images/H 128.png".into(),
                x: 10.0,
                y: -200.0,
            },
        ];
        g.svg = Some(GlyphSvg {
            path: "Images/H.svg".into(),
            x: 5.0,
            y: -200.0,
            scale: 2.5,
        });
    }
    let ids: Vec<String> = src.masters.iter().map(|m| m.id.clone()).collect();
    src.info.numbers.insert(
        "padding".into(),
        BTreeMap::from([(ids[0].clone(), 24.0), (ids[1].clone(), 48.0)]),
    );
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Pictures.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let (a, b) = (imp.font.glyph("H").unwrap(), src.glyph("H").unwrap());
    assert_eq!(a.bitmaps, b.bitmaps);
    assert_eq!(a.svg, b.svg);
    assert_eq!(imp.font.info.numbers, src.info.numbers);
    // The picture layers don't come back as backups.
    assert_eq!(a.layers.len(), b.layers.len());
}

/// SMO-39: super-smooth nodes survive a .kernest save (format 19); a .glyphs file
/// keeps them as smooth nodes at their harmonized position.
#[test]
fn super_smooth_nodes_round_trip() {
    use kernest_core::model::{NodeKind, Shape};
    let mut src = sample_font();
    // The first smooth node between two curves in "O".
    let o = src.glyph_mut("O").unwrap();
    let layer = &mut o.layers[0];
    let mut pick = None;
    for (pi, p) in layer
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .enumerate()
    {
        if let Some(ni) = (0..p.nodes.len()).find(|&i| {
            p.nodes[i].kind == NodeKind::Curve
                && kernest_core::harmonize::g2_position(p, i).is_some()
        }) {
            pick = Some([pi, ni]);
            break;
        }
    }
    let pick = pick.expect("a smooth curve node in O");
    kernest_core::harmonize::toggle_super_smooth(layer, &[pick]).unwrap();
    let node = |f: &kernest_core::Font| {
        let l = &f.glyph("O").unwrap().layers[0];
        let p = l
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Path(p) => Some(p),
                _ => None,
            })
            .nth(pick[0])
            .unwrap();
        p.nodes[pick[1]]
    };
    let before = node(&src);
    assert!(before.g2);

    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("G2.kernest");
    kernest_core::package::save(&src, &pkg).unwrap();
    let meta = fs::read_to_string(pkg.join("font.json")).unwrap();
    assert!(
        meta.contains("\"format_version\": 19") || meta.contains("\"formatVersion\": 19"),
        "{}",
        &meta[..meta.len().min(200)]
    );
    let again = kernest_core::package::open(&pkg).unwrap();
    assert_eq!(node(&again), before);

    let glyphs = dir.path().join("G2.glyphs");
    kernest_import::write_glyphs(&src, &glyphs).unwrap();
    let back = node(&import(&glyphs).unwrap().font);
    assert!(back.smooth && !back.g2);
    assert!((back.x - before.x).abs() < 0.01 && (back.y - before.y).abs() < 0.01);
}

/// SMO-54: glyph property overrides survive .kernest (format 20), .glyphs and UFO.
#[test]
fn glyph_property_overrides_round_trip() {
    let src = sample_font();
    let mut f = src.clone();
    for (prop, value) in [
        ("category", "Mark"),
        ("subCategory", "Nonspacing"),
        ("case", "smallCaps"),
        ("script", "greek"),
        ("sortName", "a.sort"),
    ] {
        f = kernest_core::glyphprops::set(&f, &["a".into()], prop, value).unwrap();
    }
    f.glyph_mut("a").unwrap().production_name = Some("uni0061.prod".into());
    let want = f.glyph("a").unwrap().clone();
    let check = |g: &kernest_core::Glyph, sort: bool, prod: bool| {
        assert_eq!(g.category_override, want.category_override);
        assert_eq!(g.subcategory_override, want.subcategory_override);
        assert_eq!(g.case_override, want.case_override);
        assert_eq!(g.script_override, want.script_override);
        if sort {
            assert_eq!(g.sort_name, want.sort_name);
        }
        if prod {
            assert_eq!(g.production_name, want.production_name);
        }
    };
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Props.kernest");
    kernest_core::package::save(&f, &pkg).unwrap();
    let meta = fs::read_to_string(pkg.join("font.json")).unwrap();
    assert!(meta.contains("20"), "format 20");
    check(
        kernest_core::package::open(&pkg)
            .unwrap()
            .glyph("a")
            .unwrap(),
        true,
        true,
    );

    let glyphs = dir.path().join("Props.glyphs");
    kernest_import::write_glyphs(&f, &glyphs).unwrap();
    let text = fs::read_to_string(&glyphs).unwrap();
    for key in [
        "category = Mark;",
        "subCategory = Nonspacing;",
        "case = smallCaps;",
        "script = greek;",
        "sortName = a.sort;",
        "production = uni0061.prod;",
    ] {
        assert!(text.contains(key), "{key}");
    }
    let back = import(&glyphs).unwrap().font;
    check(back.glyph("a").unwrap(), true, true);
    // Glyphs without overrides stay automatic.
    assert!(back.glyph("b").unwrap().category_override.is_none());
}

/// SMO-52: colour labels on glyphs and layers survive .kernest (format 21) and .glyphs.
#[test]
fn colour_labels_round_trip() {
    use kernest_core::ColorLabel;
    let mut f = sample_font();
    f = kernest_core::glyphprops::set_color_label(
        &f,
        &["a".into(), "b".into()],
        None,
        Some(ColorLabel::Index(4)),
    )
    .unwrap();
    let master = f.masters[0].id.clone();
    f = kernest_core::glyphprops::set_color_label(
        &f,
        &["a".into()],
        Some(&master),
        Some(ColorLabel::Rgba([10, 20, 30, 255])),
    )
    .unwrap();
    let check = |g: &kernest_core::Font| {
        let a = g.glyph("a").unwrap();
        assert_eq!(a.color_label, Some(ColorLabel::Index(4)));
        assert_eq!(
            a.layer(&master).unwrap().color_label,
            Some(ColorLabel::Rgba([10, 20, 30, 255]))
        );
        assert_eq!(
            g.glyph("b").unwrap().color_label,
            Some(ColorLabel::Index(4))
        );
        assert_eq!(g.glyph("c").unwrap().color_label, None);
    };
    let dir = tempfile::tempdir().unwrap();
    let pkg = dir.path().join("Labels.kernest");
    kernest_core::package::save(&f, &pkg).unwrap();
    assert!(
        fs::read_to_string(pkg.join("font.json"))
            .unwrap()
            .contains("21"),
        "format 21"
    );
    check(&kernest_core::package::open(&pkg).unwrap());

    let glyphs = dir.path().join("Labels.glyphs");
    kernest_import::write_glyphs(&f, &glyphs).unwrap();
    let text = fs::read_to_string(&glyphs).unwrap();
    assert!(text.contains("color = 4;"));
    assert!(text.contains("color = (10,20,30,255);"));
    check(&import(&glyphs).unwrap().font);
}

/// SMO-59: Glyphs' ROS parameter is read into the CID settings and written back,
/// in its string form or as a Registry / Ordering / Supplement dictionary.
#[test]
fn glyphs_ros_parameter_round_trips() {
    let mut src = sample_font();
    src.info.cid = kernest_core::cid::parse_ros("Adobe-Japan1-7");
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Cid.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("name = \"ROS\";\nvalue = Adobe-Japan1-7;"));
    let imp = import(&path).unwrap();
    let c = imp.font.info.cid.expect("ROS read back");
    assert_eq!(kernest_core::cid::ros_string(&c), "Adobe-Japan1-7");
    // Not also kept as an unhandled custom parameter.
    assert!(!imp
        .font
        .info
        .custom_parameters
        .iter()
        .any(|p| p.name == "ROS"));

    // The dictionary form Glyphs may write.
    let dict = text.replace(
        "value = Adobe-Japan1-7;",
        "value = {\nRegistry = Adobe;\nOrdering = GB1;\nSupplement = 6;\n};",
    );
    assert!(dict != text, "the ROS value was written as a string");
    fs::write(&path, dict).unwrap();
    let c = import(&path)
        .unwrap()
        .font
        .info
        .cid
        .expect("ROS dictionary read");
    assert_eq!(kernest_core::cid::ros_string(&c), "Adobe-GB1-6");
}

/// SMO-62: Glyphs' "Lock Component" (`locked = 1;`) survives a .glyphs round trip.
#[test]
fn glyphs_round_trip_keeps_locked_components() {
    let mut src = sample_font();
    let m = src.masters[0].id.clone();
    let mut c = Shape::component("H", [1.0, 0.0, 0.0, 1.0, 40.0, 0.0]);
    if let Shape::Component { locked, align, .. } = &mut c {
        *locked = true;
        *align = false;
    }
    src.glyph_mut("A").unwrap().layer_mut(&m).unwrap().shapes =
        vec![c, Shape::component("O", kernest_core::IDENTITY)];
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Locked.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("ref = H;\nlocked = 1;"));
    let imp = import(&path).unwrap();
    let flags: Vec<bool> = imp.font.glyph("A").unwrap().layers[0]
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Component { locked, .. } => Some(*locked),
            _ => None,
        })
        .collect();
    assert_eq!(flags, vec![true, false]);
}

/// SMO-62: a corner on an extra node is written as Glyphs' index path of a
/// crossing, `origin = (shape, node, shape, node);`, and read back.
#[test]
fn glyphs_round_trip_keeps_corners_on_extra_nodes() {
    use kernest_core::parts::{PartKind, PathPart};
    use kernest_core::{Glyph, Layer, Node, Path};
    let rect = |x0: f64, y0: f64, x1: f64, y1: f64| {
        Shape::Path(Path {
            name: String::new(),
            closed: true,
            nodes: [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
                .into_iter()
                .map(|(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
            locked: false,
            stroke: None,
            mask: false,
        })
    };
    let mut src = sample_font();
    let m = src.masters[0].id.clone();
    let mut corner = Glyph::new("_corner.cut", vec![]);
    corner.export = false;
    let mut cl = Layer::new(&m, 0.0);
    cl.shapes.push(Shape::Path(Path {
        name: String::new(),
        closed: false,
        nodes: vec![
            Node::new(0.0, 20.0, NodeKind::Line),
            Node::new(-20.0, 0.0, NodeKind::Line),
        ],
        locked: false,
        stroke: None,
        mask: false,
    }));
    corner.layers.push(cl);
    src.glyphs.push(corner);
    {
        let l = src.glyph_mut("H").unwrap().layer_mut(&m).unwrap();
        l.shapes = vec![
            rect(0.0, 0.0, 100.0, 700.0),
            rect(50.0, 300.0, 400.0, 380.0),
        ];
        let mut part = PathPart::new(PartKind::Corner, "_corner.cut", 0, 2);
        part.crossing = Some([1, 1]);
        l.parts = vec![part];
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Extra.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(
        text.contains("origin = (0,2,1,1);"),
        "the crossing is written"
    );
    let imp = import(&path).unwrap();
    let parts = &imp.font.glyph("H").unwrap().layers[0].parts;
    assert_eq!(parts.len(), 1, "{:?}", imp.warnings);
    assert_eq!(
        (parts[0].path, parts[0].node, parts[0].crossing),
        (0, 2, Some([1, 1]))
    );
    // The outline is kept as drawn (two paths), the corner stays live.
    assert_eq!(imp.font.glyph("H").unwrap().layers[0].shapes.len(), 2);
}

/// SMO-66: an OTF's GSUB comes back as feature code with the same substitutions, and
/// exporting that code again gives the same GSUB (the decompiled text is a fixed point).
#[test]
fn compiled_gsub_is_decompiled_into_feature_code() {
    use kernest_core::{Glyph, Layer};
    let mut src = sample_font();
    for name in ["f_i", "a.alt", "a.ss01", "o.alt", "i.loclTRK"] {
        let mut g = Glyph::new(name, vec![]);
        g.layers.push(Layer::new("m01", 500.0));
        src.glyphs.push(g);
    }
    src.features =
        "languagesystem DFLT dflt;\nlanguagesystem latn dflt;\nlanguagesystem latn TRK;\n\
lookup ALT {\n  sub o by o.alt;\n} ALT;\n\
feature liga {\n  sub f i by f_i;\n} liga;\n\
feature salt {\n  sub a from [a.alt a.ss01];\n} salt;\n\
feature ccmp {\n  sub f_i by f i;\n} ccmp;\n\
feature calt {\n  sub [T L] o' lookup ALT;\n} calt;\n\
feature locl {\n  script latn;\n  language TRK exclude_dflt;\n  sub i by i.loclTRK;\n} locl;\n"
            .into();
    let dir = tempfile::tempdir().unwrap();
    let otf = export_static(&src, dir.path(), "otf");
    let first = import(&otf).unwrap();
    let code = &first.font.features;
    for rule in [
        "sub f i by f_i;",
        "sub a from [a.alt a.ss01];",
        "sub f_i by f i;",
        "sub o by o.alt;",
        "sub i by i.loclTRK;",
        "languagesystem latn TRK;",
        "language TRK exclude_dflt;",
    ] {
        assert!(code.contains(rule), "missing {rule:?} in:\n{code}");
    }
    // The contextual rule refers to the ALT lookup by its new name.
    assert!(
        code.lines()
            .any(|l| (l.contains("[T L] o'") || l.contains("[L T] o'"))
                && l.contains("lookup GSUB_")),
        "{code}"
    );
    assert!(code.contains("feature liga {"), "{code}");
    assert!(
        first
            .warnings
            .iter()
            .any(|w| w.contains("Feature code was decompiled from GSUB")),
        "{:?}",
        first.warnings
    );
    // Kernest's name-based features start switched off, so Update adds none.
    assert!(
        first.font.feature_settings.off.contains("ss01"),
        "{:?}",
        first.font.feature_settings
    );
    assert!(kernest_core::features::pending(&first.font).is_empty());
    // Round trip: export the imported font, import again, same code.
    let dir2 = tempfile::tempdir().unwrap();
    let otf2 = export_static(&first.font, dir2.path(), "otf");
    let second = import(&otf2).unwrap();
    assert_eq!(second.font.features, first.font.features);
}

/// SMO-66: an OTF's PostScript stem hints (ghost hints too) come back on the glyphs,
/// and its blue zones become the master's alignment zones.
#[test]
fn compiled_otf_keeps_postscript_hints() {
    use kernest_core::{Hint, Zone};
    let mut src = sample_font();
    let hints = vec![
        Hint {
            origin: None,
            target: None,
            horizontal: true,
            position: 0.0,
            width: 0.0,
            ghost_top: false,
        },
        Hint {
            origin: None,
            target: None,
            horizontal: true,
            position: 310.0,
            width: 80.0,
            ghost_top: false,
        },
        Hint {
            origin: None,
            target: None,
            horizontal: true,
            position: 700.0,
            width: 0.0,
            ghost_top: true,
        },
        Hint {
            origin: None,
            target: None,
            horizontal: false,
            position: 80.0,
            width: 90.0,
            ghost_top: false,
        },
        Hint {
            origin: None,
            target: None,
            horizontal: false,
            position: 510.0,
            width: 90.0,
            ghost_top: false,
        },
    ];
    src.glyph_mut("H").unwrap().layer_mut("m01").unwrap().hints = hints.clone();
    src.masters[0].alignment_zones = vec![
        Zone {
            position: 0.0,
            size: -12.0,
        },
        Zone {
            position: 700.0,
            size: 12.0,
        },
        Zone {
            position: -200.0,
            size: -10.0,
        },
    ];
    let dir = tempfile::tempdir().unwrap();
    let otf = export_static(&src, dir.path(), "otf");
    let imp = import(&otf).unwrap();
    let f = &imp.font;
    let got = &f.glyph("H").unwrap().layer(&f.masters[0].id).unwrap().hints;
    let mut want = hints.clone();
    let key = |h: &Hint| (!h.horizontal, (h.position * 100.0) as i64);
    want.sort_by_key(key);
    let mut got = got.clone();
    got.sort_by_key(key);
    assert_eq!(got, want);
    let mut zones = f.masters[0].alignment_zones.clone();
    zones.sort_by(|a, b| a.position.total_cmp(&b.position));
    assert_eq!(
        zones,
        vec![
            Zone {
                position: -200.0,
                size: -10.0
            },
            Zone {
                position: 0.0,
                size: -12.0
            },
            Zone {
                position: 700.0,
                size: 12.0
            },
        ]
    );
    assert!(
        imp.warnings
            .iter()
            .any(|w| w.contains("PostScript hints were imported")),
        "{:?}",
        imp.warnings
    );
    assert!(
        imp.warnings.iter().any(|w| w.contains("blue zones became")),
        "{:?}",
        imp.warnings
    );
}

#[test]
fn glyphs_keeps_all_three_kinds_of_kerning_apart() {
    let mut src = two_masters();
    let bold = src.masters[1].id.clone();
    for n in ["O", "o"] {
        let g = src.glyph_mut(n).unwrap();
        g.top_group = Some("bowl".into());
        g.bottom_group = Some("base".into());
    }
    let pair = |l: &str, r: &str, v: f64| KernPair {
        left: l.into(),
        right: r.into(),
        value: v,
    };
    src.kerning_rtl
        .insert("m01".into(), vec![pair("@round", "T", -40.0)]);
    src.kerning_vertical.insert(
        "m01".into(),
        vec![pair("@base", "@bowl", -60.0), pair("T", "@bowl", -25.0)],
    );
    src.kerning_vertical
        .insert(bold, vec![pair("@base", "@bowl", -80.0)]);

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Kerning.glyphs");
    kernest_import::write_glyphs(&src, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    // Groups are named for the edge facing the other glyph, as Glyphs does.
    for key in [
        "@MMK_R_round",
        "@MMK_T_base",
        "@MMK_B_bowl",
        "kernTop = bowl;",
    ] {
        assert!(text.contains(key), "{key} is missing from:\n{text}");
    }
    let f = import(&path).unwrap().font;
    for n in ["O", "o"] {
        let g = f.glyph(n).unwrap();
        assert_eq!(g.top_group.as_deref(), Some("bowl"));
        assert_eq!(g.bottom_group.as_deref(), Some("base"));
    }
    let sorted = |table: &BTreeMap<String, Vec<KernPair>>| {
        let mut table = table.clone();
        for v in table.values_mut() {
            v.sort_by(|a, b| (&a.left, &a.right).cmp(&(&b.left, &b.right)));
        }
        table
    };
    assert_eq!(sorted(&f.kerning), sorted(&src.kerning));
    assert_eq!(sorted(&f.kerning_rtl), sorted(&src.kerning_rtl));
    assert_eq!(sorted(&f.kerning_vertical), sorted(&src.kerning_vertical));

    // The same font saved as a Kernest folder keeps them too.
    let folder = dir.path().join("Kerning.kernest");
    kernest_core::package::save(&src, &folder).unwrap();
    let back = kernest_core::package::open(&folder).unwrap();
    assert_eq!(back.kerning_rtl, src.kerning_rtl);
    assert_eq!(back.kerning_vertical, src.kerning_vertical);
    assert_eq!(
        back.glyph("O").unwrap().top_group,
        src.glyph("O").unwrap().top_group
    );
}

/// Glyphs 3 keeps naming settings as `properties`: they read as the matching
/// custom parameters and are saved back as properties.
#[test]
fn glyphs3_name_properties() {
    let localized = |key: &str, v: &str| {
        format!("{{\nkey = {key};\nvalues = (\n{{\nlanguage = dflt;\nvalue = \"{v}\";\n}},\n{{\nlanguage = DEU;\nvalue = \"{v} DE\";\n}}\n);\n}}")
    };
    let text = format!(
        "{{\n.appVersion = \"3300\";\n.formatVersion = 3;\nfamilyName = Fam;\nfontMaster = (\n{{\nid = m01;\nname = Regular;\n}}\n);\nglyphs = (\n{{\nglyphname = A;\nlayers = (\n{{\nlayerId = m01;\nwidth = 500;\n}}\n);\n}}\n);\ninstances = (\n{{\nname = Bold;\nproperties = (\n{},\n{{\nkey = versionString;\nvalue = \"Version 9.000\";\n}}\n);\n}}\n);\nproperties = (\n{},\n{{\nkey = uniqueID;\nvalue = \"FAM-1\";\n}}\n);\nunitsPerEm = 1000;\nversionMajor = 1;\nversionMinor = 0;\n}}\n",
        localized("styleNames", "Heavy"),
        localized("preferredFamilyNames", "Fam Pro"),
    );
    let file = std::env::temp_dir().join(format!("kernest-props-{}.glyphs", std::process::id()));
    std::fs::write(&file, &text).unwrap();
    let imported = kernest_import::import(&file).unwrap();
    let font = imported.font;
    let value = |list: &[kernest_core::CustomParameter], name: &str| {
        list.iter()
            .find(|p| p.name == name)
            .map(|p| p.value.clone())
    };
    let of_font = &font.info.custom_parameters;
    let of_style = &font.instances[0].custom_parameters;
    assert_eq!(value(of_font, "preferredFamilyNames").unwrap(), "Fam Pro");
    assert_eq!(value(of_font, "uniqueID").unwrap(), "FAM-1");
    assert_eq!(value(of_style, "styleNames").unwrap(), "Heavy");
    assert_eq!(value(of_style, "versionString").unwrap(), "Version 9.000");
    let warned = |key: &str| imported.warnings.iter().any(|w| w.starts_with(key));
    assert!(warned("preferredFamilyNames:") && warned("styleNames:"));

    // Saving untouched keeps the file; an edit changes only the property.
    let kept = kernest_import::InPlace::new(text.clone(), &font).unwrap();
    assert_eq!(kept.save(&font).unwrap().text, text);
    let mut edited = font.clone();
    for p in &mut edited.info.custom_parameters {
        if p.name == "preferredFamilyNames" {
            p.value = "Fam Text".into();
        }
    }
    let saved = kept.save(&edited).unwrap();
    assert_eq!(saved.warning, None);
    assert!(saved.text.contains("Fam Text") && saved.text.contains("Fam Pro DE"));
    assert!(!saved.text.contains("name = preferredFamilyNames"));
    std::fs::write(&file, &saved.text).unwrap();
    let back = kernest_import::import(&file).unwrap().font;
    let _ = std::fs::remove_file(&file);
    assert_eq!(
        value(&back.info.custom_parameters, "preferredFamilyNames").unwrap(),
        "Fam Text"
    );
    assert!(kernest_import::losses(Some(&kept), &edited)
        .unwrap()
        .is_empty());
}

/// A naming property with no `dflt` entry is edited in the language it was read
/// from, English first, so no second entry appears beside it.
#[test]
fn glyphs3_name_property_without_a_default_language() {
    let text = [
        "{",
        ".appVersion = \"3300\";",
        ".formatVersion = 3;",
        "familyName = Fam;",
        "fontMaster = (",
        "{",
        "id = m01;",
        "name = Regular;",
        "}",
        ");",
        "glyphs = (",
        "{",
        "glyphname = A;",
        "layers = (",
        "{",
        "layerId = m01;",
        "width = 500;",
        "}",
        ");",
        "}",
        ");",
        "instances = (",
        "{",
        "name = Bold;",
        "properties = (",
        "{",
        "key = styleNames;",
        "values = (",
        "{",
        "language = ZHS;",
        "value = Cu;",
        "},",
        "{",
        "language = ENG;",
        "value = Heavy;",
        "}",
        ");",
        "}",
        ");",
        "}",
        ");",
        "unitsPerEm = 1000;",
        "versionMajor = 1;",
        "versionMinor = 0;",
        "}",
        "",
    ]
    .join("\n");
    let file = std::env::temp_dir().join(format!("kernest-eng-{}.glyphs", std::process::id()));
    std::fs::write(&file, &text).unwrap();
    let font = kernest_import::import(&file).unwrap().font;
    let _ = std::fs::remove_file(&file);
    let kept = kernest_import::InPlace::new(text.clone(), &font).unwrap();
    assert_eq!(kept.save(&font).unwrap().text, text);
    let mut edited = font.clone();
    edited.instances[0].custom_parameters[0].value = "Black".into();
    let saved = kept.save(&edited).unwrap();
    assert_eq!(saved.warning, None);
    assert_eq!(saved.text, text.replace("value = Heavy;", "value = Black;"));
}
