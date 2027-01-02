//! Anchors: editing them, sensible defaults, and placing components by them.
//!
//! Like the other core edits, every function returns an edited copy of the font; the
//! caller stores it through history so the change can be undone. Alignment is kept
//! separate from the edits so a command can do both in one undo step.

use std::collections::BTreeMap;
use std::collections::{HashMap, HashSet};

use crate::geometry::bounds;
use crate::glyphdata::{self, Category};
use crate::interpolate::check_glyph;
use crate::model::{Anchor, Font, Glyph, Layer, Shape, IDENTITY};

type R<T> = Result<T, String>;

fn no_glyph(glyph: &str) -> String {
    format!("There is no glyph named \"{glyph}\".")
}

fn no_layer(glyph: &str, key: &str) -> String {
    format!("\"{glyph}\" has no layer \"{key}\".")
}

fn check_name(name: &str) -> R<()> {
    if name.is_empty() {
        return Err("An anchor name can't be empty.".into());
    }
    if name.chars().any(char::is_whitespace) {
        return Err("Anchor names can't contain spaces.".into());
    }
    Ok(())
}

/// The layers an "all masters" edit touches: every master and brace layer, but only
/// when a master layer is edited and the glyph is compatible across masters.
fn target_keys(font: &Font, glyph: &str, key: &str, all_masters: bool) -> R<Vec<String>> {
    let g = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    let layer = g.layer(key).ok_or_else(|| no_layer(glyph, key))?;
    let spread = all_masters
        && layer.is_master()
        && font.masters.len() > 1
        && check_glyph(font, glyph).is_empty();
    Ok(if spread {
        g.layers
            .iter()
            .filter(|l| l.is_master() || l.location.is_some())
            .map(|l| l.key().to_string())
            .collect()
    } else {
        vec![key.to_string()]
    })
}

fn edit_layers(font: &Font, glyph: &str, keys: &[String], f: impl Fn(&mut Layer)) -> R<Font> {
    let mut out = font.clone();
    let g = out.glyph_mut(glyph).ok_or_else(|| no_glyph(glyph))?;
    for key in keys {
        f(g.layer_mut(key).ok_or_else(|| no_layer(glyph, key))?);
    }
    Ok(out)
}

/// Replaces a layer's anchors. With `all_masters`, every master gets the same anchors.
pub fn set_anchors(
    font: &Font,
    glyph: &str,
    key: &str,
    anchors: &[Anchor],
    all_masters: bool,
) -> R<Font> {
    for a in anchors {
        check_name(&a.name)?;
        if anchors.iter().filter(|o| o.name == a.name).count() > 1 {
            return Err(format!("\"{}\" is used for two anchors.", a.name));
        }
    }
    let keys = target_keys(font, glyph, key, all_masters)?;
    edit_layers(font, glyph, &keys, |l| l.anchors = anchors.to_vec())
}

/// Adds an anchor, or moves it when the name is already taken.
pub fn add_anchor(
    font: &Font,
    glyph: &str,
    key: &str,
    anchor: &Anchor,
    all_masters: bool,
) -> R<Font> {
    check_name(&anchor.name)?;
    let keys = target_keys(font, glyph, key, all_masters)?;
    edit_layers(font, glyph, &keys, |l| {
        match l.anchors.iter_mut().find(|a| a.name == anchor.name) {
            Some(a) => {
                a.x = anchor.x;
                a.y = anchor.y;
            }
            None => l.anchors.push(anchor.clone()),
        }
    })
}

/// Moves anchors by `(dx, dy)` in font units. Names a layer doesn't have are skipped,
/// so one drag can cover masters whose anchors differ.
pub fn move_anchors(
    font: &Font,
    glyph: &str,
    key: &str,
    moves: &[(String, f64, f64)],
    all_masters: bool,
) -> R<Font> {
    let keys = target_keys(font, glyph, key, all_masters)?;
    edit_layers(font, glyph, &keys, |l| {
        for (name, dx, dy) in moves {
            if let Some(a) = l.anchors.iter_mut().find(|a| &a.name == name) {
                a.x += dx;
                a.y += dy;
            }
        }
    })
}

/// Renames an anchor in every targeted layer.
pub fn rename_anchor(
    font: &Font,
    glyph: &str,
    key: &str,
    old: &str,
    new: &str,
    all_masters: bool,
) -> R<Font> {
    check_name(new)?;
    let g = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    let layer = g.layer(key).ok_or_else(|| no_layer(glyph, key))?;
    if !layer.anchors.iter().any(|a| a.name == old) {
        return Err(format!("\"{glyph}\" has no anchor named \"{old}\"."));
    }
    if old != new && layer.anchors.iter().any(|a| a.name == new) {
        return Err(format!(
            "\"{glyph}\" already has an anchor named \"{new}\"."
        ));
    }
    let keys = target_keys(font, glyph, key, all_masters)?;
    edit_layers(font, glyph, &keys, |l| {
        for a in &mut l.anchors {
            if a.name == old {
                a.name = new.to_string();
            }
        }
        // A contextual anchor keeps its context under the new name (if still one).
        if let Some(c) = l.anchor_contexts.remove(old) {
            if new.starts_with('*') {
                l.anchor_contexts.insert(new.to_string(), c);
            }
        }
    })
}

/// Sets or (with `None` or empty text) removes the context of a contextual anchor such
/// as `*top` (Handbook 3.5.6), in every targeted layer that has the anchor.
pub fn set_anchor_context(
    font: &Font,
    glyph: &str,
    key: &str,
    name: &str,
    context: Option<&str>,
    all_masters: bool,
) -> R<Font> {
    if !name.starts_with('*') || name.len() < 2 {
        return Err(format!(
            "Only contextual anchors, such as *top, have a context; \"{name}\" isn't one."
        ));
    }
    let context = context.map(str::trim).filter(|c| !c.is_empty());
    if let Some(c) = context {
        crate::contextual::parse(c)?;
    }
    let g = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    if !g
        .layer(key)
        .ok_or_else(|| no_layer(glyph, key))?
        .anchors
        .iter()
        .any(|a| a.name == name)
    {
        return Err(format!("\"{glyph}\" has no anchor named \"{name}\"."));
    }
    let keys = target_keys(font, glyph, key, all_masters)?;
    edit_layers(font, glyph, &keys, |l| {
        if !l.anchors.iter().any(|a| a.name == name) {
            return;
        }
        match context {
            Some(c) => {
                l.anchor_contexts.insert(name.to_string(), c.to_string());
            }
            None => {
                l.anchor_contexts.remove(name);
            }
        }
    })
}

/// Removes anchors by name.
pub fn remove_anchors(
    font: &Font,
    glyph: &str,
    key: &str,
    names: &[String],
    all_masters: bool,
) -> R<Font> {
    let keys = target_keys(font, glyph, key, all_masters)?;
    edit_layers(font, glyph, &keys, |l| {
        l.anchors.retain(|a| !names.contains(&a.name));
        l.anchor_contexts.retain(|n, _| !names.contains(n));
    })
}

/// Puts a layer's anchors back to the ones suggested for its glyph (Glyph › Reset
/// Anchors), in this layer or, when the glyph is compatible, in every master.
pub fn reset_anchors(font: &Font, glyph: &str, key: &str, all_masters: bool) -> R<Font> {
    let keys = target_keys(font, glyph, key, all_masters)?;
    let g = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    let mut out = font.clone();
    for key in keys {
        let layer = g.layer(&key).ok_or_else(|| no_layer(glyph, &key))?;
        let anchors = suggested_anchors(font, g, layer);
        let l = out
            .glyph_mut(glyph)
            .and_then(|g| g.layer_mut(&key))
            .ok_or_else(|| no_layer(glyph, &key))?;
        l.anchor_contexts.clear();
        l.anchors = anchors;
    }
    Ok(out)
}

// ---------- Alignment ----------

fn apply(t: &[f64; 6], x: f64, y: f64) -> (f64, f64) {
    (t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5])
}

/// The base glyph's layer that a component draws from: the same layer key when the
/// base has one (a matching brace layer), otherwise its master layer.
fn base_layer_for(
    font: &Font,
    base: &str,
    owner: &Layer,
    smart: &BTreeMap<String, f64>,
) -> Option<Layer> {
    let g = font.glyph(base)?;
    if g.is_smart() {
        return crate::smart::instance_for(font, base, owner, smart);
    }
    g.layer(owner.key())
        .or_else(|| g.layer(&owner.master_id))
        .cloned()
}

/// The anchor a mark attaches to: the exact name first — the most recently added
/// one, so a mark stacks on the mark before it rather than the base — then the
/// nearest ligature slot (`top_1`, `top_2`, …) by horizontal distance.
fn find_target<'a>(
    available: &'a [(String, f64, f64)],
    name: &str,
    x: f64,
) -> Option<&'a (String, f64, f64)> {
    if let Some(t) = available.iter().rev().find(|(n, _, _)| n == name) {
        return Some(t);
    }
    let prefix = format!("{name}_");
    available
        .iter()
        .filter(|(n, _, _)| {
            n.strip_prefix(&prefix).is_some_and(|suffix| {
                !suffix.is_empty() && suffix.chars().all(|c| c.is_ascii_digit())
            })
        })
        .min_by(|a, b| (a.1 - x).abs().total_cmp(&(b.1 - x).abs()))
}

/// A mark that would attach to an anchor, and how far its outlines move to do so.
#[derive(Debug, Clone, PartialEq)]
pub struct CloudMark {
    pub glyph: String,
    pub dx: f64,
    pub dy: f64,
}

/// The marks that attach to the anchor `anchor` of `glyph` (Appearance › Mark Cloud):
/// every mark glyph with the matching `_name` anchor, with the offset that lays its
/// anchor on this one. Ligature slots (`top_1`) and alternates (`top_viet`) attach to
/// the marks of `top`. A mark's own `_name` anchors have no cloud. At most `limit`.
pub fn mark_cloud(
    font: &Font,
    glyph: &str,
    key: &str,
    anchor: &str,
    limit: usize,
) -> Vec<CloudMark> {
    let anchor = anchor.trim_start_matches('*');
    if limit == 0 || anchor.starts_with('_') {
        return Vec::new();
    }
    let Some(here) = font
        .glyph(glyph)
        .and_then(|g| g.layer(key))
        .and_then(|l| l.anchors.iter().find(|a| a.name == anchor))
    else {
        return Vec::new();
    };
    let plain = anchor.split('_').next().unwrap_or(anchor);
    let wanted = format!("_{plain}");
    let mut out = Vec::new();
    for g in &font.glyphs {
        if g.name == glyph || g.category().label() != "Mark" {
            continue;
        }
        let Some(layer) = g.layer(key) else { continue };
        let anchors = propagated_anchors(font, &g.name, layer);
        let Some(mark) = anchors.iter().find(|a| {
            a.name == wanted
                || a.name
                    .strip_prefix(&wanted)
                    .is_some_and(|r| r.starts_with('_'))
        }) else {
            continue;
        };
        out.push(CloudMark {
            glyph: g.name.clone(),
            dx: here.x - mark.x,
            dy: here.y - mark.y,
        });
        if out.len() >= limit {
            break;
        }
    }
    out
}

/// The glyph a layer takes its width and sidebearings from (Handbook 8.1.4): a layer
/// with no paths whose first shape is a component placed by its anchors, as Glyphs
/// treats automatically aligned composites. Placing that component by hand, or adding
/// a path, turns it off.
pub fn auto_metrics_base(layer: &Layer) -> Option<&str> {
    if layer.shapes.iter().any(|s| matches!(s, Shape::Path(_))) {
        return None;
    }
    match layer.shapes.first() {
        Some(Shape::Component {
            base, align: true, ..
        }) => Some(base),
        _ => None,
    }
}

