//! Smart filters and list filters for the Font View sidebar.
//!
//! A smart filter is a rule tree (All/Any, with nested groups) evaluated against
//! every glyph; a list filter is a fixed set of glyph names, e.g. saved from a
//! selection. Filters are saved with the font. The module is called `smartfilter`
//! because `filters` already holds the outline operations.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::interpolate::check_glyph;
use crate::model::{Font, Glyph, Shape};

type R<T> = Result<T, String>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FilterKind {
    #[default]
    Smart,
    List,
}

/// A saved filter: smart filters use `rules`, list filters use `glyphs`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    pub name: String,
    #[serde(default)]
    pub kind: FilterKind,
    #[serde(default, skip_serializing_if = "RuleGroup::is_empty")]
    pub rules: RuleGroup,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub glyphs: Vec<String>,
    /// The sidebar folder this filter sits in (SMO-56); absent for the top level.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}

/// All/Any over rules and nested groups. An empty group matches every glyph.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleGroup {
    /// True means every rule must match (All); false means any (Any).
    #[serde(default = "yes")]
    pub all: bool,
    /// True means no rule may match (None); `all` is then ignored.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub none: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rules: Vec<Rule>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<RuleGroup>,
}

fn yes() -> bool {
    true
}

impl Default for RuleGroup {
    fn default() -> Self {
        Self {
            all: true,
            none: false,
            rules: Vec::new(),
            groups: Vec::new(),
        }
    }
}

impl RuleGroup {
    pub fn is_empty(&self) -> bool {
        self.rules.is_empty() && self.groups.is_empty()
    }
}

/// One condition. Boolean rules match when the property equals `value`, so
/// "has components" and "has no components" are the same rule with opposite values.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Rule {
    Category {
        value: String,
    },
    Subcategory {
        value: String,
    },
    Case {
        value: String,
    },
    Script {
        value: String,
    },
    HasComponents {
        value: bool,
    },
    HasAnchors {
        value: bool,
    },
    HasUnicode {
        value: bool,
    },
    Compatible {
        value: bool,
    },
    /// Compatible masters that would morph badly (see `interpolation_quality`).
    InterpolationWarnings {
        value: bool,
    },
    Export {
        value: bool,
    },
    MetricsKeysOutOfSync {
        value: bool,
    },
    ColorGlyph {
        value: bool,
    },
    SmartGlyph {
        value: bool,
    },
    NameContains {
        value: String,
    },
    NameStarts {
        value: String,
    },
    NameEnds {
        value: String,
    },
    TagsContain {
        value: String,
    },
    /// The master layers have this many paths.
    PathCount {
        value: String,
    },
    ComponentCount {
        value: String,
    },
    ContainsComponent {
        value: String,
    },
    HasHints {
        value: bool,
    },
    HasCorners {
        value: bool,
    },
    HasAnnotations {
        value: bool,
    },
    HasSpecialLayers {
        value: bool,
    },
    HasMetricsKeys {
        value: bool,
    },
    HasKerningGroups {
        value: bool,
    },
    AutoAligned {
        value: bool,
    },
    /// The glyph's colour label, 0–11.
    ColorLabel {
        value: String,
    },
    /// A glyph predicate, as between `$[` and `]` in feature code.
    Predicate {
        value: String,
    },
}

impl Rule {
    /// Rules that older versions of Kernest can't read.
    pub fn is_new(&self) -> bool {
        matches!(
            self,
            Rule::PathCount { .. }
                | Rule::ComponentCount { .. }
                | Rule::ContainsComponent { .. }
                | Rule::HasHints { .. }
                | Rule::HasCorners { .. }
                | Rule::HasAnnotations { .. }
                | Rule::HasSpecialLayers { .. }
                | Rule::HasMetricsKeys { .. }
                | Rule::HasKerningGroups { .. }
                | Rule::AutoAligned { .. }
                | Rule::ColorLabel { .. }
                | Rule::Predicate { .. }
        )
    }
}

impl RuleGroup {
    /// Whether the group or one inside it needs the newer file format.
    pub fn is_new(&self) -> bool {
        self.none
            || self.rules.iter().any(Rule::is_new)
            || self.groups.iter().any(RuleGroup::is_new)
    }
}

/// Whether `glyph` matches `filter` in `font`.
pub fn matches(font: &Font, glyph: &Glyph, filter: &Filter) -> bool {
    Context::new(font, filter).matches(glyph, filter)
}

