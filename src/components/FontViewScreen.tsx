import { moveBefore } from "../lib/organise";
import { alternatesNextToBase } from "../lib/alternates";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { GlyphPropertiesFields, ColorLabelPicker } from "./GlyphPropertiesFields";
import { labelCss, labelKey, labelName } from "../lib/colorLabels";
import { backend, errorMessage, type DocStatus, type MetricChanges, type FontView, type ColorLabel, type GlyphFilter, type GlyphProperty, type GlyphSummary, type LanguageCoverage, type MissingGlyph } from "../lib/backend";
import { SearchIcon } from "./Icons";
import { useZoomKeys, type ZoomStep } from "../lib/useZoomKeys";
import { FONT_VIEW_EVENT } from "../lib/fontView";
import { t, tn, translateMessage } from "../lib/i18n";
import { ColorGlyph } from "./ColorGlyph";
import { CellImage } from "./CellImage";
import { GlyphListView, type DragHandlers, type ListEdit } from "./GlyphListView";
import { SmartFilterDialog } from "./SmartFilterDialog";
import { BatchMenu } from "./BatchMenu";
import { GlyphSelectionBar } from "./GlyphSelectionBar";
import { GlyphPanel } from "./GlyphPanel";
import { GlyphBoard } from "./GlyphBoard";
import { GlyphGuide } from "./GlyphGuide";
import { boardGroups, canDrop } from "../lib/board";
import { notDrawn, sameWidth, usesPart } from "../lib/similar";
import type { EffectsHost } from "./editor/EffectsPanel";
import { useNewLayout } from "../lib/mode";
import { FontPalette } from "./FontPalette";
import { useFitRange } from "../lib/fitRange";
import { fitOperation, presetKey, tensionPresets } from "../lib/fitTension";
import { clickSelection, commandSelection } from "../lib/glyphSelection";
import { compileSearch, matchesSearch } from "../lib/fontSearch";
import { categoryTree, groupFilters } from "../lib/fontSidebar";
import { ContextMenu } from "./ContextMenu";
import type { MenuItem } from "./TitleBar";
import { NAME_FORMATS, type NameFormat } from "../lib/glyphNames";
import { setVisibleOrder } from "../lib/visibleOrder";

/** What the app does to glyphs for the right-click menu and keys (SMO-511). */
export interface GlyphActions {
  copy: (names: string[]) => void;
  /** Ctrl+V: copied glyphs replace their namesakes and the rest are added. */
  paste: () => void;
  pasteSpecial: () => void;
  duplicate: (names: string[]) => void;
  remove: (names: string[]) => void;
  toggleLocked: (names: string[]) => void;
  /** Their drawings in another font go behind these glyphs. */
  assignBackground: (names: string[]) => void;
  clearBackground: (names: string[]) => void;
  /** Their outlines move to, pile onto, or trade places with their backgrounds. */
  editBackground: (names: string[], edit: "toBackground" | "addToBackground" | "swap") => void;
  copyNames: (names: string[], format: NameFormat) => void;
  /** One line of these glyphs, edited in place. */
  editTogether: (names: string[]) => void;
  /** The same line, to type in. */
  typeWith: (names: string[]) => void;
}

/** Sidebar entries that are always valid picks, whatever glyphs the font has. */
const SPECIAL_CATEGORIES = ["All", "Not drawn", "Incompatible", "Interpolation warnings", "Spacing out of date"];

const CATEGORY_ORDER = ["Uppercase", "Lowercase", "Letter", "Number", "Punctuation", "Symbol", "Separator", "Mark", "Other"];

/** Why a regex search isn't running (SMO-56). */
function searchErrorMessage(code: "invalid" | "unsafe" | "tooLong"): string {
  if (code === "invalid") return t("That regular expression isn't valid.");
  if (code === "unsafe") return t("That regular expression could be too slow to run.");
  return t("That search pattern is too long.");
}

/** Rows drawn above and below the visible part of the grid. */
const GRID_OVERSCAN = 3;

/** A sidebar heading. The new layout rules it off and can put a button beside it. */
function SideHeading({ ruled, action, children }: { ruled: boolean; action?: React.ReactNode; children: string }) {
  if (!ruled) return <p className="k-overline muted sidebar-heading">{children}</p>;
  return <div className="side-head"><h3 className="k-body-strong">{children}</h3>{action}</div>;
}

/** The overview grid's cell sizes, in pixels. */
const MIN_CELL = 64, MAX_CELL = 256, DEFAULT_CELL = 84, CELL_STEP = 16;

/** S03 · The glyph grid, drawing only the rows in view (large fonts have thousands
 *  of glyphs). Rows above and below are stood in for by two spacers. */
function VirtualGrid({ glyphs, cellSize, onKeyDown, renderCell }: {
  glyphs: GlyphSummary[];
  cellSize: number;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  renderCell: (g: GlyphSummary) => React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800, width: 800, gap: 8, padTop: 4, padX: 40 });
  const [rowH, setRowH] = useState(0);
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    setView({
      top: el.scrollTop,
      height: el.clientHeight,
      width: el.clientWidth,
      gap: parseFloat(cs.rowGap) || 0,
      padTop: parseFloat(cs.paddingTop) || 0,
      padX: (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0),
    });
  }, []);
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);
  const { gap } = view;
  const inner = Math.max(cellSize, view.width - view.padX);
  // Same rule as `repeat(auto-fill, minmax(cell, 1fr))`.
  const cols = Math.max(1, Math.floor((inner + gap) / (cellSize + gap)));
  const cellW = (inner - gap * (cols - 1)) / cols;
  const row = (rowH || cellW + 24) + gap;
  const rows = Math.ceil(glyphs.length / cols);
  const first = Math.max(0, Math.floor((view.top - view.padTop) / row) - GRID_OVERSCAN);
  const last = Math.min(rows, Math.ceil((view.top + view.height) / row) + GRID_OVERSCAN);
  // The real row height (art plus label) once a cell is on screen.
  useLayoutEffect(() => {
    const cell = box.current?.querySelector<HTMLElement>(".glyph-cell");
    const h = cell?.getBoundingClientRect().height ?? 0;
    if (h > 0 && Math.abs(h - rowH) > 0.5) setRowH(h);
  });
  return (
    <div ref={box} className="glyph-grid" role="list" style={{ "--k-cell-size": `${cellSize}px` } as React.CSSProperties} onScroll={measure} onKeyDown={onKeyDown}>
      {first > 0 && <div className="glyph-grid-spacer" style={{ height: first * row - gap }} aria-hidden="true" />}
      {glyphs.slice(first * cols, last * cols).map(renderCell)}
      {last < rows && <div className="glyph-grid-spacer" style={{ height: (rows - last) * row - gap }} aria-hidden="true" />}
    </div>
  );
}

