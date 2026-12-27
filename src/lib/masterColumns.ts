/** How many masters are drawn beside each other at most. */
const SHOWN = 3;

/** The masters drawn side by side: up to three in a row that hold the one at `at`. */
export function masterColumns<T>(masters: T[], at: number): { shown: T[]; col: number } {
  const first = Math.max(0, Math.min(at - 1, masters.length - SHOWN));
  return { shown: masters.slice(first, first + SHOWN), col: Math.max(0, at - first) };
}
