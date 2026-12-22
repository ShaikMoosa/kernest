use kernest_core::clipboard::{paste_glyphs, paste_parts, Parts};
use kernest_core::glyphset::{follow_names, split_recipes};
use kernest_core::sample::sample_font;

#[test]
fn plain_paste_of_a_taken_name_arrives_suffixed() {
    let f = sample_font();
    let h = f.glyph("H").unwrap().clone();
    let next = paste_glyphs(&f, std::slice::from_ref(&h), &[]).unwrap();
    assert!(next.glyph("H.001").unwrap().unicodes.is_empty());
    assert_eq!(next.glyph("H").unwrap(), &h);
}

#[test]
fn paste_parts_takes_only_what_is_asked() {
    let f = sample_font();
    let mut clip = f.glyph("H").unwrap().clone();
    for l in &mut clip.layers {
        l.width = 999.0;
        l.shapes.clear();
    }
    let parts = Parts {
        width: true,
        ..Parts::default()
    };
    let next = paste_parts(&f, &[], &[clip], &[], &parts).unwrap();
    let h = next.glyph("H").unwrap();
    assert_eq!(h.layers[0].width, 999.0);
    assert!(!h.layers[0].shapes.is_empty());
}

#[test]
fn a_recipe_builds_and_keeps_what_is_drawn() {
    let f = sample_font();
    let (_, recipes) = split_recipes("H+H=pair H+H=O").unwrap();
    let (next, built, kept) = kernest_core::anchors::build_recipes(&f, &recipes, false).unwrap();
    assert_eq!(built, ["pair"]);
    assert_eq!(kept, ["O"]);
    assert_eq!(next.glyph("pair").unwrap().layers[0].shapes.len(), 2);
}

#[test]
fn renaming_moves_the_automatic_code_point() {
    let mut f = sample_font();
    f.glyph_mut("H").unwrap().name = "H.alt".into();
    follow_names(&mut f, &[("H".to_string(), "H.alt".to_string())].into());
    assert!(f.glyph("H.alt").unwrap().unicodes.is_empty());
}

#[test]
fn glyph_info_finds_composites_by_name() {
    let rows = kernest_core::glyphdata::search("aogonek", 10);
    assert_eq!(
        rows.first().map(|r| (r.name.as_str(), r.unicode)),
        Some(("aogonek", 0x105))
    );
}
