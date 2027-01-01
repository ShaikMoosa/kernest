import { backend, type LayerView } from "../../lib/backend";
import { isOn, type EditPath, type PenPoint, type StrokeCap } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";

interface Props {
  strokeOpen: boolean;
  setStrokeOpen: React.Dispatch<React.SetStateAction<boolean>>;
  editingBackground: boolean;
  layer: LayerView;
  strokePath: number;
  strokeTarget: EditPath;
  strokeCall: (run: () => Promise<LayerView>) => Promise<void>;
  glyph: string;
  masterId: string;
  pens: PenPoint[];
  penNode: number | null;
  setPenSel: React.Dispatch<React.SetStateAction<number | null>>;
  glyphs: { name: string; width: number; script?: string | undefined; }[];
  onError: (e: unknown) => void;
  penAt: number | null;
  penPoint: PenPoint | undefined;
}

/** The cap shapes a stroke can have, with their names. */
export const strokeCaps = (): [StrokeCap, string][] => [["butt", t("Flat")], ["round", t("Round")], ["square", t("Square")], ["roundInset", t("Round inset")],
  ["align", t("Aligned to axis")], ["alignX", t("Aligned level")], ["alignY", t("Aligned upright")]];

export function StrokeSection({
  strokeOpen,
  setStrokeOpen,
  editingBackground,
  layer,
  strokePath,
  strokeTarget,
  strokeCall,
  glyph,
  masterId,
  pens,
  penNode,
  setPenSel,
  glyphs,
  onError,
  penAt,
  penPoint,
}: Props) {
  return (
    <div className="transform-panel stroke-panel">
      <h3 className="stroke-title">
      <button type="button" className="transform-head" aria-expanded={strokeOpen} onClick={() => setStrokeOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Stroke")}
      </button>
      </h3>
      {strokeOpen && (() => {
        const disabled = editingBackground || layer.glyphLocked;
        if (strokePath === null || !strokeTarget) {
          return <p className="k-caption muted stroke-note">{t("Select a path to draw it with a pen instead of filling it.")}</p>;
        }
        const s = strokeTarget.stroke;
        if (!s) {
          return (
            <div className="transform-body">
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                onClick={() => strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, { width: 40, position: 0, join: "round", startCap: "butt", endCap: "butt" }))}>{t("Stroke this path")}</button>
            </div>
          );
        }
        const put = (patch: Partial<typeof s>) => strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, { ...s, ...patch }));
        const seg = <K extends string>(value: K, options: [K, string][], onPick: (v: K) => void, label: string) => (
          <fieldset className="segmented stroke-seg" aria-label={label}>
            {options.map(([v, text]) => (
              <button key={v} type="button" aria-pressed={value === v} disabled={disabled}
                className={`segment${value === v ? " is-selected" : ""}`} onClick={() => onPick(v)}>{text}</button>
            ))}
          </fieldset>
        );
        const pos = s.position ?? 0;
        const caps = strokeCaps();
        const capSelect = (value: StrokeCap, label: string, onPick: (v: StrokeCap) => void) => (
          <select className="select" value={value} disabled={disabled} aria-label={label} onChange={(e) => onPick(e.target.value as StrokeCap)}>
            {caps.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        );
        const nodes = strokeTarget.nodes.filter(isOn).length;
        const lastAt = strokeTarget.closed ? nodes : nodes - 1;
        const free = (at: number) => at >= 0 && (strokeTarget.closed ? at < lastAt : at <= lastAt) && !pens.some((q) => q.at === at);
        // Where Add pen point puts one: the selected node, else along a segment.
        const spot = (penNode !== null ? [penNode, penNode + 0.5, penNode - 0.5] : []).concat(Array.from({ length: nodes }, (_, i) => i + 0.5)).find(free);
        const setPoint = (from: number | null, point: PenPoint | null) => {
          // Picked only once it's there: a refused place keeps the point's fields up.
          strokeCall(async () => {
            const layer = await backend.setPenPoint(glyph, masterId, strokePath, from, point);
            setPenSel(point?.at ?? null);
            return layer;
          });
        };
        return (
          <div className="transform-body stroke-body">
            <label className="info-field">
              <span className="k-caption muted">{t("Brush")}</span>
              <select className="select" value={s.brush ?? ""} disabled={disabled} aria-label={t("Brush")}
                title={t("A brush glyph (named _brush.something, with start and end anchors) drawn along the path instead of a pen")}
                onChange={(e) => put({ brush: e.target.value || undefined })}>
                <option value="">{t("Pen (no brush)")}</option>
                {glyphs.filter((g) => g.name.startsWith("_brush")).map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
              </select>
            </label>
            {!s.brush && <>
            <MetricField onInvalid={onError} decimals label={t("Width")} value={s.width} disabled={disabled} onCommit={(v) => put({ width: v })} />
            <MetricField onInvalid={onError} decimals label={t("Height")} value={s.height ?? s.width} disabled={disabled}
              title={t("How thick level strokes are; the width is how thick upright ones are")} onCommit={(v) => put({ height: v })} />
            {s.height !== undefined && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => put({ height: undefined })}>{t("Height same as width")}</button>
            )}
            <span className="k-caption muted">{t("Position")}</span>
            {seg(pos <= -100 ? "l" : pos >= 100 ? "r" : pos === 0 ? "c" : "x", [["l", t("Left")], ["c", t("Centre")], ["r", t("Right")]], (v) => put({ position: v === "l" ? -100 : v === "r" ? 100 : 0 }), t("Position"))}
            <MetricField onInvalid={onError} decimals label={t("Position (−100 to 100)")} value={pos} disabled={disabled} onCommit={(v) => put({ position: v })} />
            <span className="k-caption muted">{t("Join")}</span>
            {seg(s.join ?? "round", [["miter", t("Miter")], ["round", t("Round")], ["bevel", t("Bevel")]], (v) => put({ join: v }), t("Join"))}
            {!strokeTarget.closed && <>
              <span className="k-caption muted">{t("Start cap")}</span>
              {capSelect(s.startCap ?? "butt", t("Start cap"), (v) => put({ startCap: v }))}
              <span className="k-caption muted">{t("End cap")}</span>
              {capSelect(s.endCap ?? "butt", t("End cap"), (v) => put({ endCap: v }))}
            </>}
            {strokeTarget.closed && (
              <label className="check-row">
                <input type="checkbox" checked={!!s.fill} disabled={disabled} onChange={(e) => put({ fill: e.target.checked })} />
                <span className="k-body">{t("Fill (closed paths)")}</span>
              </label>
            )}
            <div className="pen-points">
              <span className="k-caption muted">{t("Pen points")}</span>
              <div className="pen-list">
                {pens.map((q) => (
                  <button key={q.at} type="button" className={`btn btn-secondary btn-sm${q.at === penAt ? " is-selected" : ""}`} aria-pressed={q.at === penAt}
                    title={t("Pen point at {n}", { n: Math.round((q.at + 1) * 100) / 100 })} onClick={() => setPenSel(q.at)}>{Math.round((q.at + 1) * 100) / 100}</button>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || spot === undefined}
                  onClick={() => spot !== undefined && setPoint(null, { at: spot, width: s.width })}>{t("Add pen point")}</button>
              </div>
              {penPoint && (() => {
                const q = penPoint;
                const change = (patch: Partial<PenPoint>) => setPoint(q.at, { ...q, ...patch });
                const field = (label: string, value: number, key: keyof PenPoint) => (
                  <MetricField key={`${q.at}-${key}`} onInvalid={onError} decimals label={label} value={value} disabled={disabled} onCommit={(v) => change({ [key]: v })} />
                );
                return (
                  <div className="pen-point">
                    <MetricField key={`${q.at}-at`} onInvalid={onError} decimals label={t("Place on path")} value={q.at + 1} disabled={disabled}
                      title={t("Counted in points: 2 is the second point, 2.5 halfway to the third")} onCommit={(v) => change({ at: Math.round((v - 1) * 1000) / 1000 })} />
                    {field(t("Pen width"), q.width ?? s.width, "width")}
                    {field(t("Pen height"), q.height ?? s.height ?? q.width ?? s.width, "height")}
                    {field(t("Angle"), q.angle ?? 0, "angle")}
                    {field(t("Position (−100 to 100)"), q.position ?? pos, "position")}
                    {field(t("Progression in"), q.progressionIn ?? 0, "progressionIn")}
                    {field(t("Progression out"), q.progressionOut ?? 0, "progressionOut")}
                    <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => setPoint(q.at, null)}>{t("Remove pen point")}</button>
                  </div>
                );
              })()}
              {!pens.length && <p className="k-caption muted stroke-note">{t("Pen points change the pen along the path: on a point or anywhere between two.")}</p>}
            </div>
            </>}
            <div className="hints-add">
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                title={t("Turn every stroked path of this glyph into outlines, in all masters")}
                onClick={() => strokeCall(() => backend.expandStrokes(glyph, masterId))}>{t("Expand Outline")}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                onClick={() => strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, null))}>{t("Remove stroke")}</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
