/** Path editing gestures (SMO-469, Handbook 3.1–3.3), apart from the component so they can be tested. */

import type { EditNode, EditPath } from "./outline";
import type { Pt, Segment } from "./editTools";

const isOn = (n: EditNode) => n.kind !== "offcurve";
const clone = (paths: EditPath[]): EditPath[] => paths.map((p) => ({ ...p, nodes: p.nodes.map((n) => ({ ...n })) }));
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const whole = (p: Pt): Pt => ({ x: Math.round(p.x), y: Math.round(p.y) });

const controls = (p: EditPath, seg: Segment): Pt[] => [seg.start, ...seg.offs, seg.end].map((i) => p.nodes[i]);

function at(ctrl: Pt[], t: number): Pt {
  let pts = ctrl;
  while (pts.length > 1) pts = pts.slice(1).map((q, i) => lerp(pts[i], q, t));
  return pts[0];
}

/** Where along the segment (0–1) `pt` is closest. */
export function nearestT(paths: EditPath[], seg: Segment, pt: Pt): number {
  const ctrl = controls(paths[seg.pi], seg);
  let best = 0.5, dist = Infinity;
  for (let i = 1; i < 200; i++) {
    const t = i / 200, q = at(ctrl, t), d = Math.hypot(q.x - pt.x, q.y - pt.y);
    if (d < dist) { best = t; dist = d; }
  }
  return best;
}

/** The extreme or inflection of a cubic segment nearest to `t`, or null when it has none. */
export function featureT(paths: EditPath[], seg: Segment, t: number): number | null {
  const ctrl = controls(paths[seg.pi], seg);
  if (ctrl.length !== 4) return null;
  const [p0, p1, p2, p3] = ctrl;
  const roots = (a: number, b: number, c: number): number[] => {
    if (Math.abs(a) < 1e-9) return Math.abs(b) < 1e-9 ? [] : [-c / b];
    const d = b * b - 4 * a * c;
    return d < 0 ? [] : [(-b - Math.sqrt(d)) / (2 * a), (-b + Math.sqrt(d)) / (2 * a)];
  };
  // The derivative of each coordinate is a quadratic: its roots are the extremes.
  const extremes = (["x", "y"] as const).flatMap((k) => {
    const a = -p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k], b = 2 * (p0[k] - 2 * p1[k] + p2[k]), c = p1[k] - p0[k];
    return roots(a, b, c);
  });
  // Inflections: where the cross product of the first and second derivative is zero.
  const a = { x: p1.x - p0.x, y: p1.y - p0.y };
  const u = { x: p2.x - p1.x - a.x, y: p2.y - p1.y - a.y };
  const w = { x: p3.x - p2.x - (p2.x - p1.x) - u.x, y: p3.y - p2.y - (p2.y - p1.y) - u.y };
  const cross = (m: Pt, n: Pt) => m.x * n.y - m.y * n.x;
  const found = [...extremes, ...roots(cross(u, w), cross(a, w), cross(a, u))].filter((r) => r > 0.01 && r < 0.99);
  return found.length ? found.reduce((best, r) => (Math.abs(r - t) < Math.abs(best - t) ? r : best)) : null;
}

/** A new node on the segment at `t`, keeping the outline as it was. */
export function insertOnSegment(paths: EditPath[], seg: Segment, t: number): { paths: EditPath[]; node: number } | null {
  if (paths[seg.pi].locked || (seg.offs.length !== 0 && seg.offs.length !== 2)) return null;
  const next = clone(paths);
  const nodes = next[seg.pi].nodes;
  const ctrl = controls(paths[seg.pi], seg);
  const off = (p: Pt): EditNode => ({ ...whole(p), kind: "offcurve", smooth: false });
  let added: EditNode[];
  if (seg.offs.length === 0) {
    added = [{ ...whole(at(ctrl, t)), kind: "line", smooth: false }];
  } else {
    // de Casteljau: the two halves' handles.
    const [p0, p1, p2, p3] = ctrl;
    const a = lerp(p0, p1, t), b = lerp(p1, p2, t), c = lerp(p2, p3, t), d = lerp(a, b, t), e = lerp(b, c, t);
    added = [off(a), off(d), { ...whole(lerp(d, e, t)), kind: "curve", smooth: true }, off(e), off(c)];
  }
  // The old handles go; the new nodes follow the segment's first point.
  for (const i of [...seg.offs].sort((x, y) => y - x)) nodes.splice(i, 1);
  const startAt = seg.start - seg.offs.filter((i) => i < seg.start).length;
  nodes.splice(startAt + 1, 0, ...added);
  return { paths: next, node: startAt + 1 + (seg.offs.length ? 2 : 0) };
}

