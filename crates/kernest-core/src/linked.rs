//! Glyphs and masters hot-linked from other files by the `Import Font` and
//! `Import Master` custom parameters. They are read when the font opens, shown and
//! exported like its own, and never written into its source.

use std::borrow::Cow;
use std::collections::HashSet;

use crate::model::Font;

/// `font` without what it links from other files: what is saved.
pub fn unlinked(font: &Font) -> Cow<'_, Font> {
    if font.glyphs.iter().all(|g| g.linked.is_none())
        && font.masters.iter().all(|m| m.linked.is_none())
    {
        return Cow::Borrowed(font);
    }
    let mut out = font.clone();
    let gone: HashSet<String> = font
        .masters
        .iter()
        .filter(|m| m.linked.is_some())
        .map(|m| m.id.clone())
        .collect();
    out.masters.retain(|m| m.linked.is_none());
    out.glyphs.retain(|g| g.linked.is_none());
    for g in &mut out.glyphs {
        g.layers.retain(|l| !gone.contains(&l.master_id));
    }
    for table in [
        &mut out.kerning,
        &mut out.kerning_rtl,
        &mut out.kerning_vertical,
    ] {
        table.retain(|master, _| !gone.contains(master));
    }
    Cow::Owned(out)
}

/// Why `glyph` in `master` can't be edited here, when it comes from another file.
pub fn refusal(font: &Font, glyph: Option<&str>, master: Option<&str>) -> Option<String> {
    let from = glyph
        .and_then(|g| font.glyph(g))
        .and_then(|g| g.linked.as_deref())
        .or_else(|| {
            // A brace or bracket layer's key starts with its master's id.
            let master = master?.split('~').next()?;
            font.master(master)?.linked.as_deref()
        })?;
    Some(format!(
        "This comes from \"{from}\" through a custom parameter. Edit it in that file."
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn linked_glyphs_and_masters_are_not_saved_or_edited() {
        let mut f = crate::sample::sample_font();
        assert!(matches!(unlinked(&f), Cow::Borrowed(_)));
        f.glyph_mut("H").unwrap().linked = Some("other.glyphs".into());
        let glyphs = f.glyphs.len();
        assert_eq!(unlinked(&f).glyphs.len(), glyphs - 1);
        let master = f.masters[0].id.clone();
        assert!(refusal(&f, Some("H"), Some(&master)).is_some());
        assert!(refusal(&f, Some("O"), Some(&master)).is_none());
        f.masters[0].linked = Some("bold.glyphs".into());
        assert!(refusal(&f, Some("O"), Some(&format!("{master}~2"))).is_some());
    }
}
