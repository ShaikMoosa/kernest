//! A compiled font's kerning and mark attachment survive import and export.

use kernest_core::sample::sample_font;
use kernest_core::{Codepoint, Font, Glyph};
use read_fonts::{FontRef, TableProvider};
use rustybuzz::{Face, UnicodeBuffer};

/// Arial's layout: every lookup is an extension lookup, two mark lookups each number
/// their class 0, and marks stack on marks.
const FEATURES: &str = "
lookup KERN useExtension { pos a o -40; } KERN;
markClass acutecomb <anchor 10 500> @above;
markClass dotbelowcomb <anchor 20 -10> @below;
markClass acutecomb <anchor 30 480> @stack;
lookup ABOVE useExtension { pos base a <anchor 200 510> mark @above; } ABOVE;
lookup BELOW useExtension { pos base a <anchor 210 -20> mark @below; } BELOW;
lookup STACK useExtension { pos mark acutecomb <anchor 40 700> mark @stack; } STACK;
feature kern { lookup KERN; } kern;
feature mark { lookup ABOVE; lookup BELOW; } mark;
feature mkmk { lookup STACK; } mkmk;
";

/// Each glyph's advance and offset.
fn shape(font: &[u8], text: &str) -> Vec<(i32, i32, i32)> {
    let face = Face::from_slice(font, 0).unwrap();
    let mut buffer = UnicodeBuffer::new();
    buffer.push_str(text);
    buffer.guess_segment_properties();
    rustybuzz::shape(&face, &[], buffer)
        .glyph_positions()
        .iter()
        .map(|p| (p.x_advance, p.x_offset, p.y_offset))
        .collect()
}

/// The font's export, and the export of that file opened again.
fn round_trip(src: &Font) -> (Vec<u8>, Vec<u8>) {
    let dir = tempfile::tempdir().unwrap();
    let export = |font: &Font, name: &str| {
        let out = dir.path().join(name);
        let mut opts = kernest_export::ExportOptions::ttf(false, true, &out);
        opts.production_names = false;
        let report = kernest_export::export(font, &opts).unwrap();
        assert!(report.problems.is_empty(), "{:?}", report.problems);
        std::path::PathBuf::from(&report.files[0].path)
    };
    let first = export(src, "first");
    let imported = kernest_import::import(&first).unwrap().font;
    let again = export(&imported, "again");
    (std::fs::read(first).unwrap(), std::fs::read(again).unwrap())
}

#[test]
fn extension_kerning_and_marks_survive_import() {
    let mut src = sample_font();
    let layers = src.glyph("H").unwrap().layers.clone();
    for (name, code) in [
        ("a", 0x61),
        ("o", 0x6F),
        ("acutecomb", 0x301),
        ("dotbelowcomb", 0x323),
    ] {
        src.glyphs.retain(|g| g.name != name);
        let mut g = Glyph::new(name.to_string(), vec![Codepoint(code)]);
        g.layers = layers.clone();
        src.glyphs.push(g);
    }
    for g in &mut src.glyphs {
        for l in &mut g.layers {
            l.anchors.clear();
        }
    }
    src.kerning.clear();
    src.features = FEATURES.to_string();
    src.feature_settings.automatic.clear();
    src.feature_settings.off = kernest_core::features::available(&src);

    let (original, again) = round_trip(&src);
    let gpos = FontRef::new(&original).unwrap().gpos().unwrap();
    let lookups = gpos.lookup_list().unwrap();
    assert!(
        lookups
            .lookups()
            .iter()
            .all(|l| l.unwrap().lookup_type() == 9),
        "the source font should use extension lookups"
    );

    for text in ["ao", "a\u{301}", "a\u{323}", "a\u{301}\u{301}"] {
        assert_eq!(shape(&again, text), shape(&original, text), "{text:?}");
    }
}

/// Two class subtables, which number their classes alike, and a pair lookup only a
/// contextual rule calls.
const KERN_FEATURES: &str = "
lookup CONTEXT { pos a H -99; } CONTEXT;
lookup KERN useExtension {
    pos o o 0;
    pos a a -15;
    pos [a o] [a o] -40;
    subtable;
    pos [o] [H] -30;
} KERN;
feature kern {
    lookup KERN;
    pos a' lookup CONTEXT H' o;
} kern;
";

#[test]
fn class_subtables_and_contextual_kerning_import_as_they_apply() {
    let mut src = sample_font();
    let layers = src.glyph("H").unwrap().layers.clone();
    for (name, code) in [("a", 0x61), ("o", 0x6F)] {
        src.glyphs.retain(|g| g.name != name);
        let mut g = Glyph::new(name.to_string(), vec![Codepoint(code)]);
        g.layers = layers.clone();
        src.glyphs.push(g);
    }
    src.kerning.clear();
    src.features = KERN_FEATURES.to_string();
    src.feature_settings.automatic.clear();
    src.feature_settings.off = kernest_core::features::available(&src);

    let (original, again) = round_trip(&src);
    for text in ["ao", "oa", "oo", "aa", "oH", "aH"] {
        assert_eq!(shape(&again, text), shape(&original, text), "{text:?}");
    }
}
