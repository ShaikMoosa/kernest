// "Small sizes": hints, pixels, bitmaps and SVG in one view
// (SMO-538), with the letter at a few real sizes beside it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { backend, type PixelPreview, type TtIntent } from "../../lib/backend";
import { DELTA_SHIFTS, type makeHints } from "../../lib/ttHints";
import { t, translateMessage } from "../../lib/i18n";
import { ContextMenu } from "../ContextMenu";

export type HintMode = "auto" | "hand" | "off";
export type HintKind = Parameters<typeof makeHints>[0] | "delta";

interface Props {
  glyph: string;
  locked: boolean;
  /** The "Changes go to" row, as every view of the panel has it. */
  changes: ReactNode;
  mode: HintMode;
  onMode: (mode: HintMode) => void;
  onDone: () => void;
  /** The hint tool's rows and buttons; absent while it is not the tool in use. */
  hand: ReactNode;
  /** The preview size, and the shift made at it alone. */
  size: { text: string; onText: (text: string) => void };
  shift: { value: number; disabled: boolean; onShift: (value: number) => void };
  intent: TtIntent;
  onIntent: (intent: TtIntent) => void;
  compare: boolean;
  onCompare: () => void;
  onBitmapSize: () => void;
  pixelTool: boolean;
  onPixelTool: () => void;
  onPng: () => void;
  onSvg: () => void;
  /** What follows the drawn sections: Curve compatibility and "More". */
  children: ReactNode;
}

const shiftLabel = (v: number) => (v > 0 ? `+${v * 8}/8` : v < 0 ? `\u2212${-v * 8}/8` : "0");

export function TechPanel(p: Props) {
  const modes: [HintMode, string, string][] = [
    ["auto", t("Automatic"), t("The export hints this glyph for you.")],
    ["hand", t("By hand"), t("For Windows screens: TrueType. For OTF: PostScript stems and ghosts.")],
    ["off", t("Off"), t("This glyph is never autohinted.")],
  ];
  const shifts = [...new Set([...DELTA_SHIFTS, 0, p.shift.value])].sort((a, b) => a - b);
  const button = (label: string, onClick: () => void, pressed?: boolean) => (
    <button type="button" className="btn btn-secondary btn-sm" aria-pressed={pressed} disabled={p.locked} onClick={onClick}>{label}</button>
  );
  return (
    <>
      <header className="inspector-head tech-head">
        <h2 className="k-title">{t("Small sizes")}</h2>
        <span className="k-caption muted">{t("font tech for {glyph}", { glyph: p.glyph })}</span>
        <button type="button" className="btn btn-primary btn-sm" onClick={p.onDone}>{t("Done")}</button>
      </header>
      {p.changes}
      <section className="inspector-section tech-section" aria-label={t("Hints")}>
        <h3 className="inspector-title">{t("Hints")}</h3>
        <fieldset className="segmented tech-modes" aria-label={t("Hints")}>
          {modes.map(([id, label]) => (
            <button key={id} type="button" className={`segment${p.mode === id ? " is-selected" : ""}`} aria-pressed={p.mode === id} disabled={p.locked} onClick={() => p.onMode(id)}>{label}</button>
          ))}
        </fieldset>
        {p.hand}
        <p className="k-caption muted">{modes.find(([id]) => id === p.mode)![2]}</p>
      </section>
      <section className="inspector-section tech-section" aria-label={t("At one size")}>
        <h3 className="inspector-title">{t("At one size")}</h3>
        <div className="tech-pair">
          <label className="info-field" title={t("Shows the glyph hinted at this size, in pixels per em, as a TTF export hints it")}>
            <span className="k-caption muted">{t("Size")}</span>
            <input className="metric-input" inputMode="numeric" aria-label={t("Size")} value={p.size.text} placeholder={t("Off")} onChange={(e) => p.size.onText(e.target.value)} />
          </label>
          <label className="info-field" title={t("Moves the picked points, in pixels, at this size alone")}>
            <span className="k-caption muted">{t("Shift")}</span>
            <select className="metric-input" aria-label={t("Shift")} value={p.shift.value} disabled={p.shift.disabled} onChange={(e) => p.shift.onShift(Number(e.target.value))}>
              {shifts.map((v) => <option key={v} value={v}>{shiftLabel(v)}</option>)}
            </select>
          </label>
        </div>
        <p className="k-caption muted">{t("Fix a single size without changing the letter.")}</p>
      </section>
      <section className="inspector-section tech-section" aria-label={t("Drawing mode")}>
        <h3 className="inspector-title">{t("Drawing mode")}</h3>
        <div className="tech-mode">
          <select className="select" aria-label={t("Drawing mode")} value={p.intent} onChange={(e) => p.onIntent(e.target.value as TtIntent)}>
            <option value="grayscale">{t("Grayscale")}</option>
            <option value="clearType">{"ClearType"}</option>
            <option value="directWrite">{"DirectWrite"}</option>
          </select>
          <button type="button" className="btn btn-secondary btn-sm" aria-pressed={p.compare} title={t("Lays the unhinted outline over the hinted pixels")} onClick={p.onCompare}>{t("Compare")}</button>
        </div>
      </section>
      <section className="inspector-section tech-section" aria-label={t("Pixel letters")}>
        <h3 className="inspector-title">{t("Pixel letters")}</h3>
        <div className="tech-buttons">
          {button(t("+ Bitmap size"), p.onBitmapSize)}
          {button(t("+ Pixel tool"), p.onPixelTool, p.pixelTool)}
        </div>
      </section>
      <section className="inspector-section tech-section" aria-label={t("Pictures in the font")}>
        <h3 className="inspector-title">{t("Pictures in the font")}</h3>
        <div className="tech-buttons">
          {button(t("+ PNG"), p.onPng)}
          {button(t("+ SVG"), p.onSvg)}
        </div>
      </section>
      {p.children}
    </>
  );
}

