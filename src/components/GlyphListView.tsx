import { useEffect, useMemo, useRef, useState } from "react";
import { labelCss, labelName } from "../lib/colorLabels";
import type { GlyphSummary } from "../lib/backend";
import { t } from "../lib/i18n";
import { glyphNameProblem } from "../lib/glyphName";
import { COLUMNS, moveColumn, charText, formatLastChange, gridTemplate, isShown, LIST_GAP, parseNewPrefs, setWidth, sortGlyphs, tableWidth, toggleColumn, visibleColumns, widthOf, type Column, type ColumnKey, type ColumnPrefs } from "../lib/listColumns";

/** A cell edit, routed to the existing metric/group/tag commands by the app. */
export type ListEdit =
  | { kind: "metric"; glyph: string; metric: "lsb" | "rsb" | "width"; value: number }
  | { kind: "groups"; glyph: string; left: string | null; right: string | null }
  | { kind: "rename"; glyph: string; name: string }
  | { kind: "tags"; glyph: string; tags: string[] }
  | { kind: "unicodes"; glyph: string; text: string }
  | { kind: "note"; glyph: string; note: string }
  | { kind: "metricsKey"; glyph: string; metric: "lsb" | "rsb" | "width"; key: string | null };

/** HTML5 drag handlers shared by the Font View grid cells and list rows. */
export type DragHandlers = React.HTMLAttributes<HTMLElement>;

const HEAD_H = 32;
const OVERSCAN = 6;
// The name is from when the previous layout kept its own columns.
const PREFS_KEY = "kernest.listColumns.new";

function loadPrefs(): ColumnPrefs {
  try { return parseNewPrefs(localStorage.getItem(PREFS_KEY)); } catch { return parseNewPrefs(null); }
}

const KEY_METRIC: Partial<Record<ColumnKey, "lsb" | "rsb" | "width">> = { lsbKey: "lsb", rsbKey: "rsb", widthKey: "width" };
const KEY_SIDE = { lsb: "left", rsb: "right", width: "width" } as const;
const keyOf = (g: GlyphSummary, metric: "lsb" | "rsb" | "width") => g.metricsKeys?.[KEY_SIDE[metric]];

/** The full value behind a cut-short cell: the whole note, or the stored UTC time. */
function cellTitle(g: GlyphSummary, key: ColumnKey): string | undefined {
  if (key === "note") return g.note || undefined;
  if (key === "lastChange") return g.lastChange || undefined;
  return undefined;
}

/** The glyph drawn small for the Glyph column (its character when it has no outlines yet). */
function ListGlyph({ glyph, metrics }: { glyph: GlyphSummary; metrics: { ascender: number; descender: number } }) {
  const h = metrics.ascender - metrics.descender;
  if (!glyph.svg) return <span className="list-glyph is-empty" aria-hidden="true">{glyph.character?.trim() ?? ""}</span>;
  return (
    <svg className="list-glyph" viewBox={`${glyph.width / 2 - h / 2} ${-metrics.ascender} ${h} ${h}`} aria-hidden="true">
      <path d={glyph.svg} transform="scale(1,-1)" />
    </svg>
  );
}

const fmt = (v: number | null) => (v === null ? "–" : String(Math.round(v)));

/**
 * S04 · Virtualised, sortable glyph table; only the visible rows are rendered.
 * SMO-55: right-click a column heading to show or hide columns; drag a heading's
 * edge to resize it. Both are remembered.
 */
