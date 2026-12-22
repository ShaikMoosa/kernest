import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Compatibility, CompatLayer, CompatSegment } from "../lib/backend";
import { t } from "../lib/i18n";

type Pt = { x: number; y: number };

/** Up to six hues for Show All Masters, in master order. */
const HUES = 6;

function segmentPath(s: CompatSegment, toScreen: (x: number, y: number) => Pt): string {
  const p = (q: [number, number]) => { const v = toScreen(q[0], q[1]); return `${v.x} ${v.y}`; };
  const head = `M${p(s.from)}`;
  if (s.handles.length === 2) return `${head}C${p(s.handles[0])} ${p(s.handles[1])} ${p(s.to)}`;
  if (s.handles.length === 1) return `${head}Q${p(s.handles[0])} ${p(s.to)}`;
  return `${head}L${p(s.to)}`;
}

/** A polyline through the same point in every layer that has it. */
function link(points: Pt[], className: string, key: string) {
  if (points.length < 2) return null;
  return <polyline key={key} points={points.map((q) => `${q.x},${q.y}`).join(" ")} className={className} />;
}

/**
 * View › Show Master Compatibility (Handbook 10.5.4) and View › Show All Masters
 * (10.8.1): every master and intermediate layer of the glyph over the canvas.
 * Compatibility colours each segment green (compatible), amber (turns more than 20°)
 * or red (incompatible), numbers the shapes of the current layer and links start
 * points, components and anchors across layers. All Masters draws each other layer's
 * outline in its own colour, with a legend that switches layers.
 */
