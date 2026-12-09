/**
 * SMO-57 (Glyphs Handbook 5.4.3): whether a glyph name can be used, and why not.
 * Mirrors `name_problem` in kernest-core (glyphset.rs) and returns the same English
 * sentences, so the engine's translations cover them. No imports, so the Node test
 * runner can load it.
 */

/** The longest glyph name, as PostScript and Glyphs allow. */
export const MAX_NAME_LENGTH = 63;

/** A refusal: the English template (translated with `t`) and its values. */
export interface NameProblem {
  template: string;
  params: Record<string, string>;
}

const RULE = "use only A–Z, a–z, 0–9, period, underscore and hyphen.";

/**
 * Why `name` can't be a glyph name, or null when it can. `taken` says whether another
 * glyph already has a name (the glyph being renamed doesn't count).
 */
export function glyphNameProblem(name: string, taken?: (name: string) => boolean): NameProblem | null {
  if (name === ".notdef" || name === ".null") return taken?.(name) ? clash(name) : null;
  if (!name) return { template: "A glyph name can't be empty.", params: {} };
  // Counted in UTF-8 bytes, as the Rust side does.
  if (new TextEncoder().encode(name).length > MAX_NAME_LENGTH) return { template: "\"{name}\" is longer than 63 characters.", params: { name } };
  const first = name[0];
  if (/[0-9]/.test(first)) {
    return { template: "\"{name}\" starts with a digit; glyph names start with a letter or _.", params: { name } };
  }
  if (first === "." || first === "-") {
    return { template: "\"{name}\" starts with \"{char}\"; glyph names start with a letter or _.", params: { name, char: first } };
  }
  const chars = [...name];
  const bad = chars.find((c, i) => !(i === 0 ? /[A-Za-z_]/.test(c) : /[A-Za-z0-9._-]/.test(c)));
  if (bad === " ") return { template: `"{name}" contains a space; ${RULE}`, params: { name } };
  if (bad !== undefined) return { template: `"{name}" contains "{char}"; ${RULE}`, params: { name, char: bad } };
  return taken?.(name) ? clash(name) : null;
}

const clash = (name: string): NameProblem => ({ template: "Two glyphs can't both be called \"{name}\".", params: { name } });
