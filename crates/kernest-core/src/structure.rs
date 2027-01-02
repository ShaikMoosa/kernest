//! Editing the font's structure: family info, axes, masters and instances.
//!
//! Each function returns an edited copy of the font; the caller stores it through
//! `History::apply_font` so the change can be undone.

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;

use crate::designspace::{normalize, Location};
use crate::model::{
    Axis, Font, Glyph, Instance, KernDirection, KernPair, Layer, Master, Metrics,
    VariableFontSetting,
};

type R<T> = Result<T, String>;

/// The longest family name accepted. Font names can technically be longer, but
/// many apps truncate long names and PostScript names stop at 63 characters.
pub const MAX_FAMILY_NAME: usize = 64;

/// A trimmed, non-empty family name of reasonable length.
pub fn check_family(name: &str) -> R<&str> {
    let family = name.trim();
    if family.is_empty() {
        return Err("Enter a family name.".into());
    }
    if family.chars().count() > MAX_FAMILY_NAME {
        return Err(format!(
            "A family name can be at most {MAX_FAMILY_NAME} characters ({} entered).",
            family.chars().count()
        ));
    }
    Ok(family)
}

pub fn set_info(
    font: &Font,
    family_name: &str,
    units_per_em: u16,
    version_major: u16,
    version_minor: u16,
) -> R<Font> {
    let family = check_family(family_name)?;
    if !(16..=16384).contains(&units_per_em) {
        return Err("Units per em must be between 16 and 16384.".into());
    }
    let mut f = font.clone();
    f.info.family_name = family.into();
    f.info.units_per_em = units_per_em;
    f.info.version_major = version_major;
    f.info.version_minor = version_minor;
    Ok(f)
}

/// Sets the TrueType autohinting settings.
pub fn set_hinting(font: &Font, hinting: crate::Hinting) -> R<Font> {
    if !(1..=1000).contains(&hinting.range_min) || !(1..=1000).contains(&hinting.range_max) {
        return Err("Hinting sizes must be between 1 and 1000 pixels per em.".into());
    }
    if hinting.range_min > hinting.range_max {
        return Err("The smallest hinted size can't be larger than the largest.".into());
    }
    if hinting.increase_x_height != 0 && !(6..=1000).contains(&hinting.increase_x_height) {
        return Err("Increase x-height must be 0 (off) or between 6 and 1000.".into());
    }
    let mut hinting = hinting;
    let tidy = |v: &mut Option<String>| {
        *v = v
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
    };
    tidy(&mut hinting.stem_width_mode);
    tidy(&mut hinting.default_script);
    tidy(&mut hinting.fallback_script);
    tidy(&mut hinting.x_height_snapping_exceptions);
    if let Some(limit) = hinting.hinting_limit {
        if limit != 0 && limit < hinting.range_max {
            return Err(
                "The hinting limit must be 0 (no limit) or at least the largest hinted size."
                    .into(),
            );
        }
    }
    if let Some(m) = &hinting.stem_width_mode {
        if m.len() != 3 || !m.chars().all(|c| matches!(c, 'n' | 'q' | 's')) {
            return Err(format!(
                "Stem width mode \"{m}\" needs three letters, each n (natural), q (quantized) or s (strong), such as qsq."
            ));
        }
    }
    for s in [&hinting.default_script, &hinting.fallback_script]
        .into_iter()
        .flatten()
    {
        if !(s.len() == 4 && s.chars().all(|c| c.is_ascii_lowercase())) {
            return Err(format!(
                "\"{s}\" isn't a script tag; use four lowercase letters such as latn, or none."
            ));
        }
    }
    if let Some(x) = &hinting.x_height_snapping_exceptions {
        crate::hinting::parse_ppem_ranges(x)?;
    }
    let mut f = font.clone();
    f.info.hinting = (hinting != crate::Hinting::default()).then_some(hinting);
    Ok(f)
}

/// Sets the gasp table ("gasp Table"). Ranges must rise, end at 65535 and use the
/// four flags only; an empty list clears it.
pub fn set_gasp(font: &Font, gasp: Vec<crate::GaspRange>) -> R<Font> {
    crate::hinting::check_gasp(&gasp)?;
    let mut f = font.clone();
    f.info.gasp = gasp;
    Ok(f)
}

/// Guides need a finite position and angle; anything else would draw off-canvas.
pub fn check_guides(guides: &[crate::Guide]) -> R<()> {
    for g in guides {
        if !g.x.is_finite() || !g.y.is_finite() || !g.angle.is_finite() {
            return Err("A guide has an invalid position or angle.".into());
        }
    }
    Ok(())
}

/// Sets (or clears, with `None` or a zero spacing) the edit view's snap grid.
pub fn set_grid(font: &Font, grid: Option<crate::Grid>) -> R<Font> {
    let mut f = font.clone();
    f.info.grid = grid.filter(|g| g.step().is_some());
    Ok(f)
}

/// The font's arrow-key steps (SMO-68); the defaults (1, 10, 100) are stored as
/// none. Each step must be a positive number up to 10 000.
pub fn set_keyboard_increments(font: &Font, inc: Option<crate::KeyboardIncrements>) -> R<Font> {
    if let Some(i) = inc {
        for v in [i.small, i.big, i.huge] {
            if !(v.is_finite() && v > 0.0 && v <= 10_000.0) {
                return Err("Keyboard increments must be numbers above 0, up to 10000.".into());
            }
        }
    }
    let mut f = font.clone();
    f.info.keyboard_increments = inc.filter(|i| *i != crate::KeyboardIncrements::default());
    Ok(f)
}

/// Glyphs' "Disable Automatic Alignment" and "Disable Nice Names" (SMO-68).
pub fn set_other_switches(font: &Font, no_alignment: bool, no_nice_names: bool) -> R<Font> {
    let mut f = font.clone();
    f.info.disables_automatic_alignment = no_alignment;
    f.info.disables_nice_names = no_nice_names;
    Ok(f)
}

/// The format version `.glyphs` files are written in (SMO-464). Version 3 is the
/// default and is stored as none.
pub fn set_glyphs_version(font: &Font, version: u8) -> R<Font> {
    if !matches!(version, 2..=4) {
        return Err("Kernest writes Glyphs format 2, 3 or 4.".into());
    }
    let mut f = font.clone();
    f.info.glyphs_version = (version != 3).then_some(version);
    Ok(f)
}

/// The custom parameter Glyphs uses for a master icon drawn from a glyph.
pub const MASTER_ICON_PARAMETER: &str = "Master Icon Glyph Name";

/// The glyph a master's icon is drawn from (SMO-68), if it names one in the font.
pub fn master_icon_glyph<'a>(font: &'a Font, master: &'a crate::Master) -> Option<&'a str> {
    let p = master
        .custom_parameters
        .iter()
        .find(|p| p.name == MASTER_ICON_PARAMETER && !p.disabled)?;
    let name = p.value.trim().trim_matches('"');
    font.glyph(name).map(|g| g.name.as_str())
}