/// A ligature by its name (`f_i`, `lam_alef-ar`), not a smart or corner part
/// (`_part.x_y`). Its automatically aligned letters stand side by side (SMO-496).
pub fn is_ligature_name(name: &str) -> bool {
    !name.starts_with('_') && name.split('.').next().unwrap_or(name).contains('_')
}

/// Whether a ligature's letters run right to left: by its name's script suffix, or
/// the direction of a component's character.
fn runs_right_to_left(font: &Font, glyph: &str, layer: &Layer) -> bool {
    let name = glyph.split('.').next().unwrap_or(glyph);
    ["-ar", "-fa", "-ur", "-hb", "-syr", "-nko", "-thaana"]
        .iter()
        .any(|s| name.ends_with(s))
        || layer.shapes.iter().any(|s| match s {
            Shape::Component { base, .. } => font
                .glyph(base)
                .and_then(|g| g.unicodes.first())
                .is_some_and(|u| crate::bidi::strong_codepoint(u.0) == Some(true)),
            Shape::Path(_) => false,
        })
}

/// A mark: it attaches by a `_name` anchor, or is named as a combining mark.
fn is_mark_component(base: &str, anchors: &[Anchor]) -> bool {
    anchors.iter().any(|a| a.name.starts_with('_'))
        || crate::glyphdata::category_for_name(base) == crate::glyphdata::Category::Mark
}

/// The left and right edges of a component's advance width.
fn advance_span(transform: &[f64; 6], width: f64) -> (f64, f64) {
    let from = apply(transform, 0.0, 0.0).0;
    let to = apply(transform, width, 0.0).0;
    (from.min(to), from.max(to))
}

/// Aligns one layer in place: each component after the first that is set to align
/// attaches its `_name` anchor to the matching anchor of the shapes before it.
/// A mark's own anchors join the targets, so marks can stack on marks. A layer that
/// takes its metrics from its first component (see [`auto_metrics_base`]) gets that
/// glyph's width with the component at x = 0, plus any `=+n` offsets in its keys.
fn align_layer_in_place(font: &mut Font, glyph: &str, key: &str) -> R<()> {
    let l = aligned_layer(font, glyph, key)?;
    *font.glyph_mut(glyph).unwrap().layer_mut(key).unwrap() = l;
    Ok(())
}

/// One layer as [`align_layer`] would lay it out, without touching the font: what
/// the editor shows for a composite whose base glyph has changed since.
pub fn aligned_layer(font: &Font, glyph: &str, key: &str) -> R<Layer> {
    layout(font, glyph, key, None)
}

/// Whether `name` is the anchor `plain` or one of its alternates (`top_viet`,
/// `top_alt` for `top`); ligature slots such as `top_1` are not alternates.
fn is_alternate_of(name: &str, plain: &str) -> bool {
    name == plain
        || name
            .strip_prefix(plain)
            .and_then(|r| r.strip_prefix('_'))
            .is_some_and(|suffix| !suffix.is_empty() && !suffix.chars().all(|c| c.is_ascii_digit()))
}

/// For each shape of the layer, the alternate anchors before it that the component
/// could attach to instead of its plain one (SMO-89), such as `top_viet` for a mark
/// with `_top`, in the order they appear. Empty for paths, the first shape and
/// components placed by hand.
pub fn anchor_choices(font: &Font, glyph: &str, key: &str) -> R<Vec<Vec<String>>> {
    let mut choices = Vec::new();
    layout(font, glyph, key, Some(&mut choices))?;
    Ok(choices)
}

/// For each shape of the layer, the anchor an aligned component sits on and where
/// that is. `None` for paths, the first shape, components placed by hand and those
/// with no anchor to attach to.
pub fn sits_on(font: &Font, layer: &Layer) -> Vec<Option<(String, f64, f64)>> {
    let mut available: Vec<String> = Vec::new();
    let mut out = Vec::new();
    for (i, shape) in layer.shapes.iter().enumerate() {
        let Shape::Component {
            base,
            transform,
            align,
            anchor,
            smart,
            ..
        } = shape
        else {
            available.extend(layer.anchors.iter().map(|a| a.name.clone()));
            out.push(None);
            continue;
        };
        let Some(bl) = base_layer_for(font, base, layer, smart) else {
            out.push(None);
            continue;
        };
        let inherited = propagated_anchors(font, base, &bl);
        let mut found = None;
        if *align && i > 0 {
            let marks = || {
                inherited
                    .iter()
                    .filter(|a| a.name.len() > 1 && a.name.starts_with('_'))
            };
            let has = |n: &str| available.iter().any(|a| a == n);
            let chosen = anchor.as_deref().filter(|w| has(w)).and_then(|w| {
                let m = marks().find(|m| is_alternate_of(w, &m.name[1..]))?;
                Some((w.to_string(), m))
            });
            let plain = || {
                let m = marks().find(|m| has(&m.name[1..]))?;
                Some((m.name[1..].to_string(), m))
            };
            found = chosen.or_else(plain).map(|(name, m)| {
                let (x, y) = apply(transform, m.x, m.y);
                (name, x, y)
            });
        }
        available.extend(inherited.iter().map(|a| a.name.clone()));
        out.push(found);
    }
    out
}

/// Font Info › Font's "Propagate Anchors" parameter, on unless unchecked.
fn propagates(font: &Font) -> bool {
    !font.info.custom_parameters.iter().any(|p| {
        p.name == "Propagate Anchors"
            && !p.disabled
            && matches!(p.value.trim(), "0" | "false" | "NO")
    })
}

/// A layer's anchors with those its components bring along, through any nesting
/// (Handbook 9.1.12). The layer's own anchors win. Among components the later one
/// wins (a mark's `top` sits above its base's), except `entry`, which belongs to the
/// first. Only a mark inherits `_` anchors, from its first component: a spacing
/// accent built from one must not attach like it. Contextual, caret and `#` anchors
/// stay where they are.
pub fn propagated_anchors(font: &Font, glyph: &str, layer: &Layer) -> Vec<Anchor> {
    if !propagates(font) {
        return layer.anchors.clone();
    }
    inherited(font, glyph, layer, 8)
}

fn inherited(font: &Font, glyph: &str, layer: &Layer, depth: u8) -> Vec<Anchor> {
    let mark = font
        .glyph(glyph)
        .is_some_and(|g| g.category() == Category::Mark);
    let mut out: Vec<Anchor> = Vec::new();
    let mut first = true;
    for shape in &layer.shapes {
        let Shape::Component {
            base,
            transform,
            smart,
            ..
        } = shape
        else {
            continue;
        };
        let inner = match base_layer_for(font, base, layer, smart) {
            Some(l) if depth > 0 => inherited(font, base, &l, depth - 1),
            _ => Vec::new(),
        };
        for mut a in inner {
            let kept = !a.name.starts_with(['*', '#'])
                && !a.name.starts_with("caret")
                && !a.name.starts_with("vcaret")
                && (!a.name.starts_with('_') || (mark && first));
            if !kept {
                continue;
            }
            (a.x, a.y) = apply(transform, a.x, a.y);
            match out.iter().position(|o| o.name == a.name) {
                Some(_) if a.name == "entry" => {}
                Some(i) => {
                    out.remove(i);
                    out.push(a);
                }
                None => out.push(a),
            }
        }
        first = false;
    }
    for a in &layer.anchors {
        match out.iter_mut().find(|o| o.name == a.name) {
            Some(o) => *o = a.clone(),
            None => out.push(a.clone()),
        }
    }
    out
}

/// Gives every composite its components' anchors, for export. Ligatures are left
/// alone: their anchors are numbered (`top_1`) by hand.
pub fn propagate_all(font: &mut Font) {
    let mut changes = Vec::new();
    for (i, g) in font.glyphs.iter().enumerate() {
        let base = g.name.split('.').next().unwrap_or(&g.name);
        if g.subcategory_override.as_deref() == Some("Ligature")
            || (base.contains('_') && !base.starts_with('_'))
        {
            continue;
        }
        for (k, l) in g.layers.iter().enumerate() {
            if l.shapes
                .iter()
                .any(|s| matches!(s, Shape::Component { .. }))
            {
                changes.push((i, k, propagated_anchors(font, &g.name, l)));
            }
        }
    }
    for (i, k, anchors) in changes {
        font.glyphs[i].layers[k].anchors = anchors;
    }
}