export function MasterOverlay({ data, mode, current, toScreen, onPickLayer, onSwapShapes, onSetStart }: {
  data: Compatibility;
  mode: "compat" | "all";
  current: string;
  toScreen: (x: number, y: number) => Pt;
  onPickLayer?: (key: string) => void;
  /** Swaps two of a layer's shapes, by their positions among its shapes. */
  onSwapShapes?: (key: string, a: number, b: number) => void;
  /** Starts a layer's path (by its number among the paths) at another node. */
  onSetStart?: (key: string, path: number, node: number) => void;
}) {
  // A start point being dragged: the layer, its path and where the pointer is.
  const [drag, setDrag] = useState<{ key: string; path: number; at: Pt } | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const local = (e: ReactPointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const near = (a: Pt, at: [number, number]) => {
    const q = toScreen(at[0], at[1]);
    return Math.hypot(q.x - a.x, q.y - a.y);
  };
  // Dropped on another path's start point, the two shapes swap; dropped on a point
  // of its own path, the path starts there.
  const drop = (at: Pt) => {
    const layer = drag && data.layers.find((l) => l.key === drag.key);
    const path = drag && layer ? layer.paths[drag.path] : undefined;
    setDrag(null);
    if (!drag || !layer || !path) return;
    const other = layer.paths.find((p) => p !== path && near(at, p.start) <= 10);
    if (other) return onSwapShapes?.(layer.key, path.index, other.index);
    const [hit] = (path.points ?? []).filter((p) => near(at, p[1]) <= 10).sort((a, b) => near(at, a[1]) - near(at, b[1]));
    if (hit && near(toScreen(path.start[0], path.start[1]), hit[1]) > 0.5) onSetStart?.(layer.key, drag.path, hit[0]);
  };
  const here = data.layers.find((l) => l.key === current);
  const others = data.layers.filter((l) => l.key !== current);
  const hue = (l: CompatLayer) => data.layers.indexOf(l) % HUES;
  const legend = (
    <foreignObject x={8} y={8} width={260} height={24 + data.layers.length * 22} className="master-legend-wrap">
      <div className="master-legend k-caption" role="group" aria-label={mode === "compat" ? t("Master compatibility") : t("All masters")}>
        {mode === "compat" && (
          <div className={`master-legend-summary${data.compatible ? " is-ok" : " is-bad"}`}>
            {data.compatible ? t("Compatible") : t("Not compatible")}
          </div>
        )}
        {data.layers.map((l) => (
          <button key={l.key} type="button" className={`master-legend-row${l.key === current ? " is-current" : ""}`}
            title={l.key === current ? t("The layer you are editing") : t("Edit {name}", { name: l.name })}
            onClick={() => l.key !== current && onPickLayer?.(l.key)}>
            <span className={`master-swatch hue-${hue(l)}`} aria-hidden="true" />
            {l.name}{l.master ? "" : ` · ${t("intermediate")}`}
          </button>
        ))}
      </div>
    </foreignObject>
  );

  if (mode === "all") {
    return (
      <g className="master-overlay" pointerEvents="none">
        {others.map((l) => (
          <g key={l.key} className={`master-outline hue-${hue(l)}`}>
            {l.paths.flatMap((p) => p.segments.map((s, j) => <path key={`${p.index}:${j}`} d={segmentPath(s, toScreen)} />))}
          </g>
        ))}
        <g pointerEvents="all">{legend}</g>
      </g>
    );
  }

  const status = (s: { status: string }) => `compat-${s.status}`;
  const pathCount = Math.max(0, ...data.layers.map((l) => l.paths.length));
  const compCount = Math.max(0, ...data.layers.map((l) => l.components.length));
  const anchorNames = [...new Set(data.layers.flatMap((l) => l.anchors.map((a) => a.name)))];
  return (
    <g className="master-overlay" pointerEvents="none">
      {/* Start points, component origins and anchors, linked across layers. */}
      {Array.from({ length: pathCount }, (_, k) =>
        link(data.layers.flatMap((l) => (l.paths[k] ? [toScreen(l.paths[k].start[0], l.paths[k].start[1])] : [])), "compat-link", `p${k}`))}
      {Array.from({ length: compCount }, (_, k) =>
        link(data.layers.flatMap((l) => (l.components[k] ? [toScreen(l.components[k].at[0], l.components[k].at[1])] : [])), "compat-link", `c${k}`))}
      {anchorNames.map((n) =>
        link(data.layers.flatMap((l) => l.anchors.filter((a) => a.name === n).map((a) => toScreen(a.at[0], a.at[1]))), "compat-link is-anchor", `a${n}`))}
      {/* Other layers thin, the current one on top. */}
      {[...others, ...(here ? [here] : [])].map((l) => (
        <g key={l.key} className={l.key === current ? "compat-layer is-current" : "compat-layer"}>
          {l.paths.flatMap((p) => p.segments.map((s, j) => <path key={`${p.index}:${j}`} d={segmentPath(s, toScreen)} className={status(s)} />))}
        </g>
      ))}
      {here && here.paths.map((p) => {
        const q = toScreen(p.start[0], p.start[1]);
        return <text key={`n${p.index}`} x={q.x + 6} y={q.y - 6} className={`compat-label ${status(p)}`}>{p.index + 1}</text>;
      })}
      {/* The points a dragged start point can be dropped on. */}
      {drag && data.layers.find((l) => l.key === drag.key)?.paths[drag.path]?.points?.map(([i, at]) => {
        const q = toScreen(at[0], at[1]);
        return <circle key={`t${i}`} cx={q.x} cy={q.y} r={5} className="compat-target" />;
      })}
      {(onSwapShapes || onSetStart) && data.layers.flatMap((l) => l.paths.map((p, k) => {
        const q = drag?.key === l.key && drag.path === k ? drag.at : toScreen(p.start[0], p.start[1]);
        return (
          <circle key={`h${l.key}:${k}`} cx={q.x} cy={q.y} r={6} pointerEvents="all"
            className={`compat-handle${l.key === current ? " is-current" : ""}`}
            ref={(node) => { if (node) svg.current = node.ownerSVGElement; }}
            onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ key: l.key, path: k, at: local(e) }); }}
            onPointerMove={(e) => { if (drag) { e.stopPropagation(); setDrag({ ...drag, at: local(e) }); } }}
            onPointerUp={(e) => { if (drag) { e.stopPropagation(); drop(local(e)); } }}
            onPointerCancel={() => setDrag(null)}>
            <title>{t("{name}: drag onto a point to start there, or onto another start point to swap the shapes", { name: l.name })}</title>
          </circle>
        );
      }))}
      {here && here.components.map((c) => {
        const q = toScreen(c.at[0], c.at[1]);
        return (
          <text key={`k${c.index}`} x={q.x + 6} y={q.y - 6} className={`compat-label ${status(c)}`}>
            {c.status === "incompatible" ? t("{n} · {name} differs", { n: c.index + 1, name: c.base }) : String(c.index + 1)}
          </text>
        );
      })}
      {here && here.anchors.filter((a) => a.missingElsewhere).map((a) => {
        const q = toScreen(a.at[0], a.at[1]);
        return <text key={`a${a.name}`} x={q.x + 6} y={q.y + 14} className="compat-label compat-incompatible">{t("{name}: not in every master", { name: a.name })}</text>;
      })}
      <g pointerEvents="all">{legend}</g>
    </g>
  );
}
