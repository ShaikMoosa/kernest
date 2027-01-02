//! Master compatibility and interpolating glyph layers at any design-space location.

use std::collections::BTreeMap;

use crate::color::{ColorInfo, Paint};
use crate::designspace::{design_bounds, normalize, normalize_unclamped, Location, VariationModel};
use crate::model::{
    in_bracket, AxisRange, Font, KernDirection, KernPair, Layer, Master, Metrics, NodeKind, Shape,
};
use crate::structure::{companion_layers, push_layers};

/// The master at the default location of every axis, or the first master.
pub fn default_master(font: &Font) -> &Master {
    font.masters
        .iter()
        .find(|m| normalize(font, &m.location).is_empty())
        .unwrap_or(&font.masters[0])
}

fn describe(shape: &Shape) -> String {
    match shape {
        Shape::Path(p) => format!(
            "{} {}path with {} points",
            if p.closed { "closed" } else { "open" },
            if p.stroke.is_some() { "stroked " } else { "" },
            p.nodes.len()
        ),
        Shape::Component { base, .. } => format!("component \"{base}\""),
    }
}

/// Whether two paths are stroked alike, so they expand to the same outline structure:
/// both or neither stroked, with the same joins, caps, fill, pen points and smooth
/// nodes. Widths and position may differ; they interpolate.
fn same_stroke_shape(a: &crate::model::Path, b: &crate::model::Path) -> bool {
    match (&a.stroke, &b.stroke) {
        (None, None) => true,
        (Some(x), Some(y)) => {
            x.join == y.join
                && x.start_cap == y.start_cap
                && x.end_cap == y.end_cap
                && x.fill == y.fill
                && x.widths.keys().eq(y.widths.keys())
                && x.points
                    .iter()
                    .map(|q| q.place())
                    .eq(y.points.iter().map(|q| q.place()))
                && x.shaped() == y.shaped()
                && a.nodes
                    .iter()
                    .zip(&b.nodes)
                    .all(|(m, n)| m.smooth == n.smooth)
        }
        _ => false,
    }
}

/// Why `layer` can't be interpolated with `reference` (empty when compatible).
pub(crate) fn compare(name: &str, reference: &Layer, ref_name: &str, layer: &Layer) -> Vec<String> {
    let mut issues = Vec::new();
    if layer.shapes.len() != reference.shapes.len() {
        issues.push(format!(
            "{name}: {} shapes, {ref_name} has {}",
            layer.shapes.len(),
            reference.shapes.len()
        ));
        return issues;
    }
    for (i, (a, b)) in reference.shapes.iter().zip(&layer.shapes).enumerate() {
        let ok = match (a, b) {
            (Shape::Path(pa), Shape::Path(pb)) => {
                pa.closed == pb.closed
                    && pa.nodes.len() == pb.nodes.len()
                    && pa.nodes.iter().zip(&pb.nodes).all(|(x, y)| {
                        (x.kind == NodeKind::OffCurve) == (y.kind == NodeKind::OffCurve)
                    })
                    && same_stroke_shape(pa, pb)
                    && pa.mask == pb.mask
            }
            (
                Shape::Component {
                    base: ba,
                    smart: sa,
                    ..
                },
                Shape::Component {
                    base: bb,
                    smart: sb,
                    ..
                },
            ) => ba == bb && sa.keys().eq(sb.keys()),
            _ => false,
        };
        if !ok {
            issues.push(format!(
                "{name}: shape {} is a {}, {ref_name} has a {}",
                i + 1,
                describe(b),
                describe(a)
            ));
        }
    }
    if anchor_names(layer) != anchor_names(reference) {
        issues.push(format!("{name}: anchors differ from {ref_name}"));
    }
    // Corner, cap and segment components must sit at the same places.
    type PartPlace = (
        crate::parts::PartKind,
        String,
        usize,
        usize,
        Option<[usize; 2]>,
    );
    let parts = |l: &Layer| -> Vec<PartPlace> {
        let mut v: Vec<_> = l
            .parts
            .iter()
            .map(|p| (p.kind, p.glyph.clone(), p.path, p.node, p.crossing))
            .collect();
        v.sort_by(|a, b| (a.2, a.3, &a.1).cmp(&(b.2, b.3, &b.1)));
        v
    };
    if parts(layer) != parts(reference) {
        issues.push(format!(
            "{name}: corner, cap or segment components differ from {ref_name}"
        ));
    }
    issues
}

