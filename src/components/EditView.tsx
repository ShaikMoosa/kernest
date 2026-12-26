import { askUser } from "../lib/confirm";
import { corners, cropTo, imageBounds, resize, rotate, shownPart, toImage, transformImage } from "../lib/imageTransform";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { componentMatrix, componentParts, endNear, featureT, insertOnSegment, joinEnds, mirrorHandle, nearestT, nudgeProportional, openAt } from "../lib/pathGestures";
import { TextGlyphList } from "./TextGlyphList";
import { useSimpleMode } from "../lib/mode";
import { boxPoint, boxValue, showHandle } from "../lib/smartBox";
import { timing } from "../lib/hoiTiming";
import { type PluginInfo, type PluginParams, backend, errorMessage, type CloudMark, type Compatibility, type GlyphUse, type AlignOp, type Annotation, type HoiKind, type NodeRef, type TtHint, type TtPreview, type TtIntent, type HoiView, type GlyphPicture, type ImageData, type LayerImage, type PathPart, type SmartHandle, type Axis, type BackgroundEdit, type ComponentEdit, type ComponentView, type DocStatus, type DrawItem, type ExtraNode, type Guide, type Hint, type ColorStroke, type LayerInfo, type LayerView, type Measurement, type MetricName, type Paint, type PaletteInfo, type PathEditOperation, type Selection, type SmartAxis, type TextItem } from "../lib/backend";
import { gridLines, xLineFor } from "../lib/displayGrid";
import { VariationPreview } from "./VariationPreview";
import { LayerDialog, type LayerDialogMode } from "./LayerDialog";
import { SmartDialog, type SmartDialogMode, type SmartSettings } from "./SmartDialog";
import {
  clonePaths, deleteSelection, ellipsePath, handleOwner, isOn, moveSelection, mulAffine, nodeKey, ORIGIN_LABELS, originPoint, parseKey, pathsToSvg, rectPath, svgBounds,
  type Bounds, type EditNode, type EditPath, penPoints, pointAt, type PenPoint, type StrokeCap,
} from "../lib/outline";
import { AddIcon, CloseIcon, SearchIcon } from "./Icons";
import { LeftRail } from "./LeftRail";
import { pickImage, pickPng, pickSvgDrawing } from "../lib/desktop";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { t, tn, translateMessage } from "../lib/i18n";
import { poleName } from "../lib/poleName";
import { magneticSnap } from "../lib/snap";
import { handleInfo, referencePoint, scaleSelection, selectedBounds, selectionCounts, setHandleLength, setHandleOffset, twoPointDistance } from "../lib/infoMeasure";
import { classifyHeight, zoneRange, type ZoneMark } from "../lib/zones";
import { combineSelection, extendLasso, insidePolygon, isLassoClick, selectModeFor, type LassoPt, type SelectMode } from "../lib/lasso";
import { ColorGlyph } from "./ColorGlyph";
import { GradientKnobs } from "./GradientKnobs";
import { canMake, canTriple, clearTriple, hasHint, hintsFor, indexOfHint, makeDelta, makeHints, makeTriple, MARKER_ON_NODE, pickNode, removeHint, reverseHint } from "../lib/ttHints";
import { TtPanel, type TtChoice } from "./TtPanel";
import { PaintDialog } from "./PaintDialog";
import { PixelPreviewPanel } from "./PixelPreviewPanel";
import { PreviewDock } from "./PreviewPane";
import { guideAngle, guideShows } from "../lib/guides";
import { defaultPreviewText } from "../lib/previewPane";
import { ContextMenu } from "./ContextMenu";
import type { MenuItem } from "./TitleBar";
import { HANDLES, gaps, handlePoint, resizeFor, rotatePoint, turnBy } from "../lib/shapeBox";
import { PluginPalettes } from "./PluginPalettes";
import { EditToolbar, TOOLS, ViewControls, toolKey, toolName, type Tool } from "./EditToolbar";
import { loadPreset, subscribePreset } from "../lib/preset";
import { formatDistance, guideSegment, rulerAngle } from "../lib/measureLine";
import { MeasureLabels } from "./MeasureLabels";
import { CanvasScrollBars } from "./CanvasScrollBars";
import { boundsOf } from "../lib/scrollBars";
import { ARROW_LENGTH, annotationExtent, annotationHandle, dragHandle, moveAnnotations, noteBox, removeAnnotations, segmentDistance } from "../lib/annotations";
import { inflectionPoints, zoomToRect, zoomView } from "../lib/editTools";
import { deleteKeepingShape, deleteSegments, wholePaths, withCopies } from "../lib/eraseNodes";
import { fitStroke } from "../lib/pencil";
import { currentTension, fitCurves, presetKey, selectionSpan, stemMatches, tensionPresets, type FitAction } from "../lib/fitTension";
import { useFitRange } from "../lib/fitRange";
import { FitCurveControls } from "./FitCurveControls";
import { DimensionsNotepad } from "./DimensionsNotepad";
import { allNodeKeys, clickNode, hitSegment, invertNodeSelection, keepSelectionOnSwitch, lineToCurve, movePointsOnly, nudgeStep, panTo, pathNodeKeys, penDown, penDrag, penInHandle, segmentKeys, stepPoint, toggleSmooth, wheelPan, type Segment } from "../lib/editTools";
import { MasterOverlay } from "./MasterOverlay";
import { ShapeOrderDialog } from "./ShapeOrderDialog";
import { labelName } from "../lib/colorLabels";
import { getVisibleOrder, neighbourGlyph } from "../lib/visibleOrder";
import { glyphText, glyphUnder, spacingControls, type LineGlyph } from "../lib/lineEdit";
import { MetricField } from "./MetricField";
import { PsHintLayer } from "./PsHintLayer";
import { PsHintPanel } from "./PsHintPanel";
import { linkHints, unlinked } from "../lib/psHints";

type AnnotSub = "select" | Annotation["kind"];
interface Pt { x: number; y: number }
interface View { s: number; ox: number; oy: number }
/** A component as drawn: the server's outline plus a live offset while dragging. */
interface Comp extends ComponentView { dx: number; dy: number }
type GuideScope = "local" | "global";
interface GuideRef { scope: GuideScope; index: number }

const SELECT_SHAPE_KEY = "kernest.selectShape";
/** Height the floating tool bar takes at the bottom of the canvas, with its margin (px). */
const TOOLBAR_SPACE = 88;
function storedSelectShape(): "rect" | "lasso" {
  try { return localStorage.getItem(SELECT_SHAPE_KEY) === "lasso" ? "lasso" : "rect"; } catch { return "rect"; }
}

/** The Transform panel's align and distribute buttons: operation, label, icon. */
const ALIGN_BUTTONS: [AlignOp, string, React.ReactNode][] = [
  ["left", "Align left", <><path d="M4 3v18" /><rect x="7" y="6" width="11" height="4" rx="1" /><rect x="7" y="14" width="7" height="4" rx="1" /></>],
  ["h-center", "Align centres horizontally", <><path d="M12 3v18" /><rect x="5" y="6" width="14" height="4" rx="1" /><rect x="8" y="14" width="8" height="4" rx="1" /></>],
  ["right", "Align right", <><path d="M20 3v18" /><rect x="6" y="6" width="11" height="4" rx="1" /><rect x="10" y="14" width="7" height="4" rx="1" /></>],
  ["top", "Align top", <><path d="M3 4h18" /><rect x="6" y="7" width="4" height="11" rx="1" /><rect x="14" y="7" width="4" height="7" rx="1" /></>],
  ["v-center", "Align middles vertically", <><path d="M3 12h18" /><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="8" width="4" height="8" rx="1" /></>],
  ["bottom", "Align bottom", <><path d="M3 20h18" /><rect x="6" y="6" width="4" height="11" rx="1" /><rect x="14" y="10" width="4" height="7" rx="1" /></>],
  ["distribute-h", "Distribute horizontally (equal gaps)", <><path d="M3 4v16M21 4v16" /><rect x="6" y="8" width="3" height="8" rx="1" /><rect x="15" y="8" width="3" height="8" rx="1" /><rect x="10.5" y="8" width="3" height="8" rx="1" /></>],
  ["distribute-v", "Distribute vertically (equal gaps)", <><path d="M4 3h16M4 21h16" /><rect x="8" y="6" width="8" height="3" rx="1" /><rect x="8" y="10.5" width="8" height="3" rx="1" /><rect x="8" y="15" width="8" height="3" rx="1" /></>],
];

/** The Transform panel's boolean buttons: operation, label, icon (two overlapping squares). */
const BOOLEAN_BUTTONS: ["union" | "subtract" | "intersect", string, React.ReactNode][] = [
  ["union", "Union: merge the selected paths (all paths when none is selected)", <path d="M4 4h10v6h6v10H10v-6H4z" fill="currentColor" fillOpacity="0.35" />],
  ["subtract", "Subtract: take the selected paths away from the others (the frontmost when none is selected)", <><path d="M4 4h10v6h-4v4H4z" fill="currentColor" fillOpacity="0.35" /><rect x="10" y="10" width="10" height="10" strokeDasharray="2 2" /></>],
  ["intersect", "Intersect: keep where the selected paths overlap the others", <><rect x="4" y="4" width="10" height="10" strokeDasharray="2 2" /><rect x="10" y="10" width="10" height="10" strokeDasharray="2 2" /><rect x="10" y="10" width="4" height="4" fill="currentColor" fillOpacity="0.6" /></>],
];

const HIT = 7; // px
const EDGE = 10; // px strip at the canvas border: dragging from it pulls out a new guide

/** Commands sent from the app menus to the active Edit View. */
export type EditCommand = "add-component" | "cut" | "copy" | "paste" | "correct-direction" | "add-extremes" | "add-inflections" | "remove-overlap" | "to-cubic" | "to-quadratic"
  | "edit-background" | "to-background" | "add-to-background" | "swap-background" | "clear-background"
  | "open-corner" | "reconnect-nodes" | "connect-nodes" | "close-open-paths" | "make-node-first" | "reverse-contours" | "tidy-up" | "round-coordinates"
  | "harmonize" | "super-smooth" | "align-selection" | "component-from-selection" | "union" | "subtract" | "intersect" | "focus-path" | "clear-focus"
  | "select-all" | "deselect-all" | "invert-selection" | "zoom-in" | "zoom-out" | "zoom-fit" | "zoom-actual" | "zoom-selection" | "duplicate" | "delete" | "delete-open" | "shape-order" | "copy-svg";
export const sendEditCommand = (name: EditCommand) => window.dispatchEvent(new CustomEvent("kernest:edit", { detail: name }));

// Clipboard shared by all Edit View tabs; also mirrored to the system clipboard as JSON.
const CLIP_MARK = "kernest-clipboard/1";
let clipboard: { paths: EditPath[]; components: ComponentEdit[] } | null = null;

/** Kernest's own copy, when that is what the clipboard text holds. */
function ownClip(text: string): NonNullable<typeof clipboard> | null {
  try {
    const data = JSON.parse(text);
    if (data?.format === CLIP_MARK && Array.isArray(data.paths) && Array.isArray(data.components)) return data;
  } catch {
    // Not our data.
  }
  return null;
}

function writeClipboard(data: NonNullable<typeof clipboard>) {
  clipboard = data;
  navigator.clipboard?.writeText(JSON.stringify({ format: CLIP_MARK, ...data })).catch(() => {});
}

const toEdit = (c: Comp): ComponentEdit => {
  const t = [...c.transform];
  t[4] += c.dx;
  t[5] += c.dy;
  return { base: c.base, transform: t, smart: c.smart, align: c.align, anchor: c.anchor, locked: c.locked };
};
// A figure (`one`, `twosuperior`, `zero.numr`) can move up or down and stay aligned:
// alignment only places it sideways (SMO-496).
const FIGURE = /^(zero|one|two|three|four|five|six|seven|eight|nine)(superior|inferior)?(\.|$)/;
const movedByHand = (c: Comp, dx: number, dy: number): Comp => ({ ...c, dx: c.dx + dx, dy: c.dy + dy, align: c.align && dx === 0 && FIGURE.test(c.base) });
const fromView = (cs: ComponentView[]): Comp[] => cs.map((c) => ({ ...c, dx: 0, dy: 0 }));
const middle = (b: { minX: number; maxX: number; minY: number; maxY: number } | null) => (b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : null);

/** Picker for Glyph › Add Component, also used to list the glyphs that use this one. */
function ComponentPicker({ names, exclude, onPick, onCancel, title, offerAllMasters }: { names: string[]; exclude: string; onPick: (name: string, allMasters: boolean) => void; onCancel: () => void; title?: string; offerAllMasters?: boolean }) {
  const [q, setQ] = useState("");
  const [allMasters, setAllMasters] = useState(false);
  const [index, setIndex] = useState(0);
  const shown = useMemo(() => {
    const raw = q.trim();
    const s = raw.toLowerCase();
    // Exact name first (case-sensitive, then not), then prefix matches, then other matches; stable within groups.
    const rank = (n: string) => (n === raw ? 0 : n.toLowerCase() === s ? 1 : n.toLowerCase().startsWith(s) ? 2 : 3);
    return names
      .filter((n) => n !== exclude && (!s || n.toLowerCase().includes(s)))
      .map((n, i) => [n, rank(n), i] as const)
      .sort((a, b) => a[1] - b[1] || a[2] - b[2])
      .map(([n]) => n)
      .slice(0, 200);
  }, [names, exclude, q]);
  useEffect(() => setIndex(0), [q]);
  return (
    <div className="scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog dialog-sm" role="dialog" aria-modal="true" aria-labelledby="add-comp-title">
        <header className="dialog-header">
          <h2 id="add-comp-title" className="k-subtitle">{title ?? t("Add Component")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <label className="search">
            <SearchIcon />
            <input autoFocus placeholder={t("Glyph name")} value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { setIndex((i) => Math.min(i + 1, shown.length - 1)); e.preventDefault(); }
                else if (e.key === "ArrowUp") { setIndex((i) => Math.max(i - 1, 0)); e.preventDefault(); }
                else if (e.key === "Enter" && shown[index]) onPick(shown[index], allMasters);
                else if (e.key === "Escape") onCancel();
              }} />
          </label>
          <ul className="picker-list" role="listbox" aria-label={t("Glyphs")}>
            {shown.map((n, i) => (
              <li key={n} role="option" aria-selected={i === index}>
                <button className={`list-item${i === index ? " is-selected" : ""}`} onClick={() => onPick(n, allMasters)} onMouseEnter={() => setIndex(i)}><bdi>{n}</bdi></button>
              </li>
            ))}
            {shown.length === 0 && <li className="k-caption muted">{t("No glyph matches “{query}”.", { query: q })}</li>}
          </ul>
          {offerAllMasters && (
            <label className="check-row">
              <input type="checkbox" checked={allMasters} onChange={(e) => setAllMasters(e.target.checked)} />
              <span className="k-caption">{t("Add to all masters")}</span>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}

interface Props {
  glyph: string;
  masterId: string;
  /** Bumped by the app when the layer changed elsewhere (undo/redo). */
  version: number;
  /** How many masters the font has, for "Add to all masters". */
  masterCount: number;
  active: boolean;
  /** All glyph names and widths in the font, for Add Component. */
  glyphs: { name: string; width: number; script?: string }[];
  onCommitted: (status: DocStatus) => void; /** A change that adds glyphs (the pixel glyph): the app reloads the font. */ onStructureChanged?: (s: DocStatus) => unknown;
  onDrawn?: () => void;
  handleSize?: "small" | "medium" | "large";
  onError: (e: unknown) => void;
  /** Non-fatal notices, e.g. an edit that only reached the current master. */
  onWarning?: (text: string) => void;
  /** View › Show Metrics: metric lines, labels and the advance box. */
  showMetrics?: boolean;
  /** View › Show Anchors: anchor diamonds and their names. */
  showAnchors?: boolean;
  /** View › Show Nodes: points and their handles. */
  showNodes?: boolean;
  /** View › Show Guides: local and global guides. */
  showGuides?: boolean;
  /** Alignment zone bands and the node highlights for metric lines and zones. */
  showZones?: boolean;
  /** Screen pixels within which a dragged node snaps (0: off). */
  snapDistance?: number;
  /** View › Show Background: the background drawing behind the outline. */
  showBackground?: boolean;
  /** View › Show Hints: PostScript hint bands. */
  showHints?: boolean;
  /** View › Show Info: the info box at the top of the sidebar. */
  showInfo?: boolean;
  /** View › Fill Preview: a solid glyph while the Hand or Zoom tool is out. */
  fillPreview?: boolean;
  /** View › Show Background Nodes. */
  showBackgroundNodes?: boolean;
  /** View › Show Image: the layer's placed image (always shown for empty glyphs). */
  showImage?: boolean;
  /** View › Show Annotations: review notes on the canvas. */
  showAnnotations?: boolean;
  /** View › Show Bounding Box: a dashed box around the drawing. */
  showBoundingBox?: boolean;
  /** View › Show Master Compatibility (Handbook 10.5.4). */
  showCompatibility?: boolean;
  /** View › Show Inflections: marks where curves change the direction they bend (SMO-46). */
  showInflections?: boolean;
  /** View › Show Extra Nodes: where paths cross; corner components can go there (SMO-62). */
  showExtraNodes?: boolean;
  /** View › Show Mark Cloud: the marks that attach to the selected anchor. */
  showMarkCloud?: boolean;
  /** View › Show All Masters (Handbook 10.8.1). */
  showAllMasters?: boolean;
  /** Edit › Keep Layer Selection in Sync (Handbook 10.8.2): keep the selection when switching layers. */
  keepSelectionSync?: boolean;
  /** View › Show Sidebar: the Transform/Hints/Pixel preview column. */
  showSidebar?: boolean;
  onToggleSidebar?: () => void;
  /** Toolbar view toggles (Nodes, Metrics, Anchors, Guides, Background), shared with the View menu. */
  onToggleView?: (view: "nodes" | "metrics" | "anchors" | "guides" | "background" | "zones" | "backgroundNodes" | "snapBackground") => void;
  /** Nodes also snap to the shown background's points. */
  snapToBackground?: boolean;
  onAssignBackground?: () => void;
  onClearBackgrounds?: () => void;
  /** The current master's id; `masterId` differs when a brace or bracket layer is open. */
  masterKey?: string;
  /** Switches this tab to another layer (a layer key). */
  onPickLayer?: (key: string) => void;
  /** Enabled reporter plug-ins; their drawing is overlaid on the canvas. */
  reporters?: string[];
  /** Palette plug-ins for the side panel, and tool plug-ins for the tool bar (SMO-476). */
  palettes?: PluginInfo[];
  pluginTools?: string[];
  /** Runs a palette or tool plug-in on this glyph. */
  onPluginRun?: (name: string, params: PluginParams, glyph: string, masterId: string) => Promise<void>;
  /** The glyph's own properties, shown in the inspector when nothing is selected. */
  glyphSection?: React.ReactNode;
  /** An align or distribute button moved something; offers Undo. */
  onAligned?: (message: string) => void;
  /** View › Show Preview: the preview pane under the canvas (SMO-36). */
  showPreview?: boolean;
  onTogglePreview?: () => void;
  /** The pane's text, kept by the app per glyph tab. */
  previewText?: string;
  onPreviewText?: (text: string) => void;
  onOpenPreviewWindow?: () => void;
  onOpenGlyph?: (name: string) => void;
  /** Opens the keyboard shortcuts. */
  onHelp?: () => void;
  /** The rest of the line of text, placed around this glyph (SMO-463). */
  around?: LineGlyph[];
  /** A double-click on another glyph of the line. */
  onPickAround?: (at: { line: number; index: number }) => void;
  /** T, or Esc with nothing to cancel: back to typing. */
  onTextMode?: () => void;
  /** The canvas position to open at, and where it is now. */
  startView?: View;
  onView?: (view: View) => void;
}

/** S05 · Edit View — draw and edit one glyph layer. */
/** Why a component is drawn as a placeholder (SMO-88): the backend says so, and a
 * base missing from the glyph list counts too while the layer catches up. */
function placeholderOf(c: ComponentView, glyphNames: Set<string>): ComponentView["placeholder"] {
  return c.placeholder ?? (glyphNames.has(c.base) ? undefined : "missing");
}

/** SMO-72 part 4 · The pixels of a hinted outline (pixel units, y down): on where
 * the outline covers at least half of the pixel, as the Pixel preview panel draws
 * them. */
function pixelCells(preview: TtPreview): { cells: [number, number][]; left: number; right: number; top: number; bottom: number } | null {
  const left = -4, right = Math.ceil(preview.advance) + 4;
  const top = -Math.ceil(preview.ppem * 1.5), bottom = Math.ceil(preview.ppem * 0.6);
  const canvas = document.createElement("canvas");
  canvas.width = right - left;
  canvas.height = bottom - top;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.translate(-left, -top);
  ctx.fill(new Path2D(preview.hinted));
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const cells: [number, number][] = [];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (data[(y * canvas.width + x) * 4 + 3] >= 128) cells.push([x + left, y + top]);
    }
  }
  return { cells, left, right, top, bottom };
}

/** An anchor's shape says where it sits: a diamond exactly on a metric line, a square
 * in an alignment zone, a circle anywhere else. */
function AnchorMark({ at, shape, className }: { at: { x: number; y: number }; shape: ZoneMark; className: string }) {
  if (shape === "line") return <rect x={-4.5} y={-4.5} width={9} height={9} transform={`translate(${at.x} ${at.y}) rotate(45)`} className={className} />;
  if (shape === "zone") return <rect x={at.x - 4.5} y={at.y - 4.5} width={9} height={9} className={className} />;
  return <circle cx={at.x} cy={at.y} r={5} className={className} />;
}

/** Puts the keyboard on a menu's first entry as it opens (a stable ref, so only then). */
const focusFirstItem = (menu: HTMLDivElement | null) => menu?.querySelector("button")?.focus();

