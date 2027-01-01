import { useState, type ReactNode } from "react";
import { backend, type DocStatus, type LayerInfo, type LayerView } from "../../lib/backend";
import { type SmartDialogMode } from "../SmartDialog";
import { AddIcon } from "../Icons";
import { t, tn } from "../../lib/i18n";
import { poleName } from "../../lib/poleName";
import { focusFirstItem } from "../editor/shared";

interface Props {
  /** The shapes of the layer being drawn, which sit under its row. */
  shapes: ReactNode;
  /** While a colour layer is drawn: the one-colour version's shapes. */
  masterShapes?: ReactNode;
  /** The colour layers' list, under the Colour row. */
  colour?: (actions: ReactNode) => ReactNode;
  colourCount: number;
  /** The rows for the picture and the background. */
  children?: ReactNode;
  orderAll: boolean;
  setOrderAll: React.Dispatch<React.SetStateAction<boolean>>;
  addLayerButton: React.RefObject<HTMLButtonElement | null>;
  addingLayer: boolean;
  setAddingLayer: React.Dispatch<React.SetStateAction<boolean>>;
  addBackup: () => Promise<void>;
  simple: boolean;
  layerList: LayerInfo[];
  openLayerDialog: (kind: "brace" | "bracket", editing: boolean) => Promise<void>;
  addColorLayer: () => Promise<void>;
  glyph: string;
  setSmartDialog: React.Dispatch<React.SetStateAction<SmartDialogMode | null>>;
  layer: LayerView;
  master: string;
  onlyMaster: boolean;
  hideBackups: boolean;
  masterId: string;
  markedLayers: ReadonlySet<string>;
  seen: ReadonlySet<string>;
  setSeen: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  draggedLayer: React.RefObject<string | null>;
  onCommitted: (status: DocStatus) => void;
  setLayersVersion: React.Dispatch<React.SetStateAction<number>>;
  onError: (e: unknown) => void;
  setMarkedLayers: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  onPickLayer: ((key: string) => void) | undefined;
  setOnlyMaster: React.Dispatch<React.SetStateAction<boolean>>;
  setHideBackups: React.Dispatch<React.SetStateAction<boolean>>;
  currentLayer: LayerInfo | undefined;
  useBackup: () => Promise<void>;
  setPainting: React.Dispatch<React.SetStateAction<boolean>>;
  moveColorLayer: (up: boolean) => Promise<void>;
  removeCurrentLayer: () => Promise<void>;
}

