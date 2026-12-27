// "Small sizes": hints, pixels, bitmaps and SVG in one view of the new layout
// (SMO-538), with the letter at a few real sizes beside it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { backend, type PixelPreview, type TtHint } from "../../lib/backend";
import type { makeHints } from "../../lib/ttHints";
import { hintName } from "../../lib/ttHintNames";
import { t, tn, translateMessage } from "../../lib/i18n";
import { ContextMenu } from "../ContextMenu";

export type HintMode = "auto" | "hand" | "off";
export type HintKind = Parameters<typeof makeHints>[0] | "delta";

interface Props {
  glyph: string;
  locked: boolean;
  mode: HintMode;
  onMode: (mode: HintMode) => void;
  onDone: () => void;
  /** Takes the hand hints away, so the export hints the glyph itself. */
  onRemoveHints?: () => void;
  /** The hint tool's controls; absent while it is not the tool in use. */
  hand: ReactNode;
  /** The other tools for small sizes, each in its own fold. */
  children: ReactNode;
}

export function TechPanel({ glyph, locked, mode, onMode, onDone, onRemoveHints, hand, children }: Props) {
  const modes: [HintMode, string, string][] = [
    ["auto", t("Automatic"), t("The export hints this glyph for you.")],
    ["hand", t("By hand"), t("Pick points on the letter, then add a hint.")],
    ["off", t("Off"), t("This glyph is never autohinted.")],
  ];
  return (
    <>
      <header className="inspector-head tech-head">
        <h2 className="k-title">{t("Small sizes")}</h2>
        <button type="button" className="btn btn-primary btn-sm" onClick={onDone}>{t("Done")}</button>
        <span className="k-caption muted">{t("font tech for {glyph}", { glyph })}</span>
      </header>
      <section className="inspector-section tech-section" aria-label={t("Hints")}>
        <h3 className="inspector-title">{t("Hints")}</h3>
        <div className="segmented" role="group" aria-label={t("Hints")}>
          {modes.map(([id, label]) => (
            <button key={id} type="button" className={`segment${mode === id ? " is-selected" : ""}`} aria-pressed={mode === id} disabled={locked} onClick={() => onMode(id)}>{label}</button>
          ))}
        </div>
        <p className="k-caption muted">{modes.find(([id]) => id === mode)![2]}</p>
        {hand}
        {!hand && onRemoveHints && <>
          <p className="k-caption">{t("Hand hints are used for this glyph. Remove them to hint it automatically.")}</p>
          <div className="tech-buttons"><button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={onRemoveHints}>{t("Remove hints")}</button></div>
        </>}
      </section>
      {children}
    </>
  );
}

interface HandProps {
  hints: TtHint[];
  selected: number | null;
  onSelect: (index: number) => void;
  picked: number;
  can: (kind: HintKind) => boolean;
  onAdd: (kind: HintKind) => void;
  horizontal: boolean;
  onAxis: (axis: "x" | "y") => void;
}

/** The hints made by hand, and the buttons that add one from the picked points. */
export function HandHints({ hints, selected, onSelect, picked, can, onAdd, horizontal, onAxis }: HandProps) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const more: [HintKind, string][] = [["align", t("Shift (F)")], ["interpolate", t("Interpolate (G)")], ["diagonal", t("Diagonal")], ["delta", t("Delta (E)")]];
  return (
    <>
      <div className="segmented tt-axis" role="group" aria-label={t("Hint direction")}>
        <button type="button" aria-pressed={horizontal} className={`segment${horizontal ? " is-selected" : ""}`} title={t("Hints that move nodes up and down")} onClick={() => onAxis("y")}>Y</button>
        <button type="button" aria-pressed={!horizontal} className={`segment${!horizontal ? " is-selected" : ""}`} title={t("Hints that move nodes sideways")} onClick={() => onAxis("x")}>X</button>
      </div>
      {hints.map((h, i) => (!!h.horizontal === horizontal ? (
        <button key={i} type="button" className={`picture-layer${selected === i ? " is-selected" : ""}`} aria-pressed={selected === i} onClick={() => onSelect(i)}>
          <span>{hintName(h)}</span>
        </button>
      ) : null))}
      <div className="tech-buttons">
        <button type="button" className="btn btn-secondary btn-sm" title={t("Keeps the distance between two nodes even (nodes in pairs)")} disabled={!can("stem")} onClick={() => onAdd("stem")}>{t("+ Stem")}</button>
        <button type="button" className="btn btn-secondary btn-sm" title={t("Snaps each node to the pixel grid or its zone")} disabled={!can("anchor")} onClick={() => onAdd("anchor")}>{t("+ Snap")}</button>
        <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); }}>{t("+ More")} ▾</button>
      </div>
      <p className="k-caption muted">{tn(picked, "1 node picked", "{n} nodes picked")}</p>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("+ More")} onClose={() => setMenu(null)}
        items={more.map(([kind, label]) => ({ label, onSelect: can(kind) ? () => onAdd(kind) : undefined }))} />}
    </>
  );
}

const SIZES = [12, 16, 24, 48];

/** One line of the preview at its real size on screen, hinted as an export hints it. */
function Line({ glyphs, ppem }: { glyphs: PixelPreview["sizes"][number]["glyphs"]; ppem: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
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
  }, [glyphs, ppem]);
  return <canvas ref={ref} />;
}

export function TechSamples({ unicode, master, version }: { unicode: string | null; master: string; version: number }) {
  const char = unicode ? String.fromCodePoint(parseInt(unicode, 16)) : "";
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? char;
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
      <input className="metric-input text-field" aria-label={t("Preview text")} placeholder={t("Type some text to preview.")} value={text} onChange={(e) => setTyped(e.target.value)} />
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
