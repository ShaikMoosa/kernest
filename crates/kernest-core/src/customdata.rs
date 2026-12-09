//! Custom glyph data (SMO-57, Glyphs Handbook 5.4.1 and 5.6.7): `GlyphData*.xml` files
//! in Glyphs' format, read from the Kernest data folder and from the font's own
//! folder. Their entries override the built-in glyph data — a glyph's name and code
//! point, category, subcategory, case, script and production name — while a glyph's
//! own overrides (Glyph Properties) still win over them.
//!
//! A Kernest window holds one font, so the data for the open font sits in one
//! process-wide registry: [`set`] when a font is opened, read by the lookups below.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use serde::Serialize;

use crate::glyphdata::Category;

/// One `<glyph>` entry, in Glyphs' terms.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CustomEntry {
    pub name: String,
    pub unicode: Option<u32>,
    /// `Letter`, `Mark`, … or a category of the designer's own (a custom sidebar
    /// category such as `Ornament`).
    pub category: Option<String>,
    pub sub_category: Option<String>,
    /// `upper`, `lower`, `smallCaps`, `minor`, `other` or `noCase`.
    pub case: Option<String>,
    /// Glyphs' lowercase script name, such as `latin`.
    pub script: Option<String>,
    pub production: Option<String>,
    pub alt_names: Vec<String>,
}

/// What one file contributed, for Settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedFile {
    pub path: String,
    pub entries: usize,
    /// Why the file was skipped (malformed XML, unreadable), if it was.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// The merged custom data: later files win over earlier ones, entry by entry.
#[derive(Debug, Clone, Default)]
pub struct CustomGlyphData {
    by_name: HashMap<String, CustomEntry>,
    /// Alternative names (`altNames`) → the entry's own name.
    alt: HashMap<String, String>,
    by_unicode: HashMap<u32, String>,
    pub files: Vec<LoadedFile>,
}

type R<T> = Result<T, String>;

/// Reads the entries of one GlyphData XML document.
pub fn parse(xml: &str) -> R<Vec<CustomEntry>> {
    let options = roxmltree::ParsingOptions {
        allow_dtd: true,
        ..Default::default()
    };
    let doc = roxmltree::Document::parse_with_options(xml, options)
        .map_err(|e| format!("not valid XML: {e}"))?;
    let root = doc.root_element();
    if root.tag_name().name() != "glyphData" {
        return Err(format!(
            "the top element is <{}>, not <glyphData>",
            root.tag_name().name()
        ));
    }
    let mut out = Vec::new();
    for node in root.children().filter(|n| n.has_tag_name("glyph")) {
        let attr = |k: &str| {
            node.attribute(k)
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(String::from)
        };
        let Some(name) = attr("name") else {
            let line = doc.text_pos_at(node.range().start).row;
            return Err(format!("the <glyph> on line {line} has no name"));
        };
        let unicode = match attr("unicode") {
            Some(hex) => Some(
                u32::from_str_radix(&hex, 16)
                    .ok()
                    .filter(|&cp| char::from_u32(cp).is_some())
                    .ok_or_else(|| {
                        format!("\"{name}\" has the unicode \"{hex}\", which isn't a code point")
                    })?,
            ),
            None => None,
        };
        out.push(CustomEntry {
            name,
            unicode,
            category: attr("category"),
            sub_category: attr("subCategory"),
            case: attr("case"),
            script: attr("script"),
            production: attr("production"),
            alt_names: attr("altNames")
                .map(|a| {
                    a.split(',')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default(),
        });
    }
    Ok(out)
}

impl CustomGlyphData {
    /// Adds entries on top of what is there: an entry replaces an earlier one of the
    /// same name, and takes its code point over from any other entry.
    pub fn add(&mut self, entries: Vec<CustomEntry>) {
        for e in entries {
            if let Some(old) = self.by_name.get(&e.name) {
                if let Some(cp) = old.unicode {
                    self.by_unicode.remove(&cp);
                }
            }
            if let Some(cp) = e.unicode {
                if let Some(prev) = self.by_unicode.insert(cp, e.name.clone()) {
                    if prev != e.name {
                        if let Some(p) = self.by_name.get_mut(&prev) {
                            p.unicode = None;
                        }
                    }
                }
            }
            for a in &e.alt_names {
                self.alt.insert(a.clone(), e.name.clone());
            }
            self.by_name.insert(e.name.clone(), e);
        }
    }

    /// Reads the files in order, later ones winning. A file that can't be read or
    /// parsed is listed with the reason and skipped.
    pub fn load(paths: &[PathBuf]) -> Self {
        let mut data = Self::default();
        for p in paths {
            let shown = p.display().to_string();
            match std::fs::read_to_string(p)
                .map_err(|e| format!("could not be read: {e}"))
                .and_then(|text| parse(&text))
            {
                Ok(entries) => {
                    data.files.push(LoadedFile {
                        path: shown,
                        entries: entries.len(),
                        error: None,
                    });
                    data.add(entries);
                }
                Err(e) => data.files.push(LoadedFile {
                    path: shown,
                    entries: 0,
                    error: Some(e),
                }),
            }
        }
        data
    }

    pub fn is_empty(&self) -> bool {
        self.by_name.is_empty()
    }

    /// The entry for a glyph name (or one of its alternative names).
    pub fn entry(&self, name: &str) -> Option<&CustomEntry> {
        self.by_name
            .get(name)
            .or_else(|| self.alt.get(name).and_then(|n| self.by_name.get(n)))
    }

    /// The entry for a glyph: by its name first, then by its code point.
    pub fn entry_for(&self, name: &str, cp: Option<u32>) -> Option<&CustomEntry> {
        self.entry(name).or_else(|| {
            cp.and_then(|c| self.by_unicode.get(&c))
                .and_then(|n| self.by_name.get(n))
        })
    }

    /// The name custom data gives a code point.
    pub fn name_for(&self, cp: u32) -> Option<&str> {
        self.by_unicode.get(&cp).map(String::as_str)
    }
}

/// The `GlyphData*.xml` files to read, in order: the Kernest data folder's, then the
/// font folder's (so a font's own data wins), each sorted by name.
pub fn discover(user_dir: Option<&Path>, font_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for dir in [user_dir, font_dir].into_iter().flatten() {
        let Ok(read) = std::fs::read_dir(dir) else {
            continue;
        };
        let mut files: Vec<PathBuf> = read
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && p.file_name().and_then(|n| n.to_str()).is_some_and(|n| {
                        let n = n.to_ascii_lowercase();
                        n.starts_with("glyphdata") && n.ends_with(".xml")
                    })
            })
            .collect();
        files.sort();
        for f in files {
            let key = std::fs::canonicalize(&f).unwrap_or_else(|_| f.clone());
            if seen.insert(key) {
                out.push(f);
            }
        }
    }
    out
}

