import { useCallback, useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ColourPreview } from "./ColourPreview";
import { Segmented } from "../ui/Segmented";
import { MetricField } from "../MetricField";
import { AddIcon, CloseIcon } from "../Icons";
import { TEXT_COLOR } from "../ColorGlyph";
import { backend, type ColorStop, type ColorStroke, type DocStatus, type FontInfo, type LayerView, type Paint } from "../../lib/backend";
import { addStop, reverseStops, setStop, switchPaint, textColoured } from "../../lib/paint";
import { t } from "../../lib/i18n";

export interface ColourPanelProps {
  layer: LayerView;
  paint: Paint;
  glyph: string;
  /** The master whose colour layer this is (`layer.masterId` is the layer's own key). */
  masterId: string;
  glyphNames: ReadonlySet<string>;
  /** The font's masters, to offer "This master" or "All masters". */
  masterCount: number;
  version: number;
  locked: boolean;
  /** `scope` is "all" or a master id. */
  onSave: (paint: Paint, stroke: ColorStroke | null, scope: string) => Promise<void>;
  /** A palette colour changed, which every glyph using it shows. */
  onPalette: (status: DocStatus) => void;
  onCopy: () => void;
  onError: (e: unknown) => void;
  /** Where the controls the drawing leaves out go: under the panel's "More". */
  extras: HTMLElement | null;
}

const percent = (v: number) => Math.round(v * 100);
const unit = (v: number) => Math.min(1, Math.max(0, v / 100));
const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{8})$/i;
const noStroke: ColorStroke = { color: 0, alpha: 1, width: 20, align: "center" };

/** The palette's colours as buttons, and with `text` the surrounding text's colour. */
function Swatches({ colours, value, label, disabled, onPick, text }: { colours: string[]; value: number; label: string; disabled: boolean; onPick: (i: number) => void; text?: boolean }) {
  const swatch = (i: number, name: string, background?: string) => (
    <button key={i} type="button" className={`colour-swatch${i === TEXT_COLOR ? " is-text" : ""}`} style={{ background }}
      aria-label={name} title={name} aria-pressed={value === i} disabled={disabled} onClick={() => onPick(i)} />
  );
  return (
    <fieldset className="colour-swatches" aria-label={label}>
      {colours.map((c, i) => swatch(i, t("Colour {n}", { n: i + 1 }), c))}
      {text && swatch(TEXT_COLOR, t("Text colour (*)"))}
    </fieldset>
  );
}

/** A gradient as a bar with one handle per colour stop, dragged or moved with the arrows. */
function StopBar({ stops, colours, picked, disabled, onPick, onMove }: { stops: ColorStop[]; colours: string[]; picked: number; disabled: boolean; onPick: (i: number) => void; onMove: (i: number, offset: number) => void }) {
  const [drag, setDrag] = useState<{ i: number; offset: number } | null>(null);
  const css = (s: ColorStop) => (s.color === TEXT_COLOR ? "var(--k-text-primary)" : colours[s.color] ?? "#888888");
  const at = (i: number) => (drag?.i === i ? drag.offset : stops[i].offset);
  const ramp = stops.map((s, i) => ({ colour: css(s), offset: at(i) })).sort((a, b) => a.offset - b.offset)
    .map((s) => `${s.colour} ${percent(s.offset)}%`).join(", ");
  const where = (e: PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    return Math.round(unit(((e.clientX - box.left) / box.width) * 100) * 100) / 100;
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    onMove(i, unit(percent(stops[i].offset) + step));
  };
  return (
    <div className="colour-ramp" dir="ltr" style={{ background: `linear-gradient(to right, ${ramp})` }}>
      {stops.map((s, i) => (
        <button key={i} type="button" className="colour-stop" style={{ left: `${percent(at(i))}%`, background: css(s) }}
          aria-label={t("Stop {n} colour", { n: i + 1 })} aria-pressed={picked === i} disabled={disabled}
          onKeyDown={(e) => onKey(e, i)}
          onClick={() => onPick(i)}
          onPointerDown={(e) => { onPick(i); e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setDrag({ i, offset: where(e) }); }}
          onPointerUp={() => { if (drag && drag.offset !== stops[drag.i].offset) onMove(drag.i, drag.offset); setDrag(null); }} />
      ))}
    </div>
  );
}

