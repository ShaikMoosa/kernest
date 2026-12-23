//! SMO-67: Glyphs projects (`.glyphsproject`) export their own instances from a
//! separate font.

use std::collections::BTreeMap;
use std::fs;

use kernest_core::sample::sample_font;
use kernest_core::{structure, Axis, Font, Instance};
use kernest_import::{import, open_project, read_project, write_glyphs, write_project};

fn weight_font() -> Font {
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
    let (mut f, _) =
        structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
            .unwrap();
    f.instances = vec![
        instance("Regular", 400.0),
        instance("Medium", 550.0),
        instance("Bold", 700.0),
    ];
    f
}

fn instance(name: &str, wght: f64) -> Instance {
    Instance {
        name_properties: Vec::new(),
        autohint: true,
        processing: Default::default(),
        feature_parameters: Vec::new(),
        names: Default::default(),
        name: name.into(),
        location: BTreeMap::from([("wght".into(), wght)]),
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
    }
}

fn statics(font: &Font, dir: &std::path::Path) -> Vec<String> {
    let opts = kernest_export::ExportOptions {
        woff: false,
        variable: false,
        statics: true,
        ttf: true,
        otf: false,
        woff2: false,
        remove_overlaps: false,
        apply_metrics_keys: true,
        autohint: false,
        production_names: false,
        afm: false,
        out_dir: dir.to_path_buf(),
        assets_dir: None,
    };
    let r = kernest_export::export(font, &opts).unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    let mut names: Vec<String> = r
        .files
        .iter()
        .map(|f| {
            std::path::Path::new(&f.path)
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    names.sort();
    names
}

#[test]
fn a_project_exports_only_its_instances_from_the_source_masters() {
    let dir = tempfile::tempdir().unwrap();
    let src_dir = dir.path().join("Source");
    let proj_dir = dir.path().join("Projects");
    fs::create_dir_all(&src_dir).unwrap();
    fs::create_dir_all(&proj_dir).unwrap();
    let source = src_dir.join("Family.glyphs");
    let font = weight_font();
    write_glyphs(&font, &source).unwrap();

    // The project keeps two instances, one of them new, and its own family name.
    let mut project_font = import(&source).unwrap().font;
    let mut semi = instance("SemiBold", 600.0);
    semi.family_name = Some("Family Web".into());
    project_font.instances = vec![instance("Bold", 700.0), semi];
    let project = proj_dir.join("web.glyphsproject");
    let exports = dir.path().join("Exports");
    write_project(&project, &project_font, &source, Some(&exports)).unwrap();

    let text = fs::read_to_string(&project).unwrap();
    assert!(
        text.contains("fontPath = \"../Source/Family.glyphs\";"),
        "{text}"
    );
    assert!(text.contains("exportPath = \"../Exports\";"), "{text}");
    let read = read_project(&project).unwrap();
    assert_eq!(read.source, "../Source/Family.glyphs");

    let opened = open_project(&project).unwrap();
    assert_eq!(opened.source, source);
    assert_eq!(opened.export_folder.as_deref(), Some(exports.as_path()));
    let f = &opened.imported.font;
    let names: Vec<&str> = f.instances.iter().map(|i| i.name.as_str()).collect();
    assert_eq!(names, ["Bold", "SemiBold"]);
    assert_eq!(f.instances[1].location["wght"], 600.0);
    assert_eq!(f.instances[1].family_name.as_deref(), Some("Family Web"));
    // The source itself still has its three instances.
    assert_eq!(import(&source).unwrap().font.instances.len(), 3);

    // Exactly the project's two fonts are written.
    let out = tempfile::tempdir().unwrap();
    let files = statics(f, out.path());
    assert_eq!(files.len(), 2, "{files:?}");
    assert!(files.iter().any(|n| n.contains("Bold")), "{files:?}");
    assert!(files.iter().any(|n| n.contains("SemiBold")), "{files:?}");

    // `import` opens a project the same way.
    assert_eq!(import(&project).unwrap().font.instances.len(), 2);

    // Saving again gives the same file.
    let again = proj_dir.join("again.glyphsproject");
    write_project(&again, f, &opened.source, opened.export_folder.as_deref()).unwrap();
    assert_eq!(fs::read_to_string(&again).unwrap(), text);
}

#[test]
fn a_glyphs_made_project_lists_its_instances() {
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("Family.glyphs");
    write_glyphs(&weight_font(), &source).unwrap();
    // Written the way Glyphs 3 writes instances; the font is named by an absolute
    // file URL here.
    let url = format!(
        "file:///{}",
        source
            .to_string_lossy()
            .replace('\\', "/")
            .replace(' ', "%20")
    );
    let project = dir.path().join("print.glyphsproject");
    fs::write(
        &project,
        format!(
            "{{\n.appVersion = \"3260\";\n.formatVersion = 3;\nfontPath = \"{url}\";\ninstances = (\n{{\naxesValues = (\n450\n);\nname = Book;\nweightClass = 450;\n}},\n{{\naxesValues = (\n650\n);\nexports = 0;\nname = Heavy;\n}}\n);\n}}\n"
        ),
    )
    .unwrap();
    let f = open_project(&project).unwrap().imported.font;
    let names: Vec<&str> = f.instances.iter().map(|i| i.name.as_str()).collect();
    assert_eq!(names, ["Book", "Heavy"]);
    assert_eq!(f.instances[0].location["wght"], 450.0);
    assert_eq!(f.instances[0].weight_class, Some(450));
    assert!(!f.instances[1].export);
}

#[test]
fn a_missing_font_is_reported() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("p.glyphsproject");
    fs::write(&project, "{\nfontPath = \"Gone.glyphs\";\n}\n").unwrap();
    let err = open_project(&project).err().unwrap();
    assert!(err.contains("doesn't exist"), "{err}");
    assert!(err.contains("Gone.glyphs"), "{err}");
}

#[test]
fn a_new_project_takes_the_fonts_instances() {
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("Family.glyphs");
    write_glyphs(&weight_font(), &source).unwrap();
    let project = dir.path().join("new.glyphsproject");
    fs::write(&project, "{\nfontPath = \"Family.glyphs\";\n}\n").unwrap();
    let f = open_project(&project).unwrap().imported.font;
    assert_eq!(f.instances.len(), 3);
}
