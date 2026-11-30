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
export function MasterOverlay({ data, mode, current, toScreen, onPickLayer }: {
  data: Compatibility;
  mode: "compat" | "all";
  current: string;
  toScreen: (x: number, y: number) => Pt;
  onPickLayer?: (key: string) => void;
}) {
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
