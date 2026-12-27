import { memo, useEffect, useMemo, useState } from "react";
import { backend, type LayerView } from "../../lib/backend";
import { t } from "../../lib/i18n";
import { handleOwner, isOn, pathsToSvg } from "../../lib/outline";
import { NodeMark } from "./parts";
import { dropMouseFocus, type View } from "./shared";

/** With more points than this a side master shows its outline alone, to stay quick. */
const MOST_POINTS = 300;

export interface ColumnMaster { id: string; name: string; value?: number }

/** The font's masters in order, for the columns; empty until asked for. */
export function useColumnMasters(on: boolean, version: number): ColumnMaster[] {
  const [masters, setMasters] = useState<ColumnMaster[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    backend.fontInfo().then((info) => {
      const axis = info.axes[0]?.tag;
      if (live) setMasters(info.masters.map((m) => ({ id: m.id, name: m.name, value: axis ? m.location[axis] : undefined })));
    }, () => {});
    return () => { live = false; };
  }, [on, version]);
  return masters;
}

/** One master that isn't being edited, drawn at the same zoom as the canvas. */
const Drawing = memo(function Drawing({ layer, view, nodeScale, showNodes }: { layer: LayerView; view: View; nodeScale: number; showNodes: boolean }) {
  const at = (x: number, y: number) => ({ x: view.ox + x * view.s, y: view.oy - y * view.s });
  const points = layer.paths.reduce((sum, p) => sum + p.nodes.length, 0);
  const { ascender, descender, capHeight, xHeight } = layer.metrics;
  return (
    <svg className="master-pane-art" width="100%" height="100%" aria-hidden="true">
      {[ascender, capHeight, xHeight, 0, descender].map((y, i) => <line key={i} x1={0} x2="100%" y1={at(0, y).y} y2={at(0, y).y} className={y === 0 ? "metric-line baseline" : "metric-line"} />)}
      {[0, layer.width].map((x, i) => <line key={i} x1={at(x, 0).x} x2={at(x, 0).x} y1={at(0, ascender).y} y2={at(0, descender).y} className="metric-line" />)}
      <g transform={`translate(${view.ox} ${view.oy}) scale(${view.s} ${-view.s})`}>
        <path d={pathsToSvg(layer.paths.filter((p) => !p.stroke)) + layer.componentSvg + (layer.strokeSvg ?? "")} className="glyph-fill" fillRule="nonzero" />
      </g>
      {showNodes && points <= MOST_POINTS && layer.paths.map((p, pi) => p.nodes.map((n, ni) => {
        const owner = isOn(n) ? -1 : handleOwner(p, ni);
        if (owner < 0) return null;
        const a = at(n.x, n.y), b = at(p.nodes[owner].x, p.nodes[owner].y);
        return <line key={`h${pi}:${ni}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="handle-line" />;
      }))}
      {showNodes && points <= MOST_POINTS && layer.paths.map((p, pi) => p.nodes.map((n, ni) => <NodeMark key={`n${pi}:${ni}`} n={n} at={at(n.x, n.y)} scale={nodeScale} selected={false} first={ni === 0} />))}
    </svg>
  );
});

/**
 * Masters › Edit: the masters beside each other. The one being edited is the real
 * canvas showing through its column; the others cover theirs, and a click edits them.
 */
export function MasterPanes({ glyph, shown, col, layerName, width, view, edited, nodeScale, showNodes, onPick, onSettings }: {
  glyph: string;
  shown: ColumnMaster[];
  col: number;
  /** The layer on the canvas, when it isn't the column's master itself. */
  layerName?: string;
  /** A column's width. */
  width: number;
  view: View;
  /** The layer on the canvas: each change to it may have changed the others too. */
  edited: LayerView;
  nodeScale: number;
  showNodes: boolean;
  onPick?: (id: string) => void;
  onSettings: () => void;
}) {
  const [layers, setLayers] = useState<{ glyph: string; byId: Record<string, LayerView> }>({ glyph, byId: {} });
  const others = shown.filter((_, i) => i !== col).map((m) => m.id).join("\n");
  useEffect(() => {
    let live = true;
    Promise.all(others.split("\n").filter(Boolean).map((id) => backend.glyphLayer(glyph, id).then((l) => [id, l] as const)))
      .then((pairs) => { if (live) setLayers({ glyph, byId: Object.fromEntries(pairs) }); }, () => {});
    return () => { live = false; };
  }, [glyph, others, edited]);
  // Its own copy, so panning the canvas leaves a column's drawing where it belongs.
  // One object while nothing moves, so a drag on the canvas doesn't redraw the others.
  const ox = view.ox - col * width;
  const columnView = useMemo(() => ({ s: view.s, ox, oy: view.oy }), [view.s, ox, view.oy]);
  return (
    <>
      {shown.map((m, i) => {
        const layer = layers.glyph === glyph ? layers.byId[m.id] : undefined;
        const current = i === col;
        const shownLayer = current ? edited : layer;
        const head = (
          <>
            {/* At the top: the tool bar floats over the foot of the columns. */}
            <span className="master-pane-head">
              <span><bdi>{m.name}</bdi>{current && layerName && <> · <bdi>{layerName}</bdi></>}</span>
              <span className="k-caption muted">{m.value !== undefined && `${Math.round(m.value)} · `}{shownLayer && t("Width {n}", { n: Math.round(shownLayer.width) })}</span>
            </span>
          </>
        );
        const label = current ? undefined : t("Edit {name}", { name: m.name });
        // The same button before and after it is picked, so the keyboard stays on it.
        return (
          <button key={m.id} type="button" className={`master-pane${current ? " is-current" : ""}`} data-col={i} style={{ left: i * width, width }} title={label} aria-label={label} aria-current={current || undefined} onClick={(e) => { dropMouseFocus(e); if (!current) onPick?.(m.id); }}>
            {!current && layer && <Drawing layer={layer} view={columnView} nodeScale={nodeScale} showNodes={showNodes} />}
            {head}
          </button>
        );
      })}
      <button type="button" className="btn btn-secondary btn-sm master-pane-settings" onClick={(e) => { dropMouseFocus(e); onSettings(); }}>{t("Master settings")}</button>
    </>
  );
}