const ICONS = {
  layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
  colour: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z",
};
const icon = (d: string) => <svg className="tree-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export function LayersPanel({
  shapes,
  masterShapes,
  colour,
  colourCount,
  children,
  orderAll,
  setOrderAll,
  addLayerButton,
  addingLayer,
  setAddingLayer,
  addBackup,
  simple,
  layerList,
  openLayerDialog,
  addColorLayer,
  glyph,
  setSmartDialog,
  layer,
  master,
  onlyMaster,
  hideBackups,
  masterId,
  markedLayers,
  seen,
  setSeen,
  draggedLayer,
  onCommitted,
  setLayersVersion,
  onError,
  setMarkedLayers,
  onPickLayer,
  setOnlyMaster,
  setHideBackups,
  currentLayer,
  useBackup,
  setPainting,
  moveColorLayer,
  removeCurrentLayer,
}: Props) {
  const onColour = currentLayer?.kind === "color";
  // The Colour row opens its layers, and stays open while one is being drawn.
  const [colourOpened, setColourOpened] = useState(false);
  const colourOpen = colourOpened || onColour;
  /** What goes with the picked row, under it. */
  const actions = currentLayer && currentLayer.kind !== "master" && currentLayer.kind !== "color" && (
    <div className="tree-sub">
      {currentLayer.kind === "backup" && (
        <label className="info-field">
          <span className="k-caption muted">{t("Backup name")}</span>
          <input key={currentLayer.key + currentLayer.label} className="metric-input anchor-name-input" defaultValue={currentLayer.label}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={async (e) => {
              const name = e.target.value.trim();
              if (!name || name === currentLayer.label) { e.target.value = currentLayer.label; return; }
              try {
                onCommitted(await backend.renameBackupLayer(glyph, currentLayer.key, name));
                setLayersVersion((n) => n + 1);
              } catch (err) {
                onError(err);
              }
            }} />
        </label>
      )}
      <div className="layer-actions">
        {(currentLayer.kind === "brace" || currentLayer.kind === "bracket") && (
          <button className="btn btn-secondary btn-sm" onClick={() => openLayerDialog(currentLayer.kind as "brace" | "bracket", true)}>{currentLayer.kind === "brace" ? t("Move…") : t("Ranges…")}</button>
        )}
        {currentLayer.kind === "backup" && (
          <button className="btn btn-secondary btn-sm" onClick={useBackup} title={t("Make this the master's drawing; the current master drawing is kept as this backup")}>{t("Use as master")}</button>
        )}
        <button className="btn btn-secondary btn-sm" onClick={removeCurrentLayer} title={currentLayer.kind === "bracket" ? t("Removes this alternate from every master") : currentLayer.kind === "smart" ? t("Removes this pole") : currentLayer.kind === "backup" ? t("Removes this backup") : t("Removes this intermediate layer")}>{t("Remove")}</button>
      </div>
    </div>
  );
  const colourActions = onColour && (
          <div className="layer-actions">
            <button className="btn btn-secondary btn-sm" onClick={() => setPainting(true)} title={t("Choose this layer's colour or gradient")}>{t("Paint…")}</button>
            <button className="btn btn-secondary btn-sm" onClick={() => moveColorLayer(false)} title={t("Move this colour layer down (drawn earlier)")} aria-label={t("Move down")}>↓</button>
            <button className="btn btn-secondary btn-sm" onClick={() => moveColorLayer(true)} title={t("Move this colour layer up (drawn later, on top)")} aria-label={t("Move up")}>↑</button>
            <button className="btn btn-secondary btn-sm" onClick={removeCurrentLayer} title={t("Removes this colour layer from every master")}>{t("Remove")}</button>
          </div>
  );
  const listed = layerList
    .filter((l) => !onlyMaster || (l.kind === "master" ? l.key === master : l.kind === "brace" || l.masterId === master))
    .filter((l) => l.kind !== "color")
    .filter((l) => !hideBackups || l.kind !== "backup" || l.key === masterId);
  const row = (l: LayerInfo) => {
    const current = l.key === masterId;
    // Another master's layers are listed (and can be drawn over) but open from there.
    const elsewhere = l.kind !== "master" && l.kind !== "brace" && l.masterId !== master;
    const switchable = (l.kind !== "master" || l.key === master) && !elsewhere;
    const name = l.kind === "smart" ? poleName(l.label) : l.label;
    const oneColour = onColour && l.key === master;
    return (
      <li key={l.key} className={`layer-item${markedLayers.has(l.key) ? " is-marked" : ""}`}>
        <button type="button" draggable={l.kind !== "master"}
          onDragStart={(e) => { draggedLayer.current = l.key; e.dataTransfer.setData("text/plain", l.key); }}
          onDragOver={(e) => { if (draggedLayer.current) e.preventDefault(); }}
          onDrop={(e) => {
            e.preventDefault();
            const from = layerList.find((x) => x.key === draggedLayer.current);
            draggedLayer.current = null;
            if (!from || from.key === l.key) return;
            // A backup dropped on its master's row becomes the master's drawing.
            const task = l.kind === "master" && from.kind === "backup" && l.key === from.masterId
              ? backend.useBackupLayer(glyph, from.key)
              : backend.reorderLayer(glyph, from.key, l.key);
            task.then((status) => { onCommitted(status); setLayersVersion((n) => n + 1); }, onError);
          }} aria-pressed={current} disabled={!switchable} className={`layer-row${current ? " is-selected" : ""}`}
          title={switchable ? undefined : t("Switch masters with the Master list at the top of the window")}
          onClick={(e) => {
            if (e.ctrlKey) { setMarkedLayers((old) => { const next = new Set(old); if (!next.delete(l.key)) next.add(l.key); return next; }); return; }
            setMarkedLayers(new Set());
            onPickLayer?.(l.key);
          }}>
          {icon(ICONS.layers)}
          {l.labelColor && <span className="color-swatch" style={{ background: `rgb(${l.labelColor[0]} ${l.labelColor[1]} ${l.labelColor[2]} / ${(l.labelColor[3] / 255).toFixed(3)})` }} title={t("Layer colour")}><span className="sr-only">{t("Layer colour")}</span></span>}
          <span className="layer-name">{l.kind === "brace" ? `{${l.label}}` : l.kind === "backup" ? t("Backup") : name}</span>
          {elsewhere && <span className="k-caption muted">{l.masterName}</span>}
          <span className="k-caption muted tree-note">{oneColour ? t("one-colour version") : l.kind === "master" ? t("master") : l.kind === "brace" ? t("intermediate") : l.kind === "bracket" ? t("alternate") : l.kind === "smart" ? t("smart pole") : l.label}</span>
        </button>
        {!current && (
          <button type="button" className={`layer-eye${seen.has(l.key) ? " is-on" : ""}`} aria-pressed={seen.has(l.key)} aria-label={t("Show {name} over the canvas", { name })} title={t("Show {name} over the canvas", { name })}
            onClick={() => setSeen((old) => {
              const next = new Set(old);
              const keys = markedLayers.has(l.key) ? [...markedLayers] : [l.key];
              const on = !old.has(l.key);
              for (const k of keys) if (on) next.add(k); else next.delete(k);
              return next;
            })}>{seen.has(l.key) ? "◉" : "○"}</button>
        )}
        {current && actions}
        {current && shapes}
        {oneColour && masterShapes}
      </li>
    );
  };
  const colourRows = colourCount > 0 && (
    <li className="layer-item">
      <button type="button" className="layer-row" aria-expanded={colourOpen} onClick={() => setColourOpened(!colourOpen)}>
        {icon(ICONS.colour)}
        <span className="layer-name">{t("Colour")}</span>
        <span className="k-caption muted tree-note">{colourOpen ? t("drag to reorder") : tn(colourCount, "{n} layer", "{n} layers")}</span>
      </button>
      {colourOpen && <div className="tree-colour">{colour?.(colourActions)}</div>}
    </li>
  );
  const masters = listed.filter((l) => l.kind === "master");
  return (
    <section className="left-section layers-panel" aria-label={t("Layers")}>
      <div className="left-head">
        <h3 className="tree-title"><bdi>{glyph}</bdi></h3>
        <button type="button" ref={addLayerButton} className="icon-btn" aria-haspopup="menu" aria-expanded={addingLayer} aria-label={t("New layer")} title={t("New layer")} onClick={() => setAddingLayer((o) => !o)}><AddIcon size={14} /></button>
        {addingLayer && <>
          <span className="tool-menu-scrim" onPointerDown={() => setAddingLayer(false)} />
          <div className="ctx-menu layer-menu" role="menu" tabIndex={-1} ref={focusFirstItem} aria-label={t("New layer")}
            onClick={() => setAddingLayer(false)}
            onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setAddingLayer(false); addLayerButton.current?.focus(); } }}>
            <button type="button" role="menuitem" onClick={addBackup} title={t("Save a copy of this master's drawing as a backup layer. Backups aren't exported.")}>{t("+ Backup")}</button>
            {(!simple || layerList.some((l) => l.kind === "brace")) && <button type="button" role="menuitem" onClick={() => openLayerDialog("brace", false)} title={t("Add an intermediate (brace) layer")}>{t("+ Intermediate")}</button>}
            {(!simple || layerList.some((l) => l.kind === "bracket")) && <button type="button" role="menuitem" onClick={() => openLayerDialog("bracket", false)} title={t("Add an alternate design (bracket layers)")}>{t("+ Alternate")}</button>}
            {(!simple || layerList.some((l) => l.kind === "color")) && <button type="button" role="menuitem" onClick={addColorLayer} title={t("Add a colour layer (colour fonts): a drawing filled with a palette colour or gradient")}>{t("+ Colour")}</button>}
            {(!simple || /^_(smart|part)\./.test(glyph) || layerList.some((l) => l.kind === "smart")) && <button type="button" role="menuitem" onClick={() => setSmartDialog({ kind: "axes", axes: layer?.smartAxes ?? [], poles: layerList.filter((l) => l.kind === "smart" && l.masterId === master).map((l) => ({ key: l.key, label: l.label, pole: l.pole ?? {} })) })} title={t("Make this a smart glyph: components of it get their own axes")}>{t("Smart…")}</button>}
            {(layer?.smartAxes?.length ?? 0) > 0 && (
              <button type="button" role="menuitem" onClick={() => setSmartDialog({ kind: "pole", axes: layer?.smartAxes ?? [] })} title={t("Add the shape at another position on the smart axes")}>{t("+ Pole")}</button>
            )}
            {layerList.some((l) => l.kind === "backup") && (
              <button type="button" role="menuitemcheckbox" aria-checked={hideBackups} onClick={() => setHideBackups((on) => !on)}>{hideBackups ? "✓ " : ""}{t("Hide backups")}</button>
            )}
          </div>
        </>}
      </div>
      <div className="layers-body">
        <ul className="layer-list" aria-label={t("Layer")}>
          {onColour && colourRows}
          {masters.map(row)}
          {listed.filter((l) => l.kind !== "master" && l.kind !== "backup").map(row)}
          {!onColour && colourRows}
          {children}
          {listed.filter((l) => l.kind === "backup").map(row)}
        </ul>
        {markedLayers.size > 0 && layerList.some((l) => markedLayers.has(l.key) && l.kind === "backup") && (
          <button type="button" className="btn btn-danger btn-sm" onClick={async () => {
            try {
              for (const l of layerList) if (markedLayers.has(l.key) && l.kind === "backup") onCommitted(await backend.removeLayer(glyph, l.key));
              setMarkedLayers(new Set());
              setLayersVersion((n) => n + 1);
            } catch (e) {
              onError(e);
            }
          }}>{t("Remove marked backups")}</button>
        )}
        {colourOpen && <p className="k-caption muted tree-footnote">{t("Apps without colour support show the one-colour version.")}</p>}
        <div className="layer-filters">
          <label className="check-row"><input type="checkbox" checked={onlyMaster} onChange={(e) => setOnlyMaster(e.target.checked)} /><span className="k-body">{t("Only this master")}</span></label>
          <label className="check-row" title={t("Reorder the shapes the same way in every master")}><input type="checkbox" checked={orderAll} onChange={(e) => setOrderAll(e.target.checked)} /><span className="k-body">{t("Reorder in all masters")}</span></label>
        </div>
      </div>
    </section>
  );
}
