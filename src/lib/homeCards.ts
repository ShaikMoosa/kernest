// What Home shows about a recent font (SMO-542): a few of its letters and how far it
// is, noted while the font is open, so Home never has to open a font to draw its card.

import type { FontView, GlyphSummary } from "./backend";

export interface HomeCard {
  /** A few letters as they were last drawn, each moved to its place. */
  letters: { x: number; d: string }[];
  width: number;
  ascender: number;
  descender: number;
  drawn: number;
  total: number;
  /** The first few glyphs still empty. */
  empty: string[];
  /** The glyph last drawn. */
  glyph?: string;
}

const WORDS = ["Hamb", "HILT", "nono", "AVAV"];
/** Past this the letters aren't kept: the browser's storage is small. */
const LIMIT = 12_000;

/** A space is empty on purpose. */
const counts = (g: GlyphSummary) => g.export && g.category !== "Separator";

export function homeCard(font: Pick<FontView, "glyphs" | "metrics">, glyph?: string): HomeCard {
  const list = font.glyphs.filter(counts);
  const byCharacter = new Map(list.filter((g) => g.svg && g.character).map((g) => [g.character!, g]));
  const word = WORDS.find((w) => [...w].every((c) => byCharacter.has(c)));
  const chosen = word ? [...word].map((c) => byCharacter.get(c)!) : list.filter((g) => g.svg && g.category === "Letter").slice(0, 4);
  let x = 0;
  const letters = chosen.map((g) => {
    const at = { x, d: g.svg };
    x += g.width;
    return at;
  });
  const small = letters.reduce((n, l) => n + l.d.length, 0) <= LIMIT;
  return {
    letters: small ? letters : [],
    width: x,
    ascender: font.metrics.ascender,
    descender: font.metrics.descender,
    drawn: list.filter((g) => g.svg).length,
    total: list.length,
    empty: list.filter((g) => !g.svg).slice(0, 3).map((g) => g.name),
    glyph,
  };
}

const KEY = "kernest.homeCards";
const same = (path: string) => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

function all(): Record<string, HomeCard> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function loadHomeCard(path: string): HomeCard | undefined {
  return all()[same(path)];
}

/** Notes a font's card, keeping only those of the fonts still listed. */
export function saveHomeCard(path: string, font: Pick<FontView, "glyphs" | "metrics">, listed: string[], glyph?: string): void {
  const before = all();
  const wanted = new Set(listed.map(same));
  if (!wanted.has(same(path))) return;
  const next = Object.fromEntries(Object.entries(before).filter(([k]) => wanted.has(k)));
  next[same(path)] = homeCard(font, glyph ?? before[same(path)]?.glyph);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Home shows the font without its letters.
  }
}
