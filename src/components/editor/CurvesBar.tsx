import { timing } from "../../lib/hoiTiming";
import { type HoiKind, type HoiView } from "../../lib/backend";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";
import { hoiAt } from "../editor/shared";

interface Props {
  hoi: HoiView;
  setHoiAxis: React.Dispatch<React.SetStateAction<string>>;
  setHoiSel: React.Dispatch<React.SetStateAction<{ pi: number; ni: number; } | null>>;
  k: { pi: number; ni: number; p0: [number, number]; p1?: [number, number] | undefined; down?: [number, number] | undefined; kind: HoiKind | null; mid: [number, number]; } | undefined;
  type: "through" | "handles" | "rotation" | "linear";
  choose: (v: string) => void;
  kind: HoiKind | null;
  onError: (e: unknown) => void;
  put: (kind: HoiKind | null) => Promise<void> | undefined;
  midOf: (a: [number, number], b: [number, number]) => [number, number];
}

export function CurvesBar({
  hoi,
  setHoiAxis,
  setHoiSel,
  k,
  type,
  choose,
  kind,
  onError,
  put,
  midOf,
}: Props) {
  return (
    <div className="annot-palette hoi-panel" role="toolbar" aria-label={t("Interpolation curves")}>
      <span className="k-caption muted">{t("Interpolation curves")}</span>
      {hoi.axes.length > 1 && (
        <select className="metric-input" aria-label={t("Axis")} value={hoi.axis} onChange={(e) => { setHoiAxis(e.target.value); setHoiSel(null); }}>
          {hoi.axes.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      )}
      {hoi.axes.length === 0 && <span className="k-caption">{t("Interpolation curves need two masters on an axis.")}</span>}
      {hoi.axes.length > 0 && !hoi.upName && <span className="k-caption">{t("No master further up this axis: curves go on the lower master.")}</span>}
      {hoi.upName && !hoi.up && <span className="k-caption">{t("{name} isn't compatible with this master.", { name: hoi.upName })}</span>}
      {hoi.upName && hoi.up && !k && <span className="k-caption muted">{t("To {name}: pick a point.", { name: hoi.upName })}</span>}
      {k?.p1 && <>
        <span className="toolbar-sep" />
        <select className="metric-input" aria-label={t("Curve type")} value={type} onChange={(e) => choose(e.target.value)}>
          <option value="linear">{t("Linear")}</option>
          <option value="through">{t("Intermediate point")}</option>
          <option value="handles">{t("Handles")}</option>
          <option value="rotation">{t("Rotation")}</option>
        </select>
        <svg className="hoi-timing" viewBox="0 0 100 100" preserveAspectRatio="none">
          <title>{t("Interpolation timing: how far the point has travelled at each step to the next master. Steep parts move faster.")}</title>
          <polyline points={timing((s) => hoiAt(kind, k.p0, k.p1!, s)).map((v, i, all) => `${(i / (all.length - 1)) * 100},${100 - v * 100}`).join(" ")} />
        </svg>
        {kind?.type === "through" && <>
          <MetricField onInvalid={onError} label="X" value={kind.x} onCommit={(v) => put({ ...kind, x: v })} />
          <MetricField onInvalid={onError} label="Y" value={kind.y} onCommit={(v) => put({ ...kind, y: v })} />
        </>}
        {kind?.type === "handles" && <>
          <MetricField onInvalid={onError} label={t("Handle 1 X")} value={kind.a[0]} onCommit={(v) => put({ ...kind, a: [v, kind.a[1]] })} />
          <MetricField onInvalid={onError} label={t("Handle 1 Y")} value={kind.a[1]} onCommit={(v) => put({ ...kind, a: [kind.a[0], v] })} />
          <MetricField onInvalid={onError} label={t("Handle 2 X")} value={kind.b[0]} onCommit={(v) => put({ ...kind, b: [v, kind.b[1]] })} />
          <MetricField onInvalid={onError} label={t("Handle 2 Y")} value={kind.b[1]} onCommit={(v) => put({ ...kind, b: [kind.b[0], v] })} />
        </>}
        {kind?.type === "rotation" && <>
          <MetricField onInvalid={onError} label={t("Center X")} value={kind.center[0]} onCommit={(v) => put({ ...kind, center: [v, kind.center[1]] })} />
          <MetricField onInvalid={onError} label={t("Center Y")} value={kind.center[1]} onCommit={(v) => put({ ...kind, center: [kind.center[0], v] })} />
          <button type="button" className="btn btn-secondary btn-sm" title={t("Put the centre halfway between the two masters' positions")} onClick={() => put({ ...kind, center: midOf(k.p0, k.p1!) })}>{t("Center")}</button>
          <select className="metric-input" aria-label={t("Direction")} value={kind.turn ?? "auto"} onChange={(e) => put({ ...kind, turn: e.target.value as "auto" | "clockwise" | "counterclockwise" })}>
            <option value="auto">{t("Auto")}</option>
            <option value="clockwise">{t("Clockwise")}</option>
            <option value="counterclockwise">{t("Counterclockwise")}</option>
          </select>
        </>}
      </>}
    </div>
  );
}
