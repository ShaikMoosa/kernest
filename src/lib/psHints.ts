// PostScript stem and ghost hints linked to nodes (SMO-497).
import type { Hint, NodeRef } from "./backend";
import { isOn, type EditPath } from "./outline.ts";

const at = (paths: EditPath[], [p, n]: NodeRef, horizontal: boolean): number | null => {
  const node = paths[p]?.nodes[n];
  return node ? (horizontal ? node.y : node.x) : null;
};

/** A stem between two nodes, its origin on the lower (or left) one. */
function stem(paths: EditPath[], a: NodeRef, b: NodeRef, horizontal: boolean): Hint | null {
  const x = at(paths, a, horizontal), y = at(paths, b, horizontal);
  if (x === null || y === null || x === y) return null;
  const [origin, target] = x < y ? [a, b] : [b, a];
  return { horizontal, position: Math.min(x, y), width: Math.abs(y - x), origin, target };
}

/** The hints the picked nodes make: a ghost hint from one node, a stem from two, or
 * one stem per path when several paths each have two. `middle` decides which edge a
 * ghost marks: the top or right one above it, the other one below. */
export function hintsFromNodes(paths: EditPath[], picked: NodeRef[], horizontal: boolean, middle: number): Hint[] {
  const nodes = picked.filter(([p, n]) => !!paths[p]?.nodes[n] && isOn(paths[p].nodes[n]));
  if (nodes.length === 1) {
    const position = at(paths, nodes[0], horizontal)!;
    return [{ horizontal, position, width: 0, ghostTop: position >= middle, origin: nodes[0] }];
  }
  if (nodes.length === 2) {
    const made = stem(paths, nodes[0], nodes[1], horizontal);
    return made ? [made] : [];
  }
  const byPath = new Map<number, NodeRef[]>();
  for (const ref of nodes) byPath.set(ref[0], [...(byPath.get(ref[0]) ?? []), ref]);
  return [...byPath.values()].flatMap((pair) => {
    const made = pair.length === 2 ? stem(paths, pair[0], pair[1], horizontal) : null;
    return made ? [made] : [];
  });
}

/** `h` with its origin (`end` "origin") or far edge moved to `value`, linked to
 * `node` when it was dropped on one. */
export function moveHintEdge(paths: EditPath[], h: Hint, end: "origin" | "size", value: number, node: NodeRef | null): Hint {
  let low = h.position, high = h.position + h.width;
  let { origin, target } = h;
  if (h.width === 0 && end === "origin") {
    return { ...h, position: value, origin: node ?? undefined };
  }
  if (end === "origin") {
    low = value;
    origin = node ?? undefined;
  } else {
    high = value;
    target = node ?? undefined;
  }
  // A node lying on the other edge keeps a new stem linked at both ends.
  if (node && !origin) {
    paths.some((path, p) => path.nodes.some((n, i) => {
      const found = isOn(n) && (h.horizontal ? n.y : n.x) === (end === "origin" ? high : low);
      if (found) origin = [p, i];
      return found;
    }));
  }
  if (low > high) {
    [low, high] = [high, low];
    [origin, target] = [target, origin];
  }
  // Without a node at the origin there is nothing for the far edge to hang from.
  if (!origin) target = undefined;
  const out: Hint = { horizontal: h.horizontal, position: low, width: high - low, origin, target };
  if (out.width === 0) out.ghostTop = !!h.ghostTop;
  return out;
}

/** The hint typed or nudged to new numbers: no longer linked. */
export const unlinked = (h: Hint): Hint => ({ horizontal: h.horizontal, position: h.position, width: h.width, ghostTop: h.width === 0 ? h.ghostTop : undefined });

/** A stem turned into a ghost hint on its top (or right) edge. */
export const ghostOf = (h: Hint): Hint => ({ horizontal: h.horizontal, position: h.position + h.width, width: 0, ghostTop: true, origin: h.target });

/** Hints with their edges linked to the nodes that lie on them, where both do. */
export function linkHints(paths: EditPath[], hints: Hint[]): Hint[] {
  const on = (value: number, horizontal: boolean): NodeRef | undefined => {
    for (const [p, path] of paths.entries()) {
      const i = path.nodes.findIndex((n) => isOn(n) && (horizontal ? n.y : n.x) === value);
      if (i >= 0) return [p, i];
    }
    return undefined;
  };
  return hints.map((h) => {
    const origin = on(h.position, h.horizontal);
    const target = h.width === 0 ? undefined : on(h.position + h.width, h.horizontal);
    return origin && (target || h.width === 0) ? { ...h, origin, target } : h;
  });
}
