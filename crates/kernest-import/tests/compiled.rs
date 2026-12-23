//! SMO-477: collections, Type 1, TrueType components and hinting. Every font here is
//! built by the test.

use std::fs;
use std::path::{Path, PathBuf};

use kernest_core::sample::sample_font;
use kernest_core::{truetype as kept, Font, Glyph, NodeKind, Shape};
use kernest_export::{export, ExportOptions};
use kernest_import::{collection_faces, import, import_face};
use skrifa::raw::tables::glyf::Glyph as TtGlyph;
use skrifa::raw::types::Tag;
use skrifa::raw::TableProvider;
use skrifa::{FontRef, GlyphId, MetadataProvider};

fn names(f: &Font) -> Vec<&str> {
    f.glyphs.iter().map(|g| g.name.as_str()).collect()
}

/// The sample font plus a composite of two of its glyphs, one of them scaled.
fn with_composite() -> (Font, String) {
    let mut f = sample_font();
    let base = f
        .glyphs
        .iter()
        .find(|g| {
            !g.unicodes.is_empty()
                && g.layers[0]
                    .shapes
                    .iter()
                    .any(|s| matches!(s, Shape::Path(_)))
        })
        .expect("a drawn glyph")
        .name
        .clone();
    let mut g = Glyph::new("pair", Vec::new());
    for l in f.glyph(&base).unwrap().layers.clone() {
        let mut layer = l;
        layer.shapes = [
            [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            [0.5, 0.0, 0.0, 0.5, 700.0, 20.0],
        ]
        .map(|t| {
            let mut s = Shape::component(base.clone(), t);
            if let Shape::Component { align, .. } = &mut s {
                *align = false;
            }
            s
        })
        .to_vec();
        layer.anchors.clear();
        g.layers.push(layer);
    }
    f.glyphs.push(g);
    (f, base)
}

fn build(font: &Font, dir: &Path, autohint: bool) -> Vec<PathBuf> {
    let mut opts = ExportOptions::ttf(false, true, dir);
    opts.autohint = autohint;
    opts.remove_overlaps = false;
    let report = export(font, &opts).unwrap();
    assert!(report.problems.is_empty(), "{:?}", report.problems);
    report
        .files
        .iter()
        .map(|f| PathBuf::from(&f.path))
        .collect()
}

fn table(bytes: &[u8], tag: &[u8; 4]) -> Option<Vec<u8>> {
    let f = FontRef::new(bytes).unwrap();
    f.table_data(Tag::new(tag)).map(|d| d.as_bytes().to_vec())
}

/// Each glyph's instructions, by glyph id.
fn instructions(bytes: &[u8]) -> Vec<Vec<u8>> {
    let f = FontRef::new(bytes).unwrap();
    let (glyf, loca) = (f.glyf().unwrap(), f.loca(None).unwrap());
    (0..u32::from(f.maxp().unwrap().num_glyphs()))
        .map(|g| match loca.get_glyf(GlyphId::new(g), &glyf).unwrap() {
            Some(TtGlyph::Simple(s)) => s.instructions().to_vec(),
            Some(TtGlyph::Composite(c)) => c.instructions().unwrap_or_default().to_vec(),
            None => Vec::new(),
        })
        .collect()
}

#[test]
fn components_order_and_hinting_survive_opening_and_exporting() {
    let (font, base) = with_composite();
    let dir = tempfile::tempdir().unwrap();
    let first = fs::read(&build(&font, &dir.path().join("a"), true)[0]).unwrap();
    let path = dir.path().join("Hinted.ttf");
    fs::write(&path, &first).unwrap();
    let imported = import(&path).unwrap();
    let f = imported.font;

    // The font's GPOS already places every mark: nothing is added at export.
    assert!(f
        .info
        .custom_parameters
        .iter()
        .any(|p| p.name == "Propagate Anchors" && p.value == "0"));

    // Glyph order is the font's glyph-id order.
    let glyphs = FontRef::new(&first).unwrap();
    let ids: Vec<String> = (0..u32::from(glyphs.maxp().unwrap().num_glyphs()))
        .map(|g| {
            glyphs
                .glyph_names()
                .get(GlyphId::new(g))
                .unwrap()
                .as_str()
                .to_string()
        })
        .collect();
    assert_eq!(names(&f), ids);

    let pair = &f.glyph("pair").unwrap().layers[0];
    let parts: Vec<(&str, [f64; 6])> = pair
        .shapes
        .iter()
        .map(|s| match s {
            Shape::Component {
                base,
                transform,
                align,
                ..
            } => {
                assert!(!align);
                (base.as_str(), *transform)
            }
            _ => panic!("expected only components: {s:?}"),
        })
        .collect();
    assert_eq!(
        parts,
        [
            (base.as_str(), [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]),
            (base.as_str(), [0.5, 0.0, 0.0, 0.5, 700.0, 20.0]),
        ]
    );

    for name in [kept::CVT, kept::FPGM, kept::PREP, kept::LIMITS] {
        assert!(
            f.info.custom_parameters.iter().any(|p| p.name == name),
            "{name}: {:?}",
            imported.warnings
        );
    }
    assert!(f.glyphs.iter().any(|g| g.tt_code.is_some()));

    // Saved and reopened, then exported without autohinting: the same programs.
    let saved = dir.path().join("Saved.kernest");
    kernest_core::package::save(&f, &saved).unwrap();
    let f = kernest_core::package::open(&saved).unwrap();
    let again = fs::read(&build(&f, &dir.path().join("b"), false)[0]).unwrap();
    for tag in [b"cvt ", b"fpgm", b"prep"] {
        assert_eq!(table(&again, tag), table(&first, tag), "{tag:?}");
    }
    assert_eq!(instructions(&again), instructions(&first));
    assert!(instructions(&again).iter().any(|i| !i.is_empty()));

    // A glyph that changed loses its instructions; the others keep theirs.
    let mut changed = f.clone();
    for l in &mut changed.glyph_mut(&base).unwrap().layers {
        for s in &mut l.shapes {
            if let Shape::Path(p) = s {
                p.nodes[0].x += 7.0;
            }
        }
    }
    let third = fs::read(&build(&changed, &dir.path().join("c"), false)[0]).unwrap();
    let at = ids.iter().position(|n| *n == base).unwrap();
    assert!(!instructions(&first)[at].is_empty());
    assert!(instructions(&third)[at].is_empty());

    // The hinting is a setting: switched off, the font is autohinted or not as asked.
    let mut off = f.clone();
    for p in &mut off.info.custom_parameters {
        p.disabled = true;
    }
    let plain = fs::read(&build(&off, &dir.path().join("d"), false)[0]).unwrap();
    assert_eq!(table(&plain, b"fpgm"), None);
}

/// A variable font's components move with the axis.
#[test]
fn variable_component_offsets_reach_each_master() {
    let (mut font, _) = with_composite();
    // Give the sample a second master along a weight axis.
    font.axes = vec![kernest_core::Axis {
        name: "Weight".into(),
        tag: "wght".into(),
        min: 400.0,
        default: 400.0,
        max: 700.0,
        hidden: false,
        map: Vec::new(),
        labels: Vec::new(),
    }];
    font.masters.truncate(1);
    font.instances.clear();
    let mut bold = font.masters[0].clone();
    font.masters[0].location = [("wght".to_string(), 400.0)].into();
    bold.id = "m02".into();
    bold.name = "Bold".into();
    bold.location = [("wght".to_string(), 700.0)].into();
    let first = font.masters[0].id.clone();
    font.masters.push(bold);
    for g in &mut font.glyphs {
        let mut l = g.layer(&first).unwrap().clone();
        l.master_id = "m02".into();
        g.layers.push(l);
    }
    let last = "m02".to_string();
    let layers = &mut font.glyph_mut("pair").unwrap().layers;
    let layer = layers.iter_mut().find(|l| l.master_id == last).unwrap();
    if let Shape::Component { transform, .. } = &mut layer.shapes[1] {
        transform[4] = 900.0;
    }
    let dir = tempfile::tempdir().unwrap();
    let mut opts = ExportOptions::ttf(true, false, dir.path());
    opts.remove_overlaps = false;
    let report = export(&font, &opts).unwrap();
    assert!(report.problems.is_empty(), "{:?}", report.problems);
    let f = import(Path::new(&report.files[0].path)).unwrap().font;
    let offsets: Vec<f64> = f
        .glyph("pair")
        .unwrap()
        .layers
        .iter()
        .map(|l| match &l.shapes[1] {
            Shape::Component { transform, .. } => transform[4],
            s => panic!("a component: {s:?}"),
        })
        .collect();
    assert!(
        offsets.contains(&700.0) && offsets.contains(&900.0),
        "{offsets:?}"
    );
}

/// A collection of the two fonts: a `ttcf` header, then each font with its table
/// offsets moved.
fn collection(fonts: &[Vec<u8>]) -> Vec<u8> {
    let mut out = b"ttcf\0\x01\0\0".to_vec();
    out.extend((fonts.len() as u32).to_be_bytes());
    let mut at = 12 + 4 * fonts.len();
    for f in fonts {
        out.extend((at as u32).to_be_bytes());
        at += f.len().next_multiple_of(4);
    }
    for f in fonts {
        let start = out.len() as u32;
        let mut font = f.clone();
        let tables = usize::from(u16::from_be_bytes([font[4], font[5]]));
        for i in 0..tables {
            let o = 12 + 16 * i + 8;
            let offset = u32::from_be_bytes(font[o..o + 4].try_into().unwrap()) + start;
            font[o..o + 4].copy_from_slice(&offset.to_be_bytes());
        }
        font.resize(font.len().next_multiple_of(4), 0);
        out.extend(font);
    }
    out
}

#[test]
fn collections_list_their_fonts_and_open_the_chosen_one() {
    let dir = tempfile::tempdir().unwrap();
    let fonts: Vec<Vec<u8>> = ["First", "Second"]
        .iter()
        .map(|family| {
            let mut f = sample_font();
            f.info.family_name = (*family).into();
            fs::read(&build(&f, &dir.path().join(family), false)[0]).unwrap()
        })
        .collect();
    let path = dir.path().join("Both.ttc");
    fs::write(&path, collection(&fonts)).unwrap();
    let faces = collection_faces(&path).unwrap();
    assert_eq!(faces.len(), 2);
    assert!(
        faces[0].starts_with("First") && faces[1].starts_with("Second"),
        "{faces:?}"
    );
    let first = import(&path).unwrap();
    assert_eq!(first.font.info.family_name, "First");
    assert!(
        first.warnings[0].contains("holds 2 fonts"),
        "{:?}",
        first.warnings
    );
    assert_eq!(
        import_face(&path, 1).unwrap().font.info.family_name,
        "Second"
    );
    assert!(import_face(&path, 2).is_err());
}

fn encrypt(plain: &[u8], mut r: u16) -> Vec<u8> {
    [0u8; 4]
        .iter()
        .chain(plain)
        .map(|&p| {
            let c = p ^ (r >> 8) as u8;
            r = u16::from(c)
                .wrapping_add(r)
                .wrapping_mul(52845)
                .wrapping_add(22719);
            c
        })
        .collect()
}

/// A charstring from numbers and operators.
fn charstring(ops: &[(&[i32], u8)]) -> Vec<u8> {
    let mut out = Vec::new();
    for (numbers, op) in ops {
        for n in *numbers {
            out.push(255);
            out.extend(n.to_be_bytes());
        }
        out.push(*op);
    }
    encrypt(&out, 4330)
}

/// A three-glyph Type 1 font with a square "A" that has a stem hint.
fn pfb() -> Vec<u8> {
    const HSTEM: u8 = 1;
    const RLINETO: u8 = 5;
    const CLOSEPATH: u8 = 9;
    const HSBW: u8 = 13;
    const ENDCHAR: u8 = 14;
    const RMOVETO: u8 = 21;
    let square = charstring(&[
        (&[0, 600], HSBW),
        (&[0, 80], HSTEM),
        (&[100, 0], RMOVETO),
        (&[400, 0], RLINETO),
        (&[0, 700], RLINETO),
        (&[-400, 0], RLINETO),
        (&[], CLOSEPATH),
        (&[], ENDCHAR),
    ]);
    let empty = |w: i32| charstring(&[(&[0, w], HSBW), (&[], ENDCHAR)]);
    let header = b"%!PS-AdobeFont-1.0\n11 dict begin\n/FontInfo 3 dict dup begin\n/FamilyName (Pfb Test) readonly def\n/Weight (Bold) readonly def\nend readonly def\n/FontName /PfbTest-Bold def\n/FontMatrix [0.001 0 0 0.001 0 0] readonly def\n/Encoding StandardEncoding def\ncurrentdict end\ncurrentfile eexec\n";
    let mut private = b"dup /Private 4 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/ND {noaccess def} executeonly def\n/lenIV 4 def\n2 index /CharStrings 3 dict dup begin\n".to_vec();
    for (name, code) in [
        (".notdef", empty(500)),
        ("space", empty(250)),
        ("A", square),
    ] {
        private.extend(format!("/{name} {} RD ", code.len()).into_bytes());
        private.extend(code);
        private.extend(b" ND\n");
    }
    private.extend(b"end\nend\nreadonly put\nnoaccess put\nmark currentfile closefile\n");
    let binary = encrypt(&private, 55665);
    let mut out = Vec::new();
    for (kind, data) in [(1u8, &header[..]), (2, &binary[..])] {
        out.extend([0x80, kind]);
        out.extend((data.len() as u32).to_le_bytes());
        out.extend(data);
    }
    out.extend([0x80, 3]);
    out
}

#[test]
fn type1_fonts_open() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Test.pfb");
    fs::write(&path, pfb()).unwrap();
    let imported = import(&path).unwrap();
    let f = imported.font;
    assert_eq!(f.info.family_name, "Pfb Test");
    assert_eq!(f.info.units_per_em, 1000);
    assert_eq!(f.masters[0].name, "Bold");
    assert_eq!(names(&f), [".notdef", "space", "A"]);
    let a = f.glyph("A").unwrap();
    assert_eq!(a.unicodes[0].0, 65);
    assert_eq!(a.layers[0].width, 600.0);
    let Shape::Path(p) = &a.layers[0].shapes[0] else {
        panic!("a path")
    };
    let points: Vec<(f64, f64)> = p.nodes.iter().map(|n| (n.x, n.y)).collect();
    assert_eq!(
        points,
        [(100.0, 0.0), (500.0, 0.0), (500.0, 700.0), (100.0, 700.0)]
    );
    assert!(p.nodes.iter().all(|n| n.kind == NodeKind::Line));
    assert_eq!(a.layers[0].hints.len(), 1);
    assert_eq!(f.glyph("space").unwrap().layers[0].width, 250.0);
    assert!(
        imported.warnings.iter().any(|w| w.contains("AFM")),
        "{:?}",
        imported.warnings
    );

    // A damaged file says so.
    fs::write(&path, b"\x80\x01garbage").unwrap();
    assert!(import(&path).is_err());
}

/// Drops the glyph names, as in Arial: a version 3.0 `post` table has none.
fn without_names(font: &mut [u8]) {
    let count = usize::from(u16::from_be_bytes([font[4], font[5]]));
    let record = (0..count)
        .map(|i| 12 + 16 * i)
        .find(|&r| &font[r..r + 4] == b"post")
        .expect("a post table");
    let at = u32::from_be_bytes(font[record + 8..record + 12].try_into().unwrap()) as usize;
    font[at..at + 4].copy_from_slice(&0x0003_0000u32.to_be_bytes());
}

#[test]
fn a_font_without_glyph_names_keeps_its_glyph_ids_and_hinting() {
    let (font, _) = with_composite();
    let dir = tempfile::tempdir().unwrap();
    let mut first = fs::read(&build(&font, &dir.path().join("a"), true)[0]).unwrap();
    without_names(&mut first);
    let path = dir.path().join("Unnamed.ttf");
    fs::write(&path, &first).unwrap();

    let f = import(&path).unwrap().font;
    assert_eq!(f.glyphs[0].name, ".notdef");
    let again = fs::read(&build(&f, &dir.path().join("b"), false)[0]).unwrap();
    assert_eq!(instructions(&again), instructions(&first));
}
