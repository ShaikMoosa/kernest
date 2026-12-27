//! Glyphs (`.glyphs`, `.glyphspackage`) import, via glyphs-reader.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use glyphs_reader::{Font as GFont, InstanceType, NodeType, Shape as GShape};
use kernest_core::color::{Color as KColor, Paint, TEXT_COLOR};
use kernest_core::color::{ColorStroke, StrokeAlign};
use kernest_core::designspace::design_to_user;
use kernest_core::{
    Anchor, Axis, AxisRange, Codepoint, Font, FontInfo, Glyph, Instance, KernPair, Layer, Master,
    Metrics, Node, NodeKind, Path as KPath, Shape, SmartAxis, StyleLink,
};
use ordered_float::OrderedFloat;

use crate::{master_id, plural, sorted_pairs, Imported};

pub fn import(path: &Path) -> Result<Imported, String> {
    match v4_text(path)? {
        Some(text) => import_v4(path, &text),
        None => import_v3(path),
    }
}

/// The text of a format 4 file or package.
fn v4_text(path: &Path) -> Result<Option<String>, String> {
    let package = path.is_dir();
    let file = if package {
        path.join("fontinfo.plist")
    } else {
        path.to_path_buf()
    };
    // A file that can't be read is left to the reader, which says why.
    let Ok(text) = std::fs::read_to_string(file) else {
        return Ok(None);
    };
    if !crate::glyphs4::is_v4(&text) {
        return Ok(None);
    }
    if package {
        return crate::glyphs_package::Package::read(path)?
            .joined()
            .map(Some);
    }
    Ok(Some(text))
}

/// Reads the format 4 font at `path`, whose text is `text`, as the format 3 it is
/// rewritten to.
fn import_v4(path: &Path, text: &str) -> Result<Imported, String> {
    let read = crate::plist::Value::parse(text)
        .map_err(|e| format!("could not read the Glyphs file \"{}\": {e}", path.display()))?;
    let older = crate::glyphs4::to_v3(&read);
    let mut v3 = String::new();
    older.root.write(&mut v3);
    let file = std::env::temp_dir().join(format!(
        "kernest-v4-{}-{:?}.glyphs",
        std::process::id(),
        std::thread::current().id()
    ));
    std::fs::write(&file, v3).map_err(|e| e.to_string())?;
    let read = import_v3(&file);
    let _ = std::fs::remove_file(&file);
    // Errors name the file the user opened, not the one it was rewritten to.
    let mut imported =
        read.map_err(|e| e.replace(&file.display().to_string(), &path.display().to_string()))?;
    imported.font.info.glyphs_version = Some(4);
    if !older.unread.is_empty() {
        imported.warnings.push(format!(
            "Kernest can't read these parts of the Glyphs 4 file yet: {}.",
            older.unread.into_iter().collect::<Vec<_>>().join("; ")
        ));
    }
    Ok(imported)
}

/// The file as glyphs-reader reads it. That can't parse a TrueType hint anchored to a
/// sidebearing (`origin = lsb;`), so it is then given a copy with a node that doesn't
/// exist there. Kernest reads the hints from the file itself.
fn load(path: &Path) -> Result<GFont, String> {
    let failed = |e: &str| format!("could not read the Glyphs file \"{}\": {e}", path.display());
    let error = match GFont::load(path) {
        Ok(font) => return Ok(font),
        Err(e) => e.to_string(),
    };
    let text = if path.is_dir() {
        crate::glyphs_package::Package::read(path)?.joined()?
    } else {
        std::fs::read_to_string(path).map_err(|_| failed(&error))?
    };
    let mut found = false;
    let readable: String = text
        .split_inclusive('\n')
        .map(|line| match line.trim() {
            "origin = lsb;" | "origin = rsb;" => {
                found = true;
                "origin = (-1,-1);\n"
            }
            _ => line,
        })
        .collect();
    if !found {
        return Err(failed(&error));
    }
    GFont::load_from_string(&readable).map_err(|e| failed(&e.to_string()))
}

/// How many TrueType hints of the glyph data `d` are anchored to a sidebearing.
fn sidebearing_hints(d: &glyphs_reader::Plist) -> usize {
    let list = |v: &'_ glyphs_reader::Plist, key: &str| -> Vec<glyphs_reader::Plist> {
        v.get(key)
            .and_then(|l| l.as_array())
            .map(<[_]>::to_vec)
            .unwrap_or_default()
    };
    list(d, "layers")
        .iter()
        .flat_map(|layer| list(layer, "hints"))
        .filter(|h| {
            matches!(
                h.get("origin").and_then(|o| o.as_str()),
                Some("lsb" | "rsb")
            )
        })
        .count()
}

fn import_v3(path: &Path) -> Result<Imported, String> {
    let g = load(path)?;
    if g.masters.is_empty() {
        return Err("the Glyphs file has no masters.".into());
    }
    let mut warnings = Vec::new();

    // Axes: Glyphs only stores master positions (design coordinates), so the design
    // range is what the masters span; "Axis Mappings"/"Axis Location" (already merged
    // by glyphs-reader) give the user range and the avar map.
    let default = g.masters.get(g.default_master_idx).unwrap_or(&g.masters[0]);
    let axes: Vec<Axis> = g
        .axes
        .iter()
        .enumerate()
        .map(|(i, a)| {
            let vals: Vec<f64> = g
                .masters
                .iter()
                .filter_map(|m| m.axes_values.get(i).map(|v| v.0))
                .collect();
            let dflt = default.axes_values.get(i).map(|v| v.0).unwrap_or(0.0);
            let mut axis = Axis {
                name: a.name.clone(),
                tag: a.tag.clone(),
                min: vals.iter().copied().fold(dflt, f64::min),
                default: dflt,
                max: vals.iter().copied().fold(dflt, f64::max),
                hidden: a.hidden.unwrap_or(false),
                map: Vec::new(),
                labels: Vec::new(),
            };
            if let Some(m) = g.axis_mappings.get(&a.name) {
                let mut pts: Vec<(f64, f64)> = m.iter().map(|(u, d)| (u.0, d.0)).collect();
                pts.sort_by(|x, y| x.0.total_cmp(&y.0));
                if !pts.iter().all(|(u, d)| u == d) {
                    // The mapping defines the full range; masters may span only part of it.
                    let dmin = pts.iter().map(|(_, d)| *d).fold(axis.min, f64::min);
                    let dmax = pts.iter().map(|(_, d)| *d).fold(axis.max, f64::max);
                    axis.map = pts;
                    axis.min = design_to_user(&axis, dmin);
                    axis.default = design_to_user(&axis, axis.default);
                    axis.max = design_to_user(&axis, dmax);
                }
            }
            axis
        })
        .collect();
    let location = |values: &[_]| -> BTreeMap<String, f64> {
        axes.iter()
            .zip(values)
            .map(|(a, v): (&Axis, &OrderedFloat<f64>)| (a.tag.clone(), v.0))
            .collect()
    };

    let ids: HashMap<&str, String> = g
        .masters
        .iter()
        .enumerate()
        .map(|(i, m)| (m.id.as_str(), master_id(i)))
        .collect();
    let d = Metrics::default();
    let masters: Vec<Master> = g
        .masters
        .iter()
        .enumerate()
        .map(|(i, m)| Master {
            linked: None,
            id: master_id(i),
            name: m.name.clone(),
            location: location(&m.axes_values),
            metrics: Metrics {
                ascender: m.ascender().unwrap_or(d.ascender),
                cap_height: m.cap_height().unwrap_or(d.cap_height),
                x_height: m.x_height().unwrap_or(d.x_height),
                descender: m.descender().unwrap_or(d.descender),
                // Glyphs and Kernest both store the slant, positive leaning right.
                italic_angle: m.italic_angle().unwrap_or(0.0),
            },
            guides: Vec::new(),
            alignment_zones: Vec::new(),
            stems: Vec::new(),
            vertical: vertical_metrics(&m.custom_parameters, &g.custom_parameters),
            custom_parameters: Vec::new(),
            icon_name: None,
        })
        .collect();

    let info = FontInfo {
        name_properties: Vec::new(),
        localized_family_names: Default::default(),
        export_kern_table: false,
        gasp: Vec::new(),
        family_name: g
            .get_default_name("familyNames")
            .unwrap_or("Untitled")
            .to_string(),
        units_per_em: g.units_per_em.max(16),
        version_major: g.version_major.clamp(0, 65535) as u16,
        version_minor: g.version_minor.min(65535) as u16,
        designer: g.get_default_name("designers").map(String::from),
        copyright: g.get_default_name("copyrights").map(String::from),
        vendor_id: g
            .vendor_id()
            .map(String::from)
            .or_else(|| g.custom_parameters.vendor_id.clone()),
        designer_url: g.get_default_name("designerURL").map(String::from),
        manufacturer: g.get_default_name("manufacturers").map(String::from),
        manufacturer_url: g.get_default_name("manufacturerURL").map(String::from),
        license: g.get_default_name("licenses").map(String::from),
        license_url: g.get_default_name("licenseURL").map(String::from),
        description: g.get_default_name("descriptions").map(String::from),
        trademark: g.get_default_name("trademarks").map(String::from),
        sample_text: g.get_default_name("sampleTexts").map(String::from),
        // SMO-32: Glyphs keeps the local time with its offset; Kernest keeps UTC.
        date: g
            .date
            .as_deref()
            .and_then(|d| kernest_core::fontdate::parse(d).ok()),
        hinting: None,
        ps_hinting: None,
        control_instructions: String::new(),
        grid: None,
        use_typo_metrics: g.custom_parameters.use_typo_metrics.unwrap_or(false),
        custom_parameters: Vec::new(),
        virtual_masters: Vec::new(),
        numbers: BTreeMap::new(),
        named_metrics: Vec::new(),
        stem_filters: BTreeMap::new(),
        dimensions: BTreeMap::new(),
        cid: None,
        keyboard_increments: None,
        disables_automatic_alignment: false,
        disables_nice_names: false,
        glyphs_version: None,
    };

    // Glyphs in the file's order, then any the order doesn't mention.
    let mut seen = HashSet::new();
    let order: Vec<&str> = g
        .glyph_order
        .iter()
        .map(|n| n.as_str())
        .chain(g.glyphs.keys().map(|n| n.as_str()))
        .filter(|n| g.glyphs.contains_key(*n) && seen.insert(*n))
        .collect();
    let tags: Vec<String> = g.axes.iter().map(|a| a.tag.clone()).collect();
    let default_id = master_id(g.default_master_idx.min(g.masters.len() - 1));
    let master_locs: Vec<BTreeMap<String, f64>> =
        masters.iter().map(|m| m.location.clone()).collect();
    let (mut extra_layers, mut skipped_braces) = (0, 0);
    // (glyph, Glyphs layer id) -> Kernest layer key, for what is read from the source later.
    let mut layer_keys: HashMap<(String, String), String> = HashMap::new();
    // Colour palettes ("Color Palettes"); colours used by full-colour layers that the
    // palettes lack are added to them.
    let mut palettes: Vec<Vec<KColor>> = g
        .custom_parameters
        .color_palettes
        .as_ref()
        .map(|p| {
            p.iter()
                .map(|pal| pal.iter().map(k_color).collect())
                .collect()
        })
        .unwrap_or_default();
    let mut uses_text_colour = false;
    // Each glyph's own dictionary, for what glyphs-reader leaves out.
    let dicts = read_glyph_dicts(path);
    let glyphs: Vec<Glyph> = order
        .iter()
        .map(|name| {
            let src = &g.glyphs[*name];
            let mut out = Glyph::new(
                name.to_string(),
                src.unicode.iter().map(|&u| Codepoint(u)).collect(),
            );
            out.export = src.export;
            out.smart_axes = src
                .smart_component_axes
                .iter()
                .map(|(n, r)| SmartAxis {
                    name: n.to_string(),
                    min: *r.start() as f64,
                    max: *r.end() as f64,
                })
                .collect();
            out.left_group = src.left_kern.as_ref().map(|s| s.to_string());
            out.right_group = src.right_kern.as_ref().map(|s| s.to_string());
            // The reader guesses production names from its glyph database; keep only
            // ones that differ from the glyph's own name, so ordinary glyphs stay clean.
            out.production_name = src
                .production_name
                .as_deref()
                .filter(|p| p != name)
                .map(String::from);
            let owner = |l: &glyphs_reader::Layer| {
                l.associated_master_id
                    .as_deref()
                    .and_then(|m| ids.get(m))
                    .cloned()
                    .unwrap_or_else(|| default_id.clone())
            };
            for l in &src.layers {
                match ids.get(l.layer_id.as_str()) {
                    Some(id) if out.layer(id).is_none() => {
                        out.layers.push(layer(id, l));
                        layer_keys.insert((name.to_string(), l.layer_id.clone()), id.clone());
                    }
                    Some(_) => extra_layers += 1,
                    None if !l.smart_component_positions.is_empty()
                        && !out.smart_axes.is_empty() =>
                    {
                        // Smart pole layer: at the minimum or maximum of each smart axis.
                        let m = owner(l);
                        let mut k = layer(&m, l);
                        k.id = Some(out.new_layer_id(&m));
                        k.smart = Some(pole_position(&out.smart_axes, l));
                        layer_keys
                            .insert((name.to_string(), l.layer_id.clone()), k.key().to_string());
                        out.layers.push(k);
                    }
                    None if !l.attributes.coordinates.is_empty() && !tags.is_empty() => {
                        // Brace layer: its own location on the axes.
                        let loc: BTreeMap<String, f64> = tags
                            .iter()
                            .zip(&l.attributes.coordinates)
                            .map(|(t, v)| (t.clone(), v.0))
                            .collect();
                        if master_locs.contains(&loc)
                            || out
                                .brace_layers()
                                .any(|b| b.location.as_ref() == Some(&loc))
                        {
                            skipped_braces += 1;
                            continue;
                        }
                        let m = owner(l);
                        let mut k = layer(&m, l);
                        k.id = Some(out.new_layer_id(&m));
                        k.location = Some(loc);
                        layer_keys
                            .insert((name.to_string(), l.layer_id.clone()), k.key().to_string());
                        out.layers.push(k);
                    }
                    None if l.is_color() => {
                        let m = owner(l);
                        let base = layer(&m, l);
                        type Run = (Paint, Option<ColorStroke>, Vec<Shape>);
                        let paints: Vec<Run> = match l.attributes.color_palette {
                            Some(i) => {
                                // 65535 is the text colour (`*`).
                                let color = i.clamp(0, TEXT_COLOR.into()) as u16;
                                uses_text_colour |= color == TEXT_COLOR;
                                let paint = Paint::Solid { color, alpha: 1.0 };
                                vec![(paint, None, base.shapes.clone())]
                            }
                            None => {
                                // A full-colour layer: each shape has its own fill;
                                // neighbouring shapes with the same style share a layer.
                                let bbox = crate::glyphs_write::point_box(&base.shapes);
                                let raw = raw_shapes(dicts.as_ref().ok(), name, &l.layer_id);
                                let mut runs: Vec<Run> = Vec::new();
                                for (i, (gs, ks)) in l.shapes.iter().zip(&base.shapes).enumerate() {
                                    let s = raw.get(i).and_then(|d| color_stroke(d, &mut palettes));
                                    let attr = gs.attributes();
                                    let p = match s {
                                        // Only a stroke: no fill, not the default black.
                                        Some(s)
                                            if attr.fill_color.is_none()
                                                && attr.gradient.is_none() =>
                                        {
                                            Paint::Solid {
                                                color: s.color,
                                                alpha: 0.0,
                                            }
                                        }
                                        _ => shape_paint(attr, bbox, &mut palettes),
                                    };
                                    match runs.last_mut() {
                                        Some((lp, ls, list)) if *lp == p && *ls == s => {
                                            list.push(ks.clone())
                                        }
                                        _ => runs.push((p, s, vec![ks.clone()])),
                                    }
                                }
                                runs
                            }
                        };
                        for (paint, stroke, shapes) in paints {
                            let mut k = Layer::new(m.clone(), base.width);
                            k.id = Some(out.new_layer_id(&m));
                            k.shapes = shapes;
                            let mut color = kernest_core::color::ColorInfo::new(paint);
                            color.stroke = stroke;
                            k.color = Some(color);
                            out.layers.push(k);
                        }
                    }
                    None => extra_layers += 1,
                }
            }
            // Kernest's master layer is the pole at every axis' minimum; Glyphs may put
            // a master layer at another pole, so swap it with the minimum pole.
            if !out.smart_axes.is_empty() {
                for l in &src.layers {
                    let Some(id) = ids.get(l.layer_id.as_str()) else {
                        continue;
                    };
                    let here = pole_position(&out.smart_axes, l);
                    if out.smart_axes.iter().all(|a| here[&a.name] == a.min) {
                        continue;
                    }
                    let min: BTreeMap<String, f64> = out
                        .smart_axes
                        .iter()
                        .map(|a| (a.name.clone(), a.min))
                        .collect();
                    let Some(pi) = out
                        .layers
                        .iter()
                        .position(|p| &p.master_id == id && p.smart.as_ref() == Some(&min))
                    else {
                        continue;
                    };
                    let mi = out
                        .layers
                        .iter()
                        .position(|p| p.is_master() && &p.master_id == id)
                        .expect("master layer");
                    let (shapes, width, anchors) = (
                        out.layers[pi].shapes.clone(),
                        out.layers[pi].width,
                        out.layers[pi].anchors.clone(),
                    );
                    out.layers[pi].shapes = std::mem::replace(&mut out.layers[mi].shapes, shapes);
                    out.layers[pi].width = std::mem::replace(&mut out.layers[mi].width, width);
                    out.layers[pi].anchors =
                        std::mem::replace(&mut out.layers[mi].anchors, anchors);
                    out.layers[pi].smart = Some(here);
                }
            }
            for l in &src.bracket_layers {
                // Bracket layer: axis rules in the font's axis order.
                let ranges: Vec<AxisRange> = tags
                    .iter()
                    .zip(&l.attributes.axis_rules)
                    .filter(|(_, r)| r.min.is_some() || r.max.is_some())
                    .map(|(t, r)| AxisRange {
                        tag: t.clone(),
                        min: r.min.map(|v| v.0),
                        max: r.max.map(|v| v.0),
                    })
                    .collect();
                if ranges.is_empty() {
                    extra_layers += 1;
                    continue;
                }
                let m = owner(l);
                if out
                    .bracket_layers()
                    .any(|b| b.master_id == m && b.bracket == ranges)
                {
                    extra_layers += 1;
                    continue;
                }
                let mut k = layer(&m, l);
                k.id = Some(out.new_layer_id(&m));
                k.bracket = ranges;
                layer_keys.insert((name.to_string(), l.layer_id.clone()), k.key().to_string());
                out.layers.push(k);
            }
            out
        })
        .collect();
    if extra_layers > 0 {
        warnings.push(format!(
            "{extra_layers} extra layer{} (not a master, brace or bracket layer) left out.",
            if extra_layers == 1 { " was" } else { "s were" }
        ));
    }
    // A colour font needs a palette, even when every layer is in the text colour.
    if uses_text_colour && palettes.is_empty() {
        palettes.push(vec![KColor::BLACK]);
    }
    if skipped_braces > 0 {
        warnings.push(format!(
            "{skipped_braces} brace layer{} sat on a master or another brace layer and {} left out.",
            plural(skipped_braces),
            if skipped_braces == 1 { "was" } else { "were" }
        ));
    }

    // Kerning: Glyphs writes groups as @MMK_L_name (left side) and @MMK_R_name (right side).
    let side = |s: &str| -> String {
        s.strip_prefix("@MMK_L_")
            .or_else(|| s.strip_prefix("@MMK_R_"))
            .or_else(|| s.strip_prefix("@MMK_T_"))
            .or_else(|| s.strip_prefix("@MMK_B_"))
            .map(|g| format!("@{g}"))
            .unwrap_or_else(|| s.to_string())
    };
    // Right-to-left pairs (kerningRTL) are in reading order; each side's prefix says
    // which group it means, which the direction already tells us. Vertical kerning
    // isn't read by glyphs-reader, so it comes from the file (read_vertical_kerning).
    let kerning = kern_table(g.kerning_ltr.iter(), &ids, side);
    let kerning_rtl = kern_table(g.kerning_rtl.iter(), &ids, side);

    // Variable font settings are read from the source later (variable_settings_from).
    let instances: Vec<Instance> = g
        .instances
        .iter()
        .filter(|i| i.type_ == InstanceType::Single)
        .map(|i| Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: i.name.clone(),
            location: location(&i.axes_values),
            export: i.active,
            weight_class: i.weight_class,
            width_class: i.width_class,
            style_link: if i.is_bold || i.is_italic || i.link_style.is_some() {
                Some(StyleLink {
                    bold: i.is_bold,
                    italic: i.is_italic,
                    base: i.link_style.clone().unwrap_or_default(),
                })
            } else {
                None
            },
            rename_glyphs: Vec::new(),
            remove_glyphs: Vec::new(),
            disabled_masters: Vec::new(),
            family_name: None,
            localized_family_names: Default::default(),
            custom_parameters: Vec::new(),
        })
        .collect();

    let features = g
        .features
        .iter()
        .filter_map(|f| f.str_if_enabled())
        .collect::<Vec<_>>()
        .join("\n\n");

    let mut font = Font {
        info,
        axes,
        masters,
        instances,
        glyphs,
        kerning,
        kerning_rtl,
        kerning_vertical: Default::default(),
        features,
        notes: String::new(),
        feature_settings: Default::default(),
        master_palettes: g
            .masters
            .iter()
            .enumerate()
            .filter_map(|(i, m)| {
                let own: Vec<Vec<KColor>> = m
                    .custom_parameters
                    .color_palettes
                    .as_ref()?
                    .iter()
                    .map(|pal| pal.iter().map(k_color).collect())
                    .collect();
                (own != palettes).then(|| (master_id(i), own))
            })
            .collect(),
        palettes,
        filters: Vec::new(),
        variable_fonts: Vec::new(),
        export_presets: Vec::new(),
    };
    let master_ids: HashMap<String, String> = ids
        .iter()
        .map(|(k, v)| (k.to_string(), v.clone()))
        .collect();
    match read_metrics_keys(path) {
        Ok(keys) => apply_metrics_keys(&mut font, &keys, &master_ids, &mut warnings),
        Err(e) => warnings.push(format!("Metrics keys couldn't be read: {e}")),
    }
    font.info.hinting = read_hinting(path, &mut warnings);
    match read_source_hinting(path) {
        Ok(h) => {
            for m in &mut font.masters {
                let Some(gid) = ids
                    .iter()
                    .find(|(_, v)| *v == &m.id)
                    .map(|(k, _)| k.to_string())
                else {
                    continue;
                };
                if let Some((zones, stems)) = h.masters.get(&gid) {
                    m.alignment_zones = zones.clone();
                    m.stems = stems.clone();
                }
            }
            if let Some(text) = h.control_instructions {
                font.info.control_instructions = text;
            }
            font.info.ps_hinting = h.ps.filter(|p| *p != kernest_core::PsHinting::default());
            font.info.export_kern_table = h.export_kern_table;
            font.info.named_metrics = h.named_metrics.clone();
            font.info.stem_filters = h.stem_filters.clone();
            match kernest_core::hinting::check_gasp(&h.gasp) {
                Ok(()) => font.info.gasp = h.gasp,
                Err(e) => warnings.push(format!("gasp Table: {e} It was left out.")),
            }
        }
        Err(e) => warnings.push(format!("Alignment zones and stems couldn't be read: {e}")),
    }
    // The font's own settings first: Disable Automatic Alignment decides how the
    // components below are read (SMO-68).
    let root = read_root(path);
    if let Ok(r) = &root {
        read_other_settings(r, &mut font);
    }
    match dicts {
        Ok(dicts) => {
            if font.glyphs.iter().any(|g| g.is_smart()) {
                restore_smart_components(&mut font, &dicts, &master_ids);
            }
            let anchored: usize = dicts.values().map(sidebearing_hints).sum();
            if anchored > 0 {
                warnings.push(format!(
                    "TrueType hints anchored to a sidebearing aren't shown or exported by Kernest: {anchored}. Saving the Glyphs file in place keeps them."
                ));
            }
            let skipped = read_extras(&mut font, &dicts, &layer_keys, &master_ids);
            for g in &mut font.glyphs {
                kernest_core::stroke::harmonize_pen_points(g);
            }
            if skipped > 0 {
                warnings.push(format!(
                    "{skipped} cap or segment component{} from Glyphs {} left out (Kernest places corner components only from Glyphs files).",
                    plural(skipped),
                    if skipped == 1 { "was" } else { "were" }
                ));
            }
        }
        Err(e) => warnings.push(format!(
            "Guides, backgrounds and tags couldn't be read: {e}"
        )),
    }
    match root {
        Ok(root) => {
            drop_unused_axes(&root, &mut font);
            read_localized_families(&root, &mut font);
            keep_unscoped_metrics(&root, &mut font, &master_ids);
            // Glyphs 2 files don't say their version; saving keeps it.
            font.info.glyphs_version = root.get(".formatVersion").is_none().then_some(2);
            for m in root
                .get("fontMaster")
                .and_then(|m| m.as_array())
                .unwrap_or(&[])
            {
                let Some(gid) = m.get("id").and_then(|i| i.as_str()) else {
                    continue;
                };
                if let Some(km) = master_ids
                    .get(gid)
                    .and_then(|id| font.masters.iter_mut().find(|k| &k.id == id))
                {
                    km.guides = guides_in(m);
                    // The master's own parameters Kernest has no setting for (the OS/2
                    // ones are applied on export).
                    km.custom_parameters = custom_parameters(m);
                    km.icon_name = m
                        .get("iconName")
                        .and_then(|v| v.as_str())
                        .map(str::to_string)
                        .filter(|v| !v.is_empty());
                }
            }
            font.info.custom_parameters = custom_parameters(&root);
            font.info.name_properties =
                read_name_properties(&root, &mut font.info.custom_parameters, &mut warnings);
            font.info.cid = ros_parameter(&root);
            font.variable_fonts = variable_settings_from(&root, &font, &mut warnings);
            read_virtual_masters(&root, &mut font);
            read_numbers(&root, &mut font, &master_ids);
            read_instance_swaps(&root, &mut font, &mut warnings);
            read_vertical_kerning(&root, &mut font, &master_ids);
        }
        Err(e) => warnings.push(format!("Master guides couldn't be read: {e}")),
    }
    Ok(Imported { font, warnings })
}

