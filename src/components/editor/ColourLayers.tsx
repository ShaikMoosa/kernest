import { Fragment, useRef } from "react";
import { ColorGlyph } from "../ColorGlyph";
import { AddIcon } from "../Icons";
import { TEXT_COLOR } from "../ColorGlyph";
import { ShapeName } from "./ShapeName";
import type { LayerView } from "../../lib/backend";
import { t } from "../../lib/i18n";

interface Props {
  layer: LayerView;
  /** The key of the layer being drawn. */
  current: string;
  hidden: ReadonlySet<string>;
  locked: boolean;
  onHide: (key: string) => void;
  onPick: (key: string) => void;
  onAdd: () => void;
  /** What goes under the drawn layer's row: its actions and shapes. */
  shapes?: React.ReactNode;
  onRename: (key: string, name: string) => void;
  /** The layer whose name is being typed. Held above: picking a layer moves this list. */
  renaming: string | null;
  onRenaming: (key: string | null) => void;
  /** Puts one colour layer where another is in the stack. */
  onDrag: (key: string, onto: string) => void;
}

/**
 * Picking another layer moves the list, so the second click of a double-click lands on
 * another row. For that moment, the second click does nothing and still names this one.
 */
function awaitDoubleClick(rename: () => void) {
  const swallow = (e: MouseEvent) => {
    if (e.detail < 2) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.type === "dblclick") rename();
  };
  window.addEventListener("click", swallow, true);
  window.addEventListener("dblclick", swallow, true);
  setTimeout(() => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("dblclick", swallow, true);
  }, 500);
}

/** The colour layers, top of the stack first, with a picture of each (SMO-538). */
export function ColourLayers({ layer, current, hidden, locked, onHide, onPick, onAdd, onRename, renaming, onRenaming, onDrag, shapes }: Props) {
  const dragged = useRef<string | null>(null);
  const stack = layer.colorLayers ?? [];
  if (!stack.length) return null;
  const { ascender, descender } = layer.metrics;
  return (
    <section className="left-section colour-layers" aria-label={t("Colour layers")}>
      <ul>
        {[...stack].reverse().map((l) => {
          const n = stack.indexOf(l) + 1;
          const name = l.name || t("Colour {n}", { n });
          // A white or nearly white layer needs a darker ground to be seen on.
          const pale = l.paint.type === "solid" && l.paint.color !== TEXT_COLOR && /^#[d-f].[d-f].[d-f]/i.test(layer.palette?.[l.paint.color] ?? "");
          return (
            <Fragment key={l.key}>
            <li className={l.key === current ? "is-selected" : undefined}>
              {renaming === l.key ? (
                <ShapeName autoFocus name={l.name} placeholder={t("Colour {n}", { n })} label={t("Layer name")} disabled={locked}
                  onRename={(next) => onRename(l.key, next)} onDone={() => onRenaming(null)} />
              ) : (
              <button type="button" className="colour-layer" aria-pressed={l.key === current} draggable={!locked} title={t("Double-click to rename")}
                onDoubleClick={() => { if (!locked) onRenaming(l.key); }}
                onKeyDown={(e) => { if (e.key === "F2" && !locked) onRenaming(l.key); }}
                onDragStart={(e) => { dragged.current = l.key; e.dataTransfer.setData("text/plain", l.key); }}
                onDragEnd={() => { dragged.current = null; }}
                onDragOver={(e) => { if (dragged.current) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); if (dragged.current && dragged.current !== l.key) onDrag(dragged.current, l.key); dragged.current = null; }}
                onClick={() => { if (l.key !== current && !locked) awaitDoubleClick(() => onRenaming(l.key)); onPick(l.key); }}>
                <svg className={pale ? "is-pale" : undefined} width="28" height="28" viewBox={`0 ${-ascender} ${Math.max(layer.width, 1)} ${ascender - descender}`} aria-hidden="true">
                  <ColorGlyph layers={[l]} palette={layer.palette ?? []} />
                </svg>
                <span><bdi>{name}</bdi></span>
              </button>
              )}
              <button type="button" className="icon-btn" aria-pressed={!hidden.has(l.key)} aria-label={t("Show {name} over the canvas", { name })} title={t("Show {name} over the canvas", { name })} onClick={() => onHide(l.key)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="2.5" />
                  {hidden.has(l.key) && <path d="M4 4l16 16" />}
                </svg>
              </button>
            </li>
            {l.key === current && shapes && <li className="colour-under">{shapes}</li>}
            </Fragment>
          );
        })}
      </ul>
      <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={onAdd}><AddIcon size={14} /> {t("Colour layer")}</button>
    </section>
  );
}