/// Reasons a glyph can't be interpolated (empty when compatible): every master layer
/// and brace layer is compared with the default master's layer, and the bracket
/// layers of each alternate (with the master layers they fall back to) with each other.
pub fn check_glyph(font: &Font, glyph: &str) -> Vec<String> {
    match font.glyph(glyph) {
        Some(g) => check(font, g),
        None => vec![format!("no glyph named \"{glyph}\"")],
    }
}

/// [`check_glyph`] for a glyph that need not be the font's own copy.
pub(crate) fn check(font: &Font, g: &crate::model::Glyph) -> Vec<String> {
    let def = default_master(font);
    let Some(reference) = g.layer(&def.id) else {
        return vec![format!("no layer for {}", def.name)];
    };
    let mut issues = Vec::new();
    for m in font.masters.iter().filter(|m| m.id != def.id) {
        match g.layer(&m.id) {
            Some(layer) => issues.extend(compare(&m.name, reference, &def.name, layer)),
            None => issues.push(format!("{}: layer is missing", m.name)),
        }
    }
    for l in g.brace_layers() {
        let name = l.label().unwrap_or_default();
        issues.extend(compare(&name, reference, &def.name, l));
    }
    // Smart poles must match their master's layer point for point.
    for l in g.smart_layers() {
        if let (Some(m), Some(master)) = (font.master(&l.master_id), g.layer(&l.master_id)) {
            let name = format!("{} {}", m.name, l.label().unwrap_or_default());
            issues.extend(compare(&name, master, &m.name, l));
        }
    }
    // Colour layers: the same number in every master, each matching its counterpart.
    let def_colors: Vec<&Layer> = g.color_layers(&def.id).collect();
    for m in font.masters.iter().filter(|m| m.id != def.id) {
        let colors: Vec<&Layer> = g.color_layers(&m.id).collect();
        if colors.len() != def_colors.len() {
            issues.push(format!(
                "{}: {} colour layers, {} has {}",
                m.name,
                colors.len(),
                def.name,
                def_colors.len()
            ));
            continue;
        }
        for (i, (a, b)) in def_colors.iter().zip(&colors).enumerate() {
            issues.extend(compare(
                &format!("{} · colour layer {}", m.name, i + 1),
                a,
                &format!("{} · colour layer {}", def.name, i + 1),
                b,
            ));
        }
    }
    for ranges in g.bracket_groups() {
        let alt = |m: &Master| {
            g.bracket_layers()
                .find(|l| l.master_id == m.id && l.bracket == ranges)
                .or_else(|| g.layer(&m.id))
        };
        let Some(alt_ref) = alt(def) else { continue };
        let label = format!(
            "alternate [{}]",
            ranges
                .iter()
                .map(|r| r.to_string())
                .collect::<Vec<_>>()
                .join(", ")
        );
        for m in font.masters.iter().filter(|m| m.id != def.id) {
            if let Some(l) = alt(m) {
                issues.extend(compare(
                    &format!("{} {label}", m.name),
                    alt_ref,
                    &format!("{} {label}", def.name),
                    l,
                ));
            }
        }
    }
    issues
}

fn anchor_names(l: &Layer) -> Vec<&str> {
    let mut n: Vec<&str> = l.anchors.iter().map(|a| a.name.as_str()).collect();
    n.sort_unstable();
    n
}

/// The numbers that interpolate: width, every point, component transforms, anchors (by name).
pub(crate) fn values(layer: &Layer) -> Vec<f64> {
    let mut v = vec![layer.width];
    for s in &layer.shapes {
        match s {
            Shape::Path(p) => {
                p.nodes.iter().for_each(|n| v.extend([n.x, n.y]));
                if let Some(s) = &p.stroke {
                    // What a layer leaves to the stroke interpolates as the stroke's.
                    v.extend([s.width, s.position, s.height.unwrap_or(s.width)]);
                    v.extend(s.widths.values());
                    for q in &s.points {
                        let width = q.width.unwrap_or(s.width);
                        v.extend([
                            q.at,
                            width,
                            q.height.or(s.height).unwrap_or(width),
                            q.angle.unwrap_or(0.0),
                            q.position.unwrap_or(s.position),
                            q.progression_in.unwrap_or(0.0),
                            q.progression_out.unwrap_or(0.0),
                        ]);
                    }
                }
            }
            Shape::Component {
                transform, smart, ..
            } => {
                v.extend(transform.iter());
                v.extend(smart.values());
            }
        }
    }
    let mut anchors: Vec<_> = layer.anchors.iter().collect();
    anchors.sort_by(|a, b| a.name.cmp(&b.name));
    anchors.iter().for_each(|a| v.extend([a.x, a.y]));
    v
}

