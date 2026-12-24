//! "Link Metrics With First Master" and "Link Metrics With Master": a master's glyph
//! sidebearings and kerning follow another's, so the layers of a colour font stay
//! stacked (Glyphs Handbook 15.1.1). Outlines only move when the source's do in a
//! spacing change.

use std::collections::BTreeMap;

use crate::model::{Font, Layer, Master, Shape};

fn parameter<'a>(master: &'a Master, name: &str) -> Option<&'a str> {
    master
        .custom_parameters
        .iter()
        .find(|p| !p.disabled && p.name == name)
        .map(|p| p.value.trim().trim_matches('"'))
}

/// The master `master` is linked to directly.
fn target<'a>(font: &'a Font, master: &Master) -> Option<&'a Master> {
    let found = match parameter(master, "Link Metrics With Master") {
        Some(name) => font.masters.iter().find(|m| m.name == name || m.id == name),
        None => {
            let on = parameter(master, "Link Metrics With First Master")
                .is_some_and(|v| !matches!(v, "" | "0" | "false" | "NO"));
            on.then(|| font.masters.first()).flatten()
        }
    };
    found.filter(|m| m.id != master.id)
}

/// Each linked master's id with the id of the master it follows, chains resolved.
/// Masters linked in a circle are left alone.
pub fn links(font: &Font) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for master in &font.masters {
        let Some(mut source) = target(font, master) else {
            continue;
        };
        let mut seen = vec![&master.id];
        let circle = loop {
            if seen.contains(&&source.id) {
                break true;
            }
            seen.push(&source.id);
            match target(font, source) {
                Some(next) => source = next,
                None => break false,
            }
        };
        if !circle {
            out.push((master.id.clone(), source.id.clone()));
        }
    }
    out
}

/// Whether `master_id` takes its metrics from another master.
pub fn is_linked(font: &Font, master_id: &str) -> bool {
    links(font).iter().any(|(linked, _)| linked == master_id)
}

/// After a spacing change of the layer `key` (`before` is what it was): when its
/// outline moved sideways, the outlines of the masters linked to it move as far,
/// so their left sidebearings stay in step.
pub fn follow_shift(font: &mut Font, glyph: &str, key: &str, before: &Layer) {
    let first_x = |l: &Layer| {
        l.shapes.iter().find_map(|s| match s {
            Shape::Path(p) => p.nodes.first().map(|n| n.x),
            Shape::Component { transform, .. } => Some(transform[4]),
        })
    };
    let followers: Vec<String> = links(font)
        .into_iter()
        .filter(|(_, source)| source == key)
        .map(|(linked, _)| linked)
        .collect();
    let Some(g) = font.glyph_mut(glyph) else {
        return;
    };
    let dx = g
        .layer(key)
        .and_then(first_x)
        .zip(first_x(before))
        .map_or(0.0, |(after, before)| after - before);
    for l in &mut g.layers {
        if followers.contains(&l.master_id) && (l.color.is_some() || l.key() == l.master_id) {
            crate::edit::translate_x(l, dx);
        }
    }
}

/// Copies widths and kerning from each source master to the masters linked to it.
pub fn sync(font: &mut Font) {
    let links = links(font);
    if links.is_empty() {
        return;
    }
    for g in &mut font.glyphs {
        let widths: BTreeMap<String, f64> = g
            .layers
            .iter()
            .filter(|l| l.key() == l.master_id)
            .map(|l| (l.master_id.clone(), l.width))
            .collect();
        for (linked, source) in &links {
            let Some(&width) = widths.get(source) else {
                continue;
            };
            for l in &mut g.layers {
                // The master layer and its colour layers.
                if &l.master_id == linked && (l.color.is_some() || l.key() == l.master_id) {
                    l.width = width;
                }
            }
        }
    }
    for table in font.kerning_tables_mut() {
        for (linked, source) in &links {
            match table.get(source).cloned() {
                Some(pairs) => {
                    table.insert(linked.clone(), pairs);
                }
                None => {
                    table.remove(linked);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::model::{CustomParameter, KernPair};

    #[test]
    fn a_linked_master_follows_widths_and_kerning_in_one_undo_step() {
        let sample = crate::sample::sample_font();
        let first = sample.masters[0].id.clone();
        let mut f = sample.clone();
        let mut second = f.masters[0].clone();
        second.id = "m02".into();
        second.name = "Shadow".into();
        second.custom_parameters = vec![CustomParameter {
            name: "Link Metrics With First Master".into(),
            value: "1".into(),
            disabled: false,
        }];
        f.masters.push(second);
        for g in &mut f.glyphs {
            let mut l = g.layers[0].clone();
            l.master_id = "m02".into();
            l.id = None;
            g.layers.push(l);
        }
        let mut history = crate::edit::History::default();
        let was = f.glyph("H").unwrap().layer(&first).unwrap().width;
        let mut wider = f.glyph("H").unwrap().layer(&first).unwrap().clone();
        wider.width += 50.0;
        assert!(history.apply(&mut f, "H", &first, wider).unwrap());
        let width = |f: &crate::model::Font| f.glyph("H").unwrap().layer("m02").unwrap().width;
        assert_eq!(width(&f), was + 50.0);
        let pair = KernPair {
            left: "H".into(),
            right: "O".into(),
            value: -30.0,
        };
        history
            .apply_kerning(&mut f, crate::model::KernDirection::Ltr, &first, vec![pair])
            .unwrap();
        assert_eq!(f.kerning.get("m02"), f.kerning.get(&first));
        history.undo(&mut f);
        history.undo(&mut f);
        assert_eq!(width(&f), was);

        // A new left sidebearing moves the linked master's outline too.
        use crate::edit::{with_metric, MetricEdit};
        let x = |f: &crate::model::Font, m: &str| {
            crate::geometry::bounds(f, f.glyph("H").unwrap().layer(m).unwrap())
                .unwrap()
                .min_x
        };
        let (was_first, was_second) = (x(&f, &first), x(&f, "m02"));
        let before = f.glyph("H").unwrap().layer(&first).unwrap().clone();
        let moved = with_metric(&f, "H", &first, MetricEdit::Lsb(was_first + 50.0)).unwrap();
        let mut next = f.clone();
        *next.glyph_mut("H").unwrap().layer_mut(&first).unwrap() = moved;
        super::follow_shift(&mut next, "H", &first, &before);
        assert!(history.apply_font(&mut f, next).unwrap());
        assert_eq!(x(&f, "m02"), was_second + 50.0);
        assert_eq!(width(&f), was + 50.0);

        // The batch spacing fields do the same on all masters without moving it twice.
        let (batched, _) = crate::batch::set_metrics(
            &f,
            &["H".to_string()],
            &first,
            Some(was_first),
            None,
            None,
            true,
        )
        .unwrap();
        assert_eq!(x(&batched, "m02"), was_second);

        // So do metrics keys, and a linked master's own keys are ignored.
        let mut keyed = f.clone();
        let target = x(&keyed, &first) + 20.0;
        for m in [first.as_str(), "m02"] {
            let l = keyed.glyph_mut("H").unwrap().layer_mut(m).unwrap();
            l.metrics_keys.left = Some(format!("={target}"));
        }
        let (applied, problems) = crate::metricskeys::apply_all(&keyed);
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!(x(&applied, "m02"), x(&keyed, "m02") + 20.0);
    }
}
