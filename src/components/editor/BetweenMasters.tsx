import { useEffect, useRef, useState } from "react";
import { backend, type Axis, type LayerView, type Location, type TextLayout } from "../../lib/backend";
import { locationToDesign, locationToUser } from "../../lib/axisMap";
import { stripText, styleName } from "../../lib/betweenMasters";
import { t } from "../../lib/i18n";
import { dropMouseFocus } from "./shared";

/** How long each frame of Play stays on screen. */
const FRAME_MS = 50;
/** How many frames Play takes from one end of an axis to the other. */
const FRAMES = 60;

/**
 * Masters › Edit, under the columns: a word at any place between the masters,
 * which can be played through and kept as a style.
 */
export function BetweenMasters({ active, glyph, names, masterId, version, edited, at, onSaved, onError }: {
  /** False while another tab is in front: Play stops. */
  active: boolean;
  glyph: string;
  names: ReadonlySet<string>;
  masterId: string;
  version: number;
  /** The layer on the canvas: each change to it redraws the word. */
  edited: LayerView;
  /** A place to move to, in design coordinates; a new object moves there again. */
  at?: Location;
  /** `already`: the place was a style before, so nothing was added. */
  onSaved: (name: string, already: boolean) => void;
  onError: (e: unknown) => void;
}) {
  const [axes, setAxes] = useState<Axis[]>([]);
  const [location, setLocation] = useState<Location>({});
  const [layout, setLayout] = useState<TextLayout | null>(null);
  const [playing, setPlaying] = useState(false);
  if (playing && !active) setPlaying(false);
  const rising = useRef(true);
  /** Requests are numbered, so a drag shows each answer and never an older one. */
  const asked = useRef(0);
  const shown = useRef(0);

  useEffect(() => {
    let live = true;
    backend.fontInfo().then((info) => {
      if (!live) return;
      setAxes(info.axes);
      setLocation((old) => Object.fromEntries(info.axes.map((a) => [a.tag, old[a.tag] ?? a.default])));
    }, onError);
    return () => { live = false; };
  }, [version, onError]);

  /** The last place moved to, so reading the axes again leaves a later drag alone. */
  const went = useRef<Location>(undefined);
  useEffect(() => {
    if (!at || !axes.length || went.current === at) return;
    went.current = at;
    setPlaying(false);
    setLocation((old) => ({ ...old, ...locationToUser(axes, at) }));
  }, [at, axes]);

  const text = stripText(glyph, names);
  useEffect(() => {
    if (!axes.length) return;
    const seq = ++asked.current;
    backend.textLayout(text, masterId, locationToDesign(axes, location)).then((l) => {
      if (seq <= shown.current) return;
      shown.current = seq;
      setLayout(l);
    }, () => setPlaying(false));
  }, [text, masterId, axes, location, edited]);

  // Each frame waits for the last to be drawn, so a slow font plays slower, not in jumps.
  useEffect(() => {
    const axis = axes[0];
    if (!playing || !axis) return;
    const id = setTimeout(() => {
      setLocation((old) => {
        const by = (axis.max - axis.min) / FRAMES;
        let next = (old[axis.tag] ?? axis.default) + (rising.current ? by : -by);
        if (next >= axis.max || next <= axis.min) {
          next = Math.min(axis.max, Math.max(axis.min, next));
          rising.current = next <= axis.min;
        }
        return { ...old, [axis.tag]: next };
      });
    }, FRAME_MS);
    return () => clearTimeout(id);
  }, [playing, layout, axes]);

  const save = async () => {
    setPlaying(false);
    try {
      const info = await backend.fontInfo();
      const rounded = Object.fromEntries(axes.map((a) => [a.tag, Math.round(location[a.tag] ?? a.default)]));
      const at = locationToDesign(info.axes, rounded);
      const same = info.instances.find((i) => info.axes.every((a) => Math.abs((i.location[a.tag] ?? 0) - at[a.tag]) < 0.5));
      if (same) return onSaved(same.name, true);
      const name = styleName(rounded, info.instances.map((i) => i.name), (n) => t("Instance {n}", { n }));
      await backend.setInstances([...info.instances, { name, location: at, export: true }]);
      onSaved(name, false);
    } catch (e) {
      onError(e);
    }
  };

  if (!axes.length) return null;
  const line = layout?.lines[0] ?? [];
  const ascender = layout?.metrics.ascender ?? 800, descender = layout?.metrics.descender ?? -200;
  let x = 0;
  const placed = line.flatMap((item) => {
    if (item.type !== "glyph") return [];
    const at = x;
    x += item.width + item.kern;
    return item.svg ? [{ at, d: item.svg }] : [];
  });
  return (
    <section className="between-masters" aria-label={t("Between masters")}>
      <div className="row">
        <strong>{t("Between masters")}</strong>
        <span className="muted">{t("Drag to see any weight, live")}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary btn-sm" aria-pressed={playing} onClick={(e) => { dropMouseFocus(e); setPlaying((p) => !p); }}>{playing ? t("Stop") : `▶ ${t("Play")}`}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={(e) => { dropMouseFocus(e); save(); }}>{t("Save as style")}</button>
      </div>
      {axes.map((a) => (
        <label key={a.tag} className="between-axis">
          <bdi>{a.name}</bdi>
          <input type="range" dir="ltr" min={a.min} max={a.max} step={1} value={Math.round(location[a.tag] ?? a.default)}
            onChange={(e) => { setPlaying(false); setLocation({ ...location, [a.tag]: Number(e.target.value) }); }} />
          <span className="k-code">{Math.round(location[a.tag] ?? a.default)}</span>
        </label>
      ))}
      <div className="between-art" aria-hidden="true">
        {placed.length > 0
          ? <svg width="100%" height="100%" viewBox={`0 ${-ascender} ${Math.max(x, 1)} ${ascender - descender}`}>{placed.map((p, i) => <path key={i} d={p.d} transform={`translate(${p.at} 0) scale(1 -1)`} />)}</svg>
          : <span className="k-caption muted">{t("Nothing drawn here yet")}</span>}
      </div>
    </section>
  );
}