/// Sets (or, with `None` or an empty name, removes) the glyph a master's icon is
/// drawn from: Glyphs' "Master Icon Glyph Name" parameter.
pub fn set_master_icon(font: &Font, master_id: &str, glyph: Option<&str>) -> R<Font> {
    let glyph = glyph.map(str::trim).filter(|g| !g.is_empty());
    if let Some(g) = glyph {
        if font.glyph(g).is_none() {
            return Err(format!("No glyph named \"{g}\""));
        }
    }
    let mut f = font.clone();
    let m = f
        .masters
        .iter_mut()
        .find(|m| m.id == master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
    m.custom_parameters
        .retain(|p| p.name != MASTER_ICON_PARAMETER);
    if let Some(g) = glyph {
        m.custom_parameters.push(crate::CustomParameter {
            name: MASTER_ICON_PARAMETER.into(),
            value: format!("\"{}\"", g.replace('\\', "\\\\").replace('"', "\\\"")),
            disabled: false,
        });
    }
    Ok(f)
}

/// Replaces a master's global guides, drawn in every glyph of that master.
pub fn set_master_guides(font: &Font, master_id: &str, guides: Vec<crate::Guide>) -> R<Font> {
    check_guides(&guides)?;
    let mut f = font.clone();
    let m = f
        .masters
        .iter_mut()
        .find(|m| m.id == master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
    m.guides = guides;
    Ok(f)
}

/// Sets a master's line spacing and underline values; `None` leaves a value to the
/// compiler. Win values are distances, so they can't be negative.
pub fn set_vertical_metrics(
    font: &Font,
    master_id: &str,
    vertical: crate::VerticalMetrics,
) -> R<Font> {
    let v = &vertical;
    let all = [
        v.typo_ascender,
        v.typo_descender,
        v.typo_line_gap,
        v.hhea_ascender,
        v.hhea_descender,
        v.hhea_line_gap,
        v.win_ascent,
        v.win_descent,
        v.underline_thickness,
        v.underline_position,
    ];
    if all
        .iter()
        .flatten()
        .any(|x| !x.is_finite() || x.abs() > 32767.0)
    {
        return Err("Line spacing values must be numbers between -32767 and 32767.".into());
    }
    if [
        v.win_ascent,
        v.win_descent,
        v.typo_line_gap,
        v.hhea_line_gap,
        v.underline_thickness,
    ]
    .iter()
    .flatten()
    .any(|x| *x < 0.0)
    {
        return Err(
            "Win ascent, win descent, line gaps and underline thickness can't be negative.".into(),
        );
    }
    let mut f = font.clone();
    let m = f
        .masters
        .iter_mut()
        .find(|m| m.id == master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?;
    m.vertical = vertical;
    Ok(f)
}

/// Replaces one master's custom parameters (Handbook 6.2.6), with the same rules as
/// the font's.
pub fn set_master_custom_parameters(
    font: &Font,
    master_id: &str,
    list: Vec<crate::CustomParameter>,
) -> R<Font> {
    let clean = set_custom_parameters(font, list)?.info.custom_parameters;
    let mut f = font.clone();
    f.masters
        .iter_mut()
        .find(|m| m.id == master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\""))?
        .custom_parameters = clean;
    Ok(f)
}

/// Replaces the kept custom parameters. Names are trimmed and can't be empty; the
/// same name may appear more than once (Glyphs allows it, e.g. "Name Table Entry").
pub fn set_custom_parameters(font: &Font, list: Vec<crate::CustomParameter>) -> R<Font> {
    let mut clean = Vec::with_capacity(list.len());
    for mut p in list {
        p.name = p.name.trim().to_string();
        if p.name.is_empty() {
            return Err("A custom parameter needs a name.".into());
        }
        clean.push(p);
    }
    let mut f = font.clone();
    f.info.custom_parameters = clean;
    Ok(f)
}

/// Writes one Dimensions note (SMO-482). `value` `None` removes the field; with no
/// `master_id` that is in every master.
pub fn set_dimension(
    font: &Font,
    master_id: Option<&str>,
    script: &str,
    name: &str,
    value: Option<&str>,
) -> R<Font> {
    let (script, name) = (script.trim(), name.trim());
    if script.is_empty() || name.is_empty() {
        return Err("Enter a field name.".into());
    }
    if name.chars().count() > 63 || value.is_some_and(|v| v.chars().count() > 255) {
        return Err("Field names take up to 63 characters and values up to 255.".into());
    }
    if let Some(id) = master_id {
        if font.master(id).is_none() {
            return Err(format!("No master with id \"{id}\"."));
        }
    }
    let mut f = font.clone();
    match (master_id, value) {
        (Some(id), Some(v)) => {
            f.info
                .dimensions
                .entry(id.to_string())
                .or_default()
                .entry(script.to_string())
                .or_default()
                .insert(name.to_string(), v.to_string());
        }
        (None, Some(_)) => return Err("A note belongs to one master.".into()),
        (_, None) => {
            for (id, scripts) in &mut f.info.dimensions {
                if master_id.is_none_or(|m| m == id) {
                    if let Some(fields) = scripts.get_mut(script) {
                        fields.remove(name);
                    }
                    scripts.retain(|_, fields| !fields.is_empty());
                }
            }
            f.info.dimensions.retain(|_, scripts| !scripts.is_empty());
        }
    }
    Ok(f)
}

/// Replaces the virtual masters. Each needs a name (unique) and a location on the
/// font's axes, inside each axis' range (extend the axis first if needed).
/// Replaces the number values for feature tokens (S64): by name, then by master id.
/// Names are like `padding` (letters, digits and _, not starting with a digit).
pub fn set_numbers(
    font: &Font,
    numbers: std::collections::BTreeMap<String, std::collections::BTreeMap<String, f64>>,
) -> R<Font> {
    let mut out = std::collections::BTreeMap::new();
    for (name, by_master) in numbers {
        let n = name.trim().to_string();
        let ok = n
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
        if !ok {
            return Err(format!(
                "\"{n}\" can't be a number name: use letters, digits and _, starting with a letter."
            ));
        }
        let mut values = std::collections::BTreeMap::new();
        for m in &font.masters {
            let v = by_master.get(&m.id).copied().unwrap_or(0.0);
            if !v.is_finite() {
                return Err(format!("{n}: enter a number for {}.", m.name));
            }
            values.insert(m.id.clone(), v);
        }
        out.insert(n, values);
    }
    let mut f = font.clone();
    f.info.numbers = out;
    Ok(f)
}

pub fn set_virtual_masters(font: &Font, list: Vec<crate::VirtualMaster>) -> R<Font> {
    let mut names = std::collections::HashSet::new();
    for vm in &list {
        let name = vm.name.trim();
        if name.is_empty() {
            return Err("A virtual master needs a name.".into());
        }
        if !names.insert(name.to_string()) {
            return Err(format!("There are two virtual masters named \"{name}\"."));
        }
        for (tag, v) in &vm.location {
            let a = font
                .axes
                .iter()
                .find(|a| &a.tag == tag)
                .ok_or_else(|| format!("{name}: there is no axis \"{tag}\"."))?;
            let (lo, _, hi) = crate::designspace::design_bounds(a);
            if !v.is_finite() || *v < lo.min(hi) || *v > lo.max(hi) {
                return Err(format!(
                    "{name}: {} {v} is outside the axis range; widen the axis in Font settings › Masters and axes first.",
                    a.name
                ));
            }
        }
    }
    let mut f = font.clone();
    f.info.virtual_masters = list
        .into_iter()
        .map(|mut vm| {
            vm.name = vm.name.trim().to_string();
            vm
        })
        .collect();
    Ok(f)
}

/// Turns "Use Typo Metrics" (OS/2 fsSelection bit 7) on or off for the whole font.
pub fn set_use_typo_metrics(font: &Font, on: bool) -> R<Font> {
    let mut f = font.clone();
    f.info.use_typo_metrics = on;
    Ok(f)
}

/// Turns the legacy kern table ("Export kern Table") on or off.
pub fn set_export_kern_table(font: &Font, on: bool) -> R<Font> {
    let mut f = font.clone();
    f.info.export_kern_table = on;
    Ok(f)
}

/// Moves one guide between a layer's local list and its master's global list,
/// keeping its position, angle, name and lock. Appended to the target list.
pub fn move_guide(font: &Font, glyph: &str, key: &str, index: usize, to_global: bool) -> R<Font> {
    let mut f = font.clone();
    let guide = if to_global {
        let layer = f
            .glyph_mut(glyph)
            .and_then(|g| g.layer_mut(key))
            .ok_or_else(|| format!("No layer for \"{glyph}\""))?;
        if index >= layer.guides.len() {
            return Err("No guide at that position.".into());
        }
        layer.guides.remove(index)
    } else {
        let m = f
            .masters
            .iter_mut()
            .find(|m| m.id == key)
            .ok_or_else(|| format!("No master with id \"{key}\""))?;
        if index >= m.guides.len() {
            return Err("No guide at that position.".into());
        }
        m.guides.remove(index)
    };
    if to_global {
        let m = f
            .masters
            .iter_mut()
            .find(|m| m.id == key)
            .ok_or_else(|| format!("No master with id \"{key}\""))?;
        m.guides.push(guide);
    } else {
        let layer = f
            .glyph_mut(glyph)
            .and_then(|g| g.layer_mut(key))
            .ok_or_else(|| format!("No layer for \"{glyph}\""))?;
        layer.guides.push(guide);
    }
    Ok(f)
}

fn check_axes(axes: &[Axis]) -> R<()> {
    let mut tags = HashSet::new();
    for a in axes {
        if a.name.trim().is_empty() {
            return Err("Every axis needs a name.".into());
        }
        if a.tag.len() != 4 || !a.tag.chars().all(|c| c.is_ascii_graphic() || c == ' ') {
            return Err(format!(
                "Axis tag \"{}\" must be 4 ASCII characters, like wght.",
                a.tag
            ));
        }
        if !tags.insert(a.tag.as_str()) {
            return Err(format!("Axis tag \"{}\" is used twice.", a.tag));
        }
        if !(a.min.is_finite() && a.default.is_finite() && a.max.is_finite())
            || !(a.min <= a.default && a.default <= a.max)
        {
            return Err(format!(
                "Axis \"{}\" needs minimum ≤ default ≤ maximum.",
                a.name
            ));
        }
        let mut prev: Option<(f64, f64)> = None;
        for &(u, d) in &a.map {
            if !(u.is_finite() && d.is_finite()) || u < a.min || u > a.max {
                return Err(format!(
                    "Axis \"{}\" mapping points must be finite user values inside the axis range.",
                    a.name
                ));
            }
            if let Some((pu, pd)) = prev {
                if u <= pu || d < pd {
                    return Err(format!(
                        "Axis \"{}\" mapping must rise: user values strictly up, design values never down.",
                        a.name
                    ));
                }
            }
            prev = Some((u, d));
        }
        for l in &a.labels {
            if l.name.trim().is_empty() {
                return Err(format!(
                    "Every value label on axis \"{}\" needs a name.",
                    a.name
                ));
            }
            let in_range = |v: f64| v.is_finite() && v >= a.min && v <= a.max;
            if !in_range(l.value) {
                return Err(format!(
                    "Axis \"{}\" value label \"{}\" must sit inside the axis range.",
                    a.name, l.name
                ));
            }
            if let (Some(lo), Some(hi)) = (l.min, l.max) {
                if !in_range(lo) || !in_range(hi) || lo > l.value || l.value > hi {
                    return Err(format!(
                        "Axis \"{}\" value label \"{}\" needs a range around its value.",
                        a.name, l.name
                    ));
                }
            } else if l.min.is_some() != l.max.is_some() {
                return Err(format!(
                    "Axis \"{}\" value label \"{}\" needs both ends of a range, or neither.",
                    a.name, l.name
                ));
            }
            if let Some(linked) = l.linked_value {
                if !in_range(linked) {
                    return Err(format!(
                        "Axis \"{}\" value label \"{}\" links to a value outside the axis range.",
                        a.name, l.name
                    ));
                }
            }
        }
    }
    Ok(())
}

/// Replaces the axes. Masters and instances lose locations on removed axes and get
/// the default on new axes.
pub fn set_axes(font: &Font, axes: Vec<Axis>) -> R<Font> {
    check_axes(&axes)?;
    let mut f = font.clone();
    let fix = |loc: &mut BTreeMap<String, f64>| {
        loc.retain(|tag, _| axes.iter().any(|a| &a.tag == tag));
        for a in &axes {
            // Locations are design-space; the default a new axis gets is the mapped one.
            let dflt = crate::designspace::design_bounds(a).1;
            loc.entry(a.tag.clone()).or_insert(dflt);
        }
    };
    f.masters.iter_mut().for_each(|m| fix(&mut m.location));
    f.instances.iter_mut().for_each(|i| fix(&mut i.location));
    // Brace layers move like masters (and go when there are no axes left); bracket
    // layers lose ranges on removed axes, and are dropped if no range is left.
    for g in &mut f.glyphs {
        for l in &mut g.layers {
            if let Some(loc) = &mut l.location {
                fix(loc);
            }
            l.bracket.retain(|r| axes.iter().any(|a| a.tag == r.tag));
        }
        g.layers.retain(|l| {
            l.is_master()
                || (l.location.is_some() && !axes.is_empty())
                || !l.bracket.is_empty()
                || l.smart.is_some()
                || l.color.is_some()
        });
    }
    f.axes = axes;
    Ok(f)
}

fn check_location(font: &Font, loc: &BTreeMap<String, f64>) -> R<BTreeMap<String, f64>> {
    let mut out = BTreeMap::new();
    for a in &font.axes {
        let (min, dflt, max) = crate::designspace::design_bounds(a);
        let v = loc.get(&a.tag).copied().unwrap_or(dflt);
        if !v.is_finite() || v < min || v > max {
            return Err(format!("{} must be between {} and {}.", a.name, min, max));
        }
        out.insert(a.tag.clone(), v);
    }
    Ok(out)
}

/// An instance may sit outside the axes: its static font is extrapolated.
fn instance_location(font: &Font, loc: &BTreeMap<String, f64>) -> R<BTreeMap<String, f64>> {
    let mut out = BTreeMap::new();
    for a in &font.axes {
        let v = loc
            .get(&a.tag)
            .copied()
            .unwrap_or_else(|| crate::designspace::design_bounds(a).1);
        if !v.is_finite() {
            return Err(format!("{} needs a number.", a.name));
        }
        out.insert(a.tag.clone(), v);
    }
    Ok(out)
}

fn new_master_id(font: &Font) -> String {
    (1..)
        .map(|n| format!("m{n:02}"))
        .find(|id| font.master(id).is_none())
        .expect("ids are unbounded")
}

/// The layers that come with a master besides its own: its colour layers, alternates
/// and smart poles. Intermediate and backup layers stay with the master they were
/// made from.
pub(crate) fn companion_layers<'a>(
    g: &'a Glyph,
    master_id: &'a str,
) -> impl Iterator<Item = &'a Layer> + 'a {
    g.layers.iter().filter(move |l| {
        l.master_id == master_id
            && (l.color.is_some() || !l.bracket.is_empty() || l.smart.is_some())
    })
}

/// Adds `layers` to `g`, in order, as extra layers of `master_id` with new ids.
pub(crate) fn push_layers(g: &mut Glyph, layers: Vec<Layer>, master_id: &str) {
    for mut l in layers {
        l.master_id = master_id.into();
        l.id = Some(g.new_layer_id(master_id));
        g.layers.push(l);
    }
}

/// Removes everything drawn in a layer; its width and paint stay.
fn clear_drawing(l: &mut Layer) {
    l.shapes.clear();
    l.anchors.clear();
    l.guides.clear();
    l.hints.clear();
    l.tt_hints.clear();
    l.background = None;
    l.annotations.clear();
}

/// Adds a master that starts as a copy of `copy_from` (outlines, colour layers,
/// alternates, smart poles, metrics and kerning).
/// Returns the new font and the new master's id.
pub fn add_master(
    font: &Font,
    copy_from: &str,
    name: &str,
    location: &BTreeMap<String, f64>,
) -> R<(Font, String)> {
    let src = font
        .master(copy_from)
        .ok_or_else(|| format!("No master with id \"{copy_from}\"."))?
        .clone();
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a master name.".into());
    }
    let location = check_location(font, location)?;
    let mut f = font.clone();
    let id = new_master_id(&f);
    for g in &mut f.glyphs {
        let extra: Vec<Layer> = companion_layers(g, copy_from).cloned().collect();
        if let Some(l) = g.layer(copy_from).cloned() {
            let mut l = l;
            l.master_id = id.clone();
            g.layers.push(l);
        }
        push_layers(g, extra, &id);
    }
    if let Some(palettes) = f.master_palettes.get(copy_from).cloned() {
        f.master_palettes.insert(id.clone(), palettes);
    }
    for table in f.kerning_tables_mut() {
        if let Some(k) = table.get(copy_from).cloned() {
            table.insert(id.clone(), k);
        }
    }
    for metric in &mut f.info.named_metrics {
        if let Some(zone) = metric.values.get(copy_from).copied() {
            metric.values.insert(id.clone(), zone);
        }
    }
    if let Some(notes) = f.info.dimensions.get(copy_from).cloned() {
        f.info.dimensions.insert(id.clone(), notes);
    }
    f.masters.push(crate::model::Master {
        linked: None,
        id: id.clone(),
        name: name.into(),
        location,
        metrics: src.metrics,
        guides: src.guides.clone(),
        alignment_zones: src.alignment_zones.clone(),
        stems: src.stems.clone(),
        vertical: src.vertical,
        custom_parameters: src.custom_parameters.clone(),
        icon_name: None,
    });
    Ok((f, id))
}

