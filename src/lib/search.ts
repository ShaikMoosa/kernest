// Search and do anything (SMO-533): commands, settings, glyphs and Handbook pages in one list.

import { matching, type Searchable } from "./menuFilter.ts";

export interface SearchGlyph {
  name: string;
  character: string | null;
  unicode: string | null;
}

/** The glyphs a query names: by name, by the character itself or by its code point. */
export function matchingGlyphs<T extends SearchGlyph>(glyphs: T[], query: string): T[] {
  const q = query.trim();
  if (!q) return [];
  const lower = q.toLowerCase();
  const code = /^(u\+)?[0-9a-f]{4,6}$/i.test(q) ? lower.replace(/^u\+/, "") : null;
  // An exact name or character first, so "A" leads with A rather than with "Aacute".
  const rank = (g: T) => {
    if (g.name === q || g.character === q || (code !== null && g.unicode?.toLowerCase() === code)) return 0;
    if (g.name.toLowerCase() === lower) return 1;
    return g.name.toLowerCase().startsWith(lower) ? 2 : 3;
  };
  return glyphs
    .filter((g) => g.character === q || (code !== null && g.unicode?.toLowerCase() === code) || g.name.toLowerCase().includes(lower))
    .sort((a, b) => rank(a) - rank(b));
}

export interface HelpPage extends Searchable {
  /** The part of the Handbook's address after "#". */
  anchor: string;
}

/** The Handbook's headings, with the anchors GitHub gives them. */
export function handbookPages(markdown: string): HelpPage[] {
  const pages: HelpPage[] = [];
  const used = new Map<string, number>();
  let chapter = "";
  let code = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith("```")) code = !code;
    const heading = !code && /^(#{1,4}) (.+?)\s*$/.exec(line);
    if (!heading) continue;
    const [, level, text] = heading;
    const slug = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const seen = used.get(slug) ?? 0;
    used.set(slug, seen + 1);
    if (level.length === 1) continue; // the title of the whole book
    const label = text.replace(/[`*]/g, "");
    if (level.length === 2) chapter = label;
    pages.push({ path: level.length === 2 ? "" : chapter, label, anchor: seen ? `${slug}-${seen}` : slug });
  }
  return pages;
}

export interface Found<C, S, G, H> {
  commands: C[];
  settings: S[];
  glyphs: G[];
  help: H[];
}

/** What a query finds, kind by kind. With no query only the commands show, as before. */
export function search<C extends Searchable, S extends Searchable, G extends SearchGlyph, H extends Searchable>(
  all: { commands: C[]; settings: S[]; glyphs: G[]; help: H[] }, query: string,
): Found<C, S, G, H> {
  if (!query.trim()) return { commands: all.commands.slice(0, 40), settings: [], glyphs: [], help: [] };
  return {
    commands: matching(all.commands, query).slice(0, 40),
    settings: matching(all.settings, query).slice(0, 6),
    glyphs: matchingGlyphs(all.glyphs, query).slice(0, 8),
    help: matching(all.help, query).slice(0, 6),
  };
}