/** A palette colour's value, typed or picked. */
function HexField({ value, disabled, onCommit, onInvalid }: { value: string; disabled: boolean; onCommit: (v: string) => void; onInvalid: (message: string) => void }) {
  const shown = value.length === 9 && value.endsWith("ff") ? value.slice(0, 7) : value;
  const commit = (raw: string, el: HTMLInputElement) => {
    const hex = HEX.exec(raw.trim())?.[1];
    if (!hex) {
      el.value = shown;
      return onInvalid(t("{name}: enter a colour such as #ff8800.", { name: t("Colour") }));
    }
    const next = `#${hex.toLowerCase()}${hex.length === 6 ? "ff" : ""}`;
    if (next !== value.toLowerCase()) onCommit(next);
  };
  // The browser's picker says "change" once, when it closes on a new colour.
  const picker = useCallback((el: HTMLInputElement | null) => {
    if (!el) return;
    const change = () => onCommit(el.value + (value.length === 9 ? value.slice(7) : "ff"));
    el.addEventListener("change", change);
    return () => el.removeEventListener("change", change);
  }, [value, onCommit]);
  return (
    <>
      <input ref={picker} key={`pick-${value}`} type="color" className="colour-pick" defaultValue={value.slice(0, 7)} disabled={disabled} aria-label={t("Pick a colour")} />
      <label className="info-field">
        <span className="k-caption muted">{t("Colour")}</span>
        <input key={value} className="metric-input" defaultValue={shown} disabled={disabled} dir="ltr" spellCheck={false}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={(e) => { if (e.currentTarget.value !== shown) commit(e.currentTarget.value, e.currentTarget); }} />
      </label>
    </>
  );
}

