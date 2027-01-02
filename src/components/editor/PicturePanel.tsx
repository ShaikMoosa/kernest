// A placed picture (SMO-538): its own panel on the right and a
// bar above it, in place of the Image section's small buttons.
import { useState, type ReactNode } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { type LayerImage, type LayerView } from "../../lib/backend";
import { corners, shownPart } from "../../lib/imageTransform";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";
import { ContextMenu } from "../ContextMenu";
import { Fold } from "./Fold";
import { SelectionBar } from "../ui/SelectionBar";
import type { AnnotSub, View } from "./shared";

export interface PictureActions {
  layer: LayerView;
  image: LayerImage;
  /** The picture's size in its own points; 0 while it can't be read. */
  width: number;
  height: number;
  file: string;
  found: boolean;
  disabled: boolean;
  cropping: boolean;
  /** Saves the picture, or removes it. */
  put: (next: LayerImage | null) => void;
  /** Shows a change without saving it yet. */
  show: (next: LayerImage) => void;
  crop: () => void;
  replace: () => void;
  /** How closely tracing follows the picture, 0 to 100. */
  detail: number;
  setDetail: (detail: number) => void;
  trace: () => void;
  onError: (e: unknown) => void;
}

/** The picture scaled to stand from the baseline to the cap height, mid-width. */
function fitted({ layer, image, width, height }: PictureActions): LayerImage {
  const [cx, cy, cw, ch] = shownPart(image, width, height);
  const scale = layer.metrics.capHeight / ch;
  return { ...image, angle: 0, scaleX: scale, scaleY: scale, x: layer.width / 2 - (cx + cw / 2) * scale, y: -cy * scale };
}

function croppedToGlyph({ layer, image, width, height }: PictureActions): LayerImage | null {
  const { ascender, descender } = layer.metrics;
  const cx = Math.max(0, (0 - image.x) / image.scaleX), cy = Math.max(0, (descender - image.y) / image.scaleY);
  const cw = Math.min(width - cx, layer.width / image.scaleX), ch = Math.min(height - cy, (ascender - descender) / image.scaleY);
  return cw > 0 && ch > 0 ? { ...image, crop: [cx, cy, cw, ch] } : null;
}

/** The actions that are in both the bar's ⋯ menu and the panel. */
function extras(a: PictureActions) {
  const fixed = a.disabled || !!a.image.locked;
  return [
    { label: t("Crop to glyph"), run: fixed || !a.width ? undefined : () => { const next = croppedToGlyph(a); if (next) a.put(next); } },
    { label: t("Reset Crop"), run: fixed || !a.image.crop ? undefined : () => a.put({ ...a.image, crop: null }) },
    { label: t("Replace…"), run: a.disabled ? undefined : a.replace },
    { label: t("Reveal"), run: a.found ? () => { revealItemInDir(a.file).catch(a.onError); } : undefined },
  ];
}

export function PictureBar({ actions: a, view, size }: { actions: PictureActions; view: View; size: { w: number; h: number } }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (!a.width) return null;
  const at = corners(a.image, shownPart(a.image, a.width, a.height));
  const top = view.oy - Math.max(...at.map((p) => p.y)) * view.s;
  const bottom = view.oy - Math.min(...at.map((p) => p.y)) * view.s;
  const centre = view.ox + ((Math.min(...at.map((p) => p.x)) + Math.max(...at.map((p) => p.x))) / 2) * view.s;
  // Above the picture, else below it, and clear of the tool bar at the bottom.
  const above = top - 52;
  const y = Math.max(8, Math.min(above >= 8 ? above : bottom + 14, size.h - 130));
  const x = Math.max(210, Math.min(centre, size.w - 210));
  const fixed = a.disabled || !!a.image.locked;
  return (
    <div className="picture-bar" style={{ top: y, left: x }}>
      <SelectionBar label={t("Picture")} actions={[
        { id: "fit", label: t("Fit to cap height"), disabled: fixed, onSelect: () => a.put(fitted(a)) },
        { id: "crop", label: t("Crop"), pressed: a.cropping, disabled: fixed, onSelect: a.crop },
        { id: "lock", label: t("Lock"), pressed: !!a.image.locked, disabled: a.disabled, onSelect: () => a.put({ ...a.image, locked: !a.image.locked }) },
        { id: "fade", label: t("Fade"), onSelect: (b) => b.closest(".tab-panel")?.querySelector<HTMLInputElement>(".picture-fade")?.focus() },
        { id: "trace", label: t("Trace to outline"), disabled: a.disabled, onSelect: a.trace },
        { id: "remove", label: t("Remove"), separatorBefore: true, disabled: fixed, onSelect: () => a.put(null) },
        { id: "more", label: "⋯", name: t("More actions"), menu: true, onSelect: (b) => { const r = b.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); } },
      ]} />
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("Picture")} onClose={() => setMenu(null)} items={extras(a).map((e) => ({ label: e.label, onSelect: e.run }))} />}
    </div>
  );
}

