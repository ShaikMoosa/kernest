import { backend, type LayerView } from "../../lib/backend";
import { type EditPath } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { wholePaths } from "../../lib/eraseNodes";
import { pathNodeKeys } from "../../lib/editTools";
import { Comp } from "../editor/shared";
import { useState } from "react";

/** Puts the keyboard in the rename field as it opens (a stable ref). */
const focusOnOpen = (el: HTMLInputElement | null) => el?.focus();

interface Props {
  shapesOpen: boolean;
  setShapesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  paths: EditPath[];
  comps: Comp[];
  editingBackground: boolean;
  layer: LayerView;
  strokeCall: (run: () => Promise<LayerView>) => Promise<void>;
  glyph: string;
  masterId: string;
  orderAll: boolean;
  strokePath: number | null;
  selection: Set<string>;
  compSel: Set<number>;
  draggedShape: React.RefObject<number | null>;
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>;
  setCompSel: React.Dispatch<React.SetStateAction<Set<number>>>;
  setOrderAll: React.Dispatch<React.SetStateAction<boolean>>;
  strokeTarget: EditPath | undefined;
  /** Given in the new layout: double-click or F2 on a path renames it. */
  onRename?: (path: number, name: string) => void;
  /** Called before the shapes are put in another order. */
  onReorder: () => void;
}

export function ShapesPanel({
  shapesOpen,
  setShapesOpen,
  paths,
  comps,
  editingBackground,
  layer,
  strokeCall,
  glyph,
  masterId,
  orderAll,
  strokePath,
  selection,
  compSel,
  draggedShape,
  setSelection,
  setCompSel,
  setOrderAll,
  strokeTarget,
  onRename,
  onReorder,
}: Props) {
  const [renaming, setRenaming] = useState<number | null>(null);
  return (
    <section className="left-section shapes-panel" aria-label={t("Shapes")}>
      <button type="button" className="transform-head left-toggle" aria-expanded={shapesOpen} onClick={() => setShapesOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Shapes")}
        <span className="k-caption muted">{paths.length + comps.length}</span>
      </button>
      {shapesOpen && (() => {
        const disabled = editingBackground || layer.glyphLocked;
        // The layer's shapes in drawing order: paths and components interleaved as stored.
        const order = layer.shapeOrder ?? [...paths.map((_, i) => ({ kind: "path" as const, index: i })), ...comps.map((_, i) => ({ kind: "component" as const, index: i }))];
        const move = (from: number, to: number) => {
          if (to < 0 || to >= order.length) return;
          const ids = order.map((_, i) => i);
          const [x] = ids.splice(from, 1);
          ids.splice(to, 0, x);
          onReorder();
          strokeCall(() => backend.reorderShapes(glyph, masterId, ids, orderAll));
        };
        return (
          <div className="shapes-body">
            <p className="k-caption muted stroke-note">{t("Top draws first. A mask cuts every shape above it in this list.")}</p>
            <ol className="shape-list">
              {order.map((s, i) => {
                const p = s.kind === "path" ? paths[s.index] : null;
                const label = s.kind === "path" ? p?.name || t("Path {n}", { n: s.index + 1 }) : comps[s.index]?.base ?? "";
                const canRename = !!onRename && !disabled && s.kind === "path";
                return (
                  <li key={i} className={`shape-row${(s.kind === "path" && (strokePath === s.index || wholePaths(paths, selection, 0)?.includes(s.index))) || (s.kind === "component" && compSel.has(s.index)) ? " is-selected" : ""}`}>
                    {renaming === i && canRename ? (
                      <input className="text-input shape-rename" ref={focusOnOpen} defaultValue={p?.name ?? ""} placeholder={label} maxLength={100} aria-label={t("Shape name")}
                        onBlur={(e) => { setRenaming(null); const next = e.currentTarget.value.trim(); if (next !== (p?.name ?? "")) onRename?.(s.index, next); }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") e.currentTarget.value = p?.name ?? "";
                          if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
                        }} />
                    ) : (
                    <button type="button" draggable={!disabled} title={canRename ? t("Double-click or press F2 to rename") : undefined}
                    onDoubleClick={() => { if (canRename) setRenaming(i); }}
                    onKeyDown={(e) => { if (e.key === "F2" && canRename) { e.preventDefault(); e.stopPropagation(); setRenaming(i); } }}
                    onDragStart={(e) => { draggedShape.current = i; e.dataTransfer.setData("text/plain", String(i)); }}
                    onDragOver={(e) => { if (draggedShape.current !== null) e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); const from = draggedShape.current; draggedShape.current = null; if (from !== null && from !== i) move(from, i); }} className="shape-name k-body" onClick={(e) => {
                      // Ctrl adds to the selection on the canvas.
                      if (s.kind === "path") {
                        const keys = pathNodeKeys(paths, s.index);
                        setSelection(e.ctrlKey ? new Set([...selection, ...keys]) : keys);
                        if (!e.ctrlKey) setCompSel(new Set());
                      } else {
                        setCompSel(e.ctrlKey ? new Set([...compSel, s.index]) : new Set([s.index]));
                        if (!e.ctrlKey) setSelection(new Set());
                      }
                    }}><bdi>{label}</bdi></button>
                    )}
                    {p?.mask && <span className="pill pill-group">{t("mask")}</span>}
                    {p?.stroke && <span className="pill pill-group">{t("stroke")}</span>}
                    {p?.locked && <span className="k-caption muted">🔒</span>}
                    <span className="spacer" />
                    <button type="button" className="icon-btn" disabled={disabled || i === 0} aria-label={t("Move up")} title={t("Move up")} onClick={() => move(i, i - 1)}>↑</button>
                    <button type="button" className="icon-btn" disabled={disabled || i === order.length - 1} aria-label={t("Move down")} title={t("Move down")} onClick={() => move(i, i + 1)}>↓</button>
                  </li>
                );
              })}
            </ol>
            <label className="check-row" title={t("Reorder the shapes the same way in every master")}>
              <input type="checkbox" checked={orderAll} onChange={(e) => setOrderAll(e.target.checked)} />
              <span className="k-body">{t("All masters")}</span>
            </label>
            {strokePath !== null && strokeTarget && (
              <label className="check-row" title={t("Subtracts this path from the shapes above it in the list")}>
                <input type="checkbox" checked={!!strokeTarget.mask} disabled={disabled || !strokeTarget.closed}
                  onChange={(e) => strokeCall(() => backend.setPathMask(glyph, masterId, strokePath, e.target.checked))} />
                <span className="k-body">{t("Mask")}</span>
                <span className="k-caption muted">{t("Subtracts this path from the shapes above it in the list")}</span>
              </label>
            )}
          </div>
        );
      })()}
    </section>
  );
}
