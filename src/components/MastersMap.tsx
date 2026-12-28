import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { backend, type Axis, type FontInfo, type Location, type TextLayout } from "../lib/backend";
import { locationToDesign, locationToUser } from "../lib/axisMap";
import { t } from "../lib/i18n";
import { MastersSwitch, type MastersView } from "./MastersSwitch";

/** The plot's box inside the map's drawing. */
const PLOT = { x: 60, y: 30, w: 600, h: 380 };
/** How many masters get a line of text under the map. */
const CARDS = 6;

/** How finely an axis is moved and shown: whole numbers, or decimals on a short range. */
const stepOf = (a: Axis) => (a.max - a.min > 20 ? 1 : a.max - a.min > 2 ? 0.1 : 0.01);
const rounded = (a: Axis, v: number) => Number(v.toFixed(stepOf(a) === 1 ? 0 : stepOf(a) === 0.1 ? 1 : 2));

/** A line of text at a master, or at any place between them. */
function Sample({ text, masterId, location, version, label }: { text: string; masterId: string; location?: Location; version: number; label: string }) {
  const [layout, setLayout] = useState<TextLayout | null>(null);
  /** Requests are numbered, so a drag shows each answer and never an older one. */
  const asked = useRef(0);
  const shown = useRef(0);
  useEffect(() => {
    const seq = ++asked.current;
    backend.textLayout(text, masterId, location).then((l) => {
      if (seq <= shown.current) return;
      shown.current = seq;
      setLayout(l);
    }, () => {});
  }, [text, masterId, location, version]);
  const ascender = layout?.metrics.ascender ?? 800, descender = layout?.metrics.descender ?? -200;
  const items = (layout?.lines[0] ?? []).flatMap((item) => (item.type === "glyph" ? [item] : []));
  const starts = items.reduce<number[]>((xs, item) => [...xs, xs[xs.length - 1] + item.width + item.kern], [0]);
  const x = starts[items.length];
  const placed = items.flatMap((item, i) => (item.svg ? [{ at: starts[i], d: item.svg }] : []));
  return (
    <figure className="map-card">
      <div className="map-art" aria-hidden="true">
        {placed.length > 0 && <svg width="100%" height="100%" viewBox={`0 ${-ascender} ${Math.max(x, 1)} ${ascender - descender}`}>{placed.map((p, i) => <path key={i} d={p.d} transform={`translate(${p.at} 0) scale(1 -1)`} />)}</svg>}
      </div>
      <figcaption className="k-caption muted"><bdi>{label}</bdi></figcaption>
    </figure>
  );
}

/**
 * Masters › Map: where the masters and styles sit on the font's axes, and how text
 * looks at any place between them.
 */