/// A Glyphs 2 file that names no axes is given Weight, Width and Custom ones by
/// glyphs-reader; those that nothing moves along aren't the font's (SMO-464).
fn drop_unused_axes(root: &glyphs_reader::Plist, font: &mut Font) {
    let names_axes = root.get(".formatVersion").is_some()
        || root
            .get("customParameters")
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
            .iter()
            .any(|p| p.get("name").and_then(|n| n.as_str()) == Some("Axes"));
    if names_axes {
        return;
    }
    let unused: Vec<String> = font
        .axes
        .iter()
        .filter(|a| {
            let layers = || font.glyphs.iter().flat_map(|g| &g.layers);
            let mut at = font
                .masters
                .iter()
                .map(|m| &m.location)
                .chain(font.instances.iter().map(|i| &i.location))
                .chain(layers().filter_map(|l| l.location.as_ref()))
                .chain(font.info.virtual_masters.iter().map(|v| &v.location))
                .filter_map(|l| l.get(&a.tag));
            let first = at.next();
            a.map.is_empty()
                && at.all(|v| Some(v) == first)
                && !layers().any(|l| l.bracket.iter().any(|r| r.tag == a.tag))
        })
        .map(|a| a.tag.clone())
        .collect();
    font.axes.retain(|a| !unused.contains(&a.tag));
    let locations = font
        .masters
        .iter_mut()
        .map(|m| &mut m.location)
        .chain(font.instances.iter_mut().map(|i| &mut i.location))
        .chain(
            font.glyphs
                .iter_mut()
                .flat_map(|g| g.layers.iter_mut())
                .filter_map(|l| l.location.as_mut()),
        )
        .chain(
            font.info
                .virtual_masters
                .iter_mut()
                .map(|v| &mut v.location),
        );
    for l in locations {
        l.retain(|tag, _| !unused.contains(tag));
    }
}

fn k_color(c: &glyphs_reader::Color) -> KColor {
    let b = |v: i64| v.clamp(0, 255) as u8;
    KColor {
        r: b(c.r),
        g: b(c.g),
        b: b(c.b),
        a: b(c.a),
    }
}

/// The palette index and opacity for a colour: the first palette colour with the same
/// red, green and blue, else a new colour added to every palette.
fn palette_color(palettes: &mut Vec<Vec<KColor>>, c: &glyphs_reader::Color) -> (u16, f64) {
    let c = k_color(c);
    if let Some(i) = palettes.first().and_then(|p| {
        p.iter()
            .position(|p| (p.r, p.g, p.b) == (c.r, c.g, c.b) && p.a > 0)
    }) {
        let base = f64::from(palettes[0][i].a);
        return (i as u16, (f64::from(c.a) / base).min(1.0));
    }
    let opaque = KColor { a: 255, ..c };
    if palettes.is_empty() {
        palettes.push(Vec::new());
    }
    for p in palettes.iter_mut() {
        p.push(opaque);
    }
    ((palettes[0].len() - 1) as u16, f64::from(c.a) / 255.0)
}

/// The raw shapes of a glyph's layer, in the file's order.
fn raw_shapes<'a>(
    dicts: Option<&'a HashMap<String, glyphs_reader::Plist>>,
    glyph: &str,
    layer_id: &str,
) -> &'a [glyphs_reader::Plist] {
    dicts
        .and_then(|d| d.get(glyph))
        .and_then(|d| d.get("layers")?.as_array())
        .and_then(|list| {
            list.iter()
                .find(|l| l.get("layerId").and_then(|i| i.as_str()) == Some(layer_id))
        })
        .and_then(|l| l.get("shapes")?.as_array())
        .unwrap_or(&[])
}

/// A full-colour shape's stroke (`strokeColor`, `strokeWidth`, `strokePos`), which
/// glyphs-reader drops.
fn color_stroke(
    shape: &glyphs_reader::Plist,
    palettes: &mut Vec<Vec<KColor>>,
) -> Option<ColorStroke> {
    let attr = shape.get("attr")?;
    let width = attr
        .get("strokeWidth")
        .and_then(num)
        .filter(|w| *w > 0.0 && *w <= 10_000.0)?;
    let rgba: Vec<i64> = attr
        .get("strokeColor")
        .and_then(|c| c.as_array())
        .map(|c| c.iter().filter_map(num).map(|v| v as i64).collect())
        .unwrap_or_default();
    let color = match rgba[..] {
        [r, g, b, a] => glyphs_reader::Color::rgba(r, g, b, a),
        [gray, a] => glyphs_reader::Color::rgba(gray, gray, gray, a),
        _ => glyphs_reader::Color::rgba(0, 0, 0, 255),
    };
    let (color, alpha) = palette_color(palettes, &color);
    // 0 outside (right of the path), 0.5 centred, 1 inside (left).
    let align = match attr.get("strokePos").and_then(num) {
        Some(p) if p > 0.75 => StrokeAlign::Left,
        Some(p) if p < 0.25 => StrokeAlign::Right,
        _ => StrokeAlign::Center,
    };
    Some(ColorStroke {
        color,
        alpha,
        width,
        align,
    })
}