/// Writes interpolated numbers back into a copy of the template layer.
pub(crate) fn rebuild(template: &Layer, vals: &[f64]) -> Layer {
    let mut out = template.clone();
    let mut it = vals.iter().copied();
    let mut next = || it.next().unwrap_or(0.0);
    out.width = next();
    for s in &mut out.shapes {
        match s {
            Shape::Path(p) => {
                p.nodes.iter_mut().for_each(|n| {
                    n.x = next();
                    n.y = next();
                });
                if let Some(s) = &mut p.stroke {
                    s.width = next();
                    s.position = next();
                    // A setting the template leaves out stays out while it still
                    // matches what it falls back on.
                    let set = |own: &mut Option<f64>, value: f64, fallback: f64| {
                        if own.is_some() || (value - fallback).abs() > 1e-9 {
                            *own = Some(value);
                        }
                    };
                    let height = next();
                    set(&mut s.height, height, s.width);
                    s.widths.values_mut().for_each(|w| *w = next());
                    let (width, tall, position) = (s.width, s.height, s.position);
                    for q in &mut s.points {
                        q.at = next();
                        set(&mut q.width, next(), width);
                        let w = q.width.unwrap_or(width);
                        set(&mut q.height, next(), tall.unwrap_or(w));
                        set(&mut q.angle, next(), 0.0);
                        set(&mut q.position, next(), position);
                        set(&mut q.progression_in, next(), 0.0);
                        set(&mut q.progression_out, next(), 0.0);
                    }
                }
            }
            Shape::Component {
                transform, smart, ..
            } => {
                transform.iter_mut().for_each(|t| *t = next());
                smart.values_mut().for_each(|v| *v = next());
            }
        }
    }
    let mut order: Vec<usize> = (0..out.anchors.len()).collect();
    order.sort_by(|&a, &b| out.anchors[a].name.cmp(&out.anchors[b].name));
    for i in order {
        out.anchors[i].x = next();
        out.anchors[i].y = next();
    }
    out
}

/// Interpolates layers for one design-space location.
pub struct Interpolator {
    model: Option<VariationModel>,
    /// Normalized location.
    location: Location,
    /// Location in design units, for bracket ranges.
    design: Location,
    default_id: String,
    master_ids: Vec<String>,
    master_locs: Vec<Location>,
    axis_order: Vec<String>,
}

impl Interpolator {
    /// Prepares interpolation at `location` (design-space units, keyed by axis tag).
    pub fn new(font: &Font, location: &Location) -> Result<Self, String> {
        let default_id = default_master(font).id.clone();
        let master_ids: Vec<String> = font.masters.iter().map(|m| m.id.clone()).collect();
        let master_locs: Vec<Location> = font
            .masters
            .iter()
            .map(|m| normalize(font, &m.location))
            .collect();
        let axis_order: Vec<String> = font.axes.iter().map(|a| a.tag.clone()).collect();
        let model = if font.masters.len() > 1 {
            Some(VariationModel::new(&master_locs, &axis_order)?)
        } else {
            None
        };
        Ok(Self {
            model,
            location: normalize_unclamped(font, location),
            design: location.clone(),
            default_id,
            master_ids,
            master_locs,
            axis_order,
        })
    }

    /// Interpolates arbitrary per-master numbers (in master order), e.g. kerning values.
    pub fn values(&self, per_master: &[Vec<f64>]) -> Vec<f64> {
        match &self.model {
            Some(m) => m.extrapolate(per_master, &self.location),
            None => per_master.first().cloned().unwrap_or_default(),
        }
    }

    /// The glyph's layer at this location, using its bracket (alternate) layers where
    /// their ranges apply and its brace (intermediate) layers as extra sources. Fails if
    /// the layers involved are incompatible. The result is a plain layer whose
    /// `master_id` is the default master's.
    pub fn layer(&self, font: &Font, glyph: &str) -> Result<Layer, String> {
        let g = font
            .glyph(glyph)
            .ok_or_else(|| format!("no glyph named \"{glyph}\""))?;
        let alternate = g
            .bracket_groups()
            .into_iter()
            .find(|r| in_bracket(font, r, &self.design));
        self.layer_design(font, glyph, alternate.as_deref())
    }