export function EditView({ masterCount, glyph, masterId, version, active, glyphs, onCommitted, onStructureChanged, onDrawn, handleSize = "medium", onError, onWarning, showMetrics = true, showAnchors = true, showNodes = true, showGuides = true, showZones = true, snapDistance = 6, showBackground = true, showImage = true, showAnnotations = true, showBoundingBox = false, showCompatibility = false, showInflections = false, showExtraNodes = false, showMarkCloud = true, showAllMasters = false, keepSelectionSync = true, showSidebar = true, showHints = true, showInfo = true, fillPreview = true, showBackgroundNodes = false, snapToBackground = true, onAssignBackground, onClearBackgrounds, onToggleSidebar, onToggleView, masterKey, onPickLayer, reporters = [], palettes = [], pluginTools = [], onPluginRun, showPreview = false, onTogglePreview, previewText, onPreviewText, onOpenPreviewWindow, onOpenGlyph, glyphSection, onAligned, onHelp, around = [], onPickAround, onTextMode, startView, onView }: Props) {
  const master = masterKey ?? masterId;
  const nodeScale = handleSize === "small" ? 0.75 : handleSize === "large" ? 1.5 : 1;
  // ---------- Reporter plug-ins ----------
  const [reporterItems, setReporterItems] = useState<DrawItem[]>([]);
  const reporterSeq = useRef(0);
  const reporterKey = reporters.join("|");
  useEffect(() => {
    if (!active || reporters.length === 0) { setReporterItems([]); return; }
    const id = ++reporterSeq.current;
    const timer = setTimeout(() => {
      Promise.all(reporters.map((name) => backend.reporterDraw(name, glyph, masterId).catch(() => [] as DrawItem[])))
        .then((lists) => { if (id === reporterSeq.current) setReporterItems(lists.flat()); });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reporterKey, glyph, masterId, version]);
  // ---------- Layers (master, brace, bracket) ----------
  const [layerList, setLayerList] = useState<LayerInfo[]>([]);
  const [layerDialog, setLayerDialog] = useState<{ mode: LayerDialogMode; axes: Axis[] } | null>(null);
  const [layersVersion, setLayersVersion] = useState(0);
  useEffect(() => {
    backend.glyphLayers(glyph).then(setLayerList, () => setLayerList([]));
  }, [glyph, version, masterId, layersVersion]);
  const currentLayer = layerList.find((l) => l.key === masterId);
  const openLayerDialog = useCallback(async (kind: "brace" | "bracket", editing: boolean) => {
    try {
      const info = await backend.fontInfo();
      if (!info.axes.length) return onError(t("Add an axis in Font settings first: intermediate and alternate layers are positions on the axes."));
      const here = info.masters.find((m) => m.id === master)?.location ?? {};
      const mode: LayerDialogMode = kind === "brace"
        ? { kind, editing, initial: editing && currentLayer?.location ? currentLayer.location : here }
        : { kind, editing, initial: editing && currentLayer?.bracket ? currentLayer.bracket : [] };
      setLayerDialog({ mode, axes: info.axes });
    } catch (e) {
      onError(e);
    }
  }, [master, currentLayer, onError]);
  const saveLayerDialog = useCallback(async (v: { location?: Record<string, number>; ranges?: { tag: string; min?: number | null; max?: number | null }[] }) => {
    if (!layerDialog) return;
    const { mode } = layerDialog;
    const r = mode.editing
      ? await backend.updateLayerPosition(glyph, masterId, v.location, v.ranges)
      : mode.kind === "brace"
        ? await backend.addBraceLayer(glyph, master, v.location ?? {})
        : await backend.addBracketLayers(glyph, master, v.ranges ?? []);
    setLayerDialog(null);
    onCommitted(r.status);
    setLayersVersion((n) => n + 1);
    onPickLayer?.(r.key);
  }, [layerDialog, glyph, masterId, master, onCommitted, onPickLayer]);
  // ---------- Smart glyphs ----------
  const [smartDialog, setSmartDialog] = useState<SmartDialogMode | null>(null);
  // Simple mode keeps an expert control only where the glyph already uses it.
  const simple = useSimpleMode();
  // Component from Selection: the name being typed and any problem with it.
  // The last scale, rotation or slant typed, so it can be taken back with a button.
  const [lastTf, setLastTf] = useState<{ sx?: number; sy?: number; rot?: number; kx?: number; ky?: number } | null>(null);
  const [metricNames, setMetricNames] = useState(() => { try { return localStorage.getItem("kernest.metricNames") !== "0"; } catch { return true; } });
  const toggleMetricNames = () => setMetricNames((on) => { try { localStorage.setItem("kernest.metricNames", on ? "0" : "1"); } catch { /* not kept */ } return !on; });
  // Layers: ones drawn over the canvas, ones marked together, and the one being dragged.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [markedLayers, setMarkedLayers] = useState<ReadonlySet<string>>(new Set());
  const [overlays, setOverlays] = useState<{ key: string; d: string }[]>([]);
  const draggedLayer = useRef<string | null>(null);
  const draggedShape = useRef<number | null>(null);
  const [hideBackups, setHideBackups] = useState(false);
  const [onlyMaster, setOnlyMaster] = useState(false);
  const [replacing, setReplacing] = useState<number | null>(null);
  const [compFromSel, setCompFromSel] = useState<{ name: string; error: string | null; busy: boolean } | null>(null);
  const saveSmartDialog = useCallback(async (v: SmartSettings) => {
    if (!smartDialog) return;
    if (smartDialog.kind === "axes") {
      const s = await backend.setSmartAxes(glyph, v.axes ?? [], v.renames, v.poles);
      setSmartDialog(null);
      onCommitted(s);
      setLayersVersion((n) => n + 1);
      // The layer view reloads with the new axes.
      backend.glyphLayer(glyph, masterId).then((l) => { setLayer(l); setPaths(l.paths); setComps(fromView(l.components)); }, onError);
    } else {
      const r = await backend.addSmartPole(glyph, master, v.pole ?? {});
      setSmartDialog(null);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      onPickLayer?.(r.key);
    }
  }, [smartDialog, glyph, masterId, master, onCommitted, onPickLayer, onError]);

  // ---------- Colour layers ----------
  const [painting, setPainting] = useState(false);
  const addColorLayer = useCallback(async () => {
    try {
      const r = await backend.addColorLayer(glyph, master);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      onPickLayer?.(r.key);
    } catch (e) {
      onError(e);
    }
  }, [glyph, master, onCommitted, onPickLayer, onError]);
  const moveColorLayer = useCallback(async (up: boolean) => {
    try {
      const r = await backend.moveColorLayer(glyph, masterId, up);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      backend.glyphLayer(glyph, masterId).then(setLayer, onError);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, onCommitted, onError]);
  const savePaint = useCallback(async (paint: Paint, stroke: ColorStroke | null, scope: string) => {
    const r = await backend.setColorStyle(glyph, masterId, scope === "all" ? null : scope, paint, stroke);
    setPainting(false);
    onCommitted(r.status);
    setLayersVersion((n) => n + 1);
    backend.glyphLayer(glyph, masterId).then(setLayer, onError);
  }, [glyph, masterId, onCommitted, onError]);

  const fixInterpolation = useCallback(async () => {
    try {
      const r = await backend.fixInterpolation(glyph);
      onCommitted(r.status);
      backend.glyphLayer(glyph, masterId).then((l) => { setLayer(l); setPaths(l.paths); setComps(fromView(l.components)); }, onError);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, onCommitted, onError]);

  /** Saves the master's drawing as a backup named after the time, and shows it. */
  const addBackup = useCallback(async () => {
    try {
      const now = new Date();
      const name = t("Backup {date}", { date: now.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) });
      const r = await backend.addBackupLayer(glyph, master, name);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
    } catch (e) {
      onError(e);
    }
  }, [glyph, master, onCommitted, onError]);

  /** Swaps the shown backup with the master drawing, then shows the master. */
  const useBackup = useCallback(async () => {
    try {
      onCommitted(await backend.useBackupLayer(glyph, masterId));
      setLayersVersion((n) => n + 1);
      onPickLayer?.(master);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, master, onCommitted, onPickLayer, onError]);

  const removeCurrentLayer = useCallback(async () => {
    try {
      const s = await backend.removeLayer(glyph, masterId);
      onCommitted(s);
      setLayersVersion((n) => n + 1);
      onPickLayer?.(master);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, master, onCommitted, onPickLayer, onError]);

  const [layer, setLayer] = useState<LayerView | null>(null);
  // The paint while a gradient knob is being dragged.
  const [knobPaint, setKnobPaint] = useState<Paint | null>(null);
  const dragPaint = useCallback(async (paint: Paint) => {
    try {
      // Masters that already differ keep their own colour.
      const r = layer?.paintVaries
        ? await backend.setMasterPaint(glyph, masterId, layer.masterId, paint)
        : await backend.setColorPaint(glyph, masterId, paint);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      backend.glyphLayer(glyph, masterId).then(setLayer, onError);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, layer, onCommitted, onError]);
  // Counts this tab's own edits, so the preview pane redraws after each one.
  const [layerRev, setLayerRev] = useState(0);
  useEffect(() => setLayerRev((r) => r + 1), [layer]);
  const [paths, setPaths] = useState<EditPath[]>([]);
  const [comps, setComps] = useState<Comp[]>([]);
  const [anchors, setAnchors] = useState<LayerView["anchors"]>([]);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [compSel, setCompSel] = useState<Set<number>>(new Set());
  const [anchorSel, setAnchorSel] = useState<Set<string>>(new Set());
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; wx: number; wy: number; node: [number, number] | null; path: number | null; comp: number | null; extra: ExtraNode | null } | null>(null);
  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);
  // Focus dims every path but this one, so a single contour can be worked on in peace.
  const [focusPath, setFocusPath] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  /** A tool plug-in that takes the canvas clicks instead of `tool`. */
  const [pluginTool, setPluginTool] = useState<string | null>(null);
  const [view, setView] = useState<View>(startView ?? { s: 0.5, ox: 0, oy: 0 });
  const viewed = useRef(onView);
  useEffect(() => { viewed.current = onView; });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  // Select tool: rectangle or lasso (free-form) selection; Shift+V switches.
  const [selectShape, setSelectShapeState] = useState<"rect" | "lasso">(storedSelectShape);
  const setSelectShape = (shape: "rect" | "lasso") => {
    setSelectShapeState(shape);
    try { localStorage.setItem(SELECT_SHAPE_KEY, shape); } catch { /* not kept */ }
  };
  // Each glyph tab follows the shape last chosen in any tab.
  useEffect(() => { if (active) setSelectShapeState(storedSelectShape()); }, [active]);
  const [lassoPts, setLassoPts] = useState<LassoPt[] | null>(null);
  const [preview, setPreview] = useState<EditPath | null>(null);
  // Rotate and Scale turn about this point; a click sets it, else the selection's middle.
  const [spinAt, setSpinAt] = useState<Pt | null>(null);
  // A click with the Rectangle or Ellipse tool: the size to draw, typed.
  const [sizing, setSizing] = useState<{ at: Pt; width: string; height: string } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  // Ctrl+Space held: the Zoom tool for now (SMO-49); Alt held: it zooms out.
  const [zoomDown, setZoomDown] = useState(false);
  /** Ctrl+Alt held: the Measure tool for as long as they stay down (SMO-487). */
  const [rulerDown, setRulerDown] = useState(false);
  const [altDown, setAltDown] = useState(false);
  const [picking, setPicking] = useState(false);
  // Choosing a corner, cap or segment glyph for a node.
  const [partPick, setPartPick] = useState<{ kind: PathPart["kind"]; path: number; node: number; crossing?: [number, number] } | null>(null);
  const [partsOpen, setPartsOpen] = useState(true);
  // Placed image: its picture, a live drag offset, and the panel.
  const [imageData, setImageData] = useState<ImageData | null>(null);
  const [imgDrag, setImgDrag] = useState<{ dx: number; dy: number } | null>(null);
  // A clicked image shows handles; while one is dragged the new shape is previewed.
  const [imgSel, setImgSel] = useState(false);
  const [imgEdit, setImgEdit] = useState<LayerImage | null>(null);
  const [imgCropping, setImgCropping] = useState(false);
  const [imageOpen, setImageOpen] = useState(true);
  const [backgroundOpen, setBackgroundOpen] = useState(true);
  const imgHandle = useRef<{ kind: "scale" | "rotate" | "crop"; corner: number } | null>(null);
  useEffect(() => { setImgSel(false); setImgEdit(null); setImgCropping(false); }, [glyph, masterId]);
  // Faint control letters beside a glyph that is alone in its line, to judge spacing.
  const [neighboursOn, setNeighboursOn] = useState(() => { try { return localStorage.getItem("kernest.neighbours") !== "0"; } catch { return true; } });
  const toggleNeighbours = () => setNeighboursOn((on) => { try { localStorage.setItem("kernest.neighbours", on ? "0" : "1"); } catch { /* not kept */ } return !on; });
  const [neighbours, setNeighbours] = useState<{ left: TextItem; right: TextItem } | null>(null);
  const controls = neighboursOn && around.length === 0 ? spacingControls(layer?.unicode ?? null) : null;
  const controlText = controls ? controls.map(glyphText).join("") : "";
  useEffect(() => {
    if (!controlText || !active) return;
    let alive = true;
    // The master's letters: a backup or other layer has no drawing of its own for them.
    backend.textLayout(controlText, master).then((r) => {
      const [left, right] = r.lines[0] ?? [];
      if (alive) setNeighbours(left && right ? { left, right } : null);
    }, onError);
    return () => { alive = false; };
  }, [controlText, master, version, active, onError]);
  // sbix bitmaps and the SVG drawing (S63): which one is shown on the canvas.
  const [pictures, setPictures] = useState<GlyphPicture[]>([]);
  const [picturesOpen, setPicturesOpen] = useState(false);
  const [shownPicture, setShownPicture] = useState<number | null>(null);
  const [newPpem, setNewPpem] = useState(128);
  // Annotation tool: the palette's sub-tool, the selected note, a live drag offset.
  const [annSub, setAnnSub] = useState<AnnotSub>("select");
  // The picked annotations belong to one glyph layer: another one starts with none.
  const [annPick, setAnnPick] = useState<{ key: string; ids: number[] }>({ key: "", ids: [] });
  const annKey = `${glyph}:${masterId}`;
  const annSel = useMemo(() => (annPick.key === annKey ? annPick.ids : []), [annPick, annKey]);
  const setAnnSel = useCallback((ids: number[]) => setAnnPick({ key: annKey, ids }), [annKey]);
  const [annDrag, setAnnDrag] = useState<{ dx: number; dy: number } | null>(null);
  /** The annotation as its handle is being dragged. */
  const [annShape, setAnnShape] = useState<{ index: number; a: Annotation } | null>(null);
  // Interpolation curves (HOI tool): the view for this layer, the axis, the chosen node, a live knob.
  const [hoi, setHoi] = useState<HoiView | null>(null);
  const [hoiAxis, setHoiAxis] = useState("");
  const [hoiSel, setHoiSel] = useState<{ pi: number; ni: number } | null>(null);
  const [hoiDrag, setHoiDrag] = useState<{ pi: number; ni: number; x: number; y: number } | null>(null);
  // SMO-72: the TrueType Instructor's direction, picked nodes and selected hint.
  const [ttAxis, setTtAxis] = useState<"y" | "x">("y");
  const [ttPicked, setTtPicked] = useState<NodeRef[]>([]);
  // The selected hint itself, found again in the list each time (it may move or go
  // with undo); its index when it's there.
  const [ttSelHint, setTtSelHint] = useState<TtHint | null>(null);
  const ttSelIndex = ttSelHint ? indexOfHint(layer?.ttHints ?? [], ttSelHint) : -1;
  const ttSel = ttSelIndex >= 0 ? ttSelIndex : null;
  // SMO-499: more stems Shift+clicked for a triple hint; how the preview is drawn
  // and what it shows; the master's zones and stems; the glyph's point numbers.
  const [ttAlso, setTtAlso] = useState<TtHint[]>([]);
  const [ttIntent, setTtIntent] = useState<TtIntent>("directWrite");
  const [ttShow, setTtShow] = useState({ unhinted: false, hinted: true, points: false });
  const [ttLists, setTtLists] = useState<{ zones: TtChoice[]; stems: (TtChoice & { horizontal: boolean })[] }>({ zones: [], stems: [] });
  const [ttPoints, setTtPoints] = useState<[number, number, number][]>([]);
  // SMO-72 part 4: the size (pixels per em) the glyph is previewed hinted at; empty
  // turns the preview off. Deltas are made at this size.
  const [ttPpemText, setTtPpemText] = useState("");
  const ttPpem = /^\d{1,3}$/.test(ttPpemText.trim()) && Number(ttPpemText) >= 1 && Number(ttPpemText) <= 255 ? Number(ttPpemText) : 0;
  const [ttPreview, setTtPreview] = useState<TtPreview | null>(null);
  const [ttPreviewError, setTtPreviewError] = useState<string | null>(null);
  const [shapesOpen, setShapesOpen] = useState(true);
  const [shapeWindow, setShapeWindow] = useState(false);
  const [orderAll, setOrderAll] = useState(true);
  // A smart handle being dragged: which component, which handle, the value so far.
  const [smartDrag, setSmartDrag] = useState<{ ci: number; h: SmartHandle; value: number } | null>(null);
  const [localGuides, setLocalGuides] = useState<Guide[]>([]);
  const [globalGuides, setGlobalGuides] = useState<Guide[]>([]);
  const [guideSel, setGuideSel] = useState<GuideRef | null>(null);
  const [guideDraft, setGuideDraft] = useState<Guide | null>(null);
  const [snapGuide, setSnapGuide] = useState<GuideRef | null>(null);
  // The magnetic line a drag snapped to, drawn as feedback until the mouse is let go.
  const [snapLine, setSnapLine] = useState<{ x?: number; y?: number } | null>(null);
  const [editingBackground, setEditingBackground] = useState(false);
  const [measureLine, setMeasureLine] = useState<{ p0: Pt; p1: Pt } | null>(null);
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  // SMO-37: measurement guides show where they cross the outline while guides are shown.
  const [guideMeasures, setGuideMeasures] = useState<Record<string, Measurement>>({});
  useEffect(() => {
    const todo = showGuides
      ? [...globalGuides.map((g, i) => ({ g, key: `global:${i}` })), ...localGuides.map((g, i) => ({ g, key: `local:${i}` }))].filter(({ g }) => g.showMeasurement)
      : [];
    if (todo.length === 0) { setGuideMeasures({}); return; }
    let live = true;
    Promise.all(todo.map(({ g, key }) => {
      const s = guideSegment(g);
      return backend.measure(glyph, masterId, s.p0, s.p1, false).then((m) => [key, m] as const, () => null);
    })).then((rows) => {
      if (live) setGuideMeasures(Object.fromEntries(rows.filter((r): r is readonly [string, Measurement] => r !== null)));
    });
    return () => { live = false; };
  }, [showGuides, globalGuides, localGuides, glyph, masterId, layerRev]);
  const [knifeLine, setKnifeLine] = useState<{ p0: Pt; p1: Pt } | null>(null);
  // Pencil tool (SMO-47): the raw stroke on screen while drawing.
  const [pencilPts, setPencilPts] = useState<Pt[] | null>(null);
  // Pixel tool: the cells painted (or erased) during the current drag.
  const [pixelDraft, setPixelDraft] = useState<{ on: boolean; cells: [number, number][] } | null>(null);
  const [askPixelGlyph, setAskPixelGlyph] = useState(false);
  const [transformOpen, setTransformOpen] = useState(false);
  const preset = useSyncExternalStore(subscribePreset, loadPreset);
  // What an align button would do, drawn while it is hovered (SMO-512).
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // The selection picked by its fill (SMO-510): while it is still that selection the
  // shape shows resize and rotate handles. Any other selection change drops them.
  const [boxFor, setBoxFor] = useState<Set<string> | null>(null);
  const [hoverPath, setHoverPath] = useState<number | null>(null);
  // What the pointer rests on among guides and resize handles (the canvas draws them without their own events).
  const [hover, setHover] = useState<{ guide: string; handle: number }>({ guide: "", handle: -1 });
  const [alignGhost, setAlignGhost] = useState<LayerView | null>(null);
  const ghostSeq = useRef(0);
  // Fit Curve and Dimensions palette sections (SMO-48).
  const [fitOpen, setFitOpen] = useState(false);
  const [dimensionsOpen, setDimensionsOpen] = useState(false);
  // Dimensions notes, master stems and the font's Fit Curve range, read again
  // whenever the font changes (Ctrl+Alt+1-8 needs the range with the panels shut).
  const [paletteInfo, setPaletteInfo] = useState<PaletteInfo | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    backend.paletteInfo().then(
      (info) => { if (live) setPaletteInfo(info); },
      () => { if (live) setPaletteInfo(null); },
    );
    return () => { live = false; };
  }, [active, version, dimensionsOpen, fitOpen]);
  const fitRange = useFitRange(paletteInfo?.fitRange);
  const [layersOpen, setLayersOpen] = useState(true);
  const [addingLayer, setAddingLayer] = useState(false);
  const addLayerButton = useRef<HTMLButtonElement>(null);
  const [hintsOpen, setHintsOpen] = useState(false);
  // The manual hints picked on the canvas or in the Hints panel.
  const [selHints, setSelHints] = useState<number[]>([]);
  useEffect(() => setSelHints([]), [glyph, masterId]);
  useEffect(() => { if (selection.size) setSelHints((s) => (s.length ? [] : s)); }, [selection]);
  const [strokeOpen, setStrokeOpen] = useState(true);
  // The pen point picked in the Stroke panel or on the canvas, by its place.
  const [penSel, setPenSel] = useState<number | null>(null);
  const penSelKey = `${glyph}/${[...selection].sort().join()}`;
  useEffect(() => setPenSel(null), [penSelKey]);
  // Align buttons: what they line the selection up with (SMO-40).
  const [alignTo, setAlignTo] = useState<"selection" | "width" | "baseline" | "xHeight" | "capHeight" | "ascender" | "descender">("selection");
  const [tf, setTf] = useState({ sx: 100, sy: 100, rot: 0, kx: 0, ky: 0, mh: false, mv: false, origin: 4, from: null as number | null, allMasters: false });
  const [, rerender] = useState(0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fitted = useRef(!!startView);
  const drag = useRef<null | { mode: string; startScreen: Pt; startWorld: Pt; base: EditPath[]; baseComps: Comp[]; baseAnchors: LayerView["anchors"]; moved: boolean; anchor?: string; selMode?: SelectMode; lasso?: LassoPt[]; stroke?: Pt[]; pi?: number; ni?: number; startView?: View; lastPaths?: EditPath[]; lastComps?: Comp[]; lastAnchors?: LayerView["anchors"]; scope?: GuideScope; gi?: number; angle?: number; baseLocal?: Guide[]; baseGlobal?: Guide[]; lastGuide?: Guide; lastIn?: Pt; lastWorld?: Pt; turn?: boolean }>(null);
  const pen = useRef<{ path: number | null; pendingOut: Pt | null }>({ path: null, pendingOut: null });
  // View › Show Master Compatibility / Show All Masters: every layer, fetched again
  // whenever the drawing changes.
  useEffect(() => {
    let live = true;
    Promise.all([...seen].filter((key) => key !== masterId).map((key) => backend.glyphLayer(glyph, key).then(
      (l) => ({ key, d: [pathsToSvg(l.paths), ...l.components.map((c) => c.svg)].join(" ") }),
      () => null,
    ))).then((found) => { if (live) setOverlays(found.filter((o) => o !== null)); });
    return () => { live = false; };
  }, [seen, glyph, masterId, version, layersVersion]);
  // SMO-492 · Named metrics that apply to this glyph: name, position, overshoot.
  const [namedLines, setNamedLines] = useState<[string, number, number][]>([]);
  useEffect(() => {
    let cancelled = false;
    backend.glyphMetricLines(glyph, masterId).then((l) => { if (!cancelled) setNamedLines(l); }, () => { if (!cancelled) setNamedLines([]); });
    return () => { cancelled = true; };
  }, [glyph, masterId, version]);
  const [compat, setCompat] = useState<Compatibility | null>(null);
  useEffect(() => {
    if (!showCompatibility && !showAllMasters) { setCompat(null); return; }
    let cancelled = false;
    backend.masterCompatibility(glyph, masterId).then((c) => { if (!cancelled) setCompat(c); }, () => { if (!cancelled) setCompat(null); });
    return () => { cancelled = true; };
  }, [showCompatibility, showAllMasters, glyph, masterId, version, layer]);
  // Glyphs Using… (Handbook 9.1.5): the composites built from this glyph.
  const [users, setUsers] = useState<GlyphUse[] | null>(null);
  const showUsers = () => {
    backend.glyphsUsing(glyph).then((list) => {
      if (list.length) setUsers(list);
      else onWarning?.(t("No glyph uses “{name}” as a component.", { name: glyph }));
    }, onError);
  };
  const chain = useRef(Promise.resolve());
  const measureSeq = useRef(0);
  // Which layer was loaded last, to tell a switch of layer from a reload (10.8.2).
  const loadedLayer = useRef<{ glyph: string; key: string } | null>(null);
  const keepSync = useRef(keepSelectionSync);
  keepSync.current = keepSelectionSync;
  const latest = useRef({ layer, paths, comps, anchors, selection, compSel, anchorSel, view, editingBackground, localGuides, globalGuides, guideSel });
  latest.current = { layer, paths, comps, anchors, selection, compSel, anchorSel, view, editingBackground, localGuides, globalGuides, guideSel };
  // What the key handler reaches through refs: the measured line (G turns it into a
  // guide), Add Placeholder, and Home / End (the previous / next glyph; Shift: in the
  // Font View's visible order).
  const measureNow = useRef<{ p0: Pt; p1: Pt } | null>(null);
  const stepGlyph = useRef<(step: 1 | -1, visibleOnly: boolean) => void>(() => {});
  useEffect(() => {
    measureNow.current = measureLine;
    stepGlyph.current = (step, visibleOnly) => {
      const order = visibleOnly ? getVisibleOrder() : glyphs.map((g) => g.name);
      const next = neighbourGlyph(order, glyph, step);
      if (next && onOpenGlyph) onOpenGlyph(next);
    };
  });
  // The marks that attach to the one selected anchor (Appearance › Mark Cloud).
  const cloudAnchor = showMarkCloud && showAnchors && !editingBackground && anchorSel.size === 1 && selection.size === 0 && compSel.size === 0 ? [...anchorSel][0] : null;
  const [cloudFor, setCloudFor] = useState<{ anchor: string; marks: CloudMark[] } | null>(null);
  useEffect(() => {
    if (!cloudAnchor) return;
    let live = true;
    backend.markCloud(glyph, masterId, cloudAnchor).then((marks) => { if (live) setCloudFor({ anchor: cloudAnchor, marks }); }, () => { if (live) setCloudFor(null); });
    return () => { live = false; };
  }, [cloudAnchor, glyph, masterId, version]);
  const cloud = cloudAnchor && cloudFor?.anchor === cloudAnchor ? cloudFor.marks : [];

  // ---------- Loading & committing ----------

  useEffect(() => {
    let cancelled = false;
    backend.glyphLayer(glyph, masterId).then((l) => {
      if (cancelled) return;
      setLayer(l);
      setFocusPath(null);
      // While editing the background, the drawing state holds the background's content.
      const bg = latest.current.editingBackground;
      const act = bg ? l.background?.paths ?? [] : l.paths;
      const actComps = bg ? l.background?.components ?? [] : l.components;
      setPaths(act);
      setComps(fromView(actComps));
      setAnchors(bg ? [] : l.anchors);
      setLocalGuides(l.guides);
      setGlobalGuides(l.masterGuides);
      // Switching to another layer of this glyph keeps the selection only with Keep
      // Layer Selection in Sync on and matching paths (Handbook 10.8.2).
      const prev = loadedLayer.current;
      const switched = prev !== null && prev.glyph === glyph && prev.key !== masterId;
      loadedLayer.current = { glyph, key: masterId };
      if (switched && !keepSelectionOnSwitch(latest.current.paths, act, keepSync.current)) {
        setSelection(new Set());
        setCompSel(new Set());
        setAnchorSel(new Set());
      }
      setSelection((sel) => new Set([...sel].filter((k) => { const [pi, ni] = parseKey(k); return !!act[pi]?.nodes[ni]; })));
      setCompSel((sel) => new Set([...sel].filter((i) => i < actComps.length)));
      setAnchorSel((sel) => new Set(bg ? [] : [...sel].filter((n) => l.anchors.some((a) => a.name === n))));
      setGuideSel((sel) => {
        if (!sel) return null;
        const list = sel.scope === "local" ? l.guides : l.masterGuides;
        return sel.index < list.length ? sel : null;
      });
    }, (e) => {
      if (cancelled) return;
      // A brace or bracket layer that no longer exists (undo, removed elsewhere): go back
      // to the master's own layer.
      if (masterId !== master && onPickLayer) onPickLayer(master);
      else onError(e);
    });
    return () => { cancelled = true; };
  }, [glyph, masterId, version, onError, master, onPickLayer]);

  const accept = useCallback((l: LayerView, bgOverride?: boolean) => {
    setLayer(l);
    const bg = bgOverride ?? latest.current.editingBackground;
    setPaths(bg ? l.background?.paths ?? [] : l.paths);
    setComps(fromView(bg ? l.background?.components ?? [] : l.components));
    setAnchors(bg ? [] : l.anchors);
    setLocalGuides(l.guides);
    setGlobalGuides(l.masterGuides);
    setAnchorSel((sel) => new Set(bg ? [] : [...sel].filter((n) => l.anchors.some((a) => a.name === n))));
    onCommitted(l.status);
  }, [onCommitted]);

  useEffect(() => {
    if (!showAnchors) setAnchorSel(new Set());
  }, [showAnchors]);

  // A removed path can't stay focused.
  useEffect(() => {
    setFocusPath((f) => (f !== null && f >= paths.length ? null : f));
  }, [paths.length]);

  // ---------- Anchors ----------

  /** Sends anchor moves (font-unit deltas) as one undoable step; components follow. */
  const moveAnchorsBy = useCallback((moves: { name: string; dx: number; dy: number }[]) => {
    if (!moves.length) return;
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.moveAnchors(glyph, masterId, moves, true));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  const addAnchorAt = useCallback((x: number, y: number) => {
    chain.current = chain.current.then(async () => {
      const taken = new Set(latest.current.anchors.map((a) => a.name));
      // A sensible first name; the info box renames it right away.
      let name = ["top", "bottom"].find((n) => !taken.has(n));
      if (!name) {
        let i = 1;
        while (taken.has(`anchor_${i}`)) i++;
        name = `anchor_${i}`;
      }
      try {
        accept(await backend.addAnchor(glyph, masterId, name, x, y, true));
        setSelection(new Set());
        setCompSel(new Set());
        setAnchorSel(new Set([name]));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  const renameAnchorTo = useCallback((old: string, newName: string) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.renameAnchor(glyph, masterId, old, newName, true));
        setAnchorSel(new Set([newName]));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  // Contextual anchors (*top) carry a context such as "f *" (Handbook 3.5.6).
  const setAnchorContext = useCallback((name: string, context: string) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setAnchorContext(glyph, masterId, name, context.trim() || null, true));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** Brings this glyph's metrics back in line with its keys (Glyph › Update Metrics, for one glyph). */
  const syncMetrics = () => {
    chain.current = chain.current.then(async () => {
      try {
        const r = await backend.updateMetricsFor([glyph]);
        onCommitted(r.status);
        if (r.problems.length) onError(r.problems.join(" "));
      } catch (e) {
        onError(e);
      }
    });
  };

  const resetAnchors = () => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.resetAnchors(glyph, masterId, true));
        setAnchorSel(new Set());
      } catch (e) {
        onError(e);
      }
    });
  };

  const removeAnchorsNamed = useCallback((names: string[]) => {
    if (!names.length) return;
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.removeAnchors(glyph, masterId, names, true));
        setAnchorSel(new Set());
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  // ---------- Hints ----------

  // Picking a hint lets go of the nodes, so Delete and Tab mean the hint.
  const pickHints = useCallback((next: number[]) => {
    setSelHints(next);
    if (next.length) setSelection((s) => (s.size ? new Set() : s));
  }, []);
  const autohint = useCallback(() => {
    chain.current = chain.current.then(async () => {
      try {
        const found = await backend.autohintGlyph(glyph, masterId);
        if (!found.length) return onWarning?.(t("No stems found to hint in this glyph."));
        accept(await backend.setGlyphHints(glyph, masterId, linkHints(latest.current.paths, found)));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError, onWarning]);
  const setNoAutohint = useCallback((value: boolean) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setGlyphNoAutohint(glyph, masterId, value));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** Replaces the layer's manual hints as one undoable step. */
  const setHints = useCallback((next: Hint[]) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setGlyphHints(glyph, masterId, next));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  const setComponentAlign = useCallback((indices: number[], align: boolean) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setComponentAlign(glyph, masterId, indices, align));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  // Alternate anchors (SMO-89): which anchor a component attaches to.
  const setComponentAnchor = useCallback((index: number, anchor: string | null) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setComponentAnchor(glyph, masterId, index, anchor));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  const setComponentSmart = useCallback((index: number, values: Record<string, number>) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setComponentSmart(glyph, masterId, index, values));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** Sends the edited outlines (and components) to the backend as one undoable step. */
  const commit = useCallback((next: EditPath[], nextComps?: Comp[], width?: number) => {
    chain.current = chain.current.then(async () => {
      const l = latest.current.layer;
      if (!l) return;
      const bg = latest.current.editingBackground;
      const cs = (nextComps ?? latest.current.comps).map(toEdit);
      try {
        accept(bg
          ? await backend.updateBackground(glyph, masterId, next, cs, l.background?.anchors ?? [])
          : await backend.updateLayer(glyph, masterId, width ?? l.width, next, cs));
        if (!bg && next.some(path => path.nodes.length > 0)) onDrawn?.();
      } catch (e) {
        setPaths(bg ? l.background?.paths ?? [] : l.paths);
        setComps(fromView(bg ? l.background?.components ?? [] : l.components));
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError, onDrawn]);

  /** Fit Curve on the selected segments (SMO-482). False when there is no curve to fit. */
  const applyFit = useCallback((action: FitAction) => {
    const { paths, selection, layer } = latest.current;
    if (!layer || layer.glyphLocked || !currentTension(paths, selection)) return false;
    const next = fitCurves(paths, selection, action);
    if (next) { setPaths(next); commit(next); }
    return true;
  }, [commit]);

  /** Path operations (knife, corners, connecting, tidy…) as one undoable step. */
  const runPathEdit = useCallback((operation: PathEditOperation, opts?: { paths?: number[]; nodes?: [number, number][]; points?: [number, number][] }) => {
    chain.current = chain.current.then(async () => {
      try {
        const r = await backend.pathEdit(glyph, masterId, operation, opts);
        accept(r.layer);
        // Node indices shift after most operations; start from a clean selection.
        setSelection(new Set());
        if (r.warning) onWarning?.(translateMessage(r.warning));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError, onWarning]);

  /** Locks or unlocks one component (SMO-62): it stays selectable but can't be moved. */
  const toggleComponentLocked = useCallback((ci: number) => {
    chain.current = chain.current.then(async () => {
      try {
        const locked = !(latest.current.comps[ci]?.locked ?? false);
        accept(await backend.setComponentLocked(glyph, masterId, ci, locked));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** Locks or unlocks one path; a locked path can't be selected or edited. */
  const togglePathLocked = useCallback((pi: number) => {
    chain.current = chain.current.then(async () => {
      try {
        const locked = !(latest.current.paths[pi]?.locked ?? false);
        accept(await backend.setPathLocked(glyph, masterId, pi, locked));
        if (locked) setSelection((sel) => new Set([...sel].filter((k) => parseKey(k)[0] !== pi)));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  const saveAnnotations = useCallback((list: Annotation[]) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setAnnotations(glyph, masterId, list));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** The Image panel: pick a file and place it. */
  const addImage = useCallback(async () => {
    try {
      const file = await pickImage();
      if (!file) return;
      accept(await backend.addLayerImage(glyph, masterId, file));
      setImageOpen(true);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, accept, onError]);

  // The placed image's picture: fetched when the image (or its file) changes.
  const imagePath = layer?.image?.path ?? null;
  useEffect(() => {
    if (!imagePath) { setImageData(null); return; }
    let live = true;
    backend.layerImageData(glyph, masterId).then((d) => { if (live) setImageData(d); }, () => { if (live) setImageData(null); });
    return () => { live = false; };
  }, [glyph, masterId, imagePath]);
  // The glyph's bitmaps and SVG: fetched per glyph and after each edit.
  useEffect(() => {
    let live = true;
    backend.glyphPictures(glyph).then((p) => { if (live) setPictures(p); }, () => { if (live) setPictures([]); });
    return () => { live = false; };
    // The layer object changes after every edit and undo, which refreshes the list.
  }, [glyph, layer]);
  const pictureCall = useCallback((run: () => Promise<GlyphPicture[]>) => {
    chain.current = chain.current.then(async () => {
      try {
        setPictures(await run());
      } catch (e) {
        onError(e);
      }
    });
  }, [onError]);
  const addBitmap = useCallback(async () => {
    const file = await pickPng();
    if (!file) return;
    pictureCall(() => backend.addGlyphBitmap(glyph, file, newPpem));
    setShownPicture(newPpem);
  }, [glyph, newPpem, pictureCall]);
  const addSvgDrawing = useCallback(async () => {
    const file = await pickSvgDrawing();
    if (!file) return;
    pictureCall(() => backend.addGlyphSvg(glyph, file));
    setShownPicture(0);
  }, [glyph, pictureCall]);
  useEffect(() => {
    if (tool !== "hoi") { setHoi(null); setHoiSel(null); return; }
    let live = true;
    backend.hoiView(glyph, masterId, hoiAxis).then((v) => { if (live) setHoi(v); }, (e) => { if (live) { setHoi(null); onError(e); } });
    return () => { live = false; };
    // The layer object changes after every edit, which refreshes the curves.
  }, [glyph, masterId, tool, hoiAxis, layer, onError]);
  useEffect(() => {
    if (!active || tool !== "annotate") return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      const list = layer?.annotations ?? [];
      const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
        take();
        setAnnSel(list.map((_, i) => i));
      } else if (annSel.length === 0) {
        return;
      } else if (e.key === "Delete" || e.key === "Backspace") {
        take();
        saveAnnotations(removeAnnotations(list, annSel));
        setAnnSel([]);
      } else if (e.key.startsWith("Arrow") && !e.altKey) {
        // The arrow keys move the picked annotations 1 unit (Shift: 10, Ctrl: 100).
        const step = e.ctrlKey ? 100 : e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowDown" ? -step : e.key === "ArrowUp" ? step : 0;
        take();
        saveAnnotations(moveAnnotations(list, annSel, dx, dy));
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [active, tool, annSel, setAnnSel, layer, saveAnnotations]);

  /** Runs a stroke command and shows the layer it returns. */
  const strokeCall = useCallback((run: () => Promise<LayerView>) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await run());
      } catch (e) {
        onError(e);
      }
    });
    return chain.current;
  }, [accept, onError]);

  // Master Compatibility (SMO-494): edits to any layer of the glyph, then the layer
  // being edited is read again.
  const swapShapes = useCallback((key: string, a: number, b: number) => strokeCall(async () => {
    const found = compat?.layers.find((l) => l.key === key);
    const count = (found?.paths.length ?? 0) + (found?.components.length ?? 0);
    const order = Array.from({ length: count }, (_, i) => (i === a ? b : i === b ? a : i));
    await backend.reorderShapes(glyph, key, order, false);
    return backend.glyphLayer(glyph, masterId);
  }), [compat, glyph, masterId, strokeCall]);
  const setStartNode = useCallback((key: string, path: number, node: number) => strokeCall(async () => {
    await backend.pathEdit(glyph, key, "make-node-first", { nodes: [[path, node]] });
    return backend.glyphLayer(glyph, masterId);
  }), [glyph, masterId, strokeCall]);

  const reorderLayer = useCallback((key: string, order: number[]) => new Promise<void>((done) => {
    strokeCall(async () => {
      try {
        await backend.reorderShapes(glyph, key, order, false);
        return await backend.glyphLayer(glyph, masterId);
      } finally {
        // After the layer is taken in, so the window reads the new order.
        setTimeout(done);
      }
    });
  }), [glyph, masterId, strokeCall]);

  // SMO-478 · Another app's outlines, added to the layer; ones that would land
  // outside the glyph can be moved to the origin first.
  /** Pastes SVG or EPS `text`, or else the clipboard's PDF; false when there is nothing to paste. */
  const pasteOutlines = useCallback(async (text?: string) => {
    let found = true;
    await strokeCall(async () => {
    let r = await backend.pasteOutlines(glyph, masterId, text);
    if (r.empty) {
      found = false;
      return backend.glyphLayer(glyph, masterId);
    }
    if (r.outside) {
      const move = await askUser({ title: t("Paste outlines"), message: t("These outlines would land outside the glyph. Move them to the origin?"), okLabel: t("Move") });
      r = await backend.pasteOutlines(glyph, masterId, text, move);
    }
    if (r.warnings.length) onWarning?.(r.warnings.map((w) => translateMessage(w)).join(" "));
    onStructureChanged?.(r.status);
    return backend.glyphLayer(glyph, masterId);
    });
    return found;
  }, [glyph, masterId, strokeCall, onWarning, onStructureChanged]);

  // SMO-72: the TrueType Instructor saves the layer's whole hint list.
  const saveTt = useCallback((list: TtHint[]) => strokeCall(() => backend.setTtHints(glyph, masterId, list)), [glyph, masterId, strokeCall]);

  // SMO-72 part 4: the glyph hinted at the preview size, again after every edit.
  useEffect(() => {
    if (tool !== "tt" || !ttPpem || !layer) {
      setTtPreview(null);
      setTtPreviewError(null);
      return;
    }
    let live = true;
    backend.ttPreview(glyph, masterId, ttPpem, ttIntent).then(
      (v) => { if (live) { setTtPreview(v); setTtPreviewError(v.problem || null); } },
      (e) => { if (live) { setTtPreview(null); setTtPreviewError(errorMessage(e)); } },
    );
    return () => { live = false; };
  }, [tool, ttPpem, ttIntent, glyph, masterId, layer]);

  // Its pixels: on where the hinted outline covers at least half of the pixel (as
  // the Pixel preview panel draws them), in pixel units, y down.
  const [ttCells, setTtCells] = useState<{ cells: [number, number][]; left: number; right: number; top: number; bottom: number } | null>(null);
  useEffect(() => {
    setTtCells(ttPreview ? pixelCells(ttPreview) : null);
  }, [ttPreview]);

  useEffect(() => {
    if (tool !== "tt") return;
    let live = true;
    backend.fontInfo().then((info) => {
      const m = info.masters.find((x) => x.id === masterId);
      if (!live || !m) return;
      const zones = (m.ttZones ?? m.alignmentZones).map((z, place) => ({ place, label: "name" in z && z.name ? String(z.name) : `${z.position} (${z.size})` }));
      const stems = (m.ttStems
        ? m.ttStems.map((x) => ({ name: x.name, horizontal: x.horizontal, width: x.width }))
        : m.stems.map((x) => ({ name: x.name, horizontal: x.horizontal, width: x.value }))
      ).map((x, place) => ({ place, horizontal: x.horizontal, label: x.name ? `${x.name} (${x.width})` : String(x.width) }));
      setTtLists({ zones, stems });
    }, () => {});
    return () => { live = false; };
  }, [tool, masterId, layer]);

  // Why a glyph has no point numbers is said once. `onWarning` is new on every
  // render, so it stays out of what restarts the request.
  const ttWarn = useRef(onWarning);
  ttWarn.current = onWarning;
  const ttWarned = useRef("");
  useEffect(() => {
    if (tool !== "tt" || !ttShow.points) {
      setTtPoints([]);
      ttWarned.current = "";
      return;
    }
    let live = true;
    backend.ttPoints(glyph, masterId).then((v) => { if (live) setTtPoints(v); }, (e) => {
      if (!live) return;
      setTtPoints([]);
      const why = errorMessage(e);
      if (ttWarned.current !== `${glyph} ${why}`) ttWarn.current?.(translateMessage(why));
      ttWarned.current = `${glyph} ${why}`;
    });
    return () => { live = false; };
  }, [tool, ttShow.points, glyph, masterId, layer]);

  // SMO-499: adds the hints of a kind that the picked nodes make (the Instructor's
  // A, S, F, G and E keys, and Diagonal).
  const addTt = useCallback((kind: Parameters<typeof makeHints>[0] | "delta") => {
    const { layer: now, paths: nowPaths } = latest.current;
    if (!now || now.glyphLocked) return;
    const hints = now.ttHints ?? [];
    const picked = ttPicked.filter((r) => nowPaths[r[0]]?.nodes[r[1]]);
    const horizontal = ttAxis === "y";
    if (kind !== "delta" && !canMake(kind, picked.length)) return;
    // Deltas are made on each node at the preview size (12 px without one), a
    // pixel's eighth up or right; sizes and shifts are then set per size.
    const made = kind === "delta" ? picked.map((n) => makeDelta(n, horizontal, ttPpem || 12, 0.125)) : makeHints(kind, picked, horizontal, hints);
    if (!made.length) return;
    const fresh = made.filter((h) => !hasHint(hints, h));
    if (!fresh.length) { onWarning?.(t("This hint is already there.")); return; }
    saveTt([...hints, ...fresh]);
    setTtPicked([]);
    setTtSelHint(fresh[fresh.length - 1]);
    setTtAlso([]);
  }, [ttPicked, ttAxis, ttPpem, saveTt, onWarning]);

  useEffect(() => {
    if (!active || tool !== "tt") return;
    const keys = { a: "anchor", s: "stem", f: "align", g: "interpolate", e: "delta" } as const;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.closest("dialog, [role=dialog]"))) return;
      const kind = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey ? keys[e.key.toLowerCase() as keyof typeof keys] : undefined;
      if (!kind) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      addTt(kind);
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [active, tool, addTt]);

  // SMO-72: Delete removes the selected TrueType hint.
  useEffect(() => {
    if (!active || tool !== "tt" || ttSel === null) return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        e.stopImmediatePropagation();
        saveTt(removeHint(layer?.ttHints ?? [], ttSel));
        setTtSelHint(null);
      }
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [active, tool, ttSel, layer, saveTt]);

  const setMetricsKey = useCallback((metric: MetricName, key: string | null) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.setMetricsKey(glyph, masterId, metric, key));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  const setMetric = useCallback((metric: MetricName, value: number) => {
    chain.current = chain.current.then(async () => {
      try {
        // Typing a number replaces the metrics key for that value.
        const keys = latest.current.layer?.metricsKeys;
        const has = metric === "lsb" ? keys?.left : metric === "rsb" ? keys?.right : keys?.width;
        if (has) accept(await backend.setMetricsKey(glyph, masterId, metric, null));
        accept(await backend.setMetric(glyph, masterId, metric, value));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  // ---------- Guides ----------

  /** Saves a guide list as one undoable step; global guides reach every glyph of the master. */
  const saveGuides = useCallback((scope: GuideScope, guides: Guide[]) => {
    chain.current = chain.current.then(async () => {
      try {
        if (scope === "local") accept(await backend.setGuides(glyph, masterId, guides));
        else {
          const info = await backend.setMasterGuides(master, guides);
          onCommitted(info.status);
          const l = await backend.glyphLayer(glyph, masterId);
          setLayer(l);
          setLocalGuides(l.guides);
          setGlobalGuides(l.masterGuides);
        }
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, master, accept, onCommitted, onError]);

  const updateGuide = useCallback((ref: GuideRef, patch: Partial<Guide>) => {
    const list = ref.scope === "local" ? latest.current.localGuides : latest.current.globalGuides;
    saveGuides(ref.scope, list.map((g, i) => (i === ref.index ? { ...g, ...patch } : g)));
  }, [saveGuides]);

  const deleteGuide = useCallback((ref: GuideRef) => {
    const list = ref.scope === "local" ? latest.current.localGuides : latest.current.globalGuides;
    saveGuides(ref.scope, list.filter((_, i) => i !== ref.index));
    setGuideSel(null);
  }, [saveGuides]);

  const addGuideAt = useCallback((x: number, y: number, angle: number) => {
    const list = latest.current.localGuides;
    saveGuides("local", [...list, { x, y, angle, locked: false }]);
    setGuideSel({ scope: "local", index: list.length });
  }, [saveGuides]);

  /** Moves the selected guide between the layer and the master as one undoable step. */
  const switchGuideScope = useCallback((ref: GuideRef) => {
    const toGlobal = ref.scope === "local";
    chain.current = chain.current.then(async () => {
      try {
        const l = await backend.setGuideScope(glyph, masterId, ref.index, toGlobal);
        accept(l);
        setGuideSel({ scope: toGlobal ? "global" : "local", index: (toGlobal ? l.masterGuides : l.guides).length - 1 });
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  // ---------- Background ----------

  /** Ctrl+B: the background becomes the drawing; the outline shows as a tint behind it. */
  const toggleBackground = useCallback(() => {
    const l = latest.current.layer;
    if (!l) return;
    const next = !latest.current.editingBackground;
    setEditingBackground(next);
    setPaths(next ? l.background?.paths ?? [] : l.paths);
    setComps(fromView(next ? l.background?.components ?? [] : l.components));
    setAnchors(next ? [] : l.anchors);
    setSelection(new Set());
    setCompSel(new Set());
    setAnchorSel(new Set());
    pen.current = { path: null, pendingOut: null };
  }, []);

  /** The current selection for transform and background commands; empty means the whole layer. */
  const currentSelection = useCallback((): Selection => {
    const { selection, compSel, anchorSel, editingBackground } = latest.current;
    return {
      nodes: [...selection].map(parseKey),
      components: [...compSel],
      anchors: editingBackground ? [] : [...anchorSel],
    };
  }, []);

  // ---------- Transform panel ----------

  const contentBounds = (): Bounds | null => {
    const { paths, comps, selection, compSel } = latest.current;
    const useSel = selection.size > 0 || compSel.size > 0;
    const pathIdx = new Set([...selection].map((k) => parseKey(k)[0]));
    let b: Bounds | null = null;
    const add = (nb: Bounds | null) => {
      if (!nb) return;
      b = b === null ? nb : { minX: Math.min(b.minX, nb.minX), minY: Math.min(b.minY, nb.minY), maxX: Math.max(b.maxX, nb.maxX), maxY: Math.max(b.maxY, nb.maxY) };
    };
    paths.forEach((p, i) => { if (!useSel || pathIdx.has(i)) add(svgBounds(pathsToSvg([p]))); });
    comps.forEach((c, i) => {
      if (!useSel || compSel.has(i)) {
        const cb = svgBounds(c.svg);
        if (cb) add({ minX: cb.minX + c.dx, minY: cb.minY + c.dy, maxX: cb.maxX + c.dx, maxY: cb.maxY + c.dy });
      }
    });
    return b;
  };

  /** Applies one transform value at once; the fields then read neutral again. */
  const applyTransform = (patch: Partial<typeof tf>) => {
    const v = { ...tf, sx: 100, sy: 100, rot: 0, kx: 0, ky: 0, mh: false, mv: false, ...patch };
    if (!v.mh && !v.mv) setLastTf(patch);
    // With the image picked and no outline selected, the palette works on the image.
    const { selection, compSel, anchorSel } = latest.current;
    const picked = selection.size + compSel.size + anchorSel.size === 0 ? handleImage() : null;
    const b = picked ? imageBounds(picked, shownPart(picked, imageData!.width, imageData!.height)) : contentBounds();
    // Past the nine box points: a height of the font, or the point the tools turn about.
    const metrics = latest.current.layer?.metrics;
    const mid = xLineFor(latest.current.layer?.display, metrics?.xHeight ?? 0).y;
    const heights = metrics ? [0, mid / 2, mid, metrics.capHeight / 2, metrics.capHeight] : [];
    const o = !b ? { x: 0, y: 0 } : v.from === null ? originPoint(b, v.origin) : v.from === 14 ? spinAt ?? originPoint(b, 4) : { x: (b.minX + b.maxX) / 2, y: heights[v.from - 9] ?? 0 };
    const r = (v.rot * Math.PI) / 180;
    const scale = [v.sx / 100, 0, 0, v.sy / 100, 0, 0];
    const skew = [1, Math.tan((v.ky * Math.PI) / 180), Math.tan((v.kx * Math.PI) / 180), 1, 0, 0];
    const rotate = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
    const mirror = [v.mh ? -1 : 1, 0, 0, v.mv ? -1 : 1, 0, 0];
    // Same order as the engine's panel affine: scale, skew, rotate, mirror.
    // The engine wraps it about the origin, so it is sent without a shift.
    const affine = mulAffine(mirror, mulAffine(rotate, mulAffine(skew, scale)));
    if (picked) {
      strokeCall(() => backend.setLayerImage(glyph, masterId, transformImage(picked, affine, o)));
      return;
    }
    const bg = latest.current.editingBackground;
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.transform(glyph, masterId, currentSelection(), affine, [o.x, o.y], v.allMasters && !bg, bg));
      } catch (e) {
        onError(e);
      }
    });
  };

  /** The points that move with a selection: the selected ones and the handles of
   *  selected on-curve nodes (they aren't snap targets for themselves). */
  const movingKeys = (base: EditPath[], sel: Set<string>): Set<string> => {
    const out = new Set(sel);
    for (const k of sel) {
      const [pi, ni] = parseKey(k);
      const p = base[pi];
      if (!p || !isOn(p.nodes[ni])) continue;
      const n = p.nodes.length;
      for (const step of [-1, 1]) {
        const j = p.closed ? (ni + step + n) % n : ni + step;
        if (j >= 0 && j < n && !isOn(p.nodes[j])) out.add(nodeKey(pi, j));
      }
    }
    return out;
  };

  /** What a drag can snap to: the other nodes' x and y, the metric lines, the
   *  sidebearings and the middle of the width. */
  const snapTargets = (exclude: Set<string>): { xs: number[]; ys: number[] } => {
    const l = latest.current.layer;
    const xs: number[] = l ? [0, l.width, l.width / 2] : [0];
    const ys: number[] = l ? [0, xLineFor(l.display, l.metrics.xHeight).y, l.metrics.capHeight, l.metrics.ascender, l.metrics.descender] : [0];
    if (snapToBackground && showBackground && !latest.current.editingBackground) {
      for (const p of l?.background?.paths ?? []) {
        for (const n of p.nodes) {
          if (n.kind !== "offcurve") { xs.push(n.x); ys.push(n.y); }
        }
      }
    }
    drag.current?.base.forEach((p, pi) => {
      if (p.locked) return;
      p.nodes.forEach((n, ni) => {
        if (exclude.has(nodeKey(pi, ni))) return;
        xs.push(n.x);
        ys.push(n.y);
      });
    });
    return { xs, ys };
  };

  /** The coordinate the "Align to" choice stands for, or undefined for the selection's box. */
  const alignTarget = (op: AlignOp, l: LayerView): number | undefined => {
    const horizontal = op === "left" || op === "h-center" || op === "right";
    const vertical = op === "top" || op === "v-center" || op === "bottom";
    if (horizontal && alignTo === "width") return op === "left" ? 0 : op === "right" ? l.width : l.width / 2;
    if (vertical && alignTo === "xHeight") return xLineFor(l.display, l.metrics.xHeight).y;
    if (vertical && alignTo !== "selection" && alignTo !== "width") return alignTo === "baseline" ? 0 : l.metrics[alignTo];
    return undefined;
  };

  // A preview made for an earlier selection or drawing is dropped.
  useEffect(() => { ghostSeq.current++; setAlignGhost(null); }, [selection, compSel, anchorSel, layer]);

  const showAlignGhost = (op: AlignOp | null) => {
    const seq = ++ghostSeq.current;
    const l = latest.current.layer;
    if (!op || !l || latest.current.editingBackground) { setAlignGhost(null); return; }
    backend.alignPreview(glyph, masterId, currentSelection(), op, alignTarget(op, l), tf.origin)
      .then((g) => { if (seq === ghostSeq.current) setAlignGhost(g); }, () => {});
  };

  /** Aligns or distributes the selection; `origin` is for Align Selection ("points"). */
  const runAlign = (op: AlignOp) => {
    const l = latest.current.layer;
    if (!l || latest.current.editingBackground) return;
    showAlignGhost(null);
    const to = alignTarget(op, l);
    const sel = currentSelection();
    const name = ALIGN_BUTTONS.find(([id]) => id === op)?.[1] ?? "Align Selection";
    const before = JSON.stringify([latest.current.paths, latest.current.comps.map((c) => c.transform)]);
    chain.current = chain.current.then(async () => {
      try {
        const next = await backend.alignSelection(glyph, masterId, sel, op, to, tf.origin);
        accept(next);
        if (JSON.stringify([next.paths, next.components.map((c) => c.transform)]) !== before) onAligned?.(t("Done: {action}", { action: t(name) }));
      } catch (e) {
        onError(e);
      }
    });
  };

  // runCommand is memoized; it reaches the current origin and target through this.
  const runAlignRef = useRef(runAlign);
  runAlignRef.current = runAlign;

  // ---------- Measure ----------

  const runMeasure = (p0: Pt, p1: Pt) => {
    const seq = ++measureSeq.current;
    backend.measure(glyph, masterId, [p0.x, p0.y], [p1.x, p1.y], latest.current.editingBackground)
      .then((m) => { if (seq === measureSeq.current) setMeasurement(m); }, () => {});
  };

  useEffect(() => {
    if (tool !== "measure") { setMeasureLine(null); setMeasurement(null); }
  }, [tool]);

  // ---------- View ----------

  const loaded = layer !== null;
  const measured = useRef<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    // The canvas container only exists once the layer has loaded.
    const el = wrapRef.current;
    if (!el || !loaded) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 10) return; // hidden tab
      measured.current = { w: r.width, h: r.height };
      setSize((s) => (s.w === r.width && s.h === r.height ? s : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [loaded, active]);

  /** The view the last fit made, to tell whether the person has zoomed or panned since. */
  const autoView = useRef<View | null>(null);
  const fit = useCallback(() => {
    const l = latest.current.layer;
    const m = measured.current;
    if (!l || !m) return;
    const { ascender, descender } = l.metrics;
    // Fit above the floating tool bar, so the descender isn't behind it.
    const free = Math.max(m.h - TOOLBAR_SPACE, 100);
    const h = (ascender - descender) * 1.15;
    const w = Math.max(l.width, 200) * 1.6;
    const s = Math.min(free / h, m.w / w);
    autoView.current = { s, ox: m.w / 2 - (l.width * s) / 2, oy: free / 2 + ((ascender + descender) / 2) * s };
    setView(autoView.current);
  }, []);

  // Fits on opening, and again when the canvas changes size while still as fitted.
  const fittedSize = useRef(size);
  useEffect(() => {
    if (!layer || !measured.current) return;
    const resized = fittedSize.current !== size;
    fittedSize.current = size;
    if (!fitted.current || (resized && view === autoView.current)) {
      fitted.current = true;
      fit();
    }
  }, [layer, size, view, fit]);

  useEffect(() => { if (fitted.current) viewed.current?.(view); }, [view]);

  const toScreen = (x: number, y: number): Pt => ({ x: view.ox + x * view.s, y: view.oy - y * view.s });
  const toWorld = (sx: number, sy: number): Pt => ({ x: (sx - view.ox) / view.s, y: (view.oy - sy) / view.s });
  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** Every on-curve node with where it goes: the next master up and down, its curve and the midpoint knob. */
  const hoiKnobs = () => {
    const out: { pi: number; ni: number; p0: [number, number]; p1?: [number, number]; down?: [number, number]; kind: HoiKind | null; mid: [number, number] }[] = [];
    if (!hoi) return out;
    paths.forEach((path, pi) => path.nodes.forEach((n, ni) => {
      if (!isOn(n)) return;
      const p0: [number, number] = [n.x, n.y];
      const p1 = hoi.up?.[pi]?.[ni];
      const down = hoi.down?.[pi]?.[ni];
      let kind: HoiKind | null = hoi.curves.find((c) => c.path === pi && c.node === ni)?.kind ?? null;
      if (hoiDrag && hoiDrag.pi === pi && hoiDrag.ni === ni) kind = { type: "through", x: hoiDrag.x, y: hoiDrag.y };
      const mid = p1 ? hoiAt(kind, p0, p1, 0.5) : p0;
      out.push({ pi, ni, p0, p1, down, kind, mid });
    }));
    return out;
  };
  const gridStep = layer?.grid && layer.grid.spacing > 0 && layer.grid.subdivision > 0 ? layer.grid.spacing / layer.grid.subdivision : 0;
  const snapV = (v: number) => (gridStep ? Math.round(v / gridStep) * gridStep : Math.round(v));
  const round = (p: Pt): Pt => ({ x: snapV(p.x), y: snapV(p.y) });

  const zoomAt = useCallback((factor: number, sx: number, sy: number) => {
    setView((v) => zoomView(v, factor, { x: sx, y: sy }));
  }, []);

  useEffect(() => {
    // Attached once the canvas exists (after the layer loads).
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // A trackpad pinch arrives as Ctrl + wheel in small steps, so it gets a stronger factor.
      const step = e.ctrlKey && Math.abs(e.deltaY) < 50 ? 1.01 : 1.0015;
      if (e.ctrlKey || e.altKey) zoomAt(Math.pow(step, -e.deltaY), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => wheelPan(v, e));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, loaded]);

  // ---------- Hit testing ----------

  /** Where a TrueType hint's marker sits on screen (SMO-72): halfway along a stem,
   *  align or diagonal; beside the node (up and right) for the kinds on one node, so
   *  the node itself can still be picked. */
  function ttMarkerAt(h: TtHint): Pt | null {
    const n = (r?: NodeRef | null) => (r ? paths[r[0]]?.nodes[r[1]] : undefined);
    const o = n(h.origin);
    if (!o) return null;
    const tg = n(h.target);
    if (tg && !MARKER_ON_NODE.has(h.kind)) return toScreen((o.x + tg.x) / 2, (o.y + tg.y) / 2);
    const p = toScreen(o.x, o.y);
    return { x: p.x + 14, y: p.y - 14 };
  }

  function hitNode(sp: Pt): string | null {
    if (!showNodes) return null;
    let best: string | null = null;
    let bestD = HIT * nodeScale;
    paths.forEach((p, pi) => {
      if (p.locked) return;
      p.nodes.forEach((n, ni) => {
        const q = toScreen(n.x, n.y);
        const d = Math.hypot(q.x - sp.x, q.y - sp.y) - (isOn(n) ? 0.5 : 0);
        if (d <= bestD) { bestD = d; best = nodeKey(pi, ni); }
      });
    });
    return best;
  }

  /** Topmost path whose outline runs under the point (for the path context menu). */
  function hitPath(wp: Pt): number | null {
    const els = svgRef.current?.querySelectorAll<SVGPathElement>("path[data-path]") ?? [];
    for (let i = els.length - 1; i >= 0; i--) {
      if (els[i].isPointInStroke(new DOMPoint(wp.x, wp.y))) return Number(els[i].dataset.path);
    }
    return null;
  }

  /** The smallest closed path whose inside holds the point: the shape a click means. */
  function hitFill(wp: Pt): number | null {
    let best: number | null = null;
    let bestArea = Infinity;
    for (const el of svgRef.current?.querySelectorAll<SVGPathElement>("path[data-path]") ?? []) {
      const pi = Number(el.dataset.path);
      if (!paths[pi]?.closed || paths[pi].locked || !el.isPointInFill(new DOMPoint(wp.x, wp.y))) continue;
      const box = el.getBBox();
      if (box.width * box.height < bestArea) { best = pi; bestArea = box.width * box.height; }
    }
    return best;
  }

  /** Topmost component whose filled outline contains the point. */
  /** The annotation under a screen point: near its spot, or on a circle's ring. */
  function hitAnnotation(sp: Pt): number | null {
    const list = layer?.annotations ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      const p = toScreen(a.x, a.y);
      const d = Math.hypot(p.x - sp.x, p.y - sp.y);
      if (a.kind === "circle" && Math.abs(d - ((a.size || 120) / 2) * view.s) <= HIT + 2) return i;
      if (a.kind === "text") {
        const box = noteBox(a, view.s, t("Note"));
        if (sp.x >= p.x && sp.x <= p.x + box.w && sp.y >= p.y && sp.y <= p.y + box.h) return i;
      }
      if (d <= HIT + 6) return i;
      // An arrow is picked anywhere along its shaft, not only at its head.
      const tail = a.kind === "arrow" ? annotationHandle(a, p, view.s, "") : null;
      if (tail && segmentDistance(sp, p, tail) <= HIT) return i;
    }
    return null;
  }

  /** Whether a font-unit point is on the (unlocked, shown) placed image. */
  function hitImage(wp: Pt): boolean {
    const im = layer?.image;
    if (!im || im.locked || !showImage || !imageData?.width) return false;
    const l = toImage(im, wp);
    const [cx, cy, cw, ch] = shownPart(im, imageData.width, imageData.height);
    return l.x >= cx && l.x <= cx + cw && l.y >= cy && l.y <= cy + ch;
  }

  /** The selected image, when its handles can be used. */
  function handleImage(): LayerImage | null {
    const im = layer?.image;
    return imgSel && activeTool === "select" && im && !im.locked && !editingBackground && showImage && imageData?.width ? im : null;
  }

  /** The handle under a screen point: a corner to resize (or crop), or just outside it to turn. */
  function imageHandleAt(sp: Pt, wp: Pt, crop: boolean): { kind: "scale" | "rotate" | "crop"; corner: number } | null {
    const im = handleImage();
    if (!im) return null;
    const at = corners(im, shownPart(im, imageData!.width, imageData!.height)).map((c) => toScreen(c.x, c.y));
    const near = at.map((c) => Math.hypot(c.x - sp.x, c.y - sp.y));
    const corner = near.indexOf(Math.min(...near));
    if (near[corner] <= HIT + 3) return { kind: crop ? "crop" : "scale", corner };
    return near[corner] <= HIT + 20 && !hitImage(wp) ? { kind: "rotate", corner } : null;
  }

  function hitComponent(wp: Pt): number | null {
    const els = svgRef.current?.querySelectorAll<SVGPathElement>("path[data-comp]") ?? [];
    for (let i = els.length - 1; i >= 0; i--) {
      const idx = Number(els[i].dataset.comp);
      const c = comps[idx];
      if (c && els[i].isPointInFill(new DOMPoint(wp.x - c.dx, wp.y - c.dy))) return idx;
    }
    return null;
  }

  function hitAnchor(sp: Pt): string | null {
    if (!showAnchors) return null;
    let best: string | null = null;
    let bestD = HIT;
    for (const a of anchors) {
      const q = toScreen(a.x, a.y);
      const d = Math.hypot(q.x - sp.x, q.y - sp.y);
      if (d <= bestD) { bestD = d; best = a.name; }
    }
    return best;
  }

  /** Nearest guide line within reach; local guides win over global ones at equal distance. */
  function hitGuide(sp: Pt): GuideRef | null {
    if (!showGuides) return null;
    let best: GuideRef | null = null;
    let bestD = HIT;
    const test = (gs: Guide[], scope: GuideScope) => gs.forEach((g, index) => {
      if (scope === "global" && !guideShows(g.glyphs, glyph)) return;
      const p = toScreen(g.x, g.y);
      const a = (g.angle * Math.PI) / 180;
      const dx = Math.cos(a), dy = -Math.sin(a);
      const dist = Math.abs((sp.x - p.x) * -dy + (sp.y - p.y) * dx);
      if (dist <= bestD) { bestD = dist; best = { scope, index }; }
    });
    test(globalGuides, "global");
    test(localGuides, "local");
    return best;
  }

  // ---------- Pointer interaction ----------

  const activeTool: Tool = zoomDown ? "zoom" : spaceDown ? "hand" : rulerDown ? "measure" : tool;

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (!layer) return;
    setCtxMenu(null);
    setSelHints((s) => (s.length ? [] : s));
    svgRef.current!.setPointerCapture(e.pointerId);
    const sp = local(e);
    const wp = toWorld(sp.x, sp.y);
    const base = clonePaths(paths);
    const baseComps = comps.map((c) => ({ ...c }));
    const baseAnchors = anchors.map((a) => ({ ...a }));
    if (e.button === 1 || activeTool === "hand") {
      drag.current = { mode: "pan", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, startView: view };
      return;
    }
    if (activeTool === "zoom" && e.button === 0) {
      // Zoom tool (SMO-49): a click zooms, a drag fits its rectangle.
      drag.current = { mode: "zoom", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      return;
    }
    if (e.button !== 0) return;
    if (pluginTool && pluginTools.includes(pluginTool)) {
      void onPluginRun?.(pluginTool, { x: Math.round(wp.x), y: Math.round(wp.y), shift: e.shiftKey }, glyph, masterId);
      return;
    }

    // A locked glyph refuses every edit; looking and measuring stay possible.
    if (layer.glyphLocked && activeTool !== "measure") {
      onWarning?.(t("This glyph is locked. Unlock it to edit."));
      return;
    }

    const grabbed = imageHandleAt(sp, wp, imgCropping || (e.altKey && (e.ctrlKey || e.metaKey)));
    if (grabbed) {
      imgHandle.current = grabbed;
      drag.current = { mode: "image-handle", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      return;
    }
    // Clicking away from the image also ends cropping it.
    if (activeTool === "select") {
      setImgSel(false);
      if (!hitImage(wp)) setImgCropping(false);
    }

    if (activeTool === "measure") {
      const p = { x: Math.round(wp.x * 10) / 10, y: Math.round(wp.y * 10) / 10 };
      setMeasureLine({ p0: p, p1: p });
      setMeasurement(null);
      drag.current = { mode: "measure", startScreen: sp, startWorld: p, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (activeTool === "annotate") {
      const list = layer.annotations ?? [];
      if (annSub === "select") {
        // The canvas keeps the focus where it is, so a note being typed is left here and saved.
        if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
        const one = annSel.length === 1 ? list[annSel[0]] : undefined;
        const knob = one && annotationHandle(one, toScreen(one.x, one.y), view.s, t("Note"));
        if (knob && Math.hypot(knob.x - sp.x, knob.y - sp.y) <= HIT + 3) {
          drag.current = { mode: "annhandle", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
          return;
        }
        const hit = hitAnnotation(sp);
        // Shift adds or removes one; a plain press on a picked one drags them all.
        const next = hit === null ? (e.shiftKey ? annSel : [])
          : e.shiftKey ? (annSel.includes(hit) ? annSel.filter((i) => i !== hit) : [...annSel, hit])
          : annSel.includes(hit) ? annSel : [hit];
        setAnnSel(next);
        if (hit !== null && next.includes(hit)) drag.current = { mode: "annot", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
        return;
      }
      const p = round(wp);
      const fresh: Annotation = { kind: annSub, x: p.x, y: p.y, ...(annSub === "arrow" ? { angle: 225 } : {}), ...(annSub === "circle" ? { size: 120 } : {}), ...(annSub === "text" ? { text: "", size: 200 } : {}) };
      saveAnnotations([...list, fresh]);
      setAnnSel([list.length]);
      if (annSub === "text") setAnnSub("select");
      return;
    }

    if (activeTool === "tt") {
      // A hint's marker selects the hint; a node joins the picked ones.
      for (const { hint } of hintsFor(layer.ttHints ?? [], ttAxis === "y")) {
        const ms = ttMarkerAt(hint);
        if (ms && Math.hypot(ms.x - sp.x, ms.y - sp.y) <= HIT) {
          if (e.shiftKey && ttSelHint) setTtAlso((l) => (l.includes(hint) || hint === ttSelHint ? l.filter((x) => x !== hint) : [...l, hint].slice(-2)));
          else { setTtSelHint(hint); setTtAlso([]); }
          return;
        }
      }
      const hit = hitNode(sp);
      setTtSelHint(null);
      setTtAlso([]);
      if (hit) {
        const [pi, ni] = hit.split(":").map(Number);
        setTtPicked((p) => pickNode(p, [pi, ni], e.shiftKey));
      } else {
        setTtPicked([]);
      }
      return;
    }

    if (activeTool === "hoi") {
      // A midpoint knob starts a drag; a node chooses which curve the panel edits.
      for (const k of hoiKnobs()) {
        const s = toScreen(k.mid[0], k.mid[1]);
        if (Math.hypot(s.x - sp.x, s.y - sp.y) <= HIT) {
          setHoiSel({ pi: k.pi, ni: k.ni });
          if (hoi?.up) drag.current = { mode: "hoi", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, pi: k.pi, ni: k.ni };
          return;
        }
      }
      const node = hoiKnobs().find((k) => { const s = toScreen(k.p0[0], k.p0[1]); return Math.hypot(s.x - sp.x, s.y - sp.y) <= HIT; });
      setHoiSel(node ? { pi: node.pi, ni: node.ni } : null);
      return;
    }

    if (activeTool === "pixel") {
      const size = layer.grid?.spacing ?? 0;
      if (size < 2) {
        onWarning?.(t("The pixel tool needs a grid spacing of 2 or more (Font settings › Grid)."));
        return;
      }
      if (!glyphNames.has("pixel")) {
        setAskPixelGlyph(true);
        return;
      }
      if (glyph === "pixel") {
        onWarning?.(t("The pixel glyph can't be drawn with itself."));
        return;
      }
      const c: [number, number] = [Math.floor(wp.x / size) * size, Math.floor(wp.y / size) * size];
      const present = comps.some((k) => k.base === "pixel" && k.transform[4] === c[0] && k.transform[5] === c[1] && k.transform[0] === 1 && k.transform[3] === 1);
      setPixelDraft({ on: !present, cells: [c] });
      drag.current = { mode: "pixel", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (activeTool === "knife") {
      const p = round(wp);
      setKnifeLine({ p0: p, p1: p });
      drag.current = { mode: "knife", startScreen: sp, startWorld: p, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (activeTool === "select" && !editingBackground && !layer.glyphLocked) {
      // Smart handles sit on top of everything else.
      for (const [ci, c] of comps.entries()) {
        for (const h of (c.handles ?? []).filter((h) => showHandle(h, compSel.has(ci), showBoundingBox))) {
          const p = toScreen(h.at[0] + c.dx, h.at[1] + c.dy);
          if (Math.hypot(p.x - sp.x, p.y - sp.y) <= HIT + 2) {
            setSmartDrag({ ci, h, value: h.value });
            drag.current = { mode: "smart", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
            return;
          }
        }
      }
    }

    if (activeTool === "select") {
      const ah = hitAnchor(sp);
      const shapeBox = boxFor === selection && !layer.glyphLocked ? selectedBounds(paths, selection) : null;
      if (shapeBox) {
        // A handle resizes; just outside a corner rotates.
        let handle = -1;
        let turn = false;
        HANDLES.forEach((_, i) => {
          const h = handlePoint(shapeBox, i);
          const at = toScreen(h.x, h.y);
          const d = Math.hypot(at.x - sp.x, at.y - sp.y);
          if (d <= HIT) { handle = i; turn = false; }
          else if (handle < 0 && i % 2 === 0 && d <= HIT + 16 && (wp.x < shapeBox.minX || wp.x > shapeBox.maxX) && (wp.y < shapeBox.minY || wp.y > shapeBox.maxY)) { handle = i; turn = true; }
        });
        if (handle >= 0) {
          drag.current = { mode: turn ? "rotate" : "resize", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, gi: handle };
          return;
        }
      }
      const hit = ah ? null : hitNode(sp);
      const gh = ah || hit ? null : hitGuide(sp);
      const seg: Segment | null = ah || hit || gh || layer.glyphLocked || !showNodes ? null : hitSegment(paths, wp, (HIT * nodeScale) / view.s);
      const comp = ah || hit || gh || seg ? null : hitComponent(wp);
      if (seg && e.altKey && wholePaths(paths, selection, 0)?.includes(seg.pi)) {
        // Alt-dragging a selected whole path by its outline duplicates it (SMO-45).
        drag.current = { mode: "move", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
        return;
      }
      if (seg && e.altKey) {
        // Alt+click on a straight segment: a curve with handles at thirds (SMO-91).
        const next = lineToCurve(paths, seg);
        if (next) {
          setPaths(next);
          commit(next);
          setSelection(new Set());
        }
        return;
      }
      if (seg) {
        // Clicking a segment selects its two nodes; dragging moves them with their handles.
        const keys = segmentKeys(seg);
        const sel = e.shiftKey ? new Set([...selection, ...keys]) : keys;
        if (!e.shiftKey) { setCompSel(new Set()); setAnchorSel(new Set()); }
        setSelection(sel);
        setGuideSel(null);
        drag.current = { mode: "move", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, pi: seg.pi, ni: seg.start };
        return;
      }
      if (ah) {
        let sel = anchorSel;
        if (e.shiftKey) {
          sel = new Set(anchorSel);
          if (sel.has(ah)) sel.delete(ah); else sel.add(ah);
        } else if (!anchorSel.has(ah)) {
          sel = new Set([ah]);
          setSelection(new Set());
          setCompSel(new Set());
        }
        setAnchorSel(sel);
        setGuideSel(null);
        drag.current = { mode: "anchor", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, anchor: ah };
      } else if (hit) {
        const { selection: sel, fresh } = clickNode(selection, hit, e.shiftKey);
        if (fresh) {
          setCompSel(new Set());
          setAnchorSel(new Set());
        }
        setSelection(sel);
        setGuideSel(null);
        const [hpi, hni] = parseKey(hit);
        drag.current = { mode: "move", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, pi: hpi, ni: hni };
      } else if (gh) {
        setGuideSel(gh);
        setSelection(new Set());
        setCompSel(new Set());
        setAnchorSel(new Set());
        // The knob moves the guide; anywhere else on the line turns it about the knob.
        const held = (gh.scope === "local" ? localGuides : globalGuides)[gh.index];
        const knob = toScreen(held.x, held.y);
        const turn = !held.angleLocked && !e.altKey && Math.hypot(knob.x - sp.x, knob.y - sp.y) > HIT * 2;
        drag.current = { mode: "guide", turn, startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, scope: gh.scope, gi: gh.index, baseLocal: localGuides.map((g) => ({ ...g })), baseGlobal: globalGuides.map((g) => ({ ...g })) };
      } else if (comp !== null) {
        let sel = compSel;
        if (e.shiftKey) {
          sel = new Set(compSel);
          if (sel.has(comp)) sel.delete(comp); else sel.add(comp);
        } else if (!compSel.has(comp)) {
          sel = new Set([comp]);
          setSelection(new Set());
          setAnchorSel(new Set());
        }
        setCompSel(sel);
        setGuideSel(null);
        drag.current = { mode: "move", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      } else if (!layer.glyphLocked && !e.altKey && !e.ctrlKey && selectShape === "rect" && showNodes && hitFill(wp) !== null) {
        // Clicking inside a shape picks the whole shape (SMO-510); Shift adds or removes it.
        const keys = pathNodeKeys(paths, hitFill(wp)!);
        const has = [...keys].every((k) => selection.has(k));
        let sel = selection;
        if (e.shiftKey) sel = new Set(has ? [...selection].filter((k) => !keys.has(k)) : [...selection, ...keys]);
        else if (!has) { sel = keys; setCompSel(new Set()); setAnchorSel(new Set()); }
        else sel = new Set(selection);
        setSelection(sel);
        setBoxFor(sel);
        setGuideSel(null);
        drag.current = { mode: "move", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      } else {
        setGuideSel(null);
        // Dragging out of the canvas edge pulls a new guide: vertical from the sides, horizontal from top/bottom.
        const angle = showGuides && (sp.x < EDGE || sp.x > size.w - EDGE) ? 90 : showGuides && (sp.y < EDGE || sp.y > size.h - EDGE) ? 0 : null;
        if (angle !== null) {
          setGuideDraft({ x: wp.x, y: wp.y, angle, locked: false });
          drag.current = { mode: "new-guide", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, angle };
        } else {
          // Shift adds to the selection, Ctrl takes away; Alt uses the other shape
          // (lasso or rectangle) for this drag.
          const selMode = selectModeFor(e);
          if (selMode === "replace") { setSelection(new Set()); setCompSel(new Set()); setAnchorSel(new Set()); }
          if (selMode === "replace" && hitImage(wp)) {
            setImgSel(true);
            setImageOpen(true);
            setBackgroundOpen(true);
            drag.current = { mode: "image", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
            return;
          }
          const lasso = (selectShape === "lasso") !== e.altKey;
          drag.current = { mode: "marquee", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, selMode, lasso: lasso ? [sp] : undefined };
        }
      }
      return;
    }

    if (activeTool === "rotate" || activeTool === "scale") {
      drag.current = { mode: "spin", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (activeTool === "pencil") {
      drag.current = { mode: "pencil", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, stroke: [wp] };
      setPencilPts([sp]);
      return;
    }

    if (activeTool === "rect" || activeTool === "ellipse") {
      drag.current = { mode: "shape", startScreen: sp, startWorld: round(wp), base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (activeTool === "pen") {
      const p = round(wp);
      if (pen.current.path === null && !layer.glyphLocked) {
        // A click on the outline edits it: a node opens the path, a segment gets a point
        // (with Shift at its nearest extreme or inflection).
        const node = hitNode(sp);
        if (node) {
          const [pi, ni] = parseKey(node);
          const opened = openAt(base, pi, ni);
          if (opened) { setPaths(opened); commit(opened); setSelection(new Set()); return; }
        } else {
          const seg = hitSegment(base, wp, (HIT * nodeScale) / view.s);
          if (seg) {
            const t = nearestT(base, seg, wp);
            const added = insertOnSegment(base, seg, e.shiftKey ? featureT(base, seg, t) ?? t : t);
            if (added) { setPaths(added.paths); commit(added.paths); setSelection(new Set([nodeKey(seg.pi, added.node)])); return; }
          }
        }
      }
      // Click the first point to close the path.
      const r = penDown(base, pen.current, p, (first) => {
        const fs = toScreen(first.x, first.y);
        return Math.hypot(fs.x - sp.x, fs.y - sp.y) <= HIT + 1;
      });
      pen.current = r.pen;
      if (r.closed) {
        setPaths(base);
        commit(base);
        rerender((n) => n + 1);
        return;
      }
      if (r.drag) drag.current = { mode: "pen", startScreen: sp, startWorld: p, base: clonePaths(base), baseComps, baseAnchors, moved: false, pi: r.drag.pi, ni: r.drag.ni };
      setPaths(base);
      setSelection(new Set());
      setCompSel(new Set());
      setAnchorSel(new Set());
    }
  }

  /** Rectangle or ellipse from drag start `a` to `b` (Shift makes it square). */
  const shapeFor = (a0: Pt, b0: Pt, square: boolean, centred = false): EditPath => {
    let a = a0, b = b0;
    if (square) {
      const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      b = { x: a.x + Math.sign(b.x - a.x || 1) * side, y: a.y + Math.sign(b.y - a.y || 1) * side };
    }
    if (centred) a = { x: 2 * a.x - b.x, y: 2 * a.y - b.y };
    return tool === "ellipse" ? ellipsePath(a.x, a.y, b.x, b.y) : rectPath(a.x, a.y, b.x, b.y);
  };

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const sp = local(e);
    const wp = toWorld(sp.x, sp.y);
    setCursor(round(wp));
    const d = drag.current;
    if (!d) {
      setHoverPath(activeTool === "select" && !editingBackground ? hitFill(wp) ?? hitPath(wp) : null);
      const g = activeTool === "select" && showGuides ? hitGuide(sp) : null;
      const box = activeTool === "select" && boxFor === selection ? selectedBounds(paths, selection) : null;
      const handle = box ? HANDLES.findIndex((_, i) => { const at = handlePoint(box, i), p = toScreen(at.x, at.y); return Math.hypot(p.x - sp.x, p.y - sp.y) <= 7; }) : -1;
      const guide = g ? `${g.scope}:${g.index}` : "";
      setHover((old) => (old.guide === guide && old.handle === handle ? old : { guide, handle }));
      return;
    }
    if (d.mode === "spin") {
      d.moved = d.moved || Math.hypot(sp.x - d.startScreen.x, sp.y - d.startScreen.y) > 3;
      if (!d.moved) return;
      // Nothing selected: the whole drawing turns, as in Glyphs.
      const keys = selection.size || compSel.size ? selection : allNodeKeys(d.base);
      const origin = spinAt ?? middle(selectedBounds(d.base, keys));
      if (!origin) return;
      const degrees = turnBy(origin, d.startWorld, wp, e.shiftKey);
      const ratio = (now: number, from: number, o: number) => (Math.abs(from - o) < 1 ? 1 : (now - o) / (from - o));
      let sx = ratio(wp.x, d.startWorld.x, origin.x), sy = ratio(wp.y, d.startWorld.y, origin.y);
      if (e.shiftKey) sx = sy = Math.hypot(wp.x - origin.x, wp.y - origin.y) / Math.max(1, Math.hypot(d.startWorld.x - origin.x, d.startWorld.y - origin.y));
      const move = (p: Pt) => activeTool === "rotate"
        ? rotatePoint(p, origin, degrees)
        : { x: Math.round(origin.x + (p.x - origin.x) * sx), y: Math.round(origin.y + (p.y - origin.y) * sy) };
      const next = d.base.map((path, pi) => ({ ...path, nodes: path.nodes.map((n, ni) => (keys.has(nodeKey(pi, ni)) && !path.locked ? { ...n, ...move(n) } : n)) }));
      d.lastPaths = next;
      setPaths(next);
      return;
    }
    if (d.mode === "resize" || d.mode === "rotate") {
      const b = selectedBounds(d.base, selection);
      if (!b || d.gi === undefined) return;
      let next: EditPath[];
      if (d.mode === "resize") {
        const r = resizeFor(b, d.gi, wp, e.shiftKey, e.altKey);
        next = scaleSelection(d.base, selection, r.sx, r.sy, r.origin).map((path) => ({ ...path, nodes: path.nodes.map((n) => ({ ...n, x: Math.round(n.x), y: Math.round(n.y) })) }));
      } else {
        const centre = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
        const degrees = turnBy(centre, d.startWorld, wp, e.shiftKey);
        const turning = new Set([...selection].map((k) => parseKey(k)[0]));
        next = d.base.map((path, pi) => (turning.has(pi) ? { ...path, nodes: path.nodes.map((n) => ({ ...n, ...rotatePoint(n, centre, degrees) })) } : path));
      }
      d.moved = true;
      d.lastPaths = next;
      setPaths(next);
      return;
    }
    if (d.mode === "pencil" && d.stroke) {
      // Every sample the pointer reported since the last event (pens and high-rate
      // mice report several per frame).
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      const screen = events.length ? events.map((ev) => local(ev)) : [sp];
      for (const q of screen) d.stroke.push(toWorld(q.x, q.y));
      d.moved = true;
      setPencilPts((pts) => (pts ? [...pts, ...screen] : screen));
      return;
    }
    if (!d.moved && Math.hypot(sp.x - d.startScreen.x, sp.y - d.startScreen.y) < 3) return;
    d.moved = true;

    if (d.mode === "image-handle") {
      const im = layer?.image, h = imgHandle.current;
      if (!im || !h || !imageData?.width) return;
      const crop = shownPart(im, imageData.width, imageData.height);
      setImgEdit(h.kind === "rotate" ? rotate(im, crop, d.startWorld, wp, e.shiftKey)
        : h.kind === "crop" ? cropTo(im, imageData.width, imageData.height, h.corner, wp)
        : resize(im, crop, h.corner, wp, e.shiftKey));
      return;
    }
    if (d.mode === "image") {
      setImgDrag({ dx: Math.round(wp.x - d.startWorld.x), dy: Math.round(wp.y - d.startWorld.y) });
      return;
    }
    if (d.mode === "hoi") {
      const p = round(wp);
      setHoiDrag({ pi: d.pi!, ni: d.ni!, x: p.x, y: p.y });
      return;
    }
    if (d.mode === "annhandle") {
      const a = (layer?.annotations ?? [])[annSel[0]];
      if (a) setAnnShape({ index: annSel[0], a: dragHandle(a, wp) });
      return;
    }
    if (d.mode === "annot") {
      setAnnDrag({ dx: Math.round(wp.x - d.startWorld.x), dy: Math.round(wp.y - d.startWorld.y) });
      return;
    }
    if (d.mode === "smart") {
      setSmartDrag((sd) => {
        if (!sd) return sd;
        const c = comps[sd.ci];
        const { h } = sd;
        // A Width or Height handle follows the box edge (SMO-90).
        if (h.edge) {
          const along = h.edge === "left" || h.edge === "right" ? wp.x - (c?.dx ?? 0) : wp.y - (c?.dy ?? 0);
          return { ...sd, value: Math.round(boxValue(h, along) * 10) / 10 };
        }
        const dx = h.atMax[0] - h.atMin[0], dy = h.atMax[1] - h.atMin[1];
        const len2 = dx * dx + dy * dy;
        if (len2 < 1e-9) return sd;
        const tt = Math.min(1, Math.max(0, ((wp.x - (c?.dx ?? 0) - h.atMin[0]) * dx + (wp.y - (c?.dy ?? 0) - h.atMin[1]) * dy) / len2));
        return { ...sd, value: Math.round((h.min + tt * (h.max - h.min)) * 10) / 10 };
      });
      return;
    }

    if (d.mode === "pan" && d.startView) {
      setView(panTo(d.startView, d.startScreen, sp));
    } else if (d.mode === "anchor") {
      let dx = snapV(wp.x - d.startWorld.x), dy = snapV(wp.y - d.startWorld.y);
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      // The grabbed anchor snaps to nodes and metric lines (Ctrl: off).
      const a0 = d.baseAnchors.find((a) => a.name === d.anchor);
      if (a0 && !e.ctrlKey) {
        const t = snapTargets(new Set());
        const r = magneticSnap({ x: a0.x + dx, y: a0.y + dy }, e.shiftKey && dx === 0 ? [] : t.xs, e.shiftKey && dy === 0 ? [] : t.ys, snapDistance / view.s);
        dx = r.x - a0.x;
        dy = r.y - a0.y;
        setSnapLine(r.lineX !== undefined || r.lineY !== undefined ? { x: r.lineX, y: r.lineY } : null);
      } else setSnapLine(null);
      d.lastAnchors = d.baseAnchors.map((a) => (anchorSel.has(a.name) ? { ...a, x: a.x + dx, y: a.y + dy } : a));
      setAnchors(d.lastAnchors);
    } else if (d.mode === "move") {
      let dx = snapV(wp.x - d.startWorld.x), dy = snapV(wp.y - d.startWorld.y);
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      // A dragged node landing near a guide snaps onto it (Ctrl: no snapping).
      let guideSnapped = false;
      if (showGuides && selection.size && !e.ctrlKey && snapDistance > 0) {
        const [pi, ni] = d.pi !== undefined && d.ni !== undefined && selection.has(nodeKey(d.pi, d.ni)) ? [d.pi, d.ni] : parseKey([...selection][0]);
        const n0 = d.base[pi]?.nodes[ni];
        if (n0) {
          const cand = { x: n0.x + dx, y: n0.y + dy };
          const thresh = snapDistance / view.s;
          let best: { ref: GuideRef; x: number; y: number; dist: number } | null = null;
          const test = (gs: Guide[], scope: GuideScope) => gs.forEach((g, index) => {
            // A master guide that isn't shown in this glyph attracts nothing.
            if (scope === "global" && !guideShows(g.glyphs, glyph)) return;
            const a = (g.angle * Math.PI) / 180;
            const nx = -Math.sin(a), ny = Math.cos(a);
            const signed = (cand.x - g.x) * nx + (cand.y - g.y) * ny;
            if (Math.abs(signed) <= thresh && (!best || Math.abs(signed) < best.dist)) {
              best = { ref: { scope, index }, x: cand.x - signed * nx, y: cand.y - signed * ny, dist: Math.abs(signed) };
            }
          });
          test(globalGuides, "global");
          test(localGuides, "local");
          if (best) {
            const b = best as { ref: GuideRef; x: number; y: number; dist: number };
            dx = b.x - n0.x;
            dy = b.y - n0.y;
            setSnapGuide(b.ref);
            guideSnapped = true;
          } else setSnapGuide(null);
        }
      } else setSnapGuide(null);
      // Otherwise the grabbed node snaps to other nodes' x and y, the metric lines and
      // the sidebearings (magnetic guides).
      setSnapLine(null);
      if (!guideSnapped && selection.size && !e.ctrlKey) {
        const [pi, ni] = d.pi !== undefined && d.ni !== undefined && selection.has(nodeKey(d.pi, d.ni)) ? [d.pi, d.ni] : parseKey([...selection][0]);
        const n0 = d.base[pi]?.nodes[ni];
        if (n0) {
          const t = snapTargets(movingKeys(d.base, selection));
          const r = magneticSnap({ x: n0.x + dx, y: n0.y + dy }, e.shiftKey && dx === 0 ? [] : t.xs, e.shiftKey && dy === 0 ? [] : t.ys, snapDistance / view.s);
          dx = r.x - n0.x;
          dy = r.y - n0.y;
          if (r.lineX !== undefined || r.lineY !== undefined) setSnapLine({ x: r.lineX, y: r.lineY });
        }
      }
      // Alt+drag of whole paths or components duplicates them: the selection moves and
      // a copy stays behind (SMO-45). Of single points, it moves them without their
      // handles (SMO-91).
      const copies = e.altKey && (dx !== 0 || dy !== 0) ? wholePaths(d.base, selection, compSel.size) : null;
      d.lastPaths = e.altKey && !copies ? movePointsOnly(d.base, selection, dx, dy) : moveSelection(d.base, selection, dx, dy);
      // Moving a component by hand takes it off its anchors.
      // Locked components (SMO-62) stay where they are, and aren't copied.
      d.lastComps = d.baseComps.map((c, i) => (compSel.has(i) && !c.locked && (dx !== 0 || dy !== 0) ? movedByHand(c, dx, dy) : c));
      if (copies) {
        d.lastPaths = withCopies(d.lastPaths, d.base, copies, (p) => ({ ...p, nodes: p.nodes.map((n) => ({ ...n })) }));
        d.lastComps = withCopies(d.lastComps, d.baseComps, [...compSel].filter((i) => !d.baseComps[i]?.locked), (c) => ({ ...c }));
      }
      setPaths(d.lastPaths);
      setComps(d.lastComps);
    } else if (d.mode === "guide" && d.scope && d.gi !== undefined) {
      const list = d.scope === "local" ? d.baseLocal! : d.baseGlobal!;
      const g = list[d.gi];
      if (g.locked) return;
      // Guides slide along their normal, keeping their angle.
      const a = (g.angle * Math.PI) / 180;
      const nx = -Math.sin(a), ny = Math.cos(a);
      const proj = (wp.x - d.startWorld.x) * nx + (wp.y - d.startWorld.y) * ny;
      const ng = d.turn ? { ...g, angle: guideAngle(g, wp, e.shiftKey) } : { ...g, x: g.x + proj * nx, y: g.y + proj * ny };
      d.lastGuide = ng;
      if (d.scope === "local") setLocalGuides(list.map((x, i) => (i === d.gi ? ng : x)));
      else setGlobalGuides(list.map((x, i) => (i === d.gi ? ng : x)));
    } else if (d.mode === "new-guide" && d.angle !== undefined) {
      const ng = { x: wp.x, y: wp.y, angle: d.angle, locked: false };
      d.lastGuide = ng;
      setGuideDraft(ng);
    } else if (d.mode === "measure") {
      let p1 = { x: Math.round(wp.x * 10) / 10, y: Math.round(wp.y * 10) / 10 };
      if (e.shiftKey) {
        // Shift: the line keeps to the nearest multiple of 45 degrees.
        const dx = p1.x - d.startWorld.x, dy = p1.y - d.startWorld.y, len = Math.hypot(dx, dy);
        const a45 = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        p1 = { x: Math.round((d.startWorld.x + Math.cos(a45) * len) * 10) / 10, y: Math.round((d.startWorld.y + Math.sin(a45) * len) * 10) / 10 };
      }
      setMeasureLine({ p0: d.startWorld, p1 });
      runMeasure(d.startWorld, p1);
    } else if (d.mode === "pixel") {
      const size = layer?.grid?.spacing ?? 0;
      if (size >= 2) {
        const c: [number, number] = [Math.floor(wp.x / size) * size, Math.floor(wp.y / size) * size];
        setPixelDraft((dr) => (dr && !dr.cells.some(([x, y]) => x === c[0] && y === c[1]) ? { ...dr, cells: [...dr.cells, c] } : dr));
      }
    } else if (d.mode === "knife") {
      setKnifeLine({ p0: d.startWorld, p1: round(wp) });
    } else if (d.mode === "marquee" && d.lasso) {
      d.lasso = extendLasso(d.lasso, sp);
      setLassoPts(d.lasso);
    } else if (d.mode === "zoom") {
      setMarquee({ x0: d.startScreen.x, y0: d.startScreen.y, x1: sp.x, y1: sp.y });
    } else if (d.mode === "marquee") {
      setMarquee({ x0: d.startScreen.x, y0: d.startScreen.y, x1: sp.x, y1: sp.y });
    } else if (d.mode === "shape") {
      setPreview(shapeFor(d.startWorld, round(wp), e.shiftKey, e.altKey));
    } else if (d.mode === "pen" && d.pi !== undefined && d.ni !== undefined) {
      const last = d.lastWorld ?? d.startWorld;
      d.lastWorld = wp;
      if (spaceDown) {
        const dx = Math.round(wp.x - last.x), dy = Math.round(wp.y - last.y);
        d.base = movePointsOnly(d.base, new Set([nodeKey(d.pi, d.ni)]), dx, dy);
        d.startWorld = { x: d.startWorld.x + dx, y: d.startWorld.y + dy };
        setPaths(d.base);
        return;
      }
      // Alt: only the next segment's handle follows (a corner); Ctrl: the incoming
      // handle keeps its length on one line with it (SMO-91).
      const out = { x: Math.round(wp.x), y: Math.round(wp.y) };
      const mode = d.lastIn ? (e.altKey ? "alt" : e.ctrlKey ? "ctrl" : null) : null;
      const fixedIn = mode && d.lastIn ? penInHandle(mode, d.startWorld, d.lastIn, out) : undefined;
      const { paths: next, pendingOut, inHandle } = penDrag(d.base, d.pi, d.ni, d.startWorld, wp, fixedIn, mode !== "alt");
      if (!mode) d.lastIn = inHandle;
      pen.current.pendingOut = pendingOut;
      d.lastPaths = next;
      setPaths(next);
    }
  }

  function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.mode === "zoom") {
      setMarquee(null);
      const sp = local(e);
      const fitted = zoomToRect(view, d.startScreen, sp, size.w, size.h);
      setView(fitted ?? zoomView(view, e.altKey ? 0.5 : 2, d.startScreen));
      return;
    }
    if (d.mode === "image-handle") {
      imgHandle.current = null;
      const next = imgEdit;
      if (next && d.moved && next !== layer?.image) strokeCall(() => backend.setLayerImage(glyph, masterId, next)).then(() => setImgEdit(null));
      else setImgEdit(null);
      return;
    }
    if (d.mode === "image") {
      const off = imgDrag;
      setImgDrag(null);
      if (off && d.moved && layer?.image && (off.dx || off.dy)) {
        const im = layer.image;
        strokeCall(() => backend.setLayerImage(glyph, masterId, { ...im, x: im.x + off.dx, y: im.y + off.dy }));
      }
      return;
    }
    if (d.mode === "hoi") {
      const k = hoiDrag;
      setHoiDrag(null);
      if (k && d.moved && hoi) strokeCall(() => backend.setHoi(glyph, masterId, hoi.axis, k.pi, k.ni, { type: "through", x: k.x, y: k.y }));
      return;
    }
    if (d.mode === "annhandle") {
      const shape = annShape;
      setAnnShape(null);
      if (shape && d.moved) saveAnnotations((layer?.annotations ?? []).map((a, i) => (i === shape.index ? shape.a : a)));
      return;
    }
    if (d.mode === "annot") {
      const off = annDrag;
      setAnnDrag(null);
      if (off && d.moved && (off.dx || off.dy)) saveAnnotations(moveAnnotations(layer?.annotations ?? [], annSel, off.dx, off.dy));
      return;
    }
    if (d.mode === "smart") {
      const sd = smartDrag;
      setSmartDrag(null);
      if (sd && d.moved && sd.value !== sd.h.value) {
        const c = comps[sd.ci];
        setComponentSmart(sd.ci, { ...(c?.smart ?? {}), [sd.h.axis]: sd.value });
      }
      return;
    }
    const sp = local(e);
    setSnapGuide(null);
    setSnapLine(null);
    // Commit what the last pointer move computed (state may not have re-rendered yet).
    if (d.mode === "guide" && d.moved && d.scope && d.gi !== undefined && d.lastGuide) {
      const g = { ...d.lastGuide, x: Math.round(d.lastGuide.x), y: Math.round(d.lastGuide.y) };
      // Alt leaves the guide where it was and drops a copy.
      const base = d.scope === "local" ? d.baseLocal! : d.baseGlobal!;
      const list = e.altKey ? [...base, g] : base.map((x, i) => (i === d.gi ? g : x));
      saveGuides(d.scope, list);
    } else if (d.mode === "new-guide") {
      // Dropped back on the edge strip: no guide.
      const inside = sp.x > EDGE && sp.x < size.w - EDGE && sp.y > EDGE && sp.y < size.h - EDGE;
      if (d.moved && inside && d.lastGuide) {
        const g = { ...d.lastGuide, x: Math.round(d.lastGuide.x), y: Math.round(d.lastGuide.y) };
        saveGuides("local", [...latest.current.localGuides, g]);
        setGuideSel({ scope: "local", index: latest.current.localGuides.length });
      }
      setGuideDraft(null);
    } else if (d.mode === "spin") {
      if (d.moved) commit(d.lastPaths ?? latest.current.paths);
      else setSpinAt(round(toWorld(sp.x, sp.y)));
    } else if ((d.mode === "move" || d.mode === "resize" || d.mode === "rotate") && d.moved) {
      let next = d.lastPaths ?? latest.current.paths;
      const only = d.mode === "move" && latest.current.selection.size === 1 ? parseKey([...latest.current.selection][0]) : null;
      const onto = only ? endNear(next, only[0], only[1], (HIT * nodeScale) / latest.current.view.s) : null;
      if (only && onto) {
        next = joinEnds(next, { pi: only[0], ni: only[1] }, onto);
        setPaths(next);
        setSelection(new Set());
      }
      commit(next, d.lastComps ?? latest.current.comps);
    }
    else if (d.mode === "anchor" && d.moved && e.altKey) {
      // Alt-dragging leaves the anchor where it was and puts a copy where it's dropped.
      const fin = d.lastAnchors ?? latest.current.anchors;
      const copy = fin.find((a) => a.name === d.anchor);
      setAnchors(d.baseAnchors);
      if (copy) {
        const taken = new Set(d.baseAnchors.map((a) => a.name));
        let n = 1;
        while (taken.has(`${copy.name}_${n}`)) n++;
        const name = `${copy.name}_${n}`;
        chain.current = chain.current.then(async () => {
          try {
            accept(await backend.addAnchor(glyph, masterId, name, copy.x, copy.y, true));
            setAnchorSel(new Set([name]));
          } catch (err) {
            onError(err);
          }
        });
      }
    }
    else if (d.mode === "anchor" && d.moved) {
      const fin = d.lastAnchors ?? latest.current.anchors;
      const moves = d.baseAnchors
        .filter((a) => anchorSel.has(a.name))
        .map((a) => {
          const b = fin.find((x) => x.name === a.name) ?? a;
          return { name: a.name, dx: b.x - a.x, dy: b.y - a.y };
        })
        .filter((m) => m.dx !== 0 || m.dy !== 0);
      moveAnchorsBy(moves);
    } else if (d.mode === "marquee" && d.moved && !(d.lasso && isLassoClick(d.lasso))) {
      // Use the drag's own points: state may not have re-rendered yet on a fast drag.
      const mode = d.selMode ?? "replace";
      let inside: (q: Pt) => boolean;
      if (d.lasso) {
        const poly = extendLasso(d.lasso, sp);
        inside = (q) => insidePolygon(q, poly);
      } else {
        const [x0, x1] = [Math.min(d.startScreen.x, sp.x), Math.max(d.startScreen.x, sp.x)];
        const [y0, y1] = [Math.min(d.startScreen.y, sp.y), Math.max(d.startScreen.y, sp.y)];
        inside = (q) => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
      }
      const nodeHits: string[] = [];
      if (showNodes) paths.forEach((p, pi) => {
        if (p.locked) return;
        p.nodes.forEach((n, ni) => {
          if (inside(toScreen(n.x, n.y))) nodeHits.push(nodeKey(pi, ni));
        });
      });
      setSelection(combineSelection(selection, nodeHits, mode));
      // Components are selected when their whole outline box is inside.
      const compHits: number[] = [];
      svgRef.current?.querySelectorAll<SVGPathElement>("path[data-comp]").forEach((el) => {
        const r = el.getBoundingClientRect(), sr = svgRef.current!.getBoundingClientRect();
        const [l, tp, rt, bt] = [r.left - sr.left, r.top - sr.top, r.right - sr.left, r.bottom - sr.top];
        if (r.width && [{ x: l, y: tp }, { x: rt, y: tp }, { x: rt, y: bt }, { x: l, y: bt }].every(inside)) compHits.push(Number(el.dataset.comp));
      });
      setCompSel(combineSelection(compSel, compHits, mode));
      if (showAnchors) {
        setAnchorSel(combineSelection(anchorSel, anchors.filter((an) => inside(toScreen(an.x, an.y))).map((an) => an.name), mode));
      }
      setMarquee(null);
      setLassoPts(null);
    } else if (d.mode === "shape") {
      const shape = d.moved ? shapeFor(d.startWorld, round(toWorld(sp.x, sp.y)), e.shiftKey, e.altKey) : null;
      if (!d.moved) setSizing({ at: d.startWorld, width: "200", height: "200" });
      if (shape) {
        const next = [...latest.current.paths, shape];
        setPaths(next);
        commit(next);
        setSelection(new Set(shape.nodes.map((_, ni) => nodeKey(next.length - 1, ni))));
        setCompSel(new Set());
      }
      setPreview(null);
    } else if (d.mode === "pencil") {
      // Fit within 1.5 screen pixels (never tighter than 1.5 units); a stroke that
      // ends within 12 pixels of its start closes.
      const s = latest.current.view.s;
      const shape = d.stroke ? fitStroke([...d.stroke, toWorld(sp.x, sp.y)], { tolerance: Math.max(1.5, 1.5 / s), closeWithin: 12 / s }) : null;
      if (shape) {
        const next = [...latest.current.paths, shape];
        setPaths(next);
        commit(next);
        setSelection(new Set(shape.nodes.map((_, ni) => nodeKey(next.length - 1, ni))));
        setCompSel(new Set());
      }
      setPencilPts(null);
    } else if (d.mode === "pen") {
      commit(d.lastPaths ?? d.base);
      rerender((n) => n + 1);
    } else if (d.mode === "pixel") {
      const draft = pixelDraft;
      setPixelDraft(null);
      if (draft && draft.cells.length) {
        chain.current = chain.current.then(async () => {
          try {
            accept(await backend.setPixels(glyph, masterId, draft.cells, draft.on));
          } catch (err) {
            onError(err);
          }
        });
      }
    } else if (d.mode === "knife") {
      const p1 = round(toWorld(sp.x, sp.y));
      setKnifeLine(null);
      if (d.moved && (p1.x !== d.startWorld.x || p1.y !== d.startWorld.y)) {
        runPathEdit("knife", { points: [[d.startWorld.x, d.startWorld.y], [p1.x, p1.y]] });
      }
    }
    setMarquee(null);
    setLassoPts(null);
  }

  // ---------- Components & clipboard ----------

  const addComponent = useCallback((base: string, allMasters = false) => {
    setPicking(false);
    if (allMasters) {
      chain.current = chain.current.then(async () => {
        try {
          accept(await backend.addComponentToAll(glyph, masterId, base));
          setSelection(new Set());
        } catch (e) {
          onError(e);
        }
      });
      return;
    }
    const { paths, comps, layer } = latest.current;
    if (!layer) return;
    // Disable Automatic Alignment (SMO-68): new components are placed by hand.
    const next = [...comps, { base, transform: [1, 0, 0, 1, 0, 0], align: !layer.disablesAutomaticAlignment, svg: "", dx: 0, dy: 0 }];
    // An empty glyph takes the width of its first component (e.g. building Á from A).
    const empty = paths.length === 0 && comps.length === 0;
    const baseWidth = glyphs.find((g) => g.name === base)?.width;
    commit(paths, next, empty && baseWidth !== undefined ? baseWidth : undefined);
    setSelection(new Set());
    setCompSel(new Set([next.length - 1]));
  }, [commit, glyphs, glyph, masterId, accept, onError]);

  const decomposeSelected = useCallback((indices: number[]) => {
    chain.current = chain.current.then(async () => {
      try {
        accept(await backend.decomposeComponents(glyph, masterId, indices));
        setCompSel(new Set());
        setSelection(new Set());
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** Whole paths that contain a selected point, plus selected components. */
  const selectedContent = useCallback(() => {
    const { paths, comps, selection, compSel } = latest.current;
    const pathIdx = new Set([...selection].map((k) => parseKey(k)[0]));
    return {
      pathIdx,
      data: { paths: clonePaths(paths.filter((_, i) => pathIdx.has(i))), components: comps.filter((_, i) => compSel.has(i)).map(toEdit) },
    };
  }, []);

  const runCommand = useCallback(async (name: EditCommand) => {
    if (name === "delete" || name === "delete-open") {
      // `delete-open` is Alt+Delete: take the segments out and leave the path open.
      const openPath = name === "delete-open";
      const { paths, comps, selection, compSel } = latest.current;
      if (!selection.size && !compSel.size) return;
      // Delete keeps the curve's shape where nodes go; Alt+Delete removes the selected
      // segments and opens the path, or deletes nodes plainly (SMO-45). Selected
      // handles always use the plain delete.
      const handles = [...selection].some((k) => { const [pi, ni] = parseKey(k); const n = paths[pi]?.nodes[ni]; return !!n && !isOn(n); });
      let shaped: typeof paths | null = null;
      if (!handles) shaped = openPath ? deleteSegments(paths, selection) : deleteKeepingShape(paths, selection);
      const next = shaped ?? deleteSelection(paths, selection);
      const nextComps = comps.filter((_, i) => !compSel.has(i));
      setSelection(new Set());
      setCompSel(new Set());
      setPaths(next);
      setComps(nextComps);
      commit(next, nextComps);
      pen.current = { path: null, pendingOut: null };
      return;
    }
    if (name === "add-component") return setPicking(true);
    if (name === "select-all" && tool === "annotate") {
      setAnnPick({ key: `${glyph}:${masterId}`, ids: (latest.current.layer?.annotations ?? []).map((_, i) => i) });
      return;
    }
    if (name === "select-all" || name === "invert-selection") {
      const { paths, comps, selection, compSel } = latest.current;
      const allComps = new Set(comps.map((_, i) => i));
      if (name === "select-all") {
        setSelection(allNodeKeys(paths));
        setCompSel(allComps);
      } else {
        setSelection(invertNodeSelection(paths, selection));
        setCompSel(new Set([...allComps].filter((i) => !compSel.has(i))));
      }
      return;
    }
    if (name === "deselect-all") {
      setSelection(new Set());
      setCompSel(new Set());
      setAnchorSel(new Set());
      return;
    }
    if (name === "zoom-in" || name === "zoom-out") {
      const m = measured.current;
      if (m) zoomAt(name === "zoom-in" ? 1.25 : 0.8, m.w / 2, m.h / 2);
      return;
    }
    if (name === "zoom-fit") return fit();
    if (name === "zoom-actual") {
      const l = latest.current.layer;
      const m = measured.current;
      if (l && m) setView({ s: 1, ox: m.w / 2 - l.width / 2, oy: m.h / 2 + (l.metrics.ascender + l.metrics.descender) / 2 });
      return;
    }
    if (name === "shape-order") return setShapeWindow(true);
    if (name === "focus-path") {
      const sel = [...latest.current.selection].map(parseKey);
      if (sel.length) setFocusPath(sel[0][0]);
      return;
    }
    if (name === "clear-focus") return setFocusPath(null);
    if (name === "correct-direction" || name === "add-extremes" || name === "add-inflections" || name === "remove-overlap" || name === "to-cubic" || name === "to-quadratic") {
      // Add Extremes and the conversions work on the selected paths, or on every path when none is selected.
      const only = name !== "correct-direction" && name !== "remove-overlap" ? [...new Set([...latest.current.selection].map((k) => parseKey(k)[0]))] : undefined;
      chain.current = chain.current.then(async () => {
        try {
          accept(await backend.pathOperation(glyph, masterId, name, only));
        } catch (e) {
          onError(e);
        }
      });
      return;
    }
    if (name === "edit-background") return toggleBackground();
    if (name === "union" || name === "subtract" || name === "intersect") {
      // The paths with a selected node; none selected means all (Union) or the
      // frontmost path against the rest (Subtract, Intersect).
      const pathIdx = [...new Set([...latest.current.selection].map((k) => parseKey(k)[0]))];
      runPathEdit(name, { paths: pathIdx.length ? pathIdx : undefined });
      return;
    }
    if (name === "component-from-selection") {
      const { selection: sel, compSel: cs, editingBackground: bg, layer: l } = latest.current;
      if (bg || l?.glyphLocked) return;
      if (!sel.size && !cs.size) { onError(t("Select the paths or components to turn into a component.")); return; }
      const suggested = await backend.suggestComponentName(glyph).catch(() => `_part.${glyph}`);
      setCompFromSel({ name: suggested, error: null, busy: false });
      return;
    }
    if (name === "align-selection") {
      runAlignRef.current("points");
      return;
    }
    if (name === "harmonize" || name === "super-smooth") {
      // The selected on-curve nodes; Harmonize with none selected takes every smooth node.
      const cur = latest.current.paths;
      const sel = [...latest.current.selection].map(parseKey).filter(([pi, ni]) => { const n = cur[pi]?.nodes[ni]; return !!n && isOn(n); });
      if (name === "super-smooth" && !sel.length) return;
      runPathEdit(name, { nodes: sel });
      return;
    }
    if (name === "open-corner" || name === "make-node-first" || name === "connect-nodes" || name === "reconnect-nodes"
      || name === "close-open-paths" || name === "reverse-contours" || name === "tidy-up" || name === "round-coordinates") {
      const sel = [...latest.current.selection].map(parseKey);
      const pathIdx = [...new Set(sel.map(([pi]) => pi))];
      const opts = name === "open-corner" || name === "make-node-first" ? { nodes: sel.slice(0, 1) }
        : name === "connect-nodes" ? { nodes: sel.slice(0, 2) }
        : { paths: pathIdx.length ? pathIdx : undefined };
      runPathEdit(name, opts);
      return;
    }
    if (name === "to-background" || name === "add-to-background" || name === "swap-background" || name === "clear-background") {
      // While drawing on the background, moving its own content aside makes no sense.
      if (latest.current.editingBackground && (name === "to-background" || name === "add-to-background")) return;
      const edit: BackgroundEdit = name === "to-background" ? "toBackground" : name === "add-to-background" ? "addToBackground" : name === "swap-background" ? "swap" : "clear";
      const sel = currentSelection();
      const exit = edit === "swap" || edit === "clear";
      chain.current = chain.current.then(async () => {
        try {
          const l = await backend.backgroundEdit(glyph, masterId, edit, sel);
          if (exit) setEditingBackground(false);
          accept(l, exit ? false : undefined);
          if (exit) { setSelection(new Set()); setCompSel(new Set()); setAnchorSel(new Set()); }
        } catch (e) {
          onError(e);
        }
      });
      return;
    }
    if (name === "zoom-selection") {
      const m = measured.current;
      const { paths, comps, selection, compSel } = latest.current;
      let box = selection.size ? selectedBounds(paths, selection) : null;
      for (const i of compSel) {
        const c = comps[i] && svgBounds(comps[i].svg);
        if (!c) continue;
        const moved = { minX: c.minX + comps[i].dx, minY: c.minY + comps[i].dy, maxX: c.maxX + comps[i].dx, maxY: c.maxY + comps[i].dy };
        box = box ? { minX: Math.min(box.minX, moved.minX), minY: Math.min(box.minY, moved.minY), maxX: Math.max(box.maxX, moved.maxX), maxY: Math.max(box.maxY, moved.maxY) } : moved;
      }
      if (!box) return fit();
      if (!m) return;
      const scale = Math.min(8, m.w / (Math.max(box.maxX - box.minX, 40) * 1.4), m.h / (Math.max(box.maxY - box.minY, 40) * 1.4));
      setView({ s: scale, ox: m.w / 2 - ((box.minX + box.maxX) / 2) * scale, oy: m.h / 2 + ((box.minY + box.maxY) / 2) * scale });
      return;
    }
    const { pathIdx, data } = selectedContent();
    if (name === "duplicate") {
      if (latest.current.layer?.glyphLocked || (!data.paths.length && !data.components.length)) return;
      const { paths, comps } = latest.current;
      // A copy lands a little right of and below the original, selected.
      const copies = clonePaths(data.paths).map((p) => ({ ...p, locked: false, nodes: p.nodes.map((n) => ({ ...n, x: n.x + 20, y: n.y - 20 })) }));
      const nextPaths = [...paths, ...copies];
      const nextComps = [...comps, ...data.components.map((c) => ({ ...c, locked: false, align: false, transform: c.transform.map((v, i) => (i === 4 ? v + 20 : i === 5 ? v - 20 : v)), svg: "", dx: 0, dy: 0 }))];
      setPaths(nextPaths);
      setComps(nextComps);
      setSelection(new Set(copies.flatMap((p, i) => p.nodes.map((_, ni) => nodeKey(paths.length + i, ni)))));
      setCompSel(new Set(data.components.map((_, i) => comps.length + i)));
      commit(nextPaths, nextComps);
      return;
    }
    if (name === "copy" || name === "cut") {
      if (!data.paths.length && !data.components.length) return;
      writeClipboard(data);
      if (name === "cut") {
        const { paths, comps, compSel } = latest.current;
        const nextPaths = paths.filter((_, i) => !pathIdx.has(i));
        const nextComps = comps.filter((_, i) => !compSel.has(i));
        setPaths(nextPaths);
        setComps(nextComps);
        setSelection(new Set());
        setCompSel(new Set());
        pen.current = { path: null, pendingOut: null };
        commit(nextPaths, nextComps);
      }
      return;
    }
    if (name === "copy-svg") {
      await backend.copyOutlines(glyph, masterId).then(() => onWarning?.(t("Copied the outlines as SVG and PDF."))).catch(onError);
      return;
    }
    if (name === "paste") {
      // SMO-478 · Outlines copied in Illustrator, Affinity or Figma arrive as SVG, EPS or PDF.
      const text = (await backend.clipboardText().catch(() => "")).trim();
      if (text.startsWith("%!") || (text.startsWith("<") && text.includes("<svg"))) {
        await pasteOutlines(text);
        return;
      }
      const own = ownClip(text);
      // Illustrator puts PDF on the clipboard, with no SVG text.
      if (!own && (await pasteOutlines())) return;
      // Without a readable clipboard, the in-app copy.
      const clip = own ?? clipboard;
      if (!clip) return;
      const { paths, comps } = latest.current;
      const nextPaths = [...paths, ...clonePaths(clip.paths)];
      const nextComps = [...comps, ...clip.components.map((c) => ({ ...c, align: c.align ?? true, transform: [...c.transform], svg: "", dx: 0, dy: 0 }))];
      setPaths(nextPaths);
      setSelection(new Set(clip.paths.flatMap((p, i) => p.nodes.map((_, ni) => nodeKey(paths.length + i, ni)))));
      setCompSel(new Set(clip.components.map((_, i) => comps.length + i)));
      commit(nextPaths, nextComps);
    }
  }, [commit, selectedContent, accept, glyph, masterId, onError, onWarning, toggleBackground, currentSelection, runPathEdit, zoomAt, fit, tool, pasteOutlines]);

  useEffect(() => {
    if (!active) return;
    const onCmd = (e: Event) => runCommand((e as CustomEvent<EditCommand>).detail);
    window.addEventListener("kernest:edit", onCmd);
    return () => window.removeEventListener("kernest:edit", onCmd);
  }, [active, runCommand]);

  // ---------- Keyboard ----------

  useEffect(() => {
    if (!active || picking) return;
    const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
    const onDown = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const { paths, comps, anchors, selection, compSel, anchorSel } = latest.current;
      if ((e.key === "g" || e.key === "G") && !e.ctrlKey && !e.altKey && !e.metaKey && measureNow.current) {
        const { p0, p1 } = measureNow.current;
        if (p0.x !== p1.x || p0.y !== p1.y) {
          const angle = ((Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI + 180) % 180;
          addGuideAt(p0.x, p0.y, Math.round(angle * 100) / 100);
          e.preventDefault();
          return;
        }
      }
      if ((e.key === "Home" || e.key === "End") && !e.ctrlKey && !e.altKey && !e.metaKey) {
        stepGlyph.current(e.key === "Home" ? -1 : 1, e.shiftKey);
        e.preventDefault();
        return;
      }
      if (e.key === " ") {
        // Space: the Hand tool while held; Ctrl+Space: the Zoom tool (SMO-49).
        if (e.ctrlKey) setZoomDown(true); else setSpaceDown(true);
        e.preventDefault();
        return;
      }
      if (e.key === "Alt") setAltDown(true);
      if ((e.key === "Alt" || e.key === "Control") && e.ctrlKey && e.altKey) setRulerDown(true);
      if (e.ctrlKey && e.altKey && e.code === "Digit0") {
        e.preventDefault();
        runCommand("zoom-actual");
        return;
      }
      // Ctrl+Alt+1-8: the Fit Curve buttons (SMO-482).
      const fitPreset = presetKey(e);
      if (fitPreset !== null && applyFit({ kind: "tension", percent: tensionPresets(fitRange.min, fitRange.max)[fitPreset] })) {
        e.preventDefault();
        return;
      }
      if (e.ctrlKey && !e.altKey && !e.key.startsWith("Arrow")) {
        const k = e.key.toLowerCase();
        if (k === "a") {
          setSelection(allNodeKeys(paths));
          setCompSel(new Set(comps.map((_, i) => i)));
          if (showAnchors && !latest.current.editingBackground) setAnchorSel(new Set(anchors.map((a) => a.name)));
        } else if (k === "0") fit();
        else if (k === "=" || k === "+") zoomAt(1.25, size.w / 2, size.h / 2);
        else if (k === "-") zoomAt(0.8, size.w / 2, size.h / 2);
        else if (k === "c" && !e.shiftKey) runCommand("copy");
        else if (k === "x" && !e.shiftKey) runCommand("cut");
        else if (k === "v" && !e.shiftKey) runCommand("paste");
        else if (k === "c" && e.shiftKey) runCommand("add-component");
        else if (k === "b" && !e.shiftKey) toggleBackground();
        else if (k === "j" && !e.shiftKey) runCommand("to-background");
        else if (k === "j" && e.shiftKey) runCommand("add-to-background");
        else return;
        e.preventDefault();
        return;
      }
      if (e.key === "Enter" && e.shiftKey && e.altKey && selection.size) {
        // Super-smooth (G2) on or off for the selected nodes.
        runCommand("super-smooth");
        e.preventDefault();
        return;
      }
      // Tab / Shift+Tab: the next / previous node along the path (SMO-91).
      if (e.key === "Tab" && !e.ctrlKey && !e.altKey && selection.size === 1 && !compSel.size && !anchorSel.size) {
        const next = stepPoint(paths, selection, e.shiftKey ? -1 : 1);
        if (next) { setSelection(next); e.preventDefault(); return; }
      }
      // Tab / Shift+Tab with one anchor selected: the next / previous anchor.
      if (e.key === "Tab" && !e.ctrlKey && !e.altKey && showAnchors && anchorSel.size === 1 && !selection.size && !compSel.size && anchors.length > 1) {
        const at = anchors.findIndex((an) => an.name === [...anchorSel][0]);
        const next = anchors[(at + (e.shiftKey ? -1 : 1) + anchors.length) % anchors.length];
        if (at >= 0 && next) { setAnchorSel(new Set([next.name])); e.preventDefault(); return; }
      }
      const guide = latest.current.guideSel;
      if (guide && !e.ctrlKey && !e.altKey && (e.key === "Tab" || e.key.startsWith("Arrow"))) {
        const { localGuides, globalGuides } = latest.current;
        const current = (guide.scope === "local" ? localGuides : globalGuides)[guide.index];
        if (e.key === "Tab") {
          const all: GuideRef[] = [...globalGuides.flatMap((g, index) => (guideShows(g.glyphs, glyph) ? [{ scope: "global" as const, index }] : [])), ...localGuides.map((_, index) => ({ scope: "local" as const, index }))];
          const at = all.findIndex((g) => g.scope === guide.scope && g.index === guide.index);
          if (all.length) setGuideSel(all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]);
          e.preventDefault();
          return;
        }
        const step = nudgeStep(e.key, { shift: e.shiftKey, ctrl: false }, layer?.keyboardIncrements);
        if (step && current) {
          if (!current.locked) updateGuide(guide, { x: current.x + step[0], y: current.y + step[1] });
          e.preventDefault();
          return;
        }
      }
      // Alt+arrows move the selected points without their handles (SMO-91).
      // Alt+arrows move points without handles; Alt+Delete goes on to the delete below.
      if (e.altKey && e.ctrlKey && e.key.startsWith("Arrow") && selection.size) {
        // Ctrl+Alt: handles stretch with their points; a smooth point's handle mirrors.
        const step = nudgeStep(e.key, { shift: e.shiftKey, ctrl: false }, layer?.keyboardIncrements);
        if (step) {
          const [pi, ni] = parseKey([...selection][0]);
          const handle = selection.size === 1 && paths[pi]?.nodes[ni]?.kind === "offcurve";
          let next = handle ? movePointsOnly(paths, selection, step[0], step[1]) : nudgeProportional(paths, selection, step[0], step[1]);
          if (handle) next = mirrorHandle(next, pi, ni) ?? next;
          setPaths(next);
          commit(next);
          e.preventDefault();
        }
        return;
      }
      if (e.altKey && e.key !== "Delete" && e.key !== "Backspace") {
        const altStep = nudgeStep(e.key, { shift: e.shiftKey, ctrl: e.ctrlKey }, layer?.keyboardIncrements);
        if (altStep && selection.size) {
          const next = movePointsOnly(paths, selection, altStep[0], altStep[1]);
          setPaths(next);
          commit(next);
          e.preventDefault();
        }
        return;
      }
      const step = nudgeStep(e.key, { shift: e.shiftKey, ctrl: e.ctrlKey }, layer?.keyboardIncrements);
      if (step && showAnchors && anchorSel.size) {
        const [dx, dy] = step;
        moveAnchorsBy([...anchorSel].map((name) => ({ name, dx, dy })));
        e.preventDefault();
        return;
      }
      if (step && (selection.size || compSel.size)) {
        const [dx, dy] = step;
        const next = moveSelection(paths, selection, dx, dy);
        const nextComps = comps.map((c, i) => (compSel.has(i) && !c.locked ? movedByHand(c, dx, dy) : c));
        setPaths(next);
        setComps(nextComps);
        commit(next, nextComps);
        e.preventDefault();
        return;
      }
      if (!e.ctrlKey && (e.key === "Delete" || e.key === "Backspace") && latest.current.guideSel) {
        deleteGuide(latest.current.guideSel);
        e.preventDefault();
        return;
      }
      if (!e.ctrlKey && (e.key === "Delete" || e.key === "Backspace") && showAnchors && anchorSel.size) {
        removeAnchorsNamed([...anchorSel]);
        e.preventDefault();
        return;
      }
      if (!e.ctrlKey && (e.key === "Delete" || e.key === "Backspace") && (selection.size || compSel.size)) {
        // Shift+Delete on one node breaks the path there, keeping the node.
        const one = e.shiftKey && !e.altKey && selection.size === 1 && !compSel.size ? parseKey([...selection][0]) : null;
        const broken = one ? openAt(paths, one[0], one[1]) : null;
        if (broken) { setPaths(broken); commit(broken); setSelection(new Set()); }
        else runCommand(e.altKey || e.shiftKey ? "delete-open" : "delete");
        e.preventDefault();
        return;
      }
      if (e.key === "Enter" && selection.size) {
        // Toggle smooth / corner on selected curve points (a corner is never super-smooth).
        const next = toggleSmooth(paths, selection);
        if (next) { setPaths(next); commit(next); }
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (ctxMenu) setCtxMenu(null);
        else if (latest.current.guideSel) setGuideSel(null);
        else if (pen.current.path !== null) pen.current = { path: null, pendingOut: null };
        else if (focusPath !== null) setFocusPath(null);
        else if (onTextMode && !e.defaultPrevented && !selection.size && !compSel.size && !anchorSel.size && !measureNow.current && !drag.current && !document.querySelector("dialog[open], [role=dialog], [role=menu]")) { onTextMode(); return; }
        else { setSelection(new Set()); setCompSel(new Set()); setAnchorSel(new Set()); }
        setMeasureLine(null);
        setMeasurement(null);
        setKnifeLine(null);
        setGuideDraft(null);
        if (drag.current?.mode === "pencil") { drag.current = null; setPencilPts(null); }
        rerender((n) => n + 1);
        return;
      }
      if (e.key.toLowerCase() === "v" && e.shiftKey) {
        // Shift+V: the Select tool, switching between rectangle and lasso selection.
        setTool("select");
        setPluginTool(null);
        setSelectShape(selectShape === "lasso" ? "rect" : "lasso");
        pen.current = { path: null, pendingOut: null };
        return;
      }
      // Shift+1 fits the glyph, Shift+2 the selection (as in Figma); read by position,
      // since Shift changes the character.
      if (e.shiftKey && !e.altKey && !e.ctrlKey && (e.code === "Digit1" || e.code === "Digit2")) {
        runCommand(e.code === "Digit1" ? "zoom-fit" : "zoom-selection");
        e.preventDefault();
        return;
      }
      if (onTextMode && !e.altKey && !e.shiftKey && !e.ctrlKey && e.key.toLowerCase() === "t") {
        onTextMode();
        e.preventDefault();
        return;
      }
      const picked = !e.altKey && TOOLS.find((x) => { const k = toolKey(x.id, preset); return k.key === e.key.toLowerCase() && !!k.shift === e.shiftKey; });
      if (picked) {
        setTool(picked.id);
        setPluginTool(null);
        pen.current = { path: null, pendingOut: null };
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === " ") { setSpaceDown(false); setZoomDown(false); }
      if (e.key === "Control") setZoomDown(false);
      if (e.key === "Alt") setAltDown(false);
      if (e.key === "Alt" || e.key === "Control") {
        setRulerDown(false);
        // The temporary ruler goes with its keys.
        if (tool !== "measure") { setMeasureLine(null); setMeasurement(null); }
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    // A key released in another window never arrives here.
    const release = () => setRulerDown(false);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("blur", release);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [active, picking, commit, fit, zoomAt, size, runCommand, showAnchors, ctxMenu, focusPath, moveAnchorsBy, removeAnchorsNamed, toggleBackground, deleteGuide, updateGuide, selectShape, preset, layer?.keyboardIncrements, glyph, addGuideAt, tool, onTextMode, applyFit, fitRange.min, fitRange.max]);

  const glyphNames = useMemo(() => new Set(glyphs.map((g) => g.name)), [glyphs]);

  // ---------- Rendering ----------

  if (!layer) return <div className="editor"><div className="editor-loading k-caption muted">Loading {glyph}…</div></div>;

  const { ascender, capHeight, descender } = layer.metrics;
  // `shoulderHeight` and `smallCapHeight` stand in for the x-height where they apply.
  const display = layer.display ?? {};
  const stand = xLineFor(display, layer.metrics.xHeight);
  const xLineNames = { xHeight: t("x-height"), smallCap: t("Small cap height"), shoulder: t("Shoulder height") };
  const xHeight = stand.y;
  const xLine: [string, number] = [xLineNames[stand.kind], xHeight];
  const zoneLines = [0, xHeight, capHeight, ascender, descender, ...namedLines.map(([, y]) => y)];
  const lines: [string, number][] = [[t("Ascender"), ascender], [t("Cap height"), capHeight], xLine, [t("Baseline"), 0], [t("Descender"), descender], ...namedLines.map(([name, y]): [string, number] => [name, y])];
  const x0 = toScreen(0, 0).x, x1 = toScreen(layer.width, 0).x;
  // Stroked paths are drawn as their stroke outlines (from the engine) plus a thin
  // centre line; every other path is filled as usual.
  const enginePaths = new Set(layer.enginePaths ?? []);
  const outline = pathsToSvg(paths.filter((p, i) => !p.stroke && !enginePaths.has(i)));
  const strokedCentres = pathsToSvg(paths.filter((p) => p.stroke));
  // "Master Color": the master is drawn filled in it, earlier masters on top (15.2).
  const dark = (document.documentElement.dataset.theme ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
  const masterFill = (key: string) => {
    const m = paletteInfo?.masters.find((x) => x.id === key);
    return (dark ? m?.colorDark : undefined) ?? m?.color;
  };
  const masterBackground = (dark ? display.backgroundDark : undefined) ?? display.background;
  const grids = gridLines(display, layer.width, ascender, descender);
  const masterStroke = (key: string) => {
    const m = paletteInfo?.masters.find((x) => x.id === key);
    return (dark ? m?.strokeDark : undefined) ?? m?.stroke;
  };
  const masterOverlays = (() => {
    const order = (key: string) => paletteInfo?.masters.findIndex((x) => x.id === key) ?? -1;
    const here = order(master);
    const filled = overlays.map((o) => ({ ...o, fill: masterFill(o.key) })).filter((o) => o.fill)
      .sort((a, b) => order(b.key) - order(a.key));
    return {
      below: filled.filter((o) => order(o.key) > here),
      above: filled.filter((o) => order(o.key) <= here),
      rest: overlays.filter((o) => !masterFill(o.key)),
    };
  })();
  // The one path the selection touches, for the Stroke panel.
  const selectedPathSet = new Set([...selection].map((k) => parseKey(k)[0]));
  const strokePath = selectedPathSet.size === 1 ? [...selectedPathSet][0] : null;
  const strokeTarget = strokePath !== null ? paths[strokePath] : undefined;
  // A single selected on-curve node of a stroked path: its pen point number.
  const penNode = (() => {
    if (!strokeTarget?.stroke || selection.size !== 1) return null;
    const [, ni] = parseKey([...selection][0]);
    if (!strokeTarget.nodes[ni] || !isOn(strokeTarget.nodes[ni])) return null;
    return strokeTarget.nodes.slice(0, ni).filter(isOn).length;
  })();
  const pens = strokeTarget ? penPoints(strokeTarget) : [];
  // The picked pen point shows; otherwise the selected node's.
  const penAt = penSel ?? penNode;
  const penPoint = pens.find((q) => q.at === penAt);
  // Nodes sharing an exact position with another node of the same path: flagged red.
  const dupNodes = new Set<string>();
  paths.forEach((p, pi) => {
    const seen = new Map<string, number>();
    p.nodes.forEach((n, ni) => {
      const k = `${n.x},${n.y}`;
      const first = seen.get(k);
      if (first !== undefined) { dupNodes.add(nodeKey(pi, first)); dupNodes.add(nodeKey(pi, ni)); }
      else seen.set(k, ni);
    });
  });
  const world = `translate(${view.ox} ${view.oy}) scale(${view.s} ${-view.s})`;
  const selGuide = guideSel ? (guideSel.scope === "local" ? localGuides : globalGuides)[guideSel.index] : undefined;
  const one = selection.size === 1 && compSel.size === 0 && anchorSel.size === 0 && !selGuide ? parseKey([...selection][0]) : null;
  const oneNode = one ? paths[one[0]]?.nodes[one[1]] : undefined;
  const oneComp = compSel.size === 1 && selection.size === 0 && anchorSel.size === 0 && !selGuide ? comps[[...compSel][0]] : undefined;
  const oneAnchor = anchorSel.size === 1 && selection.size === 0 && compSel.size === 0 && !selGuide ? anchors.find((a) => a.name === [...anchorSel][0]) : undefined;
  const hasSelection = !!selGuide || selection.size > 0 || compSel.size > 0 || anchorSel.size > 0;
  const selectionTitle = selGuide ? t("Guide") : oneComp ? oneComp.base : oneAnchor ? oneAnchor.name : selectionLabel(selection.size, compSel.size, anchorSel.size);
  const pendingOut = pen.current.path !== null ? pen.current.pendingOut : null;
  /** What the right-click menu offers for what was under the pointer (SMO-511). */
  const contextItems = (m: NonNullable<typeof ctxMenu>): MenuItem[] => {
    const out: MenuItem[] = [];
    let separate = false;
    const add = (item: MenuItem) => { out.push(separate ? { ...item, separatorBefore: true } : item); separate = false; };
    const rule = () => { separate = out.length > 0; };
    const cmd = (label: string, name: EditCommand, shortcut?: string): MenuItem => ({ label, shortcut, onSelect: () => { runCommand(name); } });
    const picked = selection.size > 0 || compSel.size > 0;
    if (layer.glyphLocked) {
      add({ label: t("This glyph is locked. Unlock it to edit.") });
      if (picked) add(cmd(t("Copy"), "copy", "Ctrl+C"));
    } else {
      if (picked) {
        add(cmd(t("Cut"), "cut", "Ctrl+X"));
        add(cmd(t("Copy"), "copy", "Ctrl+C"));
      }
      add(cmd(t("Paste"), "paste", "Ctrl+V"));
      add(cmd(t("Copy as SVG and PDF"), "copy-svg"));
      if (picked) {
        add(cmd(t("Duplicate"), "duplicate", "Ctrl+D"));
        add({ ...cmd(t("Delete"), "delete", "Del"), danger: true });
        if (!editingBackground) {
          rule();
          add({ label: t("Flip horizontally"), onSelect: () => applyTransform({ mh: true }) });
          add({ label: t("Flip vertically"), onSelect: () => applyTransform({ mv: true }) });
          add({ label: t("Align"), submenu: ALIGN_BUTTONS.map(([op, label]) => ({ label: t(label), onSelect: () => runAlign(op) })) });
          add(cmd(t("Join shapes"), "union"));
          add(cmd(t("Component from Selection…"), "component-from-selection"));
        }
      }
      if (m.node && !editingBackground) {
        rule();
        add(cmd(t("Open Corner"), "open-corner"));
        add(cmd(t("Make Node First"), "make-node-first"));
        if (selection.size === 2) add(cmd(t("Connect Nodes"), "connect-nodes"));
        add(cmd(t("Reconnect Nodes"), "reconnect-nodes"));
        add(cmd(t("Close Open Paths"), "close-open-paths"));
        add(cmd(t("Reverse Selected Contours"), "reverse-contours"));
        add(cmd(t("Tidy up Paths"), "tidy-up"));
        rule();
        for (const kind of ["corner", "cap", "segment"] as const) {
          add({
            label: kind === "corner" ? t("Add Corner Component…") : kind === "cap" ? t("Add Cap Component…") : t("Add Segment Component…"),
            onSelect: () => {
              const prefix = kind === "corner" ? "_corner" : kind === "cap" ? "_cap" : "_segment";
              if (glyphs.some((g) => g.name.startsWith(prefix))) setPartPick({ kind, path: m.node![0], node: m.node![1] });
              else onWarning?.(t("There are no {prefix} glyphs yet. Add one (for example {prefix}.serif) and draw its open path.", { prefix }));
            },
          });
        }
      }
      if (m.path !== null && paths[m.path] && !editingBackground) {
        const path = m.path;
        rule();
        add({ label: paths[path].locked ? t("Unlock Path") : t("Lock Path"), onSelect: () => togglePathLocked(path) });
        add({ label: focusPath === path ? t("Clear Focus") : t("Focus on This Path"), onSelect: () => setFocusPath(focusPath === path ? null : path) });
      }
      if (m.extra) {
        const x = m.extra;
        rule();
        add({
          label: t("Add Corner Component…"),
          onSelect: () => {
            if (glyphs.some((g) => g.name.startsWith("_corner"))) setPartPick({ kind: "corner", path: x.path, node: x.node, crossing: [x.path2, x.node2] });
            else onWarning?.(t("There are no {prefix} glyphs yet. Add one (for example {prefix}.serif) and draw its open path.", { prefix: "_corner" }));
          },
        });
      }
      // The selected components, or the one under the pointer when it isn't selected.
      const chosen = m.comp !== null && !compSel.has(m.comp) ? [m.comp] : [...compSel];
      if (chosen.length && !editingBackground) {
        rule();
        const free = chosen.filter((i) => !comps[i]?.locked);
        if (free.length) {
          const on = free.some((i) => !comps[i]?.align);
          add({ label: on ? t("Enable Automatic Alignment") : t("Disable Automatic Alignment"), onSelect: () => setComponentAlign(free, on) });
        }
        add({ label: chosen.length > 1 ? t("Decompose Selected Components") : t("Decompose Component"), onSelect: () => decomposeSelected(chosen) });
      }
      if (m.comp !== null && comps[m.comp]) {
        const comp = m.comp;
        rule();
        add({ label: comps[comp].locked ? t("Unlock Component") : t("Lock Component"), onSelect: () => toggleComponentLocked(comp) });
      }
      rule();
      if (!editingBackground) {
        add({ label: t("Add Anchor"), onSelect: () => addAnchorAt(m.wx, m.wy) });
        add({ label: t("Reset Anchors"), onSelect: resetAnchors });
      }
      // Glyph colour (the Font View label) and this layer's colour, from the canvas.
      for (const [label, layerKey] of [[t("Glyph Colour"), null], [t("Layer Colour"), masterId]] as const) {
        const set = (value: number | null) => backend.setColorLabel([glyph], layerKey, value).then((status) => onStructureChanged?.(status), onError);
        add({ label, submenu: [
          { label: t("None"), onSelect: () => { set(null); } },
          ...Array.from({ length: 12 }, (_, i) => ({ label: t(labelName(i)), onSelect: () => { set(i); } })),
        ] });
      }
      if (selection.size === 2) {
        const [from, to] = [...selection].map((k) => { const [pi, ni] = parseKey(k); return paths[pi].nodes[ni]; });
        const angle = Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI * 100) / 100;
        add({ label: t("Add Guide Through These Nodes"), onSelect: () => addGuideAt(from.x, from.y, angle) });
      }
      add({ label: t("Add Horizontal Guide"), onSelect: () => addGuideAt(m.wx, m.wy, 0) });
      add({ label: t("Add Vertical Guide"), onSelect: () => addGuideAt(m.wx, m.wy, 90) });
    }
    if (onOpenGlyph) { rule(); add({ label: t("Glyphs Using “{name}”…", { name: glyph }), onSelect: showUsers }); }
    return out;
  };
  const penPath = pen.current.path !== null ? paths[pen.current.path] : undefined;
  const lastPen = penPath && !penPath.closed ? penPath.nodes[penPath.nodes.length - 1] : undefined;
  // Alt over a selection of whole paths or components: the copy cursor (SMO-45).
  const copyCursor = activeTool === "select" && altDown && wholePaths(paths, selection, compSel.size) !== null;
  const cursorStyle = activeTool === "hand" ? (drag.current?.mode === "pan" ? "grabbing" : "grab") : activeTool === "zoom" ? (altDown ? "zoom-out" : "zoom-in") : copyCursor ? "copy" : activeTool === "select" ? "default" : "crosshair";
  const moveComp = (i: number, dx: number, dy: number) => {
    const next = comps.map((c, j) => (j === i ? movedByHand(c, dx, dy) : c));
    setComps(next);
    commit(paths, next);
  };

  // The Image and Background panels, as on the SMO-488 screen.
  const imagePanels = (<>
    <section className="inspector-section image-section" aria-label={t("Image")}>
      <button type="button" className="transform-head left-toggle" aria-expanded={imageOpen} onClick={() => setImageOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Image")}
        {layer.image && <span className="k-caption muted">{layer.image.path.split(/[\\/]/).pop()}</span>}
      </button>
      {imageOpen && (() => {
        const disabled = editingBackground || layer.glyphLocked;
        const im = layer.image;
        if (!im) {
          return (
            <>
              <p className="k-body section-note">{t("PNG, JPEG, GIF, TIFF, PSD, PDF. Drop onto the glyph.")}</p>
              <p className="k-caption muted section-note">{t("Place a scan or sketch behind the outline to trace it. Images never export.")}</p>
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={addImage}>{t("Add Image…")}</button>
            </>
          );
        }
        const w = imageData?.width ?? 0, h = imageData?.height ?? 0;
        const put = (patch: Partial<LayerImage>) => strokeCall(() => backend.setLayerImage(glyph, masterId, { ...im, ...patch }));
        const fixed = disabled || im.locked;
        return (
          <>
            {!imageData?.dataUrl && <p className="notice notice-warning k-caption">{t("Image not found: {file}", { file: imageData?.file ?? im.path })}</p>}
            <div className="image-fields is-pair">
              <MetricField onInvalid={onError} label="X" value={im.x} disabled={fixed} onCommit={(v) => put({ x: v })} />
              <MetricField onInvalid={onError} label="Y" value={im.y} disabled={fixed} onCommit={(v) => put({ y: v })} />
            </div>
            <div className="image-fields">
              <MetricField onInvalid={onError} label={t("W")} value={w ? w * im.scaleX : null} disabled={fixed || !w} onCommit={(v) => w && put({ scaleX: v / w })} />
              <MetricField onInvalid={onError} label={t("H")} value={h ? h * im.scaleY : null} disabled={fixed || !h} onCommit={(v) => h && put({ scaleY: v / h })} />
              <MetricField onInvalid={onError} decimals label={t("Angle")} suffix="°" value={im.angle ?? 0} disabled={fixed} onCommit={(v) => put({ angle: v })} />
            </div>
            <div className="image-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={fixed || !w} aria-pressed={imgCropping}
                title={t("Drag the image's corners to crop it; Alt+Ctrl-drag does the same")}
                onClick={() => { setImgCropping((c) => !c); setImgSel(true); }}>{t("Crop (Alt+Ctrl-drag)")}</button>
            </div>
            <div className="image-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={fixed || !w}
                title={t("Show only the part of the image inside the glyph's width, from descender to ascender")}
                onClick={() => {
                  const { ascender, descender } = layer.metrics;
                  const cx = Math.max(0, (0 - im.x) / im.scaleX), cy = Math.max(0, (descender - im.y) / im.scaleY);
                  const cw = Math.min(w - cx, layer.width / im.scaleX), ch = Math.min(h - cy, (ascender - descender) / im.scaleY);
                  if (cw > 0 && ch > 0) put({ crop: [cx, cy, cw, ch] });
                }}>{t("Crop to glyph")}</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={!imageData?.dataUrl} onClick={() => imageData && revealItemInDir(imageData.file).catch(onError)}>{t("Reveal")}</button>
            </div>
            <p className="k-body section-note">{t("PNG, JPEG, GIF, TIFF, PSD, PDF. Drop onto the glyph.")}</p>
            <p className="k-caption muted section-note">{t("Click the image to drag its corners; drag just outside a corner to turn it. Shift stretches freely or turns in 15° steps. Transform works on a picked image, without slant.")}</p>
            {/* Not on the screen, so tucked away. */}
            <details className="image-more">
              <summary className="k-caption muted">{t("More image options")}</summary>
              <label className="switch-row" title={t("A locked image can't be moved or changed")}>
                <span className="k-body">{t("Lock image")}</span>
                <input type="checkbox" role="switch" className="switch" checked={!!im.locked} aria-checked={!!im.locked} disabled={disabled} onChange={(e) => put({ locked: e.target.checked })} />
              </label>
              <div className="image-actions">
                <button type="button" className="btn btn-secondary btn-sm" disabled={fixed || !im.crop} onClick={() => put({ crop: null })}>{t("Reset Crop")}</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={addImage}>{t("Replace…")}</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => strokeCall(() => backend.setLayerImage(glyph, masterId, null))}>{t("Remove")}</button>
              </div>
            </details>
          </>
        );
      })()}
    </section>
    <section className="inspector-section background-section" aria-label={t("Background")}>
      <button type="button" className="transform-head left-toggle" aria-expanded={backgroundOpen} onClick={() => setBackgroundOpen((o) => !o)}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
        {t("Background")}
      </button>
      {backgroundOpen && <>
      <div className="image-actions is-stack">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAssignBackground}>{t("Assign from another font…")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClearBackgrounds}>{t("Clear in selected glyphs")}</button>
      </div>
      <label className="switch-row">
        <span className="k-body">{t("Show background nodes")}</span>
        <input type="checkbox" role="switch" className="switch" checked={showBackgroundNodes} aria-checked={showBackgroundNodes} onChange={() => onToggleView?.("backgroundNodes")} />
      </label>
      <label className="switch-row">
        <span className="k-body">{t("Snap to background")}</span>
        <input type="checkbox" role="switch" className="switch" checked={snapToBackground} aria-checked={snapToBackground} onChange={() => onToggleView?.("snapBackground")} />
      </label>
      </>}
    </section>
  </>);

  return (
    <div className="editor">
      <div className="editor-columns">
      {showSidebar && (
        <><LeftRail parts={["glyphs", "layers", "shapes"]} onHelp={onHelp} />
        <aside className="edit-left" aria-label={t("Layers and shapes")}>
        {onOpenGlyph && active && (
          <TextGlyphList heading={t("Glyphs")} masterId={master} version={version} current={glyph} title={(name) => t("Open {glyph}", { glyph: name })} onPick={(g) => onOpenGlyph(g.name)} />
        )}
        <section className="left-section layers-panel" aria-label={t("Layers")}>
          <div className="left-head">
            <button type="button" className="transform-head left-toggle" aria-expanded={layersOpen} onClick={() => setLayersOpen((o) => !o)}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
              {t("Layers")}
            </button>
            <button type="button" ref={addLayerButton} className="icon-btn" aria-haspopup="menu" aria-expanded={addingLayer} aria-label={t("New layer")} title={t("New layer")} onClick={() => setAddingLayer((o) => !o)}><AddIcon size={14} /></button>
            {addingLayer && <>
              <span className="tool-menu-scrim" onPointerDown={() => setAddingLayer(false)} />
              <div className="ctx-menu layer-menu" role="menu" tabIndex={-1} ref={focusFirstItem} aria-label={t("New layer")}
                onClick={() => { setAddingLayer(false); setLayersOpen(true); }}
                onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setAddingLayer(false); addLayerButton.current?.focus(); } }}>
                <button type="button" role="menuitem" onClick={addBackup} title={t("Save a copy of this master's drawing as a backup layer. Backups aren't exported.")}>{t("+ Backup")}</button>
                {(!simple || layerList.some((l) => l.kind === "brace")) && <button type="button" role="menuitem" onClick={() => openLayerDialog("brace", false)} title={t("Add an intermediate (brace) layer")}>{t("+ Intermediate")}</button>}
                {(!simple || layerList.some((l) => l.kind === "bracket")) && <button type="button" role="menuitem" onClick={() => openLayerDialog("bracket", false)} title={t("Add an alternate design (bracket layers)")}>{t("+ Alternate")}</button>}
                {(!simple || layerList.some((l) => l.kind === "color")) && <button type="button" role="menuitem" onClick={addColorLayer} title={t("Add a colour layer (colour fonts): a drawing filled with a palette colour or gradient")}>{t("+ Colour")}</button>}
                {(!simple || /^_(smart|part)\./.test(glyph) || layerList.some((l) => l.kind === "smart")) && <button type="button" role="menuitem" onClick={() => setSmartDialog({ kind: "axes", axes: layer?.smartAxes ?? [], poles: layerList.filter((l) => l.kind === "smart" && l.masterId === master).map((l) => ({ key: l.key, label: l.label, pole: l.pole ?? {} })) })} title={t("Make this a smart glyph: components of it get their own axes")}>{t("Smart…")}</button>}
                {(layer?.smartAxes?.length ?? 0) > 0 && (
                  <button type="button" role="menuitem" onClick={() => setSmartDialog({ kind: "pole", axes: layer?.smartAxes ?? [] })} title={t("Add the shape at another position on the smart axes")}>{t("+ Pole")}</button>
                )}
              </div>
            </>}
          </div>
          {layersOpen && (
            <div className="layers-body">
              <ul className="layer-list" aria-label={t("Layer")}>
                {layerList
                  .filter((l) => !onlyMaster || (l.kind === "master" ? l.key === master : l.kind === "brace" || l.masterId === master))
                  .filter((l) => !hideBackups || l.kind !== "backup" || l.key === masterId)
                  .map((l) => {
                    const current = l.key === masterId;
                    // Another master's layers are listed (and can be drawn over) but open from there.
                    const elsewhere = l.kind !== "master" && l.kind !== "brace" && l.masterId !== master;
                    const switchable = (l.kind !== "master" || l.key === master) && !elsewhere;
                    return (
                      <li key={l.key} className={`layer-item${markedLayers.has(l.key) ? " is-marked" : ""}`}>
                        <button type="button" className={`layer-eye${seen.has(l.key) ? " is-on" : ""}`} disabled={current} data-current={current || undefined} aria-pressed={seen.has(l.key)} aria-label={t("Show {name} over the canvas", { name: l.kind === "smart" ? poleName(l.label) : l.label })} title={t("Show {name} over the canvas", { name: l.kind === "smart" ? poleName(l.label) : l.label })}
                          onClick={() => setSeen((old) => {
                            const next = new Set(old);
                            const keys = markedLayers.has(l.key) ? [...markedLayers] : [l.key];
                            const on = !old.has(l.key);
                            for (const k of keys) if (on) next.add(k); else next.delete(k);
                            return next;
                          })}>{current ? "●" : seen.has(l.key) ? "◉" : "○"}</button>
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
                          {l.labelColor && <span className="color-swatch" style={{ background: `rgb(${l.labelColor[0]} ${l.labelColor[1]} ${l.labelColor[2]} / ${(l.labelColor[3] / 255).toFixed(3)})` }} title={t("Layer colour")}><span className="sr-only">{t("Layer colour")}</span></span>}
                          <span className="layer-name">{l.kind === "brace" ? `{${l.label}}` : l.kind === "color" ? t("Colour {n}", { n: l.label }) : l.kind === "smart" ? poleName(l.label) : l.label}</span>
                          {elsewhere && <span className="k-caption muted">{l.masterName}</span>}
                          <span className="k-caption muted">{l.kind === "master" ? t("master") : l.kind === "brace" ? t("intermediate") : l.kind === "bracket" ? t("alternate") : l.kind === "smart" ? t("smart pole") : l.kind === "color" ? t("colour") : t("backup")}</span>
                        </button>
                      </li>
                    );
                  })}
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
              <div className="layer-filters">
                <label className="check-row"><input type="checkbox" checked={onlyMaster} onChange={(e) => setOnlyMaster(e.target.checked)} /><span className="k-caption">{t("Only this master")}</span></label>
                {layerList.some((l) => l.kind === "backup") && <label className="check-row"><input type="checkbox" checked={hideBackups} onChange={(e) => setHideBackups(e.target.checked)} /><span className="k-caption">{t("Hide backups")}</span></label>}
              </div>
              {currentLayer?.kind === "backup" && (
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
                {currentLayer && currentLayer.kind !== "master" && (
                  <>
                    {(currentLayer.kind === "brace" || currentLayer.kind === "bracket") && (
                      <button className="btn btn-secondary btn-sm" onClick={() => openLayerDialog(currentLayer.kind as "brace" | "bracket", true)}>{currentLayer.kind === "brace" ? t("Move…") : t("Ranges…")}</button>
                    )}
                    {currentLayer.kind === "backup" && (
                      <button className="btn btn-secondary btn-sm" onClick={useBackup} title={t("Make this the master's drawing; the current master drawing is kept as this backup")}>{t("Use as master")}</button>
                    )}
                    {currentLayer.kind === "color" && (
                      <>
                        <button className="btn btn-secondary btn-sm" onClick={() => setPainting(true)} title={t("Choose this layer's colour or gradient")}>{t("Paint…")}</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => moveColorLayer(false)} title={t("Move this colour layer down (drawn earlier)")} aria-label={t("Move down")}>↓</button>
                        <button className="btn btn-secondary btn-sm" onClick={() => moveColorLayer(true)} title={t("Move this colour layer up (drawn later, on top)")} aria-label={t("Move up")}>↑</button>
                      </>
                    )}
                    <button className="btn btn-secondary btn-sm" onClick={removeCurrentLayer} title={currentLayer.kind === "bracket" ? t("Removes this alternate from every master") : currentLayer.kind === "smart" ? t("Removes this pole") : currentLayer.kind === "color" ? t("Removes this colour layer from every master") : currentLayer.kind === "backup" ? t("Removes this backup") : t("Removes this intermediate layer")}>{t("Remove")}</button>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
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
              strokeCall(() => backend.reorderShapes(glyph, masterId, ids, orderAll));
            };
            return (
              <div className="shapes-body">
                <p className="k-caption muted stroke-note">{t("Top draws first. A mask cuts every shape above it in this list.")}</p>
                <ol className="shape-list">
                  {order.map((s, i) => {
                    const p = s.kind === "path" ? paths[s.index] : null;
                    const label = s.kind === "path" ? t("Path {n}", { n: s.index + 1 }) : comps[s.index]?.base ?? "";
                    return (
                      <li key={i} className={`shape-row${(s.kind === "path" && (strokePath === s.index || wholePaths(paths, selection, 0)?.includes(s.index))) || (s.kind === "component" && compSel.has(s.index)) ? " is-selected" : ""}`}>
                        <button type="button" draggable={!disabled}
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
                        }}>{label}</button>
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
        {shapeWindow && <ShapeOrderDialog glyph={glyph} masterId={masterId} onReorder={reorderLayer} onClose={() => setShapeWindow(false)} />}
        {onHelp && <button type="button" className="btn btn-link edit-help" onClick={onHelp}>? {t("Help and shortcuts")}</button>}
        </aside></>
      )}
      <div className="canvas-wrap" ref={wrapRef}>
        {sizing && (
          <form className="size-box" aria-label={t("Shape size")} onSubmit={(e) => {
            e.preventDefault();
            const w = Number(sizing.width), h = Number(sizing.height);
            if (!(w > 0) || !(h > 0)) return onError(t("Type a width and a height above zero."));
            const shape = shapeFor(sizing.at, round({ x: sizing.at.x + w, y: sizing.at.y + h }), false);
            const next = [...paths, shape];
            setPaths(next);
            commit(next);
            setSelection(new Set(shape.nodes.map((_, ni) => nodeKey(next.length - 1, ni))));
            setSizing(null);
          }}>
            <label className="info-field"><span className="k-caption muted">{t("Width")}</span><input className="metric-input" inputMode="numeric" value={sizing.width} onChange={(e) => setSizing({ ...sizing, width: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setSizing(null); }} /></label>
            <label className="info-field"><span className="k-caption muted">{t("Height")}</span><input className="metric-input" inputMode="numeric" value={sizing.height} onChange={(e) => setSizing({ ...sizing, height: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setSizing(null); }} /></label>
            <button type="submit" className="btn btn-primary btn-sm">{t("Draw")}</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSizing(null)}>{t("Cancel")}</button>
          </form>
        )}
        <svg ref={svgRef} className={`canvas${layer.glyphLocked ? " is-locked" : ""}`} width={size.w} height={size.h} style={{ cursor: cursorStyle }}
          onPointerDown={(e) => { setHoverPath(null); onPointerDown(e); }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => { setCursor(null); setHoverPath(null); setHover({ guide: "", handle: -1 }); }}
          onContextMenu={(e) => {
            if (activeTool !== "select") return;
            e.preventDefault();
            const sp = local(e);
            const w = toWorld(sp.x, sp.y);
            const wp = round(w);
            const hit = layer.glyphLocked ? null : hitNode(sp);
            if (hit && !selection.has(hit)) {
              setSelection(new Set([hit]));
              setCompSel(new Set());
              setAnchorSel(new Set());
            }
            // Right-clicking inside a shape that isn't selected picks it first.
            const inside = hit || layer.glyphLocked || editingBackground ? null : hitFill(w);
            if (inside !== null) {
              const keys = pathNodeKeys(paths, inside);
              if (![...keys].every((k) => selection.has(k))) {
                setSelection(keys);
                setCompSel(new Set());
                setAnchorSel(new Set());
                setBoxFor(keys);
              }
            }
            // An extra node under the pointer (shown, not on a node): Add Corner Component (SMO-62).
            const extra = layer.glyphLocked || editingBackground || hit || !showExtraNodes ? null
              : (layer.extraNodes ?? []).find((n) => { const q = toScreen(n.x, n.y); return Math.hypot(q.x - sp.x, q.y - sp.y) <= HIT; }) ?? null;
            const path = layer.glyphLocked || editingBackground || extra ? null : hit ? parseKey(hit)[0] : hitPath(w);
            // A component under the pointer (and no node or path): Lock/Unlock Component (SMO-62).
            const comp = layer.glyphLocked || editingBackground || hit || extra || path !== null ? null : hitComponent(w);
            setCtxMenu({ x: e.clientX, y: e.clientY, wx: wp.x, wy: wp.y, node: hit ? parseKey(hit) : null, path: path ?? inside, comp, extra });
          }}
          onDoubleClick={(e) => {
            // Double-clicking a note puts the cursor in its text.
            if (tool === "annotate") {
              if ((layer.annotations ?? [])[hitAnnotation(local(e)) ?? -1]?.kind === "text") document.querySelector<HTMLTextAreaElement>(".tab-panel:not([hidden]) .annot-text-input")?.focus();
              return;
            }
            if (tool !== "select") return;
            const sp = local(e);
            // Another glyph of the line, when nothing of this one is under the pointer.
            if (onPickAround && !hitNode(sp) && !hitAnchor(sp) && hitFill(toWorld(sp.x, sp.y)) === null) {
              const other = glyphUnder(around, toWorld(sp.x, sp.y), layer.width, layer.metrics);
              if (other) { onPickAround(other); return; }
            }
            // A picked shape opens to its points: the handles go and nodes can be picked.
            if (boxFor === selection && hitFill(toWorld(sp.x, sp.y)) !== null) {
              setSelection(new Set());
              setBoxFor(null);
              return;
            }
            const ah = hitAnchor(sp);
            if (ah) {
              setAnchorSel(new Set([ah]));
              setTimeout(() => wrapRef.current?.closest(".editor")?.querySelector<HTMLInputElement>(".anchor-name-input")?.select(), 60);
              return;
            }
            const gh = hitGuide(sp);
            if (gh) {
              setGuideSel(gh);
              setSelection(new Set());
              setCompSel(new Set());
              setAnchorSel(new Set());
              const g = (gh.scope === "local" ? localGuides : globalGuides)[gh.index];
              const knob = toScreen(g.x, g.y);
              if (!g.locked && !g.angleLocked && Math.hypot(knob.x - sp.x, knob.y - sp.y) <= HIT) updateGuide(gh, { angle: (g.angle + 90) % 180 });
              return;
            }
            const hit = hitNode(sp);
            if (!hit) {
              // Double-clicking the outline selects its whole path (SMO-91).
              const seg = showNodes ? hitSegment(paths, toWorld(sp.x, sp.y), (HIT * nodeScale) / view.s) : null;
              if (seg) { setSelection(pathNodeKeys(paths, seg.pi)); return; }
              // Double-clicking a component opens its base glyph (Handbook 9.1.5).
              const c = editingBackground ? null : hitComponent(toWorld(sp.x, sp.y));
              if (c !== null && comps[c] && onOpenGlyph) onOpenGlyph(comps[c].base);
              return;
            }
            const [pi, ni] = parseKey(hit);
            if (e.shiftKey && isOn(paths[pi].nodes[ni]) && !layer.glyphLocked) {
              // Shift+double-click: the node becomes super-smooth, or back to smooth.
              setSelection(new Set([hit]));
              runPathEdit("super-smooth", { nodes: [[pi, ni]] });
              return;
            }
            if (isOn(paths[pi].nodes[ni]) && !layer.glyphLocked && !paths[pi].locked) {
              // Double-clicking a node switches it between smooth and corner (SMO-91).
              const next = toggleSmooth(paths, new Set([hit]));
              setSelection(new Set([hit]));
              if (next) { setPaths(next); commit(next); }
              return;
            }
            setSelection(pathNodeKeys(paths, pi));
          }}>
          {/* "Master Background Color" */}
          {masterBackground && <rect x={0} y={0} width={size.w} height={size.h} fill={masterBackground} pointerEvents="none" />}
          {/* CJK and Design grids, and the CJK guide squares. */}
          {showMetrics && ([["grid-line", grids.grid], ["grid-guide", grids.guides]] as const).map(([kind, list]) => list.map(([x1, y1, x2, y2], i) => {
            const a = toScreen(x1, y1), b = toScreen(x2, y2);
            return <line key={`${kind}${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={kind} pointerEvents="none" />;
          }))}
          {/* Metric lines */}
          {showMetrics && lines.map(([label, y]) => {
            const sy = toScreen(0, y).y;
            return (
              <g key={`${label}:${y}`}>
                <line x1={0} x2={size.w} y1={sy} y2={sy} className={y === 0 ? "metric-line baseline" : "metric-line"} />
                {metricNames && <text x={16} y={sy - 4} className="metric-label">{label} {`\u2066${Math.round(y)}\u2069`}</text>}
              </g>
            );
          })}
          {showMetrics && (() => {
            // The sidebearings cross the advance's ends at half the x-height (SMO-467).
            const lean = Math.tan(((layer.metrics.italicAngle ?? 0) * Math.PI) / 180);
            const top = toScreen(0, ascender).y, bottom = toScreen(0, descender).y;
            const at = (y: number) => lean * (y - layer.metrics.xHeight / 2) * view.s;
            return <polygon className="advance-box" points={`${x0 + at(ascender)},${top} ${x1 + at(ascender)},${top} ${x1 + at(descender)},${bottom} ${x0 + at(descender)},${bottom}`} />;
          })()}
          {/* Alignment zones: faint bands across the canvas. */}
          {showZones && !editingBackground && (layer.zones ?? []).filter((z) => z.size !== 0).map((z, i) => {
            const [lo, hi] = zoneRange(z);
            const top = toScreen(0, hi).y, bottom = toScreen(0, lo).y;
            return <rect key={`z${i}`} x={0} y={top} width={size.w} height={Math.max(1, bottom - top)} className="zone-band" pointerEvents="none" />;
          })}
          {/* Hint bands: manual hints, or the automatic ones from the master's stems. */}
          {showHints && !editingBackground && (layer.hints.length ? layer.hints : layer.autoHints).map((h, i) => {
            const auto = layer.hints.length === 0;
            const top = toScreen(0, ascender).y, bot = toScreen(0, descender).y;
            if (h.horizontal) {
              const y = toScreen(0, h.position).y;
              return h.width === 0
                ? <line key={`hint${i}`} x1={x0} x2={x1} y1={y} y2={y} className={`hint-ghost${auto ? " is-auto" : ""}`} pointerEvents="none" />
                : <rect key={`hint${i}`} x={x0} y={y - h.width * view.s} width={Math.max(0, x1 - x0)} height={h.width * view.s} className={`hint-band${auto ? " is-auto" : ""}`} pointerEvents="none" />;
            }
            const x = toScreen(h.position, 0).x;
            return h.width === 0
              ? <line key={`hint${i}`} x1={x} x2={x} y1={top} y2={bot} className={`hint-ghost is-vertical${auto ? " is-auto" : ""}`} pointerEvents="none" />
              : <rect key={`hint${i}`} x={x} y={top} width={h.width * view.s} height={bot - top} className={`hint-band is-vertical${auto ? " is-auto" : ""}`} pointerEvents="none" />;
          })}
          {/* Placed image (a scan to trace): never exports; shown for empty glyphs too. */}
          {layer.image && (showImage || (paths.length === 0 && comps.length === 0)) && (() => {
            const im = imgEdit ?? layer.image;
            const off = imgDrag ?? { dx: 0, dy: 0 };
            const ok = imageData?.dataUrl && imageData.width > 0;
            if (!ok) {
              const a = toScreen(im.x + off.dx, im.y + off.dy + 400), b = toScreen(im.x + off.dx + 400, im.y + off.dy);
              return (
                <g pointerEvents="none">
                  <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} className="image-missing" />
                  <text x={a.x + 12} y={a.y + 24} className="image-missing-label">{t("Image not found")}</text>
                  <text x={a.x + 12} y={a.y + 42} className="image-missing-file">{im.path}</text>
                </g>
              );
            }
            const w = imageData!.width, h = imageData!.height;
            const crop = im.crop ?? [0, 0, w, h];
            const clipId = `imgclip-${glyph.replace(/[^A-Za-z0-9_-]/g, "_")}`;
            return (
              <g transform={world} pointerEvents="none">
                <g transform={`translate(${im.x + off.dx} ${im.y + off.dy}) rotate(${im.angle ?? 0}) scale(${im.scaleX} ${-im.scaleY})`}>
                  <clipPath id={clipId}><rect x={crop[0]} y={-(crop[1] + crop[3])} width={crop[2]} height={crop[3]} /></clipPath>
                  <image href={imageData!.dataUrl!} x={0} y={-h} width={w} height={h} clipPath={`url(#${clipId})`} preserveAspectRatio="none" className={`layer-image${im.locked ? " is-locked" : ""}`} />
                  <rect x={crop[0]} y={-(crop[1] + crop[3])} width={crop[2]} height={crop[3]} className={`layer-image-frame${imgSel ? " is-selected" : ""}`} vectorEffect="non-scaling-stroke" />
                </g>
              </g>
            );
          })()}
          {/* Handles of a selected image: corners resize or crop, just outside them turns. */}
          {(() => {
            const sel = handleImage();
            if (!sel) return null;
            const off = imgDrag ?? { dx: 0, dy: 0 };
            const im = imgEdit ?? sel;
            const at = corners(im, shownPart(im, imageData!.width, imageData!.height)).map((c) => toScreen(c.x + off.dx, c.y + off.dy));
            const mid = { x: (at[0].x + at[2].x) / 2, y: (at[0].y + at[2].y) / 2 };
            // The corner drawn furthest up and left holds the file's name.
            const top = at.reduce((best, c) => (c.x + c.y < best.x + best.y ? c : best));
            const name = <text key="name" x={top.x + 12} y={top.y + 22} className="image-name">{sel.path.split(/[\\/]/).pop()}</text>;
            return [name, ...at.map((c, i) => (
              <g key={`imgh${i}`}>
                <circle cx={c.x + Math.sign(c.x - mid.x) * 12} cy={c.y + Math.sign(c.y - mid.y) * 12} r={9} className="image-turn" />
                <rect x={c.x - 5} y={c.y - 5} width={10} height={10} className={`image-handle${imgCropping ? " is-crop" : ""}`} style={{ cursor: (c.x - mid.x) * (c.y - mid.y) > 0 ? "nwse-resize" : "nesw-resize" }} />
              </g>
            ))];
          })()}
          {/* sbix bitmap or SVG drawing (S63), when one is chosen in its panel. */}
          {shownPicture !== null && (() => {
            const p = pictures.find((q) => (shownPicture === 0 ? q.kind === "svg" : q.ppem === shownPicture));
            if (!p?.dataUrl || p.width <= 0) return null;
            return (
              <g transform={world} pointerEvents="none">
                <g transform={`translate(${p.x} ${p.y}) scale(1 -1)`}>
                  <image href={p.dataUrl} x={0} y={-p.height} width={p.width} height={p.height} preserveAspectRatio="none" className={`glyph-picture${p.kind === "bitmap" ? " is-bitmap" : ""}`} />
                  <rect x={0} y={-p.height} width={p.width} height={p.height} className="glyph-picture-frame" vectorEffect="non-scaling-stroke" />
                </g>
              </g>
            );
          })()}
          {/* Background: a reference drawing behind the outline; never exports. */}
          {showBackground && !editingBackground && layer.background && (
            <g transform={world} pointerEvents="none">
              <path d={layer.background.componentSvg} className="background-fill" />
              <path d={pathsToSvg(layer.background.paths)} className="background-fill" fillRule="nonzero" />
            </g>
          )}
          {showBackground && showBackgroundNodes && !editingBackground && layer.background?.paths.map((p, pi) => p.nodes.map((n, ni) => {
            const q = toScreen(n.x, n.y);
            return <circle key={`bn${pi}:${ni}`} cx={q.x} cy={q.y} r={2.5 * nodeScale} className={`background-node${n.kind === "offcurve" ? " is-off" : ""}`} pointerEvents="none" />;
          }))}
          {/* The rest of the line of text */}
          <g transform={world} pointerEvents="none">
            {around.map((g) => <path key={`${g.line}:${g.index}`} d={g.svg} transform={`translate(${g.x} ${g.y})`} className="context-glyph" />)}
            {controls && neighbours && [neighbours.left, neighbours.right].map((g, i) => (
              g.type === "glyph" && <path key={i} d={g.svg} transform={`translate(${i === 0 ? -g.width : layer.width} 0)`} className="context-glyph" />
            ))}
          </g>
          {showMetrics && around.map((g) => {
            const at = toScreen(g.x + g.width / 2, g.y + layer.metrics.descender);
            const sides = [g.lsb, g.width, g.rsb].map((v) => (v === null ? "–" : Math.round(v))).join(" · ");
            return <g key={`m${g.line}:${g.index}`} className="context-metrics"><text x={at.x} y={at.y + 14} textAnchor="middle">{sides}</text></g>;
          })}
          {/* Glyph */}
          <g transform={world}>
            {/* While editing the background, the outline is the tinted reference. */}
            {editingBackground && <path d={pathsToSvg(layer.paths) + layer.componentSvg} className="background-fill" fillRule="nonzero" pointerEvents="none" />}
            {comps.map((c, i) => (
              <g key={`c${i}`} transform={`translate(${c.dx} ${c.dy})`}>
                <path d={c.svg} data-comp={i} className={`component-fill${compSel.has(i) ? " is-selected" : ""}${layer.engineAll ? " is-masked-away" : ""}`} />
              </g>
            ))}
            {/* Smart handles: drag along the axis' line to set its value. */}
            {comps.map((c, ci) => (c.handles ?? []).filter((h) => showHandle(h, compSel.has(ci), showBoundingBox)).map((h) => {
              const dragging = smartDrag && smartDrag.ci === ci && smartDrag.h.axis === h.axis ? smartDrag : null;
              const tt = dragging && h.max !== h.min ? (dragging.value - h.min) / (h.max - h.min) : null;
              const boxAt = h.edge ? boxPoint(h, dragging?.value ?? h.value) : null;
              const x = (boxAt ? boxAt[0] : tt === null ? h.at[0] : h.atMin[0] + tt * (h.atMax[0] - h.atMin[0])) + c.dx;
              const y = (boxAt ? boxAt[1] : tt === null ? h.at[1] : h.atMin[1] + tt * (h.atMax[1] - h.atMin[1])) + c.dy;
              const r = 6 / view.s;
              // Box handles (Width, Height) are squares on the edge; anchor handles diamonds.
              const shape = h.edge ? `M${x - r} ${y - r}H${x + r}V${y + r}H${x - r}Z` : `M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`;
              return (
                <g key={`sh${ci}:${h.axis}`} className={`smart-handle${h.edge ? " is-box" : ""}`}>
                  {dragging && <line x1={h.atMin[0] + c.dx} y1={h.atMin[1] + c.dy} x2={h.atMax[0] + c.dx} y2={h.atMax[1] + c.dy} className="smart-track" strokeWidth={1 / view.s} />}
                  <path d={shape} className="smart-diamond">
                    <title>{t("{axis}: {value} (drag to change)", { axis: h.axis, value: Math.round((dragging?.value ?? h.value) * 10) / 10 })}</title>
                  </path>
                </g>
              );
            }))}
            {/* Placeholders (SMO-88): a dashed box where a component on a missing, empty
                or circular base would sit. */}
            {comps.map((c, i) => {
              const kind = placeholderOf(c, glyphNames);
              if (!kind) return null;
              const tip = kind === "missing" ? t("Missing glyph: {name}", { name: c.base })
                : kind === "empty" ? t("Empty glyph: {name}. Draw it, or remove the component.", { name: c.base })
                : t("Circular component: {name} contains this glyph. It is left out of exports.", { name: c.base });
              return (
                <rect key={`cm${i}`} x={c.transform[4] + c.dx} y={c.transform[5] + c.dy} width={500} height={layer.metrics.capHeight} className={`component-missing is-${kind}`}>
                  <title>{tip}</title>
                </rect>
              );
            })}
            {/* Colour masters below this one (layered colour fonts, "Master Color"). */}
            {masterOverlays.below.map((o) => <path key={o.key} className="master-fill" d={o.d} style={{ fill: o.fill }} />)}
            {focusPath !== null && paths[focusPath] ? <>
              <path d={pathsToSvg(paths.filter((p, i) => i !== focusPath && !p.stroke && !enginePaths.has(i)))} className="glyph-fill is-dimmed" fillRule="nonzero" pointerEvents="none" />
              {!paths[focusPath].stroke && !enginePaths.has(focusPath) && <path d={pathsToSvg([paths[focusPath]])} className="glyph-fill" fillRule="nonzero" />}
            </> : <path d={outline} className="glyph-fill" fillRule="nonzero" style={{ fill: masterFill(masterId) }} />}
            {layer.engineAll && <path d={pathsToSvg(paths.filter((p) => !p.mask && !p.stroke))} className="glyph-fill is-masked-away" fillRule="nonzero" pointerEvents="none" />}
            {layer.strokeSvg && <path d={layer.strokeSvg} className="glyph-fill" fillRule="nonzero" pointerEvents="none" />}
            {/* Fill Preview: the glyph in the text colour while the Hand or Zoom tool is out. */}
            {fillPreview && (activeTool === "hand" || activeTool === "zoom") && (
              <path d={pathsToSvg(paths.filter((p, i) => p.closed && !p.mask && !p.stroke && !enginePaths.has(i))) + comps.map((c) => c.svg).join("") + (layer.strokeSvg ?? "")} className="fill-preview" fillRule="nonzero" pointerEvents="none" />
            )}
            {/* Inflections (SMO-46): a small hollow diamond where a curve changes its bend. */}
            {showInflections && !editingBackground && inflectionPoints(paths).map((q, i) => {
              const r = 5 / view.s;
              return (
                <path key={`infl${i}`} d={`M${q.x} ${q.y - r}L${q.x + r} ${q.y}L${q.x} ${q.y + r}L${q.x - r} ${q.y}Z`} className="inflection-mark" strokeWidth={1.4 / view.s}>
                  <title>{t("Inflection: the curve changes the direction it bends here")}</title>
                </path>
              );
            })}
            {paths.some((p) => p.mask) && <path d={pathsToSvg(paths.filter((p) => p.mask))} className="mask-outline" fill="none" strokeWidth={1.5 / view.s} pointerEvents="none" />}
            {showExtraNodes && !editingBackground && (layer.extraNodes ?? []).map((n, i) => (
              <circle key={`xn${i}`} cx={n.x} cy={n.y} r={4.5 / view.s} className="extra-node" strokeWidth={1.5 / view.s} pointerEvents="none">
                <title>{t("Extra node: right-click to add a corner component")}</title>
              </circle>
            ))}
            {(layer.parts ?? []).map((pt, i) => {
              const nd = pt.crossing
                ? (layer.extraNodes ?? []).find((n) => n.path === pt.path && n.node === pt.node && n.path2 === pt.crossing![0] && n.node2 === pt.crossing![1])
                : paths[pt.path]?.nodes[pt.node];
              if (!nd) return null;
              const r = 7 / view.s;
              return <rect key={`part${i}`} x={nd.x - r} y={nd.y - r} width={2 * r} height={2 * r} className={`part-marker is-${pt.kind}`} strokeWidth={1.5 / view.s} pointerEvents="none"><title>{pt.glyph}</title></rect>;
            })}
            {strokedCentres && <path d={strokedCentres} className="stroke-centre" fill="none" strokeWidth={1.5 / view.s} pointerEvents="none" />}
            {!editingBackground && strokeTarget && !strokeTarget.stroke?.brush && pens.map((q) => {
              const c = pointAt(strokeTarget, q.at);
              if (!c) return null;
              // Above the node it may share, so both stay clickable.
              const r = 5 / view.s;
              const y = c.y + (Number.isInteger(q.at) ? 12 / view.s : 0);
              return (
                <path key={`pen${q.at}`} d={`M${c.x} ${y - r}L${c.x + r} ${y}L${c.x} ${y + r}L${c.x - r} ${y}Z`} className={`pen-marker${q.at === penAt ? " is-selected" : ""}`}
                  strokeWidth={1.5 / view.s} onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); setPenSel(q.at); } }}>
                  <title>{t("Pen point at {n}", { n: Math.round((q.at + 1) * 100) / 100 })}</title>
                </path>
              );
            })}
            {/* Invisible strokes: the right-click target for lock and focus; locked paths turn red on hover. */}
            {!editingBackground && paths.map((p, pi) => (
              <path key={`ph${pi}`} d={pathsToSvg([p])} data-path={pi} className={`path-hit${p.locked ? " is-locked" : ""}`} fill="none" strokeWidth={(HIT + 3) / view.s} pointerEvents="stroke" />
            ))}
            {preview && <path d={pathsToSvg([preview])} className="preview-outline" />}
            {hoverPath !== null && paths[hoverPath] && <path d={pathsToSvg([paths[hoverPath]])} className="hover-outline" pointerEvents="none" />}
            {alignGhost && <path d={pathsToSvg(alignGhost.paths) + alignGhost.componentSvg} className="preview-outline" pointerEvents="none" />}
          </g>
          {/* Colour layers, over the glyph's fill, under its points */}
          {(layer?.colorLayers?.length ?? 0) > 0 && (
            <g transform={`translate(${view.ox} ${view.oy}) scale(${view.s} ${view.s})`} pointerEvents="none">
              <ColorGlyph layers={(layer?.colorLayers ?? []).map((l) => (knobPaint && l.key === masterId ? { ...l, paint: knobPaint } : l))} palette={layer?.palette ?? []}
                opacity={currentLayer?.kind === "color" ? 0.55 : 0.35} highlight={currentLayer?.kind === "color" ? masterId : undefined} />
            </g>
          )}
          {/* Alt+hover: the space between the selection and the shape under the pointer. */}
          {altDown && activeTool === "select" && hoverPath !== null && selection.size > 0 && (() => {
            if ([...selection].some((k) => parseKey(k)[0] === hoverPath)) return null;
            const a = selectedBounds(paths, selection);
            const b = paths[hoverPath] ? selectedBounds(paths, pathNodeKeys(paths, hoverPath)) : null;
            if (!a || !b) return null;
            return (
              <g className="gap-lines" pointerEvents="none">
                {gaps(a, b).map((g, i) => {
                  const from = toScreen(g.from.x, g.from.y), to = toScreen(g.to.x, g.to.y);
                  return (
                    <g key={i}>
                      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
                      <text x={(from.x + to.x) / 2 + 4} y={(from.y + to.y) / 2 - 4}>{Math.round(g.length)}</text>
                    </g>
                  );
                })}
              </g>
            );
          })()}
          {/* Component labels */}
          {comps.map((c, i) => {
            const at = toScreen(c.transform[4] + c.dx, c.transform[5] + c.dy);
            const kind = placeholderOf(c, glyphNames);
            const broken = kind === "missing" || kind === "circular";
            const note = kind === "missing" ? t("missing") : kind === "empty" ? t("empty") : kind === "circular" ? t("circular") : "";
            const label = compSel.has(i) || kind ? <text x={at.x + (c.locked ? 18 : 4)} y={at.y + 14} className={`component-label${broken ? " is-missing" : ""}`}>{kind ? `${c.base} · ${note}` : c.base}</text> : null;
            // Locked components (SMO-62) carry a small lock at their origin.
            const lock = c.locked ? (
              <g transform={`translate(${at.x + 3} ${at.y + 3}) scale(0.5)`} className="component-lock" aria-label={t("Locked component")}>
                <title>{t("Locked component: right-click it to unlock")}</title>
                <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </g>
            ) : null;
            return label || lock ? <g key={`cl${i}`}>{lock}{label}</g> : null;
          })}
          {/* Handles and nodes */}
          {showNodes && <>
            {paths.map((p, pi) => p.nodes.map((n, ni) => {
              if (isOn(n)) return null;
              const owner = handleOwner(p, ni);
              if (owner < 0) return null;
              const a = toScreen(n.x, n.y), b = toScreen(p.nodes[owner].x, p.nodes[owner].y);
              return <line key={`h${pi}:${ni}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="handle-line" opacity={focusPath !== null && pi !== focusPath ? 0.3 : undefined} />;
            }))}
            {pendingOut && lastPen && (() => {
              const a = toScreen(lastPen.x, lastPen.y), b = toScreen(pendingOut.x, pendingOut.y);
              return <g><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="handle-line" /><circle cx={b.x} cy={b.y} r={3 * nodeScale} className="node-off" /></g>;
            })()}
            {showZones && !editingBackground && paths.map((p, pi) => p.nodes.map((n, ni) => {
              if (!isOn(n)) return null;
              const mark = classifyHeight(n.y, zoneLines, layer.zones ?? []);
              return mark ? <ZoneHighlight key={`zh${pi}:${ni}`} mark={mark} at={toScreen(n.x, n.y)} scale={nodeScale} /> : null;
            }))}
            {paths.map((p, pi) => p.nodes.map((n, ni) => {
              const at = toScreen(n.x, n.y);
              // The start node gets an arrow toward the next node: the path's direction.
              let dir: number | undefined;
              if (ni === 0 && p.nodes.length > 1) {
                const b = toScreen(p.nodes[1].x, p.nodes[1].y);
                if (b.x !== at.x || b.y !== at.y) dir = Math.atan2(b.y - at.y, b.x - at.x);
              }
              return <NodeMark key={`n${pi}:${ni}`} n={n} at={at} scale={nodeScale} selected={selection.has(nodeKey(pi, ni))} first={ni === 0} dir={dir} duplicate={dupNodes.has(nodeKey(pi, ni))} dim={focusPath !== null && pi !== focusPath} />;
            }))}
          </>}
          {/* Mark cloud: the marks that attach to the selected anchor, faintly, on it. */}
          {cloudAnchor && cloud.length > 0 && (
            <g className="mark-cloud" pointerEvents="none" aria-hidden="true">
              {cloud.map((m) => (
                // The mark's outline is in its own units; its anchor lands on this one.
                <path key={m.glyph} d={m.svg} transform={`translate(${view.ox} ${view.oy}) scale(${view.s} ${-view.s}) translate(${m.dx} ${m.dy})`}><title>{m.glyph}</title></path>
              ))}
            </g>
          )}
          {/* Anchors: diamonds with their names, over the points. */}
          {showAnchors && anchors.map((a) => {
            const p = toScreen(a.x, a.y);
            const sel = anchorSel.has(a.name);
            return (
              <g key={`a:${a.name}`} pointerEvents="none">
                <AnchorMark at={p} shape={classifyHeight(a.y, zoneLines, layer.zones ?? [], 0)} className={`anchor-mark${sel ? " is-selected" : ""}`} />
                <text x={p.x + 8} y={p.y - 7} className="anchor-label">{a.name}</text>
              </g>
            );
          })}
          {/* Background anchors: shown while editing the background, but not editable there. */}
          {editingBackground && (layer.background?.anchors ?? []).map((a) => {
            const p = toScreen(a.x, a.y);
            return (
              <g key={`ba:${a.name}`} pointerEvents="none">
                <AnchorMark at={p} shape={classifyHeight(a.y, zoneLines, layer.zones ?? [], 0)} className="background-anchor" />
                <text x={p.x + 8} y={p.y - 7} className="anchor-label">{a.name}</text>
              </g>
            );
          })}
          {/* Guides: global (master-wide) in red, local in purple; the draft follows the cursor. */}
          {showGuides && [
            ...globalGuides.map((g, index) => ({ g, scope: "global" as const, index })),
            ...localGuides.map((g, index) => ({ g, scope: "local" as const, index })),
            ...(guideDraft ? [{ g: guideDraft, scope: "local" as const, index: -1 }] : []),
          ].filter(({ g, scope }) => scope !== "global" || guideShows(g.glyphs, glyph)).map(({ g, scope, index }) => {
            const p = toScreen(g.x, g.y);
            const a = (g.angle * Math.PI) / 180;
            const dx = Math.cos(a), dy = -Math.sin(a);
            const L = size.w + size.h;
            const sel = guideSel?.scope === scope && guideSel.index === index;
            const snapped = snapGuide?.scope === scope && snapGuide.index === index;
            const cls = `guide${scope === "global" ? " is-global" : ""}${sel ? " is-selected" : ""}${snapped ? " is-snapped" : ""}${g.locked ? " is-locked" : ""}${index === -1 ? " guide-draft" : ""}${hover.guide === `${scope}:${index}` ? " is-hover" : ""}`;
            return (
              <g key={`${scope}:${index}`} className={cls} pointerEvents="none">
                <line x1={p.x - dx * L} y1={p.y - dy * L} x2={p.x + dx * L} y2={p.y + dy * L} className="guide-line" />
                <circle cx={p.x} cy={p.y} r={4} className="guide-handle" />
                {(sel || g.name || g.locked) && (
                  <text x={p.x + 8} y={p.y - 8} className="guide-label">
                    {g.name || `${Math.round(g.angle * 10) / 10}°`}{scope === "global" ? ` · ${t("global")}` : ""}
                  </text>
                )}
                {g.locked && (
                  <g className="guide-lock" transform={`translate(${p.x - 24} ${p.y - 18}) scale(0.55)`}>
                    <rect x="5" y="11" width="14" height="9" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </g>
                )}
                {index >= 0 && guideMeasures[`${scope}:${index}`] && (() => {
                  // Measurement guide: square crossings and the distance between each pair.
                  const m = guideMeasures[`${scope}:${index}`];
                  return (
                    <g className="guide-measure">
                      {m.hits.map((h, i) => {
                        const q = toScreen(h.x, h.y);
                        return <rect key={`gh${i}`} x={q.x - 3} y={q.y - 3} width={6} height={6} className="measure-hit" />;
                      })}
                      {m.distances.map((d, i) => {
                        const h0 = m.hits[i], h1 = m.hits[i + 1];
                        if (!h0 || !h1) return null;
                        const q = toScreen((h0.x + h1.x) / 2, (h0.y + h1.y) / 2);
                        return <text key={`gd${i}`} x={q.x + 6} y={q.y - 6} className="measure-label">{formatDistance(d)}</text>;
                      })}
                    </g>
                  );
                })()}
              </g>
            );
          })}
          {/* Bounding box of the drawing (control points included). */}
          {[...masterOverlays.above, ...masterOverlays.rest].map((o) => {
            const at = toScreen(0, 0);
            const fill = (o as { fill?: string }).fill;
            return <path key={`${fill ? "c" : "o"}-${o.key}`} className={fill ? "master-fill is-above" : "layer-overlay"} d={o.d} style={{ fill, stroke: fill ? undefined : masterStroke(o.key) }}
              transform={`translate(${at.x} ${at.y}) scale(${view.s} ${-view.s})`} />;
          })}
          {compat && (showCompatibility || showAllMasters) && !editingBackground && (
            <MasterOverlay data={compat} mode={showCompatibility ? "compat" : "all"} current={masterId} toScreen={toScreen} onPickLayer={onPickLayer}
              onSwapShapes={layer.glyphLocked ? undefined : swapShapes} onSetStart={layer.glyphLocked ? undefined : setStartNode} />
          )}
          {showBoundingBox && (() => {
            let b: Bounds | null = svgBounds(outline);
            for (const c of comps) {
              const cb = svgBounds(c.svg);
              if (!cb) continue;
              const nb = { minX: cb.minX + c.dx, minY: cb.minY + c.dy, maxX: cb.maxX + c.dx, maxY: cb.maxY + c.dy };
              b = b === null ? nb : { minX: Math.min(b.minX, nb.minX), minY: Math.min(b.minY, nb.minY), maxX: Math.max(b.maxX, nb.maxX), maxY: Math.max(b.maxY, nb.maxY) };
            }
            if (!b) return null;
            const bb = b as Bounds;
            const p0 = toScreen(bb.minX, bb.maxY), p1 = toScreen(bb.maxX, bb.minY);
            return <rect x={p0.x} y={p0.y} width={Math.max(0, p1.x - p0.x)} height={Math.max(0, p1.y - p0.y)} className="bbox-line" pointerEvents="none" />;
          })()}
          {/* Reporter plug-ins: drawing instructions over the canvas, in font units. */}
          {reporterItems.length > 0 && (
            <g pointerEvents="none">
              {reporterItems.map((it, i) => {
                if (it.kind === "line") {
                  const a = toScreen(it.x0, it.y0), b = toScreen(it.x1, it.y1);
                  return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={it.color ?? "#3dd68c"} strokeWidth={it.width ?? 1.5} />;
                }
                if (it.kind === "path") {
                  return <path key={i} d={it.d} transform={world} stroke={it.color ?? "#3dd68c"} fill={it.fill ?? "none"} strokeWidth={1.5 / view.s} />;
                }
                const p = toScreen(it.x, it.y);
                return <text key={i} x={p.x} y={p.y} fontSize={(it.size ?? 24) * view.s} fill={it.color ?? "#3dd68c"} className="reporter-text">{it.text}</text>;
              })}
            </g>
          )}
          {activeTool === "measure" && <MeasureLabels paths={paths} anchors={anchors} italicAngle={layer.metrics.italicAngle ?? 0} toScreen={toScreen} />}
          {/* Measure: the dragged line, square crossings, distances and the angle. */}
          {measureLine && (tool === "measure" || rulerDown) && (() => {
            const a = toScreen(measureLine.p0.x, measureLine.p0.y), b = toScreen(measureLine.p1.x, measureLine.p1.y);
            const hits = measurement?.hits ?? [];
            const fallbackAngle = Math.atan2(measureLine.p1.y - measureLine.p0.y, measureLine.p1.x - measureLine.p0.x) * 180 / Math.PI;
            return (
              <g pointerEvents="none">
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="measure-line" />
                {hits.map((h, i) => {
                  const p = toScreen(h.x, h.y);
                  return <rect key={`mh${i}`} x={p.x - 3.5} y={p.y - 3.5} width={7} height={7} className="measure-hit" />;
                })}
                {(measurement?.distances ?? []).map((dist, i) => {
                  const h0 = hits[i], h1 = hits[i + 1];
                  if (!h0 || !h1) return null;
                  const m = toScreen((h0.x + h1.x) / 2, (h0.y + h1.y) / 2);
                  return <text key={`md${i}`} x={m.x + 8} y={m.y - 8} className="measure-label">{Math.round(dist * 10) / 10}</text>;
                })}
                <text x={b.x + 8} y={b.y + 14} className="measure-label">{rulerAngle(measurement ? measurement.angle : fallbackAngle).toFixed(1)}°</text>
              </g>
            );
          })()}
          {showAnnotations && (layer.annotations ?? []).map((stored, i) => {
            const a = annShape?.index === i ? annShape.a : stored;
            const picked = annSel.includes(i);
            const off = annDrag && picked ? annDrag : { dx: 0, dy: 0 };
            const p = toScreen(a.x + off.dx, a.y + off.dy);
            const sel = activeTool === "annotate" && picked;
            const cls = `annotation is-${a.kind}${sel ? " is-selected" : ""}`;
            if (a.kind === "text") {
              const box = noteBox(a, view.s, t("Note"));
              return (
                <g key={`an${i}`} className={cls} pointerEvents="none">
                  <rect x={p.x} y={p.y} width={box.w} height={box.h} rx={4} />
                  <text x={p.x + 8} y={p.y + 18}>{box.lines.map((l, k) => <tspan key={k} x={p.x + 8} dy={k ? 16 : 0}>{l}</tspan>)}</text>
                </g>
              );
            }
            if (a.kind === "arrow") {
              const r = ((a.angle ?? 0) * Math.PI) / 180;
              const dx = Math.cos(r), dy = -Math.sin(r);
              const tail = { x: p.x - dx * ARROW_LENGTH, y: p.y - dy * ARROW_LENGTH };
              const head = (s: number) => ({ x: p.x - dx * 14 + -dy * 7 * s, y: p.y - dy * 14 + dx * 7 * s });
              const h1 = head(1), h2 = head(-1);
              return (
                <g key={`an${i}`} className={cls} pointerEvents="none">
                  <line x1={tail.x} y1={tail.y} x2={p.x} y2={p.y} />
                  <path d={`M${h1.x} ${h1.y}L${p.x} ${p.y}L${h2.x} ${h2.y}`} fill="none" />
                </g>
              );
            }
            if (a.kind === "circle") {
              return <circle key={`an${i}`} className={cls} cx={p.x} cy={p.y} r={((a.size || 120) / 2) * view.s} fill="none" pointerEvents="none" />;
            }
            return (
              <g key={`an${i}`} className={cls} pointerEvents="none">
                <line x1={p.x - 9} y1={p.y} x2={p.x + 9} y2={p.y} />
                {a.kind === "plus" && <line x1={p.x} y1={p.y - 9} x2={p.x} y2={p.y + 9} />}
              </g>
            );
          })}
          {activeTool === "annotate" && showAnnotations && annSel.length === 1 && !annDrag && (() => {
            const a = annShape?.index === annSel[0] ? annShape.a : (layer.annotations ?? [])[annSel[0]];
            const knob = a && annotationHandle(a, toScreen(a.x, a.y), view.s, t("Note"));
            return knob ? <circle cx={knob.x} cy={knob.y} r={5} className="annotation-handle" /> : null;
          })()}
          {activeTool === "hoi" && hoi && hoiKnobs().map((k) => {
            const sel = hoiSel?.pi === k.pi && hoiSel.ni === k.ni;
            const cur = toScreen(k.p0[0], k.p0[1]);
            const dia = (p: Pt, cls: string) => <path className={cls} d={`M${p.x} ${p.y - 5}L${p.x + 5} ${p.y}L${p.x} ${p.y + 5}L${p.x - 5} ${p.y}Z`} />;
            let line = "";
            if (k.p1) {
              for (let i = 0; i <= 24; i++) {
                const q = hoiAt(k.kind, k.p0, k.p1, i / 24), s = toScreen(q[0], q[1]);
                line += `${i ? "L" : "M"}${s.x} ${s.y}`;
              }
            }
            const mid = toScreen(k.mid[0], k.mid[1]);
            return (
              <g key={`hoi${k.pi}:${k.ni}`} className={`hoi${sel ? " is-selected" : ""}${k.kind ? " is-curved" : ""}`} pointerEvents="none">
                {line && <path className="hoi-line" d={line} fill="none" />}
                {k.down && dia(toScreen(k.down[0], k.down[1]), "hoi-down")}
                {k.p1 && dia(toScreen(k.p1[0], k.p1[1]), "hoi-up")}
                {dia(cur, "hoi-here")}
                {k.p1 && <circle className="hoi-knob" cx={mid.x} cy={mid.y} r={4} />}
              </g>
            );
          })}
          {activeTool === "tt" && (() => {
            // SMO-72: the hints of the chosen direction, and the picked nodes.
            const at = (r?: NodeRef | null) => {
              const n = r ? paths[r[0]]?.nodes[r[1]] : undefined;
              return n ? toScreen(n.x, n.y) : null;
            };
            const marks: Record<string, string> = { anchor: "A", stem: "S", align: "F", interpolate: "G", diagonal: "D", delta: "Δ" };
            return (
              <g className="tt-hints" pointerEvents="none">
                {ttPreview && ttCells && (() => {
                  // Pixels (y down, baseline at 0) to the screen: one pixel is
                  // upem / ppem font units.
                  const o = toScreen(0, 0);
                  const k = (ttPreview.unitsPerEm / ttPreview.ppem) * view.s;
                  const { cells, left, right, top, bottom } = ttCells;
                  const cols = Array.from({ length: right - left + 1 }, (_, i) => left + i);
                  const rows = Array.from({ length: bottom - top + 1 }, (_, i) => top + i);
                  return (
                    <g className="tt-ppem" transform={`translate(${o.x} ${o.y}) scale(${k})`}>
                      {cells.map(([x, y]) => <rect key={`${x},${y}`} className="tt-px" x={x} y={y} width={1} height={1} />)}
                      {cols.map((x) => <line key={`c${x}`} className="tt-grid" x1={x} y1={top} x2={x} y2={bottom} vectorEffect="non-scaling-stroke" />)}
                      {rows.map((y) => <line key={`r${y}`} className={`tt-grid${y === 0 ? " tt-baseline" : ""}`} x1={left} y1={y} x2={right} y2={y} vectorEffect="non-scaling-stroke" />)}
                      {ttShow.hinted && <path className="tt-ppem-outline" d={ttPreview.hinted} vectorEffect="non-scaling-stroke" />}
                    </g>
                  );
                })()}
                {hintsFor(layer.ttHints ?? [], ttAxis === "y").map(({ hint, index }) => {
                  const o = at(hint.origin), tg = at(hint.target), a = at(hint.other1), b = at(hint.other2);
                  const mp = ttMarkerAt(hint);
                  if (!o || !mp) return null;
                  return (
                    <g key={`tt${index}`} className={`tt-hint tt-${hint.kind}${hint.triple ? " tt-triple" : ""}${ttSel === index || ttAlso.some((x) => indexOfHint(layer.ttHints ?? [], x) === index) ? " is-selected" : ""}`}>
                      {tg && <line x1={o.x} y1={o.y} x2={tg.x} y2={tg.y} className={hint.kind === "align" ? "tt-line tt-dashed" : "tt-line"} />}
                      {a && <line x1={a.x} y1={a.y} x2={o.x} y2={o.y} className="tt-line tt-dotted" />}
                      {b && hint.kind === "interpolate" && <line x1={b.x} y1={b.y} x2={o.x} y2={o.y} className="tt-line tt-dotted" />}
                      {a && b && hint.kind === "diagonal" && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="tt-line" />}
                      <circle cx={mp.x} cy={mp.y} r={8} className="tt-mark" />
                      <text x={mp.x} y={mp.y + 3.5} className="tt-mark-text" textAnchor="middle">{marks[hint.kind]}</text>
                    </g>
                  );
                })}
                {ttPoints.map(([pi, ni, n]) => {
                  const p = at([pi, ni]);
                  return p && <text key={`pt${pi}:${ni}`} x={p.x - 6} y={p.y + 14} textAnchor="end" className="tt-point-no">{n}</text>;
                })}
                {ttPicked.map((r, i) => {
                  const p = at(r);
                  return p && (
                    <g key={`ttp${r[0]}:${r[1]}`}>
                      <circle cx={p.x} cy={p.y} r={9} className="tt-pick" />
                      <text x={p.x + 11} y={p.y - 9} className="tt-pick-no">{i + 1}</text>
                    </g>
                  );
                })}
              </g>
            );
          })()}
          {smartDrag && (() => {
            const c = comps[smartDrag.ci];
            const { h } = smartDrag;
            const tt = h.max !== h.min ? (smartDrag.value - h.min) / (h.max - h.min) : 0;
            const [hx, hy] = h.edge ? boxPoint(h, smartDrag.value) : [h.atMin[0] + tt * (h.atMax[0] - h.atMin[0]), h.atMin[1] + tt * (h.atMax[1] - h.atMin[1])];
            const p = toScreen(hx + (c?.dx ?? 0), hy + (c?.dy ?? 0));
            return <text x={p.x + 10} y={p.y - 10} className="smart-label">{`${h.axis} ${smartDrag.value}`}</text>;
          })()}
          {pixelDraft && layer.grid && pixelDraft.cells.map(([x, y]) => {
            const size = layer.grid!.spacing;
            const a = toScreen(x, y + size), b = toScreen(x + size, y);
            return <rect key={`px${x}:${y}`} x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} className={`pixel-draft${pixelDraft.on ? "" : " is-erase"}`} pointerEvents="none" />;
          })}
          {knifeLine && (() => {
            const a = toScreen(knifeLine.p0.x, knifeLine.p0.y), b = toScreen(knifeLine.p1.x, knifeLine.p1.y);
            return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="knife-line" pointerEvents="none" />;
          })()}
          {snapLine?.x !== undefined && <line x1={toScreen(snapLine.x, 0).x} x2={toScreen(snapLine.x, 0).x} y1={0} y2={size.h} className="snap-line" pointerEvents="none" />}
          {snapLine?.y !== undefined && <line x1={0} x2={size.w} y1={toScreen(0, snapLine.y).y} y2={toScreen(0, snapLine.y).y} className="snap-line" pointerEvents="none" />}
          {/* A picked shape's handles and size (SMO-510). */}
          {activeTool === "select" && boxFor === selection && (() => {
            const b = selectedBounds(paths, selection);
            if (!b) return null;
            const top = toScreen(b.minX, b.maxY), low = toScreen(b.maxX, b.minY);
            return (
              <g className="shape-box" pointerEvents="none">
                <rect x={top.x} y={top.y} width={low.x - top.x} height={low.y - top.y} />
                {HANDLES.map((_, i) => {
                  const at = toScreen(handlePoint(b, i).x, handlePoint(b, i).y);
                  return <rect key={i} className={`shape-handle${hover.handle === i ? " is-hover" : ""}`} x={at.x - 4} y={at.y - 4} width={8} height={8} />;
                })}
                <text x={(top.x + low.x) / 2} y={low.y + 18} textAnchor="middle">{Math.round(b.maxX - b.minX)} × {Math.round(b.maxY - b.minY)}</text>
              </g>
            );
          })()}
          {(activeTool === "rotate" || activeTool === "scale") && spinAt && (() => {
            const p = toScreen(spinAt.x, spinAt.y);
            return <path className="spin-origin" d={`M${p.x - 7} ${p.y}h14M${p.x} ${p.y - 7}v14`} />;
          })()}
          {pencilPts && pencilPts.length > 1 && <polyline className="pencil-stroke" points={pencilPts.map((p) => `${p.x},${p.y}`).join(" ")} pointerEvents="none" />}
          {lassoPts && lassoPts.length > 1 && <polygon className="marquee" points={lassoPts.map((p) => `${p.x},${p.y}`).join(" ")} pointerEvents="none" />}
          {marquee && <rect className="marquee" x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)} width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)} />}
          {activeTool === "select" && currentLayer?.kind === "color" && layer?.paint && !layer.glyphLocked && (
            <GradientKnobs key={masterId} paint={layer.paint} toScreen={toScreen} toWorld={toWorld} onPreview={setKnobPaint} onCommit={dragPaint} />
          )}
          {showHints && !editingBackground && tool !== "tt" && layer.hints.length > 0 && (
            <PsHintLayer hints={layer.hints} paths={paths} selected={selHints} onSelect={pickHints} onChange={setHints}
              toScreen={toScreen} toWorld={toWorld} left={x0} right={x1} disabled={!!layer.glyphLocked} active={active} />
          )}
        </svg>
        <CanvasScrollBars width={size.w} height={size.h}
          box={boundsOf([
            // The glyph with a margin, and whatever was placed or drawn outside it.
            toScreen(-100, ascender + 100), toScreen(layer.width + 100, descender - 100),
            ...paths.flatMap((p) => p.nodes.map((n) => toScreen(n.x, n.y))),
            ...anchors.map((a) => toScreen(a.x, a.y)),
            ...(showAnnotations ? (layer.annotations ?? []).flatMap((a) => annotationExtent(a, toScreen(a.x, a.y), view.s, t("Note"))) : []),
          ])}
          onScroll={(dx, dy) => setView((v) => ({ ...v, ox: v.ox + dx, oy: v.oy + dy }))} />
        {activeTool === "annotate" && (() => {
          const list = layer.annotations ?? [];
          const one = annSel.length === 1 ? annSel[0] : -1;
          const sel = list[one];
          const put = (patch: Partial<Annotation>) => saveAnnotations(list.map((x, i) => (i === one ? { ...x, ...patch } : x)));
          const tools: [AnnotSub, string, string][] = [["select", "↖", t("Select annotations")], ["text", "T", t("Text note")], ["arrow", "↗", t("Arrow")], ["circle", "○", t("Circle")], ["plus", "+", t("Plus: make thicker")], ["minus", "−", t("Minus: make thinner")]];
          return (
            <div className="annot-palette" role="toolbar" aria-label={t("Annotate")}>
              <span className="k-caption muted">{t("Annotate")}</span>
              {tools.map(([id, glyphChar, label]) => (
                <button key={id} type="button" className={`icon-btn${annSub === id ? " is-active" : ""}`} aria-pressed={annSub === id} title={label} aria-label={label} onClick={() => setAnnSub(id)}>{glyphChar}</button>
              ))}
              {annSel.length > 0 && <>
                <span className="toolbar-sep" />
                {annSel.length > 1 && <span className="k-caption muted">{tn(annSel.length, "{n} selected", "{n} selected")}</span>}
                {sel?.kind === "text" && (
                  <textarea className="metric-input annot-text-input" rows={2} defaultValue={sel.text ?? ""} key={`${one}:${sel.text}`} aria-label={t("Note")} placeholder={t("Note")}
                    onBlur={(e) => { const v = e.currentTarget.value; if (v !== (sel.text ?? "")) put({ text: v }); }} />
                )}
                {sel?.kind === "arrow" && <MetricField onInvalid={onError} label={t("Angle °")} value={sel.angle ?? 0} onCommit={(v) => put({ angle: v })} />}
                {(sel?.kind === "circle" || sel?.kind === "text") && <MetricField onInvalid={onError} label={sel.kind === "circle" ? t("Diameter") : t("Width")} value={sel.size || (sel.kind === "circle" ? 120 : 200)} onCommit={(v) => put({ size: Math.max(1, v) })} />}
                <button type="button" className="icon-btn" aria-label={t("Delete annotation")} title={t("Delete annotation")}
                  onClick={() => { saveAnnotations(removeAnnotations(list, annSel)); setAnnSel([]); }}><CloseIcon size={14} /></button>
              </>}
            </div>
          );
        })()}
        {activeTool === "tt" && (() => {
          const hints = layer.ttHints ?? [];
          const picked = ttPicked.filter((r) => paths[r[0]]?.nodes[r[1]]);
          const horizontal = ttAxis === "y";
          const sel = ttSel !== null ? hints[ttSel] : undefined;
          const also = ttAlso.map((h) => indexOfHint(hints, h)).filter((i) => i >= 0);
          const chosen = ttSel === null ? also : [ttSel, ...also];
          const replace = (next: TtHint) => {
            if (ttSel === null) return;
            saveTt(hints.map((h, i) => (i === ttSel ? next : h)));
            setTtSelHint(next);
          };
          const remove = () => { if (ttSel === null) return; saveTt(removeHint(hints, ttSel)); setTtSelHint(null); setTtAlso([]); };
          const triple = () => {
            if (ttSel === null) return;
            saveTt(sel?.triple ? clearTriple(hints, ttSel) : makeTriple(hints, chosen));
            setTtSelHint(null);
            setTtAlso([]);
          };
          const autohint = () => strokeCall(async () => {
            const status = await backend.autohintTt([glyph], masterId);
            (onStructureChanged ?? onCommitted)(status);
            setTtSelHint(null);
            setTtAlso([]);
            return backend.glyphLayer(glyph, masterId);
          });
          const kinds: [Parameters<typeof makeHints>[0] | "delta", string, string][] = [
            ["anchor", t("Snap (A)"), t("Snaps each node to the pixel grid or its zone")],
            ["stem", t("Stem (S)"), t("Keeps the distance between two nodes even (nodes in pairs)")],
            ["align", t("Shift (F)"), t("Moves the other nodes with the first")],
            ["interpolate", t("Interpolate (G)"), t("Keeps the free node's place between the other two (3 nodes)")],
            ["diagonal", t("Diagonal"), t("A stem at an angle: two nodes of one edge, then two of the other (4 nodes)")],
            ["delta", t("Delta (E)"), t("Moves nodes at chosen sizes only")],
          ];
          return (
            <>
              <div className="annot-palette hoi-panel tt-panel" role="toolbar" aria-label={t("TrueType hints")}>
                <fieldset className="segmented tt-axis" aria-label={t("Hint direction")}>
                  <button type="button" aria-pressed={horizontal} className={`segment${horizontal ? " is-selected" : ""}`} title={t("Hints that move nodes up and down")} onClick={() => { setTtAxis("y"); setTtSelHint(null); setTtAlso([]); }}>Y</button>
                  <button type="button" aria-pressed={!horizontal} className={`segment${!horizontal ? " is-selected" : ""}`} title={t("Hints that move nodes sideways")} onClick={() => { setTtAxis("x"); setTtSelHint(null); setTtAlso([]); }}>X</button>
                </fieldset>
                {kinds.map(([kind, label, help]) => (
                  <button key={kind} type="button" className="btn btn-secondary btn-sm" title={help} disabled={(kind === "delta" ? !picked.length : !canMake(kind, picked.length)) || !!layer.glyphLocked} onClick={() => addTt(kind)}>{label}</button>
                ))}
                <span className="k-caption muted">{tn(picked.length, "1 node picked", "{n} nodes picked")}</span>
              </div>
              <TtPanel glyph={glyph} masterId={masterId} layerKey={layer} selected={sel} zones={ttLists.zones}
                stems={ttLists.stems.filter((x) => x.horizontal === !!sel?.horizontal)} locked={!!layer.glyphLocked} hasHints={hints.length > 0}
                canTriple={canTriple(hints, chosen)} onChange={replace} onReverse={() => sel && replace(reverseHint(sel))} onTriple={triple} onRemove={remove}
                onAutohint={autohint} onRemoveAll={() => { saveTt([]); setTtSelHint(null); setTtAlso([]); }}
                ppemText={ttPpemText} ppem={ttPpem} onPpem={setTtPpemText} previewError={ttPpem > 0 ? ttPreviewError : null}
                intent={ttIntent} onIntent={setTtIntent} show={ttShow} onShow={setTtShow} />
            </>
          );
        })()}
        {activeTool === "hoi" && hoi && (() => {
          const k = hoiSel ? hoiKnobs().find((x) => x.pi === hoiSel.pi && x.ni === hoiSel.ni) : undefined;
          const put = (kind: HoiKind | null) => k && strokeCall(() => backend.setHoi(glyph, masterId, hoi.axis, k.pi, k.ni, kind));
          const kind = k?.kind ?? null;
          const type = kind?.type ?? "linear";
          const midOf = (a: [number, number], b: [number, number]): [number, number] => [Math.round((a[0] + b[0]) / 2), Math.round((a[1] + b[1]) / 2)];
          const choose = (v: string) => {
            if (!k?.p1) return;
            const [p0, p1] = [k.p0, k.p1];
            if (v === "linear") put(null);
            else if (v === "through") { const m = midOf(p0, p1); put({ type: "through", x: m[0], y: m[1] }); }
            else if (v === "handles") put({ type: "handles", a: [Math.round(p0[0] + (p1[0] - p0[0]) / 3), Math.round(p0[1] + (p1[1] - p0[1]) / 3)], b: [Math.round(p0[0] + ((p1[0] - p0[0]) * 2) / 3), Math.round(p0[1] + ((p1[1] - p0[1]) * 2) / 3)] });
            else put({ type: "rotation", center: midOf(p0, p1), turn: "auto" });
          };
          return (
            <div className="annot-palette hoi-panel" role="toolbar" aria-label={t("Interpolation curves")}>
              <span className="k-caption muted">{t("Interpolation curves")}</span>
              {hoi.axes.length > 1 && (
                <select className="metric-input" aria-label={t("Axis")} value={hoi.axis} onChange={(e) => { setHoiAxis(e.target.value); setHoiSel(null); }}>
                  {hoi.axes.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              )}
              {hoi.axes.length === 0 && <span className="k-caption">{t("Interpolation curves need two masters on an axis.")}</span>}
              {hoi.axes.length > 0 && !hoi.upName && <span className="k-caption">{t("No master further up this axis: curves go on the lower master.")}</span>}
              {hoi.upName && !hoi.up && <span className="k-caption">{t("{name} isn't compatible with this master.", { name: hoi.upName })}</span>}
              {hoi.upName && hoi.up && !k && <span className="k-caption muted">{t("To {name}: pick a node.", { name: hoi.upName })}</span>}
              {k?.p1 && <>
                <span className="toolbar-sep" />
                <select className="metric-input" aria-label={t("Curve type")} value={type} onChange={(e) => choose(e.target.value)}>
                  <option value="linear">{t("Linear")}</option>
                  <option value="through">{t("Intermediate point")}</option>
                  <option value="handles">{t("Handles")}</option>
                  <option value="rotation">{t("Rotation")}</option>
                </select>
                <svg className="hoi-timing" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <title>{t("Interpolation timing: how far the node has travelled at each step to the next master. Steep parts move faster.")}</title>
                  <polyline points={timing((s) => hoiAt(kind, k.p0, k.p1!, s)).map((v, i, all) => `${(i / (all.length - 1)) * 100},${100 - v * 100}`).join(" ")} />
                </svg>
                {kind?.type === "through" && <>
                  <MetricField onInvalid={onError} label="X" value={kind.x} onCommit={(v) => put({ ...kind, x: v })} />
                  <MetricField onInvalid={onError} label="Y" value={kind.y} onCommit={(v) => put({ ...kind, y: v })} />
                </>}
                {kind?.type === "handles" && <>
                  <MetricField onInvalid={onError} label={t("Handle 1 X")} value={kind.a[0]} onCommit={(v) => put({ ...kind, a: [v, kind.a[1]] })} />
                  <MetricField onInvalid={onError} label={t("Handle 1 Y")} value={kind.a[1]} onCommit={(v) => put({ ...kind, a: [kind.a[0], v] })} />
                  <MetricField onInvalid={onError} label={t("Handle 2 X")} value={kind.b[0]} onCommit={(v) => put({ ...kind, b: [v, kind.b[1]] })} />
                  <MetricField onInvalid={onError} label={t("Handle 2 Y")} value={kind.b[1]} onCommit={(v) => put({ ...kind, b: [kind.b[0], v] })} />
                </>}
                {kind?.type === "rotation" && <>
                  <MetricField onInvalid={onError} label={t("Center X")} value={kind.center[0]} onCommit={(v) => put({ ...kind, center: [v, kind.center[1]] })} />
                  <MetricField onInvalid={onError} label={t("Center Y")} value={kind.center[1]} onCommit={(v) => put({ ...kind, center: [kind.center[0], v] })} />
                  <button type="button" className="btn btn-secondary btn-sm" title={t("Put the centre halfway between the two masters' positions")} onClick={() => put({ ...kind, center: midOf(k.p0, k.p1!) })}>{t("Center")}</button>
                  <select className="metric-input" aria-label={t("Direction")} value={kind.turn ?? "auto"} onChange={(e) => put({ ...kind, turn: e.target.value as "auto" | "clockwise" | "counterclockwise" })}>
                    <option value="auto">{t("Auto")}</option>
                    <option value="clockwise">{t("Clockwise")}</option>
                    <option value="counterclockwise">{t("Counterclockwise")}</option>
                  </select>
                </>}
              </>}
            </div>
          );
        })()}
        {askPixelGlyph && (
          <div className="scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setAskPixelGlyph(false)}>
            <div className="dialog dialog-sm" role="dialog" aria-modal="true" aria-labelledby="pixel-glyph-title">
              <header className="dialog-header">
                <h2 id="pixel-glyph-title" className="k-subtitle">{t("No glyph named “pixel”")}</h2>
              </header>
              <div className="dialog-body">
                <p className="k-body">{t("The pixel tool draws components of the “pixel” glyph. Create a {n} × {n} square?", { n: layer.grid?.spacing ?? 0 })}</p>
              </div>
              <footer className="dialog-footer">
                <span className="spacer" />
                <button type="button" className="btn btn-secondary" onClick={() => setAskPixelGlyph(false)}>{t("Cancel")}</button>
                <button type="button" className="btn btn-primary" autoFocus onClick={() => {
                  setAskPixelGlyph(false);
                  backend.addPixelGlyph(layer.grid?.spacing ?? 50).then((st) => (onStructureChanged ?? onCommitted)(st), onError);
                }}>{t("Add")}</button>
              </footer>
            </div>
          </div>
        )}
        {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} label={t("Glyph editor")} items={() => contextItems(ctxMenu)} onClose={closeCtxMenu} />}
        {editingBackground && (
          <div className="bg-banner" role="status">{t("Editing the background · Ctrl+B returns to the outline")}</div>
        )}
        {layer.issues.length > 0 && (
          <div className="notice notice-warning issues-banner k-label" role="status">
            ⚠ {t("This glyph's masters can't be interpolated:")}
            <ul>{layer.issues.map((i) => <li key={i}>{translateMessage(i)}</li>)}</ul>
          </div>
        )}
        {layer.issues.length === 0 && (layer.interpolationWarnings?.length ?? 0) > 0 && (
          <div className="notice interp-banner issues-banner k-label" role="status">
            {t("This glyph's masters may not interpolate cleanly:")}
            <ul>{layer.interpolationWarnings!.map((i) => <li key={i}>{translateMessage(i)}</li>)}</ul>
            {layer.canFixInterpolation && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={fixInterpolation}
                title={t("Line up contour order, direction and start points with the default master. Kinks need fixing by hand.")}>
                {t("Fix order, direction and start points")}
              </button>
            )}
          </div>
        )}
        {paths.length === 0 && comps.length === 0 && !preview && (
          <div className="canvas-empty">
            <p className="k-subtitle">{t("Empty glyph")}</p>
            <p className="canvas-empty-keys k-caption muted">
              <kbd>P</kbd> {t("Draw")} <kbd>{toolKey("rect", preset).key.toUpperCase()}</kbd> {t("Rectangle")} <kbd>{"Ctrl+V"}</kbd> {t("Paste")} <kbd>{"Ctrl+Shift+C"}</kbd> {t("Add component")}
            </p>
          </div>
        )}
        {layer.glyphLocked && (
          <output className="locked-badge canvas-badge k-caption" title={t("This glyph is locked. Unlock it to edit.")}>{t("Locked")}</output>
        )}
        <EditToolbar tool={tool} selectShape={selectShape} preset={preset} hasTtHints={(layer?.ttHints?.length ?? 0) > 0} hasCurves={!!layer?.hasCurves}
          onText={onTextMode}
          pluginTools={pluginTools} pluginTool={pluginTool} onPluginTool={setPluginTool}
          onTool={(id) => { setTool(id); setPluginTool(null); pen.current = { path: null, pendingOut: null }; }}
          onSelectShape={setSelectShape} onAddComponent={() => setPicking(true)} />
        <p className="k-caption canvas-status">
          <span className="status-first">
            <bdi className="status-layer" title={currentLayer?.label}>{currentLayer ? (currentLayer.kind === "master" ? currentLayer.label : `${currentLayer.masterName} · ${currentLayer.kind === "smart" ? poleName(currentLayer.label) : currentLayer.label}`) : master}</bdi>
            <span>{" · "}{t("{selected} of {total} nodes selected", { selected: selectionCounts(paths, selection).nodes, total: paths.reduce((n, p) => n + p.nodes.filter(isOn).length, 0) })}</span>
          </span>
          <span><span className="toolbar-hint" title={hint(activeTool, selectShape === "lasso")}>{toolName(activeTool, preset, selectShape === "lasso")}</span>
          {cursor && <>{" · "}<bdi dir="ltr">x {cursor.x}  y {cursor.y}</bdi></>}</span>
        </p>
        <ViewControls
          toggles={([["nodes", "Nodes", showNodes], ["metrics", "Metrics", showMetrics], ["metricNames", "Metric names", metricNames], ["anchors", "Anchors", showAnchors], ["guides", "Guides", showGuides], ["zones", "Zones", showZones], ["background", "Background", showBackground], ["neighbours", "Neighbouring letters", neighboursOn]] as const).map(([id, label, on]) => ({ id, label: t(label), on }))}
          onToggle={(id) => (id === "metricNames" ? toggleMetricNames() : id === "neighbours" ? toggleNeighbours() : onToggleView?.(id))} showSidebar={showSidebar} onToggleSidebar={onToggleSidebar} showPreview={showPreview} onTogglePreview={onTogglePreview}
          zoom={view.s} onZoom={(f) => { const m = measured.current; if (m) zoomAt(f, m.w / 2, m.h / 2); }} onFit={fit} onActualSize={() => runCommand("zoom-actual")} />
      </div>
      {showSidebar && (
        <aside className="edit-sidebar" aria-label={t("Sidebar")}>
        {/* A picked image brings its panels to the top of the sidebar. */}
        {imgSel && layer.image && imagePanels}
        {showInfo && <><header className="inspector-head">
          <h2 className="k-title"><bdi>{hasSelection ? selectionTitle : layer.glyph}</bdi></h2>
          <span className="k-caption muted">{hasSelection ? t("in {glyph}", { glyph: layer.glyph }) : layer.unicode ? `U+${layer.unicode}` : t("unencoded")}</span>
        </header>
        {hasSelection && (
          <section className="inspector-section" aria-label={t("Position and size")}>
            <h3 className="inspector-title">{t("Position and size")}</h3>
            <div className="inspector-fields">
          {selGuide && guideSel ? (
            <>
              <div className="info-title">
                <span className="k-body-strong">{t("Guide")}</span>
                <span className="k-caption muted">{guideSel.scope === "local" ? t("local · layer {name}", { name: currentLayer?.kind === "smart" ? poleName(currentLayer.label) : currentLayer?.label ?? master }) : t("global · every glyph")}</span>
              </div>
              <MetricField onInvalid={onError} label="X" value={selGuide.x} onCommit={(v) => updateGuide(guideSel, { x: v })} />
              <MetricField onInvalid={onError} label="Y" value={selGuide.y} onCommit={(v) => updateGuide(guideSel, { y: v })} />
              <MetricField onInvalid={onError} decimals label={t("Angle")} disabled={selGuide.angleLocked} value={selGuide.angle} onCommit={(v) => updateGuide(guideSel, { angle: v })} />
              <label className="check-row"><input type="checkbox" checked={!!selGuide.angleLocked} onChange={(e) => updateGuide(guideSel, { angleLocked: e.target.checked || undefined })} /><span className="k-caption">{t("Lock angle")}</span></label>
              {guideSel.scope === "local" ? (
                <label className="info-field" title={t("The guide keeps its distance to this side when the sidebearings or width change")}>
                  <span className="k-caption muted">{t("Moves with")}</span>
                  <select className="select" aria-label={t("Moves with")} value={selGuide.follows ?? ""} onChange={(e) => updateGuide(guideSel, { follows: (e.target.value || undefined) as Guide["follows"] })}>
                    <option value="">{t("Nothing")}</option>
                    <option value="left">{t("Left sidebearing")}</option>
                    <option value="right">{t("Right sidebearing")}</option>
                    <option value="both">{t("Both sidebearings")}</option>
                  </select>
                </label>
              ) : (
                <label className="info-field" title={t("Glyph names separated by spaces; * stands for any text")}>
                  <span className="k-caption muted">{t("Only in glyphs")}</span>
                  <input key={`${guideSel.index}:${selGuide.glyphs ?? ""}`} className="metric-input anchor-name-input" aria-label={t("Only in glyphs")} defaultValue={selGuide.glyphs ?? ""} placeholder={t("All glyphs")}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    onBlur={(e) => { const v = e.target.value.trim(); if (v !== (selGuide.glyphs ?? "")) updateGuide(guideSel, { glyphs: v || undefined }); }} />
                </label>
              )}
              <button type="button" className={`align-toggle${selGuide.locked ? " is-manual" : " is-auto"}`} aria-pressed={selGuide.locked ?? false}
                title={selGuide.locked ? t("Locked: this guide can't be moved. Click to unlock.") : t("Unlocked: this guide can be dragged. Click to lock.")}
                onClick={() => updateGuide(guideSel, { locked: !selGuide.locked })}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <rect x="5" y="11" width="14" height="9" rx="2" />
                  {selGuide.locked ? <path d="M8 11V7a4 4 0 0 1 8 0v4" /> : <path d="M8 11V7a4 4 0 0 1 7.5-2" />}
                </svg>
              </button>
              <button type="button" className={`btn btn-secondary btn-sm${selGuide.showMeasurement ? " is-on" : ""}`} aria-pressed={selGuide.showMeasurement ?? false}
                title={t("Measurement guide: show the distances where this guide crosses the outline")}
                onClick={() => updateGuide(guideSel, { showMeasurement: !selGuide.showMeasurement })}>{t("Measure")}</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => switchGuideScope(guideSel)}
                title={guideSel.scope === "local" ? t("Draw this guide in every glyph of this master") : t("Draw this guide only in this layer")}>
                {guideSel.scope === "local" ? t("Make global") : t("Make local")}
              </button>
              <GuideNameField name={selGuide.name ?? ""} onRename={(n) => updateGuide(guideSel, { name: n || undefined })} />
            </>
          ) : oneNode && one ? (
            <>
              <MetricField onInvalid={onError} label="X" value={oneNode.x} onCommit={(v) => { const next = moveSelection(paths, selection, v - oneNode.x, 0); setPaths(next); commit(next); }} />
              <MetricField onInvalid={onError} label="Y" value={oneNode.y} onCommit={(v) => { const next = moveSelection(paths, selection, 0, v - oneNode.y); setPaths(next); commit(next); }} />
              {(() => {
                // A handle: its offset and length from its node (SMO-92).
                const h = paths[one[0]] ? handleInfo(paths[one[0]], one[1]) : null;
                if (!h) return null;
                const put = (next: typeof paths) => { setPaths(next); commit(next); };
                return (
                  <>
                    <MetricField onInvalid={onError} label="ΔX" title={t("The handle's offset from its node")} value={h.dx} onCommit={(v) => put(setHandleOffset(paths, one[0], one[1], v, h.dy))} />
                    <MetricField onInvalid={onError} label="ΔY" title={t("The handle's offset from its node")} value={h.dy} onCommit={(v) => put(setHandleOffset(paths, one[0], one[1], h.dx, v))} />
                    <MetricField onInvalid={onError} label={t("Length")} title={t("How long the handle is. A length you type keeps its direction.")} decimals value={h.length} onCommit={(v) => put(setHandleLength(paths, one[0], one[1], v))} />
                  </>
                );
              })()}
            </>
          ) : oneComp ? (
            <>
              {onOpenGlyph ? (
                <button type="button" className="info-comp info-comp-link k-label" title={t("Open “{name}” (or double-click the component)", { name: oneComp.base })}
                  onClick={() => onOpenGlyph(oneComp.base)}>◇ {oneComp.base} ↗</button>
              ) : <span className="info-comp k-label" title={t("Selected component")}>◇ {oneComp.base}</span>}
              <button type="button" className={`align-toggle${oneComp.align ? " is-auto" : " is-manual"}`} aria-pressed={oneComp.align} disabled={oneComp.locked}
                title={oneComp.locked ? t("Locked component: right-click it to unlock") : oneComp.align ? t("Placed by its anchors. Click to place it by hand.") : t("Placed by hand. Click to place it by its anchors.")}
                onClick={() => setComponentAlign([...compSel], !oneComp.align)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <rect x="5" y="11" width="14" height="9" rx="2" />
                  {oneComp.align ? <path d="M8 11V7a4 4 0 0 1 8 0v4" /> : <path d="M8 11V7a4 4 0 0 1 7.5-2" />}
                </svg>
              </button>
              <MetricField onInvalid={onError} label="X" disabled={oneComp.locked} value={oneComp.transform[4] + oneComp.dx} onCommit={(v) => moveComp([...compSel][0], v - (oneComp.transform[4] + oneComp.dx), 0)} />
              <MetricField onInvalid={onError} label="Y" disabled={oneComp.locked} value={oneComp.transform[5] + oneComp.dy} onCommit={(v) => moveComp([...compSel][0], 0, v - (oneComp.transform[5] + oneComp.dy))} />
              {(() => {
                const parts = componentParts(oneComp.transform);
                const set = (patch: Partial<typeof parts>) => {
                  const i = [...compSel][0];
                  const next = comps.map((c, j) => (j === i ? { ...c, transform: componentMatrix({ ...parts, ...patch }, [c.transform[4], c.transform[5]]), align: false } : c));
                  setComps(next);
                  commit(paths, next);
                };
                return <>
                  <label className="info-field">
                    <span className="k-caption muted">{t("Base glyph")}</span>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={oneComp.locked} title={t("Change the base glyph")} onClick={() => setReplacing([...compSel][0])}><bdi>{oneComp.base}</bdi></button>
                  </label>
                  <MetricField onInvalid={onError} decimals label={t("Scale X %")} disabled={oneComp.locked} value={parts.sx} onCommit={(v) => set({ sx: v })} />
                  <MetricField onInvalid={onError} decimals label={t("Scale Y %")} disabled={oneComp.locked} value={parts.sy} onCommit={(v) => set({ sy: v })} />
                  <MetricField onInvalid={onError} decimals label={t("Rotate °")} disabled={oneComp.locked} value={parts.rotation} onCommit={(v) => set({ rotation: v })} />
                  <MetricField onInvalid={onError} decimals label={t("Skew X °")} disabled={oneComp.locked} value={parts.slant} onCommit={(v) => set({ slant: v })} />
                </>;
              })()}
              {((oneComp.anchorChoices?.length ?? 0) > 0 || oneComp.anchor) && (
                <label className="info-field" title={t("The anchor this component attaches to: its plain one, or an alternate such as top_viet for stacked Vietnamese marks. Applies in every master.")}>
                  <span className="k-caption muted">{t("Anchor")}</span>
                  <select className="select component-anchor" aria-label={t("Anchor")} value={oneComp.anchor ?? ""}
                    onChange={(e) => setComponentAnchor([...compSel][0], e.target.value === "" ? null : e.target.value)}>
                    <option value="">{t("Default")}</option>
                    {[...new Set([...(oneComp.anchorChoices ?? []), ...(oneComp.anchor ? [oneComp.anchor] : [])])].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
              {(oneComp.smartAxes ?? []).map((a) => (
                <SmartProperty key={a.name} axis={a} value={oneComp.smart?.[a.name] ?? a.min} onInvalid={onError}
                  onCommit={(v) => setComponentSmart([...compSel][0], { ...(oneComp.smart ?? {}), [a.name]: v })} />
              ))}
            </>
          ) : oneAnchor ? (
            <>
              <AnchorNameField name={oneAnchor.name} onRename={(n) => renameAnchorTo(oneAnchor.name, n)} />
              {oneAnchor.name.startsWith("*") && oneAnchor.name.length > 1 && (
                <AnchorContextField name={oneAnchor.name} context={layer.anchorContexts?.[oneAnchor.name] ?? ""} onCommit={(c) => setAnchorContext(oneAnchor.name, c)} />
              )}
              <MetricField onInvalid={onError} label="X" value={oneAnchor.x} onCommit={(v) => moveAnchorsBy([{ name: oneAnchor.name, dx: v - oneAnchor.x, dy: 0 }])} />
              <MetricField onInvalid={onError} label="Y" value={oneAnchor.y} onCommit={(v) => moveAnchorsBy([{ name: oneAnchor.name, dx: 0, dy: v - oneAnchor.y }])} />
            </>
          ) : selection.size >= 2 && compSel.size === 0 && anchorSel.size === 0 && !selGuide ? (() => {
            // Several points (SMO-92): X and Y of a chosen point of their box, and the
            // distance when there are two.
            const b = selectedBounds(paths, selection);
            if (!b) return <span className="k-caption muted info-count">{selectionLabel(selection.size, 0, 0)}</span>;
            const ref = referencePoint(b, tf.origin);
            const move = (dx: number, dy: number) => { const next = moveSelection(paths, selection, dx, dy); setPaths(next); commit(next); };
            const d = twoPointDistance(paths, selection);
            const fmt = (v: number) => String(Math.round(v * 10) / 10);
            return (
              <>
                <fieldset className="origin-picker info-origin" aria-label={t("X and Y refer to this point of the selection")} title={t("X and Y refer to this point of the selection")}>
                  {ORIGIN_LABELS.map((label, i) => (
                    <button key={label} type="button" aria-pressed={tf.origin === i} className={`origin-dot${tf.origin === i ? " is-active" : ""}`}
                      title={t(label)} aria-label={t(label)} onClick={() => setTf({ ...tf, origin: i })} />
                  ))}
                </fieldset>
                <MetricField onInvalid={onError} label="X" decimals value={ref.x} onCommit={(v) => move(v - ref.x, 0)} />
                <MetricField onInvalid={onError} label="Y" decimals value={ref.y} onCommit={(v) => move(0, v - ref.y)} />
                {/* Width and height of the selection (SMO-44): typing a size scales from the reference point. */}
                <MetricField onInvalid={onError} label="W" title={t("Width of the selection. Typing a size scales it from the point picked in the grid.")} decimals value={b.maxX - b.minX} disabled={b.maxX - b.minX < 1e-9}
                  onCommit={(v) => { const next = scaleSelection(paths, selection, v / (b.maxX - b.minX), 1, ref); setPaths(next); commit(next); }} />
                <MetricField onInvalid={onError} label="H" title={t("Height of the selection. Typing a size scales it from the point picked in the grid.")} decimals value={b.maxY - b.minY} disabled={b.maxY - b.minY < 1e-9}
                  onCommit={(v) => { const next = scaleSelection(paths, selection, 1, v / (b.maxY - b.minY), ref); setPaths(next); commit(next); }} />
                <span className="info-measure">
                  <span className="k-caption muted">{countLabel(selectionCounts(paths, selection))}</span>
                  {d && <>
                    <span className="info-measure-value" title={t("Distance between the two selected points")}>⟷ {fmt(d.distance)}</span>
                    <span className="k-caption muted">ΔX {fmt(d.dx)} · ΔY {fmt(d.dy)}</span>
                    {!!layer.metrics.italicAngle && <span className="k-caption muted">{t("Across the slant: {v}", { v: fmt(d.dx - Math.tan((layer.metrics.italicAngle * Math.PI) / 180) * d.dy) })}</span>}
                  </>}
                </span>
              </>
            );
          })() : null}
            </div>
          </section>
        )}
        </>}
        {(selection.size > 0 || compSel.size > 0 || anchorSel.size > 0) && !editingBackground && (
          <section className="inspector-section" aria-label={t("Align")}>
            <h3 className="inspector-title">{t("Align")}</h3>
            {([["Align", 0, 6], ["Distribute", 6, 8]] as const).map(([group, from, to]) => (
              <fieldset key={group} className="inspector-buttons" aria-label={t(group)}>
                {group === "Distribute" && <span className="k-caption muted">{t(group)}</span>}
                {ALIGN_BUTTONS.slice(from, to).map(([op, label, icon]) => (
                  <button key={op} type="button" className="icon-btn align-btn" title={t(label)} aria-label={t(label)} disabled={!!layer.glyphLocked}
                    onClick={() => runAlign(op)} onPointerEnter={() => showAlignGhost(op)} onPointerLeave={() => showAlignGhost(null)}
                    onFocus={() => showAlignGhost(op)} onBlur={() => showAlignGhost(null)}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">{icon}</svg>
                  </button>
                ))}
              </fieldset>
            ))}
                <label className="align-to" title={t("Align to the selection's box, the glyph's width (left, centre, right) or a metric line (top, middle, bottom)")}>
                  <span className="k-caption muted">{t("to")}</span>
                  <select className="select" value={alignTo} aria-label={t("Align to")} onChange={(e) => setAlignTo(e.target.value as typeof alignTo)}>
                    <option value="selection">{t("Selection")}</option>
                    <option value="width">{t("Glyph width")}</option>
                    <option value="baseline">{t("Baseline")}</option>
                    <option value="xHeight">{t("x-height")}</option>
                    <option value="capHeight">{t("Cap height")}</option>
                    <option value="ascender">{t("Ascender")}</option>
                    <option value="descender">{t("Descender")}</option>
                  </select>
                </label>
          </section>
        )}
        {selection.size > 0 && !editingBackground && (
          <section className="inspector-section" aria-label={t("Combine")}>
            <h3 className="inspector-title">{t("Combine")}</h3>
            <div className="inspector-combine">
              {BOOLEAN_BUTTONS.map(([op, label, icon]) => (
                <button key={op} type="button" className="btn btn-secondary combine-btn" title={t(label)}
                  disabled={!!layer.glyphLocked || paths.filter((p) => p.closed && !p.locked).length < (op === "union" ? 1 : 2)}
                  onClick={() => runCommand(op)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{icon}</svg>
                  <span>{op === "union" ? t("Join shapes") : op === "subtract" ? t("Cut out") : t("Overlap")}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="inspector-section" aria-label={t("Spacing")}>
          <h3 className="inspector-title">{t("Spacing")}</h3>
          <div className="inspector-fields">
          <MetricField onInvalid={onError} label={t("Left")} value={layer.lsb} disabled={layer.lsb === null || editingBackground} onCommit={(v) => setMetric("lsb", v)} metricKey={editingBackground ? undefined : layer.metricsKeys?.left} stale={layer.metricsOutOfSync?.includes("lsb")} onSync={syncMetrics} onKey={(k) => setMetricsKey("lsb", k)} autoFrom={editingBackground ? undefined : layer.autoMetrics} />
          <MetricField onInvalid={onError} label={t("Width")} value={layer.width} onCommit={(v) => setMetric("width", v)} metricKey={layer.metricsKeys?.width} stale={layer.metricsOutOfSync?.includes("width")} onSync={syncMetrics} onKey={(k) => setMetricsKey("width", k)} autoFrom={editingBackground ? undefined : layer.autoMetrics} />
          <MetricField onInvalid={onError} label={t("Right")} value={layer.rsb} disabled={layer.rsb === null || editingBackground} onCommit={(v) => setMetric("rsb", v)} metricKey={editingBackground ? undefined : layer.metricsKeys?.right} stale={layer.metricsOutOfSync?.includes("rsb")} onSync={syncMetrics} onKey={(k) => setMetricsKey("rsb", k)} autoFrom={editingBackground ? undefined : layer.autoMetrics} />
          </div>
        </section>
        {!hasSelection && glyphSection}
        {!hasSelection && !editingBackground && (
          <section className="inspector-section" aria-label={t("Anchors")}>
            <div className="row">
              <h3 className="inspector-title">{t("Anchors")}</h3>
              <span className="spacer" />
              <button type="button" className="icon-btn" aria-label={t("Add Anchor")} title={t("Add Anchor")} disabled={layer.glyphLocked}
                onClick={() => addAnchorAt(layer.width / 2, anchors.some((a) => a.name === "top") ? 0 : layer.metrics.capHeight)}>+</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={layer.glyphLocked} title={t("Replace the anchors with the ones suggested for this glyph, in every master")} onClick={resetAnchors}>{t("Reset")}</button>
            </div>
            {anchors.length === 0 ? <p className="k-caption muted">{t("No anchors. Right-click the canvas to add one.")}</p> : (
              <div className="inspector-chips">
                {anchors.map((a) => <button key={a.name} type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchorSel(new Set([a.name]))}>{a.name}</button>)}
              </div>
            )}
          </section>
        )}
        {strokePath !== null && strokeTarget && (!simple || !!strokeTarget.stroke) && (
        <div className="transform-panel stroke-panel">
          <button type="button" className="transform-head" aria-expanded={strokeOpen} onClick={() => setStrokeOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Stroke")}
          </button>
          {strokeOpen && (() => {
            const disabled = editingBackground || layer.glyphLocked;
            if (strokePath === null || !strokeTarget) {
              return <p className="k-caption muted stroke-note">{t("Select a path to draw it with a pen instead of filling it.")}</p>;
            }
            const s = strokeTarget.stroke;
            if (!s) {
              return (
                <div className="transform-body">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                    onClick={() => strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, { width: 40, position: 0, join: "round", startCap: "butt", endCap: "butt" }))}>{t("Stroke this path")}</button>
                </div>
              );
            }
            const put = (patch: Partial<typeof s>) => strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, { ...s, ...patch }));
            const seg = <K extends string>(value: K, options: [K, string][], onPick: (v: K) => void, label: string) => (
              <fieldset className="segmented stroke-seg" aria-label={label}>
                {options.map(([v, text]) => (
                  <button key={v} type="button" aria-pressed={value === v} disabled={disabled}
                    className={`segment${value === v ? " is-selected" : ""}`} onClick={() => onPick(v)}>{text}</button>
                ))}
              </fieldset>
            );
            const pos = s.position ?? 0;
            const caps: [StrokeCap, string][] = [["butt", t("Flat")], ["round", t("Round")], ["square", t("Square")], ["roundInset", t("Round inset")],
              ["align", t("Aligned to axis")], ["alignX", t("Aligned level")], ["alignY", t("Aligned upright")]];
            const capSelect = (value: StrokeCap, label: string, onPick: (v: StrokeCap) => void) => (
              <select className="select" value={value} disabled={disabled} aria-label={label} onChange={(e) => onPick(e.target.value as StrokeCap)}>
                {caps.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
              </select>
            );
            const nodes = strokeTarget.nodes.filter(isOn).length;
            const lastAt = strokeTarget.closed ? nodes : nodes - 1;
            const free = (at: number) => at >= 0 && (strokeTarget.closed ? at < lastAt : at <= lastAt) && !pens.some((q) => q.at === at);
            // Where Add pen point puts one: the selected node, else along a segment.
            const spot = (penNode !== null ? [penNode, penNode + 0.5, penNode - 0.5] : []).concat(Array.from({ length: nodes }, (_, i) => i + 0.5)).find(free);
            const setPoint = (from: number | null, point: PenPoint | null) => {
              // Picked only once it's there: a refused place keeps the point's fields up.
              strokeCall(async () => {
                const layer = await backend.setPenPoint(glyph, masterId, strokePath, from, point);
                setPenSel(point?.at ?? null);
                return layer;
              });
            };
            return (
              <div className="transform-body stroke-body">
                <label className="info-field">
                  <span className="k-caption muted">{t("Brush")}</span>
                  <select className="select" value={s.brush ?? ""} disabled={disabled} aria-label={t("Brush")}
                    title={t("A brush glyph (named _brush.something, with start and end anchors) drawn along the path instead of a pen")}
                    onChange={(e) => put({ brush: e.target.value || undefined })}>
                    <option value="">{t("Pen (no brush)")}</option>
                    {glyphs.filter((g) => g.name.startsWith("_brush")).map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
                  </select>
                </label>
                {!s.brush && <>
                <MetricField onInvalid={onError} decimals label={t("Width")} value={s.width} disabled={disabled} onCommit={(v) => put({ width: v })} />
                <MetricField onInvalid={onError} decimals label={t("Height")} value={s.height ?? s.width} disabled={disabled}
                  title={t("How thick level strokes are; the width is how thick upright ones are")} onCommit={(v) => put({ height: v })} />
                {s.height !== undefined && (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => put({ height: undefined })}>{t("Height same as width")}</button>
                )}
                <span className="k-caption muted">{t("Position")}</span>
                {seg(pos <= -100 ? "l" : pos >= 100 ? "r" : pos === 0 ? "c" : "x", [["l", t("Left")], ["c", t("Centre")], ["r", t("Right")]], (v) => put({ position: v === "l" ? -100 : v === "r" ? 100 : 0 }), t("Position"))}
                <MetricField onInvalid={onError} decimals label={t("Position (−100 to 100)")} value={pos} disabled={disabled} onCommit={(v) => put({ position: v })} />
                <span className="k-caption muted">{t("Join")}</span>
                {seg(s.join ?? "round", [["miter", t("Miter")], ["round", t("Round")], ["bevel", t("Bevel")]], (v) => put({ join: v }), t("Join"))}
                {!strokeTarget.closed && <>
                  <span className="k-caption muted">{t("Start cap")}</span>
                  {capSelect(s.startCap ?? "butt", t("Start cap"), (v) => put({ startCap: v }))}
                  <span className="k-caption muted">{t("End cap")}</span>
                  {capSelect(s.endCap ?? "butt", t("End cap"), (v) => put({ endCap: v }))}
                </>}
                {strokeTarget.closed && (
                  <label className="check-row">
                    <input type="checkbox" checked={!!s.fill} disabled={disabled} onChange={(e) => put({ fill: e.target.checked })} />
                    <span className="k-body">{t("Fill (closed paths)")}</span>
                  </label>
                )}
                <div className="pen-points">
                  <span className="k-caption muted">{t("Pen points")}</span>
                  <div className="pen-list">
                    {pens.map((q) => (
                      <button key={q.at} type="button" className={`btn btn-secondary btn-sm${q.at === penAt ? " is-selected" : ""}`} aria-pressed={q.at === penAt}
                        title={t("Pen point at {n}", { n: Math.round((q.at + 1) * 100) / 100 })} onClick={() => setPenSel(q.at)}>{Math.round((q.at + 1) * 100) / 100}</button>
                    ))}
                    <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || spot === undefined}
                      onClick={() => spot !== undefined && setPoint(null, { at: spot, width: s.width })}>{t("Add pen point")}</button>
                  </div>
                  {penPoint && (() => {
                    const q = penPoint;
                    const change = (patch: Partial<PenPoint>) => setPoint(q.at, { ...q, ...patch });
                    const field = (label: string, value: number, key: keyof PenPoint) => (
                      <MetricField key={`${q.at}-${key}`} onInvalid={onError} decimals label={label} value={value} disabled={disabled} onCommit={(v) => change({ [key]: v })} />
                    );
                    return (
                      <div className="pen-point">
                        <MetricField key={`${q.at}-at`} onInvalid={onError} decimals label={t("Place on path")} value={q.at + 1} disabled={disabled}
                          title={t("Counted in nodes: 2 is the second node, 2.5 halfway to the third")} onCommit={(v) => change({ at: Math.round((v - 1) * 1000) / 1000 })} />
                        {field(t("Pen width"), q.width ?? s.width, "width")}
                        {field(t("Pen height"), q.height ?? s.height ?? q.width ?? s.width, "height")}
                        {field(t("Angle"), q.angle ?? 0, "angle")}
                        {field(t("Position (−100 to 100)"), q.position ?? pos, "position")}
                        {field(t("Progression in"), q.progressionIn ?? 0, "progressionIn")}
                        {field(t("Progression out"), q.progressionOut ?? 0, "progressionOut")}
                        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => setPoint(q.at, null)}>{t("Remove pen point")}</button>
                      </div>
                    );
                  })()}
                  {!pens.length && <p className="k-caption muted stroke-note">{t("Pen points change the pen along the path: on a node or anywhere between two.")}</p>}
                </div>
                </>}
                <div className="hints-add">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                    title={t("Turn every stroked path of this glyph into outlines, in all masters")}
                    onClick={() => strokeCall(() => backend.expandStrokes(glyph, masterId))}>{t("Expand Outline")}</button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                    onClick={() => strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, null))}>{t("Remove stroke")}</button>
                </div>
              </div>
            );
          })()}
        </div>
        )}
        {(layer.parts ?? []).length > 0 && (
        <div className="transform-panel parts-panel">
          <button type="button" className="transform-head" aria-expanded={partsOpen} onClick={() => setPartsOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Corner components")}
            <span className="k-caption muted">{(layer.parts ?? []).length}</span>
          </button>
          {partsOpen && (
            <div className="transform-body stroke-body">
              {(layer.parts ?? []).map((pt, i) => {
                const disabled = editingBackground || layer.glyphLocked;
                const put = (patch: Partial<PathPart>) => strokeCall(() => backend.setPathPart(glyph, masterId, i, { ...pt, ...patch }));
                const prefix = pt.kind === "corner" ? "_corner" : pt.kind === "cap" ? "_cap" : "_segment";
                const scale = pt.scale ?? [1, 1];
                return (
                  <div key={i} className="part-row">
                    <div className="part-head">
                      <span className="k-caption muted">{pt.kind === "corner" ? t("Corner") : pt.kind === "cap" ? t("Cap") : t("Segment")} · {pt.crossing ? t("extra node") : t("node {n}", { n: pt.node + 1 })}</span>
                      <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: pt.glyph })} title={t("Remove")} disabled={disabled}
                        onClick={() => strokeCall(() => backend.setPathPart(glyph, masterId, i, null))}><CloseIcon size={14} /></button>
                    </div>
                    <select className="select" value={pt.glyph} disabled={disabled} aria-label={t("Glyph")} onChange={(e) => put({ glyph: e.target.value })}>
                      {[...new Set([pt.glyph, ...glyphs.map((g) => g.name).filter((n) => n.startsWith(prefix))])].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <div className="part-scale">
                      <MetricField onInvalid={onError} decimals label={t("Width %")} value={Math.abs(scale[0]) * 100} disabled={disabled} onCommit={(v) => put({ scale: [Math.sign(scale[0] || 1) * v / 100, scale[1]] })} />
                      <MetricField onInvalid={onError} decimals label={t("Height %")} value={scale[1] * 100} disabled={disabled} onCommit={(v) => put({ scale: [scale[0], v / 100] })} />
                    </div>
                    {pt.kind === "corner" && (
                      <fieldset className="segmented stroke-seg" aria-label={t("Alignment")}>
                        {([["out", "◁", t("Align to the outgoing stroke")], ["in", "▷", t("Align to the incoming stroke")], ["middle", "◁▷", t("Align halfway between the strokes")]] as const).map(([v, label, title]) => (
                          <button key={v} type="button" aria-pressed={(pt.align ?? "out") === v} title={title} aria-label={title} disabled={disabled}
                            className={`segment${(pt.align ?? "out") === v ? " is-selected" : ""}`} onClick={() => put({ align: v })}>{label}</button>
                        ))}
                        <button type="button" className="segment" title={t("Flip the corner")} aria-label={t("Flip the corner")} disabled={disabled}
                          onClick={() => put({ scale: [-scale[0], scale[1]] })}>⇋</button>
                      </fieldset>
                    )}
                    {pt.kind === "cap" && (
                      <label className="check-row">
                        <input type="checkbox" checked={!!pt.fit} disabled={disabled} onChange={(e) => put({ fit: e.target.checked })} />
                        <span className="k-body">{t("Fit to stroke width")}</span>
                      </label>
                    )}
                  </div>
                );
              })}
              <div className="hints-add">
                <button type="button" className="btn btn-secondary btn-sm" disabled={editingBackground || layer.glyphLocked}
                  title={t("Turn every corner, cap and segment component of this glyph into outline, in all masters")}
                  onClick={() => strokeCall(() => backend.decomposeParts(glyph, masterId))}>{t("Decompose")}</button>
              </div>
            </div>
          )}
        </div>
        )}
        <PluginPalettes plugins={palettes} glyph={glyph} masterId={masterId} version={version} active={active} onApply={(name, params, g, m) => onPluginRun?.(name, params, g, m) ?? Promise.resolve()} />
        <details className="inspector-advanced" open={advancedOpen} onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}>
          <summary className="k-body-strong">{t("Advanced")}</summary>
        <VariationPreview glyph={glyph} masterId={master} version={version} />
        <div className="transform-panel">
          <button type="button" className="transform-head" aria-expanded={transformOpen} onClick={() => setTransformOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Transform")}
          </button>
          {transformOpen && (
            <div className="transform-body">
              <MetricField onInvalid={onError} decimals label={t("Scale X %")} value={tf.sx} onCommit={(v) => applyTransform({ sx: v })} />
              <MetricField onInvalid={onError} decimals label={t("Scale Y %")} value={tf.sy} onCommit={(v) => applyTransform({ sy: v })} />
              <MetricField onInvalid={onError} decimals label={t("Rotate °")} value={tf.rot} onCommit={(v) => applyTransform({ rot: v })} />
              <MetricField onInvalid={onError} decimals label={t("Skew X °")} value={tf.kx} onCommit={(v) => applyTransform({ kx: v })} />
              <MetricField onInvalid={onError} decimals label={t("Skew Y °")} value={tf.ky} onCommit={(v) => applyTransform({ ky: v })} />
              <button type="button" className="align-toggle is-manual"
                title={t("Mirror horizontally (flip left to right)")} aria-label={t("Mirror horizontally")}
                onClick={() => applyTransform({ mh: true })}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 3v18" strokeDasharray="2 2" /><path d="M8 8l-4 4 4 4" /><path d="M16 8l4 4-4 4" /></svg>
              </button>
              <button type="button" className="align-toggle is-manual"
                title={t("Mirror vertically (flip top to bottom)")} aria-label={t("Mirror vertically")}
                onClick={() => applyTransform({ mv: true })}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 12h18" strokeDasharray="2 2" /><path d="M8 8l4-4 4 4" /><path d="M8 16l4 4 4-4" /></svg>
              </button>
              <fieldset className="origin-picker" aria-label={t("Transform origin")}>
                {ORIGIN_LABELS.map((label, i) => (
                  <button key={label} type="button" aria-pressed={tf.from === null && tf.origin === i} className={`origin-dot${tf.from === null && tf.origin === i ? " is-active" : ""}`}
                    title={t(label)} aria-label={t(label)} onClick={() => setTf({ ...tf, origin: i, from: null })} />
                ))}
              </fieldset>
              <label className="info-field">
                <span className="k-caption muted">{t("Or from")}</span>
                <select className="select" aria-label={t("Transform from")} value={tf.from ?? ""} onChange={(e) => setTf({ ...tf, from: e.target.value === "" ? null : Number(e.target.value) })}>
                  <option value="">{t("The box point above")}</option>
                  <option value="9">{t("Baseline")}</option>
                  <option value="10">{t("Half x-height")}</option>
                  <option value="11">{t("x-height")}</option>
                  <option value="12">{t("Half cap height")}</option>
                  <option value="13">{t("Cap height")}</option>
                  <option value="14">{t("The tool's centre")}</option>
                </select>
              </label>
              <button type="button" className="btn btn-secondary btn-sm" disabled={!lastTf} title={t("Apply the last scale, rotation or slant the other way")}
                onClick={() => lastTf && applyTransform({ sx: 10000 / (lastTf.sx || 100), sy: 10000 / (lastTf.sy || 100), rot: -(lastTf.rot ?? 0), kx: -(lastTf.kx ?? 0), ky: -(lastTf.ky ?? 0) })}>{t("Reverse")}</button>
              <label className="check-row" title={t("Apply the transform to this layer in every master")}>
                <input type="checkbox" checked={tf.allMasters} disabled={editingBackground} onChange={(e) => setTf({ ...tf, allMasters: e.target.checked })} />
                <span className="k-body">{t("All masters")}</span>
              </label>
            </div>
          )}
        </div>
        <div className="transform-panel fit-curve-panel">
          <button type="button" className="transform-head" aria-expanded={fitOpen} onClick={() => setFitOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Fit Curve")}
          </button>
          {fitOpen && (() => {
            const now = currentTension(paths, selection);
            let status = t("Select curve segments to set how full they are.");
            if (now) status = now.mixed ? t("Selection: mixed, about {n}%", { n: now.percent }) : t("Selection: {n}%", { n: now.percent });
            return (
              <FitCurveControls range={fitRange} fromFont={!!paletteInfo?.fitRange} disabled={layer.glyphLocked || !now}
                selected={now && !now.mixed ? now.percent : null} onApply={applyFit}>
                <output className="k-caption muted fit-curve-status">{status}</output>
              </FitCurveControls>
            );
          })()}
        </div>
        <div className="transform-panel dimensions-panel">
          <button type="button" className="transform-head" aria-expanded={dimensionsOpen} onClick={() => setDimensionsOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Dimensions")}
          </button>
          {dimensionsOpen && (() => {
            const span = selectionSpan(paths, selection);
            if (!paletteInfo) return <p className="k-caption muted stroke-note">{t("Loading…")}</p>;
            const script = glyphs.find((g) => g.name === glyph)?.script?.toLowerCase() || "latin";
            const notesMaster = paletteInfo.masters.find((m) => m.id === master);
            const anyStems = paletteInfo.masters.some((m) => m.stems.length > 0);
            return (
              <div className="dimensions-body">
                {notesMaster && (
                  <DimensionsNotepad dimensions={paletteInfo.dimensions} masterId={notesMaster.id} masterName={notesMaster.name} script={script}
                    onSet={(masterId, name, value) => {
                      backend.setDimension(masterId, script, name, value).then((info) => { setPaletteInfo(info); onCommitted(info.status); }, onError);
                    }} />
                )}
                {anyStems && (
                  <>
                    <p className="k-caption">{t("Master stems")}</p>
                    <table className="dimensions-table">
                      <tbody>
                        {paletteInfo.masters.map((m) => (
                          <tr key={m.id} className={m.id === master ? "is-current" : undefined}>
                            <th scope="row" className="k-caption">{m.name}</th>
                            <td>
                              {m.stems.map((st, i) => {
                                const match = m.id === master && stemMatches(st, span);
                                return (
                                  <span key={i} className={`pill stem-pill${match ? " is-match" : ""}`}
                                    title={`${st.name} · ${st.horizontal ? t("horizontal") : t("vertical")}${match ? ` · ${t("matches the selection")}` : ""}`}>
                                    {st.horizontal ? "H" : "V"} {st.value}{match ? " ✓" : ""}
                                  </span>
                                );
                              })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
                <output className="k-caption muted">
                  {span ? t("Selection: ↔ {dx} · ↕ {dy}", { dx: Math.round(span.dx * 10) / 10, dy: Math.round(span.dy * 10) / 10 }) : t("Select two nodes to compare their distance with the stems.")}
                </output>
              </div>
            );
          })()}
        </div>
        {!(imgSel && layer.image) && imagePanels}
        {(!simple || pictures.length > 0) && (
        <div className="transform-panel pictures-panel">
          <button type="button" className="transform-head" aria-expanded={picturesOpen} onClick={() => setPicturesOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Bitmaps and SVG")}
            {pictures.length > 0 && <span className="k-caption muted">{pictures.length}</span>}
          </button>
          {picturesOpen && (() => {
            const disabled = layer.glyphLocked;
            const sel = pictures.find((q) => (shownPicture === 0 ? q.kind === "svg" : q.ppem === shownPicture)) ?? null;
            const key = (q: GlyphPicture) => (q.kind === "svg" ? 0 : q.ppem);
            return (
              <div className="transform-body stroke-body">
                <p className="k-caption muted stroke-note">{t("Colour pictures for apps that show sbix bitmaps or SVG glyphs. The outline stays the fallback everywhere else.")}</p>
                {pictures.length > 0 && (
                  <ul className="picture-list" role="listbox" aria-label={t("Bitmaps and SVG")}>
                    {pictures.map((q) => (
                      <li key={q.kind + q.ppem} role="option" aria-selected={sel === q}
                        className={`picture-row${sel === q ? " is-selected" : ""}`}
                        onClick={() => setShownPicture(sel === q ? null : key(q))}>
                        <span className="k-body">{q.kind === "svg" ? t("SVG drawing") : t("Bitmap {n} px", { n: q.ppem })}</span>
                        <span className="k-caption muted" title={q.file}>{q.dataUrl ? q.path.split(/[\/]/).pop() : t("Not found")}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {sel && (
                  <>
                    {!sel.dataUrl && <p className="notice notice-warning k-caption">{t("Image not found: {file}", { file: sel.file })}</p>}
                    <div className="part-scale">
                      {sel.kind === "bitmap" && (
                        <MetricField onInvalid={onError} label={t("Pixel size")} title={t("The bitmap's iColor size: a smaller size shows the picture larger.")} value={sel.ppem} disabled={disabled}
                          onCommit={(v) => {
                            const to = Math.max(1, Math.min(2048, Math.round(v)));
                            // A refused size leaves the selection where it was.
                            pictureCall(async () => {
                              const next = await backend.resizeGlyphBitmap(glyph, sel.ppem, to);
                              setShownPicture(to);
                              return next;
                            });
                          }} />
                      )}
                      <MetricField onInvalid={onError} label="X" value={sel.x} disabled={disabled} onCommit={(v) => pictureCall(() => backend.placeGlyphPicture(glyph, key(sel), v, sel.y))} />
                      <MetricField onInvalid={onError} label="Y" value={sel.y} disabled={disabled} onCommit={(v) => pictureCall(() => backend.placeGlyphPicture(glyph, key(sel), sel.x, v))} />
                      {sel.kind === "svg" && (
                        <MetricField onInvalid={onError} label={t("H")} value={sel.height} disabled={disabled || sel.height <= 0}
                          onCommit={(v) => { if (v > 0 && sel.height > 0) pictureCall(() => backend.placeGlyphPicture(glyph, 0, sel.x, sel.y, (sel.scale * v) / sel.height)); }} />
                      )}
                    </div>
                    <div className="hints-add">
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!sel.dataUrl} onClick={() => revealItemInDir(sel.file).catch(onError)}>{t("Reveal")}</button>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={disabled}
                        onClick={() => { pictureCall(() => backend.removeGlyphPicture(glyph, key(sel))); setShownPicture(null); }}>{t("Remove")}</button>
                    </div>
                  </>
                )}
                <div className="hints-add picture-add">
                  <label className="k-caption muted" htmlFor="picture-ppem">{t("Pixel size")}</label>
                  <input id="picture-ppem" className="metric-input" type="number" min={1} max={2048} value={newPpem}
                    onChange={(e) => setNewPpem(Math.max(1, Math.min(2048, Math.round(Number(e.target.value) || 0))))} />
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => { addBitmap().catch(onError); }}>{t("Add Bitmap…")}</button>
                </div>
                <div className="hints-add">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => { addSvgDrawing().catch(onError); }}>{pictures.some((q) => q.kind === "svg") ? t("Replace SVG…") : t("Add SVG…")}</button>
                </div>
                <p className="k-caption muted">{t("Export switches live in Font settings › Custom Parameters: Export sbix Table, SBIX to SVG and Color Layers to SVG.")}</p>
              </div>
            );
          })()}
        </div>
        )}
        {(!simple || layer.hints.length > 0) && (
        <div className="transform-panel hints-panel">
          <button type="button" className="transform-head" aria-expanded={hintsOpen} onClick={() => setHintsOpen((o) => !o)}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
            {t("Hints")}
            {layer.hints.length > 0 && <span className="k-caption muted">{tn(layer.hints.length, "{n} hint", "{n} hints")}</span>}
          </button>
          {hintsOpen && (
            <div className="transform-body hints-body">
              {layer.hints.length === 0 && (
                <p className="k-caption muted hints-note">
                  {layer.autoHints.length > 0
                    ? tn(layer.autoHints.length, "Automatic: {n} hint from the master's stems.", "Automatic: {n} hints from the master's stems.")
                    : layer.noAutohint ? t("This glyph is never autohinted. Add hints here.")
                    : t("No hints yet. Add stems in Font settings for automatic hints, or add hints here.")}
                </p>
              )}
              {layer.hints.map((h, i) => {
                // Typed numbers part a hint from its nodes.
                const patch = (p: Partial<Hint>) => setHints(layer.hints.map((x, j) => (j === i ? unlinked({ ...x, ...p }) : x)));
                const disabled = editingBackground || layer.glyphLocked;
                return (
                  <div key={i} className={`hint-row${selHints.includes(i) ? " is-selected" : ""}`} onFocusCapture={() => pickHints([i])}>
                    <select className="select" value={h.horizontal ? "h" : "v"} aria-label={t("Hint direction")} disabled={disabled}
                      onChange={(e) => patch({ horizontal: e.target.value === "h" })}>
                      <option value="h">{t("Horizontal")}</option>
                      <option value="v">{t("Vertical")}</option>
                    </select>
                    <MetricField onInvalid={onError} label={t("Position")} value={h.position} disabled={disabled} onCommit={(v) => patch({ position: v })} />
                    <MetricField onInvalid={onError} label={t("Width")} value={h.width} disabled={disabled} onCommit={(v) => patch({ width: v, ...(v !== 0 ? { ghostTop: undefined } : {}) })} />
                    {h.width === 0 && (
                      <button type="button" className="align-toggle is-manual" disabled={disabled}
                        title={t("Which edge this ghost hint marks")}
                        onClick={() => patch({ ghostTop: !h.ghostTop })}>
                        {h.horizontal ? (h.ghostTop ? t("Top") : t("Bottom")) : (h.ghostTop ? t("Right") : t("Left"))}
                      </button>
                    )}
                    <button type="button" className="icon-btn" aria-label={t("Remove hint")} title={t("Remove hint")} disabled={disabled}
                      onClick={() => setHints(layer.hints.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
                  </div>
                );
              })}
              <PsHintPanel layer={layer} paths={paths} picked={[...selection].map(parseKey)} selected={selHints} onSelect={pickHints} onChange={setHints}
                middle={{ horizontal: (ascender + descender) / 2, vertical: layer.width / 2 }} disabled={editingBackground || !!layer.glyphLocked}
                version={version} open={hintsOpen} onNoAutohint={setNoAutohint} onAutohint={autohint} onFontChanged={(info) => (onStructureChanged ?? onCommitted)(info.status)} onError={onError} />
              <p className="k-caption muted hints-note">{t("Manual hints replace the automatic ones for this glyph. A width of 0 makes a ghost hint.")}</p>
            </div>
          )}
        </div>
        )}
        <PixelPreviewPanel glyph={glyph} unicode={layer.unicode} master={master} version={version} active={active} />
        </details>
        </aside>
      )}
      </div>
      {showPreview && (
        <PreviewDock current={glyph} text={previewText ?? defaultPreviewText(glyph)} masterId={master} version={version * 100000 + layerRev}
          onTextChange={onPreviewText} onOpenGlyph={onOpenGlyph} onOpenWindow={onOpenPreviewWindow} onClose={onTogglePreview} />
      )}
      {picking && <ComponentPicker names={glyphs.map((g) => g.name)} exclude={glyph} offerAllMasters={masterCount > 1 && !editingBackground} onPick={addComponent} onCancel={() => setPicking(false)} />}
      {replacing !== null && <ComponentPicker names={glyphs.map((g) => g.name)} exclude={glyph} onCancel={() => setReplacing(null)} onPick={(base) => {
        const next = comps.map((c, j) => (j === replacing ? { ...c, base, svg: "" } : c));
        setReplacing(null);
        commit(paths, next);
      }} />}
      {users && onOpenGlyph && <ComponentPicker title={t("Glyphs Using “{name}”", { name: glyph })} names={users.map((u) => u.name)} exclude={glyph}
        onPick={(name) => { setUsers(null); onOpenGlyph(name); }} onCancel={() => setUsers(null)} />}
      {partPick && (() => {
        const prefix = partPick.kind === "corner" ? "_corner" : partPick.kind === "cap" ? "_cap" : "_segment";
        const names = glyphs.map((g) => g.name).filter((n) => n.startsWith(prefix));
        return <ComponentPicker names={names} exclude={glyph} onCancel={() => setPartPick(null)} onPick={(name) => {
          const pick = partPick;
          setPartPick(null);
          strokeCall(() => backend.addPathPart(glyph, masterId, { kind: pick.kind, glyph: name, path: pick.path, node: pick.node, crossing: pick.crossing }));
        }} />;
      })()}
      {painting && layer?.paint && (
        <PaintDialog glyph={glyph} paint={layer.paint} stroke={layer.stroke ?? null} palette={layer.palette ?? []} width={layer.width}
          height={layer.metrics.capHeight}
          masters={layerList.filter((l) => l.kind === "master").map((l) => ({ id: l.masterId, name: l.masterName }))}
          onLoadMaster={(mid) => backend.masterColorPaint(glyph, masterId, mid)}
          onCancel={() => setPainting(false)} onSave={savePaint} />
      )}
      {compFromSel && (
        <div className="scrim" role="presentation">
          <form className="dialog component-from-selection" role="dialog" aria-modal="true" aria-labelledby="cfs-title"
            onSubmit={(e) => {
              e.preventDefault();
              const name = compFromSel.name.trim();
              setCompFromSel({ ...compFromSel, busy: true, error: null });
              chain.current = chain.current.then(async () => {
                try {
                  const l = await backend.componentFromSelection(glyph, masterId, currentSelection(), name);
                  accept(l);
                  setSelection(new Set());
                  setCompSel(new Set());
                  setCompFromSel(null);
                  onStructureChanged?.(l.status);
                } catch (err) {
                  setCompFromSel((c) => c && { ...c, busy: false, error: translateMessage(errorMessage(err)) });
                }
              });
            }}>
            <header className="dialog-header">
              <h2 id="cfs-title" className="k-subtitle">{t("Component from Selection")} · <bdi>{glyph}</bdi></h2>
              <button type="button" className="icon-btn" aria-label={t("Close")} onClick={() => setCompFromSel(null)}><CloseIcon /></button>
            </header>
            <div className="dialog-body">
              <p className="k-caption muted">{t("The selected paths and components become a new glyph, and a component of it takes their place in every master. Start the name with _ to keep the new glyph out of exported fonts.")}</p>
              <label className="field">
                <span className="k-label">{t("New glyph name")}</span>
                <input className="text-input" autoFocus value={compFromSel.name} aria-invalid={!!compFromSel.error}
                  onChange={(e) => setCompFromSel({ ...compFromSel, name: e.target.value, error: null })} />
              </label>
              {compFromSel.error && <p className="k-caption field-error" role="alert">{compFromSel.error}</p>}
            </div>
            <footer className="dialog-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setCompFromSel(null)}>{t("Cancel")}</button>
              <button type="submit" className="btn btn-primary" disabled={compFromSel.busy || !compFromSel.name.trim()}>{t("Create")}</button>
            </footer>
          </form>
        </div>
      )}
      {smartDialog && <SmartDialog glyph={glyph} mode={smartDialog} onCancel={() => setSmartDialog(null)} onSave={saveSmartDialog} />}
      {layerDialog && <LayerDialog glyph={glyph} axes={layerDialog.axes} mode={layerDialog.mode} onCancel={() => setLayerDialog(null)} onSave={saveLayerDialog} />}
    </div>
  );
}

/** A smart component's value for one property: a checkbox for an on/off (0–1)
 * property, otherwise a number, which may pass the ends, and a slider between them. */
function SmartProperty({ axis, value, onCommit, onInvalid }: { axis: SmartAxis; value: number; onCommit: (v: number) => void; onInvalid: (message: string) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  // A new value from the font ends the drag, during render rather than in an effect.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDrag(null);
  }
  if (axis.min === 0 && axis.max === 1) {
    return (
      <label className="check-row smart-check">
        <input type="checkbox" checked={value >= 0.5} onChange={(e) => onCommit(e.target.checked ? 1 : 0)} />
        <span className="k-caption">{axis.name}</span>
      </label>
    );
  }
  const release = () => {
    if (drag !== null && drag !== value) onCommit(drag);
  };
  return (
    <div className="smart-property">
      <MetricField decimals onInvalid={onInvalid} label={axis.name} value={drag ?? value} onCommit={onCommit} />
      <input type="range" aria-label={axis.name} min={axis.min} max={axis.max} step={(axis.max - axis.min) / 100} value={drag ?? value}
        onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={release} onKeyUp={release} onBlur={release} />
    </div>
  );
}

/** The selected guide's name, editable in place; empty clears it. */
function GuideNameField({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const commit = (raw: string) => {
    const s = raw.trim();
    if (s !== name) onRename(s);
    else setText(name);
  };
  return (
    <label className="info-field">
      <span className="k-caption muted">{t("Name")}</span>
      <input
        className="metric-input anchor-name-input"
        value={text}
        aria-label={t("Guide name")}
        placeholder={t("Unnamed")}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(name); (e.target as HTMLInputElement).value = name; (e.target as HTMLInputElement).blur(); }
        }}
      />
    </label>
  );
}

/** SMO-44 · "5 nodes · 2 paths" (and handles when only handles are selected). */
function countLabel(c: { nodes: number; handles: number; paths: number }): string {
  const parts: string[] = [];
  if (c.nodes) parts.push(tn(c.nodes, "{n} node", "{n} nodes"));
  if (c.handles && !c.nodes) parts.push(tn(c.handles, "{n} handle", "{n} handles"));
  if (c.paths) parts.push(tn(c.paths, "{n} path", "{n} paths"));
  return parts.join(" · ");
}

function selectionLabel(points: number, components: number, anchors: number): string {
  const parts: string[] = [];
  if (points) parts.push(tn(points, "{n} point", "{n} points"));
  if (components) parts.push(tn(components, "{n} component", "{n} components"));
  if (anchors) parts.push(tn(anchors, "{n} anchor", "{n} anchors"));
  if (parts.length > 1) return t("Selected: {list}", { list: parts.join(" · ") });
  if (points) return tn(points, "{n} point selected", "{n} points selected");
  if (components) return tn(components, "{n} component selected", "{n} components selected");
  if (anchors) return tn(anchors, "{n} anchor selected", "{n} anchors selected");
  return t("No selection");
}

/** A contextual anchor's context, such as "f *": where marks attach to it instead. */
function AnchorContextField({ name, context, onCommit }: { name: string; context: string; onCommit: (c: string) => void }) {
  const [text, setText] = useState(context);
  useEffect(() => setText(context), [context]);
  return (
    <label className="info-field anchor-context" title={t("Where marks attach to {name} instead of {plain}: glyph names around *, which stands for this glyph, such as “f *”. Separate several contexts with ;", { name, plain: name.slice(1) })}>
      <span className="k-caption muted">{t("Context")}</span>
      <input className="metric-input anchor-context-input" value={text} placeholder="f *" aria-label={t("Context of {name}", { name })}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (text.trim() !== context) onCommit(text); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(context); (e.target as HTMLInputElement).blur(); }
        }} />
    </label>
  );
}

/** The selected anchor's name, editable in place. */
function AnchorNameField({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const commit = (raw: string) => {
    const s = raw.trim();
    if (s && s !== name) onRename(s);
    else setText(name);
  };
  return (
    <label className="info-field">
      <span className="k-caption muted">{t("Anchor")}</span>
      <input
        className="metric-input anchor-name-input"
        value={text}
        aria-label={t("Anchor name")}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(name); (e.target as HTMLInputElement).value = name; (e.target as HTMLInputElement).blur(); }
        }}
      />
    </label>
  );
}

/** Where a node is at time `t` on its interpolation curve (mirrors Rust `HoiKind::at`). */
function hoiAt(kind: HoiKind | null, p0: [number, number], p1: [number, number], t: number): [number, number] {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  if (!kind) return [lerp(p0[0], p1[0]), lerp(p0[1], p1[1])];
  const m = 1 - t;
  if (kind.type === "through") {
    const c = [2 * kind.x - (p0[0] + p1[0]) / 2, 2 * kind.y - (p0[1] + p1[1]) / 2];
    return [m * m * p0[0] + 2 * m * t * c[0] + t * t * p1[0], m * m * p0[1] + 2 * m * t * c[1] + t * t * p1[1]];
  }
  if (kind.type === "handles") {
    const f = (a: number, b: number, c: number, d: number) => m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d;
    return [f(p0[0], kind.a[0], kind.b[0], p1[0]), f(p0[1], kind.a[1], kind.b[1], p1[1])];
  }
  const [cx, cy] = kind.center;
  const r0 = Math.hypot(p0[0] - cx, p0[1] - cy), r1 = Math.hypot(p1[0] - cx, p1[1] - cy);
  if (r0 < 1e-9 || r1 < 1e-9) return [lerp(p0[0], p1[0]), lerp(p0[1], p1[1])];
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx), a1 = Math.atan2(p1[1] - cy, p1[0] - cx);
  const tau = Math.PI * 2;
  let d = (((a1 - a0) % tau) + tau) % tau;
  if (kind.turn === "clockwise" || ((kind.turn ?? "auto") === "auto" && d > Math.PI)) d -= tau;
  const a = a0 + d * t, r = lerp(r0, r1);
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function hint(tool: Tool, lasso = false): string {
  switch (tool) {
    case "select": return lasso
      ? t("Draw around nodes to select them · Shift adds, Ctrl removes · Alt+drag for a rectangle · drag to move · Shift+V switches")
      : t("Click or drag to select · Shift adds, Ctrl removes · Alt+drag for a lasso · drag to move · arrows nudge (Shift ×10) · Enter smooth/corner · Delete removes");
    case "pen": return t("Click for corners, drag for curves · click the first point to close · Esc ends the path");
    case "pencil": return t("Draw freehand to make a path · end near the start to close it · Esc cancels");
    case "rect": return t("Drag to draw a rectangle · Shift for a square");
    case "pixel": return t("Click a grid cell to add or remove a pixel · drag to paint");
    case "annotate": return t("Pick a mark in the palette and click to place it · select to move or delete");
    case "hoi": return t("Drag a node's midpoint knob to curve its way to the next master · click a node to choose the curve type");
    case "tt": return t("Click a node, Shift+click more, then press A, S, F, G or E · click a hint to select it · Delete removes it");
    case "ellipse": return t("Drag to draw an ellipse · Shift for a circle");
    case "knife": return t("Drag a line across the outline to cut paths · Esc cancels");
    case "measure": return t("Drag a line across the outline to measure distances and angles · Esc clears");
    case "hand": return t("Drag to pan · Ctrl+wheel zooms");
    case "rotate": return t("Click to set the centre · drag to rotate the selection · Shift turns in 15° steps");
    case "scale": return t("Click to set the centre · drag to scale the selection · Shift keeps proportions");
    case "zoom": return t("Click to zoom in · Alt+click zooms out · drag a rectangle to fill the view with it");
  }
}

/** The mark behind a node on a metric line (diamond), in an alignment zone (ring) or
 *  just outside one (warning triangle): shapes as well as colours tell them apart. */
function ZoneHighlight({ mark, at, scale }: { mark: Exclude<ZoneMark, null>; at: Pt; scale: number }) {
  const r = 8 * scale;
  const label = mark === "line" ? t("On a metric line") : mark === "zone" ? t("In an alignment zone") : t("Just outside an alignment zone or metric line");
  return (
    <g className={`zone-mark zone-${mark}`} pointerEvents="none">
      <title>{label}</title>
      {mark === "line" && <path d={`M${at.x} ${at.y - r}L${at.x + r} ${at.y}L${at.x} ${at.y + r}L${at.x - r} ${at.y}Z`} />}
      {mark === "zone" && <circle cx={at.x} cy={at.y} r={r} />}
      {mark === "near" && <>
        <path d={`M${at.x + r} ${at.y - r * 2.2}L${at.x + r * 2} ${at.y - r * 0.6}L${at.x} ${at.y - r * 0.6}Z`} />
        <path d={`M${at.x + r} ${at.y - r * 1.75}V${at.y - r * 1.15}`} className="zone-bang" />
      </>}
    </g>
  );
}

/** A five-pointed star around `at`: the super-smooth node marker. */
function starPath(at: Pt, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? inner : outer, a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(at.x + Math.cos(a) * r).toFixed(2)} ${(at.y + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join("L")}Z`;
}

function NodeMark({ n, at, scale, selected, first, dir, duplicate, dim }: { n: EditNode; at: Pt; scale: number; selected: boolean; first: boolean; dir?: number; duplicate?: boolean; dim?: boolean }) {
  const cls = selected ? " is-selected" : "";
  const mark = !isOn(n) ? <circle cx={at.x} cy={at.y} r={3 * scale} className={`node-off${cls}`} />
    : n.g2 ? <path d={starPath(at, 6.5 * scale, 2.9 * scale)} className={`node-smooth node-g2${cls}${first ? " is-first" : ""}`} />
    : n.smooth ? <circle cx={at.x} cy={at.y} r={4.5 * scale} className={`node-smooth${cls}${first ? " is-first" : ""}`} />
    : <rect x={at.x - 4 * scale} y={at.y - 4 * scale} width={8 * scale} height={8 * scale} className={`node-corner${cls}${first ? " is-first" : ""}`} />;
  return (
    <g opacity={dim ? 0.3 : undefined}>
      {mark}
      {dir !== undefined && (
        <path d="M0 -3.2L7 0L0 3.2Z" className="node-start-arrow"
          transform={`translate(${at.x + Math.cos(dir) * 11 * scale} ${at.y + Math.sin(dir) * 11 * scale}) rotate(${(dir * 180) / Math.PI})`} />
      )}
      {duplicate && <circle cx={at.x} cy={at.y} r={7.5 * scale} className="node-duplicate" />}
    </g>
  );
}