/// Adds a master whose glyphs keep their widths but have nothing drawn (SMO-492).
pub fn add_empty_master(
    font: &Font,
    name: &str,
    location: &BTreeMap<String, f64>,
) -> R<(Font, String)> {
    let from = crate::interpolate::default_master(font).id.clone();
    let (mut f, id) = add_master(font, &from, name, location)?;
    for g in &mut f.glyphs {
        // The new master's layers: its own and the ones that come with it.
        g.layers
            .iter_mut()
            .filter(|l| l.master_id == id)
            .for_each(clear_drawing);
    }
    for table in f.kerning_tables_mut() {
        table.remove(&id);
    }
    Ok((f, id))
}

/// Moves a master to position `to` in the font's list of masters.
pub fn move_master(font: &Font, id: &str, to: usize) -> R<Font> {
    let at = font
        .masters
        .iter()
        .position(|m| m.id == id)
        .ok_or_else(|| format!("No master with id \"{id}\"."))?;
    let mut f = font.clone();
    let m = f.masters.remove(at);
    f.masters.insert(to.min(f.masters.len()), m);
    Ok(f)
}

/// Sets one vertical metric to the same value in every master.
pub fn set_metric_everywhere(font: &Font, field: &str, value: f64) -> R<Font> {
    if !value.is_finite() {
        return Err("Enter a number.".into());
    }
    let mut f = font.clone();
    for m in &mut f.masters {
        let x = &mut m.metrics;
        *match field {
            "ascender" => &mut x.ascender,
            "capHeight" => &mut x.cap_height,
            "xHeight" => &mut x.x_height,
            "descender" => &mut x.descender,
            "italicAngle" => &mut x.italic_angle,
            _ => return Err(format!("There is no metric called \"{field}\".")),
        } = value;
    }
    Ok(f)
}

/// A glyph in the current font whose incoming layer can't interpolate with the default.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignGlyphIssue {
    pub glyph: String,
    pub issues: Vec<String>,
}

/// What adding one master from another font would do, shown before the user commits:
/// how many glyphs the source master carries, how many line up with this font, which
/// glyphs are missing (they become empty layers) and which won't interpolate.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeignMasterPreview {
    pub master_id: String,
    pub name: String,
    pub location: Location,
    /// Glyphs the source master has a layer for.
    pub glyph_count: usize,
    /// Current glyphs that also exist in the source master.
    pub matched: usize,
    /// Current glyphs the source master lacks; they are added as empty layers.
    pub missing: Vec<String>,
    pub incompatible: Vec<ForeignGlyphIssue>,
}

/// Reports compatibility of one `source` master against the current font's default master,
/// without changing anything. The reference is the current default layer of each glyph.
pub fn preview_foreign_master(
    current: &Font,
    source: &Font,
    master_id: &str,
) -> R<ForeignMasterPreview> {
    let src = source
        .master(master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\" in the source font."))?;
    let def = crate::interpolate::default_master(current);
    let glyph_count = source
        .glyphs
        .iter()
        .filter(|g| g.layer(master_id).is_some())
        .count();
    let mut matched = 0;
    let mut missing = Vec::new();
    let mut incompatible = Vec::new();
    for g in &current.glyphs {
        let Some(reference) = g.layer(&def.id) else {
            continue;
        };
        match source.glyph(&g.name).and_then(|sg| sg.layer(master_id)) {
            None => missing.push(g.name.clone()),
            Some(layer) => {
                matched += 1;
                let issues = crate::interpolate::compare(&src.name, reference, &def.name, layer);
                if !issues.is_empty() {
                    incompatible.push(ForeignGlyphIssue {
                        glyph: g.name.clone(),
                        issues,
                    });
                }
            }
        }
    }
    Ok(ForeignMasterPreview {
        master_id: master_id.into(),
        name: src.name.clone(),
        location: src.location.clone(),
        glyph_count,
        matched,
        missing,
        incompatible,
    })
}

