//! Contextual mark attachment (SMO-50, Glyphs Handbook 3.5.6): an anchor named with a
//! leading asterisk, such as `*top` on `i`, gives marks another place to attach when
//! the glyph stands in a given context, such as after `f`.
//!
//! The context is written as in Glyphs: glyph names (or `@classes` and `[lists]`) with
//! `*` for the glyph itself, such as `f *` (after f) or `* t` (before t). Several
//! contexts can be given, one per line or separated by `;`.
//!
//! `&` stands for the mark, where it doesn't directly follow the glyph (`* @low &`),
//! and `lookupflag …;` before a context sets that context's lookup flags. A suffix
//! tells several contextual anchors apart: `*bottom.reh` takes the `_bottom` marks.
//!
//! Export turns each one into a chained lookup in the `mark` feature: where the context
//! matches, marks with the matching `_top` anchor attach to `*top` instead of `top`.
//! It runs after the automatic mark positioning, so it wins there.

use crate::interpolate::Interpolator;
use crate::model::Font;

/// One context: what comes before the glyph and what comes after it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Context {
    pub before: Vec<String>,
    pub after: Vec<String>,
    /// The `lookupflag` statement's arguments in force for this context.
    pub flags: Option<String>,
}

/// Reads a context field. Errors name the problem in plain words.
pub fn parse(text: &str) -> Result<Vec<Context>, String> {
    let mut out = Vec::new();
    let mut flags = None;
    for part in text
        .split(['\n', ';'])
        .map(str::trim)
        .filter(|p| !p.is_empty())
    {
        if let Some(rest) = part.strip_prefix("lookupflag ") {
            flags = Some(rest.trim().to_string());
            continue;
        }
        // Keep `[a b]` lists together while splitting on spaces.
        let mut tokens: Vec<String> = Vec::new();
        let mut depth = 0;
        for word in part.split_whitespace() {
            if depth > 0 {
                let last = tokens.last_mut().expect("an open list");
                last.push(' ');
                last.push_str(word);
            } else {
                tokens.push(word.to_string());
            }
            depth += word.matches('[').count();
            depth -= word.matches(']').count().min(depth);
        }
        if depth > 0 {
            return Err(format!("\"{part}\": a [ list isn't closed"));
        }
        let stars = tokens.iter().filter(|t| *t == "*").count();
        if stars != 1 {
            return Err(format!(
                "\"{part}\": use one * for the glyph itself, such as \"f *\""
            ));
        }
        let at = tokens.iter().position(|t| t == "*").expect("one star");
        let marks = tokens.iter().filter(|t| *t == "&").count();
        if marks > 1 || tokens[..at].iter().any(|t| t == "&") {
            return Err(format!("\"{part}\": use one & for the mark, after the *"));
        }
        if tokens.len() == 1 + marks {
            return Err(format!(
                "\"{part}\": add the glyphs around *, such as \"f *\""
            ));
        }
        out.push(Context {
            before: tokens[..at].to_vec(),
            after: tokens[at + 1..].to_vec(),
            flags: flags.clone(),
        });
    }
    Ok(out)
}

/// The glyph names a context token refers to (`@classes` are left to the compiler).
fn names_in(token: &str) -> Vec<&str> {
    if token.starts_with('@') || token == "&" {
        return Vec::new();
    }
    token
        .trim_matches(|c| c == '[' || c == ']')
        .split_whitespace()
        .collect()
}

/// A contextual anchor found in the font: the glyph, the anchor name without `*`, and
/// its contexts.
struct Found {
    glyph: String,
    name: String,
    contexts: Vec<Context>,
}