/** The right panel for a colour layer (SMO-538). */
export function ColourPanel({ layer, paint, glyph, masterId, glyphNames, masterCount, version, locked, onSave, onPalette, onCopy, onError, extras }: ColourPanelProps) {
  // Masters that already differ are edited one at a time, as dragging on the canvas does.
  const [scope, setScope] = useState<"one" | "all">(layer.paintVaries ? "one" : "all");
  const [picked, setPicked] = useState(0);
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [palette, setPalette] = useState(0);
  useEffect(() => {
    let live = true;
    backend.fontInfo().then((next) => { if (live) setInfo(next); }, onError);
    return () => { live = false; };
  }, [version, layer, onError]);

  const override = info?.masterPalettes[masterId];
  const palettes = override ?? info?.palettes ?? [layer.palette ?? []];
  const shownPalette = Math.min(palette, palettes.length - 1);
  const colours = palettes[shownPalette] ?? [];
  const stroke = layer.stroke ?? null;
  const stops = paint.type === "solid" ? [] : paint.stops;
  const stopAt = Math.min(picked, stops.length - 1);
  const current = paint.type === "solid" ? paint : stops[stopAt];

  const save = (next: Paint, line: ColorStroke | null = stroke) => {
    onSave(next, line, scope === "all" || masterCount < 2 ? "all" : masterId).catch(onError);
  };
  const savePalettes = async (next: string[][]) => {
    try {
      const saved = override ? await backend.setMasterPalettes(masterId, next) : await backend.setPalettes(next);
      setInfo(saved);
      onPalette(saved.status);
    } catch (e) {
      onError(e);
    }
  };
  const recolour = (hex: string) => savePalettes(palettes.map((p, i) => (i === shownPalette ? p.map((c, j) => (j === current.color ? hex : c)) : p)));
  const fill = (color: number) => save(paint.type === "solid" ? { ...paint, color } : setStop(paint, stopAt, { color }));
  const fade = (v: number) => save(paint.type === "solid" ? { ...paint, alpha: unit(v) } : setStop(paint, stopAt, { alpha: unit(v) }));
  const button = (label: string, onClick: () => void, off = false) => (
    <button type="button" className="btn btn-secondary btn-sm" disabled={locked || off} onClick={onClick}>{label}</button>
  );
  const number = (label: string, value: number, commit: (v: number) => void) => (
    <MetricField label={label} value={value} disabled={locked} onInvalid={onError} onCommit={commit} />
  );

  const section = (title: string, children: ReactNode, head?: ReactNode) => (
    <section className="inspector-section colour-section" aria-label={title}>
      <div className="colour-head">
        <h3 className="inspector-title">{title}</h3>
        {head}
      </div>
      {children}
    </section>
  );

  return (<>
    <div className="changes-go-to">
      <span className="k-caption muted">{t("Changes go to")}</span>
      <Segmented label={t("Changes go to")} value={scope} onChange={setScope} options={[{ value: "one", label: t("This master") }, { value: "all", label: t("All masters") }]} />
    </div>
    {section(t("Fill"), <>
      <Segmented label={t("Fill")} value={paint.type} disabled={locked} onChange={(type) => { if (type !== paint.type) save(switchPaint(paint, type, layer.width, layer.metrics.capHeight, colours.length)); }}
        options={[{ value: "solid", label: t("Solid") }, { value: "linear", label: t("Linear") }, { value: "radial", label: t("Radial") }]} />
      {paint.type !== "solid" && <StopBar stops={stops} colours={colours} picked={stopAt} disabled={locked} onPick={setPicked} onMove={(i, offset) => save(setStop(paint, i, { offset }))} />}
      <div className="colour-row">
        {current.color === TEXT_COLOR
          ? <span className="k-caption muted">{t("Takes the colour of the text around it.")}</span>
          : <HexField value={colours[current.color] ?? "#888888ff"} disabled={locked} onCommit={recolour} onInvalid={onError} />}
        <MetricField label={t("Fade")} value={percent(current.alpha)} disabled={locked} onInvalid={onError} onCommit={fade} />
      </div>
      {paint.type !== "solid" && (
        <div className="point-grid">
          {button(t("+ Colour stop"), () => { save(addStop(paint)); setPicked(stops.length); })}
          {button(t("Reverse"), () => save(reverseStops(paint)))}
        </div>
      )}
    </>)}
    {section(t("Font palette"), <>
      <div className="colour-row">
        <Swatches colours={colours} value={current.color} label={t("Font palette")} disabled={locked} onPick={fill} />
        <button type="button" className="icon-btn colour-add" disabled={!info || !!override} aria-label={t("Add a colour to the palette")} title={t("Add a colour to the palette")}
          onClick={() => savePalettes(palettes.map((p) => [...p, "#000000ff"]))}><AddIcon size={14} /></button>
      </div>
      <p className="k-caption muted">{t("Change a colour here and every glyph using it updates.")}</p>
    </>, (
      <select className="colour-palette-pick" value={shownPalette} aria-label={t("Font palette")} onChange={(e) => setPalette(Number(e.target.value))}>
        {palettes.map((_, i) => <option key={i} value={i}>{t("Palette {n}", { n: i + 1 })}</option>)}
      </select>
    ))}
    {section(t("Stroke"), stroke && (<>
      <div className="colour-row">
        {number(t("Width"), stroke.width, (v) => save(paint, v > 0 ? { ...stroke, width: v } : null))}
        <MetricField label={t("Fade")} value={percent(stroke.alpha)} disabled={locked} onInvalid={onError} onCommit={(v) => save(paint, { ...stroke, alpha: unit(v) })} />
      </div>
      <Segmented label={t("Stroke position")} value={stroke.align} disabled={locked} onChange={(align) => save(paint, { ...stroke, align })}
        options={[{ value: "left", label: t("Inside") }, { value: "center", label: t("Centred") }, { value: "right", label: t("Outside") }]} />
      <Swatches text colours={colours} value={stroke.color} label={t("Stroke colour")} disabled={locked} onPick={(color) => save(paint, { ...stroke, color })} />
    </>), (
      <span className="colour-head-end">
        <span className="k-caption muted">{stroke ? Math.round(stroke.width) : t("none")}</span>
        {stroke
          ? <button type="button" className="icon-btn" disabled={locked} aria-label={t("Remove stroke")} title={t("Remove stroke")} onClick={() => save(paint, null)}><CloseIcon size={14} /></button>
          : <button type="button" className="icon-btn" disabled={locked} aria-label={t("+ Stroke")} title={t("+ Stroke")} onClick={() => save(paint, { ...noStroke, color: textColoured(paint) ? 0 : TEXT_COLOR })}><AddIcon size={14} /></button>}
      </span>
    ))}
    {section(t("How it looks"), <>
      <ColourPreview glyph={glyph} masterId={masterId} glyphNames={glyphNames} palette={colours} version={version} layer={layer} />
      <p className="k-caption muted">{t("Dark backgrounds can use their own palette.")}</p>
    </>)}
    {section(t("Use on more glyphs"), <button type="button" className="btn btn-secondary btn-sm colour-wide" onClick={onCopy}>{t("Copy these colours to other glyphs…")}</button>)}
    {extras && createPortal(<>
      {section(t("Text colour"), button(t("Text colour (*)"), () => fill(TEXT_COLOR), current.color === TEXT_COLOR))}
      {paint.type !== "solid" && section(t("Gradient points"), (
        <div className="inspector-fields">
          {number(t("Position (%)"), percent(stops[stopAt].offset), (v) => save(setStop(paint, stopAt, { offset: unit(v) })))}
          {button(t("Remove stop"), () => { setPicked(0); save({ ...paint, stops: stops.filter((_, i) => i !== stopAt) }); }, stops.length <= 2)}
          {paint.type === "linear" ? (<>
            {number(t("Start x"), paint.start[0], (v) => save({ ...paint, start: [v, paint.start[1]] }))}
            {number(t("Start y"), paint.start[1], (v) => save({ ...paint, start: [paint.start[0], v] }))}
            {number(t("End x"), paint.end[0], (v) => save({ ...paint, end: [v, paint.end[1]] }))}
            {number(t("End y"), paint.end[1], (v) => save({ ...paint, end: [paint.end[0], v] }))}
          </>) : (<>
            {number(t("Centre x"), paint.center[0], (v) => save({ ...paint, center: [v, paint.center[1]] }))}
            {number(t("Centre y"), paint.center[1], (v) => save({ ...paint, center: [paint.center[0], v] }))}
            {number(t("Radius"), paint.radius, (v) => save({ ...paint, radius: v }))}
          </>)}
        </div>
      ), <span className="k-caption muted">{t("or drag the dots")}</span>)}
    </>, extras)}
  </>);
}
