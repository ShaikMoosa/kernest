/**
 * SMO-56 (Handbook 5.6.1, 18.2): Font View's search field. Plain text matches the
 * name, the Unicode value or the character; with the regex toggle on, the query is a
 * regular expression matched against the name. Kept apart from the component so the
 * Node test runner can load it.
 */

/** Patterns longer than this are refused before they are compiled. */
export const MAX_PATTERN_LENGTH = 200;

export type SearchError = "invalid" | "unsafe" | "tooLong";

export type CompiledSearch =
  | { kind: "empty" }
  | { kind: "text"; text: string; matchCase?: boolean }
  | { kind: "regex"; re: RegExp }
  | { kind: "error"; code: SearchError };

/** The glyph fields the search looks at. */
export interface Searchable {
  name: string;
  unicode: string | null;
  character: string | null;
  note?: string;
}

/** Whether `pattern` starts a quantifier at `i`. */
function quantifierAt(pattern: string, i: number): boolean {
  const c = pattern[i];
  if (c === "*" || c === "+" || c === "?") return true;
  return c === "{" && /^\{\d+(,\d*)?\}/.test(pattern.slice(i));
}

/**
 * Whether a quantified group could backtrack forever. A group is risky when its body
 * holds a quantifier, an alternation or a backreference; quantifying such a group is
 * what turns `a+` into `(a+)+`. This is deliberately conservative: `(a|b)+` is refused
 * too, because nothing here can tell it from `(a|aa)+`.
 */
function riskyPattern(pattern: string): boolean {
  const outer: boolean[] = [];
  let risky = false;
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") {
      // A backreference makes the group it sits in risky; any other escape is literal.
      if (!inClass && /[1-9]/.test(pattern[i + 1] ?? "")) risky = true;
      i++;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") { inClass = true; continue; }
    if (c === "(") {
      outer.push(risky);
      risky = false;
      // Skip a group modifier: (?:  (?=  (?!  (?<=  (?<!  (?<name>
      const modifier = /^\(\?(?:<[A-Za-z_$][\w$]*>|<?[=!:])/.exec(pattern.slice(i));
      if (modifier) i += modifier[0].length - 1;
      continue;
    }
    if (c === ")") {
      const before = outer.pop() ?? false;
      const quantified = quantifierAt(pattern, i + 1);
      if (quantified && risky) return true;
      risky = before || risky || quantified;
      continue;
    }
    if (c === "|") { risky = true; continue; }
    if (c === "*" || c === "+" || c === "?") { risky = true; continue; }
    if (c === "{" && /^\{\d+(,\d*)?\}/.test(pattern.slice(i))) risky = true;
  }
  return false;
}

/** Compiles what the user typed, ready to test glyphs against. */
export function compileSearch(query: string, useRegex: boolean, matchCase = false): CompiledSearch {
  const text = query.trim();
  if (!text) return { kind: "empty" };
  if (!useRegex) return matchCase ? { kind: "text", text, matchCase } : { kind: "text", text };
  // Trimmed like plain text: glyph names have no spaces, so a stray space typed or
  // pasted at either end would otherwise match nothing, without an error.
  if (text.length > MAX_PATTERN_LENGTH) return { kind: "error", code: "tooLong" };
  if (riskyPattern(text)) return { kind: "error", code: "unsafe" };
  try {
    // Case-sensitive, as a regex field should be: `[A-Z]` means uppercase, and a class
    // like `[aA]` asks for both. Plain text search stays case-insensitive.
    return { kind: "regex", re: new RegExp(text) };
  } catch {
    return { kind: "error", code: "invalid" };
  }
}

/** Whether a glyph passes the compiled search. A pattern that didn't compile matches nothing. */
export function matchesSearch(g: Searchable, s: CompiledSearch): boolean {
  switch (s.kind) {
    case "empty": return true;
    case "error": return false;
    case "regex": return s.re.test(g.name);
    case "text": {
      const fold = (v: string) => (s.matchCase ? v : v.toLowerCase());
      const q = fold(s.text);
      return fold(g.name).includes(q)
        || g.unicode?.toLowerCase() === s.text.toLowerCase().replace(/^u\+/, "")
        || g.character === s.text
        || (!!g.note && fold(g.note).includes(q));
    }
  }
}