interface HandProps {
  /** Every hint made by hand, as the panel names it. */
  rows: { label: string; value: number | null }[];
  selected: number | null;
  onSelect: (index: number) => void;
  can: (kind: HintKind) => boolean;
  onAdd: (kind: HintKind) => void;
  horizontal: boolean;
  onAxis: (axis: "x" | "y") => void;
}

/** The hints made by hand, and the buttons that add one from the picked points. */
export function HandHints({ rows, selected, onSelect, can, onAdd, horizontal, onAxis }: HandProps) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const more: [HintKind, string][] = [["align", t("Shift (F)")], ["interpolate", t("Interpolate (G)")], ["diagonal", t("Diagonal")], ["delta", t("Delta (E)")]];
  const axis = (on: boolean, label: string) => (on ? `✓ ${label}` : label);
  return (
    <>
      {rows.length > 0 && (
        <ul className="tech-hints">
          {rows.map((row, i) => (
            <li key={i}>
              <button type="button" className="list-item" aria-pressed={selected === i} onClick={() => onSelect(i)}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 19L19 5M10 5h9v9M14 19H5v-9" /></svg>
                <span>{row.label}</span>
                {row.value !== null && <bdi className="k-caption muted">{row.value}</bdi>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="tech-buttons">
        <button type="button" className="btn btn-secondary btn-sm" title={t("Keeps the distance between two points even (points in pairs)")} disabled={!can("stem")} onClick={() => onAdd("stem")}>{t("+ Stem")}</button>
        <button type="button" className="btn btn-secondary btn-sm" title={t("Snaps each point to the pixel grid or its zone")} disabled={!can("anchor")} onClick={() => onAdd("anchor")}>{t("+ Snap")}</button>
        <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); }}>{t("+ More")} ▾</button>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("+ More")} onClose={() => setMenu(null)}
        items={[
          ...more.map(([kind, label]) => ({ label, onSelect: can(kind) ? () => onAdd(kind) : undefined })),
          { label: axis(horizontal, t("Up and down hints (Y)")), onSelect: () => onAxis("y") },
          { label: axis(!horizontal, t("Sideways hints (X)")), onSelect: () => onAxis("x") },
        ]} />}
    </>
  );
}

const SIZES = [12, 16, 24, 48];

/** One line of the preview at its real size on screen, hinted as an export hints it. */
function Line({ glyphs, ppem }: { glyphs: PixelPreview["sizes"][number]["glyphs"]; ppem: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // The letters are painted in the text colour, so a change of theme repaints them.
  const [repaint, setRepaint] = useState(0);
  useEffect(() => {
    const again = () => setRepaint((n) => n + 1);
    const chosen = new MutationObserver(again);
    chosen.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    const windows = window.matchMedia("(prefers-color-scheme: dark)");
    windows.addEventListener("change", again);
    return () => { chosen.disconnect(); windows.removeEventListener("change", again); };
  }, []);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const width = Math.max(1, Math.ceil(glyphs.reduce((sum, g) => sum + g.advance, 0)));
    const height = Math.ceil(ppem * 1.3);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(ratio, ratio);
    ctx.translate(0, Math.round(ppem));
    ctx.fillStyle = getComputedStyle(canvas).color;
    for (const g of glyphs) {
      ctx.fill(new Path2D(g.hinted));
      ctx.translate(g.advance, 0);
    }
  }, [glyphs, ppem, repaint]);
  return <canvas ref={ref} />;
}

export function TechSamples({ text, master, version }: { text: string; master: string; version: number }) {
  const [view, setView] = useState<PixelPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    // After a pause, so that editing doesn't recompile at every step.
    const wait = setTimeout(() => {
      if (!text.trim()) { setView(null); return; }
      backend.pixelPreview(text, master, undefined, SIZES).then(
        (v) => { if (live) { setView(v); setError(v.problem || null); } },
        (e) => { if (live) { setView(null); setError(e instanceof Error ? e.message : String(e)); } },
      );
    }, 300);
    return () => { live = false; clearTimeout(wait); };
  }, [text, master, version]);
  return (
    <div className="tech-samples">
      {error && <p className="notice notice-warning k-caption">{translateMessage(error)}</p>}
      {view?.sizes.map((s) => (
        <div key={s.ppem} className="tech-sample">
          <span className="k-caption muted">{t("{n} px", { n: s.ppem })}</span>
          <bdi dir="ltr"><Line glyphs={s.glyphs} ppem={s.ppem} /></bdi>
        </div>
      ))}
    </div>
  );
}
