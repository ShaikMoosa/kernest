// The six first steps that Help and the tour list.

export const STEP_IDS = ["created", "drawn", "built", "spaced", "instance", "exported"] as const;

/** How many of the six are done. Settings may also hold steps that are no longer listed. */
export const countSteps = (completed: string[]) => STEP_IDS.filter((id) => completed.includes(id)).length;

/** Which of the drawing steps the font's glyphs show as done: n and o, then h, m, u and r.
 * A font without those letters counts any drawing. */
export function drawnSteps(glyphs: { name: string; lsb: number | null }[]) {
  const done = (names: string[], without: boolean) => {
    const there = glyphs.filter((g) => names.includes(g.name));
    return there.length ? there.every((g) => g.lsb !== null) : without;
  };
  const drawn = done(["n", "o"], glyphs.some((g) => g.lsb !== null));
  return { drawn, built: done(["h", "m", "u", "r"], drawn) };
}
