//! Which glyphs a named metric or stem is for (SMO-492): a Glyphs filter such as
//! `category == "Letter" AND script == "arabic"`.

use crate::model::Glyph;

/// Whether `filter` includes this glyph. Empty includes every glyph; a filter with
/// a clause that isn't understood includes none, so nothing is drawn by guesswork.
pub fn applies(filter: &str, glyph: &Glyph) -> bool {
    let filter = filter.trim();
    filter.is_empty()
        || filter
            .replace("&&", " AND ")
            .split(" AND ")
            .all(|clause| clause_applies(clause, glyph))
}

fn clause_applies(clause: &str, glyph: &Glyph) -> bool {
    let Some((key, value)) = clause
        .split_once("==")
        .or_else(|| clause.split_once(" like "))
    else {
        return false;
    };
    let value = value.trim().trim_matches(['"', '\'']);
    let is = |s: &str| s.eq_ignore_ascii_case(value);
    match key.trim() {
        "script" => is(&glyph.script()),
        "subCategory" => is(&glyph.subcategory()),
        "category" => {
            let category = glyph.category();
            is(category.label()) || (is("Letter") && category.is_letter())
        }
        "case" => match value {
            "smallCaps" => glyph.name.ends_with(".sc") || glyph.name.contains(".sc."),
            "upper" => glyph.category().label() == "Uppercase",
            "lower" => glyph.category().label() == "Lowercase",
            _ => false,
        },
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_filter_picks_glyphs() {
        let f = crate::sample::sample_font();
        let h = f.glyph("H").unwrap();
        assert!(applies("", h));
        assert!(applies(r#"category == "Letter" AND script == "latin""#, h));
        assert!(applies(r#"case == "upper""#, h));
        assert!(!applies(r#"script == "arabic""#, h));
        assert!(!applies(r#"color == 3"#, h));
    }
}