function GlyphCell({ glyph, font, selected, onSelect, onOpen, drag, dragging, drop, showImage }: { showImage: boolean; glyph: GlyphSummary; font: FontView; selected: boolean; onSelect: (e: React.MouseEvent) => void; onOpen: () => void; drag: DragHandlers; dragging: boolean; drop: boolean }) {
  const { ascender, descender } = font.metrics;
  const h = ascender - descender;
  // Square view box centred on the advance width, so every glyph uses the same scale.
  const x0 = glyph.width / 2 - h / 2;
  const empty = !glyph.svg;
  // Colour labels: the glyph's fills the cell, the layer's the right half (Glyphs' look).
  const tint: React.CSSProperties = {};
  const g = glyph.colorLabel !== undefined ? labelCss(glyph.colorLabel, 0.38) : null;
  const l = glyph.layerColorLabel !== undefined ? labelCss(glyph.layerColorLabel, 0.38) : null;
  if (g || l) tint.backgroundImage = `linear-gradient(to right, ${g ?? "transparent"} 50%, ${l ?? g} 50%)`;
  const labels = [glyph.colorLabel !== undefined ? t(labelName(glyph.colorLabel)) : null, glyph.layerColorLabel !== undefined ? t("layer: {colour}", { colour: t(labelName(glyph.layerColorLabel)) }) : null].filter(Boolean).join(", ");
  // One word for the most pressing state; the dot and lock stay as they were.
  const badge = !glyph.compatible ? { kind: "bad", text: t("can't blend") }
    : glyph.interpolationWarnings ? { kind: "warn", text: t("check blend") }
    : glyph.metricsOutOfSync ? { kind: "warn", text: t("metrics out of sync") }
    : !glyph.export ? { kind: "quiet", text: t("not exported") }
    : !glyph.unicode ? { kind: "quiet", text: t("no Unicode") }
    : null;
  return (
    <button data-glyph={glyph.name} className={`glyph-cell${selected ? " is-selected" : ""}${empty ? " is-empty" : ""}${dragging ? " is-dragging" : ""}${drop ? " is-drop" : ""}`} style={tint} {...drag} onClick={onSelect} onDoubleClick={onOpen} title={labels ? `${t("{name} — double-click to edit", { name: glyph.name })} (${labels})` : t("{name} — double-click to edit", { name: glyph.name })}>
      <span className="glyph-art">
        {empty && !glyph.image ? (
          <span className="glyph-placeholder">{glyph.character?.trim() ? glyph.character : ""}</span>
        ) : (
          <svg viewBox={`${x0} ${-ascender} ${h} ${h}`} aria-hidden="true">
            {/* An empty glyph always shows its image; a drawn one faintly, with View › Show Image. */}
            {glyph.image && (empty || showImage) && <CellImage glyph={glyph.name} masterId={font.masterId} fontPath={font.path ?? font.familyName} image={glyph.image} faint={!empty} />}
            {glyph.color?.length
              ? <ColorGlyph layers={glyph.color} palette={font.palette ?? []} />
              : <path d={glyph.svg} transform="scale(1,-1)" />}
          </svg>
        )}
      </span>
      {badge && <span className={`glyph-badge is-${badge.kind}`}>{badge.text}</span>}
      {(glyph.annotations || glyph.customInfo) && (
        <span className="glyph-marks" aria-hidden="true">
          {glyph.annotations && <span title={t("Has annotations")}>✎</span>}
          {glyph.customInfo && <span title={t("Has glyph info set by hand")}>ⓘ</span>}
        </span>
      )}
      {!glyph.compatible && <span className="glyph-incompatible" title={t("Masters can't be interpolated (open the glyph to see why)")} aria-label={t("Incompatible masters")} />}
      {glyph.compatible && glyph.interpolationWarnings && <span className="glyph-interp-warning" title={t("Masters may not interpolate cleanly (open the glyph to see why)")} aria-label={t("Interpolation warnings")} />}
      {glyph.locked && (
        <span className="glyph-locked" title={t("This glyph is locked. Unlock it to edit.")} aria-label={t("Locked")}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </span>
      )}
      <span className="glyph-label">
        <span className="glyph-name">{glyph.name}</span>
        <span className="glyph-unicode">{glyph.unicode ?? ""}</span>
      </span>
    </button>
  );
}