/** Breaks the outline at an on-curve node: a closed path opens there, an open one splits. */
export function openAt(paths: EditPath[], pi: number, ni: number): EditPath[] | null {
  const p = paths[pi];
  if (!p || p.locked || !p.nodes[ni] || !isOn(p.nodes[ni])) return null;
  const next = clone(paths);
  const nodes = next[pi].nodes;
  const start = (n: EditNode): EditNode => ({ ...n, kind: "line", smooth: false });
  const end = (n: EditNode): EditNode => ({ ...n, smooth: false });
  if (p.closed) {
    const turned = [...nodes.slice(ni), ...nodes.slice(0, ni)];
    next[pi] = { ...next[pi], closed: false, nodes: [start(turned[0]), ...turned.slice(1), end(turned[0])] };
    return next;
  }
  if (ni === 0 || ni === nodes.length - 1) return null;
  next.splice(pi, 1, { ...next[pi], nodes: [...nodes.slice(0, ni), end(nodes[ni])] }, { ...next[pi], nodes: [start(nodes[ni]), ...nodes.slice(ni + 1)] });
  return next;
}

const reversed = (nodes: EditNode[]): EditNode[] => {
  // Each segment's kind belongs to the point it arrives at, so it moves along.
  const ons = nodes.map((n, i) => (isOn(n) ? i : -1)).filter((i) => i >= 0);
  const out = [...nodes].reverse().map((n) => ({ ...n }));
  const kinds = ons.map((i) => nodes[i].kind);
  ons.forEach((i, k) => {
    const target = out[nodes.length - 1 - i];
    target.kind = k + 1 < ons.length ? kinds[k + 1] : "line";
  });
  return out;
};

/** The index of the other open path (or end) whose end lies within `tol` of this end. */
export function endNear(paths: EditPath[], pi: number, ni: number, tol: number): { pi: number; ni: number } | null {
  const p = paths[pi];
  if (!p || p.closed || (ni !== 0 && ni !== p.nodes.length - 1)) return null;
  const here = p.nodes[ni];
  for (let qi = 0; qi < paths.length; qi++) {
    const q = paths[qi];
    if (q.closed || q.locked) continue;
    for (const qn of [0, q.nodes.length - 1]) {
      if (qi === pi && qn === ni) continue;
      if (qi === pi && q.nodes.filter(isOn).length < 3) continue;
      if (Math.hypot(q.nodes[qn].x - here.x, q.nodes[qn].y - here.y) <= tol) return { pi: qi, ni: qn };
    }
  }
  return null;
}

/** Joins the dragged end to the end it was dropped on: the same path closes, two become one. */
export function joinEnds(paths: EditPath[], from: { pi: number; ni: number }, onto: { pi: number; ni: number }): EditPath[] {
  const next = clone(paths);
  const a = next[from.pi], b = next[onto.pi];
  if (from.pi === onto.pi) {
    const nodes = from.ni === 0 ? reversed(a.nodes) : a.nodes;
    // The last point is the first one again: it takes over how the segment arrives.
    const last = nodes[nodes.length - 1];
    const rest = nodes.slice(0, -1);
    rest[0] = { ...rest[0], kind: last.kind };
    next[from.pi] = { ...a, closed: true, nodes: rest };
    return next;
  }
  const head = from.ni === 0 ? reversed(a.nodes) : a.nodes;
  const tail = onto.ni === 0 ? b.nodes : reversed(b.nodes);
  // The dragged end lands on the other one: keep the point it was dropped on.
  const joined = [...head.slice(0, -1), { ...tail[0], kind: head[head.length - 1].kind }, ...tail.slice(1)];
  next[from.pi] = { ...a, nodes: joined };
  next.splice(onto.pi, 1);
  return next;
}

