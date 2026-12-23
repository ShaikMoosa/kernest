//! SMO-66 · Feature code from a compiled font's GSUB table (Handbook 7.3.4).
//!
//! Each GSUB lookup becomes a named `lookup` block (with its lookup flags) and each
//! feature lists the lookups it uses, per script and language where they differ.
//! Single, multiple, alternate, ligature, contextual, chained contextual and reverse
//! chaining substitutions are written as feature code that compiles back to the same
//! rules. GPOS pair and mark lookups are already brought in as kerning and anchors
//! (Kernest writes `kern` and `mark` from those), so they aren't repeated here; other
//! GPOS lookups, and the odd rule that can't be written back, are listed as comments.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use skrifa::raw::tables::gsub::{SingleSubst, SubstitutionSubtables};
use skrifa::raw::tables::layout::{
    ChainedSequenceContext, ClassDef, CoverageTable, LookupFlag, SequenceContext,
    SequenceLookupRecord,
};
use skrifa::raw::TableProvider;
use skrifa::{FontRef, GlyphId, MetadataProvider};

/// Words feature code reserves: a glyph with such a name is escaped with `\`.
const KEYWORDS: &[&str] = &[
    "anchor",
    "anonymous",
    "by",
    "contour",
    "cursive",
    "device",
    "enum",
    "exclude_dflt",
    "feature",
    "from",
    "ignore",
    "include",
    "include_dflt",
    "language",
    "languagesystem",
    "lookup",
    "lookupflag",
    "mark",
    "markClass",
    "nameid",
    "NULL",
    "parameters",
    "pos",
    "position",
    "required",
    "rsub",
    "reversesub",
    "script",
    "sub",
    "substitute",
    "subtable",
    "table",
    "useExtension",
    "valueRecordDef",
];

/// Glyph names by glyph id, escaped for feature code.
struct Names(HashMap<u32, String>);

impl Names {
    fn new(font: &FontRef) -> Self {
        let names = font.glyph_names();
        let count = font.maxp().map(|m| m.num_glyphs()).unwrap_or(0) as u32;
        Names(
            (0..count)
                .map(|gid| {
                    let name = names
                        .get(GlyphId::new(gid))
                        .map(|n| n.as_str().to_string())
                        .unwrap_or_else(|| format!("gid{gid}"));
                    let esc = if KEYWORDS.contains(&name.as_str()) {
                        format!("\\{name}")
                    } else {
                        name
                    };
                    (gid, esc)
                })
                .collect(),
        )
    }

    fn of(&self, gid: impl Into<u32>) -> String {
        let gid = gid.into();
        self.0
            .get(&gid)
            .cloned()
            .unwrap_or_else(|| format!("gid{gid}"))
    }

    /// A glyph, or a bracketed class of several.
    fn class(&self, gids: &[u32]) -> String {
        match gids {
            [one] => self.of(*one),
            _ => format!(
                "[{}]",
                gids.iter()
                    .map(|g| self.of(*g))
                    .collect::<Vec<_>>()
                    .join(" ")
            ),
        }
    }
}

fn coverage_gids(c: &CoverageTable) -> Vec<u32> {
    c.iter().map(|g| g.to_u32()).collect()
}

/// The glyphs a class definition puts in `class` (class 0 is "every other glyph" and
/// can't be listed this way).
fn class_members(cd: &ClassDef, class: u16) -> Vec<u32> {
    let mut v: Vec<u32> = cd
        .iter()
        .filter(|(_, c)| *c == class)
        .map(|(g, _)| g.to_u32())
        .collect();
    v.sort_unstable();
    v
}

fn lookup_name(index: u16) -> String {
    format!("GSUB_{index}")
}

/// The decompiled code and notes for the import report.
pub struct Decompiled {
    pub code: String,
    pub notes: Vec<String>,
}

