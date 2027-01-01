//! Paste Special: whole glyphs (every master's layer) copied from one font into another.
//!
//! Master layers pair up by position in the master list, so a copy from a font with
//! different master ids still lands on the right masters; brace, bracket and smart
//! layers match by their position in the design space. Pasting as components adds any
//! copied glyph the font lacks (a name clash gets `.001`) and references it.

use crate::model::{Font, Glyph, Layer, Shape, IDENTITY};

type R<T> = Result<T, String>;

const LOCKED: &str = "This glyph is locked. Unlock it to edit.";

/// The copied layer that belongs on `target`, or `None` to leave the target as it is.
fn source_for<'a>(font: &Font, target: &Layer, clip: &'a Glyph) -> Option<&'a Layer> {
    if target.is_master() {
        let idx = font.masters.iter().position(|m| m.id == target.master_id)?;
        clip.layers.iter().filter(|l| l.is_master()).nth(idx)
    } else {
        clip.layers.iter().find(|l| {
            !l.is_master()
                && l.location == target.location
                && l.bracket == target.bracket
                && l.smart == target.smart
        })
    }
}

/// The target glyph with the copied outlines, widths, anchors and metrics keys on every
/// layer that has a counterpart; its own guides and background stay.
fn replace_layers(font: &Font, target: &Glyph, clip: &Glyph) -> Glyph {
    let mut g = target.clone();
    for l in &mut g.layers {
        if let Some(src) = source_for(font, l, clip) {
            let mut next = src.clone();
            next.master_id = l.master_id.clone();
            next.id = l.id.clone();
            next.guides = l.guides.clone();
            next.background = l.background.clone();
            *l = next;
        }
    }
    g
}

/// Re-points a copied glyph's layers at this font's masters, by position; layers of
/// masters this font does not have are dropped.
fn remap_masters(g: &mut Glyph, font: &Font) {
    let src: Vec<String> = g
        .layers
        .iter()
        .filter(|l| l.is_master())
        .map(|l| l.master_id.clone())
        .collect();
    let mut kept = Vec::new();
    for mut l in g.layers.drain(..) {
        if let Some(i) = src.iter().position(|m| *m == l.master_id) {
            if i < font.masters.len() {
                l.master_id = font.masters[i].id.clone();
                kept.push(l);
            }
        }
    }
    g.layers = kept;
}

