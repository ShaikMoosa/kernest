//! Batch path operations over a Font View selection.
//!
//! The single-glyph commands edit one layer at a time; this applies the same edits to
//! many glyphs at once so a whole selection can be cleaned up without opening each
//! glyph. On a compatible master layer the change reaches every master and brace layer
//! together, exactly as the single-glyph command does, so the masters stay compatible.

use crate::curves::{self, CurveKind};
use crate::interpolate::check_glyph;
use crate::model::{Font, Layer};
use crate::{fitcurve, overlap, pathops, smart};

type R<T> = Result<T, String>;

/// Applies `operation` to every glyph in `glyphs`. `master_id` is the active master;
/// it decides which layer seeds a direction plan and which layer remove-overlap edits.
pub fn path_operation(font: &Font, glyphs: &[String], master_id: &str, operation: &str) -> R<Font> {
    path_operation_on(font, glyphs, master_id, operation, false)
}

/// The curve kind "to-cubic" and "to-quadratic" convert to.
pub fn curve_kind(operation: &str) -> Option<CurveKind> {
    match operation {
        "to-cubic" => Some(CurveKind::Cubic),
        "to-quadratic" => Some(CurveKind::Quadratic),
        _ => None,
    }
}

/// Converts every layer of a glyph (SMO-477). The master and brace layers of a
/// compatible glyph are converted together so they stay compatible.
fn convert_glyph(g: &mut crate::model::Glyph, to: CurveKind, upm: u16, compatible: bool) {
    let tolerance = curves::tolerance(upm);
    let (together, alone): (Vec<&mut Layer>, Vec<&mut Layer>) = g
        .layers
        .iter_mut()
        .partition(|l| compatible && (l.is_master() || l.location.is_some()));
    let mut together = together;
    curves::convert(&mut together, to, None, tolerance);
    for layer in alone {
        curves::convert(&mut [layer], to, None, tolerance);
    }
}

/// The master and brace layers of a glyph: the layers "All masters" reaches.
fn master_layers(g: &crate::model::Glyph) -> Vec<String> {
    g.layers
        .iter()
        .filter(|l| l.is_master() || l.location.is_some())
        .map(|l| l.key().to_string())
        .collect()
}

