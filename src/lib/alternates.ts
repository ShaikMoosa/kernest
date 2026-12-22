/** SMO-491 · Keep Alternates Next to Base Glyph: `a.sc` sorts right after `a`. A glyph
 * whose base isn't in the list, and names like `.notdef`, stay where they are. */
export function alternatesNextToBase<G extends { name: string }>(glyphs: G[]): G[] {
  const at = new Map(glyphs.map((g, i) => [g.name, i]));
  const place = (name: string): [number, number, number] => {
    const own = at.get(name)!;
    const dot = name.indexOf(".", 1);
    const base = dot > 0 ? at.get(name.slice(0, dot)) : undefined;
    return base === undefined ? [own, 0, own] : [base, 1, own];
  };
  return [...glyphs].sort((a, b) => {
    const x = place(a.name);
    const y = place(b.name);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
}