fn layout(
    font: &Font,
    glyph: &str,
    key: &str,
    mut choices: Option<&mut Vec<Vec<String>>>,
) -> R<Layer> {
    let g = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    let layer = g.layer(key).ok_or_else(|| no_layer(glyph, key))?;
    let auto = auto_metrics_base(layer).is_some();
    let offsets = {
        let off = |k: &Option<String>| {
            k.as_deref()
                .and_then(crate::metricskeys::auto_offset)
                .unwrap_or(0.0)
        };
        let k = &layer.metrics_keys;
        (off(&k.left), off(&k.right), off(&k.width))
    };
    let bases: Vec<Option<Layer>> = layer
        .shapes
        .iter()
        .map(|s| match s {
            Shape::Component { base, smart, .. } => base_layer_for(font, base, layer, smart),
            Shape::Path(_) => None,
        })
        .collect();
    let mut out = layer.clone();
    let l = &mut out;
    // The first component goes to x = 0 (plus a left offset); everything else moves
    // with it, so components placed by hand keep their distance to it.
    let auto_width = if auto {
        bases.first().cloned().flatten().map(|bl| {
            let x0 = match l.shapes.first() {
                Some(Shape::Component { transform, .. }) => transform[4],
                _ => 0.0,
            };
            crate::edit::translate_x(l, offsets.0 - x0);
            bl.width
        })
    } else {
        None
    };
    let own = l.anchors.clone();
    let mut available: Vec<(String, f64, f64)> = Vec::new();
    let mut own_added = false;
    // Set when the width comes from several components: joined by their entry and
    // exit anchors, or a ligature's letters side by side.
    let mut joined = false;
    let ligature = is_ligature_name(glyph);
    let rtl = ligature && runs_right_to_left(font, glyph, layer);
    // The advance of the last letter placed, for the next letter of a ligature.
    let mut last_letter: Option<(f64, f64)> = None;
    for (i, shape) in l.shapes.iter_mut().enumerate() {
        match shape {
            Shape::Path(_) => {
                if let Some(c) = choices.as_deref_mut() {
                    c.push(Vec::new());
                }
                if !own_added {
                    available.extend(own.iter().map(|a| (a.name.clone(), a.x, a.y)));
                    own_added = true;
                }
            }
            Shape::Component {
                base,
                transform,
                align,
                anchor,
                ..
            } => {
                let Some(bl) = &bases[i] else {
                    if let Some(c) = choices.as_deref_mut() {
                        c.push(Vec::new());
                    }
                    continue;
                };
                let inherited = propagated_anchors(font, base, bl);
                let marks: Vec<&Anchor> = inherited
                    .iter()
                    .filter(|a| a.name.len() > 1 && a.name.starts_with('_'))
                    .collect();
                if let Some(c) = choices.as_deref_mut() {
                    let mut names: Vec<String> = Vec::new();
                    if *align && i > 0 {
                        for (n, _, _) in &available {
                            if marks
                                .iter()
                                .any(|m| n != &m.name[1..] && is_alternate_of(n, &m.name[1..]))
                                && !names.contains(n)
                            {
                                names.push(n.clone());
                            }
                        }
                    }
                    c.push(names);
                }
                if *align && i > 0 {
                    // A chosen anchor (`top_viet`) takes the mark's plain one (`_top`).
                    let chosen = anchor.as_deref().and_then(|want| {
                        let m = marks.iter().find(|m| is_alternate_of(want, &m.name[1..]))?;
                        let t = available.iter().rev().find(|(n, _, _)| n == want)?;
                        Some((*m, t))
                    });
                    if let Some((a, (_, tx, ty))) = chosen {
                        let (ax, ay) = apply(transform, a.x, a.y);
                        transform[4] += tx - ax;
                        transform[5] += ty - ay;
                    } else {
                        let mut placed = false;
                        for a in &marks {
                            let (ax, ay) = apply(transform, a.x, a.y);
                            if let Some((_, tx, ty)) = find_target(&available, &a.name[1..], ax) {
                                transform[4] += tx - ax;
                                transform[5] += ty - ay;
                                placed = true;
                                break;
                            }
                        }
                        // Base components connect as cursive glyphs do (`#exit`
                        // of the one before to this one's `#entry`).
                        let named = |n: &str, plain: &str| n.trim_start_matches('#') == plain;
                        let mut cursive = false;
                        if !placed && marks.is_empty() {
                            let entry = inherited
                                .iter()
                                .chain(&bl.anchors)
                                .find(|a| named(&a.name, "entry"));
                            let exit = available.iter().rev().find(|(n, _, _)| named(n, "exit"));
                            if let (Some(a), Some((_, tx, ty))) = (entry, exit) {
                                let (ax, ay) = apply(transform, a.x, a.y);
                                transform[4] += tx - ax;
                                transform[5] += ty - ay;
                                joined = true;
                                cursive = true;
                            }
                        }
                        // A ligature's next letter starts where the last one ends.
                        if ligature && !placed && !cursive && !is_mark_component(base, &inherited) {
                            if let Some((min, max)) = last_letter {
                                let (from, to) = advance_span(transform, bl.width);
                                transform[4] += if rtl { min - to } else { max - from };
                                joined = true;
                            }
                        }
                    }
                }
                if !is_mark_component(base, &inherited) {
                    last_letter = Some(advance_span(transform, bl.width));
                }
                // `#` anchors aren't inherited, but the next component joins to them.
                let parts = bl.anchors.iter().filter(|a| a.name.starts_with('#'));
                for a in inherited
                    .iter()
                    .chain(parts)
                    .filter(|a| !a.name.starts_with('_'))
                {
                    let (x, y) = apply(transform, a.x, a.y);
                    available.push((a.name.clone(), x, y));
                }
            }
        }
    }
    if let Some(mut width) = auto_width {
        let (left, right, extra) = offsets;
        // Joined components make one box, from the leftmost to the rightmost. So do
        // a ligature's letters, also those placed by hand.
        if joined || ligature {
            let ends = l.shapes.iter().zip(&bases).filter_map(|(s, b)| {
                let (
                    Shape::Component {
                        base, transform, ..
                    },
                    Some(b),
                ) = (s, b)
                else {
                    return None;
                };
                (!is_mark_component(base, &propagated_anchors(font, base, b)))
                    .then(|| advance_span(transform, b.width))
            });
            if let Some((min, max)) = ends.reduce(|a, b| (a.0.min(b.0), a.1.max(b.1))) {
                crate::edit::translate_x(l, left - min);
                width = max - min;
            }
        }
        l.width = width + left + right + extra;
    }
    Ok(out)
}

/// Sets which anchor the component at `index` attaches to (`None`: its plain one),
/// in every layer of the glyph where that shape is a component of the same base, then
/// aligns the glyph and the glyphs using it (SMO-89).
pub fn set_component_anchor(
    font: &Font,
    glyph: &str,
    key: &str,
    index: usize,
    anchor: Option<&str>,
) -> R<Font> {
    let g = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    let base = match g
        .layer(key)
        .ok_or_else(|| no_layer(glyph, key))?
        .shapes
        .get(index)
    {
        Some(Shape::Component { base, .. }) => base.clone(),
        _ => return Err("There is no such component.".into()),
    };
    let anchor = anchor.map(str::trim).filter(|a| !a.is_empty());
    let mut f = font.clone();
    for l in &mut f.glyph_mut(glyph).expect("checked").layers {
        if let Some(Shape::Component {
            base: b, anchor: a, ..
        }) = l.shapes.get_mut(index)
        {
            if *b == base {
                *a = anchor.map(String::from);
            }
        }
    }
    let f = align_glyph(&f, glyph)?;
    align_dependents(&f, glyph)
}

/// Lays out every composite that takes its metrics from its first component, in
/// `only` (or every glyph), again and again while a change in one reaches another
/// (a composite of a composite). Locked glyphs stay as they are.
pub fn sync_auto_metrics(font: &Font, only: Option<&[String]>) -> Font {
    let mut out = font.clone();
    let targets: Vec<(String, String)> = font
        .glyphs
        .iter()
        .filter(|g| !g.locked && only.is_none_or(|o| o.iter().any(|n| n == &g.name)))
        .flat_map(|g| {
            g.layers
                .iter()
                .filter(|l| auto_metrics_base(l).is_some())
                .map(|l| (g.name.clone(), l.key().to_string()))
        })
        .collect();
    for _ in 0..8 {
        let before = out.clone();
        for (g, k) in &targets {
            let _ = align_layer_in_place(&mut out, g, k);
        }
        if out == before {
            break;
        }
    }
    out
}

/// A metric typed into a composite that takes its metrics from its first component
/// becomes an `=+n` offset on that side, so the composite keeps following its base
/// glyph (Handbook 8.1.4). `None` when the layer isn't such a composite.
pub fn auto_metric_edit(
    font: &Font,
    glyph: &str,
    key: &str,
    edit: crate::edit::MetricEdit,
) -> R<Option<Font>> {
    use crate::edit::MetricEdit;
    let layer = font
        .glyph(glyph)
        .ok_or_else(|| no_glyph(glyph))?
        .layer(key)
        .ok_or_else(|| no_layer(glyph, key))?;
    if auto_metrics_base(layer).is_none() {
        return Ok(None);
    }
    // Measure the composite as its base glyph lays it out now.
    let mut f = font.clone();
    align_layer_in_place(&mut f, glyph, key)?;
    let l = f.glyph(glyph).unwrap().layer(key).unwrap();
    let sb = crate::geometry::sidebearings(&f, l);
    let no_outline = || format!("\"{glyph}\" has no outlines to measure");
    let mut keys = l.metrics_keys.clone();
    let off = |k: &Option<String>| {
        k.as_deref()
            .and_then(crate::metricskeys::auto_offset)
            .unwrap_or(0.0)
    };
    let (mut left, mut right, mut width) = (off(&keys.left), off(&keys.right), off(&keys.width));
    match edit {
        MetricEdit::Lsb(v) => left += v - sb.ok_or_else(no_outline)?.0,
        MetricEdit::Rsb(v) => right += v - sb.ok_or_else(no_outline)?.1,
        MetricEdit::Width(v) => width += v - l.width,
        MetricEdit::Shift(v) => {
            left += v;
            right -= v;
        }
    }
    keys.left = crate::metricskeys::auto_key(left);
    keys.right = crate::metricskeys::auto_key(right);
    keys.width = crate::metricskeys::auto_key(width);
    f.glyph_mut(glyph)
        .unwrap()
        .layer_mut(key)
        .unwrap()
        .metrics_keys = keys;
    align_layer_in_place(&mut f, glyph, key)?;
    Ok(Some(f))
}

/// Aligns one layer's components by its anchors.
pub fn align_layer(font: &Font, glyph: &str, key: &str) -> R<Font> {
    let mut out = font.clone();
    align_layer_in_place(&mut out, glyph, key)?;
    Ok(out)
}

fn align_glyph_in_place(font: &mut Font, glyph: &str) -> R<()> {
    let keys: Vec<String> = font
        .glyph(glyph)
        .ok_or_else(|| no_glyph(glyph))?
        .layers
        .iter()
        .map(|l| l.key().to_string())
        .collect();
    for key in keys {
        align_layer_in_place(font, glyph, &key)?;
    }
    Ok(())
}

/// Aligns every layer of a glyph.
pub fn align_glyph(font: &Font, glyph: &str) -> R<Font> {
    let mut out = font.clone();
    align_glyph_in_place(&mut out, glyph)?;
    Ok(out)
}

/// Aligns a glyph and every glyph that uses it as a component, however deeply nested.
/// Call this after editing a glyph's outlines or anchors.
pub fn align_dependents(font: &Font, changed: &str) -> R<Font> {
    let mut out = font.clone();
    align_dependents_in_place(&mut out, &[changed])?;
    Ok(out)
}

/// The same for many changed glyphs at once, visiting each dependent once.
pub(crate) fn align_dependents_in_place(font: &mut Font, changed: &[&str]) -> R<()> {
    if let Some(missing) = changed.iter().find(|n| font.glyph(n).is_none()) {
        return Err(no_glyph(missing));
    }
    // Locked glyphs keep their outlines even when a base they use moves.
    let mut names = with_users(font, changed, false);
    parts_first(font, &mut names);
    for name in &names {
        align_glyph_in_place(font, name)?;
    }
    Ok(())
}

/// Sorts glyph names so that parts come before what is built from them.
pub(crate) fn parts_first(font: &Font, names: &mut [String]) {
    let mut depths = HashMap::new();
    let bases: HashMap<&str, Vec<&str>> = font
        .glyphs
        .iter()
        .map(|g| (g.name.as_str(), bases_of(g).collect()))
        .collect();
    names.sort_by_cached_key(|n| depth(n, &bases, &mut depths));
}

fn bases_of(glyph: &Glyph) -> impl Iterator<Item = &str> {
    glyph
        .layers
        .iter()
        .flat_map(|l| &l.shapes)
        .filter_map(|s| match s {
            Shape::Component { base, .. } => Some(base.as_str()),
            _ => None,
        })
}

/// How many components deep a glyph goes. A glyph that uses itself stops there.
fn depth<'a>(
    name: &str,
    bases: &HashMap<&'a str, Vec<&'a str>>,
    known: &mut HashMap<String, usize>,
) -> usize {
    if let Some(&d) = known.get(name) {
        return d;
    }
    known.insert(name.to_string(), 0);
    let d = bases.get(name).map_or(0, |b| {
        b.iter()
            .map(|b| 1 + depth(b, bases, known))
            .max()
            .unwrap_or(0)
    });
    known.insert(name.to_string(), d);
    d
}

/// `roots`, then every glyph built from them, however deeply.
pub(crate) fn with_users(font: &Font, roots: &[&str], locked_too: bool) -> Vec<String> {
    let mut users: HashMap<&str, Vec<&Glyph>> = HashMap::new();
    for g in &font.glyphs {
        for base in bases_of(g) {
            users.entry(base).or_default().push(g);
        }
    }
    let mut names: Vec<String> = roots.iter().map(|n| n.to_string()).collect();
    let mut seen: HashSet<String> = names.iter().cloned().collect();
    let mut i = 0;
    while i < names.len() {
        for g in users.get(names[i].as_str()).into_iter().flatten() {
            if (locked_too || !g.locked) && seen.insert(g.name.clone()) {
                names.push(g.name.clone());
            }
        }
        i += 1;
    }
    names
}

/// Aligns every glyph; used before export so saved positions are always current.
pub fn align_all(font: &Font) -> Font {
    let mut out = font.clone();
    let names: Vec<String> = out.glyphs.iter().map(|g| g.name.clone()).collect();
    for name in names {
        let _ = align_glyph_in_place(&mut out, &name);
    }
    out
}