/**
 * Ctrl+Alt+arrows: the selected points move and the handles of their segments stretch
 * in proportion, so curves keep their shape between the points.
 */
export function nudgeProportional(paths: EditPath[], selection: ReadonlySet<string>, dx: number, dy: number): EditPath[] {
  const next = clone(paths);
  paths.forEach((p, pi) => {
    if (p.locked) return;
    const picked = (i: number) => selection.has(`${pi}:${i}`) && isOn(p.nodes[i]);
    p.nodes.forEach((n, i) => { if (picked(i)) next[pi].nodes[i] = { ...next[pi].nodes[i], x: n.x + dx, y: n.y + dy }; });
    const ons = p.nodes.map((n, i) => (isOn(n) ? i : -1)).filter((i) => i >= 0);
    ons.forEach((start, k) => {
      if (k + 1 === ons.length && !p.closed) return;
      const end = ons[(k + 1) % ons.length];
      if (!picked(start) && !picked(end)) return;
      for (let i = (start + 1) % p.nodes.length; i !== end; i = (i + 1) % p.nodes.length) {
        for (const axis of ["x", "y"] as const) {
          const d = axis === "x" ? dx : dy;
          const a = p.nodes[start][axis], b = p.nodes[end][axis], span = b - a;
          const share = Math.abs(span) < 1e-9 ? (picked(start) ? 1 : 0) : (p.nodes[i][axis] - a) / span;
          const moved = (picked(start) ? (1 - share) * d : 0) + (picked(end) ? share * d : 0);
          next[pi].nodes[i][axis] = Math.round(p.nodes[i][axis] + moved);
        }
      }
    });
  });
  return next;
}

/** The opposite handle of a smooth point copies this one's length and angle. */
export function mirrorHandle(paths: EditPath[], pi: number, ni: number): EditPath[] | null {
  const p = paths[pi];
  if (!p || p.locked || !p.nodes[ni] || isOn(p.nodes[ni])) return null;
  const n = p.nodes.length;
  for (const dir of [-1, 1]) {
    const on = (ni + dir + n) % n, other = (ni + 2 * dir + n) % n;
    if (!p.closed && (ni + 2 * dir < 0 || ni + 2 * dir >= n)) continue;
    if (!isOn(p.nodes[on]) || !p.nodes[on].smooth || isOn(p.nodes[other])) continue;
    const next = clone(paths);
    const c = p.nodes[on], h = p.nodes[ni];
    next[pi].nodes[other] = { ...next[pi].nodes[other], x: 2 * c.x - h.x, y: 2 * c.y - h.y };
    return next;
  }
  return null;
}

/** A component's matrix as the numbers the info box shows: scale, rotation and slant. */
export function componentParts(t: readonly number[]): { sx: number; sy: number; rotation: number; slant: number } {
  const [a, b, c, d] = t;
  const r = Math.atan2(b, a), cos = Math.cos(r), sin = Math.sin(r);
  const sy = d * cos - c * sin;
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    sx: round(Math.hypot(a, b) * 100),
    sy: round(sy * 100),
    rotation: round((r * 180) / Math.PI),
    slant: round(sy === 0 ? 0 : (Math.atan((c * cos + d * sin) / sy) * 180) / Math.PI),
  };
}

/** The matrix for those numbers, keeping the offset. */
export function componentMatrix(p: { sx: number; sy: number; rotation: number; slant: number }, offset: readonly number[]): number[] {
  const r = (p.rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  const sx = p.sx / 100, sy = p.sy / 100, shear = Math.tan((p.slant * Math.PI) / 180) * sy;
  return [cos * sx, sin * sx, cos * shear - sin * sy, sin * shear + cos * sy, offset[0], offset[1]];
}
