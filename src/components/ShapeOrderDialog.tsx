import { useEffect, useRef, useState } from "react";
import { backend, errorMessage, type Compatibility, type CompatLayer } from "../lib/backend";
import { CloseIcon } from "./Icons";
import { t } from "../lib/i18n";

/** A layer's shapes in drawing order, each with its outline or component. */
function shapesOf(l: CompatLayer) {
  return [
    ...l.paths.map((p) => ({ index: p.index, path: p, base: undefined as string | undefined, at: p.center })),
    ...l.components.map((c) => ({ index: c.index, path: undefined, base: c.base, at: c.at })),
  ].sort((a, b) => a.index - b.index);
}

function Drawing({ layer }: { layer: CompatLayer }) {
  const shapes = shapesOf(layer);
  const all = shapes.flatMap((s) => [s.at, ...(s.path?.segments.flatMap((g) => [g.from, g.to, ...g.handles]) ?? [])]);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  if (!all.length) return <svg aria-hidden="true" />;
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = Math.max(x1 - x0, y1 - y0, 100) * 0.1;
  const size = (Math.max(x1 - x0, y1 - y0) + 2 * pad) / 14;
  return (
    <svg viewBox={`${x0 - pad} ${-y1 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`} aria-hidden="true">
      {shapes.map((s) => s.path && (
        <path key={s.index} d={s.path.segments.map((g, i) => {
          const p = (q: [number, number]) => `${q[0]} ${-q[1]}`;
          const head = i === 0 ? `M${p(g.from)}` : "";
          if (g.handles.length === 2) return `${head}C${p(g.handles[0])} ${p(g.handles[1])} ${p(g.to)}`;
          if (g.handles.length === 1) return `${head}Q${p(g.handles[0])} ${p(g.to)}`;
          return `${head}L${p(g.to)}`;
        }).join("")} />
      ))}
      {shapes.map((s, i) => <text key={`n${s.index}`} x={s.at[0]} y={-s.at[1]} fontSize={size} textAnchor="middle">{i + 1}</text>)}
    </svg>
  );
}

/**
 * Filter › Shape Order (SMO-494, Handbook Reordering Shapes): every master and
 * intermediate layer side by side, to put its shapes in the same order as the others.
 */
export function ShapeOrderDialog({ glyph, masterId, onReorder, onClose }: {
  glyph: string;
  masterId: string;
  /** Puts one layer's shapes in `order` (old positions) and resolves when done. */
  onReorder: (key: string, order: number[]) => Promise<void>;
  onClose: () => void;
}) {
  const [data, setData] = useState<Compatibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const dragged = useRef<{ key: string; from: number } | null>(null);
  useEffect(() => {
    let live = true;
    backend.masterCompatibility(glyph, masterId).then(
      (c) => { if (live) setData(c); },
      (e) => { if (live) setError(errorMessage(e)); },
    );
    return () => { live = false; };
  }, [glyph, masterId, turn]);
  // Listening once: the editor redraws on the same Escape, and a listener swapped
  // mid-event would never hear it.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const move = (l: CompatLayer, from: number, to: number) => {
    const order = shapesOf(l).map((s) => s.index);
    if (to < 0 || to >= order.length || from === to) return;
    const [x] = order.splice(from, 1);
    order.splice(to, 0, x);
    void onReorder(l.key, order).then(() => setTurn((n) => n + 1));
  };

  return (
    <div className="scrim" role="presentation">
      <dialog open className="dialog compare-dialog dialog-native" aria-modal="true" aria-labelledby="shape-order-title">
        <header className="dialog-header">
          <h2 id="shape-order-title" className="k-subtitle">{t("Shape Order")} · <bdi>{glyph}</bdi></h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <p className="k-caption muted">{t("Shapes with the same number interpolate with each other. Drag a row or use the arrows to change a layer's order.")}</p>
          {error && <p className="notice notice-danger k-caption">{error}</p>}
          <div className="shape-order-cols">
            {data?.layers.map((l) => (
              <section key={l.key} className="shape-order-col" aria-label={l.name}>
                <h3 className="k-label">{l.name}</h3>
                <Drawing layer={l} />
                <ol className="shape-list">
                  {shapesOf(l).map((s, i, list) => (
                    <li key={s.index} className="shape-row">
                      <button type="button" className="shape-name k-body" draggable
                        onDragStart={(e) => { dragged.current = { key: l.key, from: i }; e.dataTransfer.setData("text/plain", String(i)); }}
                        onDragOver={(e) => { if (dragged.current?.key === l.key) e.preventDefault(); }}
                        onDrop={(e) => { e.preventDefault(); const d = dragged.current; dragged.current = null; if (d?.key === l.key) move(l, d.from, i); }}>
                        {i + 1} · {s.base ?? t("Path {n}", { n: l.paths.indexOf(s.path!) + 1 })}
                      </button>
                      <span className="spacer" />
                      <button type="button" className="icon-btn" disabled={i === 0} aria-label={t("Move up")} title={t("Move up")} onClick={() => move(l, i, i - 1)}>↑</button>
                      <button type="button" className="icon-btn" disabled={i === list.length - 1} aria-label={t("Move down")} title={t("Move down")} onClick={() => move(l, i, i + 1)}>↓</button>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>{t("Done")}</button>
        </footer>
      </dialog>
    </div>
  );
}