fn found(font: &Font, problems: &mut Vec<String>) -> Vec<Found> {
    let def = crate::interpolate::default_master(font);
    let mut out = Vec::new();
    for g in font.glyphs.iter().filter(|g| g.export) {
        let Some(l) = g.layer(&def.id) else { continue };
        for a in l
            .anchors
            .iter()
            .filter(|a| a.name.len() > 1 && a.name.starts_with('*'))
        {
            let Some(text) = l
                .anchor_contexts
                .get(&a.name)
                .filter(|t| !t.trim().is_empty())
            else {
                problems.push(format!(
                    "{}: anchor {} has no context, so it isn't used",
                    g.name, a.name
                ));
                continue;
            };
            match parse(text) {
                Ok(contexts) => {
                    // A context naming a glyph the font doesn't have is reported and
                    // left out, so the rest still compiles.
                    let mut usable = Vec::new();
                    for c in contexts {
                        let missing: Vec<&str> = c
                            .before
                            .iter()
                            .chain(&c.after)
                            .flat_map(|t| names_in(t))
                            .filter(|n| font.glyph(n).is_none())
                            .collect();
                        for n in &missing {
                            problems.push(format!(
                                "{}: anchor {}: there is no glyph \"{n}\"",
                                g.name, a.name
                            ));
                        }
                        if missing.is_empty() {
                            usable.push(c);
                        }
                    }
                    if usable.is_empty() {
                        continue;
                    }
                    let contexts = usable;
                    out.push(Found {
                        glyph: g.name.clone(),
                        name: a.name[1..].to_string(),
                        contexts,
                    });
                }
                Err(e) => problems.push(format!("{}: anchor {}: {e}", g.name, a.name)),
            }
        }
    }
    out
}

/// Problems with contextual anchors, as export would report them.
pub fn check(font: &Font) -> Vec<String> {
    let mut problems = Vec::new();
    found(font, &mut problems);
    problems
}

/// A number in feature code: whole numbers without decimals.
fn fmt(v: f64) -> String {
    let r = (v * 100.0).round() / 100.0;
    if r.fract() == 0.0 {
        format!("{}", r as i64)
    } else {
        format!("{r}")
    }
}

/// Writes per-master values: a variable value `(wght=400d:260 wght=700d:300)` in a
/// variable font, else the value at the static font's location.
struct Writer<'a> {
    font: &'a Font,
    variable: bool,
    interp: Option<Interpolator>,
}

impl Writer<'_> {
    fn write(&self, per_master: &[f64]) -> String {
        if self.variable && per_master.windows(2).any(|w| (w[0] - w[1]).abs() > 1e-9) {
            let parts: Vec<String> =
                self.font
                    .masters
                    .iter()
                    .zip(per_master)
                    .map(|(m, v)| {
                        let loc: Vec<String> =
                            self.font
                                .axes
                                .iter()
                                .map(|a| {
                                    let d =
                                        m.location.get(&a.tag).copied().unwrap_or_else(|| {
                                            crate::designspace::design_bounds(a).1
                                        });
                                    format!("{}={}d", a.tag, fmt(d))
                                })
                                .collect();
                        format!("{}:{}", loc.join(","), fmt(*v))
                    })
                    .collect();
            return format!("({})", parts.join(" "));
        }
        if self.variable {
            return fmt(per_master[0]);
        }
        match &self.interp {
            Some(i) => {
                let rows: Vec<Vec<f64>> = per_master.iter().map(|v| vec![*v]).collect();
                fmt(i.values(&rows)[0])
            }
            None => {
                let def = crate::interpolate::default_master(self.font);
                let i = self
                    .font
                    .masters
                    .iter()
                    .position(|m| m.id == def.id)
                    .unwrap_or(0);
                fmt(per_master[i])
            }
        }
    }

    /// `<anchor x y>` for an anchor in every master, or `None` if a master lacks it.
    fn anchor(&self, glyph: &str, name: &str) -> Option<String> {
        let g = self.font.glyph(glyph)?;
        let (mut xs, mut ys) = (Vec::new(), Vec::new());
        for m in &self.font.masters {
            let a = g.layer(&m.id)?.anchors.iter().find(|a| a.name == name)?;
            xs.push(a.x);
            ys.push(a.y);
        }
        Some(format!("<anchor {} {}>", self.write(&xs), self.write(&ys)))
    }
}

