// The glyphs as the Font View shows them right now (after its filters and search), so
// Shift+Home / Shift+End in the Edit View can step through that list.

let visible: string[] = [];

export function setVisibleOrder(names: string[]) {
  visible = names;
}

/** The glyph before or after `current` in `order`, or null at the ends. */
export function neighbourGlyph(order: readonly string[], current: string, step: 1 | -1): string | null {
  const at = order.indexOf(current);
  // A glyph the list doesn't hold (filtered out) steps to the list's first or last.
  if (at < 0) return order.length ? order[step > 0 ? 0 : order.length - 1] : null;
  return order[at + step] ?? null;
}

export function getVisibleOrder(): readonly string[] {
  return visible;
}