    /// The glyph's layer at this location in one particular design: the normal one
    /// (`None`, ignoring bracket layers) or the alternate with these ranges. Variable
    /// fonts need both everywhere, as separate glyphs.
    pub fn layer_design(
        &self,
        font: &Font,
        glyph: &str,
        alternate: Option<&[AxisRange]>,
    ) -> Result<Layer, String> {
        let g = font
            .glyph(glyph)
            .ok_or_else(|| format!("no glyph named \"{glyph}\""))?;
        // (normalized location, layer) for every source of this glyph.
        let mut sources: Vec<(Location, &Layer)> = Vec::new();
        for (id, loc) in self.master_ids.iter().zip(&self.master_locs) {
            let layer = alternate
                .and_then(|r| {
                    g.bracket_layers()
                        .find(|l| &l.master_id == id && l.bracket.as_slice() == r)
                })
                .or_else(|| g.layer(id))
                .ok_or_else(|| format!("\"{glyph}\" is missing a layer"))?;
            sources.push((loc.clone(), layer));
        }
        if alternate.is_none() {
            for l in g.brace_layers() {
                let loc = l.location.as_ref().expect("brace layers have a location");
                sources.push((normalize(font, loc), l));
            }
        }
        self.blend(glyph, &sources)
    }

    /// The layers that come with the glyph's master layer at this location: its
    /// colour layers, alternates and smart poles, each interpolated from its
    /// counterparts in the other masters.
    fn companions(&self, font: &Font, glyph: &str) -> Result<Vec<Layer>, String> {
        let g = font
            .glyph(glyph)
            .ok_or_else(|| format!("no glyph named \"{glyph}\""))?;
        let mut out = self.color_layers(font, glyph)?;
        for ranges in g.bracket_groups() {
            let mut layer = self.layer_design(font, glyph, Some(&ranges))?;
            layer.bracket = ranges;
            out.push(layer);
        }
        let mut poles: Vec<&BTreeMap<String, f64>> = Vec::new();
        for pole in g.smart_layers().filter_map(|l| l.smart.as_ref()) {
            if !poles.contains(&pole) {
                poles.push(pole);
            }
        }
        for pole in poles {
            // A master without this pole gives what its own poles make of it.
            let layers = self
                .master_ids
                .iter()
                .map(|id| {
                    g.smart_layers()
                        .find(|l| &l.master_id == id && l.smart.as_ref() == Some(pole))
                        .cloned()
                        .or_else(|| crate::smart::instance(font, glyph, id, pole))
                        .ok_or_else(|| format!("\"{glyph}\" is missing a layer"))
                })
                .collect::<Result<Vec<_>, String>>()?;
            let sources: Vec<(Location, &Layer)> =
                self.master_locs.iter().cloned().zip(&layers).collect();
            let mut layer = self.blend(glyph, &sources)?;
            layer.smart = Some(pole.clone());
            out.push(layer);
        }
        Ok(out)
    }

    /// The glyph's colour layers at this location, bottom to top, each interpolated
    /// (drawing, stroke width and gradient) from the same position in every master.
    /// They come out as [`Interpolator::layer`]'s do: under the default master, without ids.
    pub fn color_layers(&self, font: &Font, glyph: &str) -> Result<Vec<Layer>, String> {
        let g = font
            .glyph(glyph)
            .ok_or_else(|| format!("no glyph named \"{glyph}\""))?;
        let count = g.color_layers(&self.default_id).count();
        (0..count)
            .map(|i| {
                let sources = self
                    .master_ids
                    .iter()
                    .zip(&self.master_locs)
                    .map(|(id, loc)| {
                        let layer = g.color_layers(id).nth(i).ok_or_else(|| {
                            format!("\"{glyph}\" is missing colour layer {}", i + 1)
                        })?;
                        Ok((loc.clone(), layer))
                    })
                    .collect::<Result<Vec<_>, String>>()?;
                let mut out = self.blend(glyph, &sources)?;
                let infos: Vec<&ColorInfo> = sources
                    .iter()
                    .filter_map(|(_, l)| l.color.as_ref())
                    .collect();
                if let Some(color) = &mut out.color {
                    self.blend_color(color, &infos);
                }
                Ok(out)
            })
            .collect()
    }