export function GlyphListView({ rowH, glyphs, allNames, metrics, selection, onSelect, onOpen, onEdit, onSetExport, dragProps, dragName, dropName, imageDropTarget }: {
  /** A row's height, in pixels (the Size slider). */
  rowH: number;
  glyphs: GlyphSummary[];
  /** Every glyph name in the font (the list may show fewer), to refuse a rename onto one. */
  allNames?: string[];
  /** Vertical metrics, to draw every glyph at the same scale in the Glyph column. */
  metrics: { ascender: number; descender: number };
  selection: Set<string>;
  onSelect: (g: GlyphSummary, e: React.MouseEvent) => void;
  onOpen: (name: string) => void;
  onEdit: (edit: ListEdit) => void;
  onSetExport: (names: string[], exportGlyph: boolean) => void;
  dragProps?: (name: string) => DragHandlers;
  dragName?: string | null;
  dropName?: string | null;
  /** The row image files are being dragged over (SMO-58). */
  imageDropTarget?: string | null;
}) {
  const [sort, setSort] = useState<{ key: ColumnKey; dir: 1 | -1 } | null>(null);
  const [editing, setEditing] = useState<{ name: string; key: ColumnKey } | null>(null);
  const [draft, setDraft] = useState("");
  const [scrollTop, setScrollTop] = useState(0);
  const [boxH, setBoxH] = useState(480);
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // A heading being dragged to a new place, and the one it is over.
  const dragCol = useRef<ColumnKey | null>(null);
  const [colDrop, setColDrop] = useState<ColumnKey | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);

  const setPrefs = (next: ColumnPrefs) => {
    setPrefsState(next);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* not kept */ }
  };
  const cols = useMemo(() => visibleColumns(prefs), [prefs]);
  const labelOf = (c: Column) => (c.key === "lsb" ? t("Left") : c.key === "rsb" ? t("Right") : t(c.label));
  const template = gridTemplate(cols, prefs);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBoxH(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The column menu closes on a click elsewhere or Escape, and takes focus when it opens.
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>("[role=menuitemcheckbox]:not(:disabled)")?.focus();
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", key); };
  }, [menu]);

  // A hidden column doesn't sort the rows.
  const activeSort = sort && isShown(prefs, sort.key) ? sort : null;
  // A column sort rearranges the rows, so dragging would fight it: disable drag while sorted.
  const rowDrag = activeSort ? null : dragProps;
  const sorted = useMemo(() => (activeSort ? sortGlyphs(glyphs, activeSort.key, activeSort.dir) : glyphs), [glyphs, activeSort]);

  // Window of rows around the scroll position; the rest of the height is a spacer.
  const first = Math.max(0, Math.floor(Math.max(0, scrollTop - HEAD_H) / rowH) - OVERSCAN);
  const last = Math.min(sorted.length, Math.ceil((scrollTop + boxH) / rowH) + OVERSCAN);

  function startEdit(g: GlyphSummary, col: Column) {
    if (!col.edit) return;
    setEditing({ name: g.name, key: col.key });
    const metric = KEY_METRIC[col.key];
    let text: string;
    if (metric) text = keyOf(g, metric) ?? "";
    else if (col.key === "note") text = g.note ?? "";
    else if (col.edit === "number") text = String(g[col.key as "lsb" | "rsb" | "width"] ?? "");
    else if (col.key === "tags") text = g.tags.join(", ");
    else if (col.key === "unicode") text = g.unicodes.join(", ");
    else text = String(g[col.key as "name" | "leftGroup" | "rightGroup"] ?? "");
    setDraft(text);
  }

  // A new name that can't be used shows why under the field, and isn't applied (SMO-57).
  const nameSet = useMemo(() => new Set(allNames ?? glyphs.map((g) => g.name)), [allNames, glyphs]);
  const nameWarning = (() => {
    if (editing?.key !== "name") return null;
    const next = draft.trim();
    if (next === editing.name) return null;
    return glyphNameProblem(next, (n) => n !== editing.name && nameSet.has(n));
  })();
  // Where the warning goes: under the edited row, from where the Name column starts.
  const warningRow = nameWarning && editing ? sorted.findIndex((g) => g.name === editing.name) : -1;
  const nameColumnStart = cols
    .slice(0, cols.findIndex((c) => c.key === "name"))
    .reduce((x, c) => x + widthOf(prefs, c) + LIST_GAP, LIST_GAP);

  function commit() {
    if (cancelled.current) { cancelled.current = false; setEditing(null); return; }
    if (!editing) return;
    const g = glyphs.find((x) => x.name === editing.name);
    const col = COLUMNS.find((c) => c.key === editing.key)!;
    setEditing(null);
    if (!g || !col.edit) return;
    const metric = KEY_METRIC[col.key];
    if (col.edit === "key" && metric) {
      const key = draft.trim() || null;
      if (key !== (keyOf(g, metric) ?? null)) onEdit({ kind: "metricsKey", glyph: g.name, metric, key });
    } else if (col.edit === "note") {
      if (draft !== (g.note ?? "")) onEdit({ kind: "note", glyph: g.name, note: draft });
    } else if (col.edit === "number") {
      const v = Number(draft);
      if (draft.trim() !== "" && Number.isFinite(v)) {
        onEdit({ kind: "metric", glyph: g.name, metric: editing.key as "lsb" | "rsb" | "width", value: v });
      }
    } else if (col.edit === "tags") {
      onEdit({ kind: "tags", glyph: g.name, tags: draft.split(",") });
    } else if (col.edit === "unicodes") {
      if (draft.trim() !== g.unicodes.join(", ")) onEdit({ kind: "unicodes", glyph: g.name, text: draft });
    } else if (col.edit === "name") {
      const next = draft.trim();
      if (next && next !== g.name && !nameWarning) onEdit({ kind: "rename", glyph: g.name, name: next });
    } else {
      const side = draft.trim() || null;
      onEdit({
        kind: "groups",
        glyph: g.name,
        left: editing.key === "leftGroup" ? side : g.leftGroup,
        right: editing.key === "rightGroup" ? side : g.rightGroup,
      });
    }
  }

  function cellText(g: GlyphSummary, key: ColumnKey): string {
    switch (key) {
      case "id": return g.glyphId === undefined ? "–" : String(g.glyphId);
      case "char": return charText(g.character);
      case "components": return g.components?.join(", ") ?? "";
      case "unicode": return g.unicode ? `${g.unicode}${g.unicodes.length > 1 ? ` +${g.unicodes.length - 1}` : ""}` : "–";
      case "category": return t(g.category);
      case "subcategory": return g.subcategory ? t(g.subcategory) : "–";
      case "lsb": return fmt(g.lsb);
      case "rsb": return fmt(g.rsb);
      case "width": return fmt(g.width);
      case "lsbKey": return g.metricsKeys?.left ?? "–";
      case "rsbKey": return g.metricsKeys?.right ?? "–";
      case "widthKey": return g.metricsKeys?.width ?? "–";
      case "groups": return g.leftGroup || g.rightGroup ? `${g.leftGroup ?? "–"} · ${g.rightGroup ?? "–"}` : "–";
      case "state": return g.svg ? t("Drawn") : t("Empty");
      case "leftGroup": return g.leftGroup ?? "–";
      case "rightGroup": return g.rightGroup ?? "–";
      case "note": return g.note ? g.note.split("\n")[0] : "–";
      case "lastChange": return formatLastChange(g.lastChange);
      case "tags": return g.tags.join(", ");
      case "script": return g.script && g.script !== "Common" ? t(g.script) : "–";
      default: return g.name;
    }
  }

  /** Dragging a heading's right edge resizes its column; double-click restores it. */
  function startResize(e: React.PointerEvent<HTMLElement>, col: Column) {
    e.preventDefault();
    e.stopPropagation();
    // Name may be wider than its set width, filling the room: start from what shows.
    const startX = e.clientX, start = e.currentTarget.parentElement?.getBoundingClientRect().width ?? widthOf(prefs, col);
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    let latest = prefs;
    const move = (ev: PointerEvent) => {
      // In right-to-left layouts the column grows to the left.
      const dx = (ev.clientX - startX) * (getComputedStyle(handle).direction === "rtl" ? -1 : 1);
      latest = setWidth(prefs, col.key, start + dx);
      setPrefsState(latest);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      setPrefs(latest);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  }

  function resizeHandle(c: Column) {
    const w = widthOf(prefs, c);
    return (
      <button
        type="button"
        className="list-resize"
        aria-label={t("Resize {column}", { column: labelOf(c) })}
        onPointerDown={(e) => startResize(e, c)}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => { e.stopPropagation(); setPrefs(setWidth(prefs, c.key, null)); }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 32 : 8;
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            e.stopPropagation();
            setPrefs(setWidth(prefs, c.key, w + (e.key === "ArrowRight" ? step : -step)));
          }
        }}
      />
    );
  }

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <div
      className="glyph-list"
      role="table"
      aria-label={t("Glyph list")}
      style={{ ["--k-list-min" as string]: `${tableWidth(cols, prefs)}px`, ["--k-row-h" as string]: `${rowH}px` }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && selection.size && !editing && !menu) {
          e.preventDefault();
          for (const g of glyphs) if (selection.has(g.name)) onOpen(g.name);
        }
      }}
    >
      <div className="glyph-list-body" ref={boxRef} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
        <div className="glyph-list-head" role="row" style={{ gridTemplateColumns: template }} onContextMenu={openMenu}>
          {cols.map((c) => c.key === "glyph" ? (
            <span key={c.key} role="columnheader" className="list-th" title={t("Right-click to choose columns")}>{labelOf(c)}{resizeHandle(c)}</span>
          ) : (
            <span key={c.key} role="columnheader" className="list-th-cell" aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
              <button
                type="button"
                className={`list-th${colDrop === c.key ? " is-drop" : ""}`}
                draggable
                onDragStart={(e) => { dragCol.current = c.key; e.dataTransfer.setData("text/plain", c.key); }}
                onDragOver={(e) => { if (dragCol.current && dragCol.current !== c.key) { e.preventDefault(); setColDrop(c.key); } }}
                onDragLeave={() => setColDrop(null)}
                onDrop={(e) => { e.preventDefault(); const from = dragCol.current; dragCol.current = null; setColDrop(null); if (from) setPrefs(moveColumn(prefs, from, c.key)); }}
                onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}
                title={`${t("Sort by {column}", { column: labelOf(c) })} · ${t("Right-click to choose columns")}`}
              >
                {labelOf(c)}{sort?.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
              </button>
              {resizeHandle(c)}
            </span>
          ))}
        </div>
        <div style={{ height: sorted.length * rowH, position: "relative" }}>
          {sorted.slice(first, last).map((g, i) => (
            <div
              key={g.name}
              role="row"
              data-glyph={g.name}
              tabIndex={-1}
              className={`glyph-list-row${selection.has(g.name) ? " is-selected" : ""}${rowDrag && dragName === g.name ? " is-dragging" : ""}${(rowDrag && dropName === g.name && dragName !== g.name) || imageDropTarget === g.name ? " is-drop" : ""}`}
              style={{ top: (first + i) * rowH, gridTemplateColumns: template }}
              {...(rowDrag ? rowDrag(g.name) : {})}
              onClick={(e) => onSelect(g, e)}
              onDoubleClick={() => onOpen(g.name)}
              title={g.locked ? t("This glyph is locked. Unlock it to edit.") : undefined}
            >
              {cols.map((c) => {
                const isEditing = editing?.name === g.name && editing.key === c.key;
                return (
                  <div
                    key={c.key}
                    role="cell"
                    className={`glyph-list-cell${c.edit === "number" ? " num" : ""}${c.key === "name" ? " name" : ""}`}
                    title={cellTitle(g, c.key)}
                    onDoubleClick={(e) => {
                      if (c.edit) { e.stopPropagation(); startEdit(g, c); }
                    }}
                  >
                    {isEditing ? (
                      <input
                        className="text-input list-edit"
                        autoFocus
                        value={draft}
                        aria-label={labelOf(c)}
                        aria-invalid={c.key === "name" && nameWarning ? true : undefined}
                        aria-describedby={c.key === "name" && nameWarning ? "list-name-warning" : undefined}
                        onChange={(e) => setDraft(e.target.value)}
                        onBlur={commit}
                        onKeyDown={(e) => {
                          // Enter keeps a name that can't be used open for fixing.
                          if (e.key === "Enter" && !(c.key === "name" && nameWarning)) e.currentTarget.blur();
                          if (e.key === "Escape") { cancelled.current = true; e.currentTarget.blur(); }
                        }}
                      />
                    ) : c.key === "glyph" ? (
                      <ListGlyph glyph={g} metrics={metrics} />
                    ) : c.key === "colorLabel" ? (
                      <span className="list-color-labels">
                        {g.colorLabel !== undefined && <span className="color-swatch" style={{ background: labelCss(g.colorLabel) }} title={t(labelName(g.colorLabel))} role="img" aria-label={t(labelName(g.colorLabel))} />}
                        {g.layerColorLabel !== undefined && <span className="color-swatch is-layer" style={{ background: labelCss(g.layerColorLabel) }} title={t("layer: {colour}", { colour: t(labelName(g.layerColorLabel)) })} role="img" aria-label={t("layer: {colour}", { colour: t(labelName(g.layerColorLabel)) })} />}
                      </span>
                    ) : c.key === "export" ? (
                      <button
                        type="button"
                        className="list-export"
                        aria-label={t("Export {name}", { name: g.name })}
                        aria-pressed={g.export}
                        onClick={(e) => { e.stopPropagation(); onSetExport([g.name], !g.export); }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >{g.export ? t("Yes") : t("No")}</button>
                    ) : c.key === "state" ? (
                      <span className={`list-state${g.svg ? " is-drawn" : ""}`}>{cellText(g, c.key)}</span>
                    ) : (
                      cellText(g, c.key)
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {/* Under the row being renamed, from the Name column; it scrolls with the rows. */}
          {nameWarning && warningRow >= 0 && (
            <p id="list-name-warning" className="notice notice-danger k-caption list-name-warning" role="alert"
              style={{ top: (warningRow + 1) * rowH + 2, insetInlineStart: nameColumnStart }}>
              {t(nameWarning.template, nameWarning.params)}
            </p>
          )}
        </div>
      </div>
      {menu && (
        <div ref={menuRef} className="menu list-column-menu" role="menu" tabIndex={-1} aria-label={t("Columns")} style={{ left: menu.x, top: menu.y }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[role=menuitemcheckbox]:not(:disabled)") ?? [])];
            const at = items.indexOf(document.activeElement as HTMLElement);
            items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          }}>
          {COLUMNS.map((c) => (
            <button key={c.key} type="button" className="menu-item" role="menuitemcheckbox" aria-checked={isShown(prefs, c.key)} disabled={c.fixed}
              onClick={() => setPrefs(toggleColumn(prefs, c.key))}>
              <span className="menu-check" aria-hidden="true">{isShown(prefs, c.key) ? "✓" : ""}</span>
              {labelOf(c)}
            </button>
          ))}
          <hr className="menu-separator" />
          <button type="button" className="menu-item" role="menuitem" onClick={() => { setPrefs(parseNewPrefs(null)); setMenu(null); }}>{t("Reset Columns")}</button>
        </div>
      )}
    </div>
  );
}
