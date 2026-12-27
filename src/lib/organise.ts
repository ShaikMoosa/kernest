/**
 * Renaming and reordering many glyphs at once (Glyph › Rename Glyphs…, and the new
 * layout's Rename and organise screen). Pure, so the Node test runner can load it.
 */
import { glyphNameProblem, type NameProblem } from "./glyphName.ts";

export type RenameMode = "replace" | "add" | "remove";

export interface RenameRule {
  mode: RenameMode;
  find: string;
  replace: string;
  regex: boolean;
  suffix: string;
}

export interface RenamePlan {
  /** Old name → new name, for the glyphs that change. */
  renames: Record<string, string>;
  badRegex: boolean;
  /** The first new name that can't be written, with the reason (SMO-57). */
  invalid: NameProblem | null;
  /** The first name two glyphs would share. */
  clash: NameProblem | null;
  /** Every new name two glyphs would share. */
  taken: Set<string>;
}

export function planRename(targets: readonly string[], rule: RenameRule, allNames: readonly string[]): RenamePlan {
  const { mode, find, replace, regex, suffix } = rule;
  const renames: Record<string, string> = {};
  let pattern: RegExp | null = null;
  let badRegex = false;
  if (mode === "replace" && regex && find) {
    try {
      pattern = new RegExp(find, "g");
    } catch {
      badRegex = true;
    }
  }
  for (const name of badRegex ? [] : targets) {
    let next = name;
    if (mode === "replace") {
      if (!find) continue;
      next = pattern ? name.replace(pattern, replace) : name.split(find).join(replace);
    } else if (mode === "add") {
      if (!suffix) continue;
      next = name + suffix;
    } else {
      if (!suffix || !name.endsWith(suffix)) continue;
      next = name.slice(0, name.length - suffix.length);
    }
    if (next !== name) renames[name] = next;
  }
  let invalid: NameProblem | null = null;
  for (const n of Object.values(renames)) {
    invalid = glyphNameProblem(n);
    if (invalid) break;
  }
  const seen = new Set<string>();
  const taken = new Set<string>();
  let clash: NameProblem | null = null;
  for (const name of allNames) {
    const next = renames[name] ?? name;
    if (seen.has(next)) {
      taken.add(next);
      clash ??= glyphNameProblem(next, () => true);
    }
    seen.add(next);
  }
  return { renames, badRegex, invalid, clash, taken };
}

/** The order with `drag` moved to just before `drop`; unchanged if either is missing. */
export function moveBefore(order: readonly string[], drag: string, drop: string): string[] {
  const next = order.filter((n) => n !== drag);
  const at = next.indexOf(drop);
  if (drag === drop || at < 0 || next.length === order.length) return [...order];
  next.splice(at, 0, drag);
  return next;
}
