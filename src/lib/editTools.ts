/** Edit View tool logic (Handbook 3.1, 3.2, 3.8), kept apart from the component so it can be tested. */

import type { EditNode, EditPath } from "./outline";

// Small copies of outline.ts helpers: type-only imports keep this file loadable by the
// Node test runner, which doesn't resolve extensionless sibling imports.
const isOn = (n: EditNode) => n.kind !== "offcurve";
const nodeKey = (pi: number, ni: number) => `${pi}:${ni}`;
const clonePaths = (paths: EditPath[]): EditPath[] =>
  paths.map((p) => ({ ...p, nodes: p.nodes.map((n) => ({ ...n })) }));

export interface Pt {
  x: number;
  y: number;
}

const off = (p: Pt): EditNode => ({ x: p.x, y: p.y, kind: "offcurve", smooth: false });

// ---------- Pen (Draw tool) ----------

/** The path being drawn and the outgoing handle of its last curve point, if any. */
export interface PenState {
  path: number | null;
  pendingOut: Pt | null;
}

export interface PenDown {
  paths: EditPath[];
  pen: PenState;
  /** The path was closed on its first point. */
  closed: boolean;
  /** The node a drag from here pulls handles out of. */
  drag?: { pi: number; ni: number };
}

/**
 * A pen click at `p`: starts a path, adds a corner point (or a curve point after a
 * dragged one), or closes the open path when `nearFirst` says the click hit its
 * first point and it has at least two points. `paths` is changed in place.
 */
export function penDown(paths: EditPath[], pen: PenState, p: Pt, nearFirst: (first: EditNode) => boolean): PenDown {
  const open = pen.path !== null && paths[pen.path] && !paths[pen.path].closed ? paths[pen.path] : null;
  if (!open || pen.path === null) {
    paths.push({ closed: false, nodes: [{ ...p, kind: "line", smooth: false }] });
    return { paths, pen: { path: paths.length - 1, pendingOut: null }, closed: false, drag: { pi: paths.length - 1, ni: 0 } };
  }
  const first = open.nodes[0];
  if (open.nodes.filter(isOn).length >= 2 && nearFirst(first)) {
    if (pen.pendingOut) {
      open.nodes.push(off(pen.pendingOut), off(first));
      first.kind = "curve";
    } else first.kind = "line";
    open.closed = true;
    return { paths, pen: { path: null, pendingOut: null }, closed: true };
  }
  if (pen.pendingOut) open.nodes.push(off(pen.pendingOut), off(p), { ...p, kind: "curve", smooth: false });
  else open.nodes.push({ ...p, kind: "line", smooth: false });
  return { paths, pen: { path: pen.path, pendingOut: null }, closed: false, drag: { pi: pen.path, ni: open.nodes.length - 1 } };
}

/**
 * Dragging from the point just placed at `origin`: it becomes a smooth curve point
 * with handles mirrored around it, the incoming one now and the outgoing one
 * (`pendingOut`) for the next segment. Returns new paths; `base` is left alone.
 */
export function penDrag(
  base: EditPath[], pi: number, ni: number, origin: Pt, to: Pt,
  /** SMO-91: an incoming handle to keep instead of the mirrored one (Alt or Ctrl). */
  fixedIn?: Pt, smooth = true,
): { paths: EditPath[]; pendingOut: Pt; inHandle: Pt } {
  const v = { x: Math.round(to.x - origin.x), y: Math.round(to.y - origin.y) };
  const next = clonePaths(base);
  const p = next[pi];
  let i = ni;
  p.nodes[i].smooth = smooth;
  const inHandle = fixedIn ?? { x: origin.x - v.x, y: origin.y - v.y };
  if (i > 0) {
    if (p.nodes[i].kind === "curve") p.nodes[i - 1] = off(inHandle);
    else {
      const prev = p.nodes[i - 1];
      p.nodes.splice(i, 0, off(prev), off(inHandle));
      i += 2;
      p.nodes[i].kind = "curve";
    }
  }
  return { paths: next, pendingOut: { x: origin.x + v.x, y: origin.y + v.y }, inHandle };
}

