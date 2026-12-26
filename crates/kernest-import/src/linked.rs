//! `Import Font` and `Import Master` (Handbook, Appendix › Custom Parameters): the
//! glyphs and masters a font takes from other Glyphs files. `Import Font` is
//! `{Path = "…";}` or a plain path; `Import Master` is `{Master = "…"; Path = "…";}`.
//! A relative path starts at the folder of the font that names it. A linked file's
//! own links are not followed.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use kernest_core::{Font, Glyph, Layer};

const IMPORT_FONT: &str = "Import Font";
const IMPORT_MASTER: &str = "Import Master";

/// The `Path` and `Master` of a parameter value as the file holds it.
fn target(value: &str) -> (Option<String>, Option<String>) {
    let value = value.trim();
    let text = |p: &glyphs_reader::Plist, key: &str| {
        p.get(key)
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .filter(|v| !v.is_empty())
    };
    if value.starts_with('{') {
        return match glyphs_reader::Plist::parse(value) {
            Ok(p) => (text(&p, "Path"), text(&p, "Master")),
            Err(_) => (None, None),
        };
    }
    let path = value.trim_matches('"').trim();
    ((!path.is_empty()).then(|| path.to_string()), None)
}

/// The linked file `named` in the font at `from`. Network paths are refused: a font
/// must not make Kernest contact another computer just by being opened.
fn resolve(from: &Path, named: &str) -> Result<PathBuf, String> {
    // Windows takes either slash, in any mix, at the start of a network path.
    let mut start = named.chars().map(|c| c == '\\' || c == '/');
    if start.next() == Some(true) && start.next() == Some(true) {
        return Err("network paths aren't opened".into());
    }
    let path = from.parent().unwrap_or(Path::new("")).join(named);
    let glyphs = path.extension().is_some_and(|e| {
        e.eq_ignore_ascii_case("glyphs") || e.eq_ignore_ascii_case("glyphspackage")
    });
    if !glyphs {
        return Err("only .glyphs and .glyphspackage files can be linked".into());
    }
    if !path.exists() {
        return Err("the file doesn't exist".into());
    }
    Ok(path)
}

/// Adds what the parameters of `font`, saved at `from`, name. What can't be read
/// is reported and left out; the parameters stay as they are.
pub fn link(font: &mut Font, from: &Path, warnings: &mut Vec<String>) {
    let wanted = |name: &str| -> Vec<String> {
        font.info
            .custom_parameters
            .iter()
            .filter(|p| !p.disabled && p.name == name)
            .map(|p| p.value.clone())
            .collect()
    };
    // Masters first, so linked glyphs get layers for linked masters too.
    let (masters, fonts) = (wanted(IMPORT_MASTER), wanted(IMPORT_FONT));
    let mut files: HashMap<PathBuf, Font> = HashMap::new();
    for (parameter, value) in masters
        .iter()
        .map(|v| (IMPORT_MASTER, v))
        .chain(fonts.iter().map(|v| (IMPORT_FONT, v)))
    {
        let (Some(named), master) = target(value) else {
            warnings.push(format!("{parameter}: the parameter names no file."));
            continue;
        };
        let read = resolve(from, &named).and_then(|path| {
            if !files.contains_key(&path) {
                let imported = crate::glyphs::import(&path)?;
                files.insert(path.clone(), imported.font);
            }
            Ok(path)
        });
        let other = match read {
            Ok(path) => &files[&path],
            Err(why) => {
                warnings.push(format!("{parameter} \"{named}\" wasn't loaded: {why}."));
                continue;
            }
        };
        if other.info.units_per_em != font.info.units_per_em {
            warnings.push(format!(
                "{parameter} \"{named}\" has {} units per em and this font {}; nothing is scaled.",
                other.info.units_per_em, font.info.units_per_em
            ));
        }
        if parameter == IMPORT_FONT {
            link_glyphs(font, other, &named);
        } else if let Err(why) = link_master(font, other, &named, master.as_deref()) {
            warnings.push(format!("{IMPORT_MASTER} \"{named}\" wasn't loaded: {why}."));
        }
    }
    fill_layers(font, warnings);
}