/// Feature code for the font's GSUB, or an empty string when it has none.
pub fn decompile(font: &FontRef) -> Decompiled {
    let mut notes = Vec::new();
    let Ok(gsub) = font.gsub() else {
        return Decompiled {
            code: gpos_comments(font, &mut notes),
            notes,
        };
    };
    let names = Names::new(font);
    let mut out = String::new();
    let mut skipped_rules = 0usize;

    // Language systems: every script and language GSUB or GPOS registers.
    let mut systems: BTreeSet<(String, String)> = BTreeSet::new();
    // The language systems GSUB itself registers features for.
    let mut gsub_systems: BTreeSet<(String, String)> = BTreeSet::new();
    let mut features: BTreeMap<String, BTreeMap<(String, String), Vec<u16>>> = BTreeMap::new();
    if let (Ok(scripts), Ok(feature_list)) = (gsub.script_list(), gsub.feature_list()) {
        let records = feature_list.feature_records();
        for sr in scripts.script_records() {
            let script_tag = sr.script_tag().to_string();
            let Ok(script) = sr.script(scripts.offset_data()) else {
                continue;
            };
            let mut langs: Vec<(String, skrifa::raw::tables::layout::LangSys)> = Vec::new();
            if let Some(Ok(d)) = script.default_lang_sys() {
                langs.push(("dflt".into(), d));
            }
            for lr in script.lang_sys_records() {
                if let Ok(l) = lr.lang_sys(script.offset_data()) {
                    langs.push((lr.lang_sys_tag().to_string().trim().to_string(), l));
                }
            }
            for (lang, ls) in langs {
                systems.insert((script_tag.clone(), lang.clone()));
                gsub_systems.insert((script_tag.clone(), lang.clone()));
                let mut indices: Vec<u16> = ls.feature_indices().iter().map(|i| i.get()).collect();
                if ls.required_feature_index() != 0xFFFF {
                    indices.push(ls.required_feature_index());
                }
                for fi in indices {
                    let Some(rec) = records.get(fi as usize) else {
                        continue;
                    };
                    let Ok(feature) = rec.feature(feature_list.offset_data()) else {
                        continue;
                    };
                    let lookups: Vec<u16> = feature
                        .lookup_list_indices()
                        .iter()
                        .map(|i| i.get())
                        .collect();
                    features
                        .entry(rec.feature_tag().to_string())
                        .or_default()
                        .entry((script_tag.clone(), lang.clone()))
                        .or_default()
                        .extend(lookups);
                }
            }
        }
    }
    if let Ok(gpos) = font.gpos() {
        if let Ok(scripts) = gpos.script_list() {
            for sr in scripts.script_records() {
                let Ok(script) = sr.script(scripts.offset_data()) else {
                    continue;
                };
                if script.default_lang_sys().is_some() {
                    systems.insert((sr.script_tag().to_string(), "dflt".into()));
                }
                for lr in script.lang_sys_records() {
                    systems.insert((
                        sr.script_tag().to_string(),
                        lr.lang_sys_tag().to_string().trim().to_string(),
                    ));
                }
            }
        }
    }
    // DFLT first, as feature code requires.
    let mut ordered: Vec<&(String, String)> = systems.iter().filter(|(s, _)| s == "DFLT").collect();
    ordered.extend(systems.iter().filter(|(s, _)| s != "DFLT"));
    if !ordered.is_empty() {
        out.push_str("# Decompiled from the font's GSUB table when it was opened.\n");
        for (s, l) in ordered {
            out.push_str(&format!("languagesystem {s} {l};\n"));
        }
        out.push('\n');
    }

    // Classes the lookup flags need (GDEF mark attachment classes and mark sets).
    let gdef = font.gdef().ok();
    let mut flag_classes: BTreeMap<String, Vec<u32>> = BTreeMap::new();

    // Lookups, as named blocks.
    let mut bodies: Vec<Option<String>> = Vec::new();
    if let Ok(list) = gsub.lookup_list() {
        for lookup in list.lookups().iter() {
            let Ok(lookup) = lookup else {
                bodies.push(None);
                continue;
            };
            let mut body = String::new();
            let flag = lookup.lookup_flag();
            let flag_line = flag_text(
                flag,
                lookup.mark_filtering_set(),
                gdef.as_ref(),
                &names,
                &mut flag_classes,
            );
            if let Some(f) = flag_line {
                body.push_str(&format!("    lookupflag {f};\n"));
            }
            match lookup.subtables() {
                Ok(SubstitutionSubtables::Single(subs)) => {
                    for sub in subs.iter().flatten() {
                        match sub {
                            SingleSubst::Format1(t) => {
                                let Ok(cov) = t.coverage() else { continue };
                                let delta = t.delta_glyph_id() as i32;
                                for g in cov.iter() {
                                    let to = (g.to_u32() as i32 + delta).rem_euclid(65536) as u32;
                                    body.push_str(&format!(
                                        "    sub {} by {};\n",
                                        names.of(g.to_u32()),
                                        names.of(to)
                                    ));
                                }
                            }
                            SingleSubst::Format2(t) => {
                                let Ok(cov) = t.coverage() else { continue };
                                for (g, to) in cov.iter().zip(t.substitute_glyph_ids()) {
                                    body.push_str(&format!(
                                        "    sub {} by {};\n",
                                        names.of(g.to_u32()),
                                        names.of(to.get().to_u32())
                                    ));
                                }
                            }
                        }
                    }
                }
                Ok(SubstitutionSubtables::Multiple(subs)) => {
                    for t in subs.iter().flatten() {
                        let Ok(cov) = t.coverage() else { continue };
                        for (g, seq) in cov.iter().zip(t.sequences().iter()) {
                            let Ok(seq) = seq else { continue };
                            let to: Vec<String> = seq
                                .substitute_glyph_ids()
                                .iter()
                                .map(|x| names.of(x.get().to_u32()))
                                .collect();
                            body.push_str(&format!(
                                "    sub {} by {};\n",
                                names.of(g.to_u32()),
                                to.join(" ")
                            ));
                        }
                    }
                }
                Ok(SubstitutionSubtables::Alternate(subs)) => {
                    for t in subs.iter().flatten() {
                        let Ok(cov) = t.coverage() else { continue };
                        for (g, set) in cov.iter().zip(t.alternate_sets().iter()) {
                            let Ok(set) = set else { continue };
                            let alts: Vec<u32> = set
                                .alternate_glyph_ids()
                                .iter()
                                .map(|x| x.get().to_u32())
                                .collect();
                            body.push_str(&format!(
                                "    sub {} from [{}];\n",
                                names.of(g.to_u32()),
                                alts.iter()
                                    .map(|a| names.of(*a))
                                    .collect::<Vec<_>>()
                                    .join(" ")
                            ));
                        }
                    }
                }
                Ok(SubstitutionSubtables::Ligature(subs)) => {
                    for t in subs.iter().flatten() {
                        let Ok(cov) = t.coverage() else { continue };
                        for (g, set) in cov.iter().zip(t.ligature_sets().iter()) {
                            let Ok(set) = set else { continue };
                            for lig in set.ligatures().iter().flatten() {
                                let mut parts = vec![names.of(g.to_u32())];
                                parts.extend(
                                    lig.component_glyph_ids()
                                        .iter()
                                        .map(|x| names.of(x.get().to_u32())),
                                );
                                body.push_str(&format!(
                                    "    sub {} by {};\n",
                                    parts.join(" "),
                                    names.of(lig.ligature_glyph().to_u32())
                                ));
                            }
                        }
                    }
                }
                Ok(SubstitutionSubtables::Contextual(subs)) => {
                    for t in subs.iter().flatten() {
                        context_rules(&t, &names, &mut body, &mut skipped_rules);
                    }
                }
                Ok(SubstitutionSubtables::ChainContextual(subs)) => {
                    for t in subs.iter().flatten() {
                        chained_rules(&t, &names, &mut body, &mut skipped_rules);
                    }
                }
                Ok(SubstitutionSubtables::Reverse(subs)) => {
                    for t in subs.iter().flatten() {
                        let (Ok(cov),) = (t.coverage(),) else {
                            continue;
                        };
                        let back: Vec<String> = t
                            .backtrack_coverages()
                            .iter()
                            .flatten()
                            .map(|c| names.class(&coverage_gids(&c)))
                            .collect::<Vec<_>>()
                            .into_iter()
                            .rev()
                            .collect();
                        let ahead: Vec<String> = t
                            .lookahead_coverages()
                            .iter()
                            .flatten()
                            .map(|c| names.class(&coverage_gids(&c)))
                            .collect();
                        let input = coverage_gids(&cov);
                        let subs: Vec<u32> = t
                            .substitute_glyph_ids()
                            .iter()
                            .map(|x| x.get().to_u32())
                            .collect();
                        let mut rule = String::from("    rsub ");
                        for b in &back {
                            rule.push_str(b);
                            rule.push(' ');
                        }
                        rule.push_str(&format!("{}'", names.class(&input)));
                        for a in &ahead {
                            rule.push(' ');
                            rule.push_str(a);
                        }
                        rule.push_str(&format!(" by {};\n", names.class(&subs)));
                        body.push_str(&rule);
                    }
                }
                Ok(SubstitutionSubtables::EmptyExtension) | Err(_) => {}
            }
            drop_repeats(&mut body);
            if body
                .lines()
                .all(|l| l.trim_start().starts_with("lookupflag"))
            {
                body.push_str("    # (empty)\n");
            }
            bodies.push(Some(body));
        }
    }
    let used: BTreeSet<u16> = features
        .values()
        .flat_map(|per| per.values().flatten().copied())
        .collect();
    let mut blocks = Blocks::new(&bodies, &used);
    for i in 0..bodies.len() {
        blocks.define(i as u16, lookup_name(i as u16));
    }
    for (name, gids) in &flag_classes {
        let members: Vec<String> = gids.iter().map(|g| names.of(*g)).collect();
        out.push_str(&format!("@{name} = [{}];\n", members.join(" ")));
    }
    if !flag_classes.is_empty() {
        out.push('\n');
    }
    out.push_str(&blocks.code);

    // Features: the lookups each uses; per script and language only where they differ.
    for (tag, per) in &features {
        out.push_str(&format!("feature {tag} {{\n"));
        // The same lookups in every language system: one plain list. Otherwise each
        // script and language that has the feature gets its own section, so a
        // language-only feature such as Turkish `locl` stays where it was.
        let distinct: BTreeSet<&Vec<u16>> = per.values().collect();
        if distinct.len() == 1 && per.len() == gsub_systems.len() {
            for l in distinct.into_iter().next().into_iter().flatten() {
                out.push_str(&format!("    lookup {};\n", lookup_name(*l)));
            }
        } else {
            let mut by_script: BTreeMap<&String, Vec<(&String, &Vec<u16>)>> = BTreeMap::new();
            for ((s, l), lookups) in per {
                by_script.entry(s).or_default().push((l, lookups));
            }
            for (script, langs) in by_script {
                out.push_str(&format!("    script {script};\n"));
                // `script` alone selects its default language: nothing for dflt to
                // add unless the default language has the feature.
                // The default language first; the others list all their lookups.
                let mut langs = langs;
                langs.sort_by_key(|(l, _)| *l != "dflt");
                for (lang, lookups) in langs {
                    if lang == "dflt" {
                        out.push_str("    language dflt;\n");
                    } else {
                        out.push_str(&format!("    language {lang} exclude_dflt;\n"));
                    }
                    for l in lookups {
                        out.push_str(&format!("        lookup {};\n", lookup_name(*l)));
                    }
                }
            }
        }
        out.push_str(&format!("}} {tag};\n\n"));
    }
    out.push_str(&gpos_comments(font, &mut notes));
    if blocks.left_out > 0 {
        notes.push(format!(
            "Contextual substitution rules that call a lookup feature code can't name were left out as comments: {}.",
            blocks.left_out
        ));
    }
    if skipped_rules == 1 {
        notes.push("1 contextual substitution rule used class 0 (every other glyph) and was left out as a comment.".into());
    } else if skipped_rules > 1 {
        notes.push(format!(
            "{skipped_rules} contextual substitution rules used class 0 (every other glyph) and were left out as comments."
        ));
    }
    if features.len() == 1 {
        notes.push(
            "Feature code was decompiled from GSUB: 1 feature. Check it in Font settings › Features."
                .into(),
        );
    } else if features.len() > 1 {
        notes.push(format!(
            "Feature code was decompiled from GSUB: {} features. Check it in Font settings › Features.",
            features.len()
        ));
    }
    Decompiled { code: out, notes }
}

