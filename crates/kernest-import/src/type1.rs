//! Type 1 fonts (`.pfb`, SMO-477): outlines, stem hints, widths, names and code
//! points. Their kerning is in a separate AFM file (File > Import Metrics).

use std::collections::HashSet;

use kernest_core::{glyphdata, Codepoint, Font, Glyph, Layer, Master, Metrics};
use skrifa::outline::pen::PathElement;
use skrifa::raw::ps::type1::Type1Font;
use skrifa::GlyphId;

use crate::compiled::{font_shell, parse_version, shapes_from, StemSink};
use crate::{master_id, Imported};

pub(crate) fn import(data: &[u8]) -> Result<Imported, String> {
    let font =
        Type1Font::new(data).map_err(|_| "this Type 1 font couldn't be read.".to_string())?;
    let upm = u16::try_from(font.upem())
        .ok()
        .filter(|&u| u > 0)
        .ok_or("the font has an invalid units-per-em value.")?;
    let mut warnings = Vec::new();
    let master = master_id(0);
    let mut glyphs = Vec::new();
    let mut used_names = HashSet::new();
    let mut used_codes = HashSet::new();
    let mut failed = 0usize;
    let mut hinted = 0usize;
    for gid in 0..font.num_glyphs() {
        let id = GlyphId::new(gid);
        let mut name = font
            .glyph_name(id)
            .map(str::to_string)
            .unwrap_or_else(|| format!("gid{gid}"));
        if !used_names.insert(name.clone()) {
            name = format!("{name}.gid{gid}");
            used_names.insert(name.clone());
        }
        let unicodes: Vec<Codepoint> = glyphdata::codepoint_for_name(&name)
            .filter(|cp| used_codes.insert(*cp))
            .map(Codepoint)
            .into_iter()
            .collect();
        let mut elems: Vec<PathElement> = Vec::new();
        let width = match font.draw(id, None, &mut elems) {
            Ok(w) => w,
            Err(_) => {
                failed += 1;
                elems.clear();
                None
            }
        };
        let mut layer = Layer::new(&master, f64::from(width.unwrap_or(0.0)).round());
        layer.shapes = shapes_from(&elems);
        let mut stems = StemSink(Vec::new());
        if font.evaluate_charstring(id, &mut stems).is_ok() && !stems.0.is_empty() {
            hinted += 1;
            layer.hints = stems.0;
        }
        let mut g = Glyph::new(name, unicodes);
        g.layers.push(layer);
        glyphs.push(g);
    }
    if failed > 0 {
        warnings.push(format!(
            "Glyphs that couldn't be drawn and are empty: {failed}."
        ));
    }
    if hinted == 1 {
        warnings.push("PostScript hints were imported for 1 glyph.".into());
    } else if hinted > 1 {
        warnings.push(format!(
            "PostScript hints were imported for {hinted} glyphs."
        ));
    }

    // A Type 1 font states no vertical metrics: measure them from the letters.
    let d = Metrics::default();
    let scale = f64::from(upm) / 1000.0;
    let edge = |name: &str, top: bool| -> Option<f64> {
        let g = glyphs.iter().find(|g| g.name == name)?;
        g.layers[0]
            .shapes
            .iter()
            .filter_map(|s| match s {
                kernest_core::Shape::Path(p) => Some(&p.nodes),
                _ => None,
            })
            .flatten()
            .map(|n| n.y)
            .reduce(if top { f64::max } else { f64::min })
    };
    let metrics = Metrics {
        ascender: edge("b", true)
            .or_else(|| edge("d", true))
            .unwrap_or(d.ascender * scale),
        cap_height: edge("H", true).unwrap_or(d.cap_height * scale),
        x_height: edge("x", true).unwrap_or(d.x_height * scale),
        descender: edge("p", false)
            .or_else(|| edge("q", false))
            .unwrap_or(d.descender * scale),
        italic_angle: -f64::from(font.italic_angle()),
    };
    warnings.push(
        "A Type 1 font states no vertical metrics; they were measured from its letters.".into(),
    );
    warnings.push(
        "A Type 1 font keeps its kerning in an AFM file; bring it in with File > Import Metrics."
            .into(),
    );

    let (version_major, version_minor) = parse_version(None);
    let mut info = font_shell(
        font.family_name()
            .or_else(|| font.full_name())
            .or_else(|| font.name())
            .unwrap_or("Untitled")
            .to_string(),
        upm,
    );
    info.version_major = version_major;
    info.version_minor = version_minor;
    let mut out = Font {
        info,
        axes: Vec::new(),
        masters: vec![Master {
            linked: None,
            id: master,
            name: font.weight().unwrap_or("Regular").to_string(),
            location: Default::default(),
            metrics,
            guides: Vec::new(),
            alignment_zones: Vec::new(),
            stems: Vec::new(),
            vertical: Default::default(),
            custom_parameters: Vec::new(),
            icon_name: None,
        }],
        instances: Vec::new(),
        glyphs,
        kerning: Default::default(),
        kerning_rtl: Default::default(),
        kerning_vertical: Default::default(),
        features: String::new(),
        notes: String::new(),
        feature_settings: Default::default(),
        palettes: Vec::new(),
        master_palettes: Default::default(),
        filters: Vec::new(),
        variable_fonts: Vec::new(),
        export_presets: Vec::new(),
    };
    // As for other compiled fonts: nothing is generated that the font didn't have.
    out.feature_settings.off = kernest_core::features::available(&out);
    Ok(Imported {
        font: out,
        warnings,
    })
}
