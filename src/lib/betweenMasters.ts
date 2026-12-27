import type { Location } from "./backend.ts";

/** The word the strip between masters is read in: round, straight and arched letters. */
const WORD = [..."humour"];
const WEIGHTS = ["Thin", "ExtraLight", "Light", "Regular", "Medium", "SemiBold", "Bold", "ExtraBold", "Black"];

/** What the strip sets: the glyph being edited, then the word where the font has its letters. */
export function stripText(glyph: string, names: ReadonlySet<string>): string {
  const word = WORD.every((n) => names.has(n)) ? WORD : [];
  if (!word.length || word.includes(glyph)) return (word.length ? word : [glyph]).map((n) => `/${n}`).join("");
  return [glyph, ...(names.has("space") ? ["space"] : []), ...word].map((n) => `/${n}`).join("");
}

/** A name for a new style: the usual weight name at a round weight, else `fallback` with a number. */
export function styleName(location: Location, taken: string[], fallback: (n: number) => string): string {
  const tags = Object.keys(location);
  const weight = tags.length === 1 && tags[0] === "wght" ? location.wght : 0;
  const usual = weight % 100 === 0 ? WEIGHTS[weight / 100 - 1] : undefined;
  if (usual && !taken.includes(usual)) return usual;
  let n = taken.length + 1;
  while (taken.includes(fallback(n))) n++;
  return fallback(n);
}
