/** Glyphs › Select similar (SMO-541). Same stem is worked out by the app itself. */

interface Glyph {
  name: string;
  width: number;
  svg: string;
  components?: string[];
}

/** Glyphs as wide as any selected one. */
export function sameWidth(glyphs: Glyph[], selected: ReadonlySet<string>): string[] {
  const widths = new Set(glyphs.filter((g) => selected.has(g.name)).map((g) => Math.round(g.width)));
  return glyphs.filter((g) => widths.has(Math.round(g.width))).map((g) => g.name);
}

/** Glyphs built with a selected one, directly or through another part. */
export function usesPart(glyphs: Glyph[], selected: ReadonlySet<string>): string[] {
  const users = new Map<string, string[]>();
  for (const g of glyphs) {
    for (const base of g.components ?? []) {
      const list = users.get(base);
      if (list) list.push(g.name);
      else users.set(base, [g.name]);
    }
  }
  const found = new Set<string>();
  const queue = [...selected];
  // The queue grows as it is read: a glyph's users are parts of others too.
  for (const name of queue) {
    for (const user of users.get(name) ?? []) {
      if (found.has(user)) continue;
      found.add(user);
      queue.push(user);
    }
  }
  return glyphs.filter((g) => found.has(g.name)).map((g) => g.name);
}

/** Glyphs with nothing drawn yet. */
export function notDrawn(glyphs: Glyph[]): string[] {
  return glyphs.filter((g) => !g.svg).map((g) => g.name);
}