/// Empty layers where a linked file had none, for its master or its glyph: every
/// glyph needs one for every master.
fn fill_layers(font: &mut Font, warnings: &mut Vec<String>) {
    let masters: Vec<(String, bool)> = font
        .masters
        .iter()
        .map(|m| (m.id.clone(), m.linked.is_some()))
        .collect();
    let mut filled = 0;
    for g in &mut font.glyphs {
        let width = g.layers.first().map_or(600.0, |l| l.width);
        let before = filled;
        for (id, linked) in &masters {
            if (*linked || g.linked.is_some()) && g.layer(id).is_none() {
                g.layers.push(Layer::new(id, width));
                filled += 1;
            }
        }
        if filled > before {
            // Master layers first, in master order.
            g.layers.sort_by_key(|l| {
                let master = l.is_master();
                (
                    !master,
                    master.then(|| masters.iter().position(|m| m.0 == l.master_id)),
                )
            });
        }
    }
    if filled > 0 {
        warnings.push(format!(
            "Linked files had no outline for some glyphs and masters; {filled} empty layers were added."
        ));
    }
}

/// `layer` moved to the master `to`, with the id of a brace or bracket layer to match.
fn moved(layer: &Layer, to: &str) -> Layer {
    let mut out = layer.clone();
    out.master_id = to.to_string();
    if let Some(id) = &mut out.id {
        if let Some((_, n)) = id.split_once('~') {
            *id = format!("{to}~{n}");
        }
    }
    out
}

/// Every glyph of `other` whose name `font` lacks. Its masters are matched to the
/// font's by name, else by position.
fn link_glyphs(font: &mut Font, other: &Font, from: &str) {
    let pairs: Vec<(String, String)> = font
        .masters
        .iter()
        .enumerate()
        .filter_map(|(i, m)| {
            let theirs = other
                .masters
                .iter()
                .find(|o| o.name == m.name)
                .or_else(|| other.masters.get(i))?;
            Some((theirs.id.clone(), m.id.clone()))
        })
        .collect();
    let mut names: HashSet<String> = font.glyphs.iter().map(|g| g.name.clone()).collect();
    let mut taken: HashSet<_> = font
        .glyphs
        .iter()
        .flat_map(|g| g.unicodes.iter().map(|u| u.0))
        .collect();
    for g in &other.glyphs {
        if !names.insert(g.name.clone()) {
            continue;
        }
        let mut glyph: Glyph = g.clone();
        glyph.linked = Some(from.to_string());
        glyph.locked = true;
        glyph.unicodes.retain(|u| taken.insert(u.0));
        glyph.layers = pairs
            .iter()
            .flat_map(|(theirs, ours)| {
                g.layers
                    .iter()
                    .filter(move |l| &l.master_id == theirs)
                    .map(move |l| moved(l, ours))
            })
            .collect();
        font.glyphs.push(glyph);
    }
}

/// The master of `other` named `name` (or its first), with the layers and kerning
/// that go with it. Axis values are matched by tag.
fn link_master(
    font: &mut Font,
    other: &Font,
    from: &str,
    name: Option<&str>,
) -> Result<(), String> {
    let source = match name {
        Some(n) => other
            .masters
            .iter()
            .find(|m| m.name == n)
            .ok_or_else(|| format!("it has no master named \"{n}\""))?,
        None => other.masters.first().ok_or("it has no masters")?,
    };
    let mut master = source.clone();
    master.id = (1..)
        .map(|n| format!("m{n:02}"))
        .find(|id| font.master(id).is_none())
        .expect("an unused id");
    master.linked = Some(from.to_string());
    master
        .location
        .retain(|tag, _| font.axes.iter().any(|a| &a.tag == tag));
    for axis in &font.axes {
        master
            .location
            .entry(axis.tag.clone())
            .or_insert(axis.default);
    }
    for g in &mut font.glyphs {
        let Some(theirs) = other.glyph(&g.name) else {
            continue;
        };
        for l in theirs.layers.iter().filter(|l| l.master_id == source.id) {
            g.layers.push(moved(l, &master.id));
        }
    }
    for (mine, theirs) in [
        (&mut font.kerning, &other.kerning),
        (&mut font.kerning_rtl, &other.kerning_rtl),
        (&mut font.kerning_vertical, &other.kerning_vertical),
    ] {
        if let Some(pairs) = theirs.get(&source.id) {
            mine.insert(master.id.clone(), pairs.clone());
        }
    }
    font.masters.push(master);
    Ok(())
}