// ---------- Defaults ----------

/// Sensible anchors for a glyph in one layer, from its metrics and outline: letters
/// get top and bottom (and ogonek where it belongs), marks get their attaching
/// `_top`/`_bottom` plus an anchor for stacking, Arabic letters also entry and exit.
/// Glyphs that take no anchors (digits, punctuation, spaces) get an empty list.
pub fn suggested_anchors(font: &Font, glyph: &Glyph, layer: &Layer) -> Vec<Anchor> {
    let metrics = font
        .masters
        .iter()
        .find(|m| m.id == layer.master_id)
        .map(|m| m.metrics)
        .unwrap_or_default();
    let b = bounds(font, layer);
    let cx = b
        .map(|b| (b.min_x + b.max_x) / 2.0)
        .unwrap_or(layer.width / 2.0);
    let cp = glyph.unicodes.first().map(|c| c.0);
    let mut out: Vec<Anchor> = Vec::new();
    let mut push = |name: &str, x: f64, y: f64| {
        out.push(Anchor {
            name: name.to_string(),
            x,
            y,
        });
    };
    match glyph.category() {
        Category::Mark => {
            let (min_y, max_y) = b.map(|b| (b.min_y, b.max_y)).unwrap_or((0.0, 0.0));
            if glyphdata::is_below_mark(&glyph.name, cp) {
                push("_bottom", cx, max_y);
                push("bottom", cx, min_y);
            } else {
                push("_top", cx, min_y);
                push("top", cx, max_y);
            }
        }
        cat @ (Category::Uppercase | Category::Lowercase | Category::Letter) => {
            let arabic = cp.is_some_and(|c| (0x0620..=0x064A).contains(&c));
            if cp != Some(0x0640) {
                // Tatweel is a joining stroke, not a letter that takes marks.
                let top_y = if cat == Category::Uppercase {
                    metrics.cap_height
                } else if arabic {
                    b.map(|b| b.max_y).unwrap_or(metrics.x_height)
                } else {
                    metrics.x_height
                };
                push("top", layer.width / 2.0, top_y);
                push("bottom", layer.width / 2.0, 0.0);
            }
            if glyphdata::takes_ogonek(&glyph.name) {
                push(
                    "ogonek",
                    b.map(|b| b.max_x).unwrap_or(layer.width / 2.0),
                    0.0,
                );
            }
            if let Some(c) = cp {
                // Right-to-left: a letter joins the previous one at its right edge.
                if glyphdata::arabic_joins_right(c) {
                    push("entry", b.map(|b| b.max_x).unwrap_or(layer.width), 0.0);
                }
                if glyphdata::arabic_joins_left(c) {
                    push("exit", b.map(|b| b.min_x).unwrap_or(0.0), 0.0);
                }
            }
            let base = glyph.name.split('.').next().unwrap_or(&glyph.name);
            let parts = base.split('_').count();
            if parts > 1 && !base.starts_with('_') {
                for i in 1..parts {
                    push(
                        &format!("caret_{i}"),
                        layer.width * i as f64 / parts as f64,
                        0.0,
                    );
                }
            }
        }
        _ => {}
    }
    out
}

/// Sets the default anchors on every layer of the named glyphs. Glyphs that take no
/// anchors keep whatever they have.
pub fn set_default_anchors(font: &Font, names: &[String]) -> R<Font> {
    let mut out = font.clone();
    for name in names {
        if out.glyph(name).ok_or_else(|| no_glyph(name))?.locked {
            continue;
        }
        let keys: Vec<String> = out
            .glyph(name)
            .ok_or_else(|| no_glyph(name))?
            .layers
            .iter()
            .map(|l| l.key().to_string())
            .collect();
        for key in keys {
            let g = out.glyph(name).unwrap();
            let anchors = suggested_anchors(&out, g, g.layer(&key).unwrap());
            if anchors.is_empty() {
                continue;
            }
            out.glyph_mut(name)
                .unwrap()
                .layer_mut(&key)
                .unwrap()
                .anchors = anchors;
        }
    }
    Ok(out)
}

// ---------- Composites ----------

/// The parts of a composite glyph when Unicode gives it a canonical decomposition:
/// `Aacute` gives `["A", "acutecomb"]`.
pub fn recipe(name: &str) -> Option<Vec<String>> {
    crate::decompose::parts(name).map(|p| p.iter().map(|s| (*s).to_string()).collect())
}

/// Whether a mark sits on top of its base: it has a `_top` anchor, or (undrawn) its
/// name doesn't say below, cedilla or ogonek.
fn is_top_mark(font: &Font, mark: &str) -> bool {
    match font.glyph(mark) {
        Some(g) if g.layers.iter().any(|l| !l.anchors.is_empty()) => g
            .layers
            .iter()
            .any(|l| l.anchors.iter().any(|a| a.name == "_top")),
        _ => !["below", "cedilla", "ogonek"]
            .iter()
            .any(|w| mark.contains(w)),
    }
}

