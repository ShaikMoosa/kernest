//! Automatic Indic features (SMO-22, Glyphs Handbook 18.5), from Glyphs' glyph
//! names: every glyph of a script carries its suffix (`ka-deva`), the virama is
//! `halant-deva`, a half form drops the consonant's final `a` (`k-deva`), the reph
//! and below-base ra are `reph-deva` and `rakar-deva`, nukta letters are Unicode's
//! precomposed ones (`qa-deva` is ka with a nukta), and ligatures join their parts
//! with `_` (`k_ssa-deva`, `pa_ra-deva`, `ba_aaMatra-kannada`).
//!
//! Rules are written as ligature substitutions over the sequences the shaper sees
//! at each stage, so a feature only fires where the font has all the glyphs.

use std::collections::{BTreeMap, BTreeSet};

use crate::model::Font;

/// One Indic script: its glyph-name suffixes, its OpenType script tags (the newer
/// shaping model first) and its precomposed nukta letters (letter, base consonant).
struct Script {
    suffixes: &'static [&'static str],
    tags: [&'static str; 2],
    /// Consonant + halant makes a half form (`half`, before the base) in North
    /// Indic scripts, a dead-consonant form (`haln`) in the South Indic ones.
    dead_form: &'static str,
    nukta: &'static [(&'static str, &'static str)],
}

const SCRIPTS: &[Script] = &[
    Script {
        suffixes: &["deva"],
        tags: ["dev2", "deva"],
        dead_form: "half",
        nukta: &[
            ("qa", "ka"),
            ("khha", "kha"),
            ("ghha", "ga"),
            ("za", "ja"),
            ("dddha", "dda"),
            ("rha", "ddha"),
            ("fa", "pha"),
            ("yya", "ya"),
            ("nnna", "na"),
            ("rra", "ra"),
            ("llla", "lla"),
        ],
    },
    Script {
        suffixes: &["beng", "bengali"],
        tags: ["bng2", "beng"],
        dead_form: "half",
        nukta: &[("rra", "dda"), ("rha", "ddha"), ("yya", "ya")],
    },
    Script {
        suffixes: &["gujarati"],
        tags: ["gjr2", "gujr"],
        dead_form: "half",
        nukta: &[],
    },
    Script {
        suffixes: &["gurmukhi"],
        tags: ["gur2", "guru"],
        dead_form: "half",
        nukta: &[
            ("khha", "kha"),
            ("ghha", "ga"),
            ("za", "ja"),
            ("fa", "pha"),
            ("lla", "la"),
            ("sha", "sa"),
        ],
    },
    Script {
        suffixes: &["oriya"],
        tags: ["ory2", "orya"],
        dead_form: "half",
        nukta: &[("rra", "dda"), ("rha", "ddha")],
    },
    Script {
        suffixes: &["kannada"],
        tags: ["knd2", "knda"],
        dead_form: "haln",
        nukta: &[],
    },
    Script {
        suffixes: &["malayalam"],
        tags: ["mlm2", "mlym"],
        dead_form: "haln",
        nukta: &[],
    },
    Script {
        suffixes: &["tamil"],
        tags: ["tml2", "taml"],
        dead_form: "haln",
        nukta: &[],
    },
    Script {
        suffixes: &["telugu"],
        tags: ["tel2", "telu"],
        dead_form: "haln",
        nukta: &[],
    },
];

/// True for a glyph name of an Indic script (`k_ssa-deva`), whose ligatures this
/// module builds rather than the Latin-style `liga` rule.
pub(crate) fn is_indic(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or(name);
    base.rsplit_once('-')
        .is_some_and(|(_, s)| SCRIPTS.iter().any(|sc| sc.suffixes.contains(&s)))
}

/// The newer OpenType script tag of an Indic glyph name (`ka-deva` → `dev2`).
pub(crate) fn script_tag(name: &str) -> Option<&'static str> {
    let base = name.split('.').next().unwrap_or(name);
    let (_, suffix) = base.rsplit_once('-')?;
    SCRIPTS
        .iter()
        .find(|sc| sc.suffixes.contains(&suffix))
        .map(|sc| sc.tags[0])
}

/// The canonical akhand ligatures, always in `akhn` (Microsoft's Indic spec).
const AKHAND: &[(&str, &str)] = &[("k", "ssa"), ("j", "nya")];

/// Where a vowel sign sits, by its Glyphs name, deciding the presentation feature of
/// a consonant + vowel-sign ligature.
fn matra_feature(matra: &str) -> &'static str {
    match matra {
        "iMatra" => "pres",
        "uMatra" | "uuMatra" | "rVocalicMatra" | "rrVocalicMatra" | "lVocalicMatra"
        | "llVocalicMatra" => "blws",
        "eMatra" | "aiMatra" | "eCandraMatra" | "eShortMatra" | "oeMatra" | "ooeMatra" => "abvs",
        _ => "psts",
    }
}