/// Removes a substitution for glyphs an earlier rule of the lookup already takes.
/// The font never applies it (the first match wins), and the compiler rejects it.
fn drop_repeats(body: &mut String) {
    let mut taken = BTreeSet::new();
    *body = body
        .lines()
        .filter(|line| {
            let rule = line.strip_prefix("    sub ");
            let input = rule.and_then(|r| r.split_once(" by ").or_else(|| r.split_once(" from ")));
            input.is_none_or(|(input, _)| taken.insert(input.to_string()))
        })
        .flat_map(|line| [line, "\n"])
        .collect();
}

/// How deep contextual lookups may call one another before a rule is left out.
const MAX_NESTING: usize = 64;

/// The named lookup blocks, written so that each lookup a rule calls is defined
/// above it, as feature code requires. Lookups apply in the order they're defined,
/// so the ones features use keep the font's order: a lookup that only rules call
/// moves up, and one a feature also uses is repeated as `…_inner` for the rules.
struct Blocks<'a> {
    bodies: &'a [Option<String>],
    used: &'a BTreeSet<u16>,
    defined: BTreeSet<String>,
    open: BTreeSet<u16>,
    code: String,
    left_out: usize,
}

impl<'a> Blocks<'a> {
    fn new(bodies: &'a [Option<String>], used: &'a BTreeSet<u16>) -> Self {
        Blocks {
            bodies,
            used,
            defined: BTreeSet::new(),
            open: BTreeSet::new(),
            code: String::new(),
            left_out: 0,
        }
    }