/// [`path_operation`], with `all_masters` (Font View › Actions › All masters, or Alt)
/// reaching every master and brace layer of each glyph even where the masters aren't
/// compatible, and running Remove Overlap on each of them too. Each layer then gets
/// its own direction plan unless the glyph is compatible.
pub fn path_operation_on(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    operation: &str,
    all_masters: bool,
) -> R<Font> {
    let fit = fitcurve::Fit::parse(operation);
    match operation {
        "correct-direction" | "remove-overlap" | "tidy-up" | "round-coordinates" | "decompose" => {}
        "to-cubic" | "to-quadratic" => {}
        _ if fit.is_some() => {}
        other => return Err(format!("Unknown path operation \"{other}\"")),
    }
    let mut next = font.clone();
    for name in glyphs {
        let g = font
            .glyph(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        let ng = next.glyph_mut(name).expect("glyph exists");
        if operation == "decompose" {
            for layer in &mut ng.layers {
                *layer = smart::decompose_layer(font, layer);
            }
            continue;
        }
        if let Some(to) = curve_kind(operation) {
            convert_glyph(
                ng,
                to,
                font.info.units_per_em,
                check_glyph(font, name).is_empty(),
            );
            continue;
        }
        let current = g
            .layer(master_id)
            .ok_or_else(|| format!("\"{name}\" has no layer for that master."))?;
        // Remove-overlap can change topology differently in each master, so it stays on
        // the active layer; the other edits keep compatible masters in step.
        let compatible = font.masters.len() > 1 && check_glyph(font, name).is_empty();
        // Fit Curve only moves handles, so it stays on the active layer too: each
        // master has its own curves.
        let in_step =
            operation != "remove-overlap" && fit.is_none() && current.is_master() && compatible;
        let targets: Vec<String> = if in_step || all_masters {
            master_layers(g)
        } else {
            vec![master_id.to_string()]
        };
        if operation == "correct-direction" {
            let shared = pathops::direction_plan(current);
            for id in &targets {
                // Incompatible masters reached through "All masters": each its own plan.
                let own = (!in_step)
                    .then(|| g.layer(id).map(pathops::direction_plan))
                    .flatten();
                if let Some(l) = ng.layer_mut(id) {
                    pathops::apply_direction(l, own.as_ref().unwrap_or(&shared));
                }
            }
        } else {
            for id in &targets {
                let Some(l) = ng.layer_mut(id) else { continue };
                match operation {
                    "remove-overlap" => {
                        overlap::remove_overlaps(l);
                    }
                    "tidy-up" => {
                        pathops::tidy_up(l, None);
                    }
                    "round-coordinates" => {
                        pathops::round_coordinates(l, None);
                    }
                    _ => {
                        if let Some(fit) = fit {
                            fitcurve::apply(l, fit);
                        }
                    }
                }
            }
        }
    }
    Ok(next)
}

/// The layers a Font View palette edit reaches in one glyph: the active master's
/// layer, or every master and brace layer.
fn palette_targets(g: &crate::model::Glyph, master_id: &str, all_masters: bool) -> Vec<String> {
    if all_masters {
        master_layers(g)
    } else if g.layer(master_id).is_some() {
        vec![master_id.to_string()]
    } else {
        Vec::new()
    }
}

/// Font View palette › Transformations: transforms each selected glyph as a whole by
/// `affine` around the point `origin` (0–8, row-major from the top left) of its own
/// outline box on the active master. Every layer it reaches uses that same point, so
/// compatible masters stay compatible. Glyphs without outlines turn around 0,0.
pub fn transform(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    affine: &crate::transform::Affine,
    origin: usize,
    all_masters: bool,
) -> R<Font> {
    if affine.iter().any(|v| !v.is_finite()) || origin > 8 {
        return Err("The transformation has an invalid number.".into());
    }
    // A zero scale (or a skew of 90°) would flatten every glyph to a line.
    if (affine[0] * affine[3] - affine[1] * affine[2]).abs() < 1e-9 {
        return Err(
            "The transformation would flatten the glyphs; use a scale other than 0.".into(),
        );
    }
    let mut next = font.clone();
    for name in glyphs {
        let g = font
            .glyph(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        let point = g
            .layer(master_id)
            .and_then(|l| crate::geometry::bounds(font, l))
            .map(|b| {
                let xs = [b.min_x, (b.min_x + b.max_x) / 2.0, b.max_x];
                let ys = [b.max_y, (b.min_y + b.max_y) / 2.0, b.min_y];
                (xs[origin % 3], ys[origin / 3])
            })
            .unwrap_or((0.0, 0.0));
        let ng = next.glyph_mut(name).expect("glyph exists");
        for key in palette_targets(g, master_id, all_masters) {
            if let Some(l) = ng.layer_mut(&key) {
                crate::transform::apply(l, &crate::transform::Selection::default(), affine, point);
            }
        }
    }
    Ok(next)
}

/// A metric's new value: a number, or worked out from each layer's own old value, as
/// typing `+10` or `*2` for several glyphs does.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(untagged)]
pub enum Change {
    Set(f64),
    /// `times × old + plus`.
    Relative {
        times: f64,
        plus: f64,
    },
    /// Both sidebearings made equal, the width kept ("Centre each").
    Centre {
        centre: bool,
    },
    /// The sidebearing the glyph named by this letter has in the same layer
    /// ("Match H"): each master takes its own.
    Like {
        like: char,
    },
}

impl Change {
    fn of(self, old: f64) -> f64 {
        match self {
            Change::Set(v) => v,
            Change::Relative { times, plus } => times * old + plus,
            // Worked out from the outlines, where it is applied.
            Change::Centre { .. } => old,
            // Read from the other glyph, where it is applied.
            Change::Like { .. } => old,
        }
    }
}

/// Font View palette › Metrics: sets the width, then the left and then the right
/// sidebearing of each selected glyph (those given). Sidebearings can't be set on a
/// layer without outlines; such glyphs are returned as skipped.
pub fn set_metrics(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    lsb: Option<f64>,
    rsb: Option<f64>,
    width: Option<f64>,
    all_masters: bool,
) -> R<(Font, Vec<String>)> {
    let set = |v: Option<f64>| v.map(Change::Set);
    change_metrics(
        font,
        glyphs,
        master_id,
        set(lsb),
        set(rsb),
        set(width),
        all_masters,
    )
}

/// [`set_metrics`], where each metric can also be a change to the value a layer has.
pub fn change_metrics(
    font: &Font,
    glyphs: &[String],
    master_id: &str,
    lsb: Option<Change>,
    rsb: Option<Change>,
    width: Option<Change>,
    all_masters: bool,
) -> R<(Font, Vec<String>)> {
    use crate::edit::{with_metric, MetricEdit};
    type Edit = fn(f64) -> MetricEdit;
    let edits: Vec<(Edit, Change)> = [
        (MetricEdit::Width as Edit, width),
        (MetricEdit::Lsb as Edit, lsb),
        (MetricEdit::Rsb as Edit, rsb),
    ]
    .into_iter()
    .filter_map(|(edit, change)| Some((edit, change?)))
    .collect();
    if edits.iter().any(|(_, c)| !c.of(0.0).is_finite()) {
        return Err("A metric has an invalid number.".into());
    }
    let mut next = font.clone();
    let mut skipped = Vec::new();
    // A base glyph before its composites: changing it afterwards would move them again.
    let mut ordered = glyphs.to_vec();
    crate::anchors::parts_first(font, &mut ordered);
    for name in &ordered {
        let g = font
            .glyph(name)
            .ok_or_else(|| format!("There is no glyph named \"{name}\"."))?;
        let mut missed = false;
        let targets = palette_targets(g, master_id, all_masters);
        let links = crate::linkmetrics::links(font);
        for key in &targets {
            // A linked master follows its source when both are edited (SMO-500).
            if links
                .iter()
                .any(|(linked, source)| linked == key && targets.contains(source))
            {
                continue;
            }
            for (make, change) in &edits {
                let sidebearing = !matches!(make(0.0), MetricEdit::Width(_));
                let empty = next
                    .glyph(name)
                    .and_then(|g| g.layer(key))
                    .is_none_or(|l| crate::geometry::bounds(&next, l).is_none());
                if sidebearing && empty {
                    missed = true;
                    continue;
                }
                // A composite spaced by its first component keeps following it: the
                // value becomes an =+n offset, as when it's typed in one glyph.
                let before = next
                    .glyph(name)
                    .and_then(|g| g.layer(key))
                    .cloned()
                    .ok_or_else(|| format!("{name}: that layer doesn't exist."))?;
                // A sum starts from the value before this command: a composite has
                // already moved with a base glyph changed earlier in the same one.
                let original = g
                    .layer(key)
                    .ok_or_else(|| format!("{name}: that layer doesn't exist."))?;
                let ink = crate::geometry::spacing_bounds(font, original);
                let old = match make(0.0) {
                    MetricEdit::Lsb(_) => ink.map_or(0.0, |b| b.min_x),
                    MetricEdit::Rsb(_) => ink.map_or(0.0, |b| original.width - b.max_x),
                    _ => original.width,
                };
                let value = match (change, ink) {
                    (Change::Like { like }, _) => {
                        let source = font.glyph(&like.to_string()).and_then(|g| g.layer(key));
                        let Some((l, b)) = source
                            .and_then(|l| Some((l, crate::geometry::spacing_bounds(font, l)?)))
                        else {
                            // Not drawn in this master: nothing to match.
                            continue;
                        };
                        if matches!(make(0.0), MetricEdit::Lsb(_)) {
                            b.min_x
                        } else {
                            l.width - b.max_x
                        }
                    }
                    (Change::Centre { .. }, Some(b)) => {
                        let room = original.width - (b.max_x - b.min_x);
                        let left = (room / 2.0).floor();
                        if matches!(make(0.0), MetricEdit::Lsb(_)) {
                            left
                        } else {
                            room - left
                        }
                    }
                    _ => change.of(old),
                };
                let edit = make(value);
                if let Some(f) = crate::anchors::auto_metric_edit(&next, name, key, edit)? {
                    next = f;
                    crate::linkmetrics::follow_shift(&mut next, name, key, &before);
                    continue;
                }
                let layer = with_metric(&next, name, key, edit).map_err(|e| e.to_string())?;
                *next
                    .glyph_mut(name)
                    .and_then(|g| g.layer_mut(key))
                    .expect("layer exists") = layer;
                crate::linkmetrics::follow_shift(&mut next, name, key, &before);
            }
        }
        if missed {
            skipped.push(name.clone());
        }
    }
    Ok((next, skipped))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Shape;
    use crate::sample::sample_font;

    fn two_masters() -> Font {
        let mut f = sample_font();
        let mut m2 = f.masters[0].clone();
        m2.id = "m02".into();
        m2.name = "Bold".into();
        f.masters.push(m2);
        for g in &mut f.glyphs {
            let masters: Vec<_> = g.layers.iter().filter(|l| l.is_master()).cloned().collect();
            for mut l in masters {
                l.master_id = "m02".into();
                g.layers.push(l);
            }
        }
        f
    }

    #[test]
    fn decomposes_components_into_outlines() {
        let mut f = sample_font();
        let m = f.masters[0].id.clone();
        let h_paths = f
            .glyph("H")
            .unwrap()
            .layer(&m)
            .unwrap()
            .shapes
            .iter()
            .filter(|s| matches!(s, Shape::Path(_)))
            .count();
        f.glyph_mut("A")
            .unwrap()
            .layer_mut(&m)
            .unwrap()
            .shapes
            .push(Shape::component("H", [1.0, 0.0, 0.0, 1.0, 10.0, 20.0]));
        let out = path_operation(&f, &["A".into()], &m, "decompose").unwrap();
        let l = out.glyph("A").unwrap().layer(&m).unwrap();
        assert!(l.shapes.iter().all(|s| matches!(s, Shape::Path(_))));
        let added = l
            .shapes
            .iter()
            .filter(|s| matches!(s, Shape::Path(_)))
            .count();
        assert!(added >= h_paths);
        out.validate().unwrap();
    }

    #[test]
    fn tidy_and_round_reach_every_compatible_master() {
        let f = two_masters();
        // Give H fractional coordinates and a stray node so tidy/round have work to do.
        let mut f = f;
        for g in ["H", "o"] {
            for l in &mut f.glyph_mut(g).unwrap().layers {
                if let Some(Shape::Path(p)) = l.shapes.first_mut() {
                    for n in &mut p.nodes {
                        n.x += 0.4;
                        n.y += 0.6;
                    }
                }
            }
        }
        let out =
            path_operation(&f, &["H".into(), "o".into()], "m01", "round-coordinates").unwrap();
        for g in ["H", "o"] {
            for id in ["m01", "m02"] {
                let l = out.glyph(g).unwrap().layer(id).unwrap();
                if let Some(Shape::Path(p)) = l.shapes.first() {
                    assert!(p
                        .nodes
                        .iter()
                        .all(|n| n.x.fract() == 0.0 && n.y.fract() == 0.0));
                }
            }
        }
        let _ = path_operation(&f, &["H".into()], "m01", "tidy-up").unwrap();
    }

    #[test]
    fn remove_overlap_stays_on_the_active_master() {
        let f = two_masters();
        let before = f.glyph("H").unwrap().layer("m02").unwrap().clone();
        let out = path_operation(&f, &["H".into()], "m01", "remove-overlap").unwrap();
        assert_eq!(out.glyph("H").unwrap().layer("m02").unwrap(), &before);
    }

    fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
        use crate::model::{Node, NodeKind, Path};
        Shape::Path(Path {
            name: String::new(),
            locked: false,
            stroke: None,
            mask: false,
            closed: true,
            nodes: [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
                .into_iter()
                .map(|(x, y)| Node::new(x, y, NodeKind::Line))
                .collect(),
        })
    }

    /// Three masters; glyph "H" is two overlapping squares in each.
    fn three_masters_with_overlap() -> Font {
        let mut f = two_masters();
        let mut m3 = f.masters[0].clone();
        m3.id = "m03".into();
        m3.name = "Black".into();
        f.masters.push(m3);
        let g = f.glyph_mut("H").unwrap();
        let mut l3 = g.layer("m01").unwrap().clone();
        l3.master_id = "m03".into();
        g.layers.push(l3);
        for l in &mut g.layers {
            l.shapes = vec![rect(0.0, 0.0, 100.0, 100.0), rect(50.0, 50.0, 150.0, 150.0)];
        }
        f
    }

    #[test]
    fn remove_overlap_on_all_masters_processes_each_master() {
        let f = three_masters_with_overlap();
        let out = path_operation_on(&f, &["H".into()], "m01", "remove-overlap", true).unwrap();
        for id in ["m01", "m02", "m03"] {
            assert_eq!(
                out.glyph("H").unwrap().layer(id).unwrap().shapes.len(),
                1,
                "{id}"
            );
        }
        // Without it only the active master changes.
        let one = path_operation_on(&f, &["H".into()], "m01", "remove-overlap", false).unwrap();
        assert_eq!(
            one.glyph("H").unwrap().layer("m02").unwrap().shapes.len(),
            2
        );
    }

    #[test]
    fn all_masters_reaches_incompatible_glyphs() {
        let mut f = three_masters_with_overlap();
        // m03 gets a third shape, so H's masters no longer interpolate.
        f.glyph_mut("H")
            .unwrap()
            .layer_mut("m03")
            .unwrap()
            .shapes
            .push(rect(300.0, 0.0, 400.5, 100.5));
        let out = path_operation_on(&f, &["H".into()], "m01", "round-coordinates", true).unwrap();
        let l = out.glyph("H").unwrap().layer("m03").unwrap();
        let Shape::Path(p) = &l.shapes[2] else {
            panic!()
        };
        assert!(p
            .nodes
            .iter()
            .all(|n| n.x.fract() == 0.0 && n.y.fract() == 0.0));
        let kept = path_operation_on(&f, &["H".into()], "m01", "round-coordinates", false).unwrap();
        assert_eq!(
            kept.glyph("H").unwrap().layer("m03"),
            f.glyph("H").unwrap().layer("m03")
        );
    }

    #[test]
    fn transform_scales_every_selected_glyph_around_its_own_box() {
        let f = three_masters_with_overlap();
        let mut f = f;
        let o = f.glyph("H").unwrap().layer("m01").unwrap().clone();
        f.glyph_mut("o")
            .unwrap()
            .layers
            .retain(|l| l.master_id != "m01");
        let mut ol = o.clone();
        ol.shapes = vec![rect(200.0, 0.0, 300.0, 100.0)];
        f.glyph_mut("o").unwrap().layers.push(ol);
        let s = crate::transform::scale(1.1, 1.1);
        // Origin 6: bottom left of each glyph's box.
        let out = transform(&f, &["H".into(), "o".into()], "m01", &s, 6, false).unwrap();
        let b = |g: &str, id: &str| {
            crate::geometry::bounds(&out, out.glyph(g).unwrap().layer(id).unwrap()).unwrap()
        };
        let h = b("H", "m01");
        assert!((h.min_x - 0.0).abs() < 1e-9 && (h.max_x - 165.0).abs() < 1e-9);
        let o = b("o", "m01");
        assert!(
            (o.min_x - 200.0).abs() < 1e-9
                && (o.max_x - 310.0).abs() < 1e-9
                && o.min_y.abs() < 1e-9
        );
        // Other masters are untouched unless all masters is on.
        assert!((b("H", "m02").max_x - 150.0).abs() < 1e-9);
        let all = transform(&f, &["H".into()], "m01", &s, 6, true).unwrap();
        for id in ["m01", "m02", "m03"] {
            let r =
                crate::geometry::bounds(&all, all.glyph("H").unwrap().layer(id).unwrap()).unwrap();
            assert!((r.max_x - 165.0).abs() < 1e-9, "{id}");
        }
        assert!(transform(
            &f,
            &["H".into()],
            "m01",
            &[f64::NAN, 0.0, 0.0, 1.0, 0.0, 0.0],
            4,
            false
        )
        .is_err());
        // Scale 0 would flatten the glyphs: refused, and nothing changes.
        let flat = crate::transform::scale(0.0, 1.0);
        assert!(transform(&f, &["H".into()], "m01", &flat, 4, false).is_err());
    }

    #[test]
    fn metrics_set_on_every_selected_glyph_and_skip_empty_sidebearings() {
        let mut f = three_masters_with_overlap();
        let empty = {
            let mut g = f.glyph("H").unwrap().clone();
            g.name = "empty".into();
            g.unicodes.clear();
            for l in &mut g.layers {
                l.shapes.clear();
            }
            g
        };
        f.glyphs.push(empty);
        let names = ["H".to_string(), "empty".to_string()];
        let (out, skipped) =
            set_metrics(&f, &names, "m01", Some(20.0), Some(30.0), Some(500.0), true).unwrap();
        assert_eq!(skipped, vec!["empty".to_string()]);
        for id in ["m01", "m02", "m03"] {
            let l = out.glyph("H").unwrap().layer(id).unwrap();
            let b = crate::geometry::bounds(&out, l).unwrap();
            assert!(
                (b.min_x - 20.0).abs() < 1e-9 && (l.width - b.max_x - 30.0).abs() < 1e-9,
                "{id}"
            );
            assert_eq!(out.glyph("empty").unwrap().layer(id).unwrap().width, 500.0);
        }
    }

    #[test]
    fn relative_metrics_change_each_layer_from_its_own_value() {
        let mut f = three_masters_with_overlap();
        // A second glyph with other values than H's.
        let mut other = f.glyph("H").unwrap().clone();
        other.name = "wide".into();
        other.unicodes.clear();
        for l in &mut other.layers {
            l.width += 100.0;
        }
        f.glyphs.push(other);
        let names = ["H".to_string(), "wide".to_string()];
        let spacing = |f: &Font, name: &str, id: &str| {
            let l = f.glyph(name).unwrap().layer(id).unwrap();
            let b = crate::geometry::spacing_bounds(f, l).unwrap();
            [b.min_x, l.width - b.max_x, l.width]
        };
        let add = Some(Change::Relative {
            times: 1.0,
            plus: 10.0,
        });
        let (rsb, _) = change_metrics(&f, &names, "m01", None, add, None, true).unwrap();
        let double = Some(Change::Relative {
            times: 2.0,
            plus: 0.0,
        });
        let (wide, _) = change_metrics(&f, &names, "m01", None, None, double, true).unwrap();
        for name in ["H", "wide"] {
            for id in ["m01", "m02", "m03"] {
                let [lsb, right, width] = spacing(&f, name, id);
                let after = spacing(&rsb, name, id);
                assert!((after[0] - lsb).abs() < 1e-9, "{name} {id}");
                assert!((after[1] - right - 10.0).abs() < 1e-9, "{name} {id}");
                let doubled = wide.glyph(name).unwrap().layer(id).unwrap().width;
                assert!((doubled - 2.0 * width).abs() < 1e-9, "{name} {id}");
            }
        }
        let shrink = Some(Change::Relative {
            times: 1.0,
            plus: -10_000.0,
        });
        assert!(change_metrics(&f, &names, "m01", None, None, shrink, false).is_err());
    }

    #[test]
    fn centring_makes_the_sides_equal_and_keeps_the_width() {
        let f = three_masters_with_overlap();
        let names = ["H".to_string()];
        // Lopsided first: 10 more on the right.
        let add = Some(Change::Relative {
            times: 1.0,
            plus: 10.0,
        });
        let (f, _) = change_metrics(&f, &names, "m01", None, add, None, false).unwrap();
        let spacing = |f: &Font| {
            let l = f.glyph("H").unwrap().layer("m01").unwrap();
            let b = crate::geometry::spacing_bounds(f, l).unwrap();
            [b.min_x, l.width - b.max_x, l.width]
        };
        let centre = Some(Change::Centre { centre: true });
        let (next, _) = change_metrics(&f, &names, "m01", centre, centre, None, false).unwrap();
        let [left, right, width] = spacing(&next);
        assert!((left - right).abs() <= 1.0, "{left} {right}");
        assert!((width - spacing(&f)[2]).abs() < 1e-9);
    }

    #[test]
    fn matching_a_glyph_takes_each_masters_own_sides() {
        let mut f = three_masters_with_overlap();
        let mut o = f.glyph("H").unwrap().clone();
        o.name = "H.copy".into();
        o.unicodes.clear();
        f.glyphs.push(o);
        let sides = |f: &Font, name: &str, id: &str| {
            let l = f.glyph(name).unwrap().layer(id).unwrap();
            let b = crate::geometry::spacing_bounds(f, l).unwrap();
            [b.min_x, l.width - b.max_x]
        };
        // H differs from master to master.
        let names = ["H".to_string()];
        for (id, side) in [("m01", 20.0), ("m02", 40.0), ("m03", 60.0)] {
            let set = Some(Change::Set(side));
            f = change_metrics(&f, &names, id, set, set, None, false)
                .unwrap()
                .0;
        }
        let like = Some(Change::Like { like: 'H' });
        let names = ["H.copy".to_string()];
        let (next, _) = change_metrics(&f, &names, "m01", like, like, None, true).unwrap();
        for id in ["m01", "m02", "m03"] {
            assert_eq!(sides(&next, "H.copy", id), sides(&f, "H", id), "{id}");
        }
    }

    #[test]
    fn relative_metrics_add_once_to_a_composite_and_its_base() {
        let mut f = three_masters_with_overlap();
        let mut comp = f.glyph("H").unwrap().clone();
        comp.name = "comp".into();
        comp.unicodes.clear();
        for l in &mut comp.layers {
            l.anchors.clear();
            l.shapes = vec![Shape::component("H", [1.0, 0.0, 0.0, 1.0, 0.0, 0.0])];
        }
        f.glyphs.push(comp);
        let spacing = |f: &Font, name: &str| {
            let l = f.glyph(name).unwrap().layer("m01").unwrap();
            let b = crate::geometry::spacing_bounds(f, l).unwrap();
            [b.min_x, l.width - b.max_x, l.width]
        };
        let add = Some(Change::Relative {
            times: 1.0,
            plus: 10.0,
        });
        for align in [false, true] {
            for l in &mut f.glyph_mut("comp").unwrap().layers {
                if let Shape::Component { align: a, .. } = &mut l.shapes[0] {
                    *a = align;
                }
            }
            for names in [["H", "comp"], ["comp", "H"]] {
                let names = names.map(String::from);
                for (side, lsb, rsb, width) in [
                    (0, add, None, None),
                    (1, None, add, None),
                    (2, None, None, add),
                ] {
                    let (next, _) =
                        change_metrics(&f, &names, "m01", lsb, rsb, width, false).unwrap();
                    for name in ["H", "comp"] {
                        let gain = spacing(&next, name)[side] - spacing(&f, name)[side];
                        assert!(
                            (gain - 10.0).abs() < 1e-9,
                            "{align} {names:?} {name}: {gain}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn unknown_operation_and_missing_glyph_error() {
        let f = sample_font();
        let m = f.masters[0].id.clone();
        assert!(path_operation(&f, &["H".into()], &m, "nope").is_err());
        assert!(path_operation(&f, &["nothere".into()], &m, "tidy-up").is_err());
    }
}
