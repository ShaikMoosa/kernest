//! SMO-72 part 1: manual TrueType hints on layers, through `.glyphs` and `.kernest`.

use std::fs;

use kernest_core::sample::sample_font;
use kernest_core::{Font, Shape, TtHint, TtHintKind, TtRounding, IDENTITY};
use kernest_import::{import, write_glyphs};

fn hint(kind: TtHintKind, origin: [usize; 2]) -> TtHint {
    TtHint {
        kind,
        horizontal: false,
        origin,
        target: None,
        direction: None,
        other1: None,
        other2: None,
        rounding: TtRounding::Round,
        stem: None,
        triple: false,
        extra: String::new(),
    }
}

/// H with a component in front of its outline, so Glyphs' shape numbers (paths and
/// components together) differ from Kernest's path numbers.
fn font_with_hints() -> Font {
    let mut f = sample_font();
    let l = &mut f.glyph_mut("H").unwrap().layers[0];
    l.shapes.insert(0, Shape::component("O", IDENTITY));
    let mut stem = hint(TtHintKind::Stem, [0, 0]);
    stem.target = Some([0, 1]);
    stem.stem = Some(2);
    let mut anchor = hint(TtHintKind::Anchor, [0, 2]);
    anchor.horizontal = true;
    anchor.direction = Some("up".into());
    anchor.rounding = TtRounding::RoundDown;
    let mut interp = hint(TtHintKind::Interpolate, [0, 3]);
    interp.horizontal = true;
    interp.other1 = Some([0, 0]);
    interp.other2 = Some([0, 2]);
    interp.rounding = TtRounding::DontRound;
    let mut delta = hint(TtHintKind::Delta, [0, 1]);
    delta.horizontal = true;
    delta.extra = "settings = { ppm = { 13 = { y = 0.25; }; }; };\n".into();
    l.tt_hints = vec![stem, anchor, interp, delta];
    f
}

#[test]
fn a_stem_with_no_font_stem_stays_that_way() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("NoStem.glyphs");
    let mut f = font_with_hints();
    f.glyph_mut("H").unwrap().layers[0].tt_hints[0].stem = Some(-1);
    write_glyphs(&f, &path).unwrap();
    assert!(fs::read_to_string(&path).unwrap().contains("stem = -2;"));
    let back = import(&path).unwrap().font;
    assert_eq!(
        back.glyph("H").unwrap().layers[0].tt_hints[0].stem,
        Some(-1)
    );
}

#[test]
fn tt_hints_round_trip_through_glyphs_files() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("TT.glyphs");
    let f = font_with_hints();
    write_glyphs(&f, &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    // Glyphs counts the component: Kernest's path 0 is shape 1 there.
    assert!(text.contains("origin = (1,0);"), "{text}");
    assert!(text.contains("type = TTStem;"));
    assert!(text.contains("target = (1,1);"));
    assert!(text.contains("stem = 2;"));
    assert!(text.contains("target = up;"));
    assert!(text.contains("options = 2;"));
    assert!(text.contains("options = 4;"));
    assert!(text.contains("type = TTDelta;"));
    assert!(text.contains("settings = "));

    let back = import(&path).unwrap().font;
    let l = &back.glyph("H").unwrap().layers[0];
    let want = &f.glyph("H").unwrap().layers[0].tt_hints;
    assert_eq!(l.tt_hints.len(), 4);
    for (a, b) in l.tt_hints.iter().zip(want) {
        assert_eq!(a.kind, b.kind);
        assert_eq!(a.horizontal, b.horizontal);
        assert_eq!(a.origin, b.origin);
        assert_eq!(a.target, b.target);
        assert_eq!(a.direction, b.direction);
        assert_eq!(a.other1, b.other1);
        assert_eq!(a.other2, b.other2);
        assert_eq!(a.rounding, b.rounding);
        assert_eq!(a.stem, b.stem);
    }
    // The delta's settings came back, and survive another trip unchanged.
    assert!(
        l.tt_hints[3].extra.contains("settings"),
        "{:?}",
        l.tt_hints[3]
    );
    let again = dir.path().join("TT2.glyphs");
    write_glyphs(&back, &again).unwrap();
    let back2 = import(&again).unwrap().font;
    assert_eq!(back2.glyph("H").unwrap().layers[0].tt_hints, l.tt_hints);
}

#[test]
fn hints_on_missing_nodes_are_not_written() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Bad.glyphs");
    let mut f = sample_font();
    let l = &mut f.glyph_mut("H").unwrap().layers[0];
    l.tt_hints = vec![
        hint(TtHintKind::Anchor, [0, 999]),
        hint(TtHintKind::Anchor, [0, 0]),
    ];
    write_glyphs(&f, &path).unwrap();
    let back = import(&path).unwrap().font;
    assert_eq!(back.glyph("H").unwrap().layers[0].tt_hints.len(), 1);
}

#[test]
fn tt_hints_survive_saving_a_kernest_font() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("TT.kernest");
    let f = font_with_hints();
    kernest_core::package::save(&f, &path).unwrap();
    let text = fs::read_to_string(path.join("font.json")).unwrap();
    assert!(text.contains("\"formatVersion\": 36"), "{text}");
    let back = kernest_core::package::open(&path).unwrap();
    assert_eq!(
        back.glyph("H").unwrap().layers[0].tt_hints,
        f.glyph("H").unwrap().layers[0].tt_hints
    );
}
