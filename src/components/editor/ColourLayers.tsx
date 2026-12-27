import { useRef } from "react";
import { ColorGlyph } from "../ColorGlyph";
import { AddIcon } from "../Icons";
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
  /** Puts one colour layer where another is in the stack. */
  onDrag: (key: string, onto: string) => void;
}

/** The new layout's colour layers, top of the stack first, with a picture of each (SMO-538). */
export function ColourLayers({ layer, current, hidden, locked, onHide, onPick, onAdd, onDrag }: Props) {
  const dragged = useRef<string | null>(null);
  const stack = layer.colorLayers ?? [];
  if (!stack.length) return null;
  const { ascender, descender } = layer.metrics;
  return (
    <section className="left-section colour-layers" aria-label={t("Colour layers")}>
      <div className="left-head"><span className="k-body-strong">{t("Colour")}</span><span className="k-caption muted">{t("drag to reorder")}</span></div>
      <ul>
        {[...stack].reverse().map((l) => {
          const n = stack.indexOf(l) + 1;
          const name = t("Colour {n}", { n });
          return (
            <li key={l.key} className={l.key === current ? "is-selected" : undefined}>
              <button type="button" className="colour-layer" aria-pressed={l.key === current} draggable={!locked}
                onDragStart={(e) => { dragged.current = l.key; e.dataTransfer.setData("text/plain", l.key); }}
                onDragEnd={() => { dragged.current = null; }}
                onDragOver={(e) => { if (dragged.current) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); if (dragged.current && dragged.current !== l.key) onDrag(dragged.current, l.key); dragged.current = null; }}
                onClick={() => onPick(l.key)}>
                <svg width="28" height="28" viewBox={`0 ${-ascender} ${Math.max(layer.width, 1)} ${ascender - descender}`} aria-hidden="true">
                  <ColorGlyph layers={[l]} palette={layer.palette ?? []} />
                </svg>
                <span>{name}</span>
              </button>
              <button type="button" className="icon-btn" aria-pressed={!hidden.has(l.key)} aria-label={t("Show {name} over the canvas", { name })} title={t("Show {name} over the canvas", { name })} onClick={() => onHide(l.key)}>{hidden.has(l.key) ? "○" : "◉"}</button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-secondary btn-sm" disabled={locked} onClick={onAdd}><AddIcon size={14} /> {t("Colour layer")}</button>
      <p className="k-caption muted">{t("Apps without colour support show the one-colour version.")}</p>
    </section>
  );
}
