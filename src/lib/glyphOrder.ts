/** The order the Glyphs views show: capitals, small letters, numbers, then the
 *  rest. Inside a group the font's own order stays, and nothing saved changes. */

type Glyph = { name: string; unicode?: string | null };

function orderGroup({ name, unicode }: Glyph): number {
  const ch = unicode ? String.fromCodePoint(parseInt(unicode, 16)) : name;
  if (/^[A-Z]$/.test(ch)) return 0;
  if (/^[a-z]$/.test(ch)) return 1;
  if (/^[0-9]$/.test(ch)) return 2;
  return 3;
}

export function lettersFirst<G extends Glyph>(glyphs: readonly G[]): G[] {
  return [...glyphs].sort((a, b) => orderGroup(a) - orderGroup(b));
}

/** Whether moving one glyph before the other changes what the views show. */
export function sameOrderGroup(a: Glyph, b: Glyph): boolean {
  return orderGroup(a) === orderGroup(b);
}
