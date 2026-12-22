/** The timing graph of an interpolation curve (Handbook, Higher-Order Interpolation):
 * how far along its way a node is at each step from one master to the next. Steep
 * parts move fast, flat parts slowly; a straight line at even speed is the diagonal. */
export function timing(at: (t: number) => [number, number], steps = 32): number[] {
  const lengths = [0];
  let last = at(0);
  for (let i = 1; i <= steps; i++) {
    const next = at(i / steps);
    lengths.push(lengths[i - 1] + Math.hypot(next[0] - last[0], next[1] - last[1]));
    last = next;
  }
  const total = lengths[steps];
  // A node that doesn't move has no timing: show the even diagonal.
  return lengths.map((l, i) => (total > 1e-9 ? l / total : i / steps));
}
