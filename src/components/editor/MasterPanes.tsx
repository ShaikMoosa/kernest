import { memo, useEffect, useMemo, useState } from "react";
import { backend, type LayerView, type MasterFigures } from "../../lib/backend";
import { t } from "../../lib/i18n";
import { handleOwner, isOn, pathsToSvg, type EditPath } from "../../lib/outline";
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
const Drawing = memo(function Drawing({ layer, view, nodeScale, showNodes, pi: pickedPath, ni: pickedNode }: { layer: LayerView; view: View; nodeScale: number; showNodes: boolean; pi?: number; ni?: number }) {
  const at = (x: number, y: number) => ({ x: view.ox + x * view.s, y: view.oy - y * view.s });
  const points = layer.paths.reduce((sum, p) => sum + p.nodes.length, 0);
  const { ascender, descender, capHeight, xHeight } = layer.metrics;
  return (
    <svg className="master-pane-art" width="100%" height="100%" aria-hidden="true">
      {[ascender, capHeight, xHeight, 0, descender].map((y, i) => <line key={i} x1={0} x2="100%" y1={at(0, y).y} y2={at(0, y).y} className={y === 0 ? "metric-line baseline" : "metric-line"} />)}
      <g transform={`translate(${view.ox} ${view.oy}) scale(${view.s} ${-view.s})`}>
        <path d={pathsToSvg(layer.paths.filter((p) => !p.stroke)) + layer.componentSvg + (layer.strokeSvg ?? "")} className="glyph-fill" fillRule="nonzero" />
      </g>
      {showNodes && points <= MOST_POINTS && layer.paths.map((p, pi) => p.nodes.map((n, ni) => {
        const owner = isOn(n) ? -1 : handleOwner(p, ni);
        if (owner < 0) return null;
        const a = at(n.x, n.y), b = at(p.nodes[owner].x, p.nodes[owner].y);
        return <line key={`h${pi}:${ni}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="handle-line" />;
      }))}
      {showNodes && points <= MOST_POINTS && layer.paths.map((p, pi) => p.nodes.map((n, ni) => <NodeMark key={`n${pi}:${ni}`} n={n} at={at(n.x, n.y)} scale={nodeScale} selected={pi === pickedPath && ni === pickedNode} first={ni === 0} />))}
    </svg>
  );
});

/**
 * Masters › Edit: the masters beside each other. The one being edited is the real
 * canvas showing through its column; the others cover theirs, and a click edits them.
 */
export function MasterPanes({ glyph, shown, col, layerName, width, view, edited, nodeScale, showNodes, paths, picked, onPick }: {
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
  /** The canvas's own paths, which a drag moves before the layer does. */
  paths: EditPath[];
  /** The one picked point, named in every column. */
  picked?: { pi: number; ni: number };
  onPick?: (id: string) => void;
}) {
  const [layers, setLayers] = useState<{ glyph: string; byId: Record<string, LayerView> }>({ glyph, byId: {} });
  const others = shown.filter((_, i) => i !== col).map((m) => m.id).join("\n");
  useEffect(() => {
    let live = true;
    Promise.all(others.split("\n").filter(Boolean).map((id) => backend.glyphLayer(glyph, id).then((l) => [id, l] as const)))
      .then((pairs) => { if (live) setLayers({ glyph, byId: Object.fromEntries(pairs) }); }, () => {});
    return () => { live = false; };
  }, [glyph, others, edited]);
  const [figures, setFigures] = useState<{ glyph: string; all: MasterFigures[] }>({ glyph, all: [] });
  useEffect(() => {
    let live = true;
    backend.masterFigures(glyph).then((all) => { if (live) setFigures({ glyph, all }); }, () => {});
    return () => { live = false; };
  }, [glyph, edited]);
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
        const label = current ? undefined : t("Edit {name}", { name: m.name });
        const stem = figures.glyph === glyph ? figures.all.find((f) => f.master === m.id)?.stem : undefined;
        const point = picked && (current ? paths : layer?.paths)?.[picked.pi]?.nodes[picked.ni];
        // The same button before and after it is picked, so the keyboard stays on it.
        return (
          <button key={m.id} type="button" className={`master-pane${current ? " is-current" : ""}`} data-col={i} style={{ left: i * width, width }} title={label} aria-label={label} aria-current={current || undefined} onClick={(e) => { dropMouseFocus(e); if (!current) onPick?.(m.id); }}>
            {!current && layer && <Drawing layer={layer} view={columnView} nodeScale={nodeScale} showNodes={showNodes} pi={picked?.pi} ni={picked?.ni} />}
            {/* Its shadow greys everything around it. */}
            <span className="master-card" />
            <span className="master-pane-head">
              <span><bdi>{m.name}</bdi>{current && layerName && <> · <bdi>{layerName}</bdi></>}</span>
              <span className="k-caption muted">{m.value !== undefined && Math.round(m.value)}</span>
            </span>
            <span className="master-pane-foot k-caption muted">
              <span>{stem != null && t("Stem {n}", { n: Math.round(stem) })}</span>
              <span>{shownLayer && t("Width {n}", { n: Math.round(shownLayer.width) })}</span>
            </span>
            {point && <bdi dir="ltr" className="column-badge" style={{ left: columnView.ox + point.x * view.s, top: view.oy - point.y * view.s }}>{Math.round(point.x)}, {Math.round(point.y)}</bdi>}
          </button>
        );
      })}
      {shown.slice(1).map((m, i) => <span key={m.id} className="master-link" aria-hidden="true" style={{ left: (i + 1) * width }} />)}
    </>
  );
}
