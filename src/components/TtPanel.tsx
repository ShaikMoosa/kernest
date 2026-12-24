// SMO-499 · The TrueType Instructor's side card: the selected instruction's options
// (rounding, stem or zone, reverse, triple) and the hinting preview.

import { useEffect, useMemo, useState } from "react";
import { backend, errorMessage } from "../lib/backend";
import type { TtHint, TtIntent, TtRounding, TtWaterfall } from "../lib/backend";
import { t, translateMessage } from "../lib/i18n";
import { ACROSS, DOWN, rasterize } from "../lib/ttRaster";
import { DELTA_SHIFTS, deltaShifts, withDeltaShifts } from "../lib/ttHints";
import { CloseIcon } from "./Icons";

/** A zone or stem an instruction can name, by its place in the master's list. */
export interface TtChoice {
  place: number;
  label: string;
}

export interface TtShow {
  unhinted: boolean;
  hinted: boolean;
  points: boolean;
}

/** The waterfall's sizes: 8 to 80 pixels per em. */
const SIZES = Array.from({ length: 73 }, (_, i) => i + 8);

interface Props {
  glyph: string;
  masterId: string;
  /** Changes whenever the layer does, so the preview is made again. */
  layerKey: unknown;
  selected?: TtHint;
  zones: TtChoice[];
  stems: TtChoice[];
  locked: boolean;
  hasHints: boolean;
  canTriple: boolean;
  onChange: (next: TtHint) => void;
  onReverse: () => void;
  onTriple: () => void;
  onRemove: () => void;
  onAutohint: () => void;
  onRemoveAll: () => void;
  ppemText: string;
  ppem: number;
  onPpem: (text: string) => void;
  previewError: string | null;
  intent: TtIntent;
  onIntent: (intent: TtIntent) => void;
  show: TtShow;
  onShow: (show: TtShow) => void;
}

/** The instruction's name and, for those with one, its key in the Instructor. */
function hintName(h: TtHint): string {
  switch (h.kind) {
    case "anchor": return t("Snap (A)");
    case "stem": return t("Stem (S)");
    case "align": return t("Shift (F)");
    case "interpolate": return t("Interpolate (G)");
    case "delta": return t("Delta (E)");
    case "diagonal": return t("Diagonal");
  }
}

