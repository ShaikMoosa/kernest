//! SMO-79 · Pasting vector data from other apps (Handbook 7.5.1–7.5.3): SVG text as
//! Figma, Illustrator and the like put it on the clipboard, and EPS. Checks the path
//! count and coordinates (SVG's y axis points down, a font's up), transforms,
//! compound paths and units.

use kernest_core::{NodeKind, Shape};
use kernest_import::{eps_to_svg, svg_shapes, vector_shapes, Placement, VectorKind};

/// Each path's on-curve nodes, rounded to 0.01 units.
fn on_curve(shapes: &[Shape]) -> Vec<Vec<(f64, f64)>> {
    let r = |v: f64| (v * 100.0).round() / 100.0;
    shapes
        .iter()
        .map(|s| match s {
            Shape::Path(p) => p
                .nodes
                .iter()
                .filter(|n| n.kind != NodeKind::OffCurve)
                .map(|n| (r(n.x), r(n.y)))
                .collect(),
            _ => panic!("pasted shapes are paths"),
        })
        .collect()
}

/// The same points in any order and from any start (paths may start elsewhere).
fn same_points(mut got: Vec<(f64, f64)>, mut want: Vec<(f64, f64)>) {
    let key = |a: &(f64, f64), b: &(f64, f64)| a.partial_cmp(b).unwrap();
    got.sort_by(key);
    want.sort_by(key);
    assert_eq!(got, want);
}

/// Left, bottom, right, top of all the on-curve nodes.
fn extent(shapes: &[Shape]) -> (f64, f64, f64, f64) {
    let pts: Vec<(f64, f64)> = on_curve(shapes).into_iter().flatten().collect();
    let xs = pts.iter().map(|p| p.0);
    let ys = pts.iter().map(|p| p.1);
    (
        xs.clone().fold(f64::MAX, f64::min),
        ys.clone().fold(f64::MAX, f64::min),
        xs.fold(f64::MIN, f64::max),
        ys.fold(f64::MIN, f64::max),
    )
}

#[test]
fn two_paths_land_with_their_coordinates_flipped_upright() {
    // The ticket's check: an SVG with two paths gives a layer with two paths. Kept as
    // is, x stays and y flips (SVG y 20 is font y -20).
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
        <path d="M10 20 L110 20 L110 220 L10 220 Z" fill="#000"/>
        <path d="M200 50 L260 50 L230 120 Z" fill="#000"/>
    </svg>"##;
    let (shapes, warnings) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
    assert!(warnings.is_empty(), "{warnings:?}");
    assert_eq!(shapes.len(), 2);
    let paths = on_curve(&shapes);
    same_points(
        paths[0].clone(),
        vec![
            (10.0, -20.0),
            (110.0, -20.0),
            (110.0, -220.0),
            (10.0, -220.0),
        ],
    );
    same_points(
        paths[1].clone(),
        vec![(200.0, -50.0), (260.0, -50.0), (230.0, -120.0)],
    );

    // Keep size at origin: the same drawing, its bottom-left corner moved to 0, 0.
    let (shapes, _) = svg_shapes(svg, Placement::KeepSizeAtOrigin, 700.0).unwrap();
    assert_eq!(extent(&shapes), (0.0, 0.0, 250.0, 200.0));
    // Fit cap height: scaled so it's 700 tall (x3.5), on the baseline.
    let (shapes, _) = svg_shapes(svg, Placement::FitCapHeight, 700.0).unwrap();
    assert_eq!(extent(&shapes), (0.0, 0.0, 875.0, 700.0));
}

#[test]
fn transforms_on_groups_and_paths_are_applied() {
    // A group moved by (100, 50) and doubled, holding a square and a square turned
    // 90° about its own corner.
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">
        <g transform="translate(100 50) scale(2)">
            <rect x="0" y="0" width="10" height="10" fill="#000"/>
            <path d="M20 0 L40 0 L40 10 L20 10 Z" transform="rotate(90 20 0)" fill="#000"/>
        </g>
    </svg>"##;
    let (shapes, _) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
    assert_eq!(shapes.len(), 2);
    let paths = on_curve(&shapes);
    same_points(
        paths[0].clone(),
        vec![
            (100.0, -50.0),
            (120.0, -50.0),
            (120.0, -70.0),
            (100.0, -70.0),
        ],
    );
    // Turned: (20,0)-(40,0)-(40,10)-(20,10) becomes x 10..20, y 0..20 in the group,
    // then doubled and moved.
    same_points(
        paths[1].clone(),
        vec![
            (120.0, -50.0),
            (120.0, -90.0),
            (140.0, -90.0),
            (140.0, -50.0),
        ],
    );
}

