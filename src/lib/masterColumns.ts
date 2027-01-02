/** How many masters are drawn beside each other at most. */
const SHOWN = 3;

/** The masters drawn side by side: up to three in a row that hold the one at `at`,
 *  leaving out the hidden ones but never the one at `at`. */
export function masterColumns<T>(masters: T[], at: number, hidden?: ReadonlySet<string>): { shown: T[]; col: number } {
  const current = masters[at];
  const listed = hidden?.size ? masters.filter((m) => m === current || !hidden.has((m as { id: string }).id)) : masters;
  const here = Math.max(0, listed.indexOf(current));
  const first = Math.max(0, Math.min(here - 1, listed.length - SHOWN));
  return { shown: listed.slice(first, first + SHOWN), col: Math.max(0, here - first) };
}