/**
 * SMO-91 · The incoming handle while drawing with a modifier (Handbook 3.1.1): with Alt
 * it stays where it was (only the next segment's handle moves, a corner); with Ctrl it
 * keeps its length but stays on one line with the outgoing handle (still smooth).
 */
export function penInHandle(mode: "alt" | "ctrl", origin: Pt, lastIn: Pt, out: Pt): Pt {
  if (mode === "alt") return lastIn;
  const len = Math.hypot(lastIn.x - origin.x, lastIn.y - origin.y);
  const ox = out.x - origin.x, oy = out.y - origin.y;
  const ol = Math.hypot(ox, oy);
  if (ol < 1e-9) return lastIn;
  return { x: Math.round(origin.x - (ox / ol) * len), y: Math.round(origin.y - (oy / ol) * len) };
}

// ---------- Selecting ----------

/** Every node of the unlocked paths (Ctrl+A, Edit › Select All). */
export function allNodeKeys(paths: EditPath[]): Set<string> {
  return new Set(paths.flatMap((p, pi) => (p.locked ? [] : p.nodes.map((_, ni) => nodeKey(pi, ni)))));
}

/** Edit › Invert Selection: the unlocked nodes that aren't selected. */
export function invertNodeSelection(paths: EditPath[], selection: ReadonlySet<string>): Set<string> {
  return new Set([...allNodeKeys(paths)].filter((k) => !selection.has(k)));
}

/** Double-clicking the outline (or a handle) selects its whole path. */
export function pathNodeKeys(paths: EditPath[], pi: number): Set<string> {
  return new Set(paths[pi]?.nodes.map((_, ni) => nodeKey(pi, ni)) ?? []);
}

/**
 * The selection after clicking the node `hit`: Shift adds or removes it; a plain
 * click selects only it, unless it is already selected (so a drag moves the whole
 * selection). `fresh` says whether other kinds of selection should be cleared.
 */
export function clickNode(selection: ReadonlySet<string>, hit: string, shift: boolean): { selection: Set<string>; fresh: boolean } {
  if (shift) {
    const next = new Set(selection);
    if (next.has(hit)) next.delete(hit);
    else next.add(hit);
    return { selection: next, fresh: false };
  }
  if (selection.has(hit)) return { selection: new Set(selection), fresh: false };
  return { selection: new Set([hit]), fresh: true };
}

/**
 * SMO-91 · Tab / Shift+Tab with one node selected: the next / previous on-curve node
 * along its path. Closed paths wrap around; open paths stop at their ends. Null when
 * the selection isn't a single point.
 */
export function stepPoint(paths: EditPath[], selection: ReadonlySet<string>, dir: 1 | -1): Set<string> | null {
  if (selection.size !== 1) return null;
  const [pi, ni] = [...selection][0].split(":").map(Number);
  const p = paths[pi];
  if (!p?.nodes[ni]) return null;
  const n = p.nodes.length;
  let i = ni;
  for (let step = 0; step < n; step++) {
    const j = i + dir;
    if (j < 0 || j >= n) {
      if (!p.closed) return new Set([nodeKey(pi, ni)]);
      i = (j + n) % n;
    } else i = j;
    if (isOn(p.nodes[i])) return new Set([nodeKey(pi, i)]);
  }
  return new Set([nodeKey(pi, ni)]);
}

/** A segment of a path: its on-curve start and end, and the handles between. */
export interface Segment {
  pi: number;
  start: number;
  end: number;
  offs: number[];
}

