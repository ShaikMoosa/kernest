/** Helpers for Font Info › Features (SMO-24): reordering and snippets. */

/** `list` with the item at `from` moved to index `to` (clamped). Same list for no move. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const target = Math.max(0, Math.min(out.length - 1, to));
  if (target === from) return out;
  const [item] = out.splice(from, 1);
  out.splice(target, 0, item);
  return out;
}

/**
 * Inserts `code` at the selection `[start, end)` of `text`, replacing the selection.
 * A snippet starts on its own line: a newline is added before it when the cursor
 * isn't at the start of a line. Returns the new text and the caret after the snippet.
 */
export function insertSnippet(text: string, start: number, end: number, code: string): { text: string; caret: number } {
  const s = Math.max(0, Math.min(text.length, start));
  const e = Math.max(s, Math.min(text.length, end));
  const before = text.slice(0, s);
  const lead = before === "" || before.endsWith("\n") ? "" : "\n";
  const inserted = lead + code;
  return { text: before + inserted + text.slice(e), caret: s + inserted.length };
}

/** An entry of the feature code, for the outline beside the editor (SMO-471). */
export interface FeatureEntry {
  kind: "prefix" | "class" | "feature";
  name: string;
  /** First and last line, counted from 1. */
  line: number;
  end: number;
}

/**
 * The prefixes (`# Prefix: name`, as Glyphs files bring them in), classes and
 * features of `text`. A prefix runs to the next entry; a class to its `;`.
 */
export function featureOutline(text: string): FeatureEntry[] {
  const out: FeatureEntry[] = [];
  const lines = text.split("\n");
  let open: FeatureEntry | null = null;
  lines.forEach((raw, i) => {
    const prefix = /^\s*#\s*Prefix:\s*(.+?)\s*$/.exec(raw);
    const code = raw.split("#")[0];
    const feature = /^\s*feature\s+([A-Za-z0-9]{4})\b/.exec(code);
    const cls = /^\s*@([A-Za-z0-9_.-]+)\s*=/.exec(code);
    if (open?.kind === "prefix" && (prefix || feature || cls)) open = null;
    if (open) {
      open.end = i + 1;
      const done = open.kind === "class" ? code.includes(";") : new RegExp(`\\}\\s*${open.name}\\s*;`).test(code);
      if (done) open = null;
      return;
    }
    const entry: FeatureEntry | null = prefix ? { kind: "prefix", name: prefix[1], line: i + 1, end: i + 1 }
      : feature ? { kind: "feature", name: feature[1], line: i + 1, end: i + 1 }
      : cls ? { kind: "class", name: `@${cls[1]}`, line: i + 1, end: i + 1 }
      : null;
    if (!entry) return;
    out.push(entry);
    const closed = entry.kind === "class" ? code.includes(";") : entry.kind === "feature" && new RegExp(`\\}\\s*${entry.name}\\s*;`).test(code);
    if (!closed) open = entry;
  });
  return out;
}