/// Adds a master copied from another font's `master_id`, placed at `location` in this
/// font's design space. Glyphs the source lacks become empty layers (returned as the
/// warning list). The new master gets this font's colour layers, alternates and smart
/// poles, drawn as in the source where it has the same one (for colour, as many
/// layers), else as in the default master; kerning is kept only for pairs whose sides exist in this font.
/// Returns the new font and the names of the glyphs filled as empty layers.
pub fn add_master_from(
    current: &Font,
    source: &Font,
    master_id: &str,
    name: &str,
    location: &Location,
) -> R<(Font, Vec<String>)> {
    let src = source
        .master(master_id)
        .ok_or_else(|| format!("No master with id \"{master_id}\" in the source font."))?;
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a master name.".into());
    }
    let location = check_location(current, location)?;
    let def = crate::interpolate::default_master(current);
    let mut f = current.clone();
    let id = new_master_id(&f);
    let mut missing = Vec::new();
    for g in &mut f.glyphs {
        let theirs = source.glyph(&g.name);
        let layer = theirs.and_then(|sg| sg.layer(master_id));
        let width = layer.or_else(|| g.layer(&def.id)).map_or(0.0, |l| l.width);
        // This font's colour layers, alternates and poles, so that every master has
        // the same ones.
        let mut extra: Vec<Layer> = companion_layers(g, &def.id).cloned().collect();
        let drawn: Vec<&Layer> = theirs
            .map(|sg| companion_layers(sg, master_id).collect())
            .unwrap_or_default();
        let count =
            |all: &mut dyn Iterator<Item = &Layer>| all.filter(|l| l.color.is_some()).count();
        let same_colors = count(&mut extra.iter()) == count(&mut drawn.iter().copied());
        let mut colors = drawn.iter().filter(|l| l.color.is_some());
        for own in &mut extra {
            let from = if own.color.is_some() {
                colors.next().filter(|_| same_colors)
            } else {
                drawn
                    .iter()
                    .find(|l| l.color.is_none() && l.bracket == own.bracket && l.smart == own.smart)
            };
            if layer.is_none() {
                clear_drawing(own);
            } else if let Some(from) = from {
                // The source's drawing and stroke width; this font's paint.
                let mut color = own.color.take();
                if let (Some(c), Some(s)) = (
                    color.as_mut().and_then(|c| c.stroke.as_mut()),
                    from.color.as_ref().and_then(|c| c.stroke),
                ) {
                    c.width = s.width;
                }
                *own = (*from).clone();
                own.color = color;
            }
            if own.color.is_some() {
                own.width = width;
            }
        }
        match layer {
            Some(layer) => {
                let mut l = layer.clone();
                l.master_id = id.clone();
                g.layers.push(l);
            }
            None => {
                g.layers.push(Layer::new(id.clone(), width));
                missing.push(g.name.clone());
            }
        }
        push_layers(g, extra, &id);
    }
    // Keep kerning only for sides this font knows: a glyph name, or a group some glyph uses.
    let glyphs: HashSet<&str> = current.glyphs.iter().map(|g| g.name.as_str()).collect();
    let groups: HashSet<&str> = current
        .glyphs
        .iter()
        .flat_map(|g| [&g.left_group, &g.right_group, &g.top_group, &g.bottom_group])
        .filter_map(|group| group.as_deref())
        .collect();
    let resolves = |side: &str| match side.strip_prefix('@') {
        Some(g) => groups.contains(g),
        None => glyphs.contains(side),
    };
    for direction in KernDirection::ALL {
        if let Some(pairs) = source.kerning_in(direction).get(master_id) {
            let kept: Vec<KernPair> = pairs
                .iter()
                .filter(|p| resolves(&p.left) && resolves(&p.right))
                .cloned()
                .collect();
            if !kept.is_empty() {
                f.kerning_in_mut(direction).insert(id.clone(), kept);
            }
        }
    }
    // Named metrics of the same name and scope take the source master's values.
    for metric in &mut f.info.named_metrics {
        let zone = source
            .info
            .named_metrics
            .iter()
            .find(|m| m.name == metric.name && m.filter == metric.filter)
            .and_then(|m| m.values.get(master_id));
        if let Some(zone) = zone {
            metric.values.insert(id.clone(), *zone);
        }
    }
    if let Some(notes) = source.info.dimensions.get(master_id) {
        f.info.dimensions.insert(id.clone(), notes.clone());
    }
    f.masters.push(Master {
        linked: None,
        id,
        name: name.into(),
        location,
        metrics: src.metrics,
        guides: src.guides.clone(),
        alignment_zones: src.alignment_zones.clone(),
        stems: src.stems.clone(),
        vertical: src.vertical,
        custom_parameters: src.custom_parameters.clone(),
        icon_name: None,
    });
    Ok((f, missing))
}

pub fn update_master(
    font: &Font,
    id: &str,
    name: &str,
    location: &BTreeMap<String, f64>,
    metrics: Metrics,
) -> R<Font> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Enter a master name.".into());
    }
    let location = check_location(font, location)?;
    let m = [
        metrics.ascender,
        metrics.cap_height,
        metrics.x_height,
        metrics.descender,
        metrics.italic_angle,
    ];
    if m.iter().any(|v| !v.is_finite()) {
        return Err("Metrics must be numbers.".into());
    }
    let mut f = font.clone();
    let master = f
        .masters
        .iter_mut()
        .find(|m| m.id == id)
        .ok_or_else(|| format!("No master with id \"{id}\"."))?;
    master.name = name.into();
    master.location = location;
    master.metrics = metrics;
    Ok(f)
}

/// Removes a master with its layers and kerning. The last master can't be removed.
pub fn remove_master(font: &Font, id: &str) -> R<Font> {
    if font.master(id).is_none() {
        return Err(format!("No master with id \"{id}\"."));
    }
    if font.masters.len() == 1 {
        return Err("A font needs at least one master.".into());
    }
    let mut f = font.clone();
    f.masters.retain(|m| m.id != id);
    f.glyphs
        .iter_mut()
        .for_each(|g| g.layers.retain(|l| l.master_id != id));
    for table in f.kerning_tables_mut() {
        table.remove(id);
    }
    f.info.dimensions.remove(id);
    // Or the next master to get this id would take over its colours.
    f.master_palettes.remove(id);
    Ok(f)
}

pub fn set_instances(font: &Font, instances: Vec<Instance>) -> R<Font> {
    let mut names = HashSet::new();
    let mut out = Vec::with_capacity(instances.len());
    for mut i in instances {
        i.name = i.name.trim().to_string();
        if i.name.is_empty() {
            return Err("Every instance needs a name.".into());
        }
        // OS/2 and post parameters of its own (SMO-169).
        i.custom_parameters =
            set_custom_parameters(font, std::mem::take(&mut i.custom_parameters))?
                .info
                .custom_parameters;
        // A family name of its own; the font's family (or nothing) means none.
        i.family_name = i
            .family_name
            .map(|f| f.trim().to_string())
            .filter(|f| !f.is_empty() && *f != font.info.family_name);
        if let Some(f) = &i.family_name {
            if f.chars().count() > 63 {
                return Err(format!(
                    "Family name \"{f}\" is too long; use at most 63 characters."
                ));
            }
        }
        // Names only need to be unique within a family: one source can export a
        // "Bold" for each of its families.
        if !names.insert((i.family_name.clone(), i.name.clone())) {
            return Err(match &i.family_name {
                Some(f) => format!(
                    "Instance name \"{}\" is used twice in family \"{f}\".",
                    i.name
                ),
                None => format!("Instance name \"{}\" is used twice.", i.name),
            });
        }
        i.location = instance_location(font, &i.location)?;
        check_names(&mut i.names, &i.name)?;
        out.push(i);
    }
    let mut f = font.clone();
    f.instances = out;
    Ok(f)
}

/// Trims an instance's naming overrides (empty means unset) and checks them: the
/// PostScript name is printable ASCII without spaces, at most 63 characters, and the
/// file name has none of the characters Windows forbids.
fn check_names(n: &mut crate::NameOverrides, instance: &str) -> R<()> {
    for v in [
        &mut n.postscript_font_name,
        &mut n.full_name,
        &mut n.compatible_full_name,
        &mut n.style_map_family_name,
        &mut n.file_name,
    ] {
        *v = v
            .take()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
    }
    if let Some(ps) = &n.postscript_font_name {
        if ps.len() > 63 || !ps.chars().all(|c| c.is_ascii_graphic()) {
            return Err(format!(
                "{instance}: PostScript name \"{ps}\" must be at most 63 ASCII letters, digits or punctuation, with no spaces."
            ));
        }
    }
    if let Some(f) = &n.file_name {
        if f.chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        {
            return Err(format!(
                "{instance}: file name \"{f}\" can't contain < > : \" / \\ | ? or *."
            ));
        }
    }
    for r in &n.records {
        if matches!(r.name_id, 1 | 2 | 3 | 5 | 6) || r.value.trim().is_empty() {
            return Err(format!(
                "{instance}: name table entry \"{}\" isn't allowed.",
                r.to_glyphs()
            ));
        }
    }
    Ok(())
}

