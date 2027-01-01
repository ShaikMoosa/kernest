//! Importing font sources from other editors into Kernest.
//!
//! - Glyphs: `.glyphs` (Glyphs 2 and 3) and `.glyphspackage`, read with glyphs-reader.
//! - UFO: a single `.ufo` (one master) or a `.designspace` with its UFO sources, read with norad.
//!
//! Anything Kernest can't represent yet (brace and bracket layers, sparse sources,
//! non-kerning groups…) is left out and listed in [`Imported::warnings`].

mod compiled;
mod feadecompile;
mod glyphs;
mod glyphs2;
mod glyphs4;
mod glyphs_package;
mod glyphs_stroke;
mod glyphs_write;
mod inplace;
mod linked;
mod metrics;
mod plist;
mod project;
mod svg;
mod truetype;
mod type1;
mod ufo;
mod ufo_inplace;
mod vector;
mod woff2;

pub use compiled::collection_faces;
pub use glyphs::ttfautohint_options;
pub use glyphs_package::write_package as write_glyphs_package;
pub use glyphs_write::{glyphs_source, glyphs_source_as, write_glyphs};
pub use inplace::{losses, InPlace, Saved};
pub use metrics::{
    apply_metrics, apply_metrics_to, from_font, parse_afm, parse_metrics, write_metrics, KeepSide,
    Scope as MetricsScope, SourceMetrics,
};
pub use project::{
    open_project, open_source, project_source, read_project, relative_path, resolve, write_project,
    GlyphsProject, OpenedProject,
};
pub use svg::{outline_svg, svg_shapes, Placement};
pub use ufo_inplace::UfoInPlace;
pub use vector::{
    eps_to_svg, outline_pdf, outline_pdf_page, pdf_page_box, pdf_to_svg, vector_shapes, VectorKind,
};
pub use woff2::decode as decode_woff2;

/// Checks that `text` is a value Glyphs can read (a number, a string, a list in
/// parentheses or a dictionary in braces), as typed into Font Info › Custom parameters.
pub fn check_parameter_value(name: &str, text: &str) -> Result<(), String> {
    glyphs_reader::Plist::parse(text)
        .map(|_| ())
        .map_err(|_| format!("{name}: the value isn't one Glyphs can read. Use a number, \"text in quotes\", a list (a, b) or a dictionary {{key = value;}}."))
}

use std::collections::BTreeMap;
use std::path::Path;

use kernest_core::{Font, Glyph, KernPair, Layer};
use serde::Serialize;

/// The result of an import: the converted font plus what was left out or changed.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub font: Font,
    pub warnings: Vec<String>,
}

/// File types that can be imported, for file dialogs.
pub const EXTENSIONS: [&str; 10] = [
    "glyphs",
    "glyphspackage",
    "glyphsproject",
    "ufo",
    "designspace",
    "otf",
    "ttf",
    "ttc",
    "pfb",
    "woff2",
];

/// Imports a font source (`.glyphs`, `.glyphspackage`, `.ufo`, `.designspace`) or a
/// compiled font (`.otf`, `.ttf`, `.ttc`, `.pfb`, `.woff2`). A collection opens its
/// first font.
pub fn import(path: &Path) -> Result<Imported, String> {
    import_face(path, 0)
}

/// [`import`], opening font number `face` of a collection (see [`collection_faces`]).
pub fn import_face(path: &Path, face: u32) -> Result<Imported, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if EXTENSIONS.contains(&ext.as_str()) && !path.exists() {
        return Err(format!("\"{}\" doesn't exist.", path.display()));
    }
    let mut imported = match ext.as_str() {
        "glyphs" | "glyphspackage" => {
            let mut imported = glyphs::import(path)?;
            // Before `finish`, which drops kerning with glyphs that aren't there.
            linked::link(&mut imported.font, path, &mut imported.warnings);
            imported
        }
        "ufo" => ufo::import_ufo(path)?,
        "designspace" => ufo::import_designspace(path)?,
        "otf" | "ttf" | "ttc" | "pfb" | "woff2" => compiled::import_compiled_face(path, face)?,
        // SMO-67: a project opens its font with the project's instances.
        // (its font was checked when it was imported).
        "glyphsproject" => return project::open_project(path).map(|p| p.imported),
        _ => {
            let kinds = ".glyphs, .glyphspackage, .glyphsproject, .ufo, .designspace, .otf, .ttf, .ttc, .pfb and .woff2";
            return Err(format!(
                "Kernest can import {kinds} files, not \"{}\".",
                path.display()
            ));
        }
    };
    finish(&mut imported);
    imported
        .font
        .validate()
        .map_err(|e| format!("the imported font is not valid: {e}"))?;
    Ok(imported)
}

/// Opens a `.kernest` package and what its parameters link, with what couldn't be
/// linked.
pub fn open_package(dir: &Path) -> Result<(kernest_core::Font, Vec<String>), String> {
    let mut font = kernest_core::package::open(dir).map_err(|e| e.to_string())?;
    let mut warnings = Vec::new();
    linked::link(&mut font, dir, &mut warnings);
    Ok((font, warnings))
}