/// The feature code for every contextual anchor in the font, for one build (see
/// `featuretokens::Context`). Empty when there are none.
pub fn feature_code(font: &Font, ctx: &crate::featuretokens::Context) -> String {
    let mut ignored = Vec::new();
    let anchors = found(font, &mut ignored);
    if anchors.is_empty() {
        return String::new();
    }
    let interp = match (ctx.variable, ctx.location) {
        (false, Some(loc)) if font.masters.len() > 1 => Interpolator::new(font, loc).ok(),
        _ => None,
    };
    let w = Writer {
        font,
        variable: ctx.variable,
        interp,
    };
    let mut classes = String::new();
    let mut lookups = String::new();
    let mut chains = String::new();
    let mut defined: Vec<String> = Vec::new();
    for (n, f) in anchors.iter().enumerate() {
        // `bottom.reh` is one context of `bottom`: its marks attach with `_bottom`.
        let plain = f.name.split('.').next().unwrap_or(&f.name);
        let class = format!(
            "@KernestCtx_{}",
            plain.replace(|c: char| !c.is_ascii_alphanumeric(), "_")
        );
        if !defined.contains(&class) {
            // The marks that attach with `_name`, each with its own anchor.
            let mut any = false;
            for g in font.glyphs.iter().filter(|g| g.export) {
                if let Some(a) = w.anchor(&g.name, &format!("_{plain}")) {
                    classes.push_str(&format!("markClass {} {a} {class};\n", g.name));
                    any = true;
                }
            }
            if !any {
                continue;
            }
            defined.push(class.clone());
        }
        let Some(base) = w.anchor(&f.glyph, &format!("*{}", f.name)) else {
            continue;
        };
        let attach = format!("KernestCtxAttach_{n}");
        lookups.push_str(&format!(
            "lookup {attach} {{\n  pos base {} {base} mark {class};\n}} {attach};\n",
            f.glyph
        ));
        // One lookup per set of flags: a lookup's flags can't change part way.
        let mut groups: Vec<Option<&str>> = Vec::new();
        for c in &f.contexts {
            if !groups.contains(&c.flags.as_deref()) {
                groups.push(c.flags.as_deref());
            }
        }
        for (k, flags) in groups.iter().enumerate() {
            let name = if k == 0 {
                format!("KernestCtx_{n}")
            } else {
                format!("KernestCtx_{n}_{k}")
            };
            chains.push_str(&format!("  lookup {name} {{\n"));
            if let Some(flags) = flags {
                chains.push_str(&format!("    lookupflag {flags};\n"));
            }
            for c in f.contexts.iter().filter(|c| c.flags.as_deref() == *flags) {
                let before: String = c.before.iter().map(|t| format!("{t} ")).collect();
                // The mark goes where `&` is, else right after the glyph.
                let at = c.after.iter().position(|t| t == "&");
                let (between, rest) = match at {
                    Some(i) => (&c.after[..i], &c.after[i + 1..]),
                    None => (&c.after[..0], &c.after[..]),
                };
                let between: String = between.iter().map(|t| format!(" {t}")).collect();
                let rest: String = rest.iter().map(|t| format!(" {t}")).collect();
                chains.push_str(&format!(
                    "    pos {before}{}{between} {class}' lookup {attach}{rest};\n",
                    f.glyph
                ));
            }
            chains.push_str(&format!("  }} {name};\n"));
        }
    }
    if chains.is_empty() {
        return String::new();
    }
    // The marker keeps the compiler's own mark positioning, ahead of these lookups.
    format!(
        "# Contextual mark attachment (Kernest, from * anchors)\n{classes}{lookups}feature mark {{\n  # Automatic Code\n{chains}}} mark;\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contexts_parse_as_in_glyphs() {
        assert_eq!(
            parse("f *").unwrap(),
            [Context {
                before: vec!["f".into()],
                after: vec![],
                flags: None,
            }]
        );
        let two = parse("[f f_f] * ; * @Tall t\n").unwrap();
        assert_eq!(two.len(), 2);
        assert_eq!(two[0].before, ["[f f_f]"]);
        assert_eq!(two[1].after, ["@Tall", "t"]);
        assert!(parse("f").unwrap_err().contains("one *"));
        assert!(parse("* * f").unwrap_err().contains("one *"));
        assert!(parse("*").unwrap_err().contains("around *"));
        assert!(parse("[f * ").unwrap_err().contains("isn't closed"));
        assert!(parse("  ").unwrap().is_empty());
        let flagged = parse("lookupflag UseMarkFilteringSet @low; * @low &").unwrap();
        assert_eq!(flagged[0].after, ["@low", "&"]);
        assert_eq!(
            flagged[0].flags.as_deref(),
            Some("UseMarkFilteringSet @low")
        );
        assert!(parse("& * f").unwrap_err().contains("one &"));
        assert!(parse("* &").unwrap_err().contains("around *"));
    }
}