/// The glyphs a composite is built from in this font (Glyphs Handbook 9.1.13): the
/// Unicode recipe of its name without suffix, then
/// - the base with the composite's suffix when it exists (`aacute.sc` → `a.sc`);
/// - `i` and `j` under top marks as `idotless` and `jdotless`;
/// - each mark's preferred variant when it exists: the composite's suffix
///   (`acutecomb.sc`), `.case` on uppercase bases, `.i` or `.narrow` on i and j.
pub fn composite_parts(font: &Font, name: &str) -> Option<Vec<String>> {
    let (stem, suffix) = match name.find('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    let mut parts = recipe(stem)?;
    let has = |n: &str| font.glyph(n).is_some();
    let base_stem = parts[0].clone();
    let marks: Vec<String> = parts[1..].to_vec();
    // i and j lose their dot under a top mark.
    let ij = matches!(base_stem.as_str(), "i" | "j");
    let mut base = base_stem.clone();
    if ij && marks.iter().any(|m| is_top_mark(font, m)) {
        let dotless = format!("{base_stem}dotless");
        if has(&dotless) || has(&format!("{dotless}{suffix}")) {
            base = dotless;
        }
    }
    if !suffix.is_empty() && has(&format!("{base}{suffix}")) {
        base = format!("{base}{suffix}");
    }
    let upper = font
        .glyph(&base)
        .map(|g| g.category() == crate::glyphdata::Category::Uppercase)
        .unwrap_or_else(|| base.chars().next().is_some_and(char::is_uppercase));
    parts[0] = base;
    for (i, m) in marks.iter().enumerate() {
        let mut candidates: Vec<String> = Vec::new();
        if !suffix.is_empty() {
            candidates.push(format!("{m}{suffix}"));
        }
        if upper {
            candidates.push(format!("{m}.case"));
        }
        if ij {
            candidates.push(format!("{m}.i"));
            candidates.push(format!("{m}.narrow"));
        }
        if let Some(c) = candidates.into_iter().find(|c| has(c)) {
            parts[i + 1] = c;
        }
    }
    Some(parts)
}

/// Accented glyphs that `mark` could still build: missing or empty, their base
/// drawn in this font, and of the same letter case as `like` (the glyph the mark
/// is already on). In code point order, at most `limit`, each with its character.
pub fn mark_suggestions(font: &Font, mark: &str, like: &str, limit: usize) -> Vec<(String, char)> {
    let upper = |n: &str| n.chars().next().is_some_and(char::is_uppercase);
    let drawn = |n: &str| {
        font.glyph(n)
            .is_some_and(|g| g.layers.iter().any(|l| !l.shapes.is_empty()))
    };
    let mut out = Vec::new();
    // Latin-1 and the Latin extensions, where one letter and one mark make a glyph.
    for cp in (0xC0..0x250).chain(0x1E00..0x1F00) {
        if out.len() >= limit {
            break;
        }
        let (Some(name), Some(c)) = (crate::decompose::composite_name(cp), char::from_u32(cp))
        else {
            continue;
        };
        // Some fonts name it `uni00C1`.
        let taken = font
            .glyphs
            .iter()
            .any(|g| g.unicodes.iter().any(|u| u.0 == cp));
        if upper(name) != upper(like) || drawn(name) || (taken && font.glyph(name).is_none()) {
            continue;
        }
        let Some(parts) = composite_parts(font, name) else {
            continue;
        };
        if parts.len() == 2 && parts[1] == mark && drawn(&parts[0]) {
            out.push((name.to_string(), c));
        }
    }
    out
}

/// The result of building composites.
#[derive(Debug, Clone)]
pub struct Composites {
    pub font: Font,
    /// Names that were built, in order.
    pub built: Vec<String>,
    /// Names without a recipe, without their parts, or that already have outlines.
    pub skipped: Vec<String>,
}

/// Puts one component per part into every master of `name`, with the first part's
/// width and anchors, and aligns them.
fn fill_composite(out: &mut Font, name: &str, parts: &[String]) -> R<()> {
    let masters: Vec<String> = out.masters.iter().map(|m| m.id.clone()).collect();
    for m in &masters {
        let (width, anchors) = out
            .glyph(&parts[0])
            .and_then(|b| b.layer(m))
            .map(|l| (l.width, l.anchors.clone()))
            .unwrap_or((f64::from(out.info.units_per_em) * 0.6, Vec::new()));
        if let Some(l) = out.glyph_mut(name).and_then(|g| g.layer_mut(m)) {
            l.width = width;
            l.shapes = parts
                .iter()
                .map(|p| Shape::component(p.clone(), IDENTITY))
                .collect();
            l.anchors = anchors;
        }
    }
    // Intermediate and alternate layers hold the same components as the masters.
    if let Some(g) = out.glyph_mut(name) {
        for l in &mut g.layers {
            if !l.is_master() && draws_the_glyph(l) {
                l.shapes = parts
                    .iter()
                    .map(|p| Shape::component(p.clone(), IDENTITY))
                    .collect();
            }
        }
    }
    align_glyph_in_place(out, name)
}

/// Builds the recipes typed in Add Glyphs. A glyph that already has something in it
/// is kept, and named in the second list, unless `replace`.
pub fn build_recipes(
    font: &Font,
    recipes: &[crate::glyphset::Recipe],
    replace: bool,
) -> R<(Font, Vec<String>, Vec<String>)> {
    let mut out = font.clone();
    let (mut built, mut kept) = (Vec::new(), Vec::new());
    for r in recipes {
        if let Some(missing) = r.parts.iter().find(|p| out.glyph(p).is_none()) {
            return Err(format!("There is no glyph named \"{missing}\"."));
        }
        if r.parts.contains(&r.name) {
            return Err(format!("\"{}\" can't be made from itself.", r.name));
        }
        match out.glyph(&r.name) {
            Some(g) if g.locked || (!replace && g.layers.iter().any(|l| !l.shapes.is_empty())) => {
                kept.push(r.name.clone());
                continue;
            }
            Some(_) => {}
            None => {
                let ng = crate::glyphset::NewGlyph {
                    name: r.name.clone(),
                    codepoint: glyphdata::codepoint_for_name(&r.name),
                };
                let added = crate::glyphset::add_glyphs(&out, &[ng])?;
                if added.added.is_empty() {
                    kept.push(r.name.clone());
                    continue;
                }
                out = added.font;
            }
        }
        fill_composite(&mut out, &r.name, &r.parts)?;
        built.push(r.name.clone());
    }
    Ok((out, built, kept))
}

/// Adds `base` as a component to every master of `glyph`, and to its intermediate
/// and alternate layers so they stay compatible (SMO-496). A layer with nothing in
/// it takes the base's width.
pub fn add_component_to_all(font: &Font, glyph: &str, base: &str) -> R<Font> {
    let target = font.glyph(glyph).ok_or_else(|| no_glyph(glyph))?;
    let source = font.glyph(base).ok_or_else(|| no_glyph(base))?;
    if crate::edit::component_creates_cycle(font, glyph, base) {
        return Err(format!(
            "\"{base}\" can't be a component of \"{glyph}\": it would contain itself."
        ));
    }
    let widths: Vec<Option<f64>> = target
        .layers
        .iter()
        .map(|l| source.layer(&l.master_id).map(|s| s.width))
        .collect();
    let mut out = font.clone();
    let target = out.glyph_mut(glyph).ok_or_else(|| no_glyph(glyph))?;
    for (l, width) in target.layers.iter_mut().zip(widths) {
        if !draws_the_glyph(l) {
            continue;
        }
        if l.shapes.is_empty() {
            l.width = width.unwrap_or(l.width);
        }
        let mut shape = Shape::component(base, IDENTITY);
        if let Shape::Component { align, .. } = &mut shape {
            *align = !font.info.disables_automatic_alignment;
        }
        l.shapes.push(shape);
    }
    align_glyph_in_place(&mut out, glyph)?;
    align_dependents(&out, glyph)
}

/// Turns automatic alignment off for the whole font and each of its components, so
/// they stay where they are (Settings › Files and backups, for imported files).
pub fn disable_automatic_alignment(font: &mut Font) {
    font.info.disables_automatic_alignment = true;
    for layer in font.glyphs.iter_mut().flat_map(|g| &mut g.layers) {
        for shape in &mut layer.shapes {
            if let Shape::Component { align, .. } = shape {
                *align = false;
            }
        }
    }
}

/// A master, intermediate or alternate layer: not a colour, smart or backup layer.
fn draws_the_glyph(l: &Layer) -> bool {
    l.color.is_none()
        && l.smart.is_none()
        && (l.is_master() || l.location.is_some() || !l.bracket.is_empty())
}

/// Turns one component of one layer into outlines: `index` counts the layer's
/// components only. Nothing else moves: a component that automatic alignment would
/// now place elsewhere is left where it was, with alignment off (SMO-496).
pub fn decompose_component(font: &Font, glyph: &str, key: &str, index: usize) -> R<Font> {
    let shown = aligned_layer(font, glyph, key)?;
    let (at, shape) = shown
        .shapes
        .iter()
        .enumerate()
        .filter(|(_, s)| matches!(s, Shape::Component { .. }))
        .nth(index)
        .ok_or("There is no such component.")?;
    if let Shape::Component { base, locked, .. } = shape {
        if *locked {
            return Err("Unlock the component first.".into());
        }
        if font.glyph(base).is_none() {
            return Err(no_glyph(base));
        }
    }
    let mut alone = shown.clone();
    alone.shapes = vec![shape.clone()];
    let outlines = crate::smart::decompose_layer(font, &alone).shapes;
    let mut next = shown.clone();
    next.shapes.splice(at..=at, outlines);

    let mut out = font.clone();
    let put = |out: &mut Font, layer: Layer| {
        if let Some(l) = out.glyph_mut(glyph).and_then(|g| g.layer_mut(key)) {
            *l = layer;
        }
    };
    put(&mut out, next.clone());
    let laid = aligned_layer(&out, glyph, key)?;
    let moved = laid.width != next.width || laid.shapes != next.shapes;
    if moved {
        for s in &mut next.shapes {
            if let Shape::Component { align, .. } = s {
                *align = false;
            }
        }
        put(&mut out, next);
    }
    align_dependents(&out, glyph)
}

/// Builds glyphs from their recipes: one component per part, the base's width and
/// anchors, aligned in every master. Missing glyphs are added; glyphs that already
/// have outlines are left alone, unless `replace` (SMO-496).
pub fn create_composites(font: &Font, names: &[String], replace: bool) -> R<Composites> {
    let mut out = font.clone();
    let (mut built, mut skipped) = (Vec::new(), Vec::new());
    for name in names {
        let Some(parts) = composite_parts(&out, name) else {
            skipped.push(name.clone());
            continue;
        };
        // A part that is made of this glyph would make it contain itself.
        if parts
            .iter()
            .any(|p| out.glyph(p).is_none() || crate::edit::component_creates_cycle(&out, name, p))
        {
            skipped.push(name.clone());
            continue;
        }
        match out.glyph(name) {
            Some(g) if g.locked || (!replace && g.layers.iter().any(|l| !l.shapes.is_empty())) => {
                skipped.push(name.clone());
                continue;
            }
            Some(_) => {}
            None => {
                let ng = crate::glyphset::NewGlyph {
                    name: name.clone(),
                    codepoint: glyphdata::codepoint_for_name(name),
                };
                let r = crate::glyphset::add_glyphs(&out, &[ng])?;
                if r.added.is_empty() {
                    skipped.push(name.clone());
                    continue;
                }
                out = r.font;
            }
        }
        fill_composite(&mut out, name, &parts)?;
        out = align_dependents(&out, name)?;
        built.push(name.clone());
    }
    Ok(Composites {
        font: out,
        built,
        skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glyphset::{add_glyphs, parse_glyph_list, NewGlyph};
    use crate::model::{Axis, Master, Metrics, Node, NodeKind, Path};
    use crate::sample::sample_font;

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
        Shape::Path(Path {
            name: String::new(),
            locked: false,
            stroke: None,
            mask: false,
            closed: true,
            nodes: vec![
                Node::new(x0, y0, NodeKind::Line),
                Node::new(x1, y0, NodeKind::Line),
                Node::new(x1, y1, NodeKind::Line),
                Node::new(x0, y1, NodeKind::Line),
            ],
        })
    }

    fn anchor(layer: &Layer, name: &str) -> (f64, f64) {
        let a = layer.anchors.iter().find(|a| a.name == name).unwrap();
        (a.x, a.y)
    }

    /// SMO-483 (Handbook 9.1.12): anchors come through nested components, and base
    /// components join by `#exit` and `#entry`.
    #[test]
    fn components_inherit_anchors_and_join_by_exit_and_entry() {
        let mut f = sample_font();
        let at = |name: &str, x: f64, y: f64| Anchor {
            name: name.into(),
            x,
            y,
        };
        let unit = |base: &str, x: f64| Shape::component(base, [1.0, 0.0, 0.0, 1.0, x, 0.0]);
        let h = &mut f.glyph_mut("H").unwrap().layers[0];
        h.width = 200.0;
        h.anchors = vec![at("#exit", 150.0, 500.0), at("bottom", 100.0, 0.0)];
        let a = &mut f.glyph_mut("A").unwrap().layers[0];
        a.width = 300.0;
        a.shapes = vec![rect(0.0, 0.0, 100.0, 100.0)];
        a.anchors = vec![at("#entry", 20.0, 400.0)];
        let o = &mut f.glyph_mut("O").unwrap().layers[0];
        o.shapes = vec![unit("H", 0.0), unit("A", 0.0)];
        o.anchors.clear();

        let l = aligned_layer(&f, "O", "m01").unwrap();
        let Shape::Component { transform, .. } = &l.shapes[1] else {
            unreachable!()
        };
        assert_eq!((transform[4], transform[5]), (130.0, 100.0));
        assert_eq!(l.width, 430.0);

        // O inside another composite still offers H's bottom anchor.
        let mut outer = Layer::new("m01", 600.0);
        outer.shapes = vec![unit("O", 10.0)];
        *f.glyph_mut("O").unwrap().layer_mut("m01").unwrap() = l;
        let found = propagated_anchors(&f, "O", &outer);
        assert_eq!(anchor_in(&found, "bottom"), (110.0, 0.0));
        assert!(found.iter().all(|a| !a.name.starts_with('#')));

        f.info
            .custom_parameters
            .push(crate::model::CustomParameter {
                name: "Propagate Anchors".into(),
                value: "0".into(),
                disabled: false,
            });
        assert!(propagated_anchors(&f, "O", &outer).is_empty());
    }

    /// A spacing accent built from a mark doesn't become a mark; a mark does.
    #[test]
    fn only_marks_inherit_underscore_anchors() {
        let mut f = sample_font();
        let h = &mut f.glyph_mut("H").unwrap().layers[0];
        h.anchors = vec![Anchor {
            name: "_top".into(),
            x: 5.0,
            y: 6.0,
        }];
        let mut layer = Layer::new("m01", 600.0);
        layer.shapes = vec![Shape::component("H", IDENTITY)];
        assert!(propagated_anchors(&f, "O", &layer).is_empty());
        f.glyph_mut("O").unwrap().category_override = Some("Mark".into());
        assert_eq!(
            anchor_in(&propagated_anchors(&f, "O", &layer), "_top"),
            (5.0, 6.0)
        );
    }

    fn anchor_in(anchors: &[Anchor], name: &str) -> (f64, f64) {
        let a = anchors.iter().find(|a| a.name == name).unwrap();
        (a.x, a.y)
    }

    fn two_masters() -> Font {
        let mut f = sample_font();
        f.axes.push(Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        });
        f.masters[0].location = BTreeMap::from([("wght".into(), 400.0)]);
        f.masters.push(Master {
            linked: None,
            id: "m02".into(),
            name: "Bold".into(),
            location: BTreeMap::from([("wght".into(), 700.0)]),
            metrics: Metrics::default(),
            guides: Vec::new(),
            alignment_zones: Vec::new(),
            stems: Vec::new(),
            vertical: Default::default(),
            custom_parameters: Vec::new(),
            icon_name: None,
        });
        for g in &mut f.glyphs {
            let mut l = g.layers[0].clone();
            l.master_id = "m02".into();
            if g.name == "H" {
                l.width += 100.0;
            }
            g.layers.push(l);
        }
        f
    }

    /// A font with a drawn A (top anchor per master) and a drawn acutecomb.
    fn with_a_and_acute() -> Font {
        let mut f = two_masters();
        for (m, (tx, ty)) in [("m01", (300.0, 700.0)), ("m02", (350.0, 750.0))] {
            let l = f.glyph_mut("A").unwrap().layer_mut(m).unwrap();
            l.shapes = vec![rect(0.0, 0.0, 600.0, 700.0)];
            l.anchors = vec![Anchor {
                name: "top".into(),
                x: tx,
                y: ty,
            }];
        }
        let mut f = add_glyphs(&f, &parse_glyph_list("acutecomb").unwrap())
            .unwrap()
            .font;
        for m in ["m01", "m02"] {
            let l = f.glyph_mut("acutecomb").unwrap().layer_mut(m).unwrap();
            l.width = 0.0;
            l.shapes = vec![rect(-80.0, 720.0, 80.0, 800.0)];
            l.anchors = vec![Anchor {
                name: "_top".into(),
                x: 0.0,
                y: 720.0,
            }];
        }
        f
    }

    #[test]
    fn anchor_edits_apply_to_all_masters() {
        let f = two_masters();
        let a = Anchor {
            name: "top".into(),
            x: 300.0,
            y: 700.0,
        };
        let f = add_anchor(&f, "H", "m01", &a, true).unwrap();
        assert_eq!(
            f.glyph("H").unwrap().layer("m02").unwrap().anchors,
            vec![a.clone()]
        );
        let f = move_anchors(&f, "H", "m01", &[("top".into(), 10.0, -20.0)], true).unwrap();
        for m in ["m01", "m02"] {
            assert_eq!(
                anchor(f.glyph("H").unwrap().layer(m).unwrap(), "top"),
                (310.0, 680.0)
            );
        }
        let f = rename_anchor(&f, "H", "m01", "top", "top_1", true).unwrap();
        assert_eq!(
            f.glyph("H").unwrap().layer("m02").unwrap().anchors[0].name,
            "top_1"
        );
        assert!(rename_anchor(&f, "H", "m01", "nope", "x", true).is_err());
        let f = remove_anchors(&f, "H", "m01", &["top_1".into()], true).unwrap();
        assert!(f
            .glyph("H")
            .unwrap()
            .layer("m02")
            .unwrap()
            .anchors
            .is_empty());
        // set_anchors replaces the whole list and rejects duplicate names.
        let f = set_anchors(&f, "H", "m01", std::slice::from_ref(&a), true).unwrap();
        assert_eq!(
            f.glyph("H").unwrap().layer("m02").unwrap().anchors,
            vec![a.clone()]
        );
        assert!(set_anchors(&f, "H", "m01", &[a.clone(), a.clone()], false).is_err());
        // Without the flag only the edited layer changes.
        let f = remove_anchors(&f, "H", "m01", &["top".into()], true).unwrap();
        let f = add_anchor(&f, "H", "m01", &a, false).unwrap();
        assert!(f
            .glyph("H")
            .unwrap()
            .layer("m02")
            .unwrap()
            .anchors
            .is_empty());
        assert!(add_anchor(&f, "nope", "m01", &a, false).is_err());
        assert!(add_anchor(
            &f,
            "H",
            "m01",
            &Anchor {
                name: "".into(),
                x: 0.0,
                y: 0.0
            },
            false
        )
        .is_err());
    }

    #[test]
    fn default_anchors_follow_metrics_and_category() {
        let f = sample_font();
        let f = set_default_anchors(&f, &["A".into(), "n".into(), "period".into()]).unwrap();
        let a = f.glyph("A").unwrap().layer("m01").unwrap();
        assert_eq!(anchor(a, "top"), (300.0, 700.0));
        assert_eq!(anchor(a, "bottom"), (300.0, 0.0));
        assert!(a.anchors.iter().any(|x| x.name == "ogonek"));
        let n = f.glyph("n").unwrap().layer("m01").unwrap();
        assert_eq!(anchor(n, "top"), (300.0, 500.0));
        assert!(!n.anchors.iter().any(|x| x.name == "ogonek"));
        assert!(f
            .glyph("period")
            .unwrap()
            .layer("m01")
            .unwrap()
            .anchors
            .is_empty());
    }

    #[test]
    fn mark_defaults_attach_and_stack() {
        let f = sample_font();
        let mut f = add_glyphs(&f, &parse_glyph_list("acutecomb dotbelowcomb").unwrap())
            .unwrap()
            .font;
        let l = f.glyph_mut("acutecomb").unwrap().layer_mut("m01").unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-80.0, 720.0, 80.0, 800.0)];
        let l = f
            .glyph_mut("dotbelowcomb")
            .unwrap()
            .layer_mut("m01")
            .unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-40.0, -150.0, 40.0, -70.0)];
        let f = set_default_anchors(&f, &["acutecomb".into(), "dotbelowcomb".into()]).unwrap();
        let a = f.glyph("acutecomb").unwrap().layer("m01").unwrap();
        assert_eq!(anchor(a, "_top"), (0.0, 720.0));
        assert_eq!(anchor(a, "top"), (0.0, 800.0));
        let d = f.glyph("dotbelowcomb").unwrap().layer("m01").unwrap();
        assert_eq!(anchor(d, "_bottom"), (0.0, -70.0));
        assert_eq!(anchor(d, "bottom"), (0.0, -150.0));
    }

    #[test]
    fn arabic_defaults_get_entry_and_exit() {
        let f = sample_font();
        let mut f = add_glyphs(
            &f,
            &[
                NewGlyph {
                    name: "uni0628".into(),
                    codepoint: Some(0x628),
                },
                NewGlyph {
                    name: "uni0627".into(),
                    codepoint: Some(0x627),
                },
            ],
        )
        .unwrap()
        .font;
        for (n, x0, x1) in [("uni0628", 50.0, 550.0), ("uni0627", 200.0, 300.0)] {
            f.glyph_mut(n).unwrap().layer_mut("m01").unwrap().shapes =
                vec![rect(x0, 0.0, x1, 500.0)];
        }
        let f = set_default_anchors(&f, &["uni0628".into(), "uni0627".into()]).unwrap();
        let beh = f.glyph("uni0628").unwrap().layer("m01").unwrap();
        assert_eq!(anchor(beh, "entry"), (550.0, 0.0));
        assert_eq!(anchor(beh, "exit"), (50.0, 0.0));
        assert_eq!(anchor(beh, "top"), (300.0, 500.0));
        let alef = f.glyph("uni0627").unwrap().layer("m01").unwrap();
        assert!(alef.anchors.iter().any(|a| a.name == "entry"));
        assert!(!alef.anchors.iter().any(|a| a.name == "exit"));
    }

    #[test]
    fn composites_align_in_every_master() {
        let f = with_a_and_acute();
        let r = create_composites(&f, &["Aacute".into()], false).unwrap();
        assert_eq!(r.built, ["Aacute"]);
        let f = r.font;
        assert_eq!(f.glyph("Aacute").unwrap().unicodes[0].0, 0xC1);
        for (m, expect) in [("m01", (300.0, -20.0)), ("m02", (350.0, 30.0))] {
            let l = f.glyph("Aacute").unwrap().layer(m).unwrap();
            assert_eq!(l.width, 600.0);
            let Shape::Component {
                transform, align, ..
            } = &l.shapes[1]
            else {
                panic!("expected a component")
            };
            assert!(*align);
            assert_eq!((transform[4], transform[5]), expect);
            // The base's anchors were copied for further marks.
            assert!(l.anchors.iter().any(|a| a.name == "top"));
        }
        f.validate().unwrap();
    }

    /// Aacute built from A and acutecomb, in both masters.
    fn aacute() -> Font {
        create_composites(&with_a_and_acute(), &["Aacute".into()], false)
            .unwrap()
            .font
    }

    fn layer_of<'a>(f: &'a Font, g: &str, m: &str) -> &'a Layer {
        f.glyph(g).unwrap().layer(m).unwrap()
    }

    fn comp_x(l: &Layer, i: usize) -> f64 {
        match &l.shapes[i] {
            Shape::Component { transform, .. } => transform[4],
            _ => panic!("expected a component"),
        }
    }

    /// Handbook 8.1.4 (Metrics Keys & Automatic Alignment): a composite placed by its
    /// first component takes that glyph's width, and follows it when it changes.
    #[test]
    fn auto_aligned_composites_follow_their_base_glyph() {
        let mut f = aacute();
        assert_eq!(auto_metrics_base(layer_of(&f, "Aacute", "m01")), Some("A"));
        // A gets 40 units wider on the right and its top anchor moves.
        for m in ["m01", "m02"] {
            let l = f.glyph_mut("A").unwrap().layer_mut(m).unwrap();
            l.width += 40.0;
            l.anchors[0].x += 20.0;
        }
        // Someone moved the composite's A by hand earlier; alignment puts it back.
        if let Shape::Component { transform, .. } = &mut f
            .glyph_mut("Aacute")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes[0]
        {
            transform[4] = 15.0;
        }
        let f = sync_auto_metrics(&f, None);
        for (m, top) in [("m01", 320.0), ("m02", 370.0)] {
            let l = layer_of(&f, "Aacute", m);
            assert_eq!(l.width, 640.0, "{m}");
            assert_eq!(comp_x(l, 0), 0.0);
            assert_eq!(comp_x(l, 1), top, "the mark follows A's top anchor");
        }
        // Running it again changes nothing.
        assert_eq!(sync_auto_metrics(&f, None), f);
    }

    /// Handbook 8.1.4: `=+n` / `=-n` keys add to the metrics taken from the base glyph.
    #[test]
    fn offset_keys_add_to_the_automatic_metrics() {
        let mut f = aacute();
        let l = f.glyph_mut("Aacute").unwrap().layer_mut("m01").unwrap();
        l.metrics_keys.left = Some("=+10".into());
        l.metrics_keys.right = Some("=-4".into());
        let f = sync_auto_metrics(&f, None);
        let l = layer_of(&f, "Aacute", "m01");
        assert_eq!(l.width, 606.0, "600 + 10 - 4");
        assert_eq!(comp_x(l, 0), 10.0, "the left offset moves everything");
        assert_eq!(comp_x(l, 1), 310.0);
        assert_eq!(crate::geometry::sidebearings(&f, l), Some((10.0, -4.0)));
        // The other master keeps A's metrics.
        assert_eq!(layer_of(&f, "Aacute", "m02").width, 600.0);
        // Update Metrics (metrics keys) keeps the offsets, and keys that name a glyph
        // still work on other glyphs.
        let (g, problems) = crate::metricskeys::apply_all(&f);
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!(layer_of(&g, "Aacute", "m01").width, 606.0);
    }

    /// SMO-58: the Font View palette's Metrics keeps such composites following their base.
    #[test]
    fn batch_metrics_on_auto_composites_become_offsets() {
        let f = aacute();
        let names = ["Aacute".to_string()];
        let (f, skipped) =
            crate::batch::set_metrics(&f, &names, "m01", None, Some(25.0), None, false).unwrap();
        assert!(skipped.is_empty());
        let l = layer_of(&f, "Aacute", "m01");
        assert_eq!(l.metrics_keys.right.as_deref(), Some("=+25"));
        assert_eq!(l.width, 625.0);
        // Still an automatic composite: the next metrics sync keeps the value.
        let synced = sync_auto_metrics(&f, None);
        assert_eq!(layer_of(&synced, "Aacute", "m01").width, 625.0);
    }

    /// Handbook 8.1.4: typing a metric into such a composite stores it as an offset.
    #[test]
    fn metric_edits_on_auto_composites_become_offsets() {
        use crate::edit::MetricEdit;
        let f = aacute();
        let f = auto_metric_edit(&f, "Aacute", "m01", MetricEdit::Rsb(25.0))
            .unwrap()
            .expect("an auto composite");
        let l = layer_of(&f, "Aacute", "m01");
        assert_eq!(l.metrics_keys.right.as_deref(), Some("=+25"));
        assert_eq!(l.width, 625.0);
        let f = auto_metric_edit(&f, "Aacute", "m01", MetricEdit::Lsb(-5.0))
            .unwrap()
            .unwrap();
        let l = layer_of(&f, "Aacute", "m01");
        assert_eq!(l.metrics_keys.left.as_deref(), Some("=-5"));
        assert_eq!((l.width, comp_x(l, 0)), (620.0, -5.0));
        let f = auto_metric_edit(&f, "Aacute", "m01", MetricEdit::Width(600.0))
            .unwrap()
            .unwrap();
        assert_eq!(
            layer_of(&f, "Aacute", "m01").metrics_keys.width.as_deref(),
            Some("=-20")
        );
        // Back to the automatic value: the key goes away.
        let f = auto_metric_edit(&f, "Aacute", "m01", MetricEdit::Width(620.0))
            .unwrap()
            .unwrap();
        assert_eq!(layer_of(&f, "Aacute", "m01").metrics_keys.width, None);
        // A, with its own outline, isn't such a composite.
        assert!(auto_metric_edit(&f, "A", "m01", MetricEdit::Rsb(5.0))
            .unwrap()
            .is_none());
    }

    /// Handbook 8.1.4: placing the first component by hand, or adding a path, turns
    /// the automatic metrics off; components placed by hand keep their distance.
    #[test]
    fn hand_placed_or_mixed_composites_keep_their_metrics() {
        let base = aacute();
        // The first component placed by hand.
        let mut f = base.clone();
        let l = f.glyph_mut("Aacute").unwrap().layer_mut("m01").unwrap();
        if let Shape::Component {
            transform, align, ..
        } = &mut l.shapes[0]
        {
            *align = false;
            transform[4] = 30.0;
        }
        l.width = 700.0;
        assert_eq!(auto_metrics_base(layer_of(&f, "Aacute", "m01")), None);
        let g = sync_auto_metrics(&f, None);
        assert_eq!(layer_of(&g, "Aacute", "m01").width, 700.0);
        assert_eq!(comp_x(layer_of(&g, "Aacute", "m01"), 0), 30.0);
        // A path in the layer.
        let mut f = base.clone();
        let l = f.glyph_mut("Aacute").unwrap().layer_mut("m01").unwrap();
        l.shapes.push(rect(0.0, -100.0, 50.0, -50.0));
        l.width = 650.0;
        assert_eq!(
            layer_of(&sync_auto_metrics(&f, None), "Aacute", "m01").width,
            650.0
        );
        // A mark placed by hand keeps its distance to the base when it moves.
        let mut f = base;
        let l = f.glyph_mut("Aacute").unwrap().layer_mut("m01").unwrap();
        if let Shape::Component {
            transform, align, ..
        } = &mut l.shapes[1]
        {
            *align = false;
            transform[4] = 333.0;
        }
        if let Shape::Component { transform, .. } = &mut l.shapes[0] {
            transform[4] = 7.0;
        }
        let g = sync_auto_metrics(&f, None);
        let l = layer_of(&g, "Aacute", "m01");
        assert_eq!((comp_x(l, 0), comp_x(l, 1)), (0.0, 326.0));
        assert_eq!(sync_auto_metrics(&g, None), g);
    }

    /// Handbook 3.5.6 (SMO-50): a contextual anchor's context is set in every master,
    /// checked, follows a rename and goes with the anchor.
    #[test]
    fn contextual_anchor_contexts_follow_their_anchor() {
        let f = two_masters();
        let a = Anchor {
            name: "*top".into(),
            x: 140.0,
            y: 760.0,
        };
        let f = add_anchor(&f, "A", "m01", &a, true).unwrap();
        let f = set_anchor_context(&f, "A", "m01", "*top", Some(" I * "), true).unwrap();
        for m in &f.masters {
            let l = f.glyph("A").unwrap().layer(&m.id).unwrap();
            assert_eq!(
                l.anchor_contexts.get("*top").map(String::as_str),
                Some("I *")
            );
        }
        assert!(set_anchor_context(&f, "A", "m01", "*top", Some("I"), true).is_err());
        assert!(set_anchor_context(&f, "A", "m01", "top", Some("I *"), true).is_err());
        assert!(set_anchor_context(&f, "A", "m01", "*bottom", Some("I *"), true).is_err());
        let g = rename_anchor(&f, "A", "m01", "*top", "*top2", true).unwrap();
        let l = g.glyph("A").unwrap().layer("m01").unwrap();
        assert!(l.anchor_contexts.contains_key("*top2") && !l.anchor_contexts.contains_key("*top"));
        // Renamed to a plain anchor, the context goes.
        let g = rename_anchor(&f, "A", "m01", "*top", "top2", true).unwrap();
        assert!(g
            .glyph("A")
            .unwrap()
            .layer("m01")
            .unwrap()
            .anchor_contexts
            .is_empty());
        let g = remove_anchors(&f, "A", "m01", &["*top".into()], true).unwrap();
        assert!(g
            .glyph("A")
            .unwrap()
            .layer("m01")
            .unwrap()
            .anchor_contexts
            .is_empty());
        let g = set_anchor_context(&f, "A", "m01", "*top", Some("  "), true).unwrap();
        assert!(g
            .glyph("A")
            .unwrap()
            .layer("m01")
            .unwrap()
            .anchor_contexts
            .is_empty());
    }

    #[test]
    fn marks_stack_on_marks() {
        let f = sample_font();
        let mut f = add_glyphs(&f, &parse_glyph_list("a circumflexcomb acutecomb").unwrap())
            .unwrap()
            .font;
        let l = f.glyph_mut("a").unwrap().layer_mut("m01").unwrap();
        l.width = 580.0;
        l.shapes = vec![rect(0.0, 0.0, 580.0, 500.0)];
        l.anchors = vec![Anchor {
            name: "top".into(),
            x: 290.0,
            y: 500.0,
        }];
        let l = f
            .glyph_mut("circumflexcomb")
            .unwrap()
            .layer_mut("m01")
            .unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-100.0, 500.0, 100.0, 650.0)];
        l.anchors = vec![
            Anchor {
                name: "_top".into(),
                x: 0.0,
                y: 500.0,
            },
            Anchor {
                name: "top".into(),
                x: 0.0,
                y: 650.0,
            },
        ];
        let l = f.glyph_mut("acutecomb").unwrap().layer_mut("m01").unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-80.0, 700.0, 80.0, 780.0)];
        l.anchors = vec![Anchor {
            name: "_top".into(),
            x: 0.0,
            y: 700.0,
        }];
        let r = create_composites(&f, &["acircumflexacute".into()], false).unwrap();
        assert_eq!(r.built, ["acircumflexacute"]);
        let l = r
            .font
            .glyph("acircumflexacute")
            .unwrap()
            .layer("m01")
            .unwrap();
        let Shape::Component {
            transform: circ, ..
        } = &l.shapes[1]
        else {
            panic!()
        };
        assert_eq!((circ[4], circ[5]), (290.0, 0.0));
        let Shape::Component {
            transform: acute, ..
        } = &l.shapes[2]
        else {
            panic!()
        };
        // The acute sits on the circumflex's own top anchor, not the a's.
        assert_eq!((acute[4], acute[5]), (290.0, -50.0));
        r.font.validate().unwrap();
    }

    /// SMO-89 (Handbook 9.1.7): a circumflex with `top` and `top_viet`; the acute
    /// after it can pick `top_viet` (its own anchor is still `_top`). The ligature
    /// slot `top_1` isn't offered as an alternate.
    #[test]
    fn components_can_attach_to_alternate_anchors() {
        let f = sample_font();
        let mut f = add_glyphs(&f, &parse_glyph_list("a circumflexcomb acutecomb").unwrap())
            .unwrap()
            .font;
        let l = f.glyph_mut("a").unwrap().layer_mut("m01").unwrap();
        l.width = 580.0;
        l.shapes = vec![rect(0.0, 0.0, 580.0, 500.0)];
        l.anchors = vec![Anchor {
            name: "top".into(),
            x: 290.0,
            y: 500.0,
        }];
        let l = f
            .glyph_mut("circumflexcomb")
            .unwrap()
            .layer_mut("m01")
            .unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-100.0, 500.0, 100.0, 650.0)];
        let anchor = |name: &str, x: f64, y: f64| Anchor {
            name: name.into(),
            x,
            y,
        };
        l.anchors = vec![
            anchor("_top", 0.0, 500.0),
            anchor("top", 0.0, 650.0),
            anchor("top_viet", 120.0, 600.0),
            anchor("top_1", 0.0, 700.0),
        ];
        let l = f.glyph_mut("acutecomb").unwrap().layer_mut("m01").unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-80.0, 700.0, 80.0, 780.0)];
        l.anchors = vec![anchor("_top", 0.0, 700.0)];
        let f = create_composites(&f, &["acircumflexacute".into()], false)
            .unwrap()
            .font;
        let acute = |f: &Font| match &f
            .glyph("acircumflexacute")
            .unwrap()
            .layer("m01")
            .unwrap()
            .shapes[2]
        {
            Shape::Component {
                transform, anchor, ..
            } => (transform[4], transform[5], anchor.clone()),
            _ => panic!(),
        };
        // By default the acute stacks on the circumflex's plain top.
        assert_eq!(acute(&f), (290.0, -50.0, None));
        let choices = anchor_choices(&f, "acircumflexacute", "m01").unwrap();
        assert_eq!(
            choices[0],
            Vec::<String>::new(),
            "the base has nothing before it"
        );
        assert_eq!(choices[1], Vec::<String>::new(), "the a has no alternates");
        assert_eq!(choices[2], ["top_viet"]);

        let names = |f: &Font| -> Vec<Option<(String, f64, f64)>> {
            let g = f.glyph("acircumflexacute").unwrap();
            sits_on(f, g.layer("m01").unwrap())
        };
        assert_eq!(names(&f)[0], None, "the first part sits on nothing");
        let (name, x, y) = names(&f)[2].clone().unwrap();
        assert_eq!(name, "top");
        // Where the acute's _top now is: on the circumflex's top.
        let placed =
            set_component_anchor(&f, "acircumflexacute", "m01", 2, Some("top_viet")).unwrap();
        assert_eq!(
            names(&placed)[2],
            Some(("top_viet".into(), x + 120.0, y - 50.0))
        );

        // Picking top_viet: the acute's _top goes to (290 + 120, 600).
        let f = set_component_anchor(&f, "acircumflexacute", "m01", 2, Some("top_viet")).unwrap();
        assert_eq!(acute(&f), (410.0, -100.0, Some("top_viet".into())));
        // Back to the plain anchor.
        let f = set_component_anchor(&f, "acircumflexacute", "m01", 2, None).unwrap();
        assert_eq!(acute(&f), (290.0, -50.0, None));
        // Only components can pick an anchor.
        assert!(set_component_anchor(&f, "acircumflexacute", "m01", 7, None).is_err());
        assert!(is_alternate_of("top_alt", "top") && !is_alternate_of("top_2", "top"));
    }

    #[test]
    fn hand_placed_components_stay_put() {
        let f = with_a_and_acute();
        let mut f = create_composites(&f, &["Aacute".into()], false)
            .unwrap()
            .font;
        let l = f.glyph_mut("Aacute").unwrap().layer_mut("m01").unwrap();
        let Shape::Component {
            transform, align, ..
        } = &mut l.shapes[1]
        else {
            panic!()
        };
        *align = false;
        *transform = [1.0, 0.0, 0.0, 1.0, 100.0, 20.0];
        let f = align_glyph(&f, "Aacute").unwrap();
        let l = f.glyph("Aacute").unwrap().layer("m01").unwrap();
        let Shape::Component {
            transform, align, ..
        } = &l.shapes[1]
        else {
            panic!()
        };
        assert!(!*align);
        assert_eq!((transform[4], transform[5]), (100.0, 20.0));
    }

    #[test]
    fn ligature_anchors_pick_the_nearest_slot() {
        let f = sample_font();
        let mut f = add_glyphs(&f, &parse_glyph_list("f_i acutecomb").unwrap())
            .unwrap()
            .font;
        let l = f.glyph_mut("f_i").unwrap().layer_mut("m01").unwrap();
        l.width = 600.0;
        l.shapes = vec![
            rect(50.0, 0.0, 150.0, 700.0),
            rect(400.0, 0.0, 500.0, 700.0),
        ];
        l.anchors = vec![
            Anchor {
                name: "top_1".into(),
                x: 100.0,
                y: 700.0,
            },
            Anchor {
                name: "top_2".into(),
                x: 450.0,
                y: 700.0,
            },
        ];
        let l = f.glyph_mut("acutecomb").unwrap().layer_mut("m01").unwrap();
        l.width = 0.0;
        l.shapes = vec![rect(-80.0, 720.0, 80.0, 800.0)];
        l.anchors = vec![Anchor {
            name: "_top".into(),
            x: 0.0,
            y: 720.0,
        }];
        let l = f.glyph_mut("f_i").unwrap().layer_mut("m01").unwrap();
        l.shapes.push(Shape::component(
            "acutecomb",
            [1.0, 0.0, 0.0, 1.0, 400.0, 0.0],
        ));
        let f = align_glyph(&f, "f_i").unwrap();
        let l = f.glyph("f_i").unwrap().layer("m01").unwrap();
        let Shape::Component { transform, .. } = l.shapes.last().unwrap() else {
            panic!()
        };
        assert_eq!((transform[4], transform[5]), (450.0, -20.0));
    }

    #[test]
    fn composites_need_their_parts_and_keep_existing_work() {
        let f = sample_font();
        let r = create_composites(&f, &["Aacute".into(), "A".into()], false).unwrap();
        assert!(r.built.is_empty());
        assert_eq!(r.skipped, ["Aacute", "A"]);
        // A glyph that already has outlines is never rebuilt.
        let mut f = with_a_and_acute();
        f = add_glyphs(&f, &parse_glyph_list("Aacute").unwrap())
            .unwrap()
            .font;
        f.glyph_mut("Aacute")
            .unwrap()
            .layer_mut("m01")
            .unwrap()
            .shapes = vec![rect(0.0, 0.0, 10.0, 10.0)];
        let r = create_composites(&f, &["Aacute".into()], false).unwrap();
        assert_eq!(r.skipped, ["Aacute"]);
    }

    #[test]
    fn moving_a_base_anchor_realigns_composites() {
        let f = with_a_and_acute();
        let f = create_composites(&f, &["Aacute".into()], false)
            .unwrap()
            .font;
        let f = move_anchors(&f, "A", "m01", &[("top".into(), 50.0, 10.0)], true).unwrap();
        let f = align_dependents(&f, "A").unwrap();
        for (m, expect) in [("m01", (350.0, -10.0)), ("m02", (400.0, 40.0))] {
            let l = f.glyph("Aacute").unwrap().layer(m).unwrap();
            let Shape::Component { transform, .. } = &l.shapes[1] else {
                panic!()
            };
            assert_eq!((transform[4], transform[5]), expect);
        }
    }

    #[test]
    fn composites_prefer_case_suffix_and_narrow_marks() {
        let f = sample_font();
        let f = add_glyphs(
            &f,
            &parse_glyph_list("acutecomb acutecomb.case acutecomb.sc a.sc idotless macroncomb.narrow dotbelowcomb").unwrap(),
        )
        .unwrap()
        .font;
        let parts = |n: &str| composite_parts(&f, n).unwrap();
        // Uppercase bases take .case marks; lowercase keep the plain one.
        assert_eq!(parts("Aacute"), ["A", "acutecomb.case"]);
        assert_eq!(parts("aacute"), ["a", "acutecomb"]);
        // A suffixed composite uses the suffixed base and marks.
        assert_eq!(parts("aacute.sc"), ["a.sc", "acutecomb.sc"]);
        // i under a top mark is dotless and takes a narrow mark; under a dot below it
        // keeps its dot.
        assert_eq!(parts("imacron"), ["idotless", "macroncomb.narrow"]);
        assert_eq!(parts("idotbelow"), ["i", "dotbelowcomb"]);
        // Missing variants fall back to the plain mark.
        assert_eq!(parts("Eacute"), ["E", "acutecomb.case"]);
        assert_eq!(
            parts("jcircumflex"),
            ["j", "circumflexcomb"],
            "no jdotless in this font"
        );
        // Building uses them.
        let f = add_glyphs(&f, &parse_glyph_list("A").unwrap())
            .unwrap()
            .font;
        let r = create_composites(&f, &["Aacute".into(), "aacute.sc".into()], false).unwrap();
        assert_eq!(r.built, ["Aacute", "aacute.sc"]);
        let bases = |n: &str| -> Vec<String> {
            r.font.glyph(n).unwrap().layers[0]
                .shapes
                .iter()
                .filter_map(|s| match s {
                    Shape::Component { base, .. } => Some(base.clone()),
                    _ => None,
                })
                .collect()
        };
        assert_eq!(bases("Aacute"), ["A", "acutecomb.case"]);
        assert_eq!(bases("aacute.sc"), ["a.sc", "acutecomb.sc"]);
    }

    #[test]
    fn recipes_come_from_unicode() {
        assert_eq!(recipe("Aacute"), Some(vec!["A".into(), "acutecomb".into()]));
        assert_eq!(
            recipe("uni00C1"),
            Some(vec!["A".into(), "acutecomb".into()])
        );
        assert_eq!(
            recipe("Acircumflexacute"),
            Some(vec![
                "A".into(),
                "circumflexcomb".into(),
                "acutecomb".into()
            ])
        );
        assert_eq!(recipe("A"), None);
    }

    #[test]
    fn the_mark_cloud_lists_marks_that_attach_to_an_anchor() {
        let f = with_a_and_acute();
        let cloud = mark_cloud(&f, "A", "m01", "top", 10);
        assert_eq!(
            cloud,
            vec![CloudMark {
                glyph: "acutecomb".into(),
                dx: 300.0,
                dy: -20.0
            }]
        );
        // The mark's own anchor, and anchors no mark uses, have no cloud.
        assert!(mark_cloud(&f, "acutecomb", "m01", "_top", 10).is_empty());
        assert!(mark_cloud(&f, "A", "m01", "bottom", 10).is_empty());
        assert!(mark_cloud(&f, "A", "m01", "top", 0).is_empty());
    }

    fn components(font: &Font, glyph: &str, key: &str) -> Vec<(String, bool)> {
        font.glyph(glyph)
            .unwrap()
            .layer(key)
            .unwrap()
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Component { base, align, .. } => Some((base.clone(), *align)),
                Shape::Path(_) => None,
            })
            .collect()
    }

    /// SMO-496: every master gets the component, and an empty one the base's width.
    #[test]
    fn a_component_is_added_to_every_master() {
        let mut f = sample_font();
        let keys: Vec<String> = f.masters.iter().map(|m| m.id.clone()).collect();
        for l in &mut f.glyph_mut("O").unwrap().layers {
            l.shapes.clear();
        }
        let out = add_component_to_all(&f, "O", "H").unwrap();
        for key in &keys {
            assert_eq!(components(&out, "O", key), [("H".to_string(), true)]);
            let width = |n: &str| out.glyph(n).unwrap().layer(key).unwrap().width;
            assert_eq!(width("O"), width("H"));
        }
        assert!(add_component_to_all(&out, "H", "O").is_err());
    }

    /// SMO-496: only the chosen component becomes outlines, and the other stays put.
    #[test]
    fn one_component_is_decomposed_without_moving_the_rest() {
        let mut f = sample_font();
        let key = f.masters[0].id.clone();
        let l = f.glyph_mut("O").unwrap().layer_mut(&key).unwrap();
        l.anchors.clear();
        l.shapes = vec![
            Shape::component("H", [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]),
            Shape::component("A", [1.0, 0.0, 0.0, 1.0, 40.0, 0.0]),
        ];
        let before = aligned_layer(&f, "O", &key).unwrap();
        let out = decompose_component(&f, "O", &key, 0).unwrap();
        let after = aligned_layer(&out, "O", &key).unwrap();
        assert_eq!(components(&out, "O", &key).len(), 1);
        assert_eq!(after.width, before.width);
        let h = f.glyph("H").unwrap().layer(&key).unwrap().shapes.len();
        assert_eq!(after.shapes.len(), h + 1);
        let last = |l: &Layer| match l.shapes.last() {
            Some(Shape::Component { transform, .. }) => *transform,
            _ => panic!("expected a component"),
        };
        assert_eq!(last(&after), last(&before));
        assert!(decompose_component(&f, "O", &key, 2).is_err());
    }

    /// SMO-496: replacing builds over outlines; without it they are kept.
    #[test]
    fn a_composite_can_replace_outlines() {
        let mut f = with_a_and_acute();
        let key = f.masters[0].id.clone();
        f = create_composites(&f, &["Aacute".into()], false)
            .unwrap()
            .font;
        let square = rect(0.0, 0.0, 10.0, 10.0);
        f.glyph_mut("Aacute")
            .unwrap()
            .layer_mut(&key)
            .unwrap()
            .shapes = vec![square];
        let names = ["Aacute".to_string()];
        assert_eq!(create_composites(&f, &names, false).unwrap().built.len(), 0);
        let r = create_composites(&f, &names, true).unwrap();
        assert_eq!(r.built.len(), 1);
        assert_eq!(components(&r.font, "Aacute", &key).len(), 2);
    }

    /// A glyph's components: where each sits, and the width.
    fn placed(f: &Font, glyph: &str) -> (Vec<(f64, f64)>, f64) {
        let l = f.glyph(glyph).unwrap().layer("m01").unwrap();
        let at = l
            .shapes
            .iter()
            .filter_map(|s| match s {
                Shape::Component { transform, .. } => Some((transform[4], transform[5])),
                Shape::Path(_) => None,
            })
            .collect();
        (at, l.width)
    }

    /// `name` built from `parts`, all 500 wide unless a width is given.
    fn ligature(name: &str, parts: &[(&str, f64)]) -> Font {
        let mut names = vec![name];
        names.extend(parts.iter().map(|p| p.0));
        let mut f = add_glyphs(&sample_font(), &parse_glyph_list(&names.join(" ")).unwrap())
            .unwrap()
            .font;
        for (part, width) in parts {
            f.glyph_mut(part).unwrap().layer_mut("m01").unwrap().width = *width;
        }
        f.glyph_mut(name).unwrap().layer_mut("m01").unwrap().shapes = parts
            .iter()
            .map(|p| Shape::component(p.0, IDENTITY))
            .collect();
        f
    }

    #[test]
    fn a_ligatures_letters_stand_side_by_side() {
        let f = ligature("f_i", &[("f", 300.0), ("i", 250.0)]);
        let f = align_glyph(&f, "f_i").unwrap();
        assert_eq!(placed(&f, "f_i"), (vec![(0.0, 0.0), (300.0, 0.0)], 550.0));
    }

    #[test]
    fn a_ligatures_letter_placed_by_hand_stays_and_sets_the_width() {
        let mut f = ligature("f_i", &[("f", 300.0), ("i", 250.0)]);
        let l = f.glyph_mut("f_i").unwrap().layer_mut("m01").unwrap();
        if let Shape::Component {
            transform, align, ..
        } = &mut l.shapes[1]
        {
            (transform[4], *align) = (280.0, false);
        }
        let f = align_glyph(&f, "f_i").unwrap();
        assert_eq!(placed(&f, "f_i"), (vec![(0.0, 0.0), (280.0, 0.0)], 530.0));
    }

    #[test]
    fn a_right_to_left_ligature_runs_leftwards() {
        let f = ligature("lam_alef-ar", &[("lam-ar", 300.0), ("alef-ar", 200.0)]);
        let f = align_glyph(&f, "lam_alef-ar").unwrap();
        // The first letter is on the right.
        assert_eq!(
            placed(&f, "lam_alef-ar"),
            (vec![(200.0, 0.0), (0.0, 0.0)], 500.0)
        );
    }

    #[test]
    fn a_figure_moved_up_or_down_stays_aligned() {
        let mut f = ligature("onesuperior", &[("one", 320.0)]);
        let l = f
            .glyph_mut("onesuperior")
            .unwrap()
            .layer_mut("m01")
            .unwrap();
        if let Shape::Component { transform, .. } = &mut l.shapes[0] {
            (transform[4], transform[5]) = (40.0, 250.0);
        }
        let f = align_glyph(&f, "onesuperior").unwrap();
        assert_eq!(placed(&f, "onesuperior"), (vec![(0.0, 250.0)], 320.0));
    }
}