/// Master ids in Kernest are short and stable: m01, m02, …
fn master_id(i: usize) -> String {
    format!("m{:02}", i + 1)
}

/// Fixes up what every importer needs: a layer for every master (empty if the
/// source had none), components that point at real glyphs, and kerning that only
/// uses glyphs and groups that exist.
fn finish(imp: &mut Imported) {
    let font = &mut imp.font;
    let names: std::collections::HashSet<String> =
        font.glyphs.iter().map(|g| g.name.clone()).collect();
    let mut missing_layers = Vec::new();
    let mut missing_components = BTreeMap::<String, usize>::new();
    let default_id = font.masters[0].id.clone();
    let master_ids: Vec<String> = font.masters.iter().map(|m| m.id.clone()).collect();
    for g in &mut font.glyphs {
        let fallback = g
            .layer(&default_id)
            .or_else(|| g.layers.first())
            .map(|l| l.width)
            .unwrap_or(600.0);
        for id in &master_ids {
            if g.layer(id).is_none() {
                g.layers.push(Layer::new(id, fallback));
                missing_layers.push(g.name.clone());
            }
        }
        g.layers.retain(|l| master_ids.contains(&l.master_id));
        // Master layers first, in master order; brace and bracket layers after them.
        g.layers.sort_by_key(|l| {
            let master = l.is_master();
            (
                !master,
                master.then(|| master_ids.iter().position(|m| *m == l.master_id)),
            )
        });
        // Components on missing glyphs are kept as placeholders (SMO-88).
        for l in &g.layers {
            for s in &l.shapes {
                if let kernest_core::Shape::Component { base, .. } = s {
                    if !names.contains(base) {
                        *missing_components.entry(base.clone()).or_default() += 1;
                    }
                }
            }
        }
    }
    missing_layers.dedup();
    if !missing_layers.is_empty() {
        imp.warnings.push(format!(
            "{} glyph{} had no outline for some masters and got empty layers there: {}",
            missing_layers.len(),
            plural(missing_layers.len()),
            list(&missing_layers)
        ));
    }
    if !missing_components.is_empty() {
        let names: Vec<String> = missing_components.into_keys().collect();
        imp.warnings.push(format!(
            "Components refer to missing glyphs and show as placeholders until those glyphs are added: {}",
            list(&names)
        ));
    }

    // Kerning: drop pairs whose sides don't exist.
    let lefts: std::collections::HashSet<String> = font
        .glyphs
        .iter()
        .filter_map(|g| g.right_group.as_ref().map(|r| format!("@{r}")))
        .chain(names.iter().cloned())
        .collect();
    let rights: std::collections::HashSet<String> = font
        .glyphs
        .iter()
        .filter_map(|g| g.left_group.as_ref().map(|r| format!("@{r}")))
        .chain(names.iter().cloned())
        .collect();
    // A zero pair with a glyph on either side is an exception that cancels group
    // kerning, so it stays; a zero pair between two groups does nothing.
    let mut dropped = 0;
    for pairs in font.kerning.values_mut() {
        let before = pairs.len();
        pairs.retain(|p| {
            let groups = p.left.starts_with('@') && p.right.starts_with('@');
            lefts.contains(&p.left) && rights.contains(&p.right) && !(groups && p.value == 0.0)
        });
        dropped += before - pairs.len();
    }
    font.kerning.retain(|_, v| !v.is_empty());
    if dropped > 0 {
        imp.warnings.push(format!(
            "{dropped} kerning pair{} referred to missing glyphs or groups (or were zero) and were left out.",
            plural(dropped)
        ));
    }
}

fn plural(n: usize) -> &'static str {
    if n == 1 {
        ""
    } else {
        "s"
    }
}

/// A short, readable list: the first eight names and "…" if there are more.
fn list(names: &[String]) -> String {
    let mut s = names.iter().take(8).cloned().collect::<Vec<_>>().join(", ");
    if names.len() > 8 {
        s.push_str(&format!(" and {} more", names.len() - 8));
    }
    s
}

/// Sets a glyph's kerning group for one side, warning when it already has a different one.
fn set_group(glyph: &mut Glyph, left_side_of_pair: bool, group: &str, warnings: &mut Vec<String>) {
    let slot = if left_side_of_pair {
        &mut glyph.right_group
    } else {
        &mut glyph.left_group
    };
    match slot {
        Some(existing) if existing != group => warnings.push(format!(
            "\"{}\" is in two kerning groups for the same side (\"{existing}\" and \"{group}\"); kept \"{existing}\".",
            glyph.name
        )),
        _ => *slot = Some(group.to_string()),
    }
}

/// Collects kerning pairs, sorted for stable files.
fn sorted_pairs(mut pairs: Vec<KernPair>) -> Vec<KernPair> {
    pairs.sort_by(|a, b| (&a.left, &a.right).cmp(&(&b.left, &b.right)));
    pairs
}