/// A Glyphs full-colour shape's fill as a Kernest paint. Gradient positions are
/// relative to the layer's point box (see `glyphs_write::point_box`).
fn shape_paint(
    attr: &glyphs_reader::ShapeAttributes,
    bbox: Option<(f64, f64, f64, f64)>,
    palettes: &mut Vec<Vec<KColor>>,
) -> Paint {
    let Some(gr) = &attr.gradient else {
        let (color, alpha) = attr
            .fill_color
            .as_ref()
            .map(|c| palette_color(palettes, c))
            .unwrap_or_else(|| palette_color(palettes, &glyphs_reader::Color::rgba(0, 0, 0, 255)));
        return Paint::Solid { color, alpha };
    };
    let (x0, y0, x1, y1) = bbox.unwrap_or((0.0, 0.0, 1.0, 1.0));
    let abs = |v: &[OrderedFloat<f64>]| -> [f64; 2] {
        let (u, w) = (
            v.first().map_or(0.0, |v| v.0),
            v.get(1).map_or(0.0, |v| v.0),
        );
        [x0 + u * (x1 - x0), y0 + w * (y1 - y0)]
    };
    let stops: Vec<kernest_core::color::ColorStop> = gr
        .colors
        .iter()
        .map(|st| {
            let (color, alpha) = palette_color(palettes, &st.color);
            kernest_core::color::ColorStop {
                offset: st.stop_offset.0.clamp(0.0, 1.0),
                color,
                alpha,
            }
        })
        .collect();
    let (start, end) = (abs(&gr.start), abs(&gr.end));
    if gr.style == "circle" {
        let radius = ((end[0] - start[0]).powi(2) + (end[1] - start[1]).powi(2)).sqrt();
        Paint::Radial {
            center: start,
            radius: if radius > 0.0 { radius } else { 1.0 },
            focus: None,
            stops,
        }
    } else {
        Paint::Linear { start, end, stops }
    }
}

/// A point written as `(x,y)` (Glyphs 3) or `"{x, y}"` (Glyphs 2).
fn point(p: &glyphs_reader::Plist) -> Option<(f64, f64)> {
    if let Some(a) = p.as_array() {
        return Some((num(a.first()?)?, num(a.get(1)?)?));
    }
    let s = p
        .as_str()?
        .trim()
        .trim_start_matches('{')
        .trim_end_matches('}');
    let mut it = s.split(',').map(|v| v.trim().parse::<f64>());
    Some((it.next()?.ok()?, it.next()?.ok()?))
}

/// A guide from a Glyphs `guides` (3) or `guideLines` (2) entry.
fn guide(d: &glyphs_reader::Plist) -> Option<kernest_core::Guide> {
    let (x, y) = d
        .get("pos")
        .or_else(|| d.get("position"))
        .and_then(point)
        .unwrap_or((0.0, 0.0));
    Some(kernest_core::Guide {
        x,
        y,
        angle: d.get("angle").and_then(num).unwrap_or(0.0),
        name: d.get("name").and_then(|n| n.as_str()).map(String::from),
        locked: d.get("locked").and_then(num).is_some_and(|v| v != 0.0),
        show_measurement: d
            .get("showMeasurement")
            .and_then(num)
            .is_some_and(|v| v != 0.0),
        ..Default::default()
    })
}

fn guides_in(d: &glyphs_reader::Plist) -> Vec<kernest_core::Guide> {
    d.get("guides")
        .or_else(|| d.get("guideLines"))
        .and_then(|g| g.as_array())
        .map(|list| list.iter().filter_map(guide).collect())
        .unwrap_or_default()
}

/// Contextual anchors' contexts (`userData.GPOS_Context`), which glyphs-reader drops.
fn anchor_contexts_in(d: &glyphs_reader::Plist) -> BTreeMap<String, String> {
    d.get("anchors")
        .and_then(|a| a.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|a| {
            let name = a.get("name")?.as_str()?;
            let ctx = a.get("userData")?.get("GPOS_Context")?.as_str()?;
            Some((name.to_string(), ctx.to_string()))
        })
        .collect()
}