/// The names of the glyphs that match, in glyph order.
pub fn evaluate(font: &Font, filter: &Filter) -> Vec<String> {
    let ctx = Context::new(font, filter);
    font.glyphs
        .iter()
        .filter(|g| ctx.matches(g, filter))
        .map(|g| g.name.clone())
        .collect()
}

/// Replaces the font's filters. Names are trimmed and must be unique.
pub fn set_filters(font: &Font, filters: Vec<Filter>) -> R<Font> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(filters.len());
    for mut f in filters {
        f.name = f.name.trim().to_string();
        if f.name.is_empty() {
            return Err("Every filter needs a name.".into());
        }
        // A blank folder puts the filter back at the top level of the sidebar.
        f.folder = f
            .folder
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty());
        if !seen.insert(f.name.to_lowercase()) {
            return Err(format!("Two filters can't both be called \"{}\".", f.name));
        }
        check_predicates(font, &f.rules)?;
        out.push(f);
    }
    let mut font = font.clone();
    font.filters = out;
    Ok(font)
}

/// Evaluating "metrics keys out of sync" against many glyphs would clone the font
/// per glyph; instead the keys are applied once, in dependency order, and each
/// glyph is compared with its updated copy.
struct Context<'a> {
    font: &'a Font,
    applied: Option<Font>,
    /// The glyphs each predicate rule matches, worked out once.
    predicates: HashMap<String, HashSet<String>>,
}

impl<'a> Context<'a> {
    fn new(font: &'a Font, filter: &Filter) -> Self {
        let needed = filter.kind == FilterKind::Smart && uses_sync(&filter.rules);
        let mut predicates = HashMap::new();
        if filter.kind == FilterKind::Smart {
            collect_predicates(font, &filter.rules, &mut predicates);
        }
        Self {
            font,
            applied: needed.then(|| crate::metricskeys::apply_all(font).0),
            predicates,
        }
    }

    fn matches(&self, g: &Glyph, filter: &Filter) -> bool {
        match filter.kind {
            FilterKind::List => filter.glyphs.iter().any(|n| n == &g.name),
            FilterKind::Smart => self.group(g, &filter.rules),
        }
    }

    fn group(&self, g: &Glyph, group: &RuleGroup) -> bool {
        let mut results = group
            .rules
            .iter()
            .map(|r| self.rule(g, r))
            .chain(group.groups.iter().map(|sub| self.group(g, sub)));
        if group.none {
            !results.any(|b| b)
        } else if group.all {
            results.all(|b| b)
        } else {
            results.any(|b| b)
        }
    }

    fn rule(&self, g: &Glyph, rule: &Rule) -> bool {
        match rule {
            Rule::Category { value } => g.category().label() == value,
            Rule::Subcategory { value } => g.subcategory() == *value,
            Rule::Case { value } => g.category().label() == value,
            Rule::Script { value } => g.script() == *value,
            Rule::HasComponents { value } => {
                g.layers.iter().any(|l| {
                    l.shapes
                        .iter()
                        .any(|s| matches!(s, Shape::Component { .. }))
                }) == *value
            }
            Rule::HasAnchors { value } => g.layers.iter().any(|l| !l.anchors.is_empty()) == *value,
            Rule::HasUnicode { value } => (!g.unicodes.is_empty()) == *value,
            Rule::Compatible { value } => check_glyph(self.font, &g.name).is_empty() == *value,
            Rule::InterpolationWarnings { value } => {
                crate::interpolation_quality::has_warnings(self.font, &g.name) == *value
            }
            Rule::Export { value } => g.export == *value,
            Rule::MetricsKeysOutOfSync { value } => self.out_of_sync(g) == *value,
            Rule::ColorGlyph { value } => g.is_color() == *value,
            Rule::SmartGlyph { value } => g.is_smart() == *value,
            Rule::NameContains { value } => contains(&g.name, value),
            Rule::NameStarts { value } => g.name.to_lowercase().starts_with(&value.to_lowercase()),
            Rule::NameEnds { value } => g.name.to_lowercase().ends_with(&value.to_lowercase()),
            Rule::TagsContain { value } => g.tags.iter().any(|t| contains(t, value)),
            Rule::PathCount { value } => count(g, false) == value.trim().parse().ok(),
            Rule::ComponentCount { value } => count(g, true) == value.trim().parse().ok(),
            Rule::ContainsComponent { value } => g.layers.iter().any(|l| {
                l.shapes
                    .iter()
                    .any(|s| matches!(s, Shape::Component { base, .. } if base == value.trim()))
            }),
            Rule::HasHints { value } => {
                g.layers
                    .iter()
                    .any(|l| !l.hints.is_empty() || !l.tt_hints.is_empty())
                    == *value
            }
            Rule::HasCorners { value } => g.layers.iter().any(|l| !l.parts.is_empty()) == *value,
            Rule::HasAnnotations { value } => {
                g.layers.iter().any(|l| !l.annotations.is_empty()) == *value
            }
            Rule::HasSpecialLayers { value } => {
                g.layers
                    .iter()
                    .any(|l| l.location.is_some() || !l.bracket.is_empty() || l.color.is_some())
                    == *value
            }
            Rule::HasMetricsKeys { value } => {
                g.layers.iter().any(|l| {
                    let k = &l.metrics_keys;
                    k.left.is_some() || k.right.is_some() || k.width.is_some()
                }) == *value
            }
            Rule::HasKerningGroups { value } => {
                (g.left_group.is_some() || g.right_group.is_some()) == *value
            }
            Rule::AutoAligned { value } => {
                let mut aligned = g
                    .layers
                    .iter()
                    .flat_map(|l| &l.shapes)
                    .filter_map(|s| match s {
                        Shape::Component { align, .. } => Some(*align),
                        _ => None,
                    });
                aligned
                    .next()
                    .is_some_and(|first| first && aligned.all(|a| a))
                    == *value
            }
            Rule::ColorLabel { value } => {
                matches!(g.color_label, Some(crate::model::ColorLabel::Index(i)) if Ok(i) == value.trim().parse())
            }
            Rule::Predicate { value } => self
                .predicates
                .get(value)
                .is_some_and(|names| names.contains(&g.name)),
        }
    }