    /// Writes lookup `index` as `name`, after whatever it calls.
    fn define(&mut self, index: u16, name: String) {
        if self.defined.contains(&name) {
            return;
        }
        let bodies = self.bodies;
        let Some(Some(body)) = bodies.get(usize::from(index)) else {
            return;
        };
        self.open.insert(index);
        let mut out = String::new();
        for line in body.lines() {
            match self.resolve(line) {
                Some(line) => out.push_str(&line),
                None => {
                    self.left_out += 1;
                    out.push_str("    # (a rule calling an unavailable lookup was left out)");
                }
            }
            out.push('\n');
        }
        self.open.remove(&index);
        self.code
            .push_str(&format!("lookup {name} {{\n{out}}} {name};\n\n"));
        self.defined.insert(name);
    }

    /// A rule with the lookups it calls defined and named; `None` if one can't be
    /// (it's missing, or the lookups call each other in a circle).
    fn resolve(&mut self, line: &str) -> Option<String> {
        let mut parts = line.split("lookup GSUB_");
        let mut out = parts.next().unwrap_or_default().to_string();
        for part in parts {
            let digits = part.find(|c: char| !c.is_ascii_digit());
            let (number, rest) = part.split_at(digits.unwrap_or(part.len()));
            let index: u16 = number.parse().ok()?;
            let mut name = lookup_name(index);
            if !self.defined.contains(&name) {
                if self.open.contains(&index) || self.open.len() >= MAX_NESTING {
                    return None;
                }
                if self.used.contains(&index) {
                    name.push_str("_inner");
                }
                self.define(index, name.clone());
                if !self.defined.contains(&name) {
                    return None;
                }
            }
            out.push_str("lookup ");
            out.push_str(&name);
            out.push_str(rest);
        }
        Some(out)
    }
}

