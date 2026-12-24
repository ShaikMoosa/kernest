import { useEffect, useId, useState } from "react";
import { errorMessage, type ColorStop, type ColorStroke, type Paint } from "../lib/backend";
import { t } from "../lib/i18n";
import { TEXT_COLOR } from "./ColorGlyph";
import { AddIcon, CloseIcon } from "./Icons";

interface Props {
  glyph: string;
  paint: Paint;
  stroke: ColorStroke | null;
  palette: string[];
  /** For sensible default gradient points: the glyph's width and height. */
  width: number;
  height: number;
  /** The masters that can each hold their own colour for this layer. */
  masters: { id: string; name: string }[];
  /** Loads one master's paint and effective palette for this layer. */
  onLoadMaster: (masterId: string) => Promise<{ paint: Paint; stroke: ColorStroke | null; palette: string[] }>;
  onCancel: () => void;
  /** `scope` is "all" or a master id. */
  onSave: (paint: Paint, stroke: ColorStroke | null, scope: string) => Promise<void>;
}

const num = (s: string) => Number(s.trim().replace("−", "-"));

/** Palette colours to choose from, as swatches. */
function Swatches({ palette, value, onPick, label }: { palette: string[]; value: number; onPick: (i: number) => void; label: string }) {
  const name = useId();
  const swatch = (i: number, title: string, className: string, background?: string) => (
    <input key={i} type="radio" name={name} className={className} checked={value === i} title={title} aria-label={title}
      style={{ background }} onChange={() => onPick(i)} />
  );
  return (
    <span className="swatches" role="radiogroup" aria-label={label}>
      {palette.map((c, i) => swatch(i, t("Colour {n}", { n: i + 1 }), "swatch", c))}
      {swatch(TEXT_COLOR, t("Text colour (*)"), "swatch swatch-text")}
    </span>
  );
}