    fn out_of_sync(&self, g: &Glyph) -> bool {
        self.applied
            .as_ref()
            .is_some_and(|f| f.glyph(&g.name).is_some_and(|a| a.layers != g.layers))
    }
}

/// The paths or components of the glyph's first layer (its first master).
fn count(g: &Glyph, components: bool) -> Option<usize> {
    let layer = g.layers.first()?;
    Some(
        layer
            .shapes
            .iter()
            .filter(|s| matches!(s, Shape::Component { .. }) == components)
            .count(),
    )
}

fn collect_predicates(font: &Font, group: &RuleGroup, out: &mut HashMap<String, HashSet<String>>) {
    for rule in &group.rules {
        if let Rule::Predicate { value } = rule {
            // A predicate that can't be read matches nothing; `set_filters` says why.
            let names = crate::featuretokens::predicate_glyphs(font, value).unwrap_or_default();
            out.insert(value.clone(), names.into_iter().collect());
        }
    }
    for sub in &group.groups {
        collect_predicates(font, sub, out);
    }
}

/// Says why a predicate rule can't be read.
pub fn check_predicates(font: &Font, group: &RuleGroup) -> R<()> {
    for rule in &group.rules {
        if let Rule::Predicate { value } = rule {
            if !value.trim().is_empty() {
                crate::featuretokens::predicate_glyphs(font, value)?;
            }
        }
    }
    group
        .groups
        .iter()
        .try_for_each(|g| check_predicates(font, g))
}

fn contains(haystack: &str, needle: &str) -> bool {
    haystack.to_lowercase().contains(&needle.to_lowercase())
}