export function MastersMap({ version, names, glyph, onSwitch, onSettings, onError }: {
  version: number;
  names: ReadonlySet<string>;
  /** Shown in the samples when the font lacks the usual letters. */
  glyph: string;
  onSwitch: (view: MastersView) => void;
  /** Font settings › Masters and axes, where both are added and changed. */
  onSettings: () => void;
  onError: (e: unknown) => void;
}) {
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [place, setPlace] = useState<Location>({});
  const [shownAxes, setShownAxes] = useState<[string, string] | null>(null);
  const dragging = useRef(false);
  useEffect(() => {
    let live = true;
    backend.fontInfo().then((i) => {
      if (!live) return;
      setInfo(i);
      // Halfway, so the dot starts on none of the masters.
      setPlace((old) => Object.fromEntries(i.axes.map((a) => [a.tag, Math.min(a.max, Math.max(a.min, old[a.tag] ?? rounded(a, (a.min + a.max) / 2)))])));
    }, onError);
    return () => { live = false; };
  }, [version, onError]);

  const axes = info?.axes ?? [];
  const across = axes.find((a) => a.tag === shownAxes?.[0]) ?? axes[0];
  const up = axes.find((a) => a.tag === shownAxes?.[1] && a !== across) ?? axes.find((a) => a !== across);
  const userOf = (design: Location) => locationToUser(axes, design);
  const value = (l: Location, a: Axis) => l[a.tag] ?? a.default;
  const share = (a: Axis, v: number) => (a.max > a.min ? Math.min(1, Math.max(0, (v - a.min) / (a.max - a.min))) : 0.5);
  const point = (l: Location) => ({
    x: PLOT.x + (across ? share(across, value(l, across)) : 0.5) * PLOT.w,
    y: PLOT.y + (up ? 1 - share(up, value(l, up)) : 0.5) * PLOT.h,
  });
  const figures = (l: Location) => [across, up].flatMap((a) => (a ? [rounded(a, value(l, a))] : [])).join(" · ");
  /** The same place on every axis, shown or not. */
  const samePlace = (x: Location, y: Location) => axes.every((a) => Math.abs(value(x, a) - value(y, a)) < stepOf(a) / 2);
  const masters = (info?.masters ?? []).map((m) => ({ id: m.id, name: m.name, at: userOf(m.location) }));
  const styles = (info?.instances ?? []).map((i) => ({ name: i.name, at: userOf(i.location) })).filter((i) => !masters.some((m) => samePlace(m.at, i.at)));
  // Masters that differ only on an axis the map doesn't show share a circle and its name.
  const circles = [...new Set(masters.map((m) => figures(m.at)))].map((spot) => masters.filter((m) => figures(m.at) === spot));
  /** A name near the right edge goes to the left of its mark, so it isn't cut off. */
  const beside = (x: number, gap: number) => (x > PLOT.x + PLOT.w * 0.75 ? { x: x - gap, textAnchor: "end" as const } : { x: x + gap });

  const moveTo = (e: ReactPointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = 780 / box.width;
    const unit = (v: number) => Math.min(1, Math.max(0, v));
    const along = (a: Axis, f: number) => rounded(a, a.min + unit(f) * (a.max - a.min));
    setPlace((old) => ({
      ...old,
      ...(across ? { [across.tag]: along(across, ((e.clientX - box.left) * scale - PLOT.x) / PLOT.w) } : {}),
      ...(up ? { [up.tag]: along(up, 1 - ((e.clientY - box.top) * scale - PLOT.y) / PLOT.h) } : {}),
    }));
  };

  const sample = ["H", "m", "n", "o"].filter((n) => names.has(n));
  const text = (sample.length ? sample : [glyph]).map((n) => `/${n}`).join("");
  const master = info?.masters[0]?.id ?? "";
  const design = info ? locationToDesign(axes, place) : {};
  const dot = point(place);
  const range = (a: Axis) => `${a.min}\u2013${a.max}`;

  return (
    <div className="masters-compare masters-map">
      <nav className="compare-side" aria-label={t("Masters and axes")}>
        <MastersSwitch value="map" onChange={onSwitch} />
        <h3 className="k-label">{t("Masters")}</h3>
        {masters.map((m) => (
          <button key={m.id} type="button" className="compare-jump" onClick={() => setPlace((old) => ({ ...old, ...m.at }))}>
            <bdi>{m.name}</bdi><span className="k-caption muted">{figures(m.at)}</span>
          </button>
        ))}
        <h3 className="k-label">{t("Axes")}</h3>
        {axes.map((a) => (
          <p key={a.tag} className="map-axis"><bdi>{a.name}</bdi><span className="muted" dir="ltr">{range(a)}</span></p>
        ))}
        <button type="button" className="btn btn-secondary btn-sm compare-full" onClick={onSettings}>{t("Add or change masters and axes…")}</button>
      </nav>
      <div className="compare-main">
        <header className="compare-head">
          <div>
            <h2 className="k-title">{t("Design map")}</h2>
            <p className="muted">{t("Circles are drawn by you. Diamonds are styles made between them.")}</p>
          </div>
          {axes.length > 2 && across && up && (
            <div className="map-picks">
              {[across, up].map((shownAxis, side) => (
                <select key={side} className="select" aria-label={side === 0 ? t("Axis across") : t("Axis upwards")} value={shownAxis.tag}
                  onChange={(e) => {
                    const next: [string, string] = [across.tag, up.tag];
                    if (next[1 - side] === e.target.value) next[1 - side] = next[side];
                    next[side] = e.target.value;
                    setShownAxes(next);
                  }}>
                  {axes.map((a) => <option key={a.tag} value={a.tag}>{a.name}</option>)}
                </select>
              ))}
            </div>
          )}
        </header>
        {info && !across && <p className="muted">{t("This font has no axes yet.")}</p>}
        {across && (
          <>
            <div className="map-plot">
              <svg viewBox="0 0 780 455" direction="ltr" role="img" aria-label={t("Map of masters and styles")}
                onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); moveTo(e); }}
                onPointerMove={(e) => { if (dragging.current) moveTo(e); }}
                onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}>
                <rect x={PLOT.x} y={PLOT.y} width={PLOT.w} height={PLOT.h} rx={8} className="map-ground" />
                {[0.25, 0.5, 0.75].map((f) => <path key={f} className="map-grid" d={`M${PLOT.x + f * PLOT.w} ${PLOT.y}v${PLOT.h}M${PLOT.x} ${PLOT.y + f * PLOT.h}h${PLOT.w}`} />)}
                {styles.map((s, i) => {
                  // Under a master it would be hidden (they differ on another axis), so it sits just below.
                  const spot = point(s.at);
                  const p = circles.some((here) => figures(here[0].at) === figures(s.at)) ? { x: spot.x, y: spot.y + 16 } : spot;
                  return (
                    <g key={i}>
                      <rect x={p.x - 5} y={p.y - 5} width={10} height={10} transform={`rotate(45 ${p.x} ${p.y})`} className="map-style" />
                      <text {...beside(p.x, 12)} y={p.y + 4} className="map-style-name">{s.name}</text>
                    </g>
                  );
                })}
                {circles.map((here) => {
                  const p = point(here[0].at);
                  return (
                    <g key={here[0].id}>
                      <circle cx={p.x} cy={p.y} r={7} className="map-master" />
                      <text {...beside(p.x, 14)} y={p.y - 8} className="map-master-name">{here.map((m) => m.name).join(", ")}</text>
                    </g>
                  );
                })}
                <circle cx={dot.x} cy={dot.y} r={12} className="map-dot" />
                <text x={dot.x} y={dot.y - 20} textAnchor="middle" className="map-dot-name">{figures(place)}</text>
                <text x={PLOT.x + PLOT.w / 2} y={440} textAnchor="middle" className="map-axis-name">{`${across.name} ${range(across)}`}</text>
                {up && <text x={34} y={PLOT.y + PLOT.h / 2} textAnchor="middle" transform={`rotate(-90 34 ${PLOT.y + PLOT.h / 2})`} className="map-axis-name">{`${up.name} ${range(up)}`}</text>}
              </svg>
            </div>
            {axes.map((a) => (
              <label key={a.tag} className="between-axis">
                <bdi>{a.name}</bdi>
                <input type="range" min={a.min} max={a.max} step={stepOf(a)} value={rounded(a, value(place, a))} onChange={(e) => setPlace({ ...place, [a.tag]: Number(e.target.value) })} />
                <span className="k-code">{rounded(a, value(place, a))}</span>
              </label>
            ))}
          </>
        )}
        {info && (
          <div className="map-cards">
            {info.masters.slice(0, CARDS).map((m) => <Sample key={m.id} text={text} masterId={m.id} version={version} label={m.name} />)}
            {across && <Sample text={text} masterId={master} location={design} version={version} label={t("At the dot")} />}
          </div>
        )}
      </div>
    </div>
  );
}