/// The Indic features this font's glyph names make, keyed by feature tag, plus the
/// OpenType script tags they need declared.
pub(crate) fn collect(font: &Font) -> (BTreeMap<String, Vec<String>>, BTreeSet<&'static str>) {
    let mut blocks: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut tags = BTreeSet::new();
    let exporting: BTreeSet<&str> = font
        .glyphs
        .iter()
        .filter(|g| g.export)
        .map(|g| g.name.as_str())
        .collect();
    for script in SCRIPTS {
        for suffix in script.suffixes {
            let before = blocks.values().map(Vec::len).sum::<usize>();
            collect_script(script, suffix, &exporting, &mut blocks);
            if blocks.values().map(Vec::len).sum::<usize>() > before {
                tags.extend(script.tags);
            }
        }
    }
    (blocks, tags)
}

fn collect_script(
    script: &Script,
    suffix: &str,
    exporting: &BTreeSet<&str>,
    blocks: &mut BTreeMap<String, Vec<String>>,
) {
    let g = |base: &str| format!("{base}-{suffix}");
    let has = |base: &str| exporting.contains(g(base).as_str());
    let mut put = |tag: &str, from: &[String], to: String| {
        blocks
            .entry(tag.to_string())
            .or_default()
            .push(format!("  sub {} by {to};", from.join(" ")));
    };
    let halant = g("halant");
    let has_halant = has("halant");

    // nukt: consonant + nukta → the precomposed nukta letter.
    if has("nukta") {
        for (letter, base) in script.nukta {
            if has(letter) && has(base) {
                put("nukt", &[g(base), g("nukta")], g(letter));
            }
        }
    }
    if !has_halant {
        // Everything below is built on the virama.
        return;
    }

    // rphf and blwf: ra + halant → reph; halant + ra → below-base rakar.
    if has("ra") && has("reph") {
        put("rphf", &[g("ra"), halant.clone()], g("reph"));
    }
    if has("ra") && has("rakar") {
        put("blwf", &[halant.clone(), g("ra")], g("rakar"));
    }

    // The consonants with a dead form: `ka` + halant → `k`.
    let suffix_part = format!("-{suffix}");
    let bases: Vec<&str> = exporting
        .iter()
        .filter_map(|n| n.strip_suffix(suffix_part.as_str()))
        .filter(|b| !b.contains('_') && !b.contains('.'))
        .collect();
    for base in &bases {
        let Some(dead) = base.strip_suffix('a') else {
            continue;
        };
        // `a` and `aa` are vowels, not consonants.
        if dead.is_empty() || dead == "a" || !has(dead) {
            continue;
        }
        put(script.dead_form, &[g(base), halant.clone()], g(dead));
    }

    // Ligatures: `k_ssa`, `t_ta`, `pa_ra`, `p_ra`, `ba_aaMatra`.
    for base in &bases_with_parts(exporting, &suffix_part) {
        let parts: Vec<&str> = base.split('_').collect();
        let lig = g(base);
        let Some((last, init)) = parts.split_last() else {
            continue;
        };
        if init.is_empty() {
            continue;
        }
        if last.ends_with("Matra") {
            // Consonant + vowel sign.
            if init.len() == 1 && has(init[0]) && has(last) {
                put(matra_feature(last), &[g(init[0]), g(last)], lig);
            }
            continue;
        }
        if *last == "ra" && init.len() == 1 {
            let c = init[0];
            if has(c) && c.ends_with('a') {
                // pa_ra: consonant + halant + ra (rakar form).
                put("rkrf", &[g(c), halant.clone(), g("ra")], lig);
                continue;
            }
            let full = format!("{c}a_ra");
            if has(&full) {
                // p_ra: the half form of pa_ra.
                put(script.dead_form, &[g(&full), halant.clone()], lig);
                continue;
            }
        }
        // A conjunct: each leading part is a half form (`t`, its consonant `ta`) or
        // a full consonant with no half form (`dda`), then a full consonant.
        let leading: Option<Vec<(String, bool)>> = init
            .iter()
            .map(|p| {
                let full = format!("{p}a");
                if has(&full) {
                    Some((full, has(p)))
                } else if p.ends_with('a') && has(p) {
                    Some((p.to_string(), false))
                } else {
                    None
                }
            })
            .collect();
        let Some(leading) = leading else {
            continue;
        };
        if !has(last) {
            continue;
        }
        let akhand = init.len() == 1 && AKHAND.contains(&(init[0], *last));
        if leading.iter().all(|(_, half)| *half) && !akhand {
            // After `half`, the shaper sees half forms then the consonant.
            let mut seq: Vec<String> = init.iter().map(|h| g(h)).collect();
            seq.push(g(last));
            put("cjct", &seq, lig);
        } else {
            let mut seq = Vec::new();
            for (consonant, _) in &leading {
                seq.push(g(consonant));
                seq.push(halant.clone());
            }
            seq.push(g(last));
            put("akhn", &seq, lig);
        }
    }
}