fn uses_sync(group: &RuleGroup) -> bool {
    group
        .rules
        .iter()
        .any(|r| matches!(r, Rule::MetricsKeysOutOfSync { .. }))
        || group.groups.iter().any(uses_sync)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{MetricsKeys, IDENTITY};
    use crate::sample::sample_font;

    fn smart(name: &str, rules: Vec<Rule>) -> Filter {
        Filter {
            name: name.into(),
            kind: FilterKind::Smart,
            rules: RuleGroup {
                rules,
                ..Default::default()
            },
            glyphs: Vec::new(),
            folder: None,
        }
    }

    #[test]
    fn newer_rules_and_a_none_group() {
        let mut font = sample_font();
        font.glyph_mut("H").unwrap().left_group = Some("H".into());
        let names = |rule: Rule| evaluate(&font, &smart("t", vec![rule]));
        assert_eq!(names(Rule::HasKerningGroups { value: true }), ["H"]);
        assert!(names(Rule::PathCount { value: "3".into() }).contains(&"H".to_string()));
        assert!(names(Rule::PathCount { value: "x".into() }).is_empty());
        assert!(names(Rule::Predicate {
            value: "name == \"H\"".into()
        })
        .contains(&"H".to_string()));
        let mut none = smart("n", vec![Rule::HasKerningGroups { value: true }]);
        none.rules.none = true;
        let rest = evaluate(&font, &none);
        assert!(!rest.contains(&"H".to_string()) && rest.len() == font.glyphs.len() - 1);
        assert!(none.rules.is_new());
        let bad = smart(
            "b",
            vec![Rule::Predicate {
                value: "name ==".into(),
            }],
        );
        assert!(set_filters(&font, vec![bad]).is_err());
    }

    #[test]
    fn category_and_name_rules() {
        let font = sample_font();
        let f = smart(
            "Uppercase A",
            vec![
                Rule::Category {
                    value: "Uppercase".into(),
                },
                Rule::NameStarts { value: "a".into() },
            ],
        );
        let names = evaluate(&font, &f);
        assert!(names.contains(&"A".to_string()));
        assert!(!names.contains(&"a".to_string()));
        assert!(names.iter().all(|n| n.starts_with('A')));
        // Any instead of All widens the match.
        let any = Filter {
            rules: RuleGroup {
                all: false,
                none: false,
                ..f.rules.clone()
            },
            ..f.clone()
        };
        assert!(evaluate(&font, &any).len() > names.len());
        // An empty group matches everything.
        let empty = smart("All", vec![]);
        assert_eq!(evaluate(&font, &empty).len(), font.glyphs.len());
    }

    #[test]
    fn nested_groups_and_boolean_rules() {
        let mut font = sample_font();
        let m = font.masters[0].id.clone();
        font.glyph_mut("A")
            .unwrap()
            .layer_mut(&m)
            .unwrap()
            .shapes
            .push(Shape::component("H", IDENTITY));
        font.glyph_mut("H").unwrap().export = false;
        font.glyph_mut("I").unwrap().tags = vec!["serif".into()];
        let f = smart("Mixed", vec![Rule::HasComponents { value: true }]);
        assert_eq!(evaluate(&font, &f), ["A"]);
        let nested = Filter {
            name: "Nested".into(),
            kind: FilterKind::Smart,
            rules: RuleGroup {
                all: false,
                none: false,
                rules: vec![Rule::Export { value: false }],
                groups: vec![RuleGroup {
                    rules: vec![Rule::TagsContain {
                        value: "SER".into(),
                    }],
                    ..Default::default()
                }],
            },
            glyphs: Vec::new(),
            folder: None,
        };
        let mut names = evaluate(&font, &nested);
        names.sort();
        assert_eq!(names, ["H", "I"]);
        let no_components = smart("Plain", vec![Rule::HasComponents { value: false }]);
        assert!(!evaluate(&font, &no_components).contains(&"A".to_string()));
        let unencoded = smart("Unencoded", vec![Rule::HasUnicode { value: false }]);
        assert!(evaluate(&font, &unencoded).is_empty());
    }

    #[test]
    fn script_case_and_subcategory_rules() {
        let mut font = sample_font();
        let list = crate::glyphset::parse_glyph_list("Ж U+03B1").unwrap();
        font = crate::glyphset::add_glyphs(&font, &list).unwrap().font;
        let cyrillic = smart(
            "Cyrillic",
            vec![Rule::Script {
                value: "Cyrillic".into(),
            }],
        );
        assert_eq!(evaluate(&font, &cyrillic), ["uni0416"]);
        let greek = smart(
            "Greek",
            vec![Rule::Script {
                value: "Greek".into(),
            }],
        );
        assert_eq!(evaluate(&font, &greek), ["uni03B1"]);
        let lower = smart(
            "Lower",
            vec![Rule::Case {
                value: "Lowercase".into(),
            }],
        );
        let names = evaluate(&font, &lower);
        assert!(names.contains(&"a".to_string()));
        assert!(!names.contains(&"A".to_string()));
        let lig = smart(
            "Ligatures",
            vec![Rule::Subcategory {
                value: "Ligature".into(),
            }],
        );
        assert!(evaluate(&font, &lig).is_empty());
    }

    #[test]
    fn metrics_keys_out_of_sync() {
        let mut font = sample_font();
        let m = font.masters[0].id.clone();
        // H's width is 680; a key asking for 500 is out of sync, a key asking for
        // 680 is not. I has no keys at all.
        font.glyph_mut("H")
            .unwrap()
            .layer_mut(&m)
            .unwrap()
            .metrics_keys = MetricsKeys {
            width: Some("=500".into()),
            ..Default::default()
        };
        font.glyph_mut("I")
            .unwrap()
            .layer_mut(&m)
            .unwrap()
            .metrics_keys = MetricsKeys {
            width: Some("=250".into()),
            ..Default::default()
        };
        let f = smart(
            "Out of sync",
            vec![Rule::MetricsKeysOutOfSync { value: true }],
        );
        assert_eq!(evaluate(&font, &f), ["H"]);
        let synced = crate::metricskeys::apply_all(&font).0;
        assert!(evaluate(&synced, &f).is_empty());
        let in_sync = smart("In sync", vec![Rule::MetricsKeysOutOfSync { value: false }]);
        assert!(!evaluate(&font, &in_sync).contains(&"H".to_string()));
        assert!(evaluate(&font, &in_sync).contains(&"I".to_string()));
    }

    #[test]
    fn list_filters_and_set_filters_validation() {
        let font = sample_font();
        let list = Filter {
            name: "My list".into(),
            kind: FilterKind::List,
            rules: RuleGroup::default(),
            glyphs: vec!["H".into(), "I".into(), "gone".into()],
            folder: None,
        };
        assert_eq!(evaluate(&font, &list), ["H", "I"]);
        let f = smart("Rules", vec![Rule::Compatible { value: true }]);
        assert_eq!(evaluate(&font, &f).len(), font.glyphs.len());
        let saved = set_filters(&font, vec![f.clone(), list.clone()]).unwrap();
        assert_eq!(saved.filters.len(), 2);
        assert!(set_filters(&font, vec![f.clone(), f]).is_err());
        let mut blank = list.clone();
        blank.name = "   ".into();
        assert!(set_filters(&font, vec![blank]).is_err());
        let trimmed = set_filters(
            &font,
            vec![Filter {
                name: " Padded ".into(),
                ..list
            }],
        )
        .unwrap();
        assert_eq!(trimmed.filters[0].name, "Padded");
    }

    #[test]
    fn serde_uses_camel_case_type_tags() {
        let f = smart(
            "Serif capitals",
            vec![
                Rule::Category {
                    value: "Uppercase".into(),
                },
                Rule::TagsContain {
                    value: "serif".into(),
                },
            ],
        );
        let json = serde_json::to_string(&f).unwrap();
        assert!(json.contains("\"type\":\"category\""), "{json}");
        assert!(json.contains("\"type\":\"tagsContain\""), "{json}");
        assert!(json.contains("\"all\":true"), "{json}");
        let back: Filter = serde_json::from_str(&json).unwrap();
        assert_eq!(back, f);
        // A list filter round-trips without rules.
        let list = Filter {
            name: "L".into(),
            kind: FilterKind::List,
            rules: RuleGroup::default(),
            glyphs: vec!["A".into()],
            folder: None,
        };
        let json = serde_json::to_string(&list).unwrap();
        assert!(!json.contains("rules"), "{json}");
        assert_eq!(serde_json::from_str::<Filter>(&json).unwrap(), list);
        // Missing kind defaults to smart.
        let minimal: Filter = serde_json::from_str("{\"name\":\"M\"}").unwrap();
        assert_eq!(minimal.kind, FilterKind::Smart);
        assert!(minimal.rules.all);
    }

    /// Handbook 5.6.6 (SMO-56): a filter can sit in a sidebar folder. The folder name
    /// is trimmed, and a blank one puts the filter back at the top level.
    #[test]
    fn filters_keep_their_folder() {
        let font = sample_font();
        let in_folder = Filter {
            folder: Some("  Work  ".into()),
            ..smart("In a folder", vec![Rule::Compatible { value: true }])
        };
        let blank = Filter {
            folder: Some("   ".into()),
            ..smart("Blank folder", vec![Rule::Compatible { value: true }])
        };
        let saved = set_filters(&font, vec![in_folder, blank]).unwrap();
        assert_eq!(saved.filters[0].folder.as_deref(), Some("Work"));
        assert_eq!(saved.filters[1].folder, None);
        // A filter with no folder writes nothing extra, so older files stay readable.
        let json = serde_json::to_string(&smart("Plain", vec![])).unwrap();
        assert!(!json.contains("folder"), "{json}");
    }
}
