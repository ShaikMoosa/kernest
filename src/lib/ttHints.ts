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

// ---- Delta hints (SMO-72 part 4) ----
// A delta's sizes live in Glyphs' `settings = { ppm = { 13 = { y = 0.5; }; }; };`
// (kept in the hint's `extra` text). A size's value is a shift in pixels, or one per
// direction (`x`, `y`); y belongs to horizontal hints.

/** The shifts a delta can have, in eighths of a pixel, up to 2 px either way. */
export const DELTA_SHIFTS: number[] = [-2, -1.5, -1, -0.875, -0.75, -0.625, -0.5, -0.375, -0.25, -0.125, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.5, 2];

type PpmEntry = { x?: number; y?: number; plain?: number };

function tokens(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if ("{}=;(),".includes(c)) { out.push(c); i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"') {
      let w = "";
      i++;
      while (i < text.length && text[i] !== '"') { if (text[i] === "\\") i++; w += text[i] ?? ""; i++; }
      out.push(w);
      i++;
      continue;
    }
    let w = "";
    while (i < text.length && !/\s/.test(text[i]) && !'{}=;(),"'.includes(text[i])) w += text[i++];
    out.push(w);
  }
  return out;
}

/** Every size in a delta's settings, with its value(s). */
function ppmEntries(extra: string | undefined): Map<number, PpmEntry> {
  const out = new Map<number, PpmEntry>();
  const tk = tokens(extra ?? "");
  let i = tk.findIndex((t, j) => t === "ppm" && tk[j + 1] === "=" && tk[j + 2] === "{");
  if (i < 0) return out;
  i += 3;
  while (i + 2 < tk.length && tk[i] !== "}") {
    const size = Number(tk[i]);
    if (tk[i + 1] !== "=") break;
    i += 2;
    const e: PpmEntry = {};
    if (tk[i] === "{") {
      i++;
      while (i + 2 < tk.length && tk[i] !== "}") {
        const v = Number(tk[i + 2]);
        if ((tk[i] === "x" || tk[i] === "y") && tk[i + 1] === "=" && Number.isFinite(v)) e[tk[i] as "x" | "y"] = v;
        i += 3;
        if (tk[i] === ";") i++;
      }
      i++;
    } else {
      const v = Number(tk[i]);
      if (Number.isFinite(v)) e.plain = v;
      i++;
    }
    if (tk[i] === ";") i++;
    if (Number.isInteger(size) && size > 0) out.set(size, e);
  }
  return out;
}

/** A delta's shifts in its direction, smallest size first: [ppem, pixels]. */
export function deltaShifts(h: TtHint): [number, number][] {
  const axis = h.horizontal ? "y" : "x";
  const out: [number, number][] = [];
  for (const [size, e] of ppmEntries(h.extra)) {
    const v = e.plain ?? e[axis];
    if (v !== undefined) out.push([size, v]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** The delta with these shifts in its direction (other settings, and the other
 * direction's shifts, are kept). Written as `{ x = …; y = …; }` per size. */
export function withDeltaShifts(h: TtHint, shifts: [number, number][]): TtHint {
  const axis = h.horizontal ? "y" : "x";
  const other = h.horizontal ? "x" : "y";
  const entries = ppmEntries(h.extra);
  const next = new Map<number, PpmEntry>();
  for (const [size, e] of entries) {
    const keep: PpmEntry = {};
    if (e[other] !== undefined) keep[other] = e[other];
    if (keep[other] !== undefined) next.set(size, keep);
  }
  for (const [size, v] of shifts) next.set(size, { ...(next.get(size) ?? {}), [axis]: v });
  const sizes = [...next.keys()].sort((a, b) => a - b);
  const body = sizes
    .map((s) => {
      const e = next.get(s)!;
      const parts = (["x", "y"] as const).filter((k) => e[k] !== undefined).map((k) => `${k} = ${e[k]};`);
      return `${s} = { ${parts.join(" ")} };`;
    })
    .join(" ");
  const lines = (h.extra ?? "").split("\n").filter((l) => l.trim() && !/^settings\s*=/.test(l.trim()));
  if (sizes.length) lines.push(`settings = { ppm = { ${body} }; };`);
  const extra = lines.map((l) => l + "\n").join("");
  const out: TtHint = { ...h };
  if (extra) out.extra = extra;
  else delete out.extra;
  return out;
}

/** A new delta on one node: `shift` pixels at `ppem`. */
export function makeDelta(node: NodeRef, horizontal: boolean, ppem: number, shift: number): TtHint {
  return withDeltaShifts({ kind: "delta", horizontal, origin: node }, [[ppem, shift]]);
}
