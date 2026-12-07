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