/// The `lookupflag` words for a lookup, defining any GDEF classes it needs.
fn flag_text(
    flag: LookupFlag,
    filter_set: Option<u16>,
    gdef: Option<&skrifa::raw::tables::gdef::Gdef>,
    _names: &Names,
    classes: &mut BTreeMap<String, Vec<u32>>,
) -> Option<String> {
    let mut words = Vec::new();
    if flag.contains(LookupFlag::RIGHT_TO_LEFT) {
        words.push("RightToLeft".to_string());
    }
    if flag.contains(LookupFlag::IGNORE_BASE_GLYPHS) {
        words.push("IgnoreBaseGlyphs".into());
    }
    if flag.contains(LookupFlag::IGNORE_LIGATURES) {
        words.push("IgnoreLigatures".into());
    }
    if flag.contains(LookupFlag::IGNORE_MARKS) {
        words.push("IgnoreMarks".into());
    }
    if let Some(class) = flag.mark_attachment_class().filter(|c| *c > 0) {
        if let Some(Some(Ok(cd))) = gdef.map(|g| g.mark_attach_class_def()) {
            let name = format!("GDEF_MarkAttach_{class}");
            classes
                .entry(name.clone())
                .or_insert_with(|| class_members(&cd, class));
            words.push(format!("MarkAttachmentType @{name}"));
        }
    }
    if flag.contains(LookupFlag::USE_MARK_FILTERING_SET) {
        if let (Some(set), Some(Some(Ok(sets)))) =
            (filter_set, gdef.map(|g| g.mark_glyph_sets_def()))
        {
            if let Ok(cov) = sets.coverages().get(set as usize) {
                let name = format!("GDEF_MarkSet_{set}");
                classes
                    .entry(name.clone())
                    .or_insert_with(|| coverage_gids(&cov));
                words.push(format!("UseMarkFilteringSet @{name}"));
            }
        }
    }
    (!words.is_empty()).then(|| words.join(" "))
}

