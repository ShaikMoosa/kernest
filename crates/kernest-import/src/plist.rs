//! OpenStep plist text kept as written, so that saving a `.glyphs` file in place
//! changes only what was edited. Each parsed value remembers its source text and is
//! written back with it until something inside it changes.

use std::ops::Range;
use std::rc::Rc;

#[derive(Clone)]
pub struct Value {
    pub kind: Kind,
    /// The source text the value was read from; `None` once it has been rebuilt.
    raw: Option<(Rc<str>, Range<usize>)>,
}

#[derive(Clone)]
pub enum Kind {
    /// A string or number. `quoted` keeps `"20"` (text) apart from `20` (number).
    Atom {
        text: String,
        quoted: bool,
    },
    Data(String),
    Array(Vec<Value>),
    Dict(Vec<(String, Value)>),
}

impl Value {
    pub fn built(kind: Kind) -> Self {
        Value { kind, raw: None }
    }

    pub fn parse(text: &str) -> Result<Value, String> {
        let source: Rc<str> = text.into();
        let mut p = Parser {
            source: source.clone(),
            at: 0,
            depth: 0,
        };
        p.value()
    }

    pub fn get(&self, key: &str) -> Option<&Value> {
        match &self.kind {
            Kind::Dict(d) => d.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    pub fn text(&self) -> Option<&str> {
        match &self.kind {
            Kind::Atom { text, .. } => Some(text),
            _ => None,
        }
    }

    /// Whether two values mean the same, however they are written.
    pub fn same(&self, other: &Value) -> bool {
        match (&self.kind, &other.kind) {
            (
                Kind::Atom {
                    text: a,
                    quoted: qa,
                },
                Kind::Atom {
                    text: b,
                    quoted: qb,
                },
            ) => {
                a == b
                    || (!qa
                        && !qb
                        && !a.contains(['e', 'E'])
                        && !b.contains(['e', 'E'])
                        && matches!((a.parse::<f64>(), b.parse::<f64>()), (Ok(x), Ok(y)) if x == y))
            }
            (Kind::Data(a), Kind::Data(b)) => a == b,
            (Kind::Array(a), Kind::Array(b)) => {
                a.len() == b.len() && a.iter().zip(b).all(|(a, b)| a.same(b))
            }
            (Kind::Dict(a), Kind::Dict(b)) => {
                a.len() == b.len()
                    && a.iter()
                        .all(|(k, v)| other.get(k).is_some_and(|w| v.same(w)))
            }
            _ => false,
        }
    }

    pub fn write(&self, out: &mut String) {
        if let Some((source, range)) = &self.raw {
            out.push_str(&source[range.clone()]);
            return;
        }
        match &self.kind {
            Kind::Atom { text, quoted } => write_atom(out, text, *quoted),
            Kind::Data(d) => out.push_str(d),
            Kind::Array(items) => {
                // Points and nodes go on one line, as Glyphs writes them.
                let inline =
                    items.len() <= 4 && items.iter().all(|v| matches!(v.kind, Kind::Atom { .. }));
                let gap = if inline { "" } else { "\n" };
                out.push('(');
                for (i, v) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    out.push_str(gap);
                    v.write(out);
                }
                out.push_str(gap);
                out.push(')');
            }
            Kind::Dict(entries) => {
                out.push_str("{\n");
                for (k, v) in entries {
                    write_atom(out, k, !bare(k));
                    out.push_str(" = ");
                    v.write(out);
                    out.push_str(";\n");
                }
                out.push('}');
            }
        }
    }

    /// Drops the source text of this value and everything in it, after an edit.
    pub fn rebuild(&mut self) {
        self.raw = None;
    }
}

fn bare(s: &str) -> bool {
    !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '/' | '$'))
}

fn write_atom(out: &mut String, text: &str, quoted: bool) {
    if !quoted && !text.is_empty() {
        out.push_str(text);
        return;
    }
    out.push('"');
    for c in text.chars() {
        if matches!(c, '"' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('"');
}

struct Parser {
    source: Rc<str>,
    at: usize,
    depth: usize,
}

impl Parser {
    fn peek(&mut self) -> Option<u8> {
        let bytes = self.source.as_bytes();
        while bytes.get(self.at).is_some_and(u8::is_ascii_whitespace) {
            self.at += 1;
        }
        bytes.get(self.at).copied()
    }

    fn expect(&mut self, c: u8) -> Result<(), String> {
        if self.peek() != Some(c) {
            return Err(format!(
                "expected \"{}\" at byte {} of the property list",
                c as char, self.at
            ));
        }
        self.at += 1;
        Ok(())
    }

    fn value(&mut self) -> Result<Value, String> {
        let first = self.peek().ok_or("the property list ends early")?;
        let start = self.at;
        self.depth += 1;
        if self.depth > 100 {
            return Err("the property list is nested too deeply".into());
        }
        let kind = match first {
            b'{' => {
                self.at += 1;
                let mut entries = Vec::new();
                while self.peek() != Some(b'}') {
                    let Kind::Atom { text, .. } = self.value()?.kind else {
                        return Err(format!("expected a name at byte {}", self.at));
                    };
                    self.expect(b'=')?;
                    let v = self.value()?;
                    self.expect(b';')?;
                    entries.push((text, v));
                }
                self.at += 1;
                Kind::Dict(entries)
            }
            b'(' => {
                self.at += 1;
                let mut items = Vec::new();
                while self.peek() != Some(b')') {
                    items.push(self.value()?);
                    if self.peek() == Some(b',') {
                        self.at += 1;
                    } else if self.peek() != Some(b')') {
                        return Err(format!("expected \",\" at byte {}", self.at));
                    }
                }
                self.at += 1;
                Kind::Array(items)
            }
            b'"' => {
                self.at += 1;
                let mut text = String::new();
                // Borrowed: a copy of the rest of the file for every string took
                // seconds on a large Glyphs 2 file, which quotes every node.
                let source = self.source.clone();
                let mut chars = source[self.at..].char_indices();
                loop {
                    let (i, c) = chars.next().ok_or("a quoted string isn't closed")?;
                    match c {
                        '"' => {
                            self.at += i + 1;
                            break;
                        }
                        // Strings are written from their source text, so escapes only
                        // need to be read well enough to compare them.
                        '\\' => {
                            let (_, next) = chars.next().ok_or("a quoted string isn't closed")?;
                            match next {
                                'n' => text.push('\n'),
                                't' => text.push('\t'),
                                'r' => text.push('\r'),
                                '"' | '\\' => text.push(next),
                                other => text.extend(['\\', other]),
                            }
                        }
                        c => text.push(c),
                    }
                }
                Kind::Atom { text, quoted: true }
            }
            b'<' => {
                let end = self.source[self.at..]
                    .find('>')
                    .ok_or("a data value isn't closed")?;
                let data = self.source[self.at..=self.at + end].to_string();
                self.at += end + 1;
                Kind::Data(data)
            }
            _ => {
                let bytes = self.source.as_bytes();
                while bytes
                    .get(self.at)
                    .is_some_and(|b| !b.is_ascii_whitespace() && !b"{}()=;,\"<".contains(b))
                {
                    self.at += 1;
                }
                if self.at == start {
                    return Err(format!("unexpected character at byte {start}"));
                }
                Kind::Atom {
                    text: self.source[start..self.at].to_string(),
                    quoted: false,
                }
            }
        };
        self.depth -= 1;
        Ok(Value {
            kind,
            raw: Some((self.source.clone(), start..self.at)),
        })
    }
}