/** S03 · Font View — grid of glyphs with category sidebar and glyph info. */
export function FontViewScreen({ font, onSetTagsMany, onSetGroupsMany, onUpdateGlyphInfo, onOpenGlyph, onSelectionChange, onAddGlyphs, onSetExport, onSetFilters, onSetTags, onSetProductionName, onSetUnicodes, onSetGroups, onRenameGlyphs, onBatch, onReorder, onSetMetric, onRenameGlyph, onAddMissing, onAddNamed, onSetDirection, onSetVertical, onSetGlyphProperty, onSetColorLabel, onSetNote, onSetMetricsKey, onBatchTransform, onBatchMetrics, onStems, imageDropTarget, glyphActions, effects, center, showImage = true }: { onSetTagsMany?: (names: string[], tags: string[]) => Promise<void>; onSetGroupsMany?: (names: string[], left: string | null, right: string | null) => Promise<void>; onUpdateGlyphInfo?: (names: string[]) => void; /** Takes the place of the grid and list (Rename and organise). */ center?: React.ReactNode; effects?: EffectsHost; showImage?: boolean; font: FontView; onOpenGlyph: (name: string) => void; onSelectionChange?: (names: string[]) => void; onAddGlyphs?: () => void; onSetExport?: (names: string[], exportGlyph: boolean) => void; onSetFilters?: (filters: GlyphFilter[]) => Promise<void>; onSetTags?: (glyph: string, tags: string[]) => Promise<void>; onSetProductionName?: (glyph: string, name: string) => Promise<void>; onSetUnicodes?: (glyph: string, text: string) => Promise<void>; onSetGroups?: (glyph: string, left: string | null, right: string | null) => Promise<void>; onRenameGlyphs?: () => void; onBatch?: (operation: string, allMasters?: boolean) => void; onReorder?: (order: string[]) => void; onSetMetric?: (glyph: string, metric: "lsb" | "rsb" | "width", value: number) => Promise<void>; onRenameGlyph?: (glyph: string, name: string) => void; onAddMissing?: (language: string) => Promise<void>; onAddNamed?: (name: string) => void; onSetDirection?: (glyph: string, direction: string) => Promise<void>; onSetVertical?: (glyph: string, which: "advance" | "tsb" | "bsb" | "reset", value: number | null) => Promise<void>; onSetGlyphProperty?: (names: string[], property: GlyphProperty, value: string) => Promise<void>; onSetColorLabel?: (names: string[], layer: string | null, label: ColorLabel | null) => Promise<void>; onSetNote?: (glyph: string, note: string) => Promise<void>; onSetMetricsKey?: (glyph: string, metric: "lsb" | "rsb" | "width", key: string | null) => Promise<void>; onBatchTransform?: (names: string[], affine: number[], origin: number, allMasters: boolean) => Promise<void>; onBatchMetrics?: (names: string[], metrics: MetricChanges, allMasters: boolean) => Promise<void>; imageDropTarget?: string | null; glyphActions?: GlyphActions; onStems?: (status: DocStatus) => void }) {
  const [pickedCategory, setCategory] = useState<string>("All");
  // A subcategory narrows the chosen category (SMO-56, Handbook 5.6.2).
  const [pickedSubcategory, setSubcategory] = useState<string | null>(null);
  // Ctrl+click adds categories to the chosen one; a glyph in any of them shows.
  const [alsoCategories, setAlsoCategories] = useState<ReadonlySet<string>>(new Set());
  // Which category's subcategories are unfolded, and which filter folder is open.
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  // Sidebar › Colours: show only glyphs with this label (glyph or layer).
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // Search with a regular expression (SMO-56, Handbook 5.6.1, 18.2); remembered.
  const [useRegex, setUseRegex] = useState(() => localStorage.getItem("kernest.searchRegex") === "1");
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [pickedMode, setMode] = useState<"grid" | "list" | "board" | "guide">(() => {
    const kept = localStorage.getItem("kernest.fontViewMode");
    return kept === "list" || kept === "board" || kept === "guide" ? kept : "grid";
  });
  const [zoom, setZoom] = useState(() => Math.min(300, Math.max(50, Number(localStorage.getItem("kernest.boardZoom")) || 100)));
  const [cellSize, setCellSize] = useState(() => Math.min(MAX_CELL, Math.max(MIN_CELL, Number(localStorage.getItem("kernest.cellSize")) || DEFAULT_CELL)));
  const [activeFilter, setActiveFilter] = useState<string | null>(null);
  const [filterMatch, setFilterMatch] = useState<Set<string> | null>(null);
  const [filterDialog, setFilterDialog] = useState<{ initial: GlyphFilter | null } | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [languages, setLanguages] = useState<LanguageCoverage[]>([]);
  const [openLanguage, setOpenLanguage] = useState<string | null>(null);
  const [missing, setMissing] = useState<MissingGlyph[]>([]);
  const [languageError, setLanguageError] = useState<string | null>(null);
  // Drag-to-reorder: the glyph being dragged and the one it would drop before.
  const [dragName, setDragName] = useState<string | null>(null);
  const [dropName, setDropName] = useState<string | null>(null);
  // `from` is the selection bar's button that opened the menu, to give focus back to it.
  const [menu, setMenu] = useState<{ x: number; y: number; names: string[]; copyOnly?: boolean; from?: HTMLElement } | null>(null);
  const closeMenu = useCallback(() => setMenu((m) => { m?.from?.focus(); return null; }), []);
  const newLayout = useNewLayout();
  // Search can ask for the board or the guide while this screen is already showing.
  useEffect(() => {
    const show = (e: Event) => setMode((e as CustomEvent<"board" | "guide">).detail);
    window.addEventListener(FONT_VIEW_EVENT, show);
    return () => window.removeEventListener(FONT_VIEW_EVENT, show);
  }, []);
  // The board and the guide belong to the new layout.
  const mode = (pickedMode === "board" || pickedMode === "guide") && !newLayout ? "grid" : pickedMode;

  // Coverage follows the glyph set; the Missing list loads only for the open language.
  useEffect(() => {
    let live = true;
    backend.languageCoverage()
      .then((l) => { if (live) { setLanguages(l); setLanguageError(null); } })
      .catch((e) => { if (live) setLanguageError(errorMessage(e)); });
    return () => { live = false; };
  }, [font.glyphs]);
  useEffect(() => {
    if (!openLanguage) { setMissing([]); return; }
    let live = true;
    backend.missingGlyphs(openLanguage)
      .then((m) => { if (live) setMissing(m); })
      .catch((e) => { if (live) setLanguageError(errorMessage(e)); });
    return () => { live = false; };
  }, [openLanguage, font.glyphs]);

  // Evaluate the active filter against the current font; a deleted filter deselects itself.
  useEffect(() => {
    if (!activeFilter) { setFilterMatch(null); return; }
    const f = font.filters.find((x) => x.name === activeFilter);
    if (!f) { setActiveFilter(null); return; }
    let live = true;
    backend.evaluateFilter(f)
      .then((names) => { if (live) { setFilterMatch(new Set(names)); setFilterError(null); } })
      .catch((e) => { if (live) { setFilterMatch(new Set()); setFilterError(errorMessage(e)); } });
    return () => { live = false; };
  }, [activeFilter, font.filters, font.glyphs]);

  // Keep the selection to glyphs that still exist, and tell the app (for Remove Glyph).
  useEffect(() => {
    const names = new Set(font.glyphs.map((g) => g.name));
    const kept = [...selection].filter((n) => names.has(n));
    if (kept.length !== selection.size) setSelection(new Set(kept));
    onSelectionChange?.(font.glyphs.filter((g) => selection.has(g.name)).map((g) => g.name));
  }, [selection, font.glyphs, onSelectionChange]);

  const incompatibleCount = useMemo(() => font.glyphs.filter((g) => !g.compatible).length, [font.glyphs]);
  const warningCount = useMemo(() => font.glyphs.filter((g) => g.compatible && g.interpolationWarnings).length, [font.glyphs]);
  const staleSpacing = useMemo(() => font.glyphs.filter((g) => g.metricsOutOfSync).length, [font.glyphs]);
  const tree = useMemo(() => categoryTree(font.glyphs, CATEGORY_ORDER), [font.glyphs]);
  // A picked category or subcategory that no glyph has any more (custom glyph data
  // reloaded, glyphs removed or recategorised) falls back to All (SMO-57).
  const pickedNode = tree.find((n) => n.category === pickedCategory);
  const category = SPECIAL_CATEGORIES.includes(pickedCategory) || pickedNode ? pickedCategory : "All";
  const subcategory = pickedNode && pickedSubcategory && pickedNode.subcategories.some((x) => x.name === pickedSubcategory)
    ? pickedSubcategory
    : null;
  const allGlyphNames = useMemo(() => font.glyphs.map((g) => g.name), [font.glyphs]);
  const filterGroups = useMemo(() => groupFilters(font.filters), [font.filters]);
  const [matchCase, setMatchCase] = useState(false);
  const search = useMemo(() => compileSearch(query, useRegex, matchCase), [query, useRegex, matchCase]);
  const searchError = search.kind === "error" ? search.code : null;

  const shown = useMemo(() => {
    return font.glyphs.filter((g) => {
      if (filterMatch && !filterMatch.has(g.name)) return false;
      if (colorFilter !== null && ![g.colorLabel, g.layerColorLabel].some((c) => c !== undefined && labelKey(c) === colorFilter)) return false;
      if (category === "Incompatible") { if (g.compatible) return false; }
      else if (category === "Not drawn") { if (g.svg) return false; }
      else if (category === "Spacing out of date") { if (!g.metricsOutOfSync) return false; }
      else if (category === "Interpolation warnings") { if (!g.compatible || !g.interpolationWarnings) return false; }
      else if (category !== "All") {
        if (g.category !== category && !alsoCategories.has(g.category)) return false;
        if (subcategory && g.category === category && g.subcategory !== subcategory) return false;
      }
      return matchesSearch(g, search);
    });
  }, [font.glyphs, category, subcategory, alsoCategories, search, filterMatch, colorFilter]);
  // SMO-491 · Keep Alternates Next to Base Glyph: `a.sc` shows right after `a`.
  const [alternatesNext, setAlternatesNext] = useState(() => localStorage.getItem("kernest.alternatesNextToBase") === "1");
  const showAlternatesNext = (on: boolean) => { setAlternatesNext(on); localStorage.setItem("kernest.alternatesNextToBase", on ? "1" : "0"); };
  const ordered = useMemo(() => {
    if (!alternatesNext) return shown;
    return alternatesNextToBase(shown);
  }, [shown, alternatesNext]);
  useEffect(() => { setVisibleOrder(ordered.map((g) => g.name)); }, [ordered]);
  // The labels in use, for Sidebar › Colours: key, label, how many glyphs carry it.
  const colorCounts = useMemo(() => {
    const m = new Map<string, { label: ColorLabel; n: number }>();
    for (const g of font.glyphs) {
      const seen = new Set<string>();
      for (const c of [g.colorLabel, g.layerColorLabel]) {
        if (c === undefined) continue;
        const k = labelKey(c);
        if (seen.has(k)) continue;
        seen.add(k);
        const e = m.get(k);
        if (e) e.n += 1; else m.set(k, { label: c, n: 1 });
      }
    }
    return [...m.entries()].sort((a, b) => (typeof a[1].label === "number" ? a[1].label : 99) - (typeof b[1].label === "number" ? b[1].label : 99));
  }, [font.glyphs]);

  const drawn = font.glyphs.filter((g) => g.svg).length;
  // "144 glyphs · Latin" when everything shown is in one script.
  const shownScript = useMemo(() => {
    const scripts = new Set(shown.map((g) => g.script).filter((s) => s && s !== "Common"));
    return scripts.size === 1 ? [...scripts][0] : null;
  }, [shown]);
  const selectedGlyphs = font.glyphs.filter((g) => selection.has(g.name));
  // Edit › Select All, Deselect All, Invert Selection and Find… from the menu bar.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (cmd === "select-all" || cmd === "deselect-all" || cmd === "invert-selection") setSelection(commandSelection(cmd, selection, ordered.map((g) => g.name)));
      else if (cmd === "find") { flushSync(() => setMode((m) => (m === "guide" ? "grid" : m))); searchRef.current?.focus(); searchRef.current?.select(); }
      else if (cmd === "show-glyphs") setMode((m) => (m === "guide" ? "grid" : m));
    };
    window.addEventListener("kernest:fontview", on);
    return () => window.removeEventListener("kernest:fontview", on);
  }, [ordered, selection]);
  const one = selectedGlyphs.length === 1 ? selectedGlyphs[0] : null;

  // Info-box drafts follow the selected glyph and any refresh (undo, list edits).
  const [tagsDraft, setTagsDraft] = useState("");
  const [prodDraft, setProdDraft] = useState("");
  const [uniDraft, setUniDraft] = useState("");
  const [leftDraft, setLeftDraft] = useState("");
  const [rightDraft, setRightDraft] = useState("");
  const oneTags = one?.tags.join(", ") ?? "";
  const oneProd = one?.productionName ?? "";
  const oneUni = one?.unicodes.join(", ") ?? "";
  const oneLeft = one?.leftGroup ?? "";
  const oneRight = one?.rightGroup ?? "";
  useEffect(() => { setTagsDraft(oneTags); }, [one?.name, oneTags]);
  useEffect(() => { setProdDraft(oneProd); }, [one?.name, oneProd]);
  useEffect(() => { setUniDraft(oneUni); }, [one?.name, oneUni]);
  useEffect(() => { setLeftDraft(oneLeft); setRightDraft(oneRight); }, [one?.name, oneLeft, oneRight]);

  function commitTags() {
    if (one && onSetTags && tagsDraft !== oneTags) onSetTags(one.name, tagsDraft.split(","));
  }
  function commitUnicodes() {
    if (one && onSetUnicodes && uniDraft.trim() !== oneUni) onSetUnicodes(one.name, uniDraft).catch(() => setUniDraft(oneUni));
  }
  function commitProd() {
    if (one && onSetProductionName && prodDraft.trim() !== oneProd) onSetProductionName(one.name, prodDraft);
  }
  function commitGroups() {
    if (one && onSetGroups && (leftDraft !== oneLeft || rightDraft !== oneRight)) {
      onSetGroups(one.name, leftDraft.trim() || null, rightDraft.trim() || null);
    }
  }
  function listEdit(edit: ListEdit) {
    if (edit.kind === "metric") onSetMetric?.(edit.glyph, edit.metric, edit.value);
    else if (edit.kind === "groups") onSetGroups?.(edit.glyph, edit.left, edit.right);
    else if (edit.kind === "rename") onRenameGlyph?.(edit.glyph, edit.name);
    else if (edit.kind === "unicodes") onSetUnicodes?.(edit.glyph, edit.text).catch(() => {});
    else if (edit.kind === "note") onSetNote?.(edit.glyph, edit.note);
    else if (edit.kind === "metricsKey") onSetMetricsKey?.(edit.glyph, edit.metric, edit.key);
    else onSetTags?.(edit.glyph, edit.tags);
  }
  function switchMode(m: "grid" | "list" | "board" | "guide") {
    setMode(m);
    localStorage.setItem("kernest.fontViewMode", m);
  }
  function zoomBoard(v: number) {
    const next = Math.min(300, Math.max(50, v));
    setZoom(next);
    localStorage.setItem("kernest.boardZoom", String(next));
  }
  function resizeCells(v: number) {
    setCellSize(v);
    localStorage.setItem("kernest.cellSize", String(v));
  }

  // The board lists its groups one after another, so its Shift+click and Ctrl+A follow that order.
  const groups = useMemo(() => (mode === "board" ? boardGroups(ordered, CATEGORY_ORDER) : []), [mode, ordered]);
  const laidOut = useMemo(() => (mode === "board" ? groups.flatMap(([, g]) => g) : ordered), [mode, groups, ordered]);
  function select(g: GlyphSummary, e: React.MouseEvent) {
    setSelection((prev) => clickSelection(prev, laidOut.map((x) => x.name), g.name, { ctrl: e.ctrlKey, shift: e.shiftKey }));
  }

  // Select similar (SMO-541). Its message stays only while the selection it made does.
  const [similarNote, setSimilarNote] = useState<{ text: string; of: Set<string> } | null>(null);
  // What a slow search was asked about, so a later click isn't overwritten.
  const asked = useRef({ selection, masterId: font.masterId });
  asked.current = { selection, masterId: font.masterId };

  /** Selects `names`, bringing back any that a filter or the search hides. */
  function selectSimilar(next: Set<string>, text: string) {
    if (ordered.length < font.glyphs.length) {
      const visible = new Set(ordered.map((g) => g.name));
      if ([...next].some((n) => !visible.has(n))) {
        setCategory("All"); setSubcategory(null); setAlsoCategories(new Set());
        setActiveFilter(null); setColorFilter(null); setQuery("");
      }
    }
    setSelection(next);
    setSimilarNote({ text, of: next });
  }
  function addSimilar(found: string[]) {
    const more = found.filter((n) => !selection.has(n)).length;
    selectSimilar(new Set([...selection, ...found]), more ? tn(more, "{n} more glyph selected", "{n} more glyphs selected") : t("No other glyph matches."));
  }
  async function sameStem() {
    const from = asked.current;
    try {
      const found = await backend.similarStems(namesInOrder(selection), font.masterId);
      if (asked.current.selection !== from.selection || asked.current.masterId !== from.masterId) return;
      if (found.length) addSimilar(found);
      else setSimilarNote({ text: t("No upright stems in these glyphs."), of: selection });
    } catch (e) {
      setSimilarNote({ text: translateMessage(errorMessage(e)), of: selection });
    }
  }
  function selectNotDrawn() {
    const found = notDrawn(font.glyphs);
    if (found.length) selectSimilar(new Set(found), tn(found.length, "{n} glyph selected", "{n} glyphs selected"));
    else setSimilarNote({ text: t("Every glyph is drawn."), of: selection });
  }

  const [filterMenu, setFilterMenu] = useState<{ x: number; y: number; from: HTMLElement } | null>(null);
  const closeFilterMenu = () => { filterMenu?.from.focus(); setFilterMenu(null); };
  // The new layout names the masters check for what to do about it (SMO-535).
  const categoryName = (c: string) => (newLayout && c === "Incompatible" ? t("Masters don't match") : t(c));
  // Whether the panel's changes reach every master (SMO-535).
  const [allMasters, setAllMasters] = useState(false);
  const fmt = (v: number | null) => (v === null ? "—" : String(Math.round(v)));

  const namesInOrder = (set: Set<string>) => font.glyphs.filter((g) => set.has(g.name)).map((g) => g.name);
  const openAll = (names: string[]) => { for (const n of names) onOpenGlyph(n); };
  const rename = (names: string[]) => {
    // One glyph is renamed in the panel; several go to Find and Replace.
    if (names.length === 1) document.querySelector<HTMLInputElement>("#glyph-name")?.select();
    else onRenameGlyphs?.();
  };

  function contextMenu(e: MouseEvent) {
    const name = (e.target as HTMLElement).closest<HTMLElement>("[data-glyph]")?.dataset.glyph;
    if (!name || (e.target as HTMLElement).closest("input, textarea, select")) return;
    e.preventDefault();
    const set = selection.has(name) ? selection : new Set([name]);
    if (set !== selection) setSelection(set);
    setMenu({ x: e.clientX, y: e.clientY, names: namesInOrder(set) });
  }

  /** The right-click menu of one or several glyphs (SMO-511). */
  function glyphMenu(names: string[]): MenuItem[] {
    const picked = font.glyphs.filter((g) => names.includes(g.name));
    const every = (test: (g: GlyphSummary) => boolean) => picked.length > 0 && picked.every(test);
    const out: MenuItem[] = [{ label: t("Edit"), shortcut: "Enter", onSelect: () => openAll(names) }];
    if (glyphActions) {
      out.push(
        { label: t("Copy"), shortcut: "Ctrl+C", onSelect: () => glyphActions.copy(names), separatorBefore: true },
        { label: t("Paste Special…"), onSelect: glyphActions.pasteSpecial },
        { label: t("Duplicate"), shortcut: "Ctrl+D", onSelect: () => glyphActions.duplicate(names) },
        { label: t("Rename…"), shortcut: "F2", onSelect: () => rename(names) },
        { label: t("Copy Glyph Names"), submenu: NAME_FORMATS.map((f) => ({ label: t(f.label), onSelect: () => glyphActions.copyNames(names, f.id) })) },
        { label: t("Selection to Background"), onSelect: () => glyphActions.editBackground(names, "toBackground"), separatorBefore: true },
        { label: t("Add to Background"), onSelect: () => glyphActions.editBackground(names, "addToBackground") },
        { label: t("Swap with Background"), onSelect: () => glyphActions.editBackground(names, "swap") },
        { label: t("Assign Background from Another Font…"), onSelect: () => glyphActions.assignBackground(names) },
        { label: t("Clear Background"), onSelect: () => glyphActions.clearBackground(names) },
      );
    }
    if (onSetColorLabel) {
      out.push({ label: t("Colour label"), separatorBefore: true, submenu: [
        { label: t("None"), onSelect: () => { onSetColorLabel(names, null, null).catch(() => {}); } },
        ...Array.from({ length: 12 }, (_, i) => ({ label: t(labelName(i)), onSelect: () => { onSetColorLabel(names, null, i).catch(() => {}); } })),
      ] });
    }
    const tags = [...new Set(font.glyphs.flatMap((g) => g.tags))].sort((a, b) => a.localeCompare(b));
    if (onSetTags && tags.length) {
      out.push({ label: t("Tags"), submenu: tags.map((tag) => {
        const on = every((g) => g.tags.includes(tag));
        return { label: tag, checked: on, onSelect: () => { for (const g of picked) onSetTags(g.name, on ? g.tags.filter((x) => x !== tag) : [...new Set([...g.tags, tag])]).catch(() => {}); } };
      }) });
    }
    if (onSetExport) {
      const on = every((g) => g.export);
      out.push({ label: names.length > 1 ? t("Export these glyphs") : t("Export this glyph"), checked: on, onSelect: () => onSetExport(names, !on) });
    }
    if (glyphActions) {
      out.push(
        { label: t("Locked"), checked: every((g) => !!g.locked), onSelect: () => glyphActions.toggleLocked(names) },
        { label: t("Delete"), shortcut: "Del", danger: true, separatorBefore: true, onSelect: () => glyphActions.remove(names) },
      );
    }
    return out;
  }

  function barMenu(button: HTMLElement, copyOnly: boolean) {
    const r = button.getBoundingClientRect();
    setMenu({ x: r.left, y: r.top, names: namesInOrder(selection), copyOnly, from: button });
  }
  function copyMenu(names: string[]): MenuItem[] {
    if (!glyphActions) return [];
    return [
      { label: t("Copy"), shortcut: "Ctrl+C", onSelect: () => glyphActions.copy(names) },
      { label: t("Copy Glyph Names"), submenu: NAME_FORMATS.map((f) => ({ label: t(f.label), onSelect: () => glyphActions.copyNames(names, f.id) })) },
    ];
  }

  /** Ctrl+A, Esc and F6 (to the selection bar and back). True when the key was used. */
  function selectionKeys(e: KeyboardEvent) {
    const bar = mainRef.current?.querySelector<HTMLElement>(".glyph-bar");
    const inBar = !!bar && bar.contains(e.target as Node);
    const backToGlyph = () => {
      const [name] = namesInOrder(selection);
      mainRef.current?.querySelector<HTMLElement>(`[data-glyph="${CSS.escape(name)}"]`)?.focus();
    };
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
      setSelection(commandSelection("select-all", selection, laidOut.map((g) => g.name)));
    } else if (e.key === "Escape" && selection.size) {
      if (inBar) backToGlyph();
      setSelection(commandSelection("deselect-all", selection, []));
    } else if (e.key === "F6" && bar && selection.size) {
      if (inBar) backToGlyph();
      else bar.querySelector<HTMLElement>('button[tabindex="0"]')?.focus();
    } else return false;
    return true;
  }

  function glyphKeys(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    const covered = !!center || mode === "guide";
    // Selection keys are the grid's and the list's, not Rename and organise's.
    if (!covered && selectionKeys(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Ctrl+Alt+1-8: Fit Curve on every selected glyph (SMO-482).
    const preset = presetKey(e);
    if (preset !== null && selection.size && onBatch && !covered) {
      onBatch(fitOperation({ kind: "tension", percent: tensionPresets(fitRange.min, fitRange.max)[preset] }));
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // The covered grid keeps its selection, but not its shortcuts.
    if (!glyphActions || covered) return;
    const key = e.key.toLowerCase();
    const paste = e.ctrlKey && !e.altKey && !e.shiftKey && key === "v";
    if (!selection.size && !paste) return;
    const names = namesInOrder(selection);
    if (paste) glyphActions.paste();
    else if (e.key === "F2") rename(names);
    else if (e.key === "Delete") glyphActions.remove(names);
    else if (e.ctrlKey && !e.altKey && !e.shiftKey && key === "c") glyphActions.copy(names);
    else if (e.ctrlKey && !e.altKey && !e.shiftKey && key === "d") glyphActions.duplicate(names);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // Move `drag` to just before `drop` in the full working order (not the filtered view),
  // so a drag reorders the font even when only some glyphs are shown.
  function reorder(drag: string, drop: string) {
    if (!onReorder || drag === drop) return;
    onReorder(moveBefore(font.glyphs.map((g) => g.name), drag, drop));
  }

  // HTML5 drag handlers shared by the grid cells and the list rows. Empty when the
  // app can't reorder (browser mock), so nothing is draggable there.
  function dragProps(name: string): DragHandlers {
    if (!onReorder) return {};
    return {
      draggable: true,
      onDragStart: (e) => { e.dataTransfer.setData("text/plain", name); e.dataTransfer.effectAllowed = "move"; setDragName(name); },
      onDragEnd: () => { setDragName(null); setDropName(null); },
      onDragOver: (e) => { if (!dragName || (mode === "board" && !canDrop(laidOut, dragName, name))) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (dropName !== name) setDropName(name); },
      onDragLeave: () => { if (dropName === name) setDropName(null); },
      onDrop: (e) => {
        e.preventDefault();
        const drag = dragName ?? e.dataTransfer.getData("text/plain");
        setDragName(null); setDropName(null);
        if (drag) reorder(drag, name);
      },
    };
  }

  async function saveFilters(next: GlyphFilter[]) {
    if (!onSetFilters) return;
    try {
      await onSetFilters(next);
      setFilterError(null);
    } catch (e) {
      setFilterError(errorMessage(e));
      throw e;
    }
  }

  async function saveSelectionAsList() {
    const base = t("Selection");
    const taken = new Set(font.filters.map((f) => f.name.toLowerCase()));
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    await saveFilters([...font.filters, { name, kind: "list", glyphs: [...selection] }]);
    setActiveFilter(name);
  }

  async function saveFromDialog(saved: GlyphFilter) {
    const editing = filterDialog?.initial;
    const next = editing
      ? font.filters.map((f) => (f.name === editing.name ? saved : f))
      : [...font.filters, saved];
    await saveFilters(next);
    setFilterDialog(null);
    setActiveFilter(saved.name);
  }

  const renderFilter = (f: GlyphFilter) => (
    <li key={f.name} className="filter-item">
      <button className={`list-item${activeFilter === f.name ? " is-selected" : ""}`} onClick={() => setActiveFilter(activeFilter === f.name ? null : f.name)} title={f.kind === "list" ? t("List filter") : t("Smart filter")}>
        <span>{f.name}</span>
        <span className="list-meta">{f.kind !== "list" ? t("smart") : newLayout ? f.glyphs?.length ?? 0 : t("list")}</span>
      </button>
      <button type="button" className="icon-btn" aria-label={t("Edit filter {name}", { name: f.name })} onClick={() => setFilterDialog({ initial: f })}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /></svg>
      </button>
      <button type="button" className="icon-btn" aria-label={t("Delete filter {name}", { name: f.name })} onClick={() => saveFilters(font.filters.filter((x) => x.name !== f.name)).catch(() => {})}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </li>
  );

  const todoRow = (key: string, count: number) => (
    <li key={key}>
      <button className={`list-item${category === key ? " is-selected" : ""}`} onClick={() => { setCategory(key); setSubcategory(null); }}>
        <span>{categoryName(key)}</span>
        <span className="list-meta">{count}</span>
      </button>
    </li>
  );

  // The font's own Fit Curve range, if it has the parameter (SMO-482).
  const [fontRange, setFontRange] = useState<[number, number] | null>(null);
  useEffect(() => {
    let live = true;
    backend.paletteInfo().then((info) => { if (live) setFontRange(info.fitRange); }, () => {});
    return () => { live = false; };
  }, [font]);
  const fitRange = useFitRange(fontRange);

  // SMO-58: the palette works on the whole Font View selection.
  const selectedNames = font.glyphs.filter((g) => selection.has(g.name)).map((g) => g.name);
  const palette = selection.size > 0 && onBatchTransform && onBatchMetrics ? (
    <FontPalette count={selection.size} masters={font.masters.length}
      onTransform={(affine, origin, all) => onBatchTransform(selectedNames, affine, origin, all)}
      fit={onBatch && { range: fitRange, fromFont: !!fontRange, run: (action, all) => onBatch(fitOperation(action), all) }}
      onSetMetrics={(m, all) => onBatchMetrics(selectedNames, m, all)} />
  ) : null;

  const em = font.metrics.ascender - font.metrics.descender;
  // The grid and list get their menu and keys here rather than as props on a region
  // that isn't itself a control.
  const mainRef = useRef<HTMLElement>(null);
  // Ctrl+wheel, Ctrl+=, Ctrl+- and Ctrl+0: the cells in the grid, the cards on the board.
  const zoomRef = useZoomKeys((step: ZoomStep) => {
    if (mode === "grid") resizeCells(step ? Math.min(MAX_CELL, Math.max(MIN_CELL, cellSize + step * CELL_STEP)) : DEFAULT_CELL);
    else if (mode === "board") zoomBoard(step ? zoom + step * 25 : 100);
  }, { enabled: !center });
  const gridArea = useCallback((el: HTMLElement | null) => { mainRef.current = el; zoomRef(el); }, [zoomRef]);
  const onMenu = useEffectEvent(contextMenu);
  const onKeys = useEffectEvent(glyphKeys);
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const menuAt = (e: MouseEvent) => onMenu(e);
    const keys = (e: KeyboardEvent) => onKeys(e);
    el.addEventListener("contextmenu", menuAt);
    el.addEventListener("keydown", keys);
    // Ctrl+V works before anything in the grid has focus, such as in a window just switched to;
    // Ctrl+A, Esc and F6 do when nothing has focus.
    const pasteOutside = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const wanted = key === "v" || (e.target === document.body && (key === "a" || key === "escape" || key === "f6"));
      // Nor while a page covers the grid.
      if (!wanted || e.defaultPrevented || el.closest("[hidden]") || document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) return;
      onKeys(e);
    };
    window.addEventListener("keydown", pasteOutside);
    return () => { el.removeEventListener("contextmenu", menuAt); el.removeEventListener("keydown", keys); window.removeEventListener("keydown", pasteOutside); };
  }, []);

  // Enter opens the selected glyphs in Edit View tabs.
  function openKey(e: React.KeyboardEvent) {
    if (e.key === "Enter" && selection.size) {
      e.preventDefault();
      for (const g of font.glyphs) if (selection.has(g.name)) onOpenGlyph(g.name);
    }
  }

  const glyphInfo = (
    <>
      {one ? (
        <>
          <header className="inspector-head">
            <h2 className="k-title"><bdi>{one.name}</bdi></h2>
            <span className="k-caption muted">{[t(one.category), one.subcategory ? t(one.subcategory) : null, t(one.script), one.unicode ? `U+${one.unicode}` : t("unencoded")].filter(Boolean).join(" · ")}</span>
          </header>
          <section className="inspector-section">
            <div className="glyph-props-preview" aria-hidden="true">
              {one.svg ? (
                <svg viewBox={`${one.width / 2 - em / 2} ${-font.metrics.ascender} ${em} ${em}`}>
                  <path d={one.svg} transform="scale(1,-1)" />
                </svg>
              ) : <span className="glyph-placeholder">{one.character?.trim() ?? ""}</span>}
            </div>
            <button type="button" className="btn btn-primary edit-glyph" onClick={() => onOpenGlyph(one.name)}>{t("Edit glyph")} · Enter</button>
          </section>
          <section className="inspector-section" aria-label={t("Spacing")}>
            <h3 className="inspector-title">{t("Spacing")}</h3>
          <div className="metric-row">
            {([["lsb", "Left", one.lsb], ["width", "Width", one.width], ["rsb", "Right", one.rsb]] as const).map(([key, label, value]) => (
              <label key={key}>
                <span className="k-caption muted">{t(label)}</span>
                {onSetMetric && value !== null ? (
                  <input key={`${one.name}:${value}`} className="metric-input" type="number" defaultValue={Math.round(value)} aria-label={t(label)}
                    onBlur={(e) => { const v = Number(e.currentTarget.value); if (e.currentTarget.value !== "" && Number.isFinite(v) && v !== Math.round(value)) onSetMetric(one.name, key, v).catch(() => {}); }}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = String(Math.round(value)); e.currentTarget.blur(); } }} />
                ) : <output className="metric">{fmt(value)}</output>}
              </label>
            ))}
          </div>
          </section>
          <section className="inspector-section" aria-label={t("Glyph")}>
            <h3 className="inspector-title">{t("Glyph")}</h3>
            {onRenameGlyph && (
              <label className="field info-field">
                <span className="k-caption muted">{t("Name")}</span>
                <input key={one.name} id="glyph-name" className="text-input" defaultValue={one.name}
                  onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== one.name) onRenameGlyph(one.name, v); else e.currentTarget.value = one.name; }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = one.name; e.currentTarget.blur(); } }} />
              </label>
            )}
          {onSetUnicodes && (
            <label className="field info-field">
              <span className="k-caption muted">{t("Unicode")}</span>
              <input
                className="text-input k-code"
                value={uniDraft}
                placeholder={t("unencoded")}
                title={t("Type values like 0041 or U+0041, or the character itself; separate several with commas")}
                onChange={(e) => setUniDraft(e.target.value)}
                onBlur={commitUnicodes}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setUniDraft(oneUni); e.currentTarget.blur(); } }}
              />
            </label>
          )}
          {onSetTags && (
            <label className="field info-field">
              <span className="k-caption muted">{t("Tags")}</span>
              <input
                className="text-input"
                value={tagsDraft}
                placeholder={t("tag, tag")}
                onChange={(e) => setTagsDraft(e.target.value)}
                onBlur={commitTags}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />
            </label>
          )}
          {onSetGroups && (
            <div className="row info-groups">
              <label className="field">
                <span className="k-caption muted">{t("Left group")}</span>
                <input
                  className="text-input"
                  value={leftDraft}
                  onChange={(e) => setLeftDraft(e.target.value)}
                  onBlur={commitGroups}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                />
              </label>
              <label className="field">
                <span className="k-caption muted">{t("Right group")}</span>
                <input
                  className="text-input"
                  value={rightDraft}
                  onChange={(e) => setRightDraft(e.target.value)}
                  onBlur={commitGroups}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                />
              </label>
            </div>
          )}
          </section>
        </>
      ) : (
        <header className="inspector-head">
          <h2 className="k-subtitle">{selectedGlyphs.length > 1 ? tn(selectedGlyphs.length, "{n} glyph selected", "{n} glyphs selected") : t("No glyph selected")}</h2>
          {selectedGlyphs.length === 0 && <span className="k-caption muted">{t("Select a glyph to see its metrics.")}</span>}
        </header>
      )}
      {selectedGlyphs.length > 0 && (
        <section className="inspector-section">
      {selectedGlyphs.length > 0 && onSetExport && (
        <label className="check-row" title={t("Glyphs that aren't exported (such as parts used only as components) are left out of fonts")}>
          <input
            type="checkbox"
            checked={selectedGlyphs.every((g) => g.export)}
            ref={(el) => { if (el) el.indeterminate = selectedGlyphs.some((g) => g.export) && !selectedGlyphs.every((g) => g.export); }}
            onChange={(e) => onSetExport(selectedGlyphs.map((g) => g.name), e.target.checked)}
            aria-label={t("Export the selected glyphs")}
          />
          <span className="k-caption">{selectedGlyphs.length > 1 ? t("Export these glyphs") : t("Export this glyph")}</span>
        </label>
      )}
        </section>
      )}
      {selectedGlyphs.length > 0 && (
        <details className="inspector-advanced">
          <summary className="k-body-strong">{t("More")}</summary>
          <div className="inspector-section glyph-info">
            {one && <>
          {onSetDirection && (
            <label className="field info-field">
              <span className="k-caption muted">{t("Writing direction")}</span>
              <select className="select" value={one.direction ?? ""} aria-label={t("Writing direction")} onChange={(e) => { onSetDirection(one.name, e.target.value).catch(() => {}); }}>
                <option value="">{t("Automatic")}</option>
                <option value="LTR">{t("Left to right")}</option>
                <option value="RTL">{t("Right to left")}</option>
                <option value="BIDI">{t("Both directions")}</option>
              </select>
            </label>
          )}
          {onSetVertical && one.vertical && (
            <fieldset className="vertical-metrics" title={t("Spacing for vertical typesetting. Editing a value turns vertical metrics on for the font.")}>
              <legend className="k-caption muted">{t("Vertical metrics")}</legend>
              <div className="metric-row">
                {([["tsb", "TSB", one.vertical.tsb], ["advance", "Height", one.vertical.advance], ["bsb", "BSB", one.vertical.bsb]] as const).map(([key, label, value]) => (
                  <label key={key}>
                    <span className="k-caption muted">{t(label)}</span>
                    {value !== null ? (
                      <input key={`${one.name}:${key}:${value}`} className="metric-input" type="number" defaultValue={Math.round(value)} aria-label={t(label)}
                        onBlur={(e) => { const v = Number(e.currentTarget.value); if (e.currentTarget.value !== "" && Number.isFinite(v) && v !== Math.round(value)) onSetVertical(one.name, key, v).catch(() => {}); }}
                        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = String(Math.round(value)); e.currentTarget.blur(); } }} />
                    ) : <output className="metric">{fmt(value)}</output>}
                  </label>
                ))}
              </div>
              {one.vertical.own && (
                <button type="button" className="link-btn k-caption" onClick={() => { onSetVertical(one.name, "reset", null).catch(() => {}); }}>{t("Use the default vertical metrics")}</button>
              )}
            </fieldset>
          )}
          {onSetProductionName && (
            <label className="field info-field">
              <span className="k-caption muted">{t("Production name")}</span>
              <input
                className="text-input"
                value={prodDraft}
                placeholder={one.name}
                onChange={(e) => setProdDraft(e.target.value)}
                onBlur={commitProd}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />
            </label>
          )}
            </>}
      {selectedGlyphs.length > 0 && onSetColorLabel && <>
        <ColorLabelPicker caption="Colour label" current={selectedGlyphs.map((g) => g.colorLabel)} onPick={(c) => onSetColorLabel(selectedGlyphs.map((g) => g.name), null, c)} />
        <ColorLabelPicker caption="Layer colour" current={selectedGlyphs.map((g) => g.layerColorLabel)} onPick={(c) => onSetColorLabel(selectedGlyphs.map((g) => g.name), font.masterId, c)} />
      </>}
      {selectedGlyphs.length > 0 && onSetGlyphProperty && <GlyphPropertiesFields glyphs={selectedGlyphs} onSet={onSetGlyphProperty} />}
            {palette}
          </div>
        </details>
      )}
    </>
  );

  return (
    <div className={`fontview${mode === "list" ? " is-list" : ""}${mode === "guide" && !center ? " is-guide" : ""}`}>
      <aside className={`sidebar${newLayout ? " is-ruled" : ""}`} hidden={mode === "guide" && !center}>
        <div className="search">
          <SearchIcon />
          <input ref={searchRef} placeholder={newLayout ? t("Name, character or U+") : t("Search name, Unicode, character")} aria-label={t("Search name, Unicode, character")} value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="button" className={`search-regex${matchCase ? " is-on" : ""}`} aria-pressed={matchCase} disabled={useRegex}
            aria-label={t("Match case")} title={t("Match case")} onClick={() => setMatchCase(!matchCase)}>Aa</button>
          <button type="button" className={`search-regex${useRegex ? " is-on" : ""}`} aria-pressed={useRegex}
            aria-label={t("Search with a regular expression")} title={t("Search with a regular expression")}
            onClick={() => { const on = !useRegex; setUseRegex(on); try { localStorage.setItem("kernest.searchRegex", on ? "1" : "0"); } catch { /* not kept */ } }}>
            .*
          </button>
        </div>
        {searchError && <p className="notice notice-danger k-caption sidebar-notice" role="alert">{searchErrorMessage(searchError)}</p>}
        <SideHeading ruled={newLayout}>{newLayout ? t("Letters") : t("Categories")}</SideHeading>
        <ul className="list">
          <li>
            <button className={`list-item${category === "All" ? " is-selected" : ""}`} onClick={() => { setCategory("All"); setSubcategory(null); }}>
              <span>{t("All")}</span>
              <span className="list-meta">{font.glyphs.length}</span>
            </button>
          </li>
          {tree.map((node) => (
            <li key={node.category}>
              <button className={`list-item${category === node.category || alsoCategories.has(node.category) ? " is-selected" : ""}`} aria-expanded={node.subcategories.length ? openCategory === node.category : undefined}
                onClick={(e) => {
                  if (e.ctrlKey && category !== "All" && !SPECIAL_CATEGORIES.includes(category)) {
                    // Another category joins the ones shown, or leaves them.
                    setAlsoCategories((old) => { const next = new Set(old); if (!next.delete(node.category)) next.add(node.category); return next; });
                    return;
                  }
                  setAlsoCategories(new Set());
                  setCategory(node.category);
                  setSubcategory(null);
                  setOpenCategory(node.subcategories.length === 0 || openCategory === node.category ? null : node.category);
                }}>
                <span className="tree-label">
                  {node.subcategories.length > 0 && <span className={`tree-chevron${openCategory === node.category ? " is-open" : ""}`} aria-hidden="true" />}
                  {t(node.category)}
                </span>
                <span className="list-meta">{node.count}</span>
              </button>
              {openCategory === node.category && (
                <ul className="list list-nested">
                  {node.subcategories.map((s) => (
                    <li key={s.name}>
                      <button className={`list-item${category === node.category && subcategory === s.name ? " is-selected" : ""}`}
                        onClick={() => { setCategory(node.category); setSubcategory(s.name); }}>
                        <span>{t(s.name)}</span>
                        <span className="list-meta">{s.count}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {!newLayout && incompatibleCount > 0 && (
            <li>
              <button className={`list-item${category === "Incompatible" ? " is-selected" : ""}`} onClick={() => { setCategory("Incompatible"); setSubcategory(null); }}>
                <span>{t("Incompatible")}</span>
                <span className="list-meta">{incompatibleCount}</span>
              </button>
            </li>
          )}
          {!newLayout && warningCount > 0 && (
            <li>
              <button className={`list-item${category === "Interpolation warnings" ? " is-selected" : ""}`} onClick={() => { setCategory("Interpolation warnings"); setSubcategory(null); }}>
                <span>{t("Interpolation warnings")}</span>
                <span className="list-meta">{warningCount}</span>
              </button>
            </li>
          )}
        </ul>
        {newLayout && <>
          <SideHeading ruled>{t("Select similar")}</SideHeading>
          <div className="similar">
            <button type="button" className="btn btn-secondary btn-sm" disabled={!selection.size} onClick={() => { sameStem(); }}>{t("Same stem")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!selection.size} onClick={() => addSimilar(sameWidth(font.glyphs, selection))}>{t("Same width")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!selection.size} onClick={() => addSimilar(usesPart(font.glyphs, selection))}>{t("Uses this part")}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={selectNotDrawn}>{t("Not drawn yet")}</button>
            <p className="k-caption muted" role="status">{similarNote?.of === selection ? similarNote.text : selection.size ? "" : t("Select a glyph to find others like it.")}</p>
          </div>
          <SideHeading ruled>{t("To do")}</SideHeading>
          <ul className="list">
            {todoRow("Not drawn", font.glyphs.length - drawn)}
            {todoRow("Incompatible", incompatibleCount)}
            {todoRow("Spacing out of date", staleSpacing)}
            {warningCount > 0 && todoRow("Interpolation warnings", warningCount)}
          </ul>
        </>}
        {colorCounts.length > 0 && <>
          <SideHeading ruled={newLayout}>{t("Colours")}</SideHeading>
          <ul className="list">
            {colorCounts.map(([k, { label, n }]) => (
              <li key={k}>
                <button className={`list-item${colorFilter === k ? " is-selected" : ""}`} aria-pressed={colorFilter === k} onClick={() => setColorFilter(colorFilter === k ? null : k)}>
                  <span className="color-label-name"><span className="color-swatch" style={{ background: labelCss(label) }} aria-hidden="true" />{t(labelName(label))}</span>
                  <span className="list-meta">{n}</span>
                </button>
              </li>
            ))}
          </ul>
        </>}
        <SideHeading ruled={newLayout} action={onAddGlyphs && <button type="button" className="link-btn k-caption" aria-label={t("Add Glyphs…")} onClick={onAddGlyphs}>{t("Add")}</button>}>{t("Languages")}</SideHeading>
        <ul className="list">
          {languages.map((l) => (
            <li key={l.language} className="language-item">
              <button className={`list-item${openLanguage === l.language ? " is-selected" : ""}`} aria-expanded={openLanguage === l.language} onClick={() => setOpenLanguage(openLanguage === l.language ? null : l.language)}>
                <span>{t(l.language)}</span>
                <span className="list-meta">{l.present} / {l.total}</span>
              </button>
              {openLanguage === l.language && (
                <div className="language-missing">
                  {missing.length ? (
                    <>
                      <p className="k-caption muted">{tn(missing.length, "{n} glyph missing", "{n} glyphs missing")}</p>
                      <div className="missing-list">
                        {missing.map((m) => {
                          const ch = String.fromCodePoint(parseInt(m.unicode, 16));
                          return <span key={m.name} className="missing-chip" title={`${m.name} · U+${m.unicode}`}>{ch.trim() ? ch : m.name}</span>;
                        })}
                      </div>
                      {onAddMissing && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAddMissing(l.language).catch(() => {})}>{t("Add Missing")}</button>
                      )}
                    </>
                  ) : (
                    <p className="k-caption muted">{t("Nothing missing")}</p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {languageError && <p className="notice notice-danger k-caption sidebar-notice">{languageError}</p>}
        {onSetFilters && (
          <>
            <SideHeading ruled={newLayout} action={<button type="button" className="icon-btn" aria-label={t("Add a filter")} title={t("Add a filter")} aria-haspopup="menu"
              onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setFilterMenu({ x: r.left, y: r.bottom, from: e.currentTarget }); }}>+</button>}>
              {newLayout ? t("My filters") : t("Filters")}
            </SideHeading>
            <ul className="list">
              {filterGroups.loose.map(renderFilter)}
              {filterGroups.folders.map((folder) => (
                <li key={`folder:${folder.name}`}>
                  <div className="filter-item">
                    <button type="button" className="list-item" aria-expanded={openFolder === folder.name}
                      onClick={() => setOpenFolder(openFolder === folder.name ? null : folder.name)}>
                      <span className="tree-label">
                        <span className={`tree-chevron${openFolder === folder.name ? " is-open" : ""}`} aria-hidden="true" />
                        {folder.name}
                      </span>
                      <span className="list-meta">{folder.filters.length}</span>
                    </button>
                    <button type="button" className="icon-btn" aria-label={t("Delete folder {name}", { name: folder.name })}
                      onClick={() => saveFilters(font.filters.map((x) => (x.folder?.trim() === folder.name ? { ...x, folder: undefined } : x))).catch(() => {})}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </button>
                  </div>
                  {openFolder === folder.name && <ul className="list list-nested">{folder.filters.map(renderFilter)}</ul>}
                </li>
              ))}
            </ul>
            {newLayout ? (font.filters.length === 0 && <p className="k-caption muted side-hint">{t("Save a search or a selection to find it again.")}</p>) : (
            <div className="sidebar-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilterDialog({ initial: null })}>{t("New Filter…")}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={selection.size === 0} onClick={() => saveSelectionAsList().catch(() => {})}>{t("Save Selection as List")}</button>
            </div>
            )}
            {filterError && <p className="notice notice-danger k-caption sidebar-notice">{filterError}</p>}
          </>
        )}
        <span className="spacer" />
      </aside>
      <main className="grid-area" ref={gridArea}>
        {center ?? (<>
        <div className="grid-header">
          <div className="grid-title" title={newLayout ? [tn(shown.length, "{n} glyph", "{n} glyphs"), shownScript ? t(shownScript) : null].filter(Boolean).join(" · ") : undefined}>
            <h2 className="k-subtitle">{activeFilter ?? (category === "All" ? t("All glyphs") : categoryName(category))}</h2>
            {!newLayout && <span className="k-caption muted">{tn(shown.length, "{n} glyph", "{n} glyphs")}{shownScript ? ` · ${t(shownScript)}` : ""}</span>}
          </div>
          <div className="drawn-progress">
            <span className="k-caption muted">{t("{drawn} of {total} drawn", { drawn, total: font.glyphs.length })}</span>
            {!newLayout && <progress max={Math.max(1, font.glyphs.length)} value={drawn} aria-label={t("Glyphs drawn")} />}
          </div>
          <span className="spacer" />
          {mode === "board" && (
            <div className="board-zoom" role="group" aria-label={t("Zoom")}>
              <button type="button" className="icon-btn" aria-label={t("Zoom out")} title={t("Zoom out")} disabled={zoom <= 50} onClick={() => zoomBoard(zoom - 25)}>−</button>
              <output className="k-caption">{zoom}%</output>
              <button type="button" className="icon-btn" aria-label={t("Zoom in")} title={t("Zoom in")} disabled={zoom >= 300} onClick={() => zoomBoard(zoom + 25)}>+</button>
            </div>
          )}
          {mode === "grid" && (
            <label className="cell-size">
              <span className="k-caption muted">{t("Size")}</span>
              <input type="range" min={MIN_CELL} max={MAX_CELL} step={4} value={cellSize} onChange={(e) => resizeCells(Number(e.target.value))} aria-label={t("Cell size")} />
            </label>
          )}
          {!newLayout && (
            <label className="check-row" title={t("Show suffixed glyphs such as a.sc right after their base glyph")}>
              <input type="checkbox" checked={alternatesNext} onChange={(e) => showAlternatesNext(e.target.checked)} />
              <span className="k-caption">{t("Alternates next to base")}</span>
            </label>
          )}
          <fieldset className="segmented" aria-label={t("Glyphs layout")}>
            <button type="button" className={`segment${mode === "grid" ? " is-selected" : ""}`} aria-pressed={mode === "grid"} onClick={() => switchMode("grid")}>{t("Grid")}</button>
            <button type="button" className={`segment${mode === "list" ? " is-selected" : ""}`} aria-pressed={mode === "list"} onClick={() => switchMode("list")}>{t("List")}</button>
            {newLayout && <button type="button" className={`segment${mode === "board" ? " is-selected" : ""}`} aria-pressed={mode === "board"} onClick={() => switchMode("board")}>{t("Board")}</button>}
            {newLayout && <button type="button" className={`segment${mode === "guide" ? " is-selected" : ""}`} aria-pressed={mode === "guide"} onClick={() => switchMode("guide")}>{t("Guide")}</button>}
          </fieldset>
          {(onBatch || onRenameGlyphs) && mode !== "guide" && <BatchMenu count={selection.size} masters={font.masters.length} onRun={onBatch} onRename={onRenameGlyphs}
            compact={newLayout} toggle={newLayout ? { label: t("Alternates next to base"), checked: alternatesNext, onChange: showAlternatesNext } : undefined} />}
          {onAddGlyphs && <button type="button" className="btn btn-primary btn-sm" onClick={onAddGlyphs}>{t("Add Glyphs…")}</button>}
        </div>
        {newLayout && glyphActions && selection.size > 0 && mode !== "guide" && (
          <GlyphSelectionBar count={selection.size}
            onEdit={() => glyphActions.editTogether(namesInOrder(selection))}
            onType={() => glyphActions.typeWith(namesInOrder(selection))}
            onBuildAccents={onBatch && (() => onBatch("create-composite"))}
            onSetAnchors={onBatch && (() => onBatch("set-anchors"))}
            onRename={() => rename(namesInOrder(selection))}
            onDuplicate={() => glyphActions.duplicate(namesInOrder(selection))}
            onCopy={(b) => barMenu(b, true)}
            onDelete={() => glyphActions.remove(namesInOrder(selection))}
            onMore={(b) => barMenu(b, false)} />
        )}
        {mode === "guide" ? (
          <GlyphGuide font={font} onChanged={onStems} onOpen={onOpenGlyph} onAdd={onAddNamed} onSetMetric={onSetMetric} onClose={() => switchMode("grid")} />
        ) : ordered.length ? (
          mode === "list" ? (
            <GlyphListView key={String(newLayout)} newLayout={newLayout} glyphs={ordered} allNames={allGlyphNames} metrics={font.metrics} selection={selection} onSelect={select} onOpen={onOpenGlyph} onEdit={listEdit} onSetExport={(names, on) => onSetExport?.(names, on)} dragProps={dragProps} dragName={dragName} dropName={dropName} imageDropTarget={imageDropTarget} />
          ) : mode === "board" ? (
            <GlyphBoard groups={groups} font={font} zoom={zoom} selection={selection} showImage={showImage} imageDropTarget={imageDropTarget}
              dragProps={dragProps} dragName={dragName} dropName={dropName} onSelect={select} onOpen={onOpenGlyph} onKeyDown={openKey} />
          ) : (
          <VirtualGrid glyphs={ordered} cellSize={cellSize} onKeyDown={openKey} renderCell={(g) => (
            <GlyphCell key={g.name} showImage={showImage} glyph={g} font={font} selected={selection.has(g.name)} onSelect={(e) => select(g, e)} onOpen={() => onOpenGlyph(g.name)} drag={dragProps(g.name)} dragging={dragName === g.name} drop={(dropName === g.name && dragName !== g.name) || imageDropTarget === g.name} />
          )} />
          )
        ) : (
          font.glyphs.length === 0 ? (
            <div className="empty">
              <div className="empty-art">Aa</div>
              <p className="k-subtitle">{t("This font has no glyphs yet")}</p>
              <p className="k-body muted">{t("Add glyphs by name or character, or start from glyph sets.")}</p>
              {onAddGlyphs && <button className="btn btn-primary" onClick={onAddGlyphs}>{t("Add Glyphs…")}</button>}
            </div>
          ) : (
            <div className="empty">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="empty-icon" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
              <p className="k-subtitle">{query.trim() ? t("No glyphs match “{query}”", { query }) : t("No glyphs here")}</p>
              {(category !== "All" || activeFilter || colorFilter !== null) && (
                <p className="k-caption muted">{t("Showing: {what}", { what: activeFilter ?? categoryName(category) })}</p>
              )}
              <div className="row">
                <button className="btn btn-primary" onClick={() => { setQuery(""); setCategory("All"); setActiveFilter(null); setColorFilter(null); }}>{t("Clear search & filters")}</button>
                {onAddNamed && /^[A-Za-z_.][A-Za-z0-9_.\-]*$/.test(query.trim()) && (
                  <button className="btn btn-secondary" onClick={() => { const name = query.trim(); setQuery(""); setCategory("All"); setActiveFilter(null); onAddNamed(name); }}>
                    {t("Add “{name}” as a new glyph", { name: query.trim() })}
                  </button>
                )}
              </div>
            </div>
          )
        )}
        </>)}
      </main>
      <aside className="glyph-props" aria-label={t("Glyph Properties")} hidden={mode === "guide" && !center}>
        {newLayout ? (
          <GlyphPanel font={font} glyphs={selectedGlyphs} allMasters={allMasters} onAllMasters={setAllMasters} effects={effects}
            fit={{ range: fitRange, fromFont: !!fontRange }} onOpen={onOpenGlyph} onBatch={onBatch} onBatchTransform={onBatchTransform} onStems={onStems}
            onBatchMetrics={onBatchMetrics} onSetMetric={onSetMetric} onSetGroups={onSetGroupsMany} onSetTags={onSetTagsMany} onUpdateInfo={onUpdateGlyphInfo} onSetExport={onSetExport}
            onSetColorLabel={onSetColorLabel} onRenameGlyph={onRenameGlyph} onSetUnicodes={onSetUnicodes} onSetProductionName={onSetProductionName}
            onSetDirection={onSetDirection} onSetVertical={onSetVertical} onSetGlyphProperty={onSetGlyphProperty} />
        ) : glyphInfo}
      </aside>
      <footer className="statusbar k-caption">
        <span>{t("{selected} selected · {shown} shown · {total} total · {drawn} drawn", { selected: selection.size, shown: shown.length, total: font.glyphs.length, drawn })}</span>
        <span className="spacer" />
        <span>{t("Master: {master}", { master: font.masters.find((m) => m.id === font.masterId)?.name ?? "" })} · {font.path ?? t("Not saved yet")}</span>
      </footer>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("Glyph")} items={menu.copyOnly ? copyMenu(menu.names) : glyphMenu(menu.names)} onClose={closeMenu} />}
      {filterMenu && <ContextMenu x={filterMenu.x} y={filterMenu.y} label={t("Add a filter")} onClose={closeFilterMenu} items={[
        { label: t("New Filter…"), onSelect: () => setFilterDialog({ initial: null }) },
        { label: t("Save Selection as List"), disabled: selection.size === 0, onSelect: () => { saveSelectionAsList().catch(() => {}); } },
      ]} />}
      {filterDialog && onSetFilters && (
        <SmartFilterDialog key={filterDialog.initial?.name ?? ""} beside={newLayout} initial={filterDialog.initial} folders={filterGroups.folders.map((f) => f.name)} onCancel={() => setFilterDialog(null)} onSave={saveFromDialog} />
      )}
    </div>
  );
}