/// One rule: `sub back… in1' lookup L in2' … ahead…;`, lookups at their input positions.
fn rule_text(
    back: &[String],
    input: &[String],
    ahead: &[String],
    records: &[SequenceLookupRecord],
) -> String {
    let mut parts: Vec<String> = back.to_vec();
    for (i, g) in input.iter().enumerate() {
        let mut item = format!("{g}'");
        for r in records.iter().filter(|r| r.sequence_index() as usize == i) {
            item.push_str(&format!(" lookup {}", lookup_name(r.lookup_list_index())));
        }
        parts.push(item);
    }
    parts.extend(ahead.iter().cloned());
    // A rule that applies no lookup is an exception: written as `ignore sub`.
    if records.is_empty() {
        format!("    ignore sub {};\n", parts.join(" "))
    } else {
        format!("    sub {};\n", parts.join(" "))
    }
}

fn context_rules(t: &SequenceContext, names: &Names, body: &mut String, skipped: &mut usize) {
    match t {
        SequenceContext::Format1(f) => {
            let Ok(cov) = f.coverage() else { return };
            for (first, set) in cov.iter().zip(f.seq_rule_sets().iter()) {
                let Some(Ok(set)) = set else { continue };
                for rule in set.seq_rules().iter().flatten() {
                    let mut input = vec![names.of(first.to_u32())];
                    input.extend(
                        rule.input_sequence()
                            .iter()
                            .map(|g| names.of(g.get().to_u32())),
                    );
                    body.push_str(&rule_text(&[], &input, &[], rule.seq_lookup_records()));
                }
            }
        }
        SequenceContext::Format2(f) => {
            let (Ok(cov), Ok(cd)) = (f.coverage(), f.class_def()) else {
                return;
            };
            let covered: BTreeSet<u32> = cov.iter().map(|g| g.to_u32()).collect();
            for (class, set) in f.class_seq_rule_sets().iter().enumerate() {
                let Some(Ok(set)) = set else { continue };
                for rule in set.class_seq_rules().iter().flatten() {
                    let mut classes = vec![class as u16];
                    classes.extend(rule.input_sequence().iter().map(|c| c.get()));
                    if classes.contains(&0) {
                        *skipped += 1;
                        body.push_str("    # (a rule using class 0 was left out)\n");
                        continue;
                    }
                    let mut first: Vec<u32> = class_members(&cd, classes[0]);
                    first.retain(|g| covered.contains(g));
                    let mut input = vec![names.class(&first)];
                    input.extend(
                        classes[1..]
                            .iter()
                            .map(|c| names.class(&class_members(&cd, *c))),
                    );
                    body.push_str(&rule_text(&[], &input, &[], rule.seq_lookup_records()));
                }
            }
        }
        SequenceContext::Format3(f) => {
            let input: Vec<String> = f
                .coverages()
                .iter()
                .flatten()
                .map(|c| names.class(&coverage_gids(&c)))
                .collect();
            body.push_str(&rule_text(&[], &input, &[], f.seq_lookup_records()));
        }
    }
}

