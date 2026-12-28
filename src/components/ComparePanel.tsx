import { useEffect, useRef, useState } from "react";
import { backend, type Axis, type LayerView, type Location, type MasterInfo, type ShapeMatch } from "../lib/backend";
import { locationToDesign } from "../lib/axisMap";
import { t } from "../lib/i18n";
import { pathsToSvg } from "../lib/outline";

/** The glyph at any place between the masters, as an outline. */
function useBetween(glyph: string, masterId: string, axes: Axis[], location: Location, version: number, onError: (e: unknown) => void) {
  const [d, setD] = useState("");
  /** Requests are numbered, so a drag shows each answer and never an older one. */
  const asked = useRef(0);
  const shown = useRef(0);
  useEffect(() => {
    if (!axes.length) return;
    const seq = ++asked.current;
    backend.textLayout(`/${glyph}`, masterId, locationToDesign(axes, location)).then((l) => {
      if (seq <= shown.current) return;
      shown.current = seq;
      const item = l.lines[0]?.find((i) => i.type === "glyph");
      setD(item?.type === "glyph" ? item.svg : "");
    }, onError);
  }, [glyph, masterId, axes, location, version, onError]);
  return d;
}

/**
 * Masters › Compare, right of the list: one glyph's two masters laid over each
 * other, any weight between them, which shape answers to which, and copying one
 * master's shapes to the other.
 */
export function ComparePanel({ glyph, pair, version, blocks, busy, onCopy, onError }: {
  glyph: string;
  pair: [MasterInfo, MasterInfo];
  version: number;
  /** The masters can't be blended, so there is nothing in between. */
  blocks: boolean;
  busy: boolean;
  onCopy: (from: MasterInfo, to: MasterInfo) => void;
  onError: (e: unknown) => void;
}) {
  const [a, b] = pair;
  const [layers, setLayers] = useState<{ a: LayerView; b: LayerView } | null>(null);
  const [shapes, setShapes] = useState<ShapeMatch[]>([]);
  const [axes, setAxes] = useState<Axis[]>([]);
  const [location, setLocation] = useState<Location>({});
  useEffect(() => {
    let live = true;
    Promise.all([backend.glyphLayer(glyph, a.id), backend.glyphLayer(glyph, b.id), backend.shapeMatches(glyph, a.id, b.id)]).then(([la, lb, found]) => {
      if (!live) return;
      setLayers({ a: la, b: lb });
      setShapes(found);
    }, () => { if (live) { setLayers(null); setShapes([]); } });
    return () => { live = false; };
  }, [glyph, a.id, b.id, version]);
  useEffect(() => {
    let live = true;
    backend.fontInfo().then((info) => {
      if (!live) return;
      setAxes(info.axes);
      // Halfway, so what shows first is neither master.
      setLocation((old) => Object.fromEntries(info.axes.map((x) => [x.tag, old[x.tag] ?? Math.round((x.min + x.max) / 2)])));
    }, onError);
    return () => { live = false; };
  }, [version, onError]);
  const between = useBetween(glyph, a.id, axes, location, version, onError);

  const top = layers?.a.metrics.ascender ?? 800, bottom = layers?.a.metrics.descender ?? -200;
  const width = Math.max(layers?.a.width ?? 0, layers?.b.width ?? 0, 1);
  const outline = (l: LayerView) => pathsToSvg(l.paths) + l.componentSvg;
  return (
    <aside className="compare-panel" aria-label={glyph}>
      <header className="compare-panel-head">
        <strong><bdi>{glyph}</bdi></strong>
        <span className="muted">{t("{a} and {b}", { a: a.name, b: b.name })}</span>
      </header>
      <div className="compare-overlay">
        {layers && (
          <svg role="img" aria-label={t("{a} and {b}", { a: a.name, b: b.name })} viewBox={`0 ${-top} ${width} ${Math.max(top - bottom, 1)}`}>
            <g transform="scale(1,-1)">
              <path className="compare-first" d={outline(layers.a)} />
              <path className="compare-second" d={outline(layers.b)} />
              {!blocks && between && <path className="compare-blend" d={between} />}
            </g>
          </svg>
        )}
        <p className="k-caption compare-key">
          <span><i className="compare-first" aria-hidden="true" /><bdi>{a.name}</bdi></span>
          <span><i className="compare-second" aria-hidden="true" /><bdi>{b.name}</bdi></span>
        </p>
      </div>
      <section>
        <h3 className="k-label">{t("In between")}</h3>
        {blocks ? <p className="muted">{t("This letter can’t be blended yet.")}</p> : axes.map((x) => (
          <label key={x.tag} className="between-axis">
            <bdi>{x.name}</bdi>
            <input type="range" min={x.min} max={x.max} step={1} value={Math.round(location[x.tag] ?? x.default)}
              onChange={(e) => setLocation({ ...location, [x.tag]: Number(e.target.value) })} />
            <span className="k-code">{Math.round(location[x.tag] ?? x.default)}</span>
          </label>
        ))}
      </section>
      <section>
        <h3 className="k-label">{t("Shapes")}</h3>
        {shapes.length === 0 && <p className="muted">{t("No shapes to match")}</p>}
        <ol className="compare-shapes">
          {shapes.map((s, i) => {
            const note = s.points === null ? t("Only in {name}", { name: b.name })
              : s.at === null ? t("Not in {name}", { name: b.name })
              : s.differs === "open" ? t("Open in one master only")
              : s.differs === "points" ? t("{n} points in {name}", { n: s.otherPoints ?? 0, name: b.name })
              : s.differs === "types" ? t("Lines and curves differ")
              : s.differs === "direction" ? t("Runs the other way in {name}", { name: b.name })
              : s.differs === "start" ? t("Starts elsewhere in {name}", { name: b.name })
              : s.at !== i ? t("Is {n} in {name}", { n: s.at + 1, name: b.name })
              : null;
            return (
              <li key={i}>
                <span className={`compare-chip${note ? " is-off" : ""}`}>{i + 1}</span>
                <span className="compare-shape-name">{t("Shape {n}", { n: i + 1 })}</span>
                <span className={`compare-chip ${note ? "is-off" : "is-ok"}`}>{note ?? t("Match")}</span>
              </li>
            );
          })}
        </ol>
      </section>
      <section>
        <h3 className="k-label">{t("Copy across")}</h3>
        <div className="compare-copy">
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !layers} title={t("Give {to} the shapes of {from}", { from: a.name, to: b.name })} onClick={() => onCopy(a, b)}>{t("← Use {name}", { name: a.name })}</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !layers} title={t("Give {to} the shapes of {from}", { from: b.name, to: a.name })} onClick={() => onCopy(b, a)}>{t("Use {name} →", { name: b.name })}</button>
        </div>
      </section>
    </aside>
  );
}