    /// Interpolates the numbers of a colour layer's stroke and paint into `out`. A
    /// paint that isn't built the same way in every master is left as it is.
    fn blend_color(&self, out: &mut ColorInfo, masters: &[&ColorInfo]) {
        if let Some(stroke) = &mut out.stroke {
            let widths: Vec<Vec<f64>> = masters
                .iter()
                .map(|c| vec![c.stroke.map_or(stroke.width, |s| s.width)])
                .collect();
            stroke.width = self.values(&widths)[0].clamp(0.01, 10_000.0);
        }
        let numbers: Vec<Vec<f64>> = masters.iter().map(|c| paint_values(&c.paint)).collect();
        let same = masters
            .iter()
            .all(|c| std::mem::discriminant(&c.paint) == std::mem::discriminant(&out.paint))
            && numbers.windows(2).all(|w| w[0].len() == w[1].len());
        if same {
            let template = out.paint.clone();
            set_paint_values(&mut out.paint, &self.values(&numbers));
            keep_paint_valid(&mut out.paint, &template);
        }
    }

    /// One layer from `sources`: each master's (in master order), then any extra ones.
    fn blend(&self, glyph: &str, sources: &[(Location, &Layer)]) -> Result<Layer, String> {
        let default_index = self
            .master_ids
            .iter()
            .position(|id| *id == self.default_id)
            .unwrap_or(0);
        let template = sources[default_index].1;
        let plain = |l: &Layer| {
            let mut out = l.clone();
            out.master_id = self.default_id.clone();
            out.id = None;
            out.location = None;
            out.bracket.clear();
            out
        };
        if sources.len() == 1 {
            return Ok(plain(template));
        }
        let issues: Vec<String> = sources
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != default_index)
            .flat_map(|(_, (_, l))| {
                let name = l.label().unwrap_or_else(|| "a master".into());
                compare(&name, template, "the default master", l)
            })
            .collect();
        if !issues.is_empty() {
            return Err(format!(
                "\"{glyph}\" can't be interpolated: {}",
                issues.join("; ")
            ));
        }
        let per_source: Vec<Vec<f64>> = sources.iter().map(|(_, l)| values(l)).collect();
        let vals = if sources.len() == self.master_ids.len() {
            match &self.model {
                Some(m) => m.extrapolate(&per_source, &self.location),
                None => per_source[0].clone(),
            }
        } else {
            let locs: Vec<Location> = sources.iter().map(|(l, _)| l.clone()).collect();
            VariationModel::new(&locs, &self.axis_order)
                .map_err(|e| format!("\"{glyph}\": {e}"))?
                .extrapolate(&per_source, &self.location)
        };
        Ok(plain(&rebuild(template, &vals)))
    }
}

/// A paint's numbers that can differ between masters, in [`set_paint_values`]' order.
fn paint_values(paint: &Paint) -> Vec<f64> {
    let mut v = Vec::new();
    let mut p = paint.clone();
    for_paint_values(&mut p, |x| v.push(*x));
    v
}

fn set_paint_values(paint: &mut Paint, values: &[f64]) {
    let mut values = values.iter();
    for_paint_values(paint, |x| {
        *x = *values.next().expect("one value per number")
    });
}

fn for_paint_values(paint: &mut Paint, mut f: impl FnMut(&mut f64)) {
    let stops = match paint {
        Paint::Solid { alpha, .. } => return f(alpha),
        Paint::Linear { start, end, stops } => {
            start.iter_mut().chain(end).for_each(&mut f);
            stops
        }
        Paint::Radial {
            center,
            radius,
            focus,
            stops,
        } => {
            center.iter_mut().for_each(&mut f);
            f(radius);
            focus.iter_mut().flatten().for_each(&mut f);
            stops
        }
    };
    for s in stops {
        f(&mut s.offset);
        f(&mut s.alpha);
    }
}

/// Brings an extrapolated paint back within what a paint allows: opacities and stop
/// positions from 0 to 1, a radius above 0, a gradient line with two different ends.
fn keep_paint_valid(paint: &mut Paint, template: &Paint) {
    let stops = match paint {
        Paint::Solid { alpha, .. } => return *alpha = alpha.clamp(0.0, 1.0),
        Paint::Linear { start, end, stops } => {
            if let (
                true,
                Paint::Linear {
                    start: s, end: e, ..
                },
            ) = (start == end, template)
            {
                (*start, *end) = (*s, *e);
            }
            stops
        }
        Paint::Radial { radius, stops, .. } => {
            *radius = radius.max(0.01);
            stops
        }
    };
    for s in stops {
        s.offset = s.offset.clamp(0.0, 1.0);
        s.alpha = s.alpha.clamp(0.0, 1.0);
    }
}