fn anchors_in(d: &glyphs_reader::Plist) -> Vec<Anchor> {
    d.get("anchors")
        .and_then(|a| a.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|a| {
                    let name = a.get("name")?.as_str()?.to_string();
                    let (x, y) = a
                        .get("pos")
                        .or_else(|| a.get("position"))
                        .and_then(point)
                        .unwrap_or((0.0, 0.0));
                    Some(Anchor { name, x, y })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// What glyphs-reader leaves out: glyph tags, notes and locks, and each layer's
/// guides and background.
fn read_extras(
    font: &mut Font,
    dicts: &HashMap<String, glyphs_reader::Plist>,
    layer_keys: &HashMap<(String, String), String>,
    master_ids: &HashMap<String, String>,
) -> usize {
    let mut skipped_parts = 0;
    let no_auto = font.info.disables_automatic_alignment;
    for g in &mut font.glyphs {
        let Some(d) = dicts.get(&g.name) else {
            continue;
        };
        // Top and bottom groups (Glyphs 3 and Glyphs 2 key names).
        let group = |keys: [&str; 2]| {
            keys.iter()
                .find_map(|k| d.get(k).and_then(|v| v.as_str()))
                .filter(|v| !v.is_empty())
                .map(str::to_string)
        };
        g.top_group = group(["kernTop", "topKerningGroup"]);
        g.bottom_group = group(["kernBottom", "bottomKerningGroup"]);
        if let Some(tags) = d.get("tags").and_then(|t| t.as_array()) {
            g.tags = tags
                .iter()
                .filter_map(|t| t.as_str().map(|s| s.trim().to_string()))
                .filter(|t| !t.is_empty())
                .collect();
        }
        if let Some(note) = d.get("note").and_then(|n| n.as_str()) {
            if !note.trim().is_empty() {
                g.note = Some(note.to_string());
            }
        }
        if let Some(when) = d.get("lastChange").and_then(|v| v.as_str()) {
            g.last_change = kernest_core::fontdate::parse(when).ok();
        }
        if d.get("locked").and_then(num).is_some_and(|v| v != 0.0) {
            g.locked = true;
        }
        if let Some(dir) = d.get("direction").and_then(|v| v.as_str()) {
            g.direction = kernest_core::WritingDirection::parse(dir);
        }
        g.color_label = d.get("color").and_then(color_label);
        // Properties the source sets itself (glyphs-reader fills in glyph data too, so
        // read them from the file to tell overrides apart). Bad values are skipped.
        for key in kernest_core::glyphprops::PROPERTIES {
            let Some(v) = d.get(key).and_then(|v| v.as_str()) else {
                continue;
            };
            if let Ok(Some(v)) = kernest_core::glyphprops::normalize(key, v) {
                match *key {
                    "category" => g.category_override = Some(v),
                    "subCategory" => g.subcategory_override = Some(v),
                    "case" => g.case_override = Some(v),
                    "script" => g.script_override = Some(v),
                    _ => g.sort_name = Some(v),
                }
            }
        }
        for ld in d.get("layers").and_then(|l| l.as_array()).unwrap_or(&[]) {
            let lid = ld.get("layerId").and_then(|i| i.as_str()).unwrap_or("");
            // sbix ("iColor 128") and SVG layers carry a picture, not an outline.
            if let Some(p) = picture_layer(ld) {
                match p {
                    Picture::Bitmap(b) => {
                        if !g.bitmaps.iter().any(|x| x.ppem == b.ppem) {
                            g.bitmaps.push(b);
                        }
                    }
                    Picture::Svg(svg) => {
                        g.svg.get_or_insert(svg);
                    }
                }
                continue;
            }
            let Some(key) = layer_keys.get(&(g.name.clone(), lid.to_string())) else {
                if let Some(b) = backup_layer(ld, master_ids) {
                    let mut b = b;
                    b.id = Some(g.new_layer_id(&b.master_id));
                    g.layers.push(b);
                }
                continue;
            };
            let Some(l) = g.layer_mut(key) else {
                continue;
            };
            l.color_label = ld.get("color").and_then(color_label);
            if !l.is_master() {
                own_metrics_keys(l, ld);
            }
            skipped_parts += restore_corners(l, ld);
            l.tt_hints = tt_hints_in(ld);
            restore_strokes(l, ld);
            restore_masks(l, ld);
            restore_alignment(l, ld, no_auto);
            l.anchor_contexts = anchor_contexts_in(ld);
            l.annotations = annotations_in(ld);
            l.image = image_in(ld);
            l.guides = guides_in(ld);
            if let Some(bg) = ld.get("background") {
                let shapes: Vec<Shape> = match bg.get("shapes").and_then(|s| s.as_array()) {
                    Some(list) => list.iter().filter_map(shape_v3).collect(),
                    None => shapes_v2(bg),
                };
                let anchors = anchors_in(bg);
                if !shapes.is_empty() || !anchors.is_empty() {
                    l.background = Some(kernest_core::Background { shapes, anchors });
                }
            }
        }
    }
    skipped_parts
}

/// A layer glyphs-reader leaves out as a draft (a backup such as "legacy" or a dated
/// copy): one tied to a master that isn't a colour, intermediate, alternate or smart
/// layer. `None` for anything else.
fn backup_layer(ld: &glyphs_reader::Plist, master_ids: &HashMap<String, String>) -> Option<Layer> {
    let master = master_ids.get(ld.get("associatedMasterId")?.as_str()?)?;
    let name = ld
        .get("name")
        .and_then(|n| n.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if let Some(attr) = ld.get("attr") {
        if ["color", "colorPalette", "coordinates", "axisRules"]
            .iter()
            .any(|k| attr.get(k).is_some())
        {
            return None;
        }
    }
    let smart = ld.get("partSelection").is_some()
        || ld
            .get("userData")
            .and_then(|u| u.get("PartSelection"))
            .is_some();
    // Glyphs 2 marks intermediate, alternate and colour layers by their names.
    let v2_special = name.contains('{')
        || name.contains('[')
        || name.contains(']')
        || name.starts_with("Color ")
        || name == "Color";
    if smart || v2_special {
        return None;
    }
    let width = ld.get("width").and_then(num).unwrap_or(0.0);
    let mut l = Layer::new(master.clone(), width);
    l.shapes = match ld.get("shapes").and_then(|s| s.as_array()) {
        Some(list) => list.iter().filter_map(shape_v3).collect(),
        None => shapes_v2(ld),
    };
    l.anchors = anchors_in(ld);
    l.guides = guides_in(ld);
    own_metrics_keys(&mut l, ld);
    if let Some(bg) = ld.get("background") {
        let shapes: Vec<Shape> = match bg.get("shapes").and_then(|s| s.as_array()) {
            Some(list) => list.iter().filter_map(shape_v3).collect(),
            None => shapes_v2(bg),
        };
        let anchors = anchors_in(bg);
        if !shapes.is_empty() || !anchors.is_empty() {
            l.background = Some(kernest_core::Background { shapes, anchors });
        }
    }
    l.backup = Some(if name.is_empty() {
        "Backup".into()
    } else {
        name
    });
    Some(l)
}

/// The metrics keys written on a layer itself. Master layers get theirs from
/// `apply_metrics_keys`, which also reports the ones that can't be read.
fn own_metrics_keys(l: &mut Layer, ld: &glyphs_reader::Plist) {
    let slots = [
        &mut l.metrics_keys.left,
        &mut l.metrics_keys.right,
        &mut l.metrics_keys.width,
    ];
    for (slot, key) in slots.into_iter().zip(keys_of(ld)) {
        if let Some(key) = key.filter(|k| kernest_core::metricskeys::validate(k).is_ok()) {
            *slot = Some(key);
        }
    }
}

/// Plist text on one line: line breaks outside quoted strings become spaces (plists
/// ignore them), so kept hint keys stay one per line.
fn one_line(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let (mut quoted, mut escaped) = (false, false);
    for c in text.chars() {
        match c {
            '\n' | '\r' if !quoted => out.push(' '),
            '"' if !escaped => {
                quoted = !quoted;
                out.push(c);
            }
            _ => out.push(c),
        }
        escaped = c == '\\' && !escaped;
    }
    out
}

/// The key Kernest adds for "Round only in GDI ClearType".
pub(crate) const GDI_ROUND: &str = "kernestGdiRound";

/// Manual TrueType hints (SMO-72): the layer's `hints` of TT types, with their
/// nodes turned from Glyphs' (shape, node) into Kernest's (path, node). Keys Kernest
/// doesn't read are kept as plist text. Hints on components are left out.
fn tt_hints_in(ld: &glyphs_reader::Plist) -> Vec<kernest_core::TtHint> {
    use kernest_core::{TtHint, TtHintKind, TtRounding};
    let Some(hints) = ld.get("hints").and_then(|h| h.as_array()) else {
        return Vec::new();
    };
    let raw_shapes = ld.get("shapes").and_then(|s| s.as_array());
    // Glyphs 3 counts paths and components together; Kernest counts paths.
    let path_of = |si: usize| -> Option<usize> {
        let Some(list) = raw_shapes else {
            return Some(si);
        };
        if list.get(si)?.get("ref").is_some() {
            return None;
        }
        Some(list[..si].iter().filter(|s| s.get("ref").is_none()).count())
    };
    let node_ref = |v: &glyphs_reader::Plist| -> Option<[usize; 2]> {
        let (s, n) = match v.as_array() {
            Some(a) if a.len() == 2 => (num(&a[0])?, num(&a[1])?),
            Some(_) => return None,
            None => point(v)?,
        };
        if s < 0.0 || n < 0.0 {
            return None;
        }
        Some([path_of(s as usize)?, n as usize])
    };
    const READ: &[&str] = &[
        "type",
        "horizontal",
        "origin",
        "target",
        "other1",
        "other2",
        "options",
        "stem",
        GDI_ROUND,
    ];
    hints
        .iter()
        .filter_map(|h| {
            let kind = TtHintKind::from_glyphs(h.get("type")?.as_str()?)?;
            let origin = node_ref(h.get("origin")?)?;
            let (mut target, mut direction) = (None, None);
            if let Some(t) = h.get("target") {
                match t.as_str() {
                    Some(d @ ("up" | "down")) => direction = Some(d.to_string()),
                    _ => target = Some(node_ref(t)?),
                }
            }
            let other = |key: &str| h.get(key).and_then(node_ref);
            let options = h.get("options").and_then(num).unwrap_or(0.0) as i64;
            let extra = h
                .as_dict()
                .map(|d| {
                    let mut keys: Vec<_> =
                        d.keys().filter(|k| !READ.contains(&k.as_str())).collect();
                    keys.sort();
                    keys.iter()
                        .map(|k| format!("{k} = {};\n", one_line(&d[*k].to_string())))
                        .collect::<String>()
                })
                .unwrap_or_default();
            Some(TtHint {
                kind,
                horizontal: h.get("horizontal").and_then(num).is_some_and(|v| v != 0.0),
                origin,
                target,
                direction,
                other1: other("other1"),
                other2: other("other2"),
                rounding: if h.get(GDI_ROUND).is_some() {
                    TtRounding::GdiOnly
                } else {
                    TtRounding::from_glyphs(options)
                },
                // Glyphs' TRIPLE bit of `options`.
                triple: options & 128 != 0,
                // Glyphs' -2 is a stem that uses no font stem, Kernest's -1.
                // Elsewhere it is left unset.
                stem: h
                    .get("stem")
                    .and_then(num)
                    .map(|v| v as i64)
                    .and_then(|v| match v {
                        -2 => (kind == TtHintKind::Stem).then_some(-1),
                        v => Some(v),
                    }),
                extra,
            })
        })
        .collect()
}

/// Glyphs corner components as live Kernest corners: glyphs-reader has already
/// drawn them into the outline, so a layer with corner hints takes its own paths
/// back from the source and gets the hints as parts. Returns how many cap or
/// segment hints were left out.
fn restore_corners(l: &mut Layer, ld: &glyphs_reader::Plist) -> usize {
    let Some(hints) = ld.get("hints").and_then(|h| h.as_array()) else {
        return 0;
    };
    let kind = |h: &glyphs_reader::Plist| h.get("type").and_then(|t| t.as_str()).map(String::from);
    let others = hints
        .iter()
        .filter(|h| matches!(kind(h).as_deref(), Some("Cap") | Some("Segment")))
        .count();
    let corners: Vec<&glyphs_reader::Plist> = hints
        .iter()
        .filter(|h| kind(h).as_deref() == Some("Corner"))
        .collect();
    if corners.is_empty() {
        return others;
    }
    // The layer's own shapes, before glyphs-reader inserted the corners.
    let (raw, v3): (Vec<Shape>, bool) = match ld.get("shapes").and_then(|s| s.as_array()) {
        Some(list) => (list.iter().filter_map(shape_v3).collect(), true),
        None => (shapes_v2(ld), false),
    };
    let raw_shapes = ld.get("shapes").and_then(|s| s.as_array());
    let pair =
        |h: &glyphs_reader::Plist, key: &str| -> Option<(f64, f64)> { h.get(key).and_then(point) };
    let mut parts = Vec::new();
    for h in corners {
        let Some(name) = h.get("name").and_then(|n| n.as_str()) else {
            continue;
        };
        // `origin` is (shape, node), or (shape, node, shape, node) for an extra node:
        // the crossing of the segments ending at those two nodes (SMO-62).
        let origin: Vec<usize> = match h.get("origin").and_then(|o| o.as_array()) {
            Some(a) => a.iter().filter_map(num).map(|v| v as usize).collect(),
            None => match pair(h, "origin") {
                Some((s, n)) => vec![s as usize, n as usize],
                None => continue,
            },
        };
        if origin.len() != 2 && origin.len() != 4 {
            continue;
        }
        // Glyphs 3 counts paths and components together; Kernest counts paths.
        let path_of = |si: usize| -> Option<usize> {
            if !v3 {
                return Some(si);
            }
            let list = raw_shapes?;
            if list.get(si).and_then(|s| s.get("ref")).is_some() {
                return None;
            }
            Some(
                list[..si.min(list.len())]
                    .iter()
                    .filter(|s| s.get("ref").is_none())
                    .count(),
            )
        };
        let Some(path) = path_of(origin[0]) else {
            continue;
        };
        let mut part = kernest_core::parts::PathPart::new(
            kernest_core::parts::PartKind::Corner,
            name,
            path,
            origin[1],
        );
        if origin.len() == 4 {
            let Some(p2) = path_of(origin[2]) else {
                continue;
            };
            part.crossing = Some([p2, origin[3]]);
        }
        if let Some((x, y)) = pair(h, "scale") {
            part.scale = [x, y];
        }
        part.align = match h.get("options").and_then(num).map(|v| v as i64) {
            Some(1) => kernest_core::parts::CornerAlign::In,
            Some(2) => kernest_core::parts::CornerAlign::Middle,
            Some(4) => kernest_core::parts::CornerAlign::Unaligned,
            _ => kernest_core::parts::CornerAlign::Out,
        };
        parts.push(part);
    }
    if !parts.is_empty() {
        // Keep the components Kernest already has (smart ones restored), take the
        // paths from the source.
        let comps: Vec<Shape> = l
            .shapes
            .iter()
            .filter(|s| matches!(s, Shape::Component { .. }))
            .cloned()
            .collect();
        let mut shapes: Vec<Shape> = raw
            .into_iter()
            .filter(|s| matches!(s, Shape::Path(_)))
            .collect();
        shapes.extend(comps);
        l.shapes = shapes;
        l.parts = parts;
    }
    others
}

/// Puts back a layer's strokes: from its paths' Glyphs attributes, then whatever
/// settings Kernest keeps in the layer's userData (see `glyphs_write::stroke_data`),
/// by path number.
fn restore_strokes(l: &mut Layer, ld: &glyphs_reader::Plist) {
    if let Some(curves) = ld
        .get("userData")
        .and_then(|u| u.get(crate::glyphs_write::HOI_KEY))
        .and_then(|v| v.as_str())
        .and_then(|t| serde_json::from_str::<Vec<kernest_core::hoi::HoiCurve>>(t).ok())
    {
        l.hoi = curves;
    }
    // Glyphs 2 lists paths apart from components.
    let raw = ld
        .get("shapes")
        .or_else(|| ld.get("paths"))
        .and_then(|s| s.as_array())
        .unwrap_or(&[]);
    for (p, d) in l
        .shapes
        .iter_mut()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .zip(raw.iter().filter(|s| s.get("ref").is_none()))
    {
        p.stroke = crate::glyphs_stroke::read(d);
    }
    let Some(text) = ld
        .get("userData")
        .and_then(|u| u.get(crate::glyphs_write::STROKE_KEY))
        .and_then(|v| v.as_str())
    else {
        return;
    };
    let Ok(list) = serde_json::from_str::<Vec<(usize, kernest_core::stroke::PathStroke)>>(text)
    else {
        return;
    };
    let mut paths: Vec<&mut KPath> = l
        .shapes
        .iter_mut()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .collect();
    for (i, s) in list {
        if let Some(p) = paths.get_mut(i) {
            p.stroke = Some(s);
        }
    }
}

/// "Rename Glyphs" values (`a=b` strings) as swap pairs.
fn swaps_in(p: &glyphs_reader::Plist) -> Vec<[String; 2]> {
    p.get("value")
        .and_then(|v| v.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|x| {
            let (a, b) = x.as_str()?.split_once('=')?;
            Some([a.trim().to_string(), b.trim().to_string()])
        })
        .filter(|[a, b]| !a.is_empty() && !b.is_empty())
        .collect()
}

/// Language-tagged names from a Glyphs list of `{language; value}` entries.
fn localized_names(list: &glyphs_reader::Plist) -> BTreeMap<String, String> {
    list.as_array()
        .unwrap_or(&[])
        .iter()
        .filter_map(|e| {
            let lang = e.get("language").and_then(|l| l.as_str())?.trim();
            let value = e.get("value").and_then(|v| v.as_str())?.trim();
            (!lang.is_empty() && !value.is_empty()).then(|| (lang.to_string(), value.to_string()))
        })
        .collect()
}

/// A naming property's value: its `value`, or the default (else English, else first)
/// of its localized `values`.
fn property_value(prop: &glyphs_reader::Plist) -> Option<String> {
    if let Some(v) = prop.get("value").and_then(|v| v.as_str()) {
        return Some(v.trim().to_string()).filter(|v| !v.is_empty());
    }
    split_family_names(localized_names(prop.get("values")?)).0
}

/// Glyphs 3 keeps naming settings as `properties`; Kernest reads each as the custom
/// parameter of the same meaning, which wins where the file has both. Returns the
/// ones added.
fn read_name_properties(
    dict: &glyphs_reader::Plist,
    parameters: &mut Vec<kernest_core::CustomParameter>,
    warnings: &mut Vec<String>,
) -> Vec<String> {
    let mut added = Vec::new();
    for prop in dict
        .get("properties")
        .and_then(|p| p.as_array())
        .unwrap_or(&[])
    {
        let key = prop.get("key").and_then(|k| k.as_str());
        let Some((key, name)) = kernest_core::exportparams::NAME_PROPERTIES
            .iter()
            .find(|(k, _)| Some(*k) == key)
        else {
            continue;
        };
        let Some(value) = property_value(prop) else {
            continue;
        };
        if parameters.iter().any(|p| p.name == *name) {
            continue;
        }
        let languages = prop.get("values").map(localized_names).unwrap_or_default();
        if languages.values().any(|v| *v != value) {
            let warning = format!("{key}: only the default language is exported.");
            if !warnings.contains(&warning) {
                warnings.push(warning);
            }
        }
        parameters.push(kernest_core::CustomParameter {
            name: name.to_string(),
            value,
            disabled: false,
        });
        added.push(name.to_string());
    }
    added
}

/// A master's own ascender, cap height and so on are the metrics without a filter.
/// glyphs-reader takes the first of each type, even one limited to some glyphs.
fn keep_unscoped_metrics(
    root: &glyphs_reader::Plist,
    font: &mut Font,
    master_ids: &HashMap<String, String>,
) {
    let list = |p: &'_ glyphs_reader::Plist, key: &str| {
        p.get(key)
            .and_then(|v| v.as_array())
            .map(<[_]>::to_vec)
            .unwrap_or_default()
    };
    let metrics = list(root, "metrics");
    let kind = |m: &glyphs_reader::Plist| m.get("type").and_then(|t| t.as_str()).map(String::from);
    let scoped = |m: &glyphs_reader::Plist| m.get("filter").is_some();
    for m in list(root, "fontMaster") {
        let Some(id) = m
            .get("id")
            .and_then(|i| i.as_str())
            .and_then(|g| master_ids.get(g))
        else {
            continue;
        };
        let Some(master) = font.masters.iter_mut().find(|k| &k.id == id) else {
            continue;
        };
        let values = list(&m, "metricValues");
        for (i, def) in metrics.iter().enumerate() {
            let own = kind(def);
            // Only where a filtered metric of the same type comes first.
            if scoped(def) || !metrics[..i].iter().any(|d| scoped(d) && kind(d) == own) {
                continue;
            }
            let slot = match own.as_deref() {
                Some("ascender") => &mut master.metrics.ascender,
                Some("cap height") => &mut master.metrics.cap_height,
                Some("x-height") => &mut master.metrics.x_height,
                Some("descender") => &mut master.metrics.descender,
                _ => continue,
            };
            *slot = values
                .get(i)
                .and_then(|v| v.get("pos"))
                .and_then(|p| p.as_f64())
                .unwrap_or(0.0);
        }
    }
}

/// The family name in other languages: the `familyNames` property in Glyphs 3, the
/// `Localized Family Names` parameter in Glyphs 2.
fn read_localized_families(root: &glyphs_reader::Plist, font: &mut Font) {
    let list = |key: &str| {
        root.get(key)
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
            .iter()
    };
    let mut names: BTreeMap<String, String> = list("properties")
        .filter(|p| p.get("key").and_then(|k| k.as_str()) == Some("familyNames"))
        .filter_map(|p| p.get("values"))
        .flat_map(localized_names)
        .collect();
    let from_parameter = list("customParameters")
        .filter(|p| p.get("name").and_then(|n| n.as_str()) == Some("Localized Family Names"))
        .filter_map(|p| p.get("value"))
        .flat_map(localized_names);
    for (lang, name) in from_parameter {
        names.entry(lang).or_insert(name);
    }
    names.remove("dflt");
    font.info.localized_family_names = names;
    font.info
        .custom_parameters
        .retain(|p| p.name != "Localized Family Names");
}

/// Splits localized family names into the default name ("dflt", else English) and
/// the other languages.
fn split_family_names(
    mut names: BTreeMap<String, String>,
) -> (Option<String>, BTreeMap<String, String>) {
    let default = names
        .remove("dflt")
        .or_else(|| names.remove("ENG"))
        .or_else(|| names.values().next().cloned());
    (default, names)
}

/// A Glyphs list parameter's strings (`value = (a, b);`).
fn string_list(p: &glyphs_reader::Plist) -> Vec<String> {
    p.get("value")
        .and_then(|v| v.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|x| x.as_str().map(String::from))
        .collect()
}

/// Whether a Glyphs boolean parameter is off (`value = 0;`).
fn is_off(p: &glyphs_reader::Plist) -> bool {
    match p.get("value") {
        Some(v) => v.as_str().map_or_else(
            || num(v) == Some(0.0),
            |s| s.trim() == "0" || s.eq_ignore_ascii_case("false"),
        ),
        None => false,
    }
}

/// Whether a Glyphs boolean parameter is on (`value = 1;`).
fn is_on(p: &glyphs_reader::Plist) -> bool {
    p.get("value").is_some() && !is_off(p)
}

/// A feature code parameter (SMO-23) from a Glyphs custom parameter, keeping its
/// switched-off state: list values joined with commas, others as written.
fn feature_parameter(p: &glyphs_reader::Plist, name: &str) -> kernest_core::CustomParameter {
    let value = match p.get("value") {
        Some(v) => match v.as_array() {
            Some(items) => items
                .iter()
                .filter_map(|x| x.as_str())
                .collect::<Vec<_>>()
                .join(", "),
            None => v.as_str().unwrap_or_default().trim().to_string(),
        },
        None => String::new(),
    };
    kernest_core::CustomParameter {
        name: name.to_string(),
        value,
        disabled: p.get("disabled").and_then(num).is_some_and(|v| v != 0.0),
    }
}

/// The anchor a Glyphs component attaches to when it names one (`anchor = top_viet;`).
fn component_anchor(c: &glyphs_reader::Plist) -> Option<String> {
    c.get("anchor")
        .and_then(|a| a.as_str())
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty())
}

/// The feature code parameters among a Glyphs instance's custom parameters.
fn feature_parameters_of(inst: &glyphs_reader::Plist) -> Vec<kernest_core::CustomParameter> {
    inst.get("customParameters")
        .and_then(|p| p.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|p| {
            let name = p.get("name").and_then(|n| n.as_str())?;
            kernest_core::featureedits::is_feature_parameter(name)
                .then(|| feature_parameter(p, name))
        })
        .collect()
}

/// Per-instance settings Glyphs keeps outside the parsed instance: "Rename Glyphs",
/// "Remove Glyphs" and the instance's own family names (the `familyNames` property in
/// Glyphs 3; the `familyName` and `Localized Family Names` parameters in Glyphs 2).
/// Static instances are matched by position, since several can share a name (one
/// "Bold" per family).
fn read_instance_swaps(root: &glyphs_reader::Plist, font: &mut Font, warnings: &mut Vec<String>) {
    let font_family = font.info.family_name.clone();
    let statics = root
        .get("instances")
        .and_then(|i| i.as_array())
        .unwrap_or(&[])
        .iter()
        .filter(|inst| inst.get("type").and_then(|t| t.as_str()) != Some("variable"));
    for (inst, target) in statics.zip(font.instances.iter_mut()) {
        if inst.get("name").and_then(|n| n.as_str()) != Some(target.name.as_str()) {
            continue;
        }
        let mut names = BTreeMap::new();
        for prop in inst
            .get("properties")
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
        {
            let key = prop.get("key").and_then(|k| k.as_str());
            if key == Some("familyNames") {
                if let Some(v) = prop.get("values") {
                    names.extend(localized_names(v));
                }
                if let Some(v) = prop.get("value").and_then(|v| v.as_str()) {
                    names.insert("dflt".into(), v.trim().to_string());
                }
            }
            // Glyphs 3 keeps the other naming overrides as properties too.
            let slot = match key {
                Some("postscriptFontName") => &mut target.names.postscript_font_name,
                Some("postscriptFullNames" | "postscriptFullName") => &mut target.names.full_name,
                Some("compatibleFullNames" | "compatibleFullName") => {
                    &mut target.names.compatible_full_name
                }
                Some("styleMapFamilyNames" | "styleMapFamilyName") => {
                    &mut target.names.style_map_family_name
                }
                _ => continue,
            };
            *slot = property_value(prop);
        }
        for p in inst
            .get("customParameters")
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
        {
            if p.get("disabled").and_then(num).is_some_and(|v| v != 0.0) {
                continue;
            }
            match p.get("name").and_then(|n| n.as_str()) {
                Some("familyName") => {
                    if let Some(v) = p.get("value").and_then(|v| v.as_str()) {
                        names.insert("dflt".into(), v.trim().to_string());
                    }
                }
                Some("Localized Family Names") => {
                    if let Some(v) = p.get("value") {
                        for (lang, name) in localized_names(v) {
                            names.entry(lang).or_insert(name);
                        }
                    }
                }
                _ => {}
            }
        }
        names.retain(|_, v| !v.is_empty());
        let (family, others) = split_family_names(names);
        target.family_name = family.filter(|f| *f != font_family || !others.is_empty());
        target.localized_family_names = others;
        target.feature_parameters = feature_parameters_of(inst);
        // Its own OS/2 and post parameters (SMO-169) and the ones that change what
        // its export holds (SMO-474).
        target.custom_parameters = custom_parameters(inst)
            .into_iter()
            .filter(|p| {
                kernest_core::os2params::NAMES.contains(&p.name.as_str())
                    || kernest_core::exportparams::handles(&p.name)
                    // What the preview sets for this instance.
                    || p.name == "Instance Preview"
            })
            .collect();
        target.name_properties =
            read_name_properties(inst, &mut target.custom_parameters, warnings);
        for p in inst
            .get("customParameters")
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
        {
            if p.get("disabled").and_then(num).is_some_and(|v| v != 0.0) {
                continue;
            }
            let text = || {
                p.get("value")
                    .and_then(|v| v.as_str())
                    .map(|v| v.trim().to_string())
                    .filter(|v| !v.is_empty())
            };
            match p.get("name").and_then(|n| n.as_str()) {
                Some("postscriptFontName") => target.names.postscript_font_name = text(),
                Some("postscriptFullName") => target.names.full_name = text(),
                Some("compatibleFullName") => target.names.compatible_full_name = text(),
                Some("styleMapFamilyName") => target.names.style_map_family_name = text(),
                Some("fileName") => target.names.file_name = text(),
                Some("Name Table Entry") => {
                    match kernest_core::NameRecord::parse(&text().unwrap_or_default()) {
                        Ok(r) => target.names.records.push(r),
                        Err(e) => warnings.push(format!("{}: Name Table Entry: {e}", target.name)),
                    }
                }
                Some("Rename Glyphs") => target.rename_glyphs = swaps_in(p),
                Some("Disable Masters") => {
                    target.disabled_masters = p
                        .get("value")
                        .and_then(|v| v.as_array())
                        .unwrap_or(&[])
                        .iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect()
                }
                Some("Remove Glyphs") => {
                    target.remove_glyphs = p
                        .get("value")
                        .and_then(|v| v.as_array())
                        .unwrap_or(&[])
                        .iter()
                        .filter_map(|x| x.as_str().map(String::from))
                        .collect()
                }
                // Glyph processing (SMO-28).
                Some("Keep Glyphs") => target.processing.keep_glyphs = string_list(p),
                Some("Decompose Glyphs") => target.processing.decompose_glyphs = string_list(p),
                Some("Filter") => target.processing.filters.extend(text()),
                Some("PreFilter") => target.processing.pre_filters.extend(text()),
                Some("Remove Overlap" | "Remove overlap" | "removeOverlap") => {
                    target.processing.keep_overlaps = is_off(p)
                }
                Some("Autohint") => target.autohint = !is_off(p),
                Some("Style Name as STAT entry") => {
                    if let Some(tag) = text() {
                        target.names.style_name_stat_axis = Some(tag);
                    }
                }
                Some("Elidable STAT Axis Value Name") => {
                    if let Some(tag) = text() {
                        if !target.names.elidable_stat_axes.contains(&tag) {
                            target.names.elidable_stat_axes.push(tag);
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

/// The "Virtual Master" parameter: locations by axis name. The axes widen to take
/// them in, since Glyphs takes axis ranges from the masters.
/// Number values (S64): the font's `numbers` names and each master's `numberValues`.
fn read_numbers(
    root: &glyphs_reader::Plist,
    font: &mut Font,
    master_ids: &HashMap<String, String>,
) {
    let names: Vec<String> = root
        .get("numbers")
        .and_then(|n| n.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|n| n.get("name").and_then(|v| v.as_str()).map(str::to_string))
        .collect();
    if names.is_empty() {
        return;
    }
    for m in root
        .get("fontMaster")
        .and_then(|m| m.as_array())
        .unwrap_or(&[])
    {
        let Some(id) = m
            .get("id")
            .and_then(|i| i.as_str())
            .and_then(|g| master_ids.get(g))
        else {
            continue;
        };
        let values: Vec<f64> = m
            .get("numberValues")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().map(|v| num(v).unwrap_or(0.0)).collect())
            .unwrap_or_default();
        for (i, name) in names.iter().enumerate() {
            font.info
                .numbers
                .entry(name.clone())
                .or_default()
                .insert(id.clone(), values.get(i).copied().unwrap_or(0.0));
        }
    }
}

fn read_virtual_masters(root: &glyphs_reader::Plist, font: &mut Font) {
    let params = root
        .get("customParameters")
        .and_then(|p| p.as_array())
        .unwrap_or(&[]);
    let mut n = 0;
    for p in params {
        if p.get("name").and_then(|x| x.as_str()) != Some("Virtual Master") {
            continue;
        }
        let mut location = BTreeMap::new();
        for entry in p.get("value").and_then(|v| v.as_array()).unwrap_or(&[]) {
            let (Some(axis), Some(v)) = (
                entry.get("Axis").and_then(|a| a.as_str()),
                entry.get("Location").and_then(num),
            ) else {
                continue;
            };
            if let Some(a) = font
                .axes
                .iter_mut()
                .find(|a| a.name == axis || a.tag == axis)
            {
                location.insert(a.tag.clone(), v);
                let user = if a.map.is_empty() {
                    v
                } else {
                    design_to_user(a, v)
                };
                a.min = a.min.min(user);
                a.max = a.max.max(user);
            }
        }
        if location.is_empty() {
            continue;
        }
        n += 1;
        font.info.virtual_masters.push(kernest_core::VirtualMaster {
            name: format!("Virtual master {n}"),
            location,
        });
    }
}

/// Glyphs path attributes `mask = 1`: the masks of a layer, by path number.
fn restore_masks(l: &mut Layer, ld: &glyphs_reader::Plist) {
    // Glyphs 2 lists paths apart from components.
    let Some(list) = ld
        .get("shapes")
        .or_else(|| ld.get("paths"))
        .and_then(|s| s.as_array())
    else {
        return;
    };
    let masks: Vec<bool> = list
        .iter()
        .filter(|s| s.get("ref").is_none())
        .map(|s| {
            s.get("attr")
                .and_then(|a| a.get("mask"))
                .and_then(num)
                .is_some_and(|v| v != 0.0)
        })
        .collect();
    if !masks.contains(&true) {
        return;
    }
    for (p, m) in l
        .shapes
        .iter_mut()
        .filter_map(|s| match s {
            Shape::Path(p) => Some(p),
            _ => None,
        })
        .zip(masks)
    {
        p.mask = m;
    }
}

/// Whether a component entry is locked (`locked = 1;`, Glyphs' "Lock Component").
fn is_locked(c: &glyphs_reader::Plist) -> bool {
    c.get("locked").and_then(num).is_some_and(|v| v != 0.0)
}

/// Glyphs' "Disable Automatic Alignment" (`alignment = -1` on a component), the
/// anchor a component attaches to (`anchor = top_viet;`) and "Lock Component"
/// (`locked = 1;`), which glyphs-reader drops: such components are placed by hand,
/// on that anchor, or locked in Kernest. In a font with automatic alignment off
/// (`no_auto`), only components set to `alignment = 1` are aligned.
fn restore_alignment(l: &mut Layer, ld: &glyphs_reader::Plist, no_auto: bool) {
    let raw: Vec<&glyphs_reader::Plist> = match ld.get("shapes").and_then(|s| s.as_array()) {
        Some(list) => list.iter().filter(|s| s.get("ref").is_some()).collect(),
        None => ld
            .get("components")
            .and_then(|c| c.as_array())
            .map(|c| c.iter().collect())
            .unwrap_or_default(),
    };
    let manual: Vec<bool> = raw
        .iter()
        .map(|c| {
            let a = c.get("alignment").and_then(num);
            if no_auto {
                a != Some(1.0)
            } else {
                a == Some(-1.0)
            }
        })
        .collect();
    // The anchor each component attaches to, such as `top_viet` (SMO-89).
    let picked: Vec<Option<String>> = raw.iter().map(|c| component_anchor(c)).collect();
    let locks: Vec<bool> = raw.iter().map(|c| is_locked(c)).collect();
    if !manual.contains(&true) && picked.iter().all(Option::is_none) && !locks.contains(&true) {
        return;
    }
    for ((align, anchor, locked), ((m, a), k)) in l
        .shapes
        .iter_mut()
        .filter_map(|s| match s {
            Shape::Component {
                align,
                anchor,
                locked,
                ..
            } => Some((align, anchor, locked)),
            _ => None,
        })
        .zip(manual.into_iter().zip(picked).zip(locks))
    {
        *align = !m;
        *anchor = a;
        *locked = k;
    }
}

/// Font Info › Other (SMO-68): grid, keyboard increments and the alignment and nice
/// name switches, from Glyphs 3's `settings` or the root keys of Glyphs 2.
fn read_other_settings(root: &glyphs_reader::Plist, font: &mut Font) {
    let settings = root.get("settings");
    let get = |key: &str| settings.and_then(|s| s.get(key)).or_else(|| root.get(key));
    let number = |key: &str| get(key).and_then(num);
    let on = |key: &str| number(key).is_some_and(|v| v != 0.0);
    // Glyphs snaps to whole units unless told otherwise; `gridLength = 0` is no grid.
    let len = number("gridLength").unwrap_or(1.0);
    let sub = number("gridSubDivision").unwrap_or(1.0);
    let whole = |v: f64| (v >= 0.0 && v.fract() == 0.0 && v <= 65535.0).then_some(v as u16);
    font.info.grid = match (whole(len), whole(sub)) {
        (Some(spacing), Some(subdivision)) => Some(kernest_core::Grid {
            spacing,
            subdivision,
        })
        .filter(|g| g.step().is_some()),
        _ => None,
    };
    let d = kernest_core::KeyboardIncrements::default();
    let step = |key: &str, dflt: f64| {
        number(key)
            .filter(|v| v.is_finite() && *v > 0.0 && *v <= 10_000.0)
            .unwrap_or(dflt)
    };
    let inc = kernest_core::KeyboardIncrements {
        small: step("keyboardIncrement", d.small),
        big: step("keyboardIncrementBig", d.big),
        huge: step("keyboardIncrementHuge", d.huge),
    };
    font.info.keyboard_increments = (inc != d).then_some(inc);
    font.info.disables_automatic_alignment = on("disablesAutomaticAlignment");
    font.info.disables_nice_names = on("disablesNiceNames");
}

/// A layer's annotations (Glyphs 3 names the type; Glyphs 2 numbers it).
fn annotations_in(ld: &glyphs_reader::Plist) -> Vec<kernest_core::Annotation> {
    use kernest_core::AnnotationKind as K;
    ld.get("annotations")
        .and_then(|a| a.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|a| {
            let kind = match a.get("type") {
                Some(t) => match t.as_str().map(str::to_ascii_lowercase).as_deref() {
                    Some("text") => K::Text,
                    Some("arrow") => K::Arrow,
                    Some("circle") => K::Circle,
                    Some("plus") => K::Plus,
                    Some("minus") => K::Minus,
                    _ => match num(t).map(|v| v as i64) {
                        Some(1) => K::Text,
                        Some(2) => K::Arrow,
                        Some(3) => K::Circle,
                        Some(4) => K::Plus,
                        Some(5) => K::Minus,
                        _ => return None,
                    },
                },
                None => K::Text,
            };
            let (x, y) = a
                .get("pos")
                .or_else(|| a.get("position"))
                .and_then(point)
                .unwrap_or((0.0, 0.0));
            Some(kernest_core::Annotation {
                kind,
                x,
                y,
                text: a
                    .get("text")
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .to_string(),
                angle: a.get("angle").and_then(num).unwrap_or(0.0),
                size: a.get("width").and_then(num).unwrap_or(0.0),
            })
        })
        .collect()
}

enum Picture {
    Bitmap(kernest_core::GlyphBitmap),
    Svg(kernest_core::GlyphSvg),
}

/// An sbix layer (`attr.sbixSize`, or a Glyphs 2 name like "iColor 128") or an SVG
/// layer (named "svg"), with its picture.
fn picture_layer(ld: &glyphs_reader::Plist) -> Option<Picture> {
    let name = ld.get("name").and_then(|n| n.as_str()).unwrap_or("").trim();
    let size = ld
        .get("attr")
        .and_then(|a| a.get("sbixSize"))
        .and_then(num)
        .or_else(|| {
            name.strip_prefix("iColor")
                .and_then(|r| r.trim().parse::<f64>().ok())
        });
    let svg = name.eq_ignore_ascii_case("svg");
    if size.is_none() && !svg {
        return None;
    }
    let img = image_in(ld)?;
    if svg || img.path.to_ascii_lowercase().ends_with(".svg") {
        return Some(Picture::Svg(kernest_core::GlyphSvg {
            path: img.path,
            x: img.x,
            y: img.y,
            scale: img.scale_x,
        }));
    }
    let ppem = size?.round().clamp(1.0, 2048.0) as u16;
    Some(Picture::Bitmap(kernest_core::GlyphBitmap {
        ppem,
        path: img.path,
        x: img.x,
        y: img.y,
    }))
}

/// A layer's `backgroundImage`: path, transform (or pos/scale/angle) and crop.
fn image_in(ld: &glyphs_reader::Plist) -> Option<kernest_core::LayerImage> {
    let bi = ld.get("backgroundImage")?;
    let path = bi.get("imagePath").and_then(|p| p.as_str())?.to_string();
    let nums = |v: &glyphs_reader::Plist| -> Vec<f64> {
        match v.as_array() {
            Some(a) => a.iter().filter_map(num).collect(),
            None => v
                .as_str()
                .unwrap_or("")
                .split(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == 'e'))
                .filter_map(|x| x.parse().ok())
                .collect(),
        }
    };
    let (mut x, mut y, mut sx, mut sy, mut angle) = (0.0, 0.0, 1.0, 1.0, 0.0);
    if let Some(t) = bi.get("transform").map(nums).filter(|t| t.len() == 6) {
        sx = t[0].hypot(t[1]);
        sy = t[2].hypot(t[3]);
        angle = t[1].atan2(t[0]).to_degrees();
        x = t[4];
        y = t[5];
    }
    if let Some((px, py)) = bi.get("pos").and_then(point) {
        x = px;
        y = py;
    }
    if let Some(s) = bi.get("scale").map(nums) {
        if s.len() == 2 {
            sx = s[0];
            sy = s[1];
        }
    }
    if let Some(a) = bi.get("angle").and_then(num) {
        angle = a;
    }
    let crop = bi
        .get("crop")
        .map(nums)
        .filter(|c| c.len() == 4 && c[2] > 0.0 && c[3] > 0.0)
        .map(|c| [c[0], c[1], c[2], c[3]]);
    Some(kernest_core::LayerImage {
        path,
        x,
        y,
        scale_x: if sx == 0.0 { 1.0 } else { sx },
        scale_y: if sy == 0.0 { 1.0 } else { sy },
        angle,
        crop,
        locked: bi.get("locked").and_then(num).is_some_and(|v| v != 0.0),
        fade: None,
    })
}

/// The font-level dictionary of a `.glyphs` file (or a package's `fontinfo.plist`).
fn read_root(path: &Path) -> Result<glyphs_reader::Plist, String> {
    let file = if path.is_dir() {
        path.join("fontinfo.plist")
    } else {
        path.to_path_buf()
    };
    let text = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
    glyphs_reader::Plist::parse(&text).map_err(|e| format!("{}: {e}", file.display()))
}

/// One of glyphs-reader's kerning tables, keyed by Kernest's master ids.
fn kern_table<'a, S: std::ops::Deref<Target = str> + 'a>(
    source: impl Iterator<Item = (&'a String, &'a BTreeMap<(S, S), OrderedFloat<f64>>)>,
    ids: &HashMap<&str, String>,
    side: impl Fn(&str) -> String,
) -> BTreeMap<String, Vec<KernPair>> {
    source
        .filter_map(|(mid, list)| {
            let id = ids.get(mid.as_str())?;
            let pairs: Vec<KernPair> = list
                .iter()
                .map(|((l, r), v)| KernPair {
                    left: side(l),
                    right: side(r),
                    value: v.0,
                })
                .collect();
            (!pairs.is_empty()).then(|| (id.clone(), sorted_pairs(pairs)))
        })
        .collect()
}

/// Vertical kerning (`kerningVertical`, `vertKerning` in Glyphs 2): master id → upper
/// side → lower side → value.
fn read_vertical_kerning(
    root: &glyphs_reader::Plist,
    font: &mut Font,
    master_ids: &HashMap<String, String>,
) {
    let side = |s: &str| {
        ["@MMK_T_", "@MMK_B_", "@MMK_L_", "@MMK_R_"]
            .iter()
            .find_map(|p| s.strip_prefix(p))
            .map_or_else(|| s.to_string(), |g| format!("@{g}"))
    };
    let Some(masters) = root
        .get("kerningVertical")
        .or_else(|| root.get("vertKerning"))
        .and_then(|k| k.as_dict())
    else {
        return;
    };
    for (gid, firsts) in masters {
        let (Some(id), Some(firsts)) = (master_ids.get(gid.as_str()), firsts.as_dict()) else {
            continue;
        };
        let mut pairs = Vec::new();
        for (first, seconds) in firsts {
            for (second, value) in seconds.as_dict().into_iter().flatten() {
                if let Some(value) = value.as_f64() {
                    pairs.push(KernPair {
                        left: side(first),
                        right: side(second),
                        value,
                    });
                }
            }
        }
        if !pairs.is_empty() {
            font.kerning_vertical
                .insert(id.clone(), sorted_pairs(pairs));
        }
    }
}

/// Font custom parameters Kernest reads into its own settings; every other one is
/// kept as it is in Font Info › Custom parameters.
pub(crate) const HANDLED_PARAMETERS: &[&str] = &[
    "glyphOrder",
    "Variable Font Origin",
    "Variable Font Family Name",
    "Variable Font File Name",
    "vendorID",
    "openTypeOS2VendorID",
    "TTFAutohint options",
    "TTFAutohint control instructions",
    "BlueScale",
    "BlueShift",
    "BlueFuzz",
    "familyBlues",
    "Family Blues",
    "familyOtherBlues",
    "Family Other Blues",
    "stemSnapH",
    "Stem Snap H",
    "stemSnapV",
    "Stem Snap V",
    "gasp Table",
    "GASP Table",
    "Export kern Table",
    "Axis Mappings",
    "Axis Location",
    "Use Typo Metrics",
    "ROS",
    "Color Palettes",
    "typoAscender",
    "typoDescender",
    "typoLineGap",
    "hheaAscender",
    "hheaDescender",
    "hheaLineGap",
    "winAscent",
    "winDescent",
    "underlineThickness",
    "underlinePosition",
    "openTypeOS2TypoAscender",
    "openTypeOS2TypoDescender",
    "openTypeOS2TypoLineGap",
    "openTypeHheaAscender",
    "openTypeHheaDescender",
    "openTypeHheaLineGap",
    "openTypeOS2WinAscent",
    "openTypeOS2WinDescent",
    "postscriptUnderlineThickness",
    "postscriptUnderlinePosition",
    // Glyphs 2 keeps axes and name fields as font parameters; Kernest reads them into
    // its axes and Font Info names.
    "Axes",
    "Virtual Master",
    "copyright",
    "description",
    "designer",
    "designerURL",
    "license",
    "licenseURL",
    "manufacturer",
    "manufacturerURL",
    "trademark",
    "sampleText",
];

/// The ROS parameter (SMO-59): a CID-keyed font's character collection, written as
/// `Adobe-Japan1-7` or as a Registry / Ordering / Supplement dictionary.
fn ros_parameter(root: &glyphs_reader::Plist) -> Option<kernest_core::CidSettings> {
    let p = root
        .get("customParameters")?
        .as_array()?
        .iter()
        .find(|p| p.get("name").and_then(|n| n.as_str()) == Some("ROS"))?;
    let v = p.get("value")?;
    if let Some(s) = v.as_str() {
        return kernest_core::cid::parse_ros(s);
    }
    let field = |k: &str| {
        v.get(k).and_then(|x| {
            x.as_str()
                .map(String::from)
                .or_else(|| num(x).map(|n| n.to_string()))
        })
    };
    let supplement = v.get("Supplement").and_then(num)?;
    Some(kernest_core::CidSettings {
        registry: field("Registry")?,
        ordering: field("Ordering")?,
        supplement: (supplement >= 0.0
            && supplement <= f64::from(kernest_core::cid::MAX_SUPPLEMENT))
        .then_some(supplement as u32)?,
        map: Default::default(),
    })
}

/// The font's custom parameters that Kernest has no setting for, value text intact.
fn custom_parameters(root: &glyphs_reader::Plist) -> Vec<kernest_core::CustomParameter> {
    root.get("customParameters")
        .and_then(|p| p.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|p| {
            let name = p.get("name")?.as_str()?.to_string();
            if HANDLED_PARAMETERS.contains(&name.as_str()) {
                return None;
            }
            // A name is text, not a quoted file value: the same as when it
            // is a Glyphs 3 property.
            let plain = kernest_core::exportparams::NAME_PROPERTIES
                .iter()
                .any(|(_, n)| *n == name);
            let value = p.get("value").map(|v| match v.as_str() {
                Some(text) if plain => text.to_string(),
                _ => v.to_string(),
            });
            Some(kernest_core::CustomParameter {
                value: value.unwrap_or_default(),
                disabled: p.get("disabled").and_then(num).is_some_and(|v| v != 0.0),
                name,
            })
        })
        .collect()
}

/// Whether `name` matches a Glyphs glyph pattern (`*` for any run of characters).
fn glob(pattern: &str, name: &str) -> bool {
    match pattern.split_once('*') {
        None => pattern == name,
        Some((head, tail)) => {
            name.starts_with(head)
                && (0..=name.len() - head.len())
                    .filter(|&i| name.is_char_boundary(head.len() + i))
                    .any(|i| glob(tail, &name[head.len() + i..]))
        }
    }
}

/// Glyphs "Variable Font Setting" instances as Kernest variable fonts: the name, the
/// `fileName` parameter and the glyphs kept by "Keep Glyphs" / "Remove Glyphs".
fn variable_settings_from(
    root: &glyphs_reader::Plist,
    font: &Font,
    warnings: &mut Vec<String>,
) -> Vec<kernest_core::VariableFontSetting> {
    let family: String = font.info.family_name.split_whitespace().collect();
    let mut out: Vec<kernest_core::VariableFontSetting> = Vec::new();
    let mut ignored: Vec<String> = Vec::new();
    for inst in root
        .get("instances")
        .and_then(|i| i.as_array())
        .unwrap_or(&[])
    {
        if inst.get("type").and_then(|t| t.as_str()) != Some("variable") {
            continue;
        }
        let name = inst
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or("Variable")
            .to_string();
        let mut file_name = None;
        let mut vf_family = inst
            .get("properties")
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
            .iter()
            .find(|p| p.get("key").and_then(|k| k.as_str()) == Some("familyNames"))
            .and_then(property_value);
        let mut records = Vec::new();
        let mut glyphs: Vec<String> = Vec::new();
        let mut rename: Vec<[String; 2]> = Vec::new();
        let mut disabled: Vec<String> = Vec::new();
        let mut processing = kernest_core::GlyphProcessing::default();
        let mut origin: Option<String> = None;
        let mut export_stat = true;
        let mut axis_mappings = BTreeMap::new();
        for p in inst
            .get("customParameters")
            .and_then(|p| p.as_array())
            .unwrap_or(&[])
        {
            if p.get("disabled").and_then(num).is_some_and(|v| v != 0.0) {
                continue;
            }
            let Some(pname) = p.get("name").and_then(|n| n.as_str()) else {
                continue;
            };
            let list = || -> Vec<String> {
                p.get("value")
                    .and_then(|v| v.as_array())
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default()
            };
            match pname {
                "fileName" | "Variable Font File Name" | "variableFileName" => {
                    file_name = p.get("value").and_then(|v| v.as_str()).map(String::from)
                }
                "Variable Font Family Name" | "familyName" => {
                    vf_family = p
                        .get("value")
                        .and_then(|v| v.as_str())
                        .map(|v| v.trim().to_string())
                        .filter(|v| !v.is_empty())
                }
                "Name Table Entry" => match kernest_core::NameRecord::parse(
                    p.get("value").and_then(|v| v.as_str()).unwrap_or_default(),
                ) {
                    Ok(r) => records.push(r),
                    Err(e) => warnings.push(format!("{name}: Name Table Entry: {e}")),
                },
                "Keep Glyphs" => {
                    let keep = list();
                    glyphs = font
                        .glyphs
                        .iter()
                        .filter(|g| keep.iter().any(|k| glob(k, &g.name)))
                        .map(|g| g.name.clone())
                        .collect();
                }
                "Remove Glyphs" => {
                    let remove = list();
                    let base: Vec<String> = if glyphs.is_empty() {
                        font.glyphs.iter().map(|g| g.name.clone()).collect()
                    } else {
                        glyphs.clone()
                    };
                    glyphs = base
                        .into_iter()
                        .filter(|n| !remove.iter().any(|r| glob(r, n)))
                        .collect();
                }
                // The master this variable font uses as its default, by id or name.
                "Variable Font Origin" => {
                    origin = p.get("value").and_then(|v| v.as_str()).map(|v| {
                        font.masters
                            .iter()
                            .find(|m| m.id == v || m.name == v)
                            .map_or_else(|| v.to_string(), |m| m.name.clone())
                    })
                }
                "Export STAT Table" => export_stat = !is_off(p),
                "Axis Mappings" => {
                    for (tag, points) in p
                        .get("value")
                        .and_then(|v| v.as_dict())
                        .into_iter()
                        .flatten()
                    {
                        let Some(axis) = font.axes.iter().find(|a| a.tag == tag.as_str()) else {
                            continue;
                        };
                        let mut map: Vec<(f64, f64)> = points
                            .as_dict()
                            .into_iter()
                            .flatten()
                            .filter_map(|(u, d)| Some((u.parse().ok()?, num(d)?)))
                            .collect();
                        map.sort_by(|a, b| a.0.total_cmp(&b.0));
                        match kernest_core::designspace::check_axis_mapping(axis, &map) {
                            Ok(()) => {
                                axis_mappings.insert(axis.tag.clone(), map);
                            }
                            Err(e) => warnings.push(format!("{name}: {e} It was left out.")),
                        }
                    }
                }
                "Rename Glyphs" => rename = swaps_in(p),
                "Disable Masters" => disabled = list(),
                n if kernest_core::featureedits::is_feature_parameter(n) => {}
                "Decompose Glyphs" => processing.decompose_glyphs = list(),
                "Decompose Components in Variable Font" => {
                    processing.decompose_components = is_on(p)
                }
                other => {
                    if !ignored.iter().any(|x| x == other) {
                        ignored.push(other.to_string());
                    }
                }
            }
        }
        let file_name = file_name.unwrap_or_else(|| {
            if out.is_empty() {
                format!("{family}-VF")
            } else {
                format!(
                    "{family}-{}-VF",
                    name.split_whitespace().collect::<String>()
                )
            }
        });
        out.push(kernest_core::VariableFontSetting {
            origin,
            export_stat,
            processing,
            feature_parameters: feature_parameters_of(inst),
            family_name: vf_family,
            name_records: records,
            name,
            file_name,
            axes: Vec::new(),
            axis_mappings,
            glyphs,
            rename_glyphs: rename,
            remove_glyphs: Vec::new(),
            disabled_masters: disabled,
        });
    }
    // Glyphs 2 names the variable font with font parameters instead.
    if out.is_empty() {
        let param = |n: &str| {
            root.get("customParameters")
                .and_then(|p| p.as_array())
                .unwrap_or(&[])
                .iter()
                .filter(|p| p.get("disabled").and_then(num).is_none_or(|v| v == 0.0))
                .find(|p| p.get("name").and_then(|x| x.as_str()) == Some(n))
                .and_then(|p| p.get("value").and_then(|v| v.as_str()))
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        let vf_family = param("Variable Font Family Name");
        let vf_file = param("Variable Font File Name");
        if vf_family.is_some() || vf_file.is_some() {
            out.push(kernest_core::VariableFontSetting {
                axis_mappings: Default::default(),
                origin: None,
                export_stat: true,
                processing: Default::default(),
                feature_parameters: Vec::new(),
                name: "Variable".into(),
                file_name: vf_file.unwrap_or_else(|| format!("{family}-VF")),
                family_name: vf_family,
                name_records: Vec::new(),
                axes: Vec::new(),
                glyphs: Vec::new(),
                rename_glyphs: Vec::new(),
                remove_glyphs: Vec::new(),
                disabled_masters: Vec::new(),
            });
        }
    }
    if !ignored.is_empty() {
        warnings.push(format!(
            "Variable font settings: these parameters were left out: {}",
            ignored.join(", ")
        ));
    }
    out
}

/// Line spacing and underline values from a master's custom parameters, falling back
/// on the font's.
fn vertical_metrics(
    m: &glyphs_reader::CustomParameters,
    f: &glyphs_reader::CustomParameters,
) -> kernest_core::VerticalMetrics {
    let i = |a: Option<i64>, b: Option<i64>| a.or(b).map(|v| v as f64);
    let o = |a: Option<OrderedFloat<f64>>, b: Option<OrderedFloat<f64>>| a.or(b).map(|v| v.0);
    kernest_core::VerticalMetrics {
        typo_ascender: i(m.typo_ascender, f.typo_ascender),
        typo_descender: i(m.typo_descender, f.typo_descender),
        typo_line_gap: i(m.typo_line_gap, f.typo_line_gap),
        hhea_ascender: i(m.hhea_ascender, f.hhea_ascender),
        hhea_descender: i(m.hhea_descender, f.hhea_descender),
        hhea_line_gap: i(m.hhea_line_gap, f.hhea_line_gap),
        win_ascent: i(m.win_ascent, f.win_ascent),
        win_descent: i(m.win_descent, f.win_descent).map(f64::abs),
        underline_thickness: o(m.underline_thickness, f.underline_thickness),
        underline_position: o(m.underline_position, f.underline_position),
        vhea_ascender: i(m.vhea_ascender, f.vhea_ascender),
        vhea_descender: i(m.vhea_descender, f.vhea_descender),
        vhea_line_gap: i(m.vhea_line_gap, f.vhea_line_gap),
    }
}

/// Metrics keys found in a Glyphs source: per glyph, the glyph-wide keys and the keys
/// of individual layers (by Glyphs layer id), each as (left, right, width).
type Keys = [Option<String>; 3];
struct GlyphKeys {
    glyph: Keys,
    layers: Vec<(String, Keys)>,
}

/// Glyphs 3 writes `metricLeft`, `metricRight`, `metricWidth`; Glyphs 2 writes
/// `leftMetricsKey`, `rightMetricsKey`, `widthMetricsKey`.
fn keys_of(d: &glyphs_reader::Plist) -> Keys {
    let get = |a: &str, b: &str| {
        d.get(a)
            .or_else(|| d.get(b))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| {
                if s.starts_with('=') {
                    s.to_string()
                } else {
                    format!("={s}")
                }
            })
    };
    [
        get("metricLeft", "leftMetricsKey"),
        get("metricRight", "rightMetricsKey"),
        get("metricWidth", "widthMetricsKey"),
    ]
}

fn glyph_keys(d: &glyphs_reader::Plist) -> Option<(String, GlyphKeys)> {
    let name = d.get("glyphname")?.as_str()?.to_string();
    let layers = d
        .get("layers")
        .and_then(|l| l.as_array())
        .unwrap_or(&[])
        .iter()
        .filter_map(|l| {
            let id = l.get("layerId")?.as_str()?.to_string();
            let k = keys_of(l);
            k.iter().any(Option::is_some).then_some((id, k))
        })
        .collect();
    Some((
        name,
        GlyphKeys {
            glyph: keys_of(d),
            layers,
        },
    ))
}

/// A layer's position on a smart glyph's axes (Glyphs stores min or max poles).
fn pole_position(axes: &[SmartAxis], l: &glyphs_reader::Layer) -> BTreeMap<String, f64> {
    axes.iter()
        .map(|a| {
            let at_max = l
                .smart_component_positions
                .get(a.name.as_str())
                .is_some_and(|p| format!("{p:?}") == "Max");
            (a.name.clone(), if at_max { a.max } else { a.min })
        })
        .collect()
}

/// Every glyph's dictionary from the source, by name.
fn read_glyph_dicts(path: &Path) -> Result<HashMap<String, glyphs_reader::Plist>, String> {
    let parse = |p: &Path| -> Result<glyphs_reader::Plist, String> {
        let text = std::fs::read_to_string(p).map_err(|e| e.to_string())?;
        glyphs_reader::Plist::parse(&text).map_err(|e| format!("{}: {e}", p.display()))
    };
    let mut out = HashMap::new();
    let mut add = |d: glyphs_reader::Plist| {
        if let Some(n) = d.get("glyphname").and_then(|n| n.as_str()) {
            out.insert(n.to_string(), d.clone());
        }
    };
    if path.is_dir() {
        let dir = path.join("glyphs");
        if dir.is_dir() {
            for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
                let p = entry.map_err(|e| e.to_string())?.path();
                if p.extension().is_some_and(|e| e == "glyph") {
                    add(parse(&p)?);
                }
            }
        }
    } else {
        let root = parse(path)?;
        for g in root.get("glyphs").and_then(|g| g.as_array()).unwrap_or(&[]) {
            add(g.clone());
        }
    }
    Ok(out)
}

/// A colour label: an index 0–11, or an `(r, g, b, a)` array (0–255; Glyphs 2 may
/// write the alpha as 0–1).
fn color_label(p: &glyphs_reader::Plist) -> Option<kernest_core::ColorLabel> {
    if let Some(i) = num(p) {
        let label = kernest_core::ColorLabel::Index(i as u8);
        return (i >= 0.0 && i.fract() == 0.0 && label.is_valid()).then_some(label);
    }
    let parts: Vec<f64> = p.as_array()?.iter().filter_map(num).collect();
    let [r, g, b, a] = parts[..] else { return None };
    let byte = |v: f64| v.round().clamp(0.0, 255.0) as u8;
    let alpha = if a <= 1.0 { byte(a * 255.0) } else { byte(a) };
    Some(kernest_core::ColorLabel::from_rgba([
        byte(r),
        byte(g),
        byte(b),
        alpha,
    ]))
}

fn num(p: &glyphs_reader::Plist) -> Option<f64> {
    p.as_f64()
        .or_else(|| p.as_i64().map(|v| v as f64))
        .or_else(|| p.as_str()?.trim().parse().ok())
}

fn piece(d: &glyphs_reader::Plist) -> BTreeMap<String, f64> {
    d.get("piece")
        .and_then(|p| p.as_dict())
        .map(|m| {
            m.iter()
                .filter_map(|(k, v)| Some((k.to_string(), num(v)?)))
                .collect()
        })
        .unwrap_or_default()
}

/// A path or component from a Glyphs 3 `shapes` entry.
fn shape_v3(d: &glyphs_reader::Plist) -> Option<Shape> {
    if let Some(base) = d.get("ref").and_then(|r| r.as_str()) {
        let pair = |k: &str, dflt: (f64, f64)| {
            d.get(k)
                .and_then(|v| v.as_array())
                .and_then(|a| Some((num(a.first()?)?, num(a.get(1)?)?)))
                .unwrap_or(dflt)
        };
        let (x, y) = pair("pos", (0.0, 0.0));
        let (sx, sy) = pair("scale", (1.0, 1.0));
        let angle = d.get("angle").and_then(num).unwrap_or(0.0).to_radians();
        let (c, s) = (angle.cos(), angle.sin());
        return Some(Shape::Component {
            base: base.to_string(),
            transform: [sx * c, sx * s, -sy * s, sy * c, x, y],
            smart: piece(d),
            // `alignment = -1` is Glyphs' "Disable Automatic Alignment".
            align: d.get("alignment").and_then(num) != Some(-1.0),
            // The anchor it attaches to, such as `top_viet` (SMO-89).
            anchor: component_anchor(d),
            // Glyphs' "Lock Component" (SMO-62).
            locked: is_locked(d),
        });
    }
    let nodes = d.get("nodes")?.as_array()?;
    let nodes = nodes
        .iter()
        .filter_map(|n| {
            let a = n.as_array()?;
            let (x, y) = (num(a.first()?)?, num(a.get(1)?)?);
            let (kind, smooth) = match a.get(2)?.as_str()? {
                "l" => (NodeKind::Line, false),
                "ls" => (NodeKind::Line, true),
                "c" => (NodeKind::Curve, false),
                "cs" => (NodeKind::Curve, true),
                "q" => (NodeKind::QCurve, false),
                "qs" => (NodeKind::QCurve, true),
                _ => (NodeKind::OffCurve, false),
            };
            Some(Node {
                x,
                y,
                kind,
                smooth,
                g2: false,
            })
        })
        .collect();
    Some(Shape::Path(KPath {
        name: String::new(),
        locked: false,
        stroke: crate::glyphs_stroke::read(d),
        mask: false,
        closed: d.get("closed").and_then(|c| c.as_i64()).unwrap_or(1) != 0,
        nodes,
    }))
}

/// Paths and components of a Glyphs 2 layer (`paths`, then `components`).
fn shapes_v2(d: &glyphs_reader::Plist) -> Vec<Shape> {
    let mut out = Vec::new();
    for p in d.get("paths").and_then(|p| p.as_array()).unwrap_or(&[]) {
        let nodes = p
            .get("nodes")
            .and_then(|n| n.as_array())
            .unwrap_or(&[])
            .iter()
            .filter_map(|n| {
                let mut it = n.as_str()?.split_whitespace();
                let (x, y) = (it.next()?.parse().ok()?, it.next()?.parse().ok()?);
                let kind = match it.next()? {
                    "LINE" => NodeKind::Line,
                    "CURVE" => NodeKind::Curve,
                    "QCURVE" => NodeKind::QCurve,
                    _ => NodeKind::OffCurve,
                };
                Some(Node {
                    x,
                    y,
                    kind,
                    smooth: it.next() == Some("SMOOTH"),
                    g2: false,
                })
            })
            .collect();
        out.push(Shape::Path(KPath {
            name: String::new(),
            locked: false,
            stroke: crate::glyphs_stroke::read(p),
            mask: false,
            closed: p.get("closed").and_then(|c| c.as_i64()).unwrap_or(1) != 0,
            nodes,
        }));
    }
    for c in d
        .get("components")
        .and_then(|c| c.as_array())
        .unwrap_or(&[])
    {
        let Some(base) = c.get("name").and_then(|n| n.as_str()) else {
            continue;
        };
        let t: Vec<f64> = c
            .get("transform")
            .and_then(|t| t.as_str())
            .map(|s| {
                s.trim_matches(|ch| ch == '{' || ch == '}')
                    .split(',')
                    .filter_map(|v| v.trim().parse().ok())
                    .collect()
            })
            .unwrap_or_default();
        let transform = if t.len() == 6 {
            [t[0], t[1], t[2], t[3], t[4], t[5]]
        } else {
            kernest_core::IDENTITY
        };
        out.push(Shape::Component {
            base: base.to_string(),
            transform,
            smart: piece(c),
            align: c.get("alignment").and_then(num) != Some(-1.0),
            anchor: component_anchor(c),
            locked: is_locked(c),
        });
    }
    out
}

/// glyphs-reader turns smart components into outlines; Kernest keeps them smart, so
/// master layers that use a smart glyph are read again from the source.
fn restore_smart_components(
    font: &mut Font,
    dicts: &HashMap<String, glyphs_reader::Plist>,
    master_ids: &HashMap<String, String>,
) {
    let smart: std::collections::HashSet<String> = font
        .glyphs
        .iter()
        .filter(|g| g.is_smart())
        .map(|g| g.name.clone())
        .collect();
    for g in &mut font.glyphs {
        let Some(d) = dicts.get(&g.name) else {
            continue;
        };
        for ld in d.get("layers").and_then(|l| l.as_array()).unwrap_or(&[]) {
            let Some(id) = ld
                .get("layerId")
                .and_then(|i| i.as_str())
                .and_then(|i| master_ids.get(i))
            else {
                continue;
            };
            let shapes: Vec<Shape> = match ld.get("shapes").and_then(|s| s.as_array()) {
                Some(list) => list.iter().filter_map(shape_v3).collect(),
                None => shapes_v2(ld),
            };
            let uses_smart = shapes
                .iter()
                .any(|s| matches!(s, Shape::Component { base, .. } if smart.contains(base)));
            if !uses_smart {
                continue;
            }
            if let Some(l) = g.layer_mut(id) {
                l.shapes = shapes;
            }
        }
    }
}

/// Reads metrics keys straight from the source (glyphs-reader doesn't keep them).
fn read_metrics_keys(path: &Path) -> Result<HashMap<String, GlyphKeys>, String> {
    let parse = |p: &Path| -> Result<glyphs_reader::Plist, String> {
        let text = std::fs::read_to_string(p).map_err(|e| e.to_string())?;
        glyphs_reader::Plist::parse(&text).map_err(|e| format!("{}: {e}", p.display()))
    };
    let mut out = HashMap::new();
    if path.is_dir() {
        let dir = path.join("glyphs");
        if dir.is_dir() {
            for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())? {
                let p = entry.map_err(|e| e.to_string())?.path();
                if p.extension().is_some_and(|e| e == "glyph") {
                    if let Some((n, k)) = glyph_keys(&parse(&p)?) {
                        out.insert(n, k);
                    }
                }
            }
        }
    } else {
        let root = parse(path)?;
        for g in root.get("glyphs").and_then(|g| g.as_array()).unwrap_or(&[]) {
            if let Some((n, k)) = glyph_keys(g) {
                out.insert(n, k);
            }
        }
    }
    Ok(out)
}

/// Autohinting settings from the "TTFAutohint options" custom parameter (on the font,
/// or else on the first instance that has it), with warnings for options Kernest
/// doesn't keep.
fn read_hinting(path: &Path, warnings: &mut Vec<String>) -> Option<kernest_core::Hinting> {
    let file = if path.is_dir() {
        path.join("fontinfo.plist")
    } else {
        path.to_path_buf()
    };
    let root = glyphs_reader::Plist::parse(&std::fs::read_to_string(file).ok()?).ok()?;
    let option = |d: &glyphs_reader::Plist| -> Option<String> {
        d.get("customParameters")?.as_array()?.iter().find_map(|p| {
            (p.get("name")?.as_str()? == "TTFAutohint options")
                .then(|| p.get("value")?.as_str().map(str::to_string))?
        })
    };
    let text =
        option(&root).or_else(|| root.get("instances")?.as_array()?.iter().find_map(option))?;
    let (h, unsupported) = ttfautohint_options(&text);
    if !unsupported.is_empty() {
        warnings.push(format!(
            "TTFAutohint options: {} isn't supported and was left out.",
            unsupported.join(", ")
        ));
    }
    h
}

/// Splits a command line on spaces, keeping quoted values whole.
fn command_words(text: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut quoted = false;
    for c in text.chars() {
        match c {
            '"' => quoted = !quoted,
            c if c.is_whitespace() && !quoted => {
                if !cur.is_empty() {
                    words.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        words.push(cur);
    }
    words
}

/// ttfautohint's long option names as their short forms.
fn short_option(long: &str) -> Option<&'static str> {
    Some(match long {
        "--hinting-range-min" => "-l",
        "--hinting-range-max" => "-r",
        "--increase-x-height" => "-x",
        "--hinting-limit" => "-G",
        "--fallback-stem-width" => "-H",
        "--stem-width-mode" => "-a",
        "--default-script" => "-D",
        "--fallback-script" => "-f",
        "--x-height-snapping-exceptions" => "-X",
        "--strong-stem-width" => "-w",
        "--family-suffix" => "-F",
        "--reference" => "-R",
        "--reference-index" => "-Z",
        "--control-file" => "-m",
        "--composites" => "-c",
        "--windows-compatibility" => "-W",
        "--symbol" => "-s",
        "--adjust-subglyphs" | "--pre-hinting" => "-p",
        "--fallback-scaling" => "-S",
        "--ttfa-table" => "-t",
        "--no-info" => "-n",
        "--detailed-info" => "-I",
        "--ignore-restrictions" => "-i",
        "--dehint" => "-d",
        _ => return None,
    })
}

/// The settings in a ttfautohint command line (short or long options, values
/// separate, attached or after `=`), and the options Kernest can't keep. `None`
/// when no option was recognised.
pub fn ttfautohint_options(text: &str) -> (Option<kernest_core::Hinting>, Vec<String>) {
    // Options taking a value; the rest are switches.
    const VALUED: &[&str] = &[
        "-l", "-r", "-x", "-G", "-H", "-a", "-D", "-f", "-X", "-w", "-F", "-R", "-Z", "-m",
    ];
    let mut h = kernest_core::Hinting::default();
    let mut found = false;
    let mut unsupported: Vec<String> = Vec::new();
    let mut words = command_words(text).into_iter();
    while let Some(w) = words.next() {
        // The option as written, for the warning when Kernest can't keep it.
        let mut shown = w.clone();
        let (flag, mut value): (String, Option<String>) = if w.starts_with("--") {
            let (name, v) = match w.split_once('=') {
                Some((n, v)) => (n.to_string(), Some(v.to_string())),
                None => (w.clone(), None),
            };
            shown.clone_from(&name);
            match short_option(&name) {
                Some(short) => (short.to_string(), v),
                None => {
                    unsupported.push(name);
                    continue;
                }
            }
        } else if w.starts_with('-') && w.len() > 2 && VALUED.contains(&&w[..2]) {
            shown = w[..2].to_string();
            (w[..2].to_string(), Some(w[2..].to_string()))
        } else {
            (w.clone(), None)
        };
        if VALUED.contains(&flag.as_str()) && value.is_none() {
            value = words.next();
        }
        let v = value.unwrap_or_default();
        let v = v.trim();
        let int = |v: &str| v.parse::<u16>().ok();
        let known = match flag.as_str() {
            "-l" => int(v).map(|n| h.range_min = n).is_some(),
            "-r" => int(v).map(|n| h.range_max = n).is_some(),
            "-x" => int(v).map(|n| h.increase_x_height = n).is_some(),
            "-G" => int(v).map(|n| h.hinting_limit = Some(n)).is_some(),
            "-H" => int(v).map(|n| h.fallback_stem_width = Some(n)).is_some(),
            "-a" => {
                h.stem_width_mode = Some(v.to_string());
                true
            }
            // The old strong-stem-width letters: g, G and D pick strong stems for
            // grayscale, GDI and DirectWrite; the rest stay quantized.
            "-w" => {
                let m = |c: char| if v.contains(c) { 's' } else { 'q' };
                h.stem_width_mode = Some([m('g'), m('G'), m('D')].iter().collect());
                true
            }
            "-D" => {
                h.default_script = Some(v.to_string());
                true
            }
            "-f" => {
                h.fallback_script = Some(v.to_string());
                true
            }
            "-X" => {
                h.x_height_snapping_exceptions = Some(v.to_string());
                true
            }
            "-c" => {
                h.hint_composites = true;
                true
            }
            "-W" => {
                h.windows_compatibility = true;
                true
            }
            "-s" => {
                h.symbol = true;
                true
            }
            "-p" => {
                h.adjust_subglyphs = true;
                true
            }
            "-S" => {
                h.fallback_scaling = true;
                true
            }
            "-t" => {
                h.ttfa_table = true;
                true
            }
            "-n" => {
                h.no_info = true;
                true
            }
            // Kernest always writes the details and ignores fsType for its own fonts.
            "-I" | "-i" => true,
            _ => false,
        };
        if known {
            found = true;
        } else if flag.starts_with('-') {
            unsupported.push(shown);
        }
    }
    // Values that are ttfautohint's defaults are stored as unset.
    if h.fallback_script.as_deref() == Some("none") {
        h.fallback_script = None;
    }
    if h.default_script.as_deref() == Some("latn") {
        h.default_script = None;
    }
    if h.stem_width_mode.as_deref() == Some("qsq") {
        h.stem_width_mode = None;
    }
    if h.hinting_limit == Some(200) {
        h.hinting_limit = None;
    }
    if h.x_height_snapping_exceptions.as_deref() == Some("") {
        h.x_height_snapping_exceptions = None;
    }
    (found.then_some(h), unsupported)
}

/// The name of a metric beyond the standard ones: one with a name of its own, or a
/// standard type limited to some glyphs. Kernest's own "zone …" entries aren't.
fn named_metric(def: &glyphs_reader::Plist) -> Option<String> {
    let text = |key: &str| def.get(key).and_then(|v| v.as_str());
    match (text("name"), text("type"), text("filter")) {
        (Some(name), _, _) if !name.starts_with("zone ") => Some(name.to_string()),
        (None, Some(kind), Some(_)) => Some(kind.to_string()),
        _ => None,
    }
}

/// Alignment zones, stems and hinting settings read straight from the source
/// (glyphs-reader doesn't keep them). Masters are keyed by Glyphs master id.
struct SourceHinting {
    named_metrics: Vec<kernest_core::NamedMetric>,
    stem_filters: std::collections::BTreeMap<String, String>,
    masters: HashMap<String, (Vec<kernest_core::Zone>, Vec<kernest_core::Stem>)>,
    control_instructions: Option<String>,
    ps: Option<kernest_core::PsHinting>,
    gasp: Vec<kernest_core::GaspRange>,
    export_kern_table: bool,
}

fn read_source_hinting(path: &Path) -> Result<SourceHinting, String> {
    let file = if path.is_dir() {
        path.join("fontinfo.plist")
    } else {
        path.to_path_buf()
    };
    let text = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
    let root =
        glyphs_reader::Plist::parse(&text).map_err(|e| format!("{}: {e}", file.display()))?;
    let num = |p: Option<&glyphs_reader::Plist>| p.and_then(|p| p.as_f64());
    let v3 = root
        .get(".formatVersion")
        .or_else(|| root.get("formatVersion"))
        .and_then(|p| p.as_i64())
        .is_some_and(|v| v >= 3);
    let mut out = SourceHinting {
        masters: HashMap::new(),
        control_instructions: None,
        ps: None,
        gasp: Vec::new(),
        export_kern_table: false,
        named_metrics: Vec::new(),
        stem_filters: Default::default(),
    };
    let empty = Vec::new();
    let masters = root
        .get("fontMaster")
        .and_then(|m| m.as_array())
        .unwrap_or(&empty);
    if v3 {
        // Zones are overshoots on the font's metrics; stems are font-wide names
        // with per-master widths, both as parallel arrays.
        let metrics = root
            .get("metrics")
            .and_then(|m| m.as_array())
            .unwrap_or(&empty);
        let stems = root
            .get("stems")
            .and_then(|s| s.as_array())
            .unwrap_or(&empty);
        for m in masters {
            let Some(id) = m.get("id").and_then(|i| i.as_str()) else {
                continue;
            };
            let mut zones = Vec::new();
            if let Some(values) = m.get("metricValues").and_then(|v| v.as_array()) {
                for (metric, value) in metrics.iter().zip(values) {
                    let kind = metric.get("type").and_then(|t| t.as_str()).unwrap_or("");
                    if kind == "italic angle" {
                        continue;
                    }
                    let over = num(value.get("over")).unwrap_or(0.0);
                    if over != 0.0 {
                        zones.push(kernest_core::Zone {
                            position: num(value.get("pos")).unwrap_or(0.0),
                            size: over,
                        });
                    }
                }
            }
            let mut stem_list = Vec::new();
            if let Some(values) = m.get("stemValues").and_then(|v| v.as_array()) {
                for (i, (def, value)) in stems.iter().zip(values).enumerate() {
                    let Some(width) = num(Some(value)) else {
                        continue;
                    };
                    if width <= 0.0 {
                        continue;
                    }
                    let horizontal = def.get("horizontal").and_then(|h| h.as_i64()) == Some(1);
                    let name = def
                        .get("name")
                        .and_then(|n| n.as_str())
                        .map(str::to_string)
                        .unwrap_or_else(|| format!("{}{i}", if horizontal { "h" } else { "v" }));
                    stem_list.push(kernest_core::Stem {
                        name,
                        horizontal,
                        value: width,
                    });
                }
            }
            if let Some(values) = m.get("metricValues").and_then(|v| v.as_array()) {
                let mut at = 0;
                for (metric, value) in metrics.iter().zip(values) {
                    let Some(name) = named_metric(metric) else {
                        continue;
                    };
                    if out.named_metrics.len() == at {
                        out.named_metrics.push(kernest_core::NamedMetric {
                            name,
                            filter: metric
                                .get("filter")
                                .and_then(|f| f.as_str())
                                .unwrap_or_default()
                                .to_string(),
                            values: Default::default(),
                        });
                    }
                    out.named_metrics[at].values.insert(
                        id.to_string(),
                        kernest_core::Zone {
                            position: num(value.get("pos")).unwrap_or(0.0),
                            size: num(value.get("over")).unwrap_or(0.0),
                        },
                    );
                    at += 1;
                }
            }
            out.masters.insert(id.to_string(), (zones, stem_list));
        }
        for def in stems {
            if let (Some(name), Some(filter)) = (
                def.get("name").and_then(|n| n.as_str()),
                def.get("filter").and_then(|f| f.as_str()),
            ) {
                out.stem_filters
                    .insert(name.to_string(), filter.to_string());
            }
        }
    } else {
        for m in masters {
            let Some(id) = m.get("id").and_then(|i| i.as_str()) else {
                continue;
            };
            let mut zones = Vec::new();
            for z in m
                .get("alignmentZones")
                .and_then(|z| z.as_array())
                .unwrap_or(&empty)
            {
                let Some(s) = z.as_str() else { continue };
                let s = s.trim_matches(['{', '}', ' ']);
                let Some((p, o)) = s.split_once(',') else {
                    continue;
                };
                if let (Ok(position), Ok(size)) = (p.trim().parse(), o.trim().parse()) {
                    if size != 0.0 {
                        zones.push(kernest_core::Zone { position, size });
                    }
                }
            }
            let mut stem_list = Vec::new();
            for (key, horizontal) in [("horizontalStems", true), ("verticalStems", false)] {
                for (i, v) in m
                    .get(key)
                    .and_then(|s| s.as_array())
                    .unwrap_or(&empty)
                    .iter()
                    .enumerate()
                {
                    if let Some(value) = num(Some(v)) {
                        if value > 0.0 {
                            stem_list.push(kernest_core::Stem {
                                name: format!("{}{i}", if horizontal { "h" } else { "v" }),
                                horizontal,
                                value,
                            });
                        }
                    }
                }
            }
            out.masters.insert(id.to_string(), (zones, stem_list));
        }
    }
    // Font-level custom parameters: control instructions and the blue controls.
    // Values arrive as text or numbers depending on the parameter.
    let param = |name: &str| -> Option<String> {
        root.get("customParameters")?
            .as_array()?
            .iter()
            .find_map(|p| {
                if p.get("name")?.as_str()? != name {
                    return None;
                }
                let v = p.get("value")?;
                v.as_str()
                    .map(str::to_string)
                    .or_else(|| v.as_f64().map(|n| n.to_string()))
            })
    };
    out.control_instructions = param("TTFAutohint control instructions");
    out.export_kern_table =
        param("Export kern Table").is_some_and(|v| !matches!(v.trim(), "0" | "false" | "NO"));
    let mut ps = kernest_core::PsHinting::default();
    let mut any = false;
    for (name, slot) in [
        ("BlueScale", &mut ps.blue_scale),
        ("BlueShift", &mut ps.blue_shift),
        ("BlueFuzz", &mut ps.blue_fuzz),
    ] {
        if let Some(v) = param(name).and_then(|s| s.trim().parse::<f64>().ok()) {
            *slot = v;
            any = true;
        }
    }
    // Number lists: FamilyBlues, FamilyOtherBlues and stem snaps (either spelling).
    let list = |names: &[&str]| -> Option<Vec<f64>> {
        root.get("customParameters")?
            .as_array()?
            .iter()
            .find(|p| {
                p.get("name")
                    .and_then(|n| n.as_str())
                    .is_some_and(|n| names.contains(&n))
            })?
            .get("value")?
            .as_array()
            .map(|a| a.iter().filter_map(|v| v.as_f64()).collect())
    };
    for (names, slot) in [
        (&["familyBlues", "Family Blues"][..], &mut ps.family_blues),
        (
            &["familyOtherBlues", "Family Other Blues"][..],
            &mut ps.family_other_blues,
        ),
        (&["stemSnapH", "Stem Snap H"][..], &mut ps.stem_snap_h),
        (&["stemSnapV", "Stem Snap V"][..], &mut ps.stem_snap_v),
    ] {
        if let Some(v) = list(names).filter(|v| !v.is_empty()) {
            *slot = v;
            any = true;
        }
    }
    out.ps = any.then_some(ps);
    // "gasp Table": a dictionary of maximum size → flags.
    if let Some(dict) = root
        .get("customParameters")
        .and_then(|p| p.as_array())
        .unwrap_or(&[])
        .iter()
        .find(|p| {
            matches!(
                p.get("name").and_then(|n| n.as_str()),
                Some("gasp Table" | "GASP Table")
            )
        })
        .and_then(|p| p.get("value")?.as_dict())
    {
        let mut gasp: Vec<kernest_core::GaspRange> = dict
            .iter()
            .filter_map(|(k, v)| {
                Some(kernest_core::GaspRange {
                    max_ppem: k.trim().parse().ok()?,
                    flags: v
                        .as_i64()
                        .or_else(|| v.as_str()?.trim().parse().ok())
                        .and_then(|f| u16::try_from(f).ok())?,
                })
            })
            .collect();
        gasp.sort_by_key(|r| r.max_ppem);
        out.gasp = gasp;
    }
    Ok(out)
}

/// Puts metrics keys on the imported layers: glyph-wide keys on every layer, layer keys
/// on that master's layer. Keys Kernest can't read are left out and counted.
fn apply_metrics_keys(
    font: &mut Font,
    keys: &HashMap<String, GlyphKeys>,
    master_ids: &HashMap<String, String>,
    warnings: &mut Vec<String>,
) {
    let mut skipped = Vec::new();
    for g in &mut font.glyphs {
        let Some(k) = keys.get(&g.name) else { continue };
        let ok = |s: &Option<String>, skipped: &mut Vec<String>| match s {
            Some(v) if kernest_core::metricskeys::validate(v).is_ok() => Some(v.clone()),
            Some(v) => {
                skipped.push(format!("{} {v}", g.name));
                None
            }
            None => None,
        };
        let glyph_wide: Vec<Option<String>> = k.glyph.iter().map(|s| ok(s, &mut skipped)).collect();
        let per_layer: Vec<(String, Vec<Option<String>>)> = k
            .layers
            .iter()
            .filter_map(|(id, ks)| {
                let m = master_ids.get(id)?.clone();
                Some((m, ks.iter().map(|s| ok(s, &mut skipped)).collect()))
            })
            .collect();
        for l in &mut g.layers {
            let own = per_layer
                .iter()
                // A colour layer has its master's: none of its own are read.
                .find(|(m, _)| (l.is_master() || l.color.is_some()) && *m == l.master_id)
                .map(|(_, ks)| ks.clone());
            let pick = |i: usize| {
                own.as_ref()
                    .and_then(|o| o[i].clone())
                    .or_else(|| glyph_wide[i].clone())
            };
            l.metrics_keys.left = pick(0);
            l.metrics_keys.right = pick(1);
            l.metrics_keys.width = pick(2);
        }
    }
    if !skipped.is_empty() {
        warnings.push(format!(
            "{} metrics key{} couldn't be read and {} left out: {}",
            skipped.len(),
            plural(skipped.len()),
            if skipped.len() == 1 { "was" } else { "were" },
            crate::list(&skipped)
        ));
    }
}

fn layer(id: &str, l: &glyphs_reader::Layer) -> Layer {
    let mut out = Layer::new(id, l.width.0);
    out.vert_width = l.vert_width.map(|v| v.0);
    out.vert_origin = l.vert_origin.map(|v| v.0);
    for s in &l.shapes {
        match s {
            GShape::Path(p) => {
                let nodes = p
                    .nodes
                    .iter()
                    .map(|n| {
                        let (kind, smooth) = match n.node_type {
                            NodeType::Line => (NodeKind::Line, false),
                            NodeType::LineSmooth => (NodeKind::Line, true),
                            NodeType::Curve => (NodeKind::Curve, false),
                            NodeType::CurveSmooth => (NodeKind::Curve, true),
                            NodeType::QCurve => (NodeKind::QCurve, false),
                            NodeType::QCurveSmooth => (NodeKind::QCurve, true),
                            NodeType::OffCurve => (NodeKind::OffCurve, false),
                        };
                        Node {
                            x: n.pt.x,
                            y: n.pt.y,
                            kind,
                            smooth,
                            g2: false,
                        }
                    })
                    .collect();
                out.shapes.push(Shape::Path(KPath {
                    name: String::new(),
                    locked: false,
                    stroke: None,
                    mask: false,
                    closed: p.closed,
                    nodes,
                }));
            }
            GShape::Component(c) => out.shapes.push(Shape::component(
                c.name.to_string(),
                c.transform.as_coeffs(),
            )),
        }
    }
    for a in &l.anchors {
        out.anchors.push(Anchor {
            name: a.name.to_string(),
            x: a.pos.x,
            y: a.pos.y,
        });
    }
    out
}