/// Replaces the family's variable fonts. Empty means one variable font at full range.
pub fn set_variable_fonts(font: &Font, list: Vec<VariableFontSetting>) -> R<Font> {
    let mut names = HashSet::new();
    let mut files = HashSet::new();
    let mut out = Vec::with_capacity(list.len());
    for mut s in list {
        s.name = s.name.trim().to_string();
        s.file_name = s.file_name.trim().to_string();
        if s.name.is_empty() {
            return Err("Every variable font needs a name.".into());
        }
        if !names.insert(s.name.clone()) {
            return Err(format!("Variable font name \"{}\" is used twice.", s.name));
        }
        if s.file_name.is_empty() {
            return Err(format!("Variable font \"{}\" needs a file name.", s.name));
        }
        if s.file_name.contains(['/', '\\', ':']) {
            return Err(format!(
                "File name \"{}\" must not contain a path.",
                s.file_name
            ));
        }
        if !files.insert(s.file_name.clone()) {
            return Err(format!("File name \"{}\" is used twice.", s.file_name));
        }
        s.family_name = s
            .family_name
            .map(|f| f.trim().to_string())
            .filter(|f| !f.is_empty());
        if let Some(f) = &s.family_name {
            if f.chars().count() > 63 {
                return Err(format!(
                    "Family name \"{f}\" is too long; use at most 63 characters."
                ));
            }
        }
        s.axis_mappings.retain(|_, map| !map.is_empty());
        for (tag, map) in &s.axis_mappings {
            let Some(a) = font.axes.iter().find(|a| &a.tag == tag) else {
                return Err(format!(
                    "Variable font \"{}\" maps unknown axis \"{tag}\".",
                    s.name
                ));
            };
            crate::designspace::check_axis_mapping(a, map)
                .map_err(|e| format!("{}: {e}", s.name))?;
        }
        // Ranges are read in this variable font's own user values.
        let mapped = crate::designspace::with_axis_mappings(font, &s);
        let mut tags = HashSet::new();
        for sub in &s.axes {
            let Some(a) = mapped.axes.iter().find(|a| a.tag == sub.tag) else {
                return Err(format!(
                    "Variable font \"{}\" subsets unknown axis \"{}\".",
                    s.name, sub.tag
                ));
            };
            if !tags.insert(sub.tag.clone()) {
                return Err(format!(
                    "Variable font \"{}\" lists axis \"{}\" twice.",
                    s.name, sub.tag
                ));
            }
            let lo = sub.min.unwrap_or(a.min);
            let hi = sub.max.unwrap_or(a.max);
            if !(lo.is_finite() && hi.is_finite()) || lo > hi || lo < a.min || hi > a.max {
                return Err(format!(
                    "Variable font \"{}\" range on \"{}\" must sit inside the axis range, minimum ≤ maximum.",
                    s.name, a.name
                ));
            }
        }
        for g in &s.glyphs {
            if font.glyph(g).is_none() {
                return Err(format!(
                    "Variable font \"{}\" keeps unknown glyph \"{}\".",
                    s.name, g
                ));
            }
        }
        out.push(s);
    }
    let mut f = font.clone();
    f.variable_fonts = out;
    Ok(f)
}

/// Problems with the design space that block interpolation or export.
pub fn warnings(font: &Font) -> Vec<String> {
    let mut w = Vec::new();
    if font.masters.len() > 1 && font.axes.is_empty() {
        w.push(
            "There are several masters but no axes. Add an axis in Font settings › Masters and axes.".into(),
        );
    }
    if !font.axes.is_empty()
        && !font
            .masters
            .iter()
            .any(|m| normalize(font, &m.location).is_empty())
    {
        w.push(
            "No master sits at the default location of every axis; interpolation needs one.".into(),
        );
    }
    let locs: Vec<_> = font
        .masters
        .iter()
        .map(|m| normalize(font, &m.location))
        .collect();
    for (i, l) in locs.iter().enumerate() {
        if let Some(j) = locs[..i].iter().position(|o| o == l) {
            w.push(format!(
                "{} and {} are at the same location.",
                font.masters[j].name, font.masters[i].name
            ));
        }
    }
    // Components on missing glyphs or in a cycle (SMO-88).
    w.extend(crate::badrefs::messages(font));
    w
}

#[cfg(test)]
mod other_settings_tests {
    use super::*;
    use crate::sample::sample_font;

    #[test]
    fn keyboard_increments_are_checked_and_defaults_stored_as_none() {
        let f = sample_font();
        let inc = crate::KeyboardIncrements {
            small: 2.0,
            big: 20.0,
            huge: 200.0,
        };
        let g = set_keyboard_increments(&f, Some(inc)).unwrap();
        assert_eq!(g.info.keyboard_increments, Some(inc));
        let d = set_keyboard_increments(&g, Some(Default::default())).unwrap();
        assert_eq!(d.info.keyboard_increments, None);
        let bad = crate::KeyboardIncrements { small: 0.0, ..inc };
        assert!(set_keyboard_increments(&f, Some(bad)).is_err());
    }