/// Widens the axes to take in `location`, so a master made at an extrapolated
/// place is inside them. A mapped axis can't be widened without a new mapping point.
fn widen_axes(font: &mut Font, location: &Location) -> Result<(), String> {
    for a in &mut font.axes {
        let (min, _, max) = design_bounds(a);
        let Some(&v) = location.get(&a.tag) else {
            continue;
        };
        if v >= min && v <= max {
            continue;
        }
        if !a.map.is_empty() {
            return Err(format!(
                "{v} is outside the \"{}\" axis; add an axis mapping point for it first.",
                a.name
            ));
        }
        a.min = a.min.min(v);
        a.max = a.max.max(v);
    }
    Ok(())
}

/// Adds a master interpolated at `location` (design units): its metrics, a layer for
/// every glyph (with its colour layers, alternates and smart poles) and its kerning. Cutting a variable font to a range that excludes the
/// old default needs a master at the new default; this builds one.
pub fn add_master_at(font: &Font, location: &Location, name: &str) -> Result<Font, String> {
    let it = Interpolator::new(font, location)?;
    let mut f = font.clone();
    widen_axes(&mut f, location)?;
    let id = (1..)
        .map(|n| format!("m{n:02}"))
        .find(|id| f.master(id).is_none())
        .expect("ids are unbounded");
    let per = |get: fn(&Metrics) -> f64| {
        let v: Vec<Vec<f64>> = font.masters.iter().map(|m| vec![get(&m.metrics)]).collect();
        it.values(&v)[0]
    };
    let metrics = Metrics {
        ascender: per(|m| m.ascender),
        cap_height: per(|m| m.cap_height),
        x_height: per(|m| m.x_height),
        descender: per(|m| m.descender),
        italic_angle: per(|m| m.italic_angle),
    };
    for g in &mut f.glyphs {
        // The normal design, also inside an alternate's ranges: the alternate is one
        // of the companion layers.
        let mut layer = it.layer_design(font, &g.name, None)?;
        layer.master_id = id.clone();
        let mut extra = it.companions(font, &g.name)?;
        // Colour layers share the glyph's width, which intermediate layers may change.
        for l in extra.iter_mut().filter(|l| l.color.is_some()) {
            l.width = layer.width;
        }
        g.layers.push(layer);
        push_layers(g, extra, &id);
    }
    // Kerning, in each direction: every pair any master carries, interpolated across
    // the masters (a master without the pair contributes 0).
    for direction in KernDirection::ALL {
        let table = font.kerning_in(direction);
        let mut pairs: Vec<(String, String)> = Vec::new();
        for k in table.values() {
            for p in k {
                let key = (p.left.clone(), p.right.clone());
                if !pairs.contains(&key) {
                    pairs.push(key);
                }
            }
        }
        let mut kern = Vec::new();
        for (left, right) in pairs {
            let v: Vec<Vec<f64>> = font
                .masters
                .iter()
                .map(|m| {
                    let val = table
                        .get(&m.id)
                        .and_then(|k| k.iter().find(|p| p.left == left && p.right == right))
                        .map_or(0.0, |p| p.value);
                    vec![val]
                })
                .collect();
            let value = it.values(&v)[0];
            if value != 0.0 {
                kern.push(KernPair { left, right, value });
            }
        }
        // Left-to-right always gets an entry, even an empty one.
        if !kern.is_empty() || direction == KernDirection::Ltr {
            f.kerning_in_mut(direction).insert(id.clone(), kern);
        }
    }
    let dflt = default_master(font);
    if let Some(palettes) = font.master_palettes.get(&dflt.id) {
        f.master_palettes.insert(id.clone(), palettes.clone());
    }
    f.masters.push(Master {
        linked: None,
        id,
        name: name.into(),
        location: location.clone(),
        metrics,
        guides: Vec::new(),
        alignment_zones: dflt.alignment_zones.clone(),
        stems: dflt.stems.clone(),
        vertical: dflt.vertical,
        custom_parameters: dflt.custom_parameters.clone(),
        icon_name: None,
    });
    Ok(f)
}