/// The names (without suffix) of this script's `_` ligatures.
fn bases_with_parts(exporting: &BTreeSet<&str>, suffix_part: &str) -> Vec<String> {
    exporting
        .iter()
        .filter_map(|n| n.strip_suffix(suffix_part))
        .filter(|b| b.contains('_') && !b.contains('.'))
        .map(str::to_string)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Glyph;

    fn font(names: &[&str]) -> Font {
        let mut f = Font::new("Test", std::iter::empty());
        for n in names {
            f.glyphs.push(Glyph::new(n.to_string(), vec![]));
        }
        f
    }

    fn block(f: &Font, tag: &str) -> Vec<String> {
        collect(f).0.remove(tag).unwrap_or_default()
    }

    #[test]
    fn devanagari_akhand_reph_rakar_half_and_nukta() {
        let f = font(&[
            "ka-deva",
            "ssa-deva",
            "halant-deva",
            "k_ssa-deva",
            "ra-deva",
            "reph-deva",
            "rakar-deva",
            "k-deva",
            "nukta-deva",
            "qa-deva",
            "ja-deva",
            "nya-deva",
            "j_nya-deva",
        ]);
        assert_eq!(
            block(&f, "akhn"),
            vec![
                "  sub ja-deva halant-deva nya-deva by j_nya-deva;",
                "  sub ka-deva halant-deva ssa-deva by k_ssa-deva;",
            ]
        );
        assert_eq!(
            block(&f, "rphf"),
            vec!["  sub ra-deva halant-deva by reph-deva;"]
        );
        assert_eq!(
            block(&f, "blwf"),
            vec!["  sub halant-deva ra-deva by rakar-deva;"]
        );
        assert_eq!(
            block(&f, "half"),
            vec!["  sub ka-deva halant-deva by k-deva;"]
        );
        assert_eq!(
            block(&f, "nukt"),
            vec!["  sub ka-deva nukta-deva by qa-deva;"]
        );
        assert_eq!(collect(&f).1, ["dev2", "deva"].into());
    }

    #[test]
    fn conjuncts_use_half_forms_when_they_exist() {
        let f = font(&[
            "ta-deva",
            "t-deva",
            "halant-deva",
            "t_ta-deva",
            "dda-deva",
            "dda_dda-deva",
        ]);
        assert_eq!(
            block(&f, "cjct"),
            vec!["  sub t-deva ta-deva by t_ta-deva;"]
        );
        // dda has no half form (a hanging consonant): the full sequence instead.
        assert_eq!(
            block(&f, "akhn"),
            vec!["  sub dda-deva halant-deva dda-deva by dda_dda-deva;"]
        );
    }

    #[test]
    fn rakar_ligatures_and_their_half_forms() {
        let f = font(&[
            "pa-deva",
            "ra-deva",
            "halant-deva",
            "pa_ra-deva",
            "p_ra-deva",
        ]);
        assert_eq!(
            block(&f, "rkrf"),
            vec!["  sub pa-deva halant-deva ra-deva by pa_ra-deva;"]
        );
        assert_eq!(
            block(&f, "half"),
            vec!["  sub pa_ra-deva halant-deva by p_ra-deva;"]
        );
    }

    #[test]
    fn vowel_sign_ligatures_go_by_position_and_south_indic_uses_haln() {
        let f = font(&[
            "ba-kannada",
            "aaMatra-kannada",
            "ba_aaMatra-kannada",
            "uMatra-kannada",
            "ba_uMatra-kannada",
            "halant-kannada",
            "k-kannada",
            "ka-kannada",
        ]);
        assert_eq!(
            block(&f, "psts"),
            vec!["  sub ba-kannada aaMatra-kannada by ba_aaMatra-kannada;"]
        );
        assert_eq!(
            block(&f, "blws"),
            vec!["  sub ba-kannada uMatra-kannada by ba_uMatra-kannada;"]
        );
        assert_eq!(
            block(&f, "haln"),
            vec!["  sub ka-kannada halant-kannada by k-kannada;"]
        );
        assert!(block(&f, "half").is_empty());
        assert_eq!(collect(&f).1, ["knd2", "knda"].into());
    }

    #[test]
    fn no_virama_means_no_conjunct_features() {
        let f = font(&[
            "ka-deva",
            "ssa-deva",
            "k_ssa-deva",
            "k-deva",
            "nukta-deva",
            "qa-deva",
        ]);
        let (blocks, _) = collect(&f);
        assert_eq!(
            blocks.keys().collect::<Vec<_>>(),
            vec!["nukt"],
            "nukta needs no virama"
        );
    }

    #[test]
    fn vowels_and_non_exporting_glyphs_are_left_out() {
        let mut f = font(&["a-deva", "aa-deva", "halant-deva", "ka-deva", "k-deva"]);
        f.glyphs
            .iter_mut()
            .find(|g| g.name == "k-deva")
            .unwrap()
            .export = false;
        assert!(collect(&f).0.is_empty());
        assert!(collect(&f).1.is_empty());
    }

    #[test]
    fn bengali_long_and_short_suffixes() {
        let f = font(&[
            "ka-bengali",
            "k-bengali",
            "halant-bengali",
            "ka-beng",
            "k-beng",
            "halant-beng",
        ]);
        assert_eq!(block(&f, "half").len(), 2);
        assert_eq!(collect(&f).1, ["beng", "bng2"].into());
    }
}