    #[test]
    fn master_icon_is_the_glyphs_parameter() {
        let f = sample_font();
        let id = f.masters[0].id.clone();
        let g = set_master_icon(&f, &id, Some("n")).unwrap();
        assert_eq!(master_icon_glyph(&g, &g.masters[0]), Some("n"));
        let p = &g.masters[0].custom_parameters;
        assert_eq!(
            p.iter().filter(|p| p.name == MASTER_ICON_PARAMETER).count(),
            1
        );
        assert!(set_master_icon(&g, &id, Some("nonexistent")).is_err());
        let h = set_master_icon(&g, &id, None).unwrap();
        assert_eq!(master_icon_glyph(&h, &h.masters[0]), None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sample::sample_font;

    #[test]
    fn a_copied_master_gets_the_named_metric_values() {
        let mut f = crate::sample::sample_font();
        let from = f.masters[0].id.clone();
        let zone = crate::model::Zone {
            position: 500.0,
            size: 10.0,
        };
        f.info.named_metrics = vec![crate::model::NamedMetric {
            name: "shoulder".into(),
            filter: String::new(),
            values: BTreeMap::from([(from.clone(), zone)]),
        }];
        let (next, id) = add_master(&f, &from, "Copy", &Default::default()).unwrap();
        assert_eq!(next.info.named_metrics[0].values.get(&id), Some(&zone));
        let (other, _) = add_master_from(&f, &f, &from, "Again", &Default::default()).unwrap();
        let new = other.masters.last().unwrap().id.clone();
        assert_eq!(other.info.named_metrics[0].values.get(&new), Some(&zone));
    }

    #[test]
    fn sets_line_spacing_and_refuses_bad_values() {
        let f = crate::sample::sample_font();
        let v = crate::VerticalMetrics {
            win_ascent: Some(1100.0),
            typo_line_gap: Some(200.0),
            ..Default::default()
        };
        let g = set_vertical_metrics(&f, "m01", v).unwrap();
        assert_eq!(g.masters[0].vertical, v);
        let bad = crate::VerticalMetrics {
            win_descent: Some(-5.0),
            ..Default::default()
        };
        assert!(set_vertical_metrics(&f, "m01", bad).is_err());
        assert!(set_vertical_metrics(&f, "nope", v).is_err());
        assert!(
            set_use_typo_metrics(&f, true)
                .unwrap()
                .info
                .use_typo_metrics
        );
    }

    #[test]
    fn hinting_options_and_gasp_are_checked() {
        // SMO-30
        use crate::{GaspRange, Hinting};
        let f = sample_font();
        let with = |h: Hinting| set_hinting(&f, h);
        assert!(with(Hinting {
            stem_width_mode: Some("qsx".into()),
            ..Hinting::default()
        })
        .unwrap_err()
        .contains("three letters"));
        assert!(with(Hinting {
            default_script: Some("Latin".into()),
            ..Hinting::default()
        })
        .unwrap_err()
        .contains("script tag"));
        assert!(with(Hinting {
            hinting_limit: Some(20),
            ..Hinting::default()
        })
        .unwrap_err()
        .contains("hinting limit"));
        assert!(with(Hinting {
            x_height_snapping_exceptions: Some("12-8".into()),
            ..Hinting::default()
        })
        .unwrap_err()
        .contains("backwards"));
        // Blank text fields are stored as unset.
        let g = with(Hinting {
            default_script: Some("  ".into()),
            hinting_limit: Some(0),
            ..Hinting::default()
        })
        .unwrap();
        assert_eq!(g.info.hinting.unwrap().default_script, None);
        let r = |max_ppem, flags| GaspRange { max_ppem, flags };
        assert!(set_gasp(&f, vec![r(8, 2), r(8, 15)]).is_err());
        assert!(set_gasp(&f, vec![r(8, 2), r(100, 15)])
            .unwrap_err()
            .contains("65535"));
        assert!(set_gasp(&f, vec![r(65535, 16)]).is_err());
        let g = set_gasp(&f, vec![r(8, 2), r(65535, 15)]).unwrap();
        assert_eq!(g.info.gasp.len(), 2);
    }

    #[test]
    fn hinting_settings() {
        use crate::Hinting;
        let f = sample_font();
        let h = Hinting {
            range_min: 10,
            ..Hinting::default()
        };
        let g = set_hinting(&f, h.clone()).unwrap();
        assert_eq!(g.info.hinting, Some(h));
        assert_eq!(
            set_hinting(&g, Hinting::default()).unwrap().info.hinting,
            None,
            "defaults aren't stored"
        );
        let bad = |h: Hinting| set_hinting(&f, h).unwrap_err();
        assert!(bad(Hinting {
            range_min: 60,
            ..Hinting::default()
        })
        .contains("larger"));
        assert!(bad(Hinting {
            range_max: 0,
            ..Hinting::default()
        })
        .contains("between 1 and 1000"));
        assert!(bad(Hinting {
            increase_x_height: 3,
            ..Hinting::default()
        })
        .contains("0 (off)"));
    }

    fn wght() -> Axis {
        Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 100.0,
            default: 400.0,
            max: 900.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        }
    }

    #[test]
    fn axes_update_locations() {
        let f = set_axes(&sample_font(), vec![wght()]).unwrap();
        assert_eq!(f.masters[0].location.get("wght"), Some(&400.0));
        let f = set_axes(&f, vec![]).unwrap();
        assert!(f.masters[0].location.is_empty());
        let mut bad = wght();
        bad.tag = "weight".into();
        assert!(set_axes(&f, vec![bad]).is_err());
        let mut bad = wght();
        bad.min = 500.0;
        assert!(set_axes(&f, vec![bad]).is_err());
        assert!(set_axes(&f, vec![wght(), wght()]).is_err());
    }

    #[test]
    fn axis_map_validation_and_default_fill() {
        let mut a = wght();
        a.map = vec![(100.0, 20.0), (400.0, 300.0), (900.0, 950.0)];
        // A new axis fills missing master locations with the design default (300).
        let f = set_axes(&sample_font(), vec![a.clone()]).unwrap();
        assert_eq!(f.masters[0].location.get("wght"), Some(&300.0));

        a.map = vec![(400.0, 300.0), (100.0, 20.0)];
        assert!(set_axes(&sample_font(), vec![a.clone()]).is_err());
        a.map = vec![(100.0, 300.0), (900.0, 20.0)];
        assert!(set_axes(&sample_font(), vec![a.clone()]).is_err());
        a.map = vec![(50.0, 20.0)];
        assert!(set_axes(&sample_font(), vec![a.clone()]).is_err());
        a.map = vec![(100.0, 20.0), (100.0, 30.0)];
        assert!(set_axes(&sample_font(), vec![a]).is_err());
    }

    #[test]
    fn axis_label_validation() {
        use crate::AxisValue;
        let label = |name: &str, value: f64| AxisValue {
            name: name.into(),
            value,
            min: None,
            max: None,
            elidable: false,
            linked_value: None,
        };
        let mut a = wght();
        a.labels = vec![label("Regular", 400.0), label("Bold", 700.0)];
        set_axes(&sample_font(), vec![a]).unwrap();

        let mut bad = wght();
        bad.labels = vec![label("", 400.0)];
        assert!(set_axes(&sample_font(), vec![bad])
            .unwrap_err()
            .contains("needs a name"));

        let mut bad = wght();
        bad.labels = vec![label("Too heavy", 950.0)];
        assert!(set_axes(&sample_font(), vec![bad])
            .unwrap_err()
            .contains("inside the axis range"));

        let mut bad = wght();
        bad.labels = vec![AxisValue {
            min: Some(500.0),
            ..label("Range", 600.0)
        }];
        assert!(set_axes(&sample_font(), vec![bad])
            .unwrap_err()
            .contains("both ends"));

        let mut bad = wght();
        bad.labels = vec![AxisValue {
            min: Some(700.0),
            max: Some(800.0),
            ..label("Range", 600.0)
        }];
        assert!(set_axes(&sample_font(), vec![bad])
            .unwrap_err()
            .contains("range around its value"));

        let mut bad = wght();
        bad.labels = vec![AxisValue {
            linked_value: Some(950.0),
            ..label("Bold", 700.0)
        }];
        assert!(set_axes(&sample_font(), vec![bad])
            .unwrap_err()
            .contains("outside the axis range"));
    }

    #[test]
    fn variable_font_validation() {
        use crate::model::{VariableAxisSubset, VariableFontSetting};
        let f = set_axes(&sample_font(), vec![wght()]).unwrap();
        let vf = |name: &str, file: &str| VariableFontSetting {
            axis_mappings: Default::default(),
            origin: None,
            export_stat: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            family_name: None,
            name_records: Vec::new(),
            name: name.into(),
            file_name: file.into(),
            axes: vec![VariableAxisSubset {
                tag: "wght".into(),
                min: Some(400.0),
                max: Some(700.0),
            }],
            glyphs: Vec::new(),
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
        };
        let ok =
            set_variable_fonts(&f, vec![vf("Light", "F-Light"), vf("Bold", "F-Bold")]).unwrap();
        assert_eq!(ok.variable_fonts.len(), 2);
        assert!(set_variable_fonts(&f, vec![])
            .unwrap()
            .variable_fonts
            .is_empty());

        assert!(set_variable_fonts(&f, vec![vf("", "F")])
            .unwrap_err()
            .contains("needs a name"));
        assert!(set_variable_fonts(&f, vec![vf("A", "F"), vf("A", "G")])
            .unwrap_err()
            .contains("used twice"));
        assert!(set_variable_fonts(&f, vec![vf("A", "")])
            .unwrap_err()
            .contains("needs a file name"));
        assert!(set_variable_fonts(&f, vec![vf("A", "dir/F")])
            .unwrap_err()
            .contains("must not contain a path"));
        assert!(set_variable_fonts(&f, vec![vf("A", "F"), vf("B", "F")])
            .unwrap_err()
            .contains("used twice"));

        let mut bad = vf("A", "F");
        bad.axes[0].tag = "wdth".into();
        assert!(set_variable_fonts(&f, vec![bad])
            .unwrap_err()
            .contains("unknown axis"));

        let mut bad = vf("A", "F");
        bad.axes[0].max = Some(950.0);
        assert!(set_variable_fonts(&f, vec![bad])
            .unwrap_err()
            .contains("inside the axis range"));

        let mut bad = vf("A", "F");
        bad.axes[0].min = Some(800.0);
        bad.axes[0].max = Some(500.0);
        assert!(set_variable_fonts(&f, vec![bad]).is_err());

        let mut bad = vf("A", "F");
        bad.glyphs = vec!["nope".into()];
        assert!(set_variable_fonts(&f, vec![bad])
            .unwrap_err()
            .contains("unknown glyph"));
    }

    #[test]
    fn add_update_remove_master() {
        let f = set_axes(&sample_font(), vec![wght()]).unwrap();
        let (f, id) =
            add_master(&f, "m01", "Bold", &BTreeMap::from([("wght".into(), 700.0)])).unwrap();
        assert_eq!(id, "m02");
        f.validate().unwrap();
        assert_eq!(f.glyph("H").unwrap().layers.len(), 2);
        assert_eq!(f.kerning.get("m02").map(Vec::len), Some(2));
        assert!(warnings(&f).is_empty());
        assert!(add_master(
            &f,
            "m01",
            "Too heavy",
            &BTreeMap::from([("wght".into(), 1000.0)])
        )
        .is_err());

        let f = update_master(
            &f,
            "m02",
            "Black",
            &BTreeMap::from([("wght".into(), 900.0)]),
            Metrics::default(),
        )
        .unwrap();
        assert_eq!(f.master("m02").unwrap().name, "Black");

        let f2 = remove_master(&f, "m02").unwrap();
        f2.validate().unwrap();
        assert_eq!(f2.glyph("H").unwrap().layers.len(), 1);
        assert!(!f2.kerning.contains_key("m02"));
        assert!(remove_master(&f2, "m01").is_err());
    }

    #[test]
    fn design_space_warnings() {
        let f = set_axes(&sample_font(), vec![wght()]).unwrap();
        // Move the only master off the default: no default master.
        let f = update_master(
            &f,
            "m01",
            "Regular",
            &BTreeMap::from([("wght".into(), 500.0)]),
            Metrics::default(),
        )
        .unwrap();
        assert_eq!(warnings(&f).len(), 1);
        let (f, _) =
            add_master(&f, "m01", "Copy", &BTreeMap::from([("wght".into(), 500.0)])).unwrap();
        assert!(warnings(&f).iter().any(|w| w.contains("same location")));
    }

    #[test]
    fn instances_and_info() {
        let f = set_axes(&sample_font(), vec![wght()]).unwrap();
        let i = |n: &str, v: f64| Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: n.into(),
            location: BTreeMap::from([("wght".into(), v)]),
            export: true,
            weight_class: None,
            width_class: None,
            style_link: None,
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            disabled_masters: Vec::new(),
            custom_parameters: Vec::new(),
        };
        let f = set_instances(&f, vec![i("Light", 300.0), i("Bold", 700.0)]).unwrap();
        assert_eq!(f.instances.len(), 2);
        assert!(set_instances(&f, vec![i("A", 300.0), i("A", 400.0)]).is_err());
        assert!(set_instances(&f, vec![i(" ", 300.0)]).is_err());
        // Outside the axis: extrapolated, so allowed. Not-a-number is not.
        assert!(set_instances(&f, vec![i("X", 2000.0)]).is_ok());
        assert!(set_instances(&f, vec![i("X", f64::NAN)]).is_err());
        // Names are unique per family: one "Bold" in each family is fine.
        let fam = |mut x: Instance, f: &str| {
            x.family_name = Some(f.into());
            x
        };
        let g =
            set_instances(&f, vec![i("Bold", 700.0), fam(i("Bold", 700.0), " Other ")]).unwrap();
        assert_eq!(g.instances[1].family_name.as_deref(), Some("Other"));
        let err = set_instances(
            &f,
            vec![fam(i("A", 300.0), "Other"), fam(i("A", 400.0), "Other")],
        )
        .unwrap_err();
        assert!(err.contains("in family \"Other\""), "{err}");
        // The font's own family, or an empty one, means none.
        let own = f.info.family_name.clone();
        let g =
            set_instances(&f, vec![fam(i("A", 300.0), &own), fam(i("B", 400.0), "  ")]).unwrap();
        assert!(g.instances.iter().all(|x| x.family_name.is_none()));
        assert!(set_instances(&f, vec![i("A", 300.0), fam(i("A", 400.0), &own)]).is_err());
        assert!(set_instances(&f, vec![fam(i("A", 300.0), &"x".repeat(64))]).is_err());
        let f = set_info(&f, " Kernest Sans ", 2048, 1, 5).unwrap();
        assert_eq!(
            (f.info.family_name.as_str(), f.info.units_per_em),
            ("Kernest Sans", 2048)
        );
        assert!(set_info(&f, "", 1000, 1, 0).is_err());
        assert!(set_info(&f, "X", 8, 1, 0).is_err());
    }