/// Expands every instance into its own interpolated master in a NEW font, so the named
/// styles become editable masters. The source is left untouched; the result keeps the axes
/// and info but carries one master per instance (in instance order) and no instance or
/// variable-font list, since those styles are now masters.
pub fn generate_instances(font: &Font) -> Result<Font, String> {
    if font.instances.is_empty() {
        return Err("This font has no instances to generate.".into());
    }
    let mut out = font.clone();
    out.masters.clear();
    out.master_palettes.clear();
    out.kerning_tables_mut().into_iter().for_each(|t| t.clear());
    out.instances.clear();
    out.variable_fonts.clear();
    for g in &mut out.glyphs {
        g.layers.clear();
    }
    for inst in &font.instances {
        widen_axes(&mut out, &inst.location)?;
        // Interpolate against the SOURCE masters, then move the new master into `out`.
        let grown = add_master_at(font, &inst.location, &inst.name)?;
        let src = grown
            .masters
            .last()
            .expect("add_master_at appends a master");
        let id = format!("m{:02}", out.masters.len() + 1);
        for (source_glyph, out_glyph) in font.glyphs.iter().zip(out.glyphs.iter_mut()) {
            let made = grown
                .glyph(&source_glyph.name)
                .expect("add_master_at keeps every glyph");
            let mut layer = made
                .layer(&src.id)
                .expect("add_master_at layers every glyph")
                .clone();
            layer.master_id = id.clone();
            out_glyph.layers.push(layer);
            let extra = companion_layers(made, &src.id).cloned().collect();
            push_layers(out_glyph, extra, &id);
        }
        if let Some(palettes) = grown.master_palettes.get(&src.id) {
            out.master_palettes.insert(id.clone(), palettes.clone());
        }
        out.kerning.insert(id.clone(), Vec::new());
        for direction in KernDirection::ALL {
            if let Some(k) = grown.kerning_in(direction).get(&src.id) {
                out.kerning_in_mut(direction).insert(id.clone(), k.clone());
            }
        }
        let mut master = src.clone();
        master.id = id;
        out.masters.push(master);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::{bounds, svg_path};
    use crate::model::{Axis, Instance, Master, Metrics, Node, Path};
    use crate::sample::sample_font;
    use std::collections::BTreeMap;

    /// The sample font with a Bold master whose H stems are 50 units thicker.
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
                // Make the first stem 50 units wider and the glyph 50 units wider.
                if let Shape::Path(p) = &mut l.shapes[0] {
                    p.nodes[1].x += 50.0;
                    p.nodes[2].x += 50.0;
                }
                l.width += 50.0;
            }
            g.layers.push(l);
        }
        f
    }

    #[test]
    fn compatible_and_interpolated() {
        let f = two_masters();
        f.validate().unwrap();
        assert!(check_glyph(&f, "H").is_empty());
        let mid = Interpolator::new(&f, &BTreeMap::from([("wght".into(), 550.0)])).unwrap();
        let h = mid.layer(&f, "H").unwrap();
        assert_eq!(h.width, 705.0);
        let b = bounds(&f, &h).unwrap();
        assert_eq!(b.min_x, 80.0);
        // Default location returns the Regular outline.
        let reg = Interpolator::new(&f, &BTreeMap::new()).unwrap();
        assert_eq!(
            svg_path(&f, &reg.layer(&f, "H").unwrap()),
            svg_path(&f, &f.glyph("H").unwrap().layers[0])
        );
    }

    #[test]
    fn incompatible_glyphs_are_reported() {
        let mut f = two_masters();
        let bold = f.glyph_mut("H").unwrap().layer_mut("m02").unwrap();
        if let Shape::Path(p) = &mut bold.shapes[0] {
            p.nodes.push(Node::new(0.0, 0.0, NodeKind::Line));
        }
        let issues = check_glyph(&f, "H");
        assert_eq!(issues.len(), 1);
        assert!(
            issues[0].contains("Bold: shape 1 is a closed path with 5 points"),
            "{issues:?}"
        );
        let mid = Interpolator::new(&f, &BTreeMap::from([("wght".into(), 550.0)])).unwrap();
        assert!(mid.layer(&f, "H").is_err());
        // Extra shape.
        f.glyph_mut("I")
            .unwrap()
            .layer_mut("m02")
            .unwrap()
            .shapes
            .push(Shape::Path(Path {
                name: String::new(),
                locked: false,
                stroke: None,
                mask: false,
                closed: true,
                nodes: vec![],
            }));
        assert!(check_glyph(&f, "I")[0].contains("2 shapes"));
    }

    #[test]
    fn instances_outside_the_masters_are_extrapolated() {
        let f = two_masters();
        let width = |w: f64| {
            let at = BTreeMap::from([("wght".to_string(), w)]);
            Interpolator::new(&f, &at)
                .unwrap()
                .layer(&f, "H")
                .unwrap()
                .width
        };
        let (regular, bold) = (width(400.0), width(700.0));
        let step = (bold - regular) / 300.0;
        assert!((width(850.0) - (bold + 150.0 * step)).abs() < 1e-6);
        assert!((width(250.0) - (regular - 150.0 * step)).abs() < 1e-6);
    }

    #[test]
    fn a_master_made_outside_an_axis_widens_it() {
        let f = two_masters();
        let at = BTreeMap::from([("wght".to_string(), 900.0)]);
        let out = add_master_at(&f, &at, "Black").unwrap();
        assert_eq!(out.axes[0].max, 900.0);
        // What was interpolated between the old masters is unchanged.
        let mid = BTreeMap::from([("wght".to_string(), 550.0)]);
        let width = |f: &Font| {
            Interpolator::new(f, &mid)
                .unwrap()
                .layer(f, "H")
                .unwrap()
                .width
        };
        assert!((width(&f) - width(&out)).abs() < 1e-6);
    }

    #[test]
    fn single_master_needs_no_axes() {
        let f = sample_font();
        let i = Interpolator::new(&f, &BTreeMap::new()).unwrap();
        assert_eq!(i.layer(&f, "H").unwrap(), f.glyph("H").unwrap().layers[0]);
        assert!(check_glyph(&f, "H").is_empty());
    }

    fn inst(name: &str, wght: f64) -> Instance {
        Instance {
            name_properties: Vec::new(),
            autohint: true,
            processing: Default::default(),
            feature_parameters: Vec::new(),
            names: Default::default(),
            name: name.into(),
            location: BTreeMap::from([("wght".into(), wght)]),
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
        }
    }

    #[test]
    fn generate_instances_makes_one_master_per_instance() {
        let mut f = two_masters();
        f.instances = vec![
            inst("Regular", 400.0),
            inst("SemiBold", 550.0),
            inst("Bold", 700.0),
        ];
        let out = generate_instances(&f).unwrap();
        assert_eq!(
            out.masters
                .iter()
                .map(|m| m.name.as_str())
                .collect::<Vec<_>>(),
            ["Regular", "SemiBold", "Bold"]
        );
        assert_eq!(
            out.masters
                .iter()
                .map(|m| m.id.as_str())
                .collect::<Vec<_>>(),
            ["m01", "m02", "m03"]
        );
        assert_eq!(out.masters[1].location["wght"], 550.0);
        assert!(out.instances.is_empty() && out.variable_fonts.is_empty());
        // The source is untouched.
        assert_eq!(f.masters.len(), 2);
        assert_eq!(f.instances.len(), 3);
        for g in &out.glyphs {
            assert_eq!(g.layers.len(), 3, "{}", g.name);
        }
        let h = out.glyph("H").unwrap();
        let width = |id: &str| h.layers.iter().find(|l| l.master_id == id).unwrap().width;
        assert_eq!(width("m01"), 680.0);
        assert_eq!(width("m02"), 705.0);
        assert_eq!(width("m03"), 730.0);
        // Kerning interpolates too: m02 carries no pairs, so SemiBold is halfway to 0.
        let semi = &out.kerning["m02"];
        assert_eq!(
            semi.iter()
                .find(|p| p.left == "T" && p.right == "o")
                .unwrap()
                .value,
            -30.0
        );
        // At the Bold extreme the pair interpolates to 0 and is dropped.
        assert!(out.kerning["m03"].is_empty());
    }

    #[test]
    fn generate_instances_default_instance_matches_source() {
        let mut f = two_masters();
        f.instances = vec![inst("Regular", 400.0)];
        let out = generate_instances(&f).unwrap();
        assert_eq!(out.masters.len(), 1);
        for g in &f.glyphs {
            let og = out.glyph(&g.name).unwrap();
            assert_eq!(
                svg_path(&out, &og.layers[0]),
                svg_path(&f, &g.layers[0]),
                "{}",
                g.name
            );
        }
    }

    #[test]
    fn generate_instances_needs_instances() {
        let f = two_masters();
        assert!(generate_instances(&f).is_err());
    }
}
