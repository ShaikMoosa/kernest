//! Feature code snippets (SMO-24, Glyphs Handbook 18.4): short pieces of feature
//! code the Features editor inserts at the cursor. Kernest ships a few; designers
//! add their own as `FeatureSnippets*.json` or `FeatureSnippets*.plist` files in
//! the Kernest data folder.
//!
//! A file holds either a list of `{"title": …, "code": …}` entries or a dictionary
//! of title → code, the form Glyphs' `FeatureSnippets.plist` uses.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Snippet {
    pub title: String,
    pub code: String,
    /// The heading it is listed under; empty for none.
    pub group: String,
}

/// The snippets Kernest ships, available without any file.
pub fn builtin() -> Vec<Snippet> {
    [
        (
            "Language systems",
            "languagesystem DFLT dflt;\nlanguagesystem latn dflt;\n",
        ),
        (
            "Single substitution",
            "feature ss01 {\n  sub a by a.ss01;\n} ss01;\n",
        ),
        (
            "Stylistic set name",
            "feature ss01 {\n  featureNames {\n    name \"Alternate a\";\n  };\n  sub a by a.ss01;\n} ss01;\n",
        ),
        (
            "Ligature",
            "feature liga {\n  sub f i by f_i;\n} liga;\n",
        ),
        (
            "Contextual substitution",
            "feature calt {\n  sub a' b by a.alt;\n} calt;\n",
        ),
        (
            "Named lookup",
            "lookup NAME {\n  lookupflag IgnoreMarks;\n  sub a by a.alt;\n} NAME;\n",
        ),
        (
            "Glyph class",
            "@CLASS = [a b c];\n",
        ),
        (
            "Language-specific forms",
            "feature locl {\n  script latn;\n  language NLD exclude_dflt;\n  sub i j by i_j;\n} locl;\n",
        ),
        (
            "Pair positioning",
            "feature kern {\n  pos T o -40;\n} kern;\n",
        ),
    ]
    .into_iter()
    .map(|(title, code)| Snippet {
        title: title.to_string(),
        code: code.to_string(),
        group: String::new(),
    })
    .collect()
}

/// True for a file name Kernest reads snippets from.
pub fn is_snippet_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with("featuresnippets") && (lower.ends_with(".json") || lower.ends_with(".plist"))
}

/// Reads one snippet file. `name` decides the format: `.json`, otherwise a plist
/// (XML or binary). Errors say what's wrong in plain words.
pub fn parse(name: &str, bytes: &[u8]) -> Result<Vec<Snippet>, String> {
    let snippets = if name.to_ascii_lowercase().ends_with(".json") {
        let value: serde_json::Value =
            serde_json::from_slice(bytes).map_err(|_| format!("{name} isn't valid JSON."))?;
        from_json(&value)
    } else {
        let value = plist::Value::from_reader(std::io::Cursor::new(bytes))
            .map_err(|_| format!("{name} isn't a valid plist."))?;
        from_plist(&value)
    };
    let snippets = snippets.ok_or_else(|| {
        format!("{name} should hold a list of title and code entries, or a dictionary of title to code.")
    })?;
    if snippets.is_empty() {
        return Err(format!("{name} has no snippets."));
    }
    Ok(snippets)
}

/// A list of entries, or a dictionary of title to code. An entry may name its
/// `group`; in a dictionary, a dictionary inside it is a group of that name.
fn from_json(value: &serde_json::Value) -> Option<Vec<Snippet>> {
    let entry = |title: &str, code: &str, group: &str| Snippet {
        title: title.to_string(),
        code: code.to_string(),
        group: group.to_string(),
    };
    match value {
        serde_json::Value::Array(items) => items
            .iter()
            .map(|item| {
                let group = item.get("group").and_then(|g| g.as_str()).unwrap_or("");
                Some(entry(
                    item.get("title")?.as_str()?,
                    item.get("code")?.as_str()?,
                    group,
                ))
            })
            .collect(),
        serde_json::Value::Object(map) => {
            let mut out = Vec::new();
            for (title, value) in map {
                match value {
                    serde_json::Value::String(code) => out.push(entry(title, code, "")),
                    serde_json::Value::Object(group) => {
                        for (name, code) in group {
                            out.push(entry(name, code.as_str()?, title));
                        }
                    }
                    _ => return None,
                }
            }
            Some(out)
        }
        _ => None,
    }
}

fn from_plist(value: &plist::Value) -> Option<Vec<Snippet>> {
    from_json(&serde_json::to_value(value).ok()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_list_and_dictionary_read() {
        let list =
            br#"[{"title":"One","code":"sub a by b;"},{"title":"Two","code":"sub c by d;"}]"#;
        let s = parse("FeatureSnippets.json", list).unwrap();
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].title, "One");
        assert_eq!(s[1].code, "sub c by d;");
        let dict = br#"{"Alt a":"sub a by a.alt;"}"#;
        let s = parse("FeatureSnippetsMine.json", dict).unwrap();
        assert_eq!(
            s,
            vec![Snippet {
                title: "Alt a".into(),
                code: "sub a by a.alt;".into(),
                group: String::new(),
            }]
        );
        let grouped = br#"{"Sets":{"One":"a"},"Two":"b"}"#;
        let mut s = parse("FeatureSnippets.json", grouped).unwrap();
        s.sort_by(|a, b| a.title.cmp(&b.title));
        let pairs: Vec<_> = s.iter().map(|x| (&x.group[..], &x.title[..])).collect();
        assert_eq!(pairs, [("Sets", "One"), ("", "Two")]);
    }

    #[test]
    fn glyphs_style_plist_reads() {
        let xml = br#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Ligature fi</key><string>sub f i by f_i;</string>
  <key>Small caps a</key><string>sub a by a.sc;</string>
</dict></plist>"#;
        let s = parse("FeatureSnippets.plist", xml).unwrap();
        assert_eq!(s.len(), 2);
        assert!(s
            .iter()
            .any(|x| x.title == "Ligature fi" && x.code == "sub f i by f_i;"));
    }

    #[test]
    fn malformed_files_say_why() {
        assert!(parse("FeatureSnippets.json", b"{nope")
            .unwrap_err()
            .contains("isn't valid JSON"));
        assert!(parse("FeatureSnippets.json", br#"[{"title":"x"}]"#)
            .unwrap_err()
            .contains("should hold"));
        assert!(parse("FeatureSnippets.json", b"[]")
            .unwrap_err()
            .contains("has no snippets"));
        assert!(parse("FeatureSnippets.plist", b"garbage")
            .unwrap_err()
            .contains("isn't a valid plist"));
    }

    #[test]
    fn only_snippet_files_are_picked() {
        assert!(is_snippet_file("FeatureSnippets.plist"));
        assert!(is_snippet_file("FeatureSnippets-Arabic.JSON"));
        assert!(!is_snippet_file("Snippets.json"));
        assert!(!is_snippet_file("FeatureSnippets.txt"));
    }

    #[test]
    fn builtins_have_titles_and_whole_lines() {
        assert!(builtin().len() >= 5);
        assert!(builtin()
            .iter()
            .all(|s| !s.title.is_empty() && s.code.ends_with('\n')));
    }
}
