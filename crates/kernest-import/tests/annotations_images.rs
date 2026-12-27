//! SMO-77 · Annotations (Handbook 3.12.1–3.12.5: text, arrow, circle, plus, minus)
//! and placed images (3.13.2: position, size, rotation, crop, lock) survive saving
//! and reopening, as a `.kernest` font and as a `.glyphs` file, on master and brace
//! layers, and with an image file that isn't there.

use std::collections::BTreeMap;

use kernest_core::sample::sample_font;
use kernest_core::{layers, structure, Annotation, AnnotationKind, Axis, Font, Layer, LayerImage};
use kernest_import::{import, write_glyphs};

/// One of each annotation kind, with the settings each uses.
fn every_annotation() -> Vec<Annotation> {
    let a = |kind, x, y, text: &str, angle, size| Annotation {
        kind,
        x,
        y,
        text: text.into(),
        angle,
        size,
    };
    vec![
        // 3.12.1 Text: a note in a box of a set width.
        a(
            AnnotationKind::Text,
            12.0,
            640.0,
            "Bowl too light — check with o",
            0.0,
            220.0,
        ),
        // 3.12.2 Arrow: pointing down and to the left.
        a(AnnotationKind::Arrow, 100.0, 300.0, "", 225.0, 0.0),
        // 3.12.3 Circle: its diameter.
        a(AnnotationKind::Circle, 250.0, 350.0, "", 0.0, 80.0),
        // 3.12.4 Plus and 3.12.5 Minus: marks only.
        a(AnnotationKind::Plus, 50.0, 50.0, "", 0.0, 0.0),
        a(AnnotationKind::Minus, -20.5, 710.25, "", 0.0, 0.0),
    ]
}

/// A placed image with every option set (3.13.2).
fn full_image(path: &str) -> LayerImage {
    LayerImage {
        path: path.into(),
        x: 20.0,
        y: -100.0,
        scale_x: 0.5,
        scale_y: 0.75,
        angle: 12.5,
        crop: Some([10.0, 0.0, 400.0, 900.0]),
        locked: true,
        fade: None,
    }
}

/// Two masters on a weight axis; H has a brace layer at 550.
fn font() -> (Font, String) {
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
    let (f, _) =
        structure::add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)]))
            .unwrap();
    let (f, brace) =
        layers::add_brace_layer(&f, "H", "m01", &BTreeMap::from([("wght".into(), 550.0)])).unwrap();
    (f, brace)
}

/// The font with annotations and images on H's master layer and brace layer; the
/// brace layer's image file doesn't exist.
fn marked_font() -> (Font, String) {
    let (mut f, brace) = font();
    let g = f.glyph_mut("H").unwrap();
    let master = g.layer_mut("m01").unwrap();
    master.annotations = every_annotation();
    master.image = Some(full_image("scans/H.png"));
    let b = g.layer_mut(&brace).unwrap();
    b.annotations = vec![every_annotation()[2].clone()];
    b.image = Some(LayerImage {
        locked: false,
        crop: None,
        angle: 0.0,
        ..full_image("missing/H-medium.png")
    });
    (f, brace)
}

fn layer<'a>(f: &'a Font, key: &str) -> &'a Layer {
    f.glyph("H").unwrap().layer(key).unwrap()
}

/// The brace layer of H in `f` (ids may be renumbered by a format).
fn brace_of(f: &Font) -> &Layer {
    f.glyph("H")
        .unwrap()
        .brace_layers()
        .next()
        .expect("H keeps its brace layer")
}

#[test]
fn annotations_and_images_round_trip_through_kernest_files() {
    let (src, brace) = marked_font();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Marked.kernest");
    kernest_core::package::save(&src, &path).unwrap();
    let back = kernest_core::package::open(&path).unwrap();
    // Exactly as saved: every kind, every setting, the image's options.
    assert_eq!(layer(&back, "m01").annotations, every_annotation());
    assert_eq!(layer(&back, "m01").image, Some(full_image("scans/H.png")));
    assert_eq!(
        layer(&back, &brace).annotations,
        layer(&src, &brace).annotations
    );
    assert_eq!(layer(&back, &brace).image, layer(&src, &brace).image);
    // Saving again writes the same files.
    let again = dir.path().join("Again.kernest");
    kernest_core::package::save(&back, &again).unwrap();
    let glyph = kernest_core::package::glyph_file_name("H");
    let read =
        |p: &std::path::Path| std::fs::read_to_string(p.join("glyphs").join(&glyph)).unwrap();
    assert_eq!(read(&path), read(&again));
}

#[test]
fn annotations_and_images_round_trip_through_glyphs_files() {
    let (src, _) = marked_font();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Marked.glyphs");
    write_glyphs(&src, &path).unwrap();
    let text = std::fs::read_to_string(&path).unwrap();
    // Glyphs' own words for them.
    assert!(text.contains("annotations = ("), "annotations written");
    assert!(text.contains("backgroundImage = {"), "image written");
    let imp = import(&path).unwrap();
    assert!(imp.warnings.is_empty(), "{:?}", imp.warnings);
    let a = layer(&imp.font, "m01");
    assert_eq!(a.annotations, every_annotation());
    let (got, want) = (a.image.clone().unwrap(), full_image("scans/H.png"));
    assert_eq!(
        (&got.path, got.crop, got.locked),
        (&want.path, want.crop, want.locked)
    );
    // Glyphs stores the placement as a matrix: compare within rounding.
    for (g, w) in [
        (got.x, want.x),
        (got.y, want.y),
        (got.scale_x, want.scale_x),
        (got.scale_y, want.scale_y),
        (got.angle, want.angle),
    ] {
        assert!((g - w).abs() < 1e-3, "{got:?} vs {want:?}");
    }
    // The brace layer keeps its circle and its (missing) image.
    let b = brace_of(&imp.font);
    assert_eq!(b.annotations, vec![every_annotation()[2].clone()]);
    assert_eq!(b.image.as_ref().unwrap().path, "missing/H-medium.png");
    // And once more through .glyphs: nothing drifts.
    let path2 = dir.path().join("Marked2.glyphs");
    write_glyphs(&imp.font, &path2).unwrap();
    let again = import(&path2).unwrap();
    assert_eq!(layer(&again.font, "m01").annotations, every_annotation());
    assert_eq!(layer(&again.font, "m01").image, a.image);
}

#[test]
fn a_missing_image_file_doesnt_stop_the_font_opening_or_exporting() {
    let (src, brace) = marked_font();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Marked.kernest");
    kernest_core::package::save(&src, &path).unwrap();
    assert!(!dir.path().join("missing/H-medium.png").exists());
    let back = kernest_core::package::open(&path).unwrap();
    // The path is kept, so the image shows again once the file is put back.
    assert_eq!(
        layer(&back, &brace).image.as_ref().unwrap().path,
        "missing/H-medium.png"
    );
    // Images and annotations are never exported: a TTF exports without them.
    let out = tempfile::tempdir().unwrap();
    let r = kernest_export::export(
        &back,
        &kernest_export::ExportOptions::ttf(false, true, out.path()),
    )
    .unwrap();
    assert!(r.problems.is_empty(), "{:?}", r.problems);
    assert!(r.files.iter().any(|f| f.format == "ttf"));
}
