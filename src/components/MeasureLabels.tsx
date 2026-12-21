import { isOn } from "../lib/outline";
import { nodeDelta } from "../lib/measureLine";
import type { EditNode } from "../lib/outline";

/** SMO-487 · The Measure tool's readout: every node and anchor with its
 *  coordinates, and the X and Y delta between neighbouring on-curve points. */
export function MeasureLabels({ paths, anchors, italicAngle, toScreen }: {
  paths: { nodes: EditNode[]; closed: boolean }[];
  anchors: { name: string; x: number; y: number }[];
  italicAngle: number;
  toScreen: (x: number, y: number) => { x: number; y: number };
}) {
  const at = (key: string, x: number, y: number, cls: string, text: string) => {
    const p = toScreen(x, y);
    return <text key={key} x={p.x + 6} y={p.y - 6} className={`measure-label ${cls}`}>{`\u2066${text}\u2069`}</text>;
  };
  const num = (v: number) => String(Math.round(v * 10) / 10);
  return (
    <g pointerEvents="none">
      {paths.map((path, pi) => {
        const on = path.nodes.filter(isOn);
        const pairs = on.length < 2 ? 0 : path.closed && on.length > 2 ? on.length : on.length - 1;
        return (
          <g key={pi}>
            {path.nodes.map((n, ni) => at(`n${ni}`, n.x, n.y, isOn(n) ? "is-on" : "is-off", `${num(n.x)}, ${num(n.y)}`))}
            {Array.from({ length: pairs }, (_, i) => {
              const a = on[i], b = on[(i + 1) % on.length];
              const d = nodeDelta(a, b, italicAngle);
              const m = toScreen((a.x + b.x) / 2, (a.y + b.y) / 2);
              return <text key={`d${i}`} x={m.x} y={m.y} textAnchor="middle" dy={16} className="measure-label is-delta">{`\u2066${num(d.x)}, ${num(d.y)}\u2069`}</text>;
            })}
          </g>
        );
      })}
      {anchors.map((a) => at(`a${a.name}`, a.x, a.y - 1, "is-on", `${num(a.x)}, ${num(a.y)}`))}
    </g>
  );
}
