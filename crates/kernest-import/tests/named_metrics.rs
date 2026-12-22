use std::collections::BTreeMap;

use kernest_core::{NamedMetric, Zone};

#[test]
fn named_metrics_and_stem_scope_come_back_from_glyphs() {
    let mut font = kernest_core::sample::sample_font();
    let values: BTreeMap<String, Zone> = font
        .masters
        .iter()
        .map(|m| {
            (
                m.id.clone(),
                Zone {
                    position: 530.0,
                    size: 12.0,
                },
            )
        })
        .collect();
    let metric = |name: &str, filter: &str| NamedMetric {
        name: name.into(),
        filter: filter.into(),
        values: values.clone(),
    };
    font.info.named_metrics = vec![
        metric("shoulder", r#"script == "latin""#),
        metric("ascender", r#"script == "arabic""#),
    ];
    font.masters[0].stems = vec![kernest_core::Stem {
        name: "v".into(),
        horizontal: false,
        value: 90.0,
    }];
    font.info
        .stem_filters
        .insert("v".into(), r#"case == "smallCaps""#.into());

    let dir = std::env::temp_dir().join(format!("kernest-named-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("Named.glyphs");
    kernest_import::write_glyphs(&font, &path).unwrap();
    let back = kernest_import::import(&path).unwrap().font;
    std::fs::remove_dir_all(&dir).unwrap();

    let got: Vec<(&str, &str, f64, f64)> = back
        .info
        .named_metrics
        .iter()
        .map(|m| {
            let v = &m.values[&back.masters[0].id];
            (m.name.as_str(), m.filter.as_str(), v.position, v.size)
        })
        .collect();
    assert_eq!(
        got,
        vec![
            ("shoulder", r#"script == "latin""#, 530.0, 12.0),
            ("ascender", r#"script == "arabic""#, 530.0, 12.0),
        ]
    );
    assert_eq!(back.info.stem_filters, font.info.stem_filters);
    assert_eq!(back.masters[0].metrics, font.masters[0].metrics);
}