    #[test]
    fn add_master_from_other_font_reports_compatibility() {
        use crate::model::{Node, NodeKind, Shape};
        let current = set_axes(&sample_font(), vec![wght()]).unwrap();
        // A source font with a Bold master, one incompatible glyph and one glyph removed.
        let (mut source, _) = add_master(
            &set_axes(&sample_font(), vec![wght()]).unwrap(),
            "m01",
            "Bold",
            &BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        if let Shape::Path(p) = &mut source
            .glyph_mut("H")
            .unwrap()
            .layer_mut("m02")
            .unwrap()
            .shapes[0]
        {
            p.nodes.push(Node::new(0.0, 0.0, NodeKind::Line));
        }
        source.glyphs.retain(|g| g.name != "I");

        let p = preview_foreign_master(&current, &source, "m02").unwrap();
        assert_eq!(p.name, "Bold");
        assert_eq!(p.location.get("wght"), Some(&700.0));
        assert_eq!(p.missing, vec!["I".to_string()]);
        assert_eq!(p.matched, current.glyphs.len() - 1);
        assert_eq!(p.glyph_count, source.glyphs.len());
        assert!(p.incompatible.iter().any(|i| i.glyph == "H"));
        assert!(preview_foreign_master(&current, &source, "nope").is_err());

        let (f, missing) = add_master_from(
            &current,
            &source,
            "m02",
            "Bold",
            &BTreeMap::from([("wght".into(), 700.0)]),
        )
        .unwrap();
        assert_eq!(missing, vec!["I".to_string()]);
        f.validate().unwrap();
        assert_eq!(f.master("m02").unwrap().name, "Bold");
        // The missing glyph becomes an empty layer keeping the current advance.
        let i = f.glyph("I").unwrap().layer("m02").unwrap();
        assert!(i.shapes.is_empty());
        assert_eq!(
            i.width,
            current.glyph("I").unwrap().layer("m01").unwrap().width
        );
        // The incompatible glyph is still copied; the report warned about it.
        assert!(f.glyph("H").unwrap().layer("m02").is_some());
        // Kerning keeps the pairs whose sides exist in this font.
        assert_eq!(f.kerning.get("m02").map(Vec::len), Some(2));
        assert!(add_master_from(
            &current,
            &source,
            "m02",
            " ",
            &BTreeMap::from([("wght".into(), 700.0)])
        )
        .is_err());
        assert!(add_master_from(
            &current,
            &source,
            "m02",
            "X",
            &BTreeMap::from([("wght".into(), 2000.0)])
        )
        .is_err());
    }
}

#[cfg(test)]
mod master_tests {
    use super::*;

    #[test]
    fn empty_masters_order_and_shared_metrics() {
        let f = crate::sample::sample_font();
        let (f, id) = add_empty_master(&f, "Blank", &Default::default()).unwrap();
        let h = f.glyph("H").unwrap().layer(&id).unwrap();
        assert!(h.shapes.is_empty() && h.width > 0.0);
        let f = move_master(&f, &id, 0).unwrap();
        assert_eq!(f.masters[0].id, id);
        let f = set_metric_everywhere(&f, "xHeight", 512.0).unwrap();
        assert!(f.masters.iter().all(|m| m.metrics.x_height == 512.0));
        assert!(set_metric_everywhere(&f, "nope", 1.0).is_err());
    }

    #[test]
    fn dimension_notes_follow_their_master() {
        let f = crate::sample::sample_font();
        let m = f.masters[0].id.clone();
        let f = set_dimension(&f, Some(&m), "latin", "H stem", Some("90")).unwrap();
        let (f, copy) = add_master(&f, &m, "Copy", &BTreeMap::new()).unwrap();
        assert_eq!(f.info.dimensions[&copy]["latin"]["H stem"], "90");
        let f = set_dimension(&f, Some(&copy), "latin", "H stem", Some("120")).unwrap();
        assert_eq!(f.info.dimensions[&m]["latin"]["H stem"], "90");

        let gone = remove_master(&f, &copy).unwrap();
        assert!(!gone.info.dimensions.contains_key(&copy));
        let cleared = set_dimension(&f, None, "latin", "H stem", None).unwrap();
        assert!(cleared.info.dimensions.is_empty());

        assert!(set_dimension(&f, Some("nope"), "latin", "H stem", Some("1")).is_err());
        assert!(set_dimension(&f, Some(&m), "latin", " ", Some("1")).is_err());
    }
}

#[cfg(test)]
mod color_master_tests {
    use super::*;
    use crate::color::{add_color_layer, set_paint, set_stroke, Color, ColorStroke, Paint};
    use crate::interpolate::{add_master_at, check_glyph, generate_instances};

    fn at(wght: f64) -> BTreeMap<String, f64> {
        BTreeMap::from([("wght".into(), wght)])
    }

    /// A one-master font on a weight axis whose "O" has two colour layers.
    fn color_font() -> Font {
        let wght = Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let f = set_axes(&crate::sample::sample_font(), vec![wght]).unwrap();
        let palette = ["#ff0000", "#0000ff"].map(|c| Color::parse(c).unwrap());
        let f = crate::color::set_palettes(&f, vec![palette.to_vec()]).unwrap();
        let (f, _) = add_color_layer(&f, "O", "m01").unwrap();
        add_color_layer(&f, "O", "m01").unwrap().0
    }

    /// The new master has the same colour layers as `like`: paint and order, new ids.
    fn assert_matching(f: &Font, like: &str, id: &str) {
        let g = f.glyph("O").unwrap();
        let paints = |m: &str| -> Vec<Paint> {
            g.color_layers(m)
                .map(|l| l.color.as_ref().unwrap().paint.clone())
                .collect()
        };
        assert_eq!(paints(id).len(), 2);
        assert_eq!(paints(id), paints(like));
        let mut keys: Vec<&str> = g.layers.iter().map(|l| l.key()).collect();
        let count = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), count, "layer ids are unique");
        assert!(check_glyph(f, "O").is_empty(), "{:?}", check_glyph(f, "O"));
    }

    #[test]
    fn copied_and_empty_masters_get_the_colour_layers() {
        let f = color_font();
        let (copy, id) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        assert_matching(&copy, "m01", &id);
        let g = copy.glyph("O").unwrap();
        assert!(g
            .color_layers("m01")
            .zip(g.color_layers(&id))
            .all(|(a, b)| a.shapes == b.shapes));

        let (empty, id) = add_empty_master(&f, "Bold", &at(700.0)).unwrap();
        let g = empty.glyph("O").unwrap();
        assert_eq!(g.color_layers(&id).count(), 2);
        assert!(g.color_layers(&id).all(|l| l.shapes.is_empty()));
    }

    #[test]
    fn a_master_takes_its_palettes_along_and_removal_drops_them() {
        let f = color_font();
        let own = vec![vec![Color::BLACK, Color::BLACK]];
        let f = crate::color::set_master_palettes(&f, "m01", Some(own.clone())).unwrap();
        let (f, id) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        assert_eq!(f.master_palettes[&id], own);
        let f = remove_master(&f, &id).unwrap();
        assert!(!f.master_palettes.contains_key(&id));
        assert!(f
            .glyphs
            .iter()
            .all(|g| g.color_layers(&id).next().is_none()));
    }

    #[test]
    fn interpolated_masters_interpolate_the_colour_layers() {
        let f = color_font();
        let (mut f, bold) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        let key = f
            .glyph("O")
            .unwrap()
            .color_layers("m01")
            .next()
            .unwrap()
            .key()
            .to_string();
        let gradient = serde_json::from_str::<Paint>(
            r#"{"type":"linear","start":[0,0],"end":[100,0],
                "stops":[{"offset":0,"color":0},{"offset":1,"color":1}]}"#,
        )
        .unwrap();
        f = set_paint(&f, "O", &key, gradient).unwrap();
        let stroke = ColorStroke {
            color: 1,
            alpha: 1.0,
            width: 20.0,
            align: Default::default(),
        };
        f = set_stroke(&f, "O", &key, None, Some(stroke)).unwrap();
        // Bold's glyph is wider, and its first colour layer has a thicker stroke and a
        // longer gradient.
        let g = f.glyph_mut("O").unwrap();
        for l in g.layers.iter_mut().filter(|l| l.master_id == bold) {
            l.width += 100.0;
        }
        let width = g.layer(&bold).unwrap().width;
        let l = g
            .layers
            .iter_mut()
            .find(|l| l.color.is_some() && l.master_id == bold)
            .unwrap();
        let color = l.color.as_mut().unwrap();
        color.stroke.as_mut().unwrap().width = 40.0;
        if let Paint::Linear { end, .. } = &mut color.paint {
            end[0] = 300.0;
        }

        let out = add_master_at(&f, &at(550.0), "Medium").unwrap();
        let id = out.masters.last().unwrap().id.clone();
        let g = out.glyph("O").unwrap();
        assert_eq!(g.color_layers(&id).count(), 2);
        let first = g.color_layers(&id).next().unwrap();
        let base = g.color_layers("m01").next().unwrap();
        assert_eq!(first.width, (base.width + width) / 2.0);
        let color = first.color.as_ref().unwrap();
        assert_eq!(color.stroke.unwrap().width, 30.0);
        assert!(matches!(color.paint, Paint::Linear { end, .. } if end == [200.0, 0.0]));
        assert!(
            check_glyph(&out, "O").is_empty(),
            "{:?}",
            check_glyph(&out, "O")
        );

        let mut named = f.clone();
        named.instances =
            vec![serde_json::from_str(r#"{"name":"Medium","location":{"wght":550}}"#).unwrap()];
        let generated = generate_instances(&named).unwrap();
        let g = generated.glyph("O").unwrap();
        assert_eq!(g.color_layers("m01").count(), 2);
        assert!(g.layer("m01").unwrap().color.is_none());
    }

    #[test]
    fn extrapolated_paints_stay_valid() {
        let f = color_font();
        let (mut f, bold) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        let paint = |json: &str| serde_json::from_str::<Paint>(json).unwrap();
        let radial = |radius: u32, offset: f64| {
            paint(&format!(
                r#"{{"type":"radial","center":[0,0],"radius":{radius},
                    "stops":[{{"offset":{offset},"color":0}},{{"offset":1,"color":1}}]}}"#
            ))
        };
        for master in ["m01", bold.as_str()] {
            let regular = master == "m01";
            let paints = [
                radial(
                    if regular { 100 } else { 20 },
                    if regular { 0.5 } else { 0.9 },
                ),
                Paint::Solid {
                    color: 0,
                    alpha: if regular { 1.0 } else { 0.2 },
                },
            ];
            let g = f.glyph_mut("O").unwrap();
            let layers = g
                .layers
                .iter_mut()
                .filter(|l| l.color.is_some() && l.master_id == master);
            for (l, paint) in layers.zip(paints) {
                l.color.as_mut().unwrap().paint = paint;
            }
        }
        // Far past Bold: the radius would go below 0, the offset over 1, the alpha below 0.
        let out = add_master_at(&f, &at(1000.0), "Black").unwrap();
        let id = out.masters.last().unwrap().id.clone();
        let g = out.glyph("O").unwrap();
        let paints: Vec<&Paint> = g
            .color_layers(&id)
            .map(|l| &l.color.as_ref().unwrap().paint)
            .collect();
        assert!(matches!(
            paints[0],
            Paint::Radial { radius, stops, .. } if *radius > 0.0 && stops[0].offset == 1.0
        ));
        assert!(matches!(paints[1], Paint::Solid { alpha, .. } if *alpha == 0.0));
    }

    #[test]
    fn colour_layers_keep_the_width_of_the_interpolated_glyph() {
        let f = color_font();
        let (f, _) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        let (mut f, key) = crate::layers::add_brace_layer(&f, "O", "m01", &at(550.0)).unwrap();
        f.glyph_mut("O").unwrap().layer_mut(&key).unwrap().width += 80.0;
        let out = add_master_at(&f, &at(625.0), "Semibold").unwrap();
        let id = out.masters.last().unwrap().id.clone();
        let g = out.glyph("O").unwrap();
        let width = g.layer(&id).unwrap().width;
        assert_ne!(width, g.layer("m01").unwrap().width);
        assert!(g.color_layers(&id).all(|l| l.width == width));
    }

    #[test]
    fn masters_from_another_font_keep_this_fonts_colours() {
        let f = color_font();
        // A source without colour: the default master's colour layers are copied.
        let plain = crate::sample::sample_font();
        let (out, _) = add_master_from(&f, &plain, "m01", "Bold", &at(700.0)).unwrap();
        let id = out.masters.last().unwrap().id.clone();
        assert_matching(&out, "m01", &id);

        // A source with as many colour layers: its drawings, with this font's paints.
        let mut source = f.clone();
        for l in &mut source.glyph_mut("O").unwrap().layers {
            if let Some(color) = &mut l.color {
                l.shapes.clear();
                color.paint = Paint::Solid {
                    color: 1,
                    alpha: 0.5,
                };
            }
        }
        let (out, _) = add_master_from(&f, &source, "m01", "Bold", &at(700.0)).unwrap();
        let g = out.glyph("O").unwrap();
        assert_eq!(g.color_layers(&id).count(), 2);
        assert!(g.color_layers(&id).all(|l| l.shapes.is_empty()));
        assert!(g
            .color_layers("m01")
            .zip(g.color_layers(&id))
            .all(|(a, b)| a.color == b.color));
    }
}