fn chained_rules(
    t: &ChainedSequenceContext,
    names: &Names,
    body: &mut String,
    skipped: &mut usize,
) {
    match t {
        ChainedSequenceContext::Format1(f) => {
            let Ok(cov) = f.coverage() else { return };
            for (first, set) in cov.iter().zip(f.chained_seq_rule_sets().iter()) {
                let Some(Ok(set)) = set else { continue };
                for rule in set.chained_seq_rules().iter().flatten() {
                    let back: Vec<String> = rule
                        .backtrack_sequence()
                        .iter()
                        .rev()
                        .map(|g| names.of(g.get().to_u32()))
                        .collect();
                    let mut input = vec![names.of(first.to_u32())];
                    input.extend(
                        rule.input_sequence()
                            .iter()
                            .map(|g| names.of(g.get().to_u32())),
                    );
                    let ahead: Vec<String> = rule
                        .lookahead_sequence()
                        .iter()
                        .map(|g| names.of(g.get().to_u32()))
                        .collect();
                    body.push_str(&rule_text(&back, &input, &ahead, rule.seq_lookup_records()));
                }
            }
        }
        ChainedSequenceContext::Format2(f) => {
            let (Ok(cov), Ok(bcd), Ok(icd), Ok(lcd)) = (
                f.coverage(),
                f.backtrack_class_def(),
                f.input_class_def(),
                f.lookahead_class_def(),
            ) else {
                return;
            };
            let covered: BTreeSet<u32> = cov.iter().map(|g| g.to_u32()).collect();
            for (class, set) in f.chained_class_seq_rule_sets().iter().enumerate() {
                let Some(Ok(set)) = set else { continue };
                for rule in set.chained_class_seq_rules().iter().flatten() {
                    let back_c: Vec<u16> = rule
                        .backtrack_sequence()
                        .iter()
                        .rev()
                        .map(|c| c.get())
                        .collect();
                    let mut in_c = vec![class as u16];
                    in_c.extend(rule.input_sequence().iter().map(|c| c.get()));
                    let ahead_c: Vec<u16> =
                        rule.lookahead_sequence().iter().map(|c| c.get()).collect();
                    if back_c.contains(&0) || in_c.contains(&0) || ahead_c.contains(&0) {
                        *skipped += 1;
                        body.push_str("    # (a rule using class 0 was left out)\n");
                        continue;
                    }
                    let back: Vec<String> = back_c
                        .iter()
                        .map(|c| names.class(&class_members(&bcd, *c)))
                        .collect();
                    let mut first = class_members(&icd, in_c[0]);
                    first.retain(|g| covered.contains(g));
                    let mut input = vec![names.class(&first)];
                    input.extend(
                        in_c[1..]
                            .iter()
                            .map(|c| names.class(&class_members(&icd, *c))),
                    );
                    let ahead: Vec<String> = ahead_c
                        .iter()
                        .map(|c| names.class(&class_members(&lcd, *c)))
                        .collect();
                    body.push_str(&rule_text(&back, &input, &ahead, rule.seq_lookup_records()));
                }
            }
        }
        ChainedSequenceContext::Format3(f) => {
            let back: Vec<String> = f
                .backtrack_coverages()
                .iter()
                .flatten()
                .map(|c| names.class(&coverage_gids(&c)))
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            let input: Vec<String> = f
                .input_coverages()
                .iter()
                .flatten()
                .map(|c| names.class(&coverage_gids(&c)))
                .collect();
            let ahead: Vec<String> = f
                .lookahead_coverages()
                .iter()
                .flatten()
                .map(|c| names.class(&coverage_gids(&c)))
                .collect();
            body.push_str(&rule_text(&back, &input, &ahead, f.seq_lookup_records()));
        }
    }
}