/** Edit View › Paint…: how a colour layer is filled, in every master or just one. */
export function PaintDialog({ glyph, paint, stroke, palette, width, height, masters, onLoadMaster, onCancel, onSave }: Props) {
  const [draft, setDraft] = useState<Paint>(paint);
  // A width of 0 means no stroke; the other settings wait for a width.
  const noStroke: ColorStroke = { color: 0, alpha: 1, width: 0, align: "center" };
  const [line, setLine] = useState<ColorStroke>(stroke ?? noStroke);
  const [pal, setPal] = useState<string[]>(palette);
  const [scope, setScope] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  async function pickScope(next: string) {
    setScope(next);
    setError(null);
    if (next === "all") {
      setDraft(paint);
      setLine(stroke ?? noStroke);
      setPal(palette);
      return;
    }
    try {
      const r = await onLoadMaster(next);
      setDraft(r.paint);
      setLine(r.stroke ?? noStroke);
      setPal(r.palette);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const firstColor = draft.type === "solid" ? draft.color : draft.stops[0]?.color ?? 0;
  const defaultStops = (): ColorStop[] => [
    { offset: 0, color: firstColor, alpha: 1 },
    { offset: 1, color: firstColor === TEXT_COLOR ? 0 : (firstColor + 1) % Math.max(pal.length, 1), alpha: 1 },
  ];
  const setType = (type: Paint["type"]) => {
    if (type === draft.type) return;
    const stops = draft.type === "solid" ? defaultStops() : draft.stops;
    if (type === "solid") setDraft({ type, color: firstColor, alpha: 1 });
    else if (type === "linear") setDraft({ type, start: [0, 0], end: [Math.round(width), 0], stops });
    else setDraft({ type, center: [Math.round(width / 2), Math.round(height / 2)], radius: Math.round(Math.max(width, height) / 2), stops });
  };
  const setStop = (i: number, patch: Partial<ColorStop>) => {
    if (draft.type === "solid") return;
    setDraft({ ...draft, stops: draft.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) } as Paint);
  };
  const point = (label: string, value: [number, number], set: (v: [number, number]) => void) => (
    <span className="paint-point">
      <span className="k-caption muted">{label}</span>
      <input className="metric-input" inputMode="decimal" aria-label={`${label} x`} value={value[0]} onChange={(e) => set([num(e.target.value), value[1]])} />
      <input className="metric-input" inputMode="decimal" aria-label={`${label} y`} value={value[1]} onChange={(e) => set([value[0], num(e.target.value)])} />
    </span>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const coords = draft.type === "linear" ? [...draft.start, ...draft.end]
      : draft.type === "radial" ? [...draft.center, draft.radius] : [];
    if (coords.some((v) => !Number.isFinite(v))) return setError(t("Points must be numbers."));
    if (!Number.isFinite(line.width) || line.width < 0) return setError(t("The stroke width must be a number of 0 or more."));
    setBusy(true);
    try {
      await onSave(draft, line.width > 0 ? line : null, scope);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="scrim" role="presentation">
      <form className="dialog paint-dialog" role="dialog" aria-modal="true" aria-labelledby="paint-title" onSubmit={submit}>
        <header className="dialog-header">
          <h2 id="paint-title" className="k-subtitle">{t("Colour layer paint")} · <bdi>{glyph}</bdi></h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          {masters.length > 1 && (
            <div className="field">
              <span className="k-label">{t("Master")}</span>
              <select className="text-input" value={scope} aria-label={t("Master")} onChange={(e) => pickScope(e.target.value)}>
                <option value="all">{t("All masters")}</option>
                {masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          )}
          <div className="segmented" role="radiogroup" aria-label={t("Fill")}>
            {(["solid", "linear", "radial"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={draft.type === k} className={`segment${draft.type === k ? " is-selected" : ""}`} onClick={() => setType(k)}>
                {{ solid: t("Solid colour"), linear: t("Linear gradient"), radial: t("Radial gradient") }[k]}
              </button>
            ))}
          </div>
          {draft.type === "solid" ? (
            <div className="field">
              <span className="k-label">{t("Colour")}</span>
              <Swatches palette={pal} value={draft.color} label={t("Colour")} onPick={(i) => setDraft({ ...draft, color: i })} />
              <label className="paint-alpha"><span className="k-caption muted">{t("Opacity (%)")}</span>
                <input className="metric-input" inputMode="decimal" value={Math.round(draft.alpha * 100)} onChange={(e) => setDraft({ ...draft, alpha: Math.min(1, Math.max(0, num(e.target.value) / 100 || 0)) })} />
              </label>
            </div>
          ) : (
            <>
              <div className="field">
                <span className="k-label">{t("Points (font units)")}</span>
                <span className="row">
                  {draft.type === "linear" ? (
                    <>
                      {point(t("Start"), draft.start, (v) => setDraft({ ...draft, start: v }))}
                      {point(t("End"), draft.end, (v) => setDraft({ ...draft, end: v }))}
                    </>
                  ) : (
                    <>
                      {point(t("Centre"), draft.center, (v) => setDraft({ ...draft, center: v }))}
                      <span className="paint-point">
                        <span className="k-caption muted">{t("Radius")}</span>
                        <input className="metric-input" inputMode="decimal" aria-label={t("Radius")} value={draft.radius} onChange={(e) => setDraft({ ...draft, radius: num(e.target.value) })} />
                      </span>
                    </>
                  )}
                </span>
              </div>
              <div className="field">
                <span className="k-label">{t("Colour stops")}</span>
                {draft.stops.map((s, i) => (
                  <span key={i} className="row paint-stop">
                    <Swatches palette={pal} value={s.color} label={t("Stop {n} colour", { n: i + 1 })} onPick={(c) => setStop(i, { color: c })} />
                    <label><span className="k-caption muted">{t("Position (%)")}</span>
                      <input className="metric-input" inputMode="decimal" value={Math.round(s.offset * 100)} onChange={(e) => setStop(i, { offset: Math.min(1, Math.max(0, num(e.target.value) / 100 || 0)) })} />
                    </label>
                    <label><span className="k-caption muted">{t("Opacity (%)")}</span>
                      <input className="metric-input" inputMode="decimal" value={Math.round(s.alpha * 100)} onChange={(e) => setStop(i, { alpha: Math.min(1, Math.max(0, num(e.target.value) / 100 || 0)) })} />
                    </label>
                    <button type="button" className="icon-btn" aria-label={t("Remove stop {n}", { n: i + 1 })} disabled={draft.stops.length <= 2}
                      onClick={() => setDraft({ ...draft, stops: draft.stops.filter((_, j) => j !== i) } as Paint)}><CloseIcon size={14} /></button>
                  </span>
                ))}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDraft({ ...draft, stops: [...draft.stops, { offset: 1, color: firstColor, alpha: 1 }] } as Paint)}>
                  <AddIcon size={14} /> {t("Add stop")}
                </button>
              </div>
            </>
          )}
          <div className="field">
            <span className="k-label">{t("Stroke")}</span>
            <span className="row paint-stop">
              <label><span className="k-caption muted">{t("Width")}</span>
                <input className="metric-input" inputMode="decimal" value={line.width} onChange={(e) => setLine({ ...line, width: num(e.target.value) })} />
              </label>
              {line.width > 0 && (
                <label className="paint-alpha"><span className="k-caption muted">{t("Opacity (%)")}</span>
                  <input className="metric-input" inputMode="decimal" value={Math.round(line.alpha * 100)} onChange={(e) => setLine({ ...line, alpha: Math.min(1, Math.max(0, num(e.target.value) / 100 || 0)) })} />
                </label>
              )}
            </span>
            {line.width > 0 ? (
              <>
                <Swatches palette={pal} value={line.color} label={t("Stroke colour")} onPick={(color) => setLine({ ...line, color })} />
                <fieldset className="segmented" aria-label={t("Stroke position")}>
                  {(["left", "center", "right"] as const).map((k) => (
                    <label key={k} className={`segment segment-radio${line.align === k ? " is-selected" : ""}`}>
                      <input type="radio" name="stroke-align" checked={line.align === k} onChange={() => setLine({ ...line, align: k })} />
                      {{ left: t("Left (inside)"), center: t("Centred"), right: t("Right (outside)") }[k]}
                    </label>
                  ))}
                </fieldset>
              </>
            ) : (
              <span className="k-caption muted">{scope !== "all" && stroke
                ? t("A width of 0 removes the stroke from every master, not only this one.")
                : t("Type a width to draw a line along the paths. For a line only, set the fill's opacity to 0.")}</span>
            )}
          </div>
          <p className="k-caption muted">{scope === "all"
            ? t("The paint applies to this colour layer in every master. Colours come from the palette in Font settings.")
            : t("The paint applies to this colour layer in {master} only. The other masters keep their own colour.", { master: masters.find((m) => m.id === scope)?.name ?? "" })}</p>
          {error && <p className="notice notice-danger k-label">{error}</p>}
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{t("Save")}</button>
        </footer>
      </form>
    </div>
  );
}