/// Glyph › Duplicate Glyph: a copy of each glyph right after it, named `a.001`
/// (then `.002`, …), without its Unicode values so the original keeps them.
/// Returns the font and the new names.
pub fn duplicate(font: &Font, names: &[String]) -> Result<(Font, Vec<String>), String> {
    let mut f = font.clone();
    let mut added = Vec::new();
    for name in names {
        let i = f
            .glyphs
            .iter()
            .position(|g| &g.name == name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        let mut copy = f.glyphs[i].clone();
        copy.name = unique_name(&f, name);
        copy.unicodes.clear();
        copy.production_name = None;
        copy.locked = false;
        copy.linked = None;
        added.push(copy.name.clone());
        f.glyphs.insert(i + 1, copy);
    }
    Ok((f, added))
}

/// A free name for a copied glyph: `base`, then `base.001`, `base.002`, …
fn unique_name(font: &Font, base: &str) -> String {
    if font.glyph(base).is_none() {
        return base.to_string();
    }
    for i in 1..1000 {
        let n = format!("{base}.{i:03}");
        if font.glyph(&n).is_none() {
            return n;
        }
    }
    format!("{base}.999")
}

/// Paste into glyphs of the same name; copied glyphs the font lacks are ignored.
pub fn paste_same_named(font: &Font, glyphs: &[Glyph]) -> R<Font> {
    let mut f = font.clone();
    for clip in glyphs {
        let Some(t) = f.glyph_mut(&clip.name) else {
            continue;
        };
        if t.locked {
            return Err(LOCKED.to_string());
        }
        *t = replace_layers(font, t, clip);
    }
    Ok(f)
}

/// Paste onto the selected glyphs in order, keeping their names and code points.
/// Extra copied glyphs or extra selected glyphs are left alone.
pub fn paste_into_selection(font: &Font, targets: &[String], glyphs: &[Glyph]) -> R<Font> {
    let mut f = font.clone();
    for (name, clip) in targets.iter().zip(glyphs) {
        let t = f
            .glyph_mut(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        if t.locked {
            return Err(LOCKED.to_string());
        }
        *t = replace_layers(font, t, clip);
    }
    Ok(f)
}

/// Add the copied glyphs as components of every target glyph, in every layer. A copied
/// glyph the font already has is referenced as it is; a missing one is added first.
pub fn paste_as_components(font: &Font, targets: &[String], glyphs: &[Glyph]) -> R<Font> {
    let mut f = font.clone();
    let mut bases: Vec<String> = Vec::new();
    let mut added: Vec<String> = Vec::new();
    for clip in glyphs {
        // A name this paste already added clashes too, so two copies of one missing
        // glyph become `name` and `name.001` rather than one shared base.
        let name = if f.glyph(&clip.name).is_some() && !added.contains(&clip.name) {
            clip.name.clone()
        } else {
            let n = unique_name(&f, &clip.name);
            let mut g = clip.clone();
            g.name = n.clone();
            g.unicodes.clear();
            remap_masters(&mut g, &f);
            f.glyphs.push(g);
            added.push(n.clone());
            n
        };
        bases.push(name);
    }
    for name in targets {
        let t = f
            .glyph_mut(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        if t.locked {
            return Err(LOCKED.to_string());
        }
        for l in &mut t.layers {
            for b in &bases {
                l.shapes.push(Shape::component(b, IDENTITY));
            }
        }
    }
    Ok(f)
}

/// The glyphs `names` use as components, however deep, without `names` themselves:
/// they travel with a copy so its components find their bases in another font.
pub fn component_bases(font: &Font, names: &[String]) -> Vec<Glyph> {
    let mut seen: std::collections::BTreeSet<&str> = names.iter().map(String::as_str).collect();
    let mut out = Vec::new();
    let mut queue: Vec<&Glyph> = names.iter().filter_map(|n| font.glyph(n)).collect();
    while let Some(g) = queue.pop() {
        for shape in g.layers.iter().flat_map(|l| &l.shapes) {
            if let Shape::Component { base, .. } = shape {
                if let Some(b) = font.glyph(base) {
                    if seen.insert(&b.name) {
                        out.push(b.clone());
                        queue.push(b);
                    }
                }
            }
        }
    }
    out
}

/// Adds a copied glyph the font lacks, with a layer for every master. A code point
/// another glyph has stays with that glyph.
fn add(f: &mut Font, clip: &Glyph) {
    let mut g = clip.clone();
    remap_masters(&mut g, f);
    g.unicodes
        .retain(|u| !f.glyphs.iter().any(|x| x.unicodes.contains(u)));
    g.locked = false;
    g.linked = None;
    let first = g.layers.iter().find(|l| l.is_master()).cloned();
    if let Some(first) = first {
        for m in &f.masters {
            if !g
                .layers
                .iter()
                .any(|l| l.is_master() && l.master_id == m.id)
            {
                let mut l = first.clone();
                l.master_id = m.id.clone();
                l.id = None;
                g.layers.push(l);
            }
        }
    }
    f.glyphs.push(g);
}

/// Adds the component bases the font doesn't have; those it has stay as they are.
pub fn add_missing(font: &Font, bases: &[Glyph]) -> Font {
    let mut f = font.clone();
    for clip in bases {
        if f.glyph(&clip.name).is_none() {
            add(&mut f, clip);
        }
    }
    f
}

/// Edit › Paste: copied glyphs are added, so their components link up again. One
/// whose name is taken by a drawn glyph arrives beside it as `A.001`, without its
/// Unicode values; an empty glyph of the same name is filled.
pub fn paste_glyphs(font: &Font, glyphs: &[Glyph], bases: &[Glyph]) -> R<Font> {
    let mut f = add_missing(font, bases);
    for clip in glyphs {
        let drawn = |g: &Glyph| g.layers.iter().any(|l| !l.shapes.is_empty());
        match f.glyph(&clip.name) {
            None => add(&mut f, clip),
            Some(t) if !drawn(t) => {
                if t.locked {
                    return Err(LOCKED.to_string());
                }
                let next = replace_layers(&f, t, clip);
                if let Some(t) = f.glyph_mut(&clip.name) {
                    *t = next;
                }
            }
            Some(_) => {
                let mut copy = clip.clone();
                copy.name = unique_name(&f, &clip.name);
                copy.unicodes.clear();
                add(&mut f, &copy);
            }
        }
    }
    Ok(f)
}

/// What Paste Special › Parts takes from the copied glyphs.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Parts {
    /// Only this master's layer; `None`: every master.
    pub master_id: Option<String>,
    pub outlines: bool,
    pub anchors: bool,
    pub groups: bool,
    pub metrics_keys: bool,
    pub lsb: bool,
    pub rsb: bool,
    pub width: bool,
}

/// Paste chosen data onto `targets` in order, or onto same-named glyphs when there
/// are none.
pub fn paste_parts(
    font: &Font,
    targets: &[String],
    glyphs: &[Glyph],
    bases: &[Glyph],
    parts: &Parts,
) -> R<Font> {
    // The copied glyphs are measured with their own components at hand.
    let mut source = font.clone();
    source
        .glyphs
        .retain(|g| !glyphs.iter().any(|c| c.name == g.name));
    let source = add_missing(&add_missing(&source, glyphs), bases);
    let mut f = add_missing(font, bases);
    let pairs: Vec<(String, &Glyph)> = if targets.is_empty() {
        glyphs.iter().map(|g| (g.name.clone(), g)).collect()
    } else {
        targets.iter().cloned().zip(glyphs).collect()
    };
    for (name, clip) in pairs {
        let Some(target) = f.glyph(&name).cloned() else {
            continue;
        };
        if target.locked {
            return Err(LOCKED.to_string());
        }
        let masters: Vec<String> = match &parts.master_id {
            Some(m) => vec![m.clone()],
            None => f.masters.iter().map(|m| m.id.clone()).collect(),
        };
        let mut next = target.clone();
        if parts.groups {
            next.left_group = clip.left_group.clone();
            next.right_group = clip.right_group.clone();
        }
        for l in &mut next.layers {
            if !masters.iter().any(|m| l.is_master() && l.master_id == *m) {
                continue;
            }
            let Some(src) = source_for(font, l, clip) else {
                continue;
            };
            if parts.outlines {
                l.shapes = src.shapes.clone();
                l.hints = src.hints.clone();
            }
            if parts.anchors {
                l.anchors = src.anchors.clone();
            }
            if parts.metrics_keys {
                l.metrics_keys = src.metrics_keys.clone();
            }
            if parts.width {
                l.width = src.width;
            }
        }
        if let Some(t) = f.glyph_mut(&name) {
            *t = next;
        }
        if !(parts.lsb || parts.rsb) {
            continue;
        }
        for master in &masters {
            let Some(src) = source.glyph(&clip.name).and_then(|g| {
                g.layers
                    .iter()
                    .find(|l| l.is_master() && l.master_id == *master)
            }) else {
                continue;
            };
            let Some(b) = crate::geometry::bounds(&source, src) else {
                continue;
            };
            let (lsb, rsb) = (b.min_x, src.width - b.max_x);
            f = crate::batch::set_metrics(
                &f,
                std::slice::from_ref(&name),
                master,
                parts.lsb.then_some(lsb),
                parts.rsb.then_some(rsb),
                None,
                false,
            )?
            .0;
            // Setting a sidebearing changes the width: put the copied width back,
            // moving the side that wasn't pasted. With both, the sidebearings win.
            if parts.width && !(parts.lsb && parts.rsb) {
                f = keep_width(&f, &name, master, src.width, parts.rsb)?;
            }
        }
    }
    Ok(f)
}

/// Gives a master layer the width `width`; `keep_right` holds the right sidebearing
/// (the outline moves), otherwise the left one holds.
fn keep_width(font: &Font, name: &str, master: &str, width: f64, keep_right: bool) -> R<Font> {
    let glyphs = [name.to_string()];
    let set = |lsb, width| {
        crate::batch::set_metrics(font, &glyphs, master, lsb, None, width, false).map(|r| r.0)
    };
    if !keep_right {
        return set(None, Some(width));
    }
    let now = font.glyph(name).and_then(|g| {
        g.layers
            .iter()
            .find(|l| l.is_master() && l.master_id == master)
    });
    match now.and_then(|l| Some((l.width, crate::geometry::bounds(font, l)?.min_x))) {
        Some((w, lsb)) => set(Some(lsb + width - w), None),
        None => set(None, Some(width)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    #[test]
    fn pasted_width_survives_a_pasted_sidebearing() {
        let f = sample_font();
        let m = f.masters[0].id.clone();
        let measure = |f: &Font, name: &str| {
            let l = f.glyph(name).unwrap().layer(&m).unwrap();
            let b = crate::geometry::bounds(f, l).unwrap();
            (l.width, b.min_x, l.width - b.max_x)
        };
        let mut clip = clip_of(&f, "H");
        clip.layers[0].width += 137.0;
        let mut from = f.clone();
        *from.glyph_mut("H").unwrap() = clip.clone();
        let (width, lsb, rsb) = measure(&from, "H");
        for (left, right) in [(true, false), (false, true)] {
            let parts = Parts {
                width: true,
                lsb: left,
                rsb: right,
                master_id: Some(m.clone()),
                ..Default::default()
            };
            let out = paste_parts(&f, &["o".into()], &[clip.clone()], &[], &parts).unwrap();
            let got = measure(&out, "o");
            assert!((got.0 - width).abs() < 1e-6, "{got:?}");
            if left {
                assert!((got.1 - lsb).abs() < 1e-6, "{got:?}");
            } else {
                assert!((got.2 - rsb).abs() < 1e-6, "{got:?}");
            }
        }
    }

    #[test]
    fn outlines_and_anchors_are_pasted_separately() {
        let f = sample_font();
        let m = f.masters[0].id.clone();
        let mut clip = clip_of(&f, "H");
        clip.layers[0].anchors = vec![crate::model::Anchor {
            name: "top".into(),
            x: 5.0,
            y: 700.0,
        }];
        let o = f.glyph("o").unwrap().layer(&m).unwrap().clone();
        let paste = |outlines, anchors| {
            let parts = Parts {
                outlines,
                anchors,
                ..Default::default()
            };
            let out = paste_parts(&f, &["o".into()], &[clip.clone()], &[], &parts).unwrap();
            out.glyph("o").unwrap().layer(&m).unwrap().clone()
        };
        let only_anchors = paste(false, true);
        assert_eq!(only_anchors.shapes, o.shapes);
        assert_eq!(only_anchors.anchors, clip.layers[0].anchors);
        let only_outlines = paste(true, false);
        assert_eq!(only_outlines.shapes, clip.layers[0].shapes);
        assert_eq!(only_outlines.anchors, o.anchors);
    }

    fn clip_of(f: &Font, name: &str) -> Glyph {
        f.glyph(name).unwrap().clone()
    }

    #[test]
    fn same_named_paste_replaces_outlines_and_keeps_guides() {
        let mut f = sample_font();
        let m = f.masters[0].id.clone();
        let mut clip = clip_of(&f, "H");
        clip.layers[0].width = 999.0;
        // A guide on the target must survive the paste.
        f.glyph_mut("H").unwrap().layers[0]
            .guides
            .push(crate::model::Guide {
                x: 0.0,
                y: 100.0,
                angle: 0.0,
                name: None,
                locked: false,
                show_measurement: false,
                ..Default::default()
            });
        let out = paste_same_named(&f, &[clip]).unwrap();
        let l = out.glyph("H").unwrap().layer(&m).unwrap();
        assert_eq!(l.width, 999.0);
        assert_eq!(l.guides.len(), 1);
        // A copied glyph the font lacks changes nothing.
        let mut stranger = clip_of(&f, "o");
        stranger.name = "nothere".into();
        let out2 = paste_same_named(&f, &[stranger]).unwrap();
        assert_eq!(out2, f);
    }

    #[test]
    fn selection_paste_keeps_target_names_and_pairs_in_order() {
        let f = sample_font();
        let m = f.masters[0].id.clone();
        let clips = [clip_of(&f, "H"), clip_of(&f, "o")];
        let out = paste_into_selection(&f, &["l".into(), "n".into()], &clips).unwrap();
        assert_eq!(
            out.glyph("l").unwrap().layer(&m).unwrap().width,
            f.glyph("H").unwrap().layer(&m).unwrap().width
        );
        assert_eq!(
            out.glyph("n").unwrap().layer(&m).unwrap().width,
            f.glyph("o").unwrap().layer(&m).unwrap().width
        );
        assert_eq!(
            out.glyph("l").unwrap().unicodes,
            f.glyph("l").unwrap().unicodes
        );
        // More targets than copies: the rest stay as they were.
        let out2 = paste_into_selection(&f, &["l".into(), "n".into()], &clips[..1]).unwrap();
        assert_eq!(out2.glyph("n").unwrap(), f.glyph("n").unwrap());
    }

    #[test]
    fn components_paste_adds_missing_bases_with_suffix_and_references_existing() {
        let f = sample_font();
        let m = f.masters[0].id.clone();
        let mut stranger = clip_of(&f, "o");
        stranger.name = "brandnew".into();
        let clips = [clip_of(&f, "H"), stranger];
        let out = paste_as_components(&f, &["A".into()], &clips).unwrap();
        let a = out.glyph("A").unwrap().layer(&m).unwrap();
        let bases: Vec<&str> = a
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Component { base, .. } => Some(base.as_str()),
                _ => None,
            })
            .collect();
        assert!(
            bases.contains(&"H") && bases.contains(&"brandnew"),
            "{bases:?}"
        );
        assert!(out.glyph("brandnew").is_some());
        // Two copied glyphs with the same missing name: the second gets .001.
        let mut dup = clip_of(&f, "o");
        dup.name = "brandnew".into();
        let out2 = paste_as_components(&f, &["A".into()], &[dup.clone(), dup]).unwrap();
        assert!(out2.glyph("brandnew").is_some() && out2.glyph("brandnew.001").is_some());
        out2.validate().unwrap();
    }

    #[test]
    fn pasting_into_another_font_brings_component_bases() {
        let mut from = sample_font();
        let mut composite = clip_of(&from, "H");
        composite.name = "Hcomp".into();
        composite.unicodes.clear();
        for l in &mut composite.layers {
            l.shapes = vec![Shape::component("H", IDENTITY)];
        }
        from.glyphs.push(composite);
        let bases = component_bases(&from, &["Hcomp".into()]);
        assert_eq!(bases.len(), 1);
        assert_eq!(bases[0].name, "H");

        let mut to = sample_font();
        to.glyphs.retain(|g| g.name != "H");
        to.kerning.clear();
        let out = paste_glyphs(&to, &[clip_of(&from, "Hcomp")], &bases).unwrap();
        assert!(out.glyph("H").is_some() && out.glyph("Hcomp").is_some());
        out.validate().unwrap();
        // A base the font already has is left as it is.
        let mut own = sample_font();
        own.glyph_mut("H").unwrap().layers[0].width = 123.0;
        let out = paste_glyphs(&own, &[clip_of(&from, "Hcomp")], &bases).unwrap();
        assert_eq!(out.glyph("H").unwrap().layers[0].width, 123.0);
    }

    #[test]
    fn locked_targets_refuse_every_mode() {
        let mut f = sample_font();
        f.glyph_mut("H").unwrap().locked = true;
        let clip = clip_of(&f, "o");
        assert!(paste_same_named(
            &f,
            &[{
                let mut c = clip.clone();
                c.name = "H".into();
                c
            }]
        )
        .is_err());
        assert!(paste_into_selection(&f, &["H".into()], std::slice::from_ref(&clip)).is_err());
        assert!(paste_as_components(&f, &["H".into()], &[clip]).is_err());
    }
}