#[cfg(test)]
mod extra_layer_master_tests {
    use super::*;
    use crate::interpolate::{add_master_at, check_glyph, generate_instances};
    use crate::model::{AxisRange, SmartAxis};

    fn at(wght: f64) -> BTreeMap<String, f64> {
        BTreeMap::from([("wght".into(), wght)])
    }

    fn part() -> BTreeMap<String, f64> {
        BTreeMap::from([("Part".into(), 100.0)])
    }

    /// A one-master font whose "O" has an alternate from 600 up, and whose "H" is a
    /// smart glyph with one pole. Both extra drawings are 50 units wider.
    fn font() -> Font {
        let wght = Axis {
            name: "Weight".into(),
            tag: "wght".into(),
            min: 400.0,
            default: 400.0,
            max: 700.0,
            hidden: false,
            map: Vec::new(),
            labels: Vec::new(),
        };
        let f = set_axes(&crate::sample::sample_font(), vec![wght]).unwrap();
        let ranges = [AxisRange {
            tag: "wght".into(),
            min: Some(600.0),
            max: None,
        }];
        let (f, key) = crate::layers::add_bracket_layers(&f, "O", "m01", &ranges).unwrap();
        let axis = SmartAxis {
            name: "Part".into(),
            min: 0.0,
            max: 100.0,
        };
        let f = crate::smart::set_smart_axes(&f, "H", vec![axis]).unwrap();
        let (mut f, pole) = crate::smart::add_pole(&f, "H", "m01", &part()).unwrap();
        for (glyph, key) in [("O", key), ("H", pole)] {
            f.glyph_mut(glyph).unwrap().layer_mut(&key).unwrap().width += 50.0;
        }
        f
    }

    fn alternate<'a>(f: &'a Font, id: &str) -> &'a Layer {
        let g = f.glyph("O").unwrap();
        g.bracket_layers().find(|l| l.master_id == id).unwrap()
    }

    fn pole<'a>(f: &'a Font, id: &str) -> &'a Layer {
        let g = f.glyph("H").unwrap();
        g.smart_layers().find(|l| l.master_id == id).unwrap()
    }

    fn assert_compatible(f: &Font) {
        for glyph in ["O", "H"] {
            assert!(
                check_glyph(f, glyph).is_empty(),
                "{:?}",
                check_glyph(f, glyph)
            );
        }
    }

    #[test]
    fn copied_and_empty_masters_get_alternates_and_poles() {
        let f = font();
        let (copy, id) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        assert_compatible(&copy);
        assert_eq!(alternate(&copy, &id).shapes, alternate(&f, "m01").shapes);
        assert_eq!(alternate(&copy, &id).width, alternate(&f, "m01").width);
        assert_eq!(pole(&copy, &id).smart, Some(part()));
        assert_eq!(pole(&copy, &id).width, pole(&f, "m01").width);
        assert_ne!(pole(&copy, &id).key(), pole(&copy, "m01").key());

        let (empty, id) = add_empty_master(&f, "Bold", &at(700.0)).unwrap();
        assert!(alternate(&empty, &id).shapes.is_empty());
        assert!(pole(&empty, &id).shapes.is_empty());
    }

    #[test]
    fn interpolated_masters_interpolate_alternates_and_poles() {
        let f = font();
        let (mut f, bold) = add_master(&f, "m01", "Bold", &at(700.0)).unwrap();
        for (glyph, key) in [
            ("O", alternate(&f, &bold).key().to_string()),
            ("H", pole(&f, &bold).key().to_string()),
        ] {
            f.glyph_mut(glyph).unwrap().layer_mut(&key).unwrap().width += 100.0;
        }
        let middle = |of: for<'a> fn(&'a Font, &str) -> &'a Layer| {
            (of(&f, "m01").width + of(&f, &bold).width) / 2.0
        };

        // 640 is inside the alternate's range: the master layer stays the normal design.
        let out = add_master_at(&f, &at(550.0), "Medium").unwrap();
        let id = out.masters.last().unwrap().id.clone();
        assert_compatible(&out);
        assert_eq!(alternate(&out, &id).width, middle(alternate));
        assert_eq!(pole(&out, &id).width, middle(pole));

        let inside = add_master_at(&f, &at(640.0), "Semibold").unwrap();
        let id = inside.masters.last().unwrap().id.clone();
        let normal = |f: &Font, m: &str| f.glyph("O").unwrap().layer(m).unwrap().width;
        assert_eq!(normal(&inside, &id), normal(&f, "m01"));
        assert!(alternate(&inside, &id).width > normal(&inside, &id));

        let mut named = f.clone();
        named.instances =
            vec![serde_json::from_str(r#"{"name":"Medium","location":{"wght":550}}"#).unwrap()];
        let generated = generate_instances(&named).unwrap();
        assert_eq!(alternate(&generated, "m01").width, middle(alternate));
        assert_eq!(pole(&generated, "m01").width, middle(pole));
    }

    #[test]
    fn masters_from_another_font_get_alternates_and_poles() {
        let f = font();
        // A source without them: the default master's are copied.
        let plain = crate::sample::sample_font();
        let (out, _) = add_master_from(&f, &plain, "m01", "Bold", &at(700.0)).unwrap();
        let id = out.masters.last().unwrap().id.clone();
        assert_compatible(&out);
        assert_eq!(alternate(&out, &id).width, alternate(&f, "m01").width);
        assert_eq!(pole(&out, &id).width, pole(&f, "m01").width);

        // A source with them: its drawings.
        let mut source = f.clone();
        for glyph in ["O", "H"] {
            for l in &mut source.glyph_mut(glyph).unwrap().layers {
                if !l.is_master() {
                    l.width += 25.0;
                }
            }
        }
        let (out, _) = add_master_from(&f, &source, "m01", "Bold", &at(700.0)).unwrap();
        assert_eq!(alternate(&out, &id).width, alternate(&source, "m01").width);
        assert_eq!(pole(&out, &id).width, pole(&source, "m01").width);
    }
}