/// Comments for GPOS features other than kerning and mark attachment, which import
/// as kerning and anchors.
fn gpos_comments(font: &FontRef, notes: &mut Vec<String>) -> String {
    let Ok(gpos) = font.gpos() else {
        return String::new();
    };
    let (Ok(list), Ok(lookups)) = (gpos.feature_list(), gpos.lookup_list()) else {
        return String::new();
    };
    let types: Vec<u16> = lookups
        .lookups()
        .iter()
        .map(|l| l.map(|l| l.lookup_type()).unwrap_or(0))
        .collect();
    // Pair (2), mark-to-base (4), mark-to-ligature (5) and mark-to-mark (6) come in
    // as kerning and anchors.
    let covered = |t: u16| matches!(t, 2 | 4 | 5 | 6);
    let mut left: BTreeMap<String, BTreeSet<u16>> = BTreeMap::new();
    for rec in list.feature_records() {
        let Ok(f) = rec.feature(list.offset_data()) else {
            continue;
        };
        for i in f.lookup_list_indices() {
            let t = types.get(i.get() as usize).copied().unwrap_or(0);
            if !covered(t) {
                left.entry(rec.feature_tag().to_string())
                    .or_default()
                    .insert(t);
            }
        }
    }
    if left.is_empty() {
        return String::new();
    }
    let mut out = String::from("# GPOS features not turned into feature code (kerning and mark\n# attachment were imported as kerning and anchors):\n");
    for (tag, ts) in &left {
        let ts: Vec<String> = ts.iter().map(|t| t.to_string()).collect();
        out.push_str(&format!("#   {tag}: lookup type {}\n", ts.join(", ")));
    }
    notes.push(format!(
        "GPOS features {} weren't decompiled (only kerning and mark attachment are imported).",
        left.keys().cloned().collect::<Vec<_>>().join(", ")
    ));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn written(bodies: &[&str], used: &[u16]) -> (String, usize) {
        let bodies: Vec<Option<String>> = bodies.iter().map(|b| Some(format!("{b}\n"))).collect();
        let used: BTreeSet<u16> = used.iter().copied().collect();
        let mut blocks = Blocks::new(&bodies, &used);
        for i in 0..bodies.len() {
            blocks.define(i as u16, lookup_name(i as u16));
        }
        (blocks.code, blocks.left_out)
    }

    #[test]
    fn a_called_lookup_is_defined_before_the_rule() {
        let (code, left_out) = written(
            &[
                "    sub a' lookup GSUB_1 b' lookup GSUB_2;",
                "    sub a by c;",
                "    sub b by d;",
            ],
            &[0, 2],
        );
        let at = |s: &str| code.find(s).unwrap_or_else(|| panic!("no {s} in {code}"));
        // Only the rule calls 1, so it moves up.
        assert!(at("lookup GSUB_1 {") < at("lookup GSUB_0 {"));
        // A feature uses 2: it stays after 0, and the rule calls a copy.
        assert!(at("lookup GSUB_2_inner {") < at("lookup GSUB_0 {"));
        assert!(at("lookup GSUB_2 {") > at("lookup GSUB_0 {"));
        at("sub a' lookup GSUB_1 b' lookup GSUB_2_inner;");
        assert_eq!(code.matches("lookup GSUB_1 {").count(), 1);
        assert_eq!(left_out, 0);
    }

    #[test]
    fn a_repeated_substitution_keeps_the_first() {
        let mut body =
            String::from("    sub f i by fi;\n    sub f l by fl;\n    sub f i by other;\n");
        drop_repeats(&mut body);
        assert_eq!(body, "    sub f i by fi;\n    sub f l by fl;\n");
    }

    #[test]
    fn lookups_calling_each_other_are_left_out() {
        let (code, left_out) = written(
            &[
                "    sub a' lookup GSUB_1;",
                "    sub b' lookup GSUB_0;",
                "    sub c' lookup GSUB_9;",
            ],
            &[0],
        );
        assert_eq!(left_out, 2, "{code}");
        assert!(!code.contains("GSUB_9;"));
    }
}