/** One glyph outline at one size, drawn as the intent would show it, pixels enlarged. */
function Sample({ path, ppem, advance, scale, zoom, intent, label }: { path: string; ppem: number; advance: number; scale: number; zoom: number; intent: TtIntent; label: string }) {
  const width = Math.max(1, Math.ceil(advance) + 2);
  const height = Math.ceil(ppem * 1.4);
  // Drawn off screen and shown as a picture, so it has a name of its own.
  const src = useMemo(() => {
    const work = document.createElement("canvas");
    work.width = width * ACROSS;
    work.height = height * DOWN;
    const draw = work.getContext("2d", { willReadFrequently: true });
    const shown = document.createElement("canvas");
    shown.width = width;
    shown.height = height;
    const out = shown.getContext("2d");
    if (!out || !draw) return "";
    draw.setTransform(ACROSS * scale, 0, 0, DOWN * scale, ACROSS, DOWN * Math.round(ppem * 1.05));
    draw.fill(new Path2D(path), "nonzero");
    const data = draw.getImageData(0, 0, work.width, work.height).data;
    const alpha = new Uint8Array(work.width * work.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    const image = out.createImageData(width, height);
    image.data.set(rasterize(alpha, width, height, intent));
    out.putImageData(image, 0, 0);
    return shown.toDataURL();
  }, [path, ppem, width, height, scale, intent]);
  return <img className="tt-sample" src={src} width={width * zoom} height={height * zoom} alt={label} />;
}

export function TtPanel(p: Props) {
  const [zoom, setZoom] = useState(2);
  const [fall, setFall] = useState<TtWaterfall | null>(null);
  const [fallError, setFallError] = useState<string | null>(null);
  const { glyph, masterId, layerKey, intent } = p;
  useEffect(() => {
    let live = true;
    // After a pause, so that editing doesn't recompile at every step.
    const wait = setTimeout(() => {
      backend.ttWaterfall(glyph, masterId, SIZES, intent).then(
        (v) => { if (live) { setFall(v); setFallError(v.problem || null); } },
        (e) => { if (live) { setFall(null); setFallError(errorMessage(e)); } },
      );
    }, 150);
    return () => { live = false; clearTimeout(wait); };
  }, [glyph, masterId, layerKey, intent]);

  const sel = p.selected;
  const roundings: [TtRounding, string, string][] = [
    ["round", t("Round"), t("Rounds to the nearest pixel")],
    ["roundUp", t("Up"), t("Rounds up")],
    ["roundDown", t("Down"), t("Rounds down")],
    ["dontRound", t("None"), t("No rounding")],
    ["gdiOnly", t("GDI only"), t("Rounds only in GDI ClearType")],
  ];
  const intents: [TtIntent, string][] = [["grayscale", t("Grayscale")], ["clearType", "ClearType"], ["directWrite", "DirectWrite"]];
  const toggles: [keyof TtShow, string][] = [["unhinted", t("Unhinted outline")], ["hinted", t("Hinted outline")], ["points", t("Point indexes")]];
  const choices = sel?.kind === "anchor" ? p.zones : p.stems;
  const shifts = sel?.kind === "delta" ? deltaShifts(sel) : [];
  const setShifts = (list: [number, number][]) => sel && p.onChange(withDeltaShifts(sel, list));
  const used = new Set(shifts.map(([s]) => s));
  let newSize = p.ppem || 12;
  while (used.has(newSize) && newSize < 255) newSize++;
  const shiftLabel = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `\u2212${-v}` : "0");

  return (
    <aside className="tt-card" aria-label={t("TrueType Instructor")}>
      {sel ? (
        <section className="tt-card-section">
          <div className="tt-card-head">
            <h3 className="k-label">{t("Instruction · {name}", { name: hintName(sel) })}</h3>
            <span className="spacer" />
            <button type="button" className="icon-btn" aria-label={t("Remove hint")} title={t("Remove hint (Delete)")} disabled={p.locked} onClick={p.onRemove}><CloseIcon size={14} /></button>
          </div>
          {/* Zones are heights, so only a snap that moves up or down has them. */}
          {((sel.kind === "anchor" && sel.horizontal) || sel.kind === "stem") && (
            <label className="tt-card-field">
              <span className="k-caption muted">{sel.kind === "anchor" ? t("Zone") : t("Stem")}</span>
              <select className="metric-input" value={sel.stem ?? ""} disabled={p.locked} onChange={(e) => p.onChange({ ...sel, stem: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">{t("Auto")}</option>
                <option value="-1">{sel.kind === "anchor" ? t("No zone") : t("No stem")}</option>
                {choices.map((c) => <option key={c.place} value={c.place}>{c.label}</option>)}
              </select>
            </label>
          )}
          {sel.kind !== "delta" && (
            <fieldset className="segmented tt-segments" aria-label={t("Rounding")}>
              {roundings.map(([id, label, help]) => (
                <button key={id} type="button" title={help} disabled={p.locked} aria-pressed={(sel.rounding ?? "round") === id} className={`segment${(sel.rounding ?? "round") === id ? " is-selected" : ""}`} onClick={() => p.onChange({ ...sel, rounding: id })}>{label}</button>
              ))}
            </fieldset>
          )}
          {sel.kind === "delta" && (
            <div className="tt-card-row">
              {shifts.length === 0 && <span className="k-caption muted">{t("No sizes yet")}</span>}
              {shifts.map(([size, shift]) => (
                <span key={size} className="tt-delta-row">
                  <span className="k-caption">{t("{n} px", { n: size })}</span>
                  <select className="metric-input" aria-label={t("Shift at {n} px", { n: size })} value={shift} disabled={p.locked} onChange={(e) => setShifts(shifts.map(([s, v]) => [s, s === size ? Number(e.target.value) : v]))}>
                    {(DELTA_SHIFTS.includes(shift) ? DELTA_SHIFTS : [...DELTA_SHIFTS, shift].sort((a, b) => a - b)).map((v) => <option key={v} value={v}>{shiftLabel(v)}</option>)}
                  </select>
                  <button type="button" className="icon-btn" aria-label={t("Remove the shift at {n} px", { n: size })} title={t("Remove the shift at {n} px", { n: size })} disabled={p.locked} onClick={() => setShifts(shifts.filter(([s]) => s !== size))}><CloseIcon size={12} /></button>
                </span>
              ))}
              <button type="button" className="btn btn-secondary btn-sm" title={t("Adds a shift at the preview size, or the next free size")} disabled={used.has(newSize) || p.locked} onClick={() => setShifts([...shifts, [newSize, 0.125]])}>{t("Add {n} px", { n: newSize })}</button>
            </div>
          )}
          <div className="tt-card-row">
            {!!sel.target && <button type="button" className="btn btn-secondary btn-sm" title={t("Swaps the first and second node")} disabled={p.locked} onClick={p.onReverse}>{t("Reverse")}</button>}
            {sel.kind === "stem" && (
              <button type="button" className="btn btn-secondary btn-sm" title={sel.triple ? t("Takes the three stems apart") : t("Shift+click two more stems first: the three keep at least a pixel between them")} disabled={p.locked || (!sel.triple && !p.canTriple)} onClick={p.onTriple}>
                {sel.triple ? t("Remove triple hint") : t("Make triple hint")}
              </button>
            )}
          </div>
        </section>
      ) : (
        <p className="k-caption muted">{t("A Snap · S Stem · F Shift · G Interpolate · E Delta. Pick nodes, Shift+click for more.")}</p>
      )}
      <div className="tt-card-row">
        <button type="button" className="btn btn-secondary btn-sm" title={t("Replaces this glyph's hints with Snap and Stem hints to start from")} disabled={p.locked} onClick={p.onAutohint}>{t("Autohint glyph")}</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={p.locked || !p.hasHints} onClick={p.onRemoveAll}>{t("Remove hints")}</button>
      </div>

      <section className="tt-card-section">
        <h3 className="k-label">{t("Hinting preview")}</h3>
        <label className="tt-card-field" title={t("Shows the glyph hinted at this size, in pixels per em, as a TTF export hints it")}>
          <span className="k-caption muted">{t("Preview size")}</span>
          <input className="metric-input" inputMode="numeric" value={p.ppemText} placeholder={t("Off")} aria-invalid={p.ppemText.trim() !== "" && !p.ppem} onChange={(e) => p.onPpem(e.target.value)} />
        </label>
        {p.ppemText.trim() !== "" && !p.ppem && <span className="k-caption">{t("Use a size from 1 to 255.")}</span>}
        <fieldset className="segmented tt-segments" aria-label={t("Enlargement")}>
          {[1, 2, 4].map((z) => <button key={z} type="button" aria-pressed={zoom === z} className={`segment${zoom === z ? " is-selected" : ""}`} onClick={() => setZoom(z)}>{z}×</button>)}
        </fieldset>
        <fieldset className="segmented tt-segments" aria-label={t("Rendering")}>
          {intents.map(([id, label]) => <button key={id} type="button" aria-pressed={intent === id} className={`segment${intent === id ? " is-selected" : ""}`} onClick={() => p.onIntent(id)}>{label}</button>)}
        </fieldset>
        {(fallError ?? p.previewError) && <p className="k-caption">{translateMessage((fallError ?? p.previewError)!)}</p>}
        {fall && (
          <ol className="tt-waterfall">
            {fall.sizes.map((s) => (
              <li key={s.ppem}>
                <button type="button" className={`tt-fall-row${p.ppem === s.ppem ? " is-selected" : ""}`} aria-pressed={p.ppem === s.ppem} onClick={() => p.onPpem(String(s.ppem))}>
                  <span className="k-caption">{t("{n} ppm", { n: s.ppem })}</span>
                  {p.show.unhinted && <Sample path={fall.unhinted} ppem={s.ppem} advance={s.advance} scale={s.ppem / fall.unitsPerEm} zoom={zoom} intent={intent} label={t("Unhinted at {n} ppm", { n: s.ppem })} />}
                  {p.show.hinted && <Sample path={s.hinted} ppem={s.ppem} advance={s.advance} scale={1} zoom={zoom} intent={intent} label={t("Hinted at {n} ppm", { n: s.ppem })} />}
                </button>
              </li>
            ))}
          </ol>
        )}
        {toggles.map(([key, label]) => (
          <label key={key} className="switch-row">
            <span className="k-body">{label}</span>
            <input type="checkbox" role="switch" aria-checked={p.show[key]} className="switch" checked={p.show[key]} onChange={(e) => p.onShow({ ...p.show, [key]: e.target.checked })} />
          </label>
        ))}
      </section>
    </aside>
  );
}