static CURRENT: RwLock<Option<Arc<CustomGlyphData>>> = RwLock::new(None);

/// Puts the open font's custom data in place (`None` when there is none).
pub fn set(data: Option<CustomGlyphData>) {
    let data = data
        .filter(|d| !d.is_empty() || !d.files.is_empty())
        .map(Arc::new);
    if let Ok(mut slot) = CURRENT.write() {
        *slot = data;
    }
}

/// The open font's custom data, if any.
pub fn current() -> Option<Arc<CustomGlyphData>> {
    CURRENT.read().ok().and_then(|s| s.clone())
}

/// The files read for the open font, for Settings.
pub fn loaded_files() -> Vec<LoadedFile> {
    current().map(|d| d.files.clone()).unwrap_or_default()
}

/// The custom entry for a glyph, if the open font has one.
pub fn lookup(name: &str, cp: Option<u32>) -> Option<CustomEntry> {
    current().and_then(|d| d.entry_for(name, cp).cloned())
}

/// A category from custom data, in Kernest's terms: Glyphs' `Letter` splits by case
/// (or by an `Uppercase`/`Lowercase` subcategory); a category Kernest doesn't know
/// becomes a custom sidebar category.
pub fn category_of(e: &CustomEntry) -> Option<Category> {
    let cat = e.category.as_deref()?;
    Some(match cat {
        "Letter" => match (e.case.as_deref(), e.sub_category.as_deref()) {
            (Some("upper"), _) | (None, Some("Uppercase")) => Category::Uppercase,
            (Some("lower"), _) | (None, Some("Lowercase")) => Category::Lowercase,
            _ => Category::Letter,
        },
        "Mark" => Category::Mark,
        "Number" => Category::Number,
        "Punctuation" => Category::Punctuation,
        "Symbol" => Category::Symbol,
        "Separator" => Category::Separator,
        "Other" => Category::Other,
        custom => Category::Custom(intern(custom)),
    })
}

/// A lasting `&'static str` for a custom category name; each name is kept once.
fn intern(s: &str) -> &'static str {
    static NAMES: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());
    let Ok(mut names) = NAMES.lock() else {
        return "Other";
    };
    if let Some(n) = names.iter().find(|n| **n == s) {
        return n;
    }
    let leaked: &'static str = Box::leak(s.to_string().into_boxed_str());
    names.push(leaked);
    leaked
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE glyphData [
<!ELEMENT glyphData (glyph)+>
<!ATTLIST glyph name CDATA #REQUIRED>
]>
<glyphData format="Glyphs">
  <glyph name="zzfoo" unicode="E000" category="Letter" case="lower" script="latin" production="uniE000" altNames="zzfoo.alias" />
  <glyph name="zzleaf" unicode="E001" category="Ornament" subCategory="Floral" />
  <glyph name="zzmark" category="Mark" subCategory="Nonspacing" />
