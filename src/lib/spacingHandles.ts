// Dragging a sidebearing line on the canvas.

/** What a drag of `dx` font units (right is positive) changes on that side. */
export function dragSide(side: "left" | "right", dx: number, m: { lsb: number | null; rsb: number | null; width: number }): { lsb?: number; width: number } {
  const by = Math.round(side === "right" ? dx : -dx);
  const width = Math.max(0, Math.round(m.width) + by);
  // The left sidebearing moves the outline, and the width follows it.
  return side === "left" && m.lsb !== null ? { lsb: Math.round(m.lsb) + width - Math.round(m.width), width } : { width };
}
