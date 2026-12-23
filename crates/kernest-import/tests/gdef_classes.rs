//! A compiled font keeps its GDEF classes through import and export.

use kernest_core::glyphdata::Category;
use kernest_core::sample::sample_font;
use kernest_core::Glyph;

#[test]
fn gdef_classes_survive_import() {
    let mut src = sample_font();
    let layers = src.glyph("H").unwrap().layers.clone();
    // Names and no code points: glyph data alone can't tell what these are.
    for (name, category, subcategory) in [
        ("zzabove", Some("Mark"), None),
        ("zzjoined", None, Some("Ligature")),
    ] {
        let mut g = Glyph::new(name.to_string(), Vec::new());
        g.layers = layers.clone();
        g.category_override = category.map(String::from);
        g.subcategory_override = subcategory.map(String::from);
        src.glyphs.push(g);
    }
    let dir = tempfile::tempdir().unwrap();
    let mut opts = kernest_export::ExportOptions::ttf(false, true, dir.path());
    opts.production_names = false;
    let report = kernest_export::export(&src, &opts).unwrap();
    assert!(report.problems.is_empty(), "{:?}", report.problems);

    let got = kernest_import::import(std::path::Path::new(&report.files[0].path)).unwrap();
    let mark = got.font.glyph("zzabove").unwrap();
    assert_eq!(mark.category(), Category::Mark);
    let ligature = got.font.glyph("zzjoined").unwrap();
    assert_eq!(ligature.subcategory(), "Ligature");
    // A glyph the data already gets right has no override.
    let h = got.font.glyph("H").unwrap();
    assert_eq!(
        (&h.category_override, &h.subcategory_override),
        (&None, &None)
    );
    assert!(
        !got.warnings.iter().any(|w| w.contains("re-derived")),
        "{:?}",
        got.warnings
    );
}