#[test]
fn a_compound_path_keeps_its_counter() {
    // One path element, two sub-paths: an O with its hole (even-odd), as Illustrator
    // writes compound paths.
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
        <path fill-rule="evenodd" fill="#000"
              d="M0 0 H200 V300 H0 Z M50 50 H150 V250 H50 Z"/>
    </svg>"##;
    let (shapes, _) = svg_shapes(svg, Placement::KeepSizeAtOrigin, 700.0).unwrap();
    assert_eq!(shapes.len(), 2, "outer contour and counter");
    let paths = on_curve(&shapes);
    same_points(
        paths[0].clone(),
        vec![(0.0, 0.0), (200.0, 0.0), (200.0, 300.0), (0.0, 300.0)],
    );
    same_points(
        paths[1].clone(),
        vec![(50.0, 50.0), (150.0, 50.0), (150.0, 250.0), (50.0, 250.0)],
    );
    // The counter runs the other way round, so it stays a hole in the font.
    let signed_area = |pts: &[(f64, f64)]| {
        pts.iter()
            .zip(pts.iter().cycle().skip(1))
            .map(|(a, b)| a.0 * b.1 - b.0 * a.1)
            .sum::<f64>()
    };
    let (outer, inner) = (signed_area(&paths[0]), signed_area(&paths[1]));
    assert!(outer * inner < 0.0, "{outer} {inner}");
}

#[test]
fn illustrator_clipboard_svg_with_css_classes() {
    // What Illustrator puts on the clipboard: a prolog, a <style> with classes, a
    // polygon and a compound path, sizes in pixels.
    let svg = r##"<?xml version="1.0" encoding="UTF-8"?>
<svg id="Layer_1" xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 120 160">
  <defs>
    <style>
      .st0 { fill: #231f20; }
      .st1 { fill: none; stroke: #000; stroke-miterlimit: 10; }
    </style>
  </defs>
  <polygon class="st0" points="0 160 60 0 120 160 90 160 60 80 30 160 0 160"/>
  <line class="st1" x1="0" y1="10" x2="120" y2="10"/>
</svg>"##;
    let (shapes, warnings) = svg_shapes(svg, Placement::KeepSizeAtOrigin, 700.0).unwrap();
    // The filled polygon comes in; the stroked guide line is left out, and said so.
    assert_eq!(shapes.len(), 1);
    assert!(
        warnings.iter().any(|w| w.contains("stroked path")),
        "{warnings:?}"
    );
    assert_eq!(extent(&shapes), (0.0, 0.0, 120.0, 160.0));
}

#[test]
fn figma_clipboard_svg_with_a_clip_group() {
    // Figma wraps frames in a clip-path group and defines the clip rectangle in
    // <defs>: the clip isn't an outline of its own.
    let svg = r##"<svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
<g clip-path="url(#clip0_1_2)">
<path d="M8 8H56V56H8V8Z" fill="black"/>
<path fill-rule="evenodd" clip-rule="evenodd" d="M20 20H44V44H20V20Z" fill="white"/>
</g>
<defs>
<clipPath id="clip0_1_2">
<rect width="64" height="64" fill="white"/>
</clipPath>
</defs>
</svg>"##;
    let (shapes, _) = svg_shapes(svg, Placement::KeepAsIs, 700.0).unwrap();
    // Both filled paths (white fill is still a filled outline); no clip rectangle.
    assert_eq!(shapes.len(), 2);
    assert_eq!(extent(&shapes), (8.0, -56.0, 56.0, -8.0));
}

#[test]
fn physical_units_are_scaled_to_pixels() {
    // 10 mm wide with a 10-unit view box: one unit is a millimetre, 96/25.4 pixels.
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="20mm" viewBox="0 0 10 20">
        <rect width="10" height="20" fill="#000"/>
    </svg>"##;
    let (shapes, _) = svg_shapes(svg, Placement::KeepSizeAtOrigin, 700.0).unwrap();
    let (l, b, r, t) = extent(&shapes);
    assert_eq!((l, b), (0.0, 0.0));
    assert!(
        (r - 37.8).abs() < 0.05 && (t - 75.59).abs() < 0.05,
        "{r} {t}"
    );
}

#[test]
fn eps_text_pastes_like_svg() {
    // A minimal EPS as vector editors copy it: a prolog, then a filled triangle.
    // PostScript's y already points up, so nothing flips.
    let eps = b"%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 100 100\n%%EndProlog\n\
newpath 0 0 moveto 100 0 lineto 50 80 lineto closepath fill\n%%EOF\n";
    let (svg, warnings) = eps_to_svg(eps).unwrap();
    assert!(warnings.is_empty(), "{warnings:?}");
    assert!(svg.contains("<svg"));
    assert_eq!(VectorKind::of("", eps), Some(VectorKind::Eps));
    let (shapes, _) =
        vector_shapes(VectorKind::Eps, eps, Placement::KeepSizeAtOrigin, 700.0).unwrap();
    assert_eq!(shapes.len(), 1);
    same_points(
        on_curve(&shapes)[0].clone(),
        vec![(0.0, 0.0), (100.0, 0.0), (50.0, 80.0)],
    );
}

#[test]
fn text_with_nothing_to_paste_is_refused() {
    // Not vector data at all, and an SVG with only a stroke.
    assert!(svg_shapes("just some words", Placement::KeepAsIs, 700.0).is_err());
    let stroke = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
        <line x1="0" y1="0" x2="10" y2="10" stroke="#000"/></svg>"##;
    let err = svg_shapes(stroke, Placement::KeepAsIs, 700.0).unwrap_err();
    assert!(err.contains("no filled outlines"), "{err}");
}