const NOTES: { id: AnnotSub; label: () => string; text?: () => string }[] = [
  { id: "text", label: () => t("Text note"), text: () => t("Text") },
  { id: "arrow", label: () => t("Arrow") },
  { id: "circle", label: () => t("Circle") },
  { id: "plus", label: () => t("Plus: make thicker"), text: () => "+" },
  { id: "minus", label: () => t("Minus: make thinner"), text: () => "−" },
];

/** The file's name without its folder or ending, which is what the picture is called. */
export const pictureName = (path: string) => path.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "");

export function PicturePanel({ actions: a, onNote, changes, children, more }: { actions: PictureActions; onNote: (kind: AnnotSub) => void;
  /** The "Changes go to" row, as every view of the panel has it. */
  changes: ReactNode;
  children?: ReactNode;
  /** What else goes under "More". */
  more?: ReactNode }) {
  const { image, width, height, layer } = a;
  const fixed = a.disabled || !!image.locked;
  const [draft, setDraft] = useState<number | null>(null);
  const fade = draft ?? image.fade ?? 45;
  const commit = () => {
    if (draft === null) return;
    a.put({ ...image, fade: draft });
    setDraft(null);
  };
  /** Moves the picture so that its box's edge or middle meets the glyph's. */
  const align = (axis: "x" | "y", at: 0 | 0.5 | 1) => {
    const values = corners(image, shownPart(image, width, height)).map((p) => p[axis]);
    const from = Math.min(...values) + (Math.max(...values) - Math.min(...values)) * at;
    const to = (axis === "x" ? layer.width : layer.metrics.capHeight) * at;
    a.put({ ...image, [axis]: image[axis] + to - from });
  };
  const ALIGN: ["x" | "y", 0 | 0.5 | 1, string, string][] = [
    ["x", 0, "⇤", t("Align left")], ["x", 0.5, "↔", t("Center horizontally")], ["x", 1, "⇥", t("Align right")],
    ["y", 1, "⤒", t("Align to cap height")], ["y", 0.5, "↕", t("Center vertically")], ["y", 0, "⤓", t("Align to baseline")],
  ];
  return (
    <>
      <header className="inspector-head is-one-line">
        <h2 className="k-title"><bdi title={a.file}>{pictureName(image.path)}</bdi></h2>
        <span className="k-caption muted">{t("picture")}</span>
      </header>
      {changes}
      <section className="inspector-section picture-section" aria-label={t("Position and size")}>
        <h3 className="inspector-title">{t("Position and size")}</h3>
        {!a.found && <p className="notice notice-warning k-caption">{t("Image not found: {file}", { file: a.file })}</p>}
        <div className="inspector-fields is-shape">
          <MetricField onInvalid={a.onError} label="X" value={image.x} disabled={fixed} onCommit={(v) => a.put({ ...image, x: v })} />
          <MetricField onInvalid={a.onError} label="Y" value={image.y} disabled={fixed} onCommit={(v) => a.put({ ...image, y: v })} />
          <MetricField onInvalid={a.onError} decimals label={t("Turn")} suffix="°" value={image.angle ?? 0} disabled={fixed} onCommit={(v) => a.put({ ...image, angle: v })} />
          <MetricField onInvalid={a.onError} label={t("W")} value={width ? width * image.scaleX : null} disabled={fixed || !width} onCommit={(v) => { if (width) a.put({ ...image, scaleX: v / width }); }} />
          <MetricField onInvalid={a.onError} label={t("H")} value={height ? height * image.scaleY : null} disabled={fixed || !height} onCommit={(v) => { if (height) a.put({ ...image, scaleY: v / height }); }} />
        </div>
        <div className="picture-align">
          {ALIGN.map(([axis, at, mark, label]) => (
            <button key={label} type="button" className="btn btn-secondary btn-sm" title={label} aria-label={label} disabled={fixed || !width} onClick={() => align(axis, at)}>{mark}</button>
          ))}
        </div>
      </section>
      <section className="inspector-section picture-section" aria-label={t("Picture")}>
        <h3 className="inspector-title">{t("Picture")}</h3>
        <label className="effect-field">
          <span className="k-body">{t("Fade")}</span>
          <span className="k-body-strong effect-number">{fade}</span>
          <input className="picture-fade" type="range" min={0} max={95} step={5} value={fade} disabled={a.disabled}
            onChange={(e) => { const next = Number(e.target.value); setDraft(next); a.show({ ...image, fade: next }); }}
            onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
        </label>
        <label className="switch-row" title={t("A locked image can't be moved or changed")}>
          <span className="k-body">{t("Lock in place")}</span>
          <input type="checkbox" role="switch" className="switch" checked={!!image.locked} aria-checked={!!image.locked} disabled={a.disabled} onChange={(e) => a.put({ ...image, locked: e.target.checked })} />
        </label>
      </section>
      <section className="inspector-section picture-section" aria-label={t("Trace")}>
        <h3 className="inspector-title">{t("Trace")}</h3>
        <label className="effect-field">
          <span className="k-body">{t("Detail")}</span>
          <span className="k-body-strong effect-number">{a.detail}</span>
          <input type="range" min={0} max={100} step={5} value={a.detail} disabled={a.disabled}
            onChange={(e) => a.setDetail(Number(e.target.value))} />
        </label>
        <button type="button" className="btn btn-primary btn-sm" disabled={a.disabled || !width} onClick={a.trace}>{t("Trace to outline")}</button>
      </section>
      <section className="inspector-section picture-section" aria-label={t("Note")}>
        <h3 className="inspector-title">{t("Note")}</h3>
        <div className="segmented picture-notes">
          {NOTES.map((n) => (
            <button key={n.id} type="button" className="segment" title={n.label()} aria-label={n.text?.() ?? n.label()} onClick={() => onNote(n.id)}>{n.text?.() ?? n.label()}</button>
          ))}
        </div>
      </section>
      {children}
      <Fold id="pictureMore" title={t("More")} defaultOpen={false}>
        <section className="inspector-section picture-section">
        <div className="picture-actions">
            <button type="button" className="btn btn-secondary btn-sm" disabled={fixed || !width} aria-pressed={a.cropping}
              title={t("Drag the image's corners to crop it; Alt+Ctrl-drag does the same")} onClick={a.crop}>{t("Crop (Alt+Ctrl-drag)")}</button>
            {extras(a).map((e) => <button key={e.label} type="button" className="btn btn-secondary btn-sm" disabled={!e.run} onClick={e.run}>{e.label}</button>)}
            <button type="button" className="btn btn-secondary btn-sm" disabled={fixed} onClick={() => a.put(null)}>{t("Remove")}</button>
          </div>
          <p className="k-caption muted">{t("Click the image to drag its corners; drag just outside a corner to turn it. Shift stretches freely or turns in 15° steps. Transform works on a picked image, without slant.")}</p>
        <p className="k-caption muted">{t("Adds outlines of the picture's dark shapes to this layer. The picture stays; Undo takes the outlines away.")}</p>
        </section>
        {more}
      </Fold>
    </>
  );
}
