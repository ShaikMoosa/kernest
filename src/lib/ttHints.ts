// SMO-72 part 2 · The TrueType Instructor's rules: which nodes each hint kind takes,
// in the order they were picked. No app calls, so Node tests can load it.

import type { NodeRef, TtHint, TtHintKind } from "./backend";

/** How many picked nodes each kind the tool can add takes. */
export const NODES_NEEDED: Record<Exclude<TtHintKind, "delta">, number> = {
  anchor: 1,
  stem: 2,
  align: 2,
  interpolate: 3,
  diagonal: 4,
};

/**
 * A new hint from the picked nodes, in pick order:
 * - anchor: the node to snap;
 * - stem: its two edges;
 * - align: the reference node, then the node that follows it;
 * - interpolate: the node that moves, then its two references;
 * - diagonal: the two nodes of one edge, then the two of the other.
 * `horizontal` hints control y (up and down), as in Glyphs.
 */
export function makeHint(kind: Exclude<TtHintKind, "delta">, picked: NodeRef[], horizontal: boolean): TtHint | null {
  if (picked.length !== NODES_NEEDED[kind]) return null;
  const [a, b, c, d] = picked;
  switch (kind) {
    case "anchor": return { kind, horizontal, origin: a };
    case "stem":
    case "align": return { kind, horizontal, origin: a, target: b };
    case "interpolate": return { kind, horizontal, origin: a, other1: b, other2: c };
    case "diagonal": return { kind, horizontal, origin: a, target: b, other1: c, other2: d };
  }
}

/** Whether two node refs are the same node. */
export const sameNode = (a: NodeRef, b: NodeRef) => a[0] === b[0] && a[1] === b[1];

/** The picked list after a click: Shift adds or removes the node; a plain click picks only it. */
export function pickNode(picked: NodeRef[], node: NodeRef, add: boolean): NodeRef[] {
  if (!add) return [node];
  return picked.some((p) => sameNode(p, node)) ? picked.filter((p) => !sameNode(p, node)) : [...picked, node].slice(-4);
}

/** The hints shown for one direction: horizontal (y) or vertical (x). */
export function hintsFor(hints: TtHint[], horizontal: boolean): { hint: TtHint; index: number }[] {
  return hints.map((hint, index) => ({ hint, index })).filter(({ hint }) => !!hint.horizontal === horizontal);
}

/** What identifies a hint: its kind, direction and nodes (not its rounding). */
const hintKey = (x: TtHint) => JSON.stringify([x.kind, !!x.horizontal, x.origin, x.target ?? null, x.other1 ?? null, x.other2 ?? null]);

/** Whether an equal hint is already in the list (same kind, direction and nodes). */
export function hasHint(hints: TtHint[], h: TtHint): boolean {
  return indexOfHint(hints, h) >= 0;
}

/** Where a hint is in the list now (-1 when it's gone), so a selection survives undo. */
export function indexOfHint(hints: TtHint[], h: TtHint): number {
  const k = hintKey(h);
  return hints.findIndex((x) => hintKey(x) === k);
}

/** The hint kinds whose marker sits on a node rather than between two. */
export const MARKER_ON_NODE: ReadonlySet<string> = new Set(["anchor", "interpolate", "delta"]);