</glyphData>
"#;

    #[test]
    fn parses_glyphs_glyph_data() {
        let e = parse(SAMPLE).unwrap();
        assert_eq!(e.len(), 3);
        assert_eq!(e[0].name, "zzfoo");
        assert_eq!(e[0].unicode, Some(0xE000));
        assert_eq!(e[0].case.as_deref(), Some("lower"));
        assert_eq!(e[0].production.as_deref(), Some("uniE000"));
        assert_eq!(e[0].alt_names, ["zzfoo.alias"]);
        assert_eq!(e[1].category.as_deref(), Some("Ornament"));
        assert_eq!(e[2].unicode, None);
    }

    #[test]
    fn malformed_files_say_why() {
        assert!(parse("<glyphData><glyph name='a'")
            .unwrap_err()
            .contains("not valid XML"));
        assert!(parse("<root/>").unwrap_err().contains("<root>"));
        assert!(parse("<glyphData><glyph unicode='0041'/></glyphData>")
            .unwrap_err()
            .contains("no name"));
        assert!(
            parse("<glyphData><glyph name='x' unicode='ZZZZ'/></glyphData>")
                .unwrap_err()
                .contains("ZZZZ")
        );
    }

    #[test]
    fn later_entries_win_and_take_the_code_point() {
        let mut d = CustomGlyphData::default();
        d.add(parse(SAMPLE).unwrap());
        d.add(vec![CustomEntry {
            name: "zzbar".into(),
            unicode: Some(0xE000),
            category: Some("Symbol".into()),
            ..Default::default()
        }]);
        assert_eq!(d.name_for(0xE000), Some("zzbar"));
        assert_eq!(d.entry("zzfoo").unwrap().unicode, None);
        assert_eq!(d.entry("zzfoo.alias").unwrap().name, "zzfoo");
        assert_eq!(
            d.entry_for("anything", Some(0xE001)).unwrap().name,
            "zzleaf"
        );
    }

    #[test]
    fn categories_map_to_kernest_terms() {
        let e = parse(SAMPLE).unwrap();
        assert_eq!(category_of(&e[0]), Some(Category::Lowercase));
        assert_eq!(category_of(&e[1]).map(Category::label), Some("Ornament"));
        assert_eq!(category_of(&e[2]), Some(Category::Mark));
        // The same custom name is kept once.
        let again = category_of(&e[1]).unwrap();
        assert!(matches!(again, Category::Custom(s) if std::ptr::eq(s, intern("Ornament"))));
    }

    /// With custom data in place, glyph names, code points and glyph info come from
    /// it, below a glyph's own overrides. (Only this test touches the registry; its
    /// names don't occur elsewhere, so tests running alongside are unaffected.)
    #[test]
    fn the_open_fonts_data_feeds_the_lookups() {
        let mut d = CustomGlyphData::default();
        d.add(parse(SAMPLE).unwrap());
        set(Some(d));
        let result = std::panic::catch_unwind(|| {
            assert_eq!(crate::glyphdata::name_for(0xE000), "zzfoo");
            assert_eq!(crate::glyphdata::codepoint_for_name("zzfoo"), Some(0xE000));
            assert_eq!(
                crate::glyphdata::codepoint_for_name("zzfoo.alias"),
                Some(0xE000)
            );
            let mut leaf = crate::model::Glyph::new("zzleaf", Vec::new());
            assert_eq!(leaf.category().label(), "Ornament");
            assert_eq!(leaf.subcategory(), "Floral");
            let foo = crate::model::Glyph::new("zzfoo", Vec::new());
            assert_eq!(foo.category(), Category::Lowercase);
            assert_eq!(foo.script(), "Latin");
            // Add Glyphs gives a custom glyph its custom code point (the ticket's example),
            // and a custom code point its custom name.
            let added = crate::glyphset::parse_glyph_list("zzfoo").unwrap();
            assert_eq!(added[0].codepoint, Some(0xE000));
            let by_char = crate::glyphset::parse_glyph_list("U+E001").unwrap();
            assert_eq!(by_char[0].name, "zzleaf");
            // The glyph's own override still wins.
            leaf.category_override = Some("Symbol".into());
            assert_eq!(leaf.category(), Category::Symbol);
        });
        set(None);
        assert!(current().is_none());
        if let Err(e) = result {
            std::panic::resume_unwind(e);
        }
    }

    #[test]
    fn files_load_in_order_and_bad_ones_are_listed() {
        let user = tempfile::tempdir().unwrap();
        let font = tempfile::tempdir().unwrap();
        std::fs::write(user.path().join("GlyphData.xml"), SAMPLE).unwrap();
        std::fs::write(
            font.path().join("GlyphData-Custom.xml"),
            r#"<glyphData><glyph name="zzfoo" unicode="E000" category="Symbol"/></glyphData>"#,
        )
        .unwrap();
        std::fs::write(font.path().join("GlyphData-broken.xml"), "<glyphData>").unwrap();
        std::fs::write(font.path().join("notes.xml"), "<x/>").unwrap();
        let paths = discover(Some(user.path()), Some(font.path()));
        assert_eq!(paths.len(), 3, "{paths:?}");
        let d = CustomGlyphData::load(&paths);
        // The font folder's file wins over the user folder's.
        assert_eq!(
            d.entry("zzfoo").unwrap().category.as_deref(),
            Some("Symbol")
        );
        let broken = d.files.iter().find(|f| f.path.contains("broken")).unwrap();
        assert!(broken.error.is_some());
        assert_eq!(d.files.iter().filter(|f| f.error.is_none()).count(), 2);
    }
}
