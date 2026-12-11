//! SMO-68: Font Info › Other settings and master icons in `.glyphs` files.

use std::fs;

use kernest_core::sample::sample_font;
use kernest_core::{structure, Font, Grid, KeyboardIncrements, Shape, IDENTITY};
use kernest_import::{import, write_glyphs};

fn components(f: &Font, glyph: &str) -> Vec<(String, bool)> {
    f.glyph(glyph).unwrap().layers[0]
        .shapes
        .iter()
        .filter_map(|s| match s {
            Shape::Component { base, align, .. } => Some((base.clone(), *align)),
            _ => None,
        })
        .collect()
}

fn with_settings(no_auto: bool) -> Font {
    let mut f = sample_font();
    f.info.grid = Some(Grid {
        spacing: 10,
        subdivision: 2,
    });
    f.info.keyboard_increments = Some(KeyboardIncrements {
        small: 2.0,
        big: 20.0,
        huge: 200.0,
    });
    f.info.disables_automatic_alignment = no_auto;
    f.info.disables_nice_names = true;
    f.masters[0].icon_name = Some("Bold".into());
    let id = f.masters[0].id.clone();
    let mut f = structure::set_master_icon(&f, &id, Some("n")).unwrap();
    let l = &mut f.glyph_mut("H").unwrap().layers[0];
    l.shapes.push(Shape::component("O", IDENTITY));
    let mut manual = Shape::component("o", [1.0, 0.0, 0.0, 1.0, 40.0, 0.0]);
    if let Shape::Component { align, .. } = &mut manual {
        *align = false;
    }
    l.shapes.push(manual);
    f
}

#[test]
fn other_settings_and_master_icons_round_trip() {
    for no_auto in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Other.glyphs");
        let f = with_settings(no_auto);
        write_glyphs(&f, &path).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("settings = {"), "{text}");
        assert!(text.contains("gridLength = 10;"));
        assert!(text.contains("gridSubDivision = 2;"));
        assert!(text.contains("keyboardIncrementHuge = 200;"));
        assert!(text.contains("iconName = Bold;") || text.contains("iconName = \"Bold\";"));
        // Without the switch the manual component is marked; with it, the aligned one.
        if no_auto {
            assert!(text.contains("alignment = 1;") && !text.contains("alignment = -1;"));
        } else {
            assert!(text.contains("alignment = -1;") && !text.contains("alignment = 1;"));
        }

        let back = import(&path).unwrap().font;
        assert_eq!(back.info.grid, f.info.grid);
        assert_eq!(back.info.keyboard_increments, f.info.keyboard_increments);
        assert_eq!(back.info.disables_automatic_alignment, no_auto);
        assert!(back.info.disables_nice_names);
        assert_eq!(back.masters[0].icon_name.as_deref(), Some("Bold"));
        assert_eq!(
            structure::master_icon_glyph(&back, &back.masters[0]),
            Some("n")
        );
        assert_eq!(components(&back, "H"), components(&f, "H"));
    }
}

#[test]
fn glyphs_2_root_keys_are_read() {
    // Glyphs 2 keeps these at the top level of the file.
    let dir = tempfile::tempdir().unwrap();
    let v3 = dir.path().join("v3.glyphs");
    write_glyphs(&sample_font(), &v3).unwrap();
    // Without the Glyphs 3 settings, which would win.
    let text = fs::read_to_string(&v3)
        .unwrap()
        .replace("settings = {\ngridLength = 0;\n};\n", "");
    let path = dir.path().join("v2keys.glyphs");
    let end = text.rfind('}').unwrap();
    fs::write(
        &path,
        format!(
            "{}disablesNiceNames = 1;\ngridLength = 5;\nkeyboardIncrement = 4;\n{}",
            &text[..end],
            &text[end..]
        ),
    )
    .unwrap();
    let f = import(&path).unwrap().font;
    assert!(f.info.disables_nice_names);
    assert!(!f.info.disables_automatic_alignment);
    assert_eq!(
        f.info.grid,
        Some(Grid {
            spacing: 5,
            subdivision: 1
        })
    );
    assert_eq!(f.info.keyboard_increments.unwrap().small, 4.0);
    assert_eq!(f.info.keyboard_increments.unwrap().big, 10.0);
}

#[test]
fn the_grid_maps_to_glyphs_defaults() {
    let dir = tempfile::tempdir().unwrap();
    // No grid in Kernest is `gridLength = 0` in Glyphs, and comes back as none.
    let path = dir.path().join("Plain.glyphs");
    write_glyphs(&sample_font(), &path).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains("settings = {\ngridLength = 0;\n};"), "{text}");
    let f = import(&path).unwrap().font;
    assert_eq!(f.info.grid, None);
    assert_eq!(f.info.keyboard_increments, None);

    // A Glyphs file that doesn't set the grid snaps to whole units, as in Glyphs, and
    // that grid of 1 is left out again when saved.
    let bare = dir.path().join("Bare.glyphs");
    fs::write(
        &bare,
        text.replace("settings = {\ngridLength = 0;\n};\n", ""),
    )
    .unwrap();
    let g = import(&bare).unwrap().font;
    assert_eq!(
        g.info.grid,
        Some(Grid {
            spacing: 1,
            subdivision: 1
        })
    );
    let again = dir.path().join("Again.glyphs");
    write_glyphs(&g, &again).unwrap();
    assert!(!fs::read_to_string(&again).unwrap().contains("gridLength"));
}