/** The segments of path `pi`, each from one on-curve node to the next. */
export function segmentsOf(p: EditPath, pi: number): Segment[] {
  const n = p.nodes.length;
  const ons = p.nodes.map((nd, i) => (isOn(nd) ? i : -1)).filter((i) => i >= 0);
  const out: Segment[] = [];
  for (let k = 0; k < ons.length; k++) {
    const start = ons[k];
    if (k + 1 === ons.length && !p.closed) break;
    const end = ons[(k + 1) % ons.length];
    const offs: number[] = [];
    for (let i = (start + 1) % n; i !== end; i = (i + 1) % n) offs.push(i);
    if (ons.length === 1 && offs.length === 0) break;
    out.push({ pi, start, end, offs });
  }
  return out;
}

function pointAt(ctrl: Pt[], t: number): Pt {
  let pts = ctrl;
  while (pts.length > 1) pts = pts.slice(1).map((q, i) => ({ x: pts[i].x + (q.x - pts[i].x) * t, y: pts[i].y + (q.y - pts[i].y) * t }));
  return pts[0];
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * SMO-91 · The segment of an unlocked path under `pt` (font units), within `tol`
 * units: the nearest one. Curves are measured along 24 steps.
 */
export function hitSegment(paths: EditPath[], pt: Pt, tol: number): Segment | null {
  let best: Segment | null = null;
  let bestD = tol;
  paths.forEach((p, pi) => {
    if (p.locked) return;
    for (const seg of segmentsOf(p, pi)) {
      const ctrl = [seg.start, ...seg.offs, seg.end].map((i) => p.nodes[i]);
      let d = Infinity;
      if (seg.offs.length === 0) d = distToSegment(pt, ctrl[0], ctrl[1]);
      else {
        let prev: Pt = ctrl[0];
        for (let k = 1; k <= 24; k++) {
          const q = pointAt(ctrl, k / 24);
          d = Math.min(d, distToSegment(pt, prev, q));
          prev = q;
        }
      }
      if (d <= bestD) { bestD = d; best = seg; }
    }
  });
  return best;
}

/** Clicking a segment selects its two nodes (dragging then moves them with their handles). */
export function segmentKeys(seg: Segment): Set<string> {
  return new Set([nodeKey(seg.pi, seg.start), nodeKey(seg.pi, seg.end)]);
}

/**
 * SMO-91 · Alt+click on a straight segment: it becomes a curve with its handles at
 * thirds, so the outline stays the same. Null for a segment that is already a curve.
 */
export function lineToCurve(paths: EditPath[], seg: Segment): EditPath[] | null {
  if (seg.offs.length) return null;
  const next = clonePaths(paths);
  const p = next[seg.pi];
  if (p.locked) return null;
  const a = p.nodes[seg.start], b = p.nodes[seg.end];
  const third = (t: number): EditNode => off({ x: Math.round(a.x + (b.x - a.x) * t), y: Math.round(a.y + (b.y - a.y) * t) });
  const handles = [third(1 / 3), third(2 / 3)];
  if (seg.end > seg.start) {
    p.nodes.splice(seg.start + 1, 0, ...handles);
    p.nodes[seg.end + 2].kind = "curve";
  } else {
    // The closing segment: its handles go after the last node.
    p.nodes.push(...handles);
    p.nodes[seg.end].kind = "curve";
  }
  return next;
}

/** SMO-91 · Alt+arrows and Alt+drag: the selected points move without their handles. */
export function movePointsOnly(paths: EditPath[], selection: ReadonlySet<string>, dx: number, dy: number): EditPath[] {
  const next = clonePaths(paths);
  for (const k of selection) {
    const [pi, ni] = k.split(":").map(Number);
    const n = next[pi]?.nodes[ni];
    if (!n || next[pi].locked) continue;
    n.x = paths[pi].nodes[ni].x + dx;
    n.y = paths[pi].nodes[ni].y + dy;
  }
  return next;
}

// ---------- Moving and converting ----------

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/**
 * How far an arrow key moves the selection: the font's keyboard increments (SMO-68),
 * by default 1 unit, 10 with Shift and 100 with Ctrl.
 */
export function nudgeStep(key: string, mods: { shift: boolean; ctrl: boolean }, steps = { small: 1, big: 10, huge: 100 }): [number, number] | null {
  const d = ARROWS[key];
  if (!d) return null;
  const m = mods.ctrl ? steps.huge : mods.shift ? steps.big : steps.small;
  return [d[0] * m, d[1] * m];
}

/**
 * Enter: switches the selected on-curve nodes between smooth and corner. A corner is
 * never super-smooth. Returns null when nothing changes.
 */
export function toggleSmooth(paths: EditPath[], selection: ReadonlySet<string>): EditPath[] | null {
  const next = clonePaths(paths);
  let changed = false;
  for (const k of selection) {
    const [pi, ni] = k.split(":").map(Number);
    const n = next[pi]?.nodes[ni];
    if (n && isOn(n) && !next[pi].locked) {
      n.smooth = !n.smooth;
      if (!n.smooth) n.g2 = false;
      changed = true;
    }
  }
  return changed ? next : null;
}

/**
 * Level handles: turns the handles of the selected on-curve nodes flat or upright,
 * whichever is nearer, keeping their lengths. A smooth node's two handles share one
 * direction. Returns null when nothing changes.
 */
export function levelHandles(paths: EditPath[], selection: ReadonlySet<string>): EditPath[] | null {
  const next = clonePaths(paths);
  let changed = false;
  for (const k of selection) {
    const [pi, ni] = k.split(":").map(Number);
    const path = next[pi];
    const node = path?.nodes[ni];
    if (!node || !isOn(node) || path.locked) continue;
    const count = path.nodes.length;
    const handles = [-1, 1].flatMap((d) => {
      const i = path.closed ? (ni + d + count) % count : ni + d;
      const h = path.nodes[i];
      return h && !isOn(h) ? [{ h, dx: h.x - node.x, dy: h.y - node.y }] : [];
    });
    if (!handles.length) continue;
    // A smooth point's one handle beside a straight segment stays in line with it:
    // turning it would put a kink in the point.
    if (node.smooth && handles.length === 1 && [-1, 1].some((d) => {
      const beside = path.nodes[path.closed ? (ni + d + count) % count : ni + d];
      return !!beside && isOn(beside);
    })) continue;
    const longest = handles.reduce((a, b) => (Math.hypot(b.dx, b.dy) > Math.hypot(a.dx, a.dy) ? b : a));
    for (const one of handles) {
      const lead = node.smooth ? longest : one;
      const flat = Math.abs(lead.dx) >= Math.abs(lead.dy);
      const length = Math.hypot(one.dx, one.dy);
      // A handle square to the axis points away from the other one.
      const sign = Math.sign(flat ? one.dx : one.dy) || -Math.sign(flat ? lead.dx : lead.dy);
      const x = flat ? Math.round(node.x + sign * length) : node.x;
      const y = flat ? node.y : Math.round(node.y + sign * length);
      if (x !== one.h.x || y !== one.h.y) changed = true;
      one.h.x = x;
      one.h.y = y;
    }
  }
  return changed ? next : null;
}

/**
 * Edit › Keep Layer Selection in Sync (Handbook 10.8.2): whether the selection may stay
 * when switching to another layer of the glyph. Only when it's on and the two layers
 * have the same paths with the same number of points, so each selected point means
 * the same point there.
 */
export function keepSelectionOnSwitch(before: EditPath[], after: EditPath[], enabled: boolean): boolean {
  return enabled && before.length === after.length && before.every((p, i) => p.nodes.length === after[i].nodes.length);
}

// ---------- Panning ----------

/** The canvas view: scale and the screen position of the font origin. */
export interface View {
  s: number;
  ox: number;
  oy: number;
}

/** The Hand tool (or Space): the canvas follows the pointer from where the drag began. */
export function panTo(start: View, from: Pt, to: Pt): View {
  return { ...start, ox: start.ox + to.x - from.x, oy: start.oy + to.y - from.y };
}

/**
 * The mouse wheel without Ctrl or Alt (those zoom): scrolling pans vertically, Shift
 * turns it into horizontal panning, and a trackpad's sideways scroll pans sideways.
 */
export function wheelPan(view: View, e: { deltaX: number; deltaY: number; shiftKey: boolean }): View {
  if (e.shiftKey) return { ...view, ox: view.ox - e.deltaY };
  return { ...view, ox: view.ox - e.deltaX, oy: view.oy - e.deltaY };
}

// ---------- Zooming (SMO-49, Handbook 3.8.1) ----------

/** The zoom limits the canvas keeps to: 2% to 4000%. */
export const MIN_SCALE = 0.02;
export const MAX_SCALE = 40;
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/** Zooming by `factor` around the screen point `at`, which stays where it is. */
export function zoomView(view: View, factor: number, at: Pt): View {
  const s = clampScale(view.s * factor);
  return { s, ox: at.x - ((at.x - view.ox) * s) / view.s, oy: at.y - ((at.y - view.oy) * s) / view.s };
}

/**
 * The Zoom tool's drag: the view that fits the screen rectangle from `a` to `b` into
 * a canvas `w` × `h`, centred (the longer side decides). A rectangle a few pixels
 * across counts as a click: null.
 */
export function zoomToRect(view: View, a: Pt, b: Pt, w: number, h: number): View | null {
  const rw = Math.abs(b.x - a.x), rh = Math.abs(b.y - a.y);
  if (rw < 4 || rh < 4) return null;
  // The rectangle's centre in font units (screen y grows downward, font y upward).
  const cx = ((a.x + b.x) / 2 - view.ox) / view.s;
  const cy = (view.oy - (a.y + b.y) / 2) / view.s;
  const s = clampScale(view.s * Math.min(w / rw, h / rh));
  return { s, ox: w / 2 - cx * s, oy: h / 2 + cy * s };
}

// ---------- Inflections (SMO-46, Handbook 3.2.15) ----------

/**
 * Where the cubic curves of `paths` change the direction they bend, for View › Show
 * Inflections (the same calculation as `Piece::inflections` in kernest-core). Each
 * cubic segment has at most two; straight lines and quadratic curves have none.
 */
export function inflectionPoints(paths: EditPath[]): Pt[] {
  const out: Pt[] = [];
  paths.forEach((p, pi) => {
    for (const seg of segmentsOf(p, pi)) {
      if (seg.offs.length !== 2 || p.nodes[seg.end].kind !== "curve") continue;
      const [p0, p1, p2, p3] = [seg.start, ...seg.offs, seg.end].map((i) => p.nodes[i]);
      const a = { x: p1.x - p0.x, y: p1.y - p0.y };
      const u = { x: p2.x - p1.x - a.x, y: p2.y - p1.y - a.y };
      const w = { x: p3.x - p2.x - (p2.x - p1.x) - u.x, y: p3.y - p2.y - (p2.y - p1.y) - u.y };
      const cross = (m: Pt, n: Pt) => m.x * n.y - m.y * n.x;
      const [q2, q1, q0] = [cross(u, w), cross(a, w), cross(a, u)];
      const scale = Math.max(Math.abs(q2), Math.abs(q1), Math.abs(q0));
      if (scale < 1e-9) continue;
      const ts: number[] = [];
      if (Math.abs(q2) < 1e-9 * scale) {
        if (Math.abs(q1) > 1e-12) ts.push(-q0 / q1);
      } else {
        const disc = q1 * q1 - 4 * q2 * q0;
        if (disc > 1e-12 * scale * scale) {
          const r = Math.sqrt(disc);
          ts.push((-q1 - r) / (2 * q2), (-q1 + r) / (2 * q2));
        }
      }
      for (const t of ts) {
        if (t <= 1e-3 || t >= 1 - 1e-3) continue;
        out.push(pointAt([p0, p1, p2, p3], t));
      }
    }
  });
  return out;
}
