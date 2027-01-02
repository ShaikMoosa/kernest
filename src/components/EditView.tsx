import { askUser } from "../lib/confirm";
import { corners, cropTo, imageBounds, resize, rotate, shownPart, toImage, transformImage } from "../lib/imageTransform";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { endNear, featureT, insertOnSegment, joinEnds, mirrorHandle, nearestT, nudgeProportional, openAt } from "../lib/pathGestures";
import { TextGlyphList } from "./TextGlyphList";
import { useSimpleMode } from "../lib/mode";
import { AddMenu, type AddGroup, type AddItem } from "./editor/AddMenu";
import { PointPanel } from "./editor/PointPanel";
import { ShapeName } from "./editor/ShapeName";
import { wholeShapes } from "../lib/pointTools";
import { LeftTabs } from "./editor/LeftTabs";
import { goesOnPath, PART_DRAG, PartsPanel } from "./editor/PartsPanel";
import { ComponentSection } from "./editor/ComponentSection";
import { EffectCards, EffectSettings, type EffectsHost } from "./editor/EffectsPanel";
import { PictureBar, PicturePanel, pictureName, type PictureActions } from "./editor/PicturePanel";
import { HandHints, TechPanel, TechSamples, type HintMode } from "./editor/TechPanel";
import { SmartStretchCards, SmartStretchPanel, SmartStretchSummary, useSmartStretch } from "./editor/SmartStretch";
import { DrawSelectionBar } from "./editor/DrawSelectionBar";
import { MasterPanes, useColumnMasters } from "./editor/MasterPanes";
import { MastersList, useHiddenMasters } from "./editor/MastersList";
import { Fold } from "./editor/Fold";
import { BetweenMasters } from "./editor/BetweenMasters";
import { MastersMatch } from "./editor/MastersMatch";
import { MastersPoints } from "./editor/MastersPoints";
import { MastersSwitch, type MastersView } from "./MastersSwitch";
import { MastersStems } from "./editor/MastersStems";
import { masterColumns } from "../lib/masterColumns";
import { ColourPanel } from "./editor/ColourPanel";
import { ColourLayers } from "./editor/ColourLayers";
import { CopyColoursDialog } from "./editor/CopyColoursDialog";
import { SelectionBar, type BarAction } from "./ui/SelectionBar";
import { boxValue, showHandle } from "../lib/smartBox";
import { switchPaint, textColoured } from "../lib/paint";
import { TEXT_COLOR } from "./ColorGlyph";
import { type MetricChanges, type FilterName, type PluginInfo, type PluginParams, backend, errorMessage, type Mismatch, type CloudMark, type Compatibility, type GlyphUse, type AlignOp, type Annotation, type HoiKind, type NodeRef, type TtHint, type TtPreview, type TtIntent, type HoiView, type GlyphPicture, type ImageData, type LayerImage, type PartView, type PathPart, type SmartHandle, type SmartAxis, type Axis, type BackgroundEdit, type DocStatus, type DrawItem, type ExtraNode, type Guide, type Hint, type ColorStroke, type LayerInfo, type LayerView, type Location, type Measurement, type MetricName, type Paint, type PaletteInfo, type PathEditOperation, type Selection, type TextItem } from "../lib/backend";
import { gridLines, xLineFor } from "../lib/displayGrid";
import { VariationPreview } from "./VariationPreview";
import { LayerDialog, type LayerDialogMode } from "./LayerDialog";
import { SmartDialog, type SmartDialogMode, type SmartSettings } from "./SmartDialog";
import { ORIGIN_LABELS, clonePaths, deleteSelection, ellipsePath, isOn, moveSelection, mulAffine, nodeKey, originPoint, parseKey, pathsToSvg, rectPath, svgBounds, type Bounds, type EditPath, penPoints } from "../lib/outline";
import { LeftRail } from "./LeftRail";
import { NARROW } from "../lib/usePanelDrawers";
import { AddIcon } from "./Icons";
import { pickImage, pickPng, pickSvgDrawing } from "../lib/desktop";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { t, tn, translateMessage } from "../lib/i18n";
import { poleName } from "../lib/poleName";
import { magneticSnap } from "../lib/snap";
import { scaleSelection, selectedBounds, selectionCounts } from "../lib/infoMeasure";
import { combineSelection, extendLasso, insidePolygon, isLassoClick, selectModeFor, type LassoPt, type SelectMode } from "../lib/lasso";
import { deltaShifts, shiftDeltas, canMake, canTriple, clearTriple, hasHint, hintsFor, indexOfHint, makeDelta, makeHints, makeTriple, MARKER_ON_NODE, pickNode, removeHint, reverseHint } from "../lib/ttHints";
import { TtPanel, type TtChoice } from "./TtPanel";
import { PaintDialog } from "./PaintDialog";
import { PixelPreviewPanel } from "./PixelPreviewPanel";
import { PreviewDock } from "./PreviewPane";
import { guideAngle, guideShows } from "../lib/guides";
import { defaultPreviewText } from "../lib/previewPane";
import { ContextMenu } from "./ContextMenu";
import type { MenuItem } from "./TitleBar";
import { BOX_PAD, padded, HANDLES, handlePoint, resizeFor, rotatePoint, turnBy } from "../lib/shapeBox";
import { PluginPalettes } from "./PluginPalettes";
import { EditToolbar, TOOLS, ViewControls, toolKey, toolStatus, type Tool, type ViewItem } from "./EditToolbar";
import { matchShortcut, parseShortcut } from "../lib/shortcuts";
import { keysFor, loadPreset, ownKeys, subscribePreset } from "../lib/preset";
import { guideSegment } from "../lib/measureLine";
import { CanvasScrollBars } from "./CanvasScrollBars";
import { boundsOf } from "../lib/scrollBars";
import { annotationExtent, annotationHandle, dragHandle, moveAnnotations, noteBox, removeAnnotations, segmentDistance } from "../lib/annotations";
import { zoomToRect, zoomView } from "../lib/editTools";
import { deleteKeepingShape, deleteSegments, wholePaths, withCopies } from "../lib/eraseNodes";
import { fitStroke } from "../lib/pencil";
import { currentTension, fitCurves, presetKey, tensionPresets, type FitAction } from "../lib/fitTension";
import { useFitRange } from "../lib/fitRange";
import { allNodeKeys, clickNode, hitSegment, invertNodeSelection, keepSelectionOnSwitch, lineToCurve, movePointsOnly, nudgeStep, panTo, pathNodeKeys, penDown, penDrag, penInHandle, segmentKeys, stepPoint, toggleSmooth, wheelPan, type Segment } from "../lib/editTools";
import { ShapeOrderDialog } from "./ShapeOrderDialog";
import { labelName } from "../lib/colorLabels";
import { getVisibleOrder, neighbourGlyph } from "../lib/visibleOrder";
import { glyphText, spacingControls, type LineGlyph } from "../lib/lineEdit";
import { MetricField } from "./MetricField";
import { linkHints } from "../lib/psHints";
import { countLabel, AnnotSub, Pt, View, Comp, GuideScope, GuideRef, SELECT_SHAPE_KEY, TOOLBAR_SPACE, SPLIT_HEAD_SPACE, storedSelectShape, ALIGN_BUTTONS, HIT, EDGE, EditCommand, clipboard, ownClip, writeClipboard, toEdit, movedByHand, fromView, middle, pixelCells, selectionLabel, hoiAt, hint } from "./editor/shared";
import { ComponentPicker } from "./editor/parts";
import { ComponentFromSelectionDialog } from "./editor/ComponentFromSelectionDialog";
import { PostScriptHintsSection } from "./editor/PostScriptHintsSection";
import { PicturesSection } from "./editor/PicturesSection";
import { DimensionsSection } from "./editor/DimensionsSection";
import { FitCurveSection } from "./editor/FitCurveSection";
import { TransformSection } from "./editor/TransformSection";
import { PartsSection } from "./editor/PartsSection";
import { StrokeSection } from "./editor/StrokeSection";
import { PenStrokeSection } from "./editor/PenStrokeSection";
import { penPathStroke, storedPenStroke, storePenStroke, withPenChange, type PenStroke } from "../lib/penStroke";
import { AnchorsSection } from "./editor/AnchorsSection";
import { SpacingSection } from "./editor/SpacingSection";
import { CombineSection } from "./editor/CombineSection";
import { AlignSection } from "./editor/AlignSection";
import { Segmented } from "./ui/Segmented";
import { CornersSection, FillSection, InAWord, LineSection } from "./editor/DrawnSections";
import { sameAs } from "../lib/drawWords";
import { PositionSection } from "./editor/PositionSection";
import { PixelGlyphDialog } from "./editor/PixelGlyphDialog";
import { CurvesBar } from "./editor/CurvesBar";
import { AnnotateBar } from "./editor/AnnotateBar";
import { EditorCanvas } from "./editor/EditorCanvas";
import { ShapesPanel } from "./editor/ShapesPanel";
import { LayersPanel } from "./editor/LayersPanel";
import { hintRow } from "../lib/ttHintNames";

/** Height of a small window's panel buttons over the canvas, and of the masters' headings under them. */
const NARROW_HEAD_SPACE = 56;
const NARROW_SPLIT_HEAD_SPACE = 122;
/** Below the drawing in Masters' cards: the tool bar, then the card's foot. */
const SPLIT_FOOT_SPACE = 140;
const pickedPoint = (key: string) => { const [pi, ni] = parseKey(key); return { pi, ni }; };
export type { EditCommand } from "./editor/shared";
export const sendEditCommand = (name: EditCommand) => window.dispatchEvent(new CustomEvent("kernest:edit", { detail: name }));

interface Props {
  /** Masters › Edit: the masters in columns, and the way to their settings. */
  sideBySide?: { onSettings: () => void; onStyles: () => void; onStyleSaved: (name: string, already: boolean) => void; onView: (view: MastersView) => void };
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
  onToggleView?: (view: "nodes" | "metrics" | "anchors" | "guides" | "background" | "zones" | "backgroundNodes" | "snapBackground" | "fill") => void;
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
  /** Every Show switch the app keeps, for the View popover. */
  viewItems?: ViewItem[];
  onFullScreen?: () => void;
  onFilter?: (name: FilterName) => void;
  /** Filters in the right panel instead of a dialog. */
  effects?: EffectsHost;
  onImportSvg?: () => void;
  /** The pane's text, kept by the app per glyph tab. */
  previewText?: string;
  onPreviewText?: (text: string) => void;
  onOpenPreviewWindow?: () => void;
  onOpenGlyph?: (name: string) => void;
  /** Opens the keyboard shortcuts. */
  onHelp?: () => void;
  /** Opens Add glyphs, from the Glyphs tab's foot. */
  onAddGlyphs?: () => void;
  /** The rest of the line of text, placed around this glyph (SMO-463). */
  around?: LineGlyph[];
  /** A double-click on another glyph of the line. */
  onPickAround?: (at: { line: number; index: number }) => void;
  /** T, or Esc with nothing to cancel: back to typing. */
  onTextMode?: () => void;
  /** Esc only clears; it doesn't leave for the text view. */
  keepOnEscape?: boolean;
  /** Glyphs › Guide: only what its drawing shows: no Add, no side handles, the letter's own heights. */
  sparse?: boolean;
  /** The canvas position to open at, and where it is now. */
  startView?: View;
  startTool?: Tool;
  /** A tool asked for from outside (the Board's tool bar). */
  toolRequest?: Tool;
  /** A point to pick once its master is on the canvas. */
  pointRequest?: { master: string; path: number; node: number };
  onPointTaken?: () => void;
  onToolTaken?: () => void;
  onView?: (view: View) => void;
}

const NONE_HIDDEN: ReadonlySet<string> = new Set();

export function EditView({ toolRequest, onToolTaken, pointRequest, onPointTaken, masterCount, glyph, masterId, version, active, glyphs, onCommitted, onStructureChanged, onDrawn, handleSize = "medium", onError, onWarning, showMetrics = true, showAnchors = true, showNodes = true, showGuides = true, showZones = true, snapDistance = 6, showBackground = true, showImage = true, showAnnotations = true, showBoundingBox = false, showCompatibility = false, showInflections = false, showExtraNodes = false, showMarkCloud = true, showAllMasters = false, keepSelectionSync = true, showSidebar = true, showHints = true, showInfo = true, fillPreview = true, showBackgroundNodes = false, snapToBackground = true, onAssignBackground, onClearBackgrounds, onToggleSidebar, onToggleView, masterKey, onPickLayer, reporters = [], palettes = [], pluginTools = [], onPluginRun, showPreview = false, onTogglePreview, previewText, onPreviewText, onOpenPreviewWindow, onOpenGlyph, glyphSection, onAligned, onHelp, onAddGlyphs, around = [], onPickAround, onTextMode, keepOnEscape, sparse, startView, startTool, onView, viewItems, onFilter, onImportSvg, effects, sideBySide, onFullScreen }: Props) {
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
  const [effectPreview, setEffectPreview] = useState<string | null>(null);
  const trying = active ? effects?.current ?? null : null;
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
  /** Where the colour panel puts what its drawing leaves out. */
  const [colourExtras, setColourExtras] = useState<HTMLDivElement | null>(null);
  const [colourRenaming, setColourRenaming] = useState<string | null>(null);
  const [colourMenu, setColourMenu] = useState<{ x: number; y: number } | null>(null);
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

  // Colour layers hidden from the canvas, by key. It changes only what is shown.
  const [hiddenByGlyph, setHiddenByGlyph] = useState<Record<string, ReadonlySet<string>>>({});
  const hiddenColours = hiddenByGlyph[glyph];
  /** The point of a whole shape its X and Y give: bottom left, as drawn. */
  const [xyOrigin, setXyOrigin] = useState(6);
  /** The Effects line opened to its cards. */
  const [effectsOpen, setEffectsOpen] = useState(false);
  /** The shape being renamed in the panel's title. */
  const [renaming, setRenaming] = useState<number | null>(null);
  const [copyingColours, setCopyingColours] = useState(false);
  /** Runs a change to the colour layers, then shows the result. */
  const colourCall = useCallback(async (call: () => Promise<{ key: string; status: DocStatus }>, pick = false) => {
    try {
      const r = await call();
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      if (pick) onPickLayer?.(r.key);
      backend.glyphLayer(glyph, masterId).then(setLayer, onError);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, onCommitted, onPickLayer, onError]);

  /** Masters › "Do the masters match?": repairs a glyph, which may not be this one. */
  const fixMasters = useCallback(async (name: string, kind: Mismatch["kind"]) => {
    const r = kind === "kink" ? await backend.lineUpHandles(name) : await backend.fixInterpolation(name);
    await onStructureChanged?.(r.status);
  }, [onStructureChanged]);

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
        ? await backend.setMasterPaint(glyph, masterId, master, paint)
        : await backend.setColorPaint(glyph, masterId, paint);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      backend.glyphLayer(glyph, masterId).then(setLayer, onError);
    } catch (e) {
      onError(e);
    }
  }, [glyph, masterId, master, layer, onCommitted, onError]);
  // Counts this tab's own edits, so the preview pane redraws after each one.
  const [layerRev, setLayerRev] = useState(0);
  useEffect(() => setLayerRev((r) => r + 1), [layer]);
  const [paths, setPaths] = useState<EditPath[]>([]);
  const [comps, setComps] = useState<Comp[]>([]);
  const [anchors, setAnchors] = useState<LayerView["anchors"]>([]);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [backgroundRow, setBackgroundRow] = useState(false);
  /** The one-colour version's shapes, listed while a colour layer is drawn. */
  const [masterPaths, setMasterPaths] = useState<EditPath[] | null>(null);
  /** A shape picked in that list, selected once its layer is back. */
  const pickAfterLoad = useRef<number | null>(null);
  const drawingColour = currentLayer?.kind === "color";
  useEffect(() => {
    if (!drawingColour) return;
    let live = true;
    backend.glyphLayer(glyph, master).then((l) => { if (live) setMasterPaths(l.paths); }, onError);
    return () => { live = false; };
  }, [drawingColour, glyph, master, version, onError]);
  useEffect(() => {
    const i = pickAfterLoad.current;
    if (i === null || layer?.masterId !== master || !paths[i]) return;
    pickAfterLoad.current = null;
    setSelection(pathNodeKeys(paths, i));
    setCompSel(new Set());
  }, [layer, paths, master]);
  const [compSel, setCompSel] = useState<Set<number>>(new Set());
  const [anchorSel, setAnchorSel] = useState<Set<string>>(new Set());
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; wx: number; wy: number; node: [number, number] | null; path: number | null; comp: number | null; extra: ExtraNode | null } | null>(null);
  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);
  // Focus dims every path but this one, so a single contour can be worked on in peace.
  const [focusPath, setFocusPath] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>(startTool ?? "select");
  /** A tool plug-in that takes the canvas clicks instead of `tool`. */
  const [pluginTool, setPluginTool] = useState<string | null>(null);
  useEffect(() => {
    if (!toolRequest) return;
    setPluginTool(null);
    setTool(toolRequest);
    onToolTaken?.();
  }, [toolRequest, onToolTaken]);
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
  const [adding, setAdding] = useState(false);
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
  const [traceDetail, setTraceDetail] = useState(60);
  const [imageOpen, setImageOpen] = useState(true);
  const [backgroundOpen, setBackgroundOpen] = useState(true);
  const imgHandle = useRef<{ kind: "scale" | "rotate" | "crop"; corner: number } | null>(null);
  useEffect(() => { setImgSel(false); setImgEdit(null); setImgCropping(false); }, [glyph, masterId]);
  // Faint control letters beside a glyph that is alone in its line, to judge spacing.
  const [neighboursOn, setNeighboursOn] = useState(() => { try { return localStorage.getItem("kernest.neighbours") === "1"; } catch { return false; } });
  const toggleNeighbours = () => setNeighboursOn((on) => { try { localStorage.setItem("kernest.neighbours", on ? "0" : "1"); } catch { /* not kept */ } return !on; });
  const [ascenderLine, setAscenderLine] = useState(() => { try { return localStorage.getItem("kernest.ascenderLine") === "1"; } catch { return false; } });
  const toggleAscenderLine = () => setAscenderLine((on) => { try { localStorage.setItem("kernest.ascenderLine", on ? "0" : "1"); } catch { /* not kept */ } return !on; });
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
  const [techOpen, setTechOpen] = useState(false);
  /** The Small sizes panel's "More", and the text its sizes show (null: this glyph). */
  const [techMore, setTechMore] = useState(false);
  const [sampleText, setSampleText] = useState<string | null>(null);
  /** The Small sizes view: opened from the panel, or by taking the hint tool. */
  const tech = !trying && (techOpen || tool === "tt");
  const ttPpem = /^\d{1,3}$/.test(ttPpemText.trim()) && Number(ttPpemText) >= 1 && Number(ttPpemText) <= 255 ? Number(ttPpemText) : 0;
  const [ttPreview, setTtPreview] = useState<TtPreview | null>(null);
  const [ttPreviewError, setTtPreviewError] = useState<string | null>(null);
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
  useSyncExternalStore(subscribePreset, ownKeys);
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
  const [addingLayer, setAddingLayer] = useState(false);
  const addLayerButton = useRef<HTMLButtonElement>(null);
  const [hintsOpen, setHintsOpen] = useState(false);
  // The manual hints picked on the canvas or in the Hints panel.
  const [selHints, setSelHints] = useState<number[]>([]);
  useEffect(() => setSelHints([]), [glyph, masterId]);
  useEffect(() => { if (selection.size) setSelHints((s) => (s.length ? [] : s)); }, [selection]);
  const [strokeOpen, setStrokeOpen] = useState(true);
  const [penStroke, setPenStroke] = useState(storedPenStroke);
  // Also in a ref: a click on the canvas reads it in the same event that commits a field.
  const penStrokeNow = useRef(penStroke);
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
  const drag = useRef<null | { mode: string; startScreen: Pt; startWorld: Pt; base: EditPath[]; baseComps: Comp[]; baseAnchors: LayerView["anchors"]; moved: boolean; anchor?: string; selMode?: SelectMode; lasso?: LassoPt[]; pick?: Set<string>; stroke?: Pt[]; pi?: number; ni?: number; startView?: View; lastPaths?: EditPath[]; lastComps?: Comp[]; lastAnchors?: LayerView["anchors"]; scope?: GuideScope; gi?: number; angle?: number; baseLocal?: Guide[]; baseGlobal?: Guide[]; lastGuide?: Guide; lastIn?: Pt; lastWorld?: Pt; turn?: boolean }>(null);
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
  // ---------- Stretching parts (SMO-538) ----------
  // Kept as a glyph name, so another glyph never opens in this view.
  const [stretchingGlyph, setStretchingGlyph] = useState<string | null>(null);
  const stretching = !trying && stretchingGlyph === glyph;
  const stretch = useSmartStretch(stretching, glyph, master, version * 100000 + layerRev, onError);
  const openStretch = () => {
    effects?.onCancel();
    setSelection(new Set());
    setCompSel(new Set());
    setAnchorSel(new Set());
    setStretchingGlyph(glyph);
  };
  const setAxes = async (axes: SmartAxis[], renames?: Record<string, string>) => {
    try {
      const s = await backend.setSmartAxes(glyph, axes, renames);
      onCommitted(s);
      setLayersVersion((n) => n + 1);
      backend.glyphLayer(glyph, masterId).then((l) => { setLayer(l); setPaths(l.paths); setComps(fromView(l.components)); }, onError);
    } catch (e) {
      onError(e);
    }
  };
  const addProperty = () => {
    const axes = stretch.view?.axes ?? [];
    const taken = new Set(axes.map((a) => a.name));
    let name = [t("Height"), t("Width")].find((n) => !taken.has(n));
    for (let i = axes.length + 1; !name; i++) if (!taken.has(t("Property {n}", { n: i }))) name = t("Property {n}", { n: i });
    void setAxes([...axes, { name, min: 0, max: 100 }]);
  };
  const drawEnd = async (values: Record<string, number>) => {
    try {
      const r = await backend.addSmartPole(glyph, master, values);
      onCommitted(r.status);
      setLayersVersion((n) => n + 1);
      setStretchingGlyph(null);
      onPickLayer?.(r.key);
    } catch (e) {
      onError(e);
    }
  };

  const [users, setUsers] = useState<GlyphUse[] | null>(null);
  const [usersOf, setUsersOf] = useState(glyph);
  const showUsers = (name = glyph) => {
    backend.glyphsUsing(name).then((list) => {
      if (list.length) { setUsersOf(name); setUsers(list); }
      else onWarning?.(t("No glyph uses “{name}” as a component.", { name }));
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
  // A point asked for from Compare, once its own master is the one loaded.
  useEffect(() => {
    const loaded = loadedLayer.current;
    if (!pointRequest || !layer || loaded?.glyph !== glyph || loaded.key !== pointRequest.master) return;
    setSelection(new Set([nodeKey(pointRequest.path, pointRequest.node)]));
    onPointTaken?.();
  }, [pointRequest, onPointTaken, layer, glyph]);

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
  /** Masters › Move together, while its switch is on screen. */
  // "Changes go to": All masters unless This master was picked (kept under the
  // name Masters side by side saved it with).
  const [everyMaster, setEveryMaster] = useState(() => localStorage.getItem("kernest.movePointsTogether") !== "0");
  const togetherRef = useRef(everyMaster);
  togetherRef.current = everyMaster;
  const setTogether = useCallback((on: boolean) => {
    setEveryMaster(on);
    localStorage.setItem("kernest.movePointsTogether", on ? "1" : "0");
  }, []);
  /** `moved`: points were moved, or a part was moved, resized or turned, which
   *  "All masters" repeats in the other masters. Reshaping changes this master alone. */
  const commit = useCallback((next: EditPath[], nextComps?: Comp[], width?: number, moved = false) => {
    chain.current = chain.current.then(async () => {
      const l = latest.current.layer;
      if (!l) return;
      const bg = latest.current.editingBackground;
      const cs = (nextComps ?? latest.current.comps).map(toEdit);
      try {
        accept(bg
          ? await backend.updateBackground(glyph, masterId, next, cs, l.background?.anchors ?? [])
          : await backend.updateLayer(glyph, masterId, width ?? l.width, next, cs, moved && togetherRef.current));
        if (!bg && (cs.length > 0 || next.some(path => path.nodes.length > 0))) onDrawn?.();
      } catch (e) {
        setPaths(bg ? l.background?.paths ?? [] : l.paths);
        setComps(fromView(bg ? l.background?.components ?? [] : l.components));
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError, onDrawn]);

  /** Masters › places one point of one master; only that master changes. */
  const moveMasterPoint = useCallback((id: string, path: number, node: number, x: number, y: number) => {
    chain.current = chain.current.then(async () => {
      try {
        const l = await backend.glyphLayer(glyph, id);
        const from = l.paths[path]?.nodes[node];
        if (!from) return;
        await backend.updateLayer(glyph, id, l.width, moveSelection(l.paths, new Set([nodeKey(path, node)]), x - from.x, y - from.y));
        accept(await backend.glyphLayer(glyph, masterId));
      } catch (e) {
        onError(e);
      }
    });
  }, [glyph, masterId, accept, onError]);

  /** Masters › "Stem and width": one master's advance width. */
  const setMasterWidth = useCallback((id: string, width: number) => {
    const done = chain.current.then(async () => {
      await backend.setMetric(glyph, id, "width", width);
      accept(await backend.glyphLayer(glyph, masterId));
    });
    chain.current = done.catch(onError);
    return done;
  }, [glyph, masterId, accept, onError]);

  /** Masters › "Stem and width": one master's upright stems, as one undo step. */
  const setMasterStem = useCallback((id: string, width: number) => {
    const done = chain.current.then(async () => {
      await backend.setMasterStem(glyph, id, width);
      accept(await backend.glyphLayer(glyph, masterId));
    });
    chain.current = done.catch(onError);
    return done;
  }, [glyph, masterId, accept, onError]);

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

  /** The pen holds its path by place in the list: reordering shapes ends it. */
  const endPenPath = useCallback(() => { pen.current = { path: null, pendingOut: null }; }, []);

  // Master Compatibility (SMO-494): edits to any layer of the glyph, then the layer
  // being edited is read again.
  const swapShapes = useCallback((key: string, a: number, b: number) => strokeCall(async () => {
    endPenPath();
    const found = compat?.layers.find((l) => l.key === key);
    const count = (found?.paths.length ?? 0) + (found?.components.length ?? 0);
    const order = Array.from({ length: count }, (_, i) => (i === a ? b : i === b ? a : i));
    await backend.reorderShapes(glyph, key, order, false);
    return backend.glyphLayer(glyph, masterId);
  }), [compat, glyph, masterId, strokeCall, endPenPath]);
  const setStartNode = useCallback((key: string, path: number, node: number) => strokeCall(async () => {
    await backend.pathEdit(glyph, key, "make-node-first", { nodes: [[path, node]] });
    return backend.glyphLayer(glyph, masterId);
  }), [glyph, masterId, strokeCall]);

  const reorderLayer = useCallback((key: string, order: number[]) => new Promise<void>((done) => {
    strokeCall(async () => {
      try {
        endPenPath();
        await backend.reorderShapes(glyph, key, order, false);
        return await backend.glyphLayer(glyph, masterId);
      } finally {
        // After the layer is taken in, so the window reads the new order.
        setTimeout(done);
      }
    });
  }), [glyph, masterId, strokeCall, endPenPath]);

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
    if ((tool !== "tt" && !tech) || !ttPpem || !layer) {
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
  }, [tool, tech, ttPpem, ttIntent, glyph, masterId, layer]);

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
        const next = await backend.alignSelection(glyph, masterId, sel, op, to, tf.origin, togetherRef.current);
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
  const columnMasters = useColumnMasters(!!sideBySide, version);
  // A layer that isn't a master, such as a colour layer, takes its own master's column.
  const otherLayer = currentLayer && currentLayer.kind !== "master" ? currentLayer : undefined;
  const [hiddenMasters, showMaster] = useHiddenMasters();
  const columns = masterColumns(columnMasters, columnMasters.findIndex((m) => m.id === (otherLayer?.masterId ?? masterId)), hiddenMasters);
  // Side by side stays with one column left, so its panels don't go with the others.
  const split = !!sideBySide && columnMasters.length > 1;
  /** Where a style's eye last sent the strip below. */
  const [styleAt, setStyleAt] = useState<Location>();
  const cols = split ? columns.shown.length : 1;
  const col = split ? columns.col : 0;
  /** The columns as `fit`, the zoom commands and the wheel read them. */
  const splitAt = useRef({ cols: 1, col: 0, split: false });
  /** The part of the canvas being drawn in: all of it, or the edited master's column. */
  const drawingArea = useCallback(() => {
    const m = measured.current;
    if (!m) return null;
    const w = m.w / splitAt.current.cols;
    const x = splitAt.current.col * w;
    return { x, w, h: m.h, cx: x + w / 2 };
  }, []);
  const fit = useCallback(() => {
    const l = latest.current.layer;
    const m = measured.current;
    if (!l || !m) return;
    const { ascender, descender } = l.metrics;
    // Fit above the floating tool bar, so the descender isn't behind it.
    // Side by side, the masters' headings and the status line are at the top: fit below them.
    // A small window's panel buttons sit at the top: fit below them too.
    const narrow = window.matchMedia(NARROW).matches, sideBySide = splitAt.current.split;
    const below = sideBySide ? NARROW_SPLIT_HEAD_SPACE : NARROW_HEAD_SPACE;
    const top = narrow ? below : sideBySide ? SPLIT_HEAD_SPACE : 0;
    // Marks above the ascender (or below the descender) are fitted too.
    const ink = svgBounds(pathsToSvg(l.paths) + l.componentSvg);
    const high = Math.max(ascender, ink?.maxY ?? ascender), low = Math.min(descender, ink?.minY ?? descender);
    // A mark up there also needs room over it for the bar of a picked part.
    const head = top + (high > ascender ? 60 : 0);
    const free = Math.max(m.h - (sideBySide ? SPLIT_FOOT_SPACE : TOOLBAR_SPACE) - head, 100);
    const h = (high - low) * 1.15;
    const w = Math.max(l.width, 200) * 1.6;
    // Side by side, the glyph fits and centres in the column being edited.
    const colW = m.w / splitAt.current.cols;
    const s = Math.min(free / h, colW / w);
    autoView.current = { s, ox: splitAt.current.col * colW + colW / 2 - (l.width * s) / 2, oy: head + free / 2 + ((high + low) / 2) * s };
    setView(autoView.current);
  }, []);

  useEffect(() => {
    const was = splitAt.current;
    splitAt.current = { cols, col, split };
    if (!fitted.current || !measured.current) return;
    if (was.cols !== cols) fit();
    else if (was.col !== col) {
      // Another master is edited: the view moves with it to its column.
      const by = ((col - was.col) * measured.current.w) / cols;
      setView((v) => {
        const next = { ...v, ox: v.ox + by };
        if (v === autoView.current) autoView.current = next;
        return next;
      });
    }
  }, [cols, col, split, fit]);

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
      // The canvas, or a master's column over it: nothing else in here zooms.
      const over = (e.target as Element).closest(".canvas, .master-pane");
      if (!over) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const column = over.getAttribute("data-col");
      // Zooming over another master holds the same spot of the glyph still.
      const shift = column === null ? 0 : ((splitAt.current.col - Number(column)) * r.width) / splitAt.current.cols;
      // A trackpad pinch arrives as Ctrl + wheel in small steps, so it gets a stronger factor.
      const step = e.ctrlKey && Math.abs(e.deltaY) < 50 ? 1.01 : 1.0015;
      if (e.ctrlKey || e.altKey) zoomAt(Math.pow(step, -e.deltaY), e.clientX - r.left + shift, e.clientY - r.top);
      else setView((v) => wheelPan(v, e));
    };
    const around = el.parentElement;
    if (!around) return;
    around.addEventListener("wheel", onWheel, { passive: false });
    return () => around.removeEventListener("wheel", onWheel);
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

  // A tool held by a key ends when its release can't arrive: another window or
  // tab took the keyboard. Stuck, Measure or Zoom would swallow every drag.
  const releaseHeld = useCallback(() => {
    setRulerDown(false);
    setZoomDown(false);
    setSpaceDown(false);
    setAltDown(false);
    // The temporary ruler goes with its keys.
    if (tool !== "measure") { setMeasureLine(null); setMeasurement(null); }
  }, [tool]);
  useEffect(() => {
    if (!active) { releaseHeld(); return; }
    window.addEventListener("blur", releaseHeld);
    return () => window.removeEventListener("blur", releaseHeld);
  }, [active, releaseHeld]);

  /** The picked shape's box: after picking it by its fill, or with whole shapes picked. */
  const boxShown = !editingBackground && (boxFor === selection || (selection.size > 1 && !compSel.size && !anchorSel.size && wholeShapes(paths, selection)));

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (!layer) return;
    // Some overlays (screenshot hotkeys) swallow the release without taking focus,
    // so the click's own modifiers have the last word.
    const stale = (rulerDown && !(e.ctrlKey && e.altKey)) || (zoomDown && !e.ctrlKey);
    if (stale) releaseHeld();
    const clickTool: Tool = stale ? (spaceDown ? "hand" : tool) : activeTool;
    setCtxMenu(null);
    setSelHints((s) => (s.length ? [] : s));
    svgRef.current!.setPointerCapture(e.pointerId);
    const sp = local(e);
    const wp = toWorld(sp.x, sp.y);
    const base = clonePaths(paths);
    const baseComps = comps.map((c) => ({ ...c }));
    const baseAnchors = anchors.map((a) => ({ ...a }));
    if (e.button === 1 || clickTool === "hand") {
      drag.current = { mode: "pan", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, startView: view };
      return;
    }
    if (clickTool === "zoom" && e.button === 0) {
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
    if (layer.glyphLocked && clickTool !== "measure") {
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
    if (clickTool === "select") {
      setImgSel(false);
      if (!hitImage(wp)) setImgCropping(false);
    }

    if (clickTool === "measure") {
      const p = { x: Math.round(wp.x * 10) / 10, y: Math.round(wp.y * 10) / 10 };
      setMeasureLine({ p0: p, p1: p });
      setMeasurement(null);
      drag.current = { mode: "measure", startScreen: sp, startWorld: p, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (clickTool === "annotate") {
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

    if (clickTool === "tt") {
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

    if (clickTool === "hoi") {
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

    if (clickTool === "pixel") {
      const size = layer.grid?.spacing ?? 0;
      if (size < 2) {
        onWarning?.(t("The pixel tool needs a grid spacing of 2 or more (Font settings › Font tech › Drawing grid)."));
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

    if (clickTool === "knife") {
      const p = round(wp);
      setKnifeLine({ p0: p, p1: p });
      drag.current = { mode: "knife", startScreen: sp, startWorld: p, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (clickTool === "select" && !editingBackground && !layer.glyphLocked) {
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

    if (clickTool === "select") {
      const ah = hitAnchor(sp);
      const shapeBox = boxShown && !layer.glyphLocked ? selectedBounds(paths, selection) : null;
      const around = shapeBox && padded(shapeBox, BOX_PAD / view.s);
      if (shapeBox) {
        // A handle resizes; just outside a corner rotates.
        let handle = -1;
        let turn = false;
        HANDLES.forEach((_, i) => {
          const h = handlePoint(around!, i);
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
        // Dragging moves a shape that is already picked. Inside any other shape the drag
        // draws a selection rectangle, so points can be caught in a dense glyph.
        const keys = pathNodeKeys(paths, hitFill(wp)!);
        const has = [...keys].every((k) => selection.has(k));
        setGuideSel(null);
        if (has) {
          const sel = new Set(e.shiftKey ? [...selection].filter((k) => !keys.has(k)) : selection);
          setSelection(sel);
          setBoxFor(sel);
          drag.current = { mode: "move", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
        } else {
          drag.current = { mode: "marquee", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, selMode: selectModeFor(e), pick: keys };
        }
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

    if (clickTool === "rotate" || clickTool === "scale") {
      drag.current = { mode: "spin", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (clickTool === "pencil") {
      drag.current = { mode: "pencil", startScreen: sp, startWorld: wp, base, baseComps, baseAnchors, moved: false, stroke: [wp] };
      setPencilPts([sp]);
      return;
    }

    if (clickTool === "rect" || clickTool === "ellipse") {
      drag.current = { mode: "shape", startScreen: sp, startWorld: round(wp), base, baseComps, baseAnchors, moved: false };
      return;
    }

    if (clickTool === "pen") {
      // A number still being typed in the pen stroke fields counts for this click: the
      // field would otherwise commit only after it.
      const settings = penStrokeNow.current;
      const typing = document.activeElement;
      if (typing instanceof HTMLInputElement && typing.closest(".pen-stroke")) typing.blur();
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
      const before = base.length;
      const r = penDown(base, pen.current, p, (first) => {
        const fs = toScreen(first.x, first.y);
        return Math.hypot(fs.x - sp.x, fs.y - sp.y) <= HIT + 1;
      });
      pen.current = r.pen;
      // A new path takes the pen tool's stroke. Stroke is an expert control.
      const stroke = penStrokeNow.current;
      if (stroke.on && !simple && !editingBackground) {
        const drawing = base[r.pen.path ?? -1];
        if (base.length > before) base[base.length - 1].stroke = penPathStroke(stroke);
        // `base` was copied before the field above committed what was typed.
        else if (drawing?.stroke) drawing.stroke = withPenChange(drawing.stroke, settings, stroke);
      }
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
      const own = activeTool === "select" && boxShown ? selectedBounds(paths, selection) : null;
      const box = own && padded(own, BOX_PAD / view.s);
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
        // The handle stands off the shape: the corner follows the drag, not the pointer.
        const grip = handlePoint(b, d.gi);
        const to = { x: grip.x + wp.x - d.startWorld.x, y: grip.y + wp.y - d.startWorld.y };
        const r = resizeFor(b, d.gi, to, e.shiftKey, e.altKey);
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
    // A rectangle begun inside a shape clears the old selection once it is a drag, not
    // on the press, which may yet turn out to be a click.
    if (!d.moved && d.pick && d.selMode === "replace") { setSelection(new Set()); setCompSel(new Set()); setAnchorSel(new Set()); }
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
      const a = drawingArea();
      const fitted = a && zoomToRect(view, d.startScreen, sp, a.w, a.h);
      if (fitted) fitted.ox += a.x;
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
      commit(next, d.lastComps ?? latest.current.comps, undefined, d.mode === "move");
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
    } else if (d.mode === "marquee" && !d.moved && d.pick) {
      // Pressed inside a shape and let go without dragging: pick the shape.
      const add = d.selMode === "add";
      const sel = new Set(add ? [...selection, ...d.pick] : d.pick);
      if (!add) { setCompSel(new Set()); setAnchorSel(new Set()); }
      setSelection(sel);
      setBoxFor(sel);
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

  const addComponent = useCallback((base: string, allMasters = false, offset?: [number, number]) => {
    setPicking(false);
    if (allMasters) {
      chain.current = chain.current.then(async () => {
        try {
          accept(await backend.addComponentToAll(glyph, masterId, base));
          setSelection(new Set());
          onDrawn?.();
        } catch (e) {
          onError(e);
        }
      });
      return;
    }
    const { paths, comps, layer } = latest.current;
    if (!layer) return;
    // Disable Automatic Alignment (SMO-68): new components are placed by hand.
    const next = [...comps, { base, transform: [1, 0, 0, 1, offset?.[0] ?? 0, offset?.[1] ?? 0], align: !offset && !layer.disablesAutomaticAlignment, svg: "", dx: 0, dy: 0 }];
    // An empty glyph takes the width of its first component (e.g. building Á from A).
    const empty = paths.length === 0 && comps.length === 0;
    const baseWidth = glyphs.find((g) => g.name === base)?.width;
    commit(paths, next, empty && baseWidth !== undefined ? baseWidth : undefined);
    setSelection(new Set());
    setCompSel(new Set([next.length - 1]));
  }, [commit, glyphs, glyph, masterId, accept, onError, onDrawn]);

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
      const a = drawingArea();
      if (a) zoomAt(name === "zoom-in" ? 1.25 : 0.8, a.cx, a.h / 2);
      return;
    }
    if (name === "zoom-fit") return fit();
    if (name === "zoom-actual") {
      const l = latest.current.layer;
      const a = drawingArea();
      if (l && a) setView({ s: 1, ox: a.cx - l.width / 2, oy: a.h / 2 + (l.metrics.ascender + l.metrics.descender) / 2 });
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
      const a = drawingArea();
      const { paths, comps, selection, compSel } = latest.current;
      let box = selection.size ? selectedBounds(paths, selection) : null;
      for (const i of compSel) {
        const c = comps[i] && svgBounds(comps[i].svg);
        if (!c) continue;
        const moved = { minX: c.minX + comps[i].dx, minY: c.minY + comps[i].dy, maxX: c.maxX + comps[i].dx, maxY: c.maxY + comps[i].dy };
        box = box ? { minX: Math.min(box.minX, moved.minX), minY: Math.min(box.minY, moved.minY), maxX: Math.max(box.maxX, moved.maxX), maxY: Math.max(box.maxY, moved.maxY) } : moved;
      }
      if (!box) return fit();
      if (!a) return;
      const scale = Math.min(8, a.w / (Math.max(box.maxX - box.minX, 40) * 1.4), a.h / (Math.max(box.maxY - box.minY, 40) * 1.4));
      setView({ s: scale, ox: a.cx - ((box.minX + box.maxX) / 2) * scale, oy: a.h / 2 + ((box.minY + box.maxY) / 2) * scale });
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
  }, [commit, selectedContent, accept, glyph, masterId, onError, onWarning, toggleBackground, currentSelection, runPathEdit, zoomAt, fit, drawingArea, tool, pasteOutlines]);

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
      // On a section's title, the selection bar, a Masters button or a panel button
      // reached by keyboard, Enter and Space press it rather than act on the points.
      if ((e.key === "Enter" || e.key === " ") && (e.target as Element | null)?.closest?.(".ui-section-title, .ui-selection-bar, .master-pane, .master-pane-settings, .between-masters, .edit-sidebar button:not([data-by-mouse])")) return;
      // The guide's own buttons reached by keyboard take their keys too, as does a
      // dialog's; one pressed with the mouse leaves the letter's keys working.
      if (["Enter", " ", "Delete", "Backspace", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
        && (e.target as Element | null)?.closest?.(":is(.guide-list, .guide-make, .guide-side, .guide-switch) button:not([data-by-mouse]), .scrim button")) return;
      // The arrows move along the bar over the selection, not the points.
      if (e.key.startsWith("Arrow") && (e.target as Element | null)?.closest?.(".ui-selection-bar")) return;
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
      const nextKeys = parseShortcut(keysFor("next-letter", preset));
      if (!sparse && nextKeys && matchShortcut(e, nextKeys)) {
        stepGlyph.current(1, false);
        e.preventDefault();
        return;
      }
      if (!sparse && (e.key === "Home" || e.key === "End") && !e.ctrlKey && !e.altKey && !e.metaKey) {
        stepGlyph.current(e.key === "Home" ? -1 : 1, e.shiftKey);
        e.preventDefault();
        return;
      }
      const hold = parseShortcut(keysFor("hold-preview", preset));
      // Space is held with any modifier; another key only as it was recorded, so Ctrl+C
      // still copies and Shift+P is still the Pencil when Preview is on C or P.
      if (hold && e.key.toLowerCase() === hold.key && (hold.key === " " || (!e.ctrlKey && !e.altKey && e.shiftKey === hold.shift))) {
        // Space: the Hand tool and the filled letter while held; Ctrl+Space: the Zoom tool (SMO-49).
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
        else if (k === "=" || k === "+") zoomAt(1.25, drawingArea()?.cx ?? size.w / 2, size.h / 2);
        else if (k === "-") zoomAt(0.8, drawingArea()?.cx ?? size.w / 2, size.h / 2);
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
          commit(next, undefined, undefined, true);
          e.preventDefault();
        }
        return;
      }
      if (e.altKey && e.key !== "Delete" && e.key !== "Backspace") {
        const altStep = nudgeStep(e.key, { shift: e.shiftKey, ctrl: e.ctrlKey }, layer?.keyboardIncrements);
        if (altStep && selection.size) {
          const next = movePointsOnly(paths, selection, altStep[0], altStep[1]);
          setPaths(next);
          commit(next, undefined, undefined, true);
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
        commit(next, nextComps, undefined, true);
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
        else if (onTextMode && !keepOnEscape && !e.defaultPrevented && !selection.size && !compSel.size && !anchorSel.size && !measureNow.current && !drag.current && !document.querySelector("dialog[open], [role=dialog], [role=menu]")) { onTextMode(); return; }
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
      const add = parseShortcut(keysFor("add-anything", preset));
      if (!sparse && add && matchShortcut(e, add)) {
        e.preventDefault();
        setAdding(true);
        return;
      }
      const picked = TOOLS.find((x) => { const k = parseShortcut(toolKey(x.id, preset)); return !!k && matchShortcut(e, k); });
      if (picked) {
        setTool(picked.id);
        setPluginTool(null);
        pen.current = { path: null, pendingOut: null };
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === parseShortcut(keysFor("hold-preview", preset))?.key) { setSpaceDown(false); setZoomDown(false); }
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
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [active, picking, commit, fit, zoomAt, drawingArea, size, runCommand, showAnchors, ctxMenu, focusPath, moveAnchorsBy, removeAnchorsNamed, toggleBackground, deleteGuide, updateGuide, selectShape, preset, layer?.keyboardIncrements, glyph, addGuideAt, tool, onTextMode, keepOnEscape, sparse, applyFit, fitRange.min, fitRange.max]);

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
  const allLines: [string, number][] = [...(ascenderLine ? [[t("Ascender"), ascender] as [string, number]] : []), [t("Cap height"), capHeight], xLine, [t("Baseline"), 0], [t("Descender"), descender], ...namedLines.map(([name, y]): [string, number] => [name, y])];
  // A small letter is judged against the x-height, a capital against the cap height.
  const capital = !!layer.unicode && /\p{Lu}/u.test(String.fromCodePoint(parseInt(layer.unicode, 16)));
  const lines = sparse ? allLines.filter((_, i) => i !== allLines.findIndex(([name]) => name === (capital ? xLine[0] : t("Cap height")))) : allLines;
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
  // Stroke sits at the top of the panel when the whole path is picked. With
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
  const renamePath = (path: number, name: string) => { strokeCall(() => backend.setPathName(glyph, masterId, path, name)); };
  /** The shape bar's Colour: the glyph's top colour layer, adding the first one. */
  const openColour = () => {
    const top = layer.colorLayers?.at(-1);
    // The colour panel shows once no shape is selected.
    setSelection(new Set());
    if (currentLayer?.kind === "color") return;
    if (top) onPickLayer?.(top.key); else addColorLayer();
  };
  const addPart = (kind: "corner" | "cap" | "segment", path: number, node: number) => {
    const prefix = kind === "corner" ? "_corner" : kind === "cap" ? "_cap" : "_segment";
    if (glyphs.some((g) => g.name.startsWith(prefix))) setPartPick({ kind, path, node });
    else onWarning?.(t("There are no {prefix} glyphs yet. Add one (for example {prefix}.serif) and draw its open path.", { prefix }));
  };
  /** Puts a part from the Parts tab on the glyph, where it was dropped (SMO-538). */
  const placePart = (part: PartView, at?: { x: number; y: number }) => {
    if (!layer || layer.glyphLocked) return;
    const rect = svgRef.current?.getBoundingClientRect();
    const drop = at && rect ? toWorld(at.x - rect.left, at.y - rect.top) : null;
    if (!goesOnPath(part)) {
      // One that attaches by an anchor goes to its place; the rest land where dropped.
      const attaches = part.attaches.some((n) => anchors.some((a) => a.name === n));
      let offset: [number, number] | undefined;
      if (drop && !attaches && part.bounds) {
        const [minX, minY, maxX, maxY] = part.bounds;
        offset = [Math.round(drop.x - (minX + maxX) / 2), Math.round(drop.y - (minY + maxY) / 2)];
      }
      addComponent(part.name, false, offset);
      return;
    }
    // The point nearest the drop, or the one selected.
    let spot: [number, number] | null = null;
    if (drop) {
      let best = 40 / view.s;
      paths.forEach((p, pi) => p.nodes.forEach((n, ni) => {
        const far = Math.hypot(n.x - drop.x, n.y - drop.y);
        if (isOn(n) && far < best) { best = far; spot = [pi, ni]; }
      }));
    } else if (selection.size) spot = parseKey([...selection][0]);
    if (!spot) {
      onWarning?.(t("Drop it on a point of a path, or select a point first."));
      return;
    }
    const [path, node] = spot as [number, number];
    if (part.group === "brushes") {
      const stroke = paths[path].stroke ?? { width: 40, position: 0, join: "round" as const, startCap: "butt" as const, endCap: "butt" as const };
      strokeCall(() => backend.setPathStroke(glyph, masterId, path, { ...stroke, brush: part.name }));
    } else {
      const kind = part.name.startsWith("_corner") ? "corner" : part.name.startsWith("_cap") ? "cap" : "segment";
      strokeCall(() => backend.addPathPart(glyph, masterId, { kind, glyph: part.name, path, node }));
    }
  };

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
        add(cmd(t("Make Point First"), "make-node-first"));
        if (selection.size === 2) add(cmd(t("Connect Points"), "connect-nodes"));
        add(cmd(t("Reconnect Points"), "reconnect-nodes"));
        add(cmd(t("Close Open Paths"), "close-open-paths"));
        add(cmd(t("Reverse Selected Contours"), "reverse-contours"));
        add(cmd(t("Tidy up Paths"), "tidy-up"));
        rule();
        for (const kind of ["corner", "cap", "segment"] as const) {
          add({
            label: kind === "corner" ? t("Add Corner Component…") : kind === "cap" ? t("Add Cap Component…") : t("Add Segment Component…"),
            onSelect: () => addPart(kind, m.node![0], m.node![1]),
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
        add({ label: t("Add Guide Through These Points"), onSelect: () => addGuideAt(from.x, from.y, angle) });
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
    commit(paths, next, undefined, true);
  };

  // The Image and Background panels, as on the SMO-488 screen.
  const backgroundPanel = (<>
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
        <span className="k-body">{t("Show background points")}</span>
        <input type="checkbox" role="switch" className="switch" checked={showBackgroundNodes} aria-checked={showBackgroundNodes} onChange={() => onToggleView?.("backgroundNodes")} />
      </label>
      <label className="switch-row">
        <span className="k-body">{t("Snap to background")}</span>
        <input type="checkbox" role="switch" className="switch" checked={snapToBackground} aria-checked={snapToBackground} onChange={() => onToggleView?.("snapBackground")} />
      </label>
      </>}
    </section>
  </>);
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
              <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || !imageData?.dataUrl} onClick={() => { void strokeCall(() => backend.traceLayerImage(glyph, masterId, traceDetail)); }}>{t("Trace to outline")}</button>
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
    {backgroundPanel}
  </>);

  // The left panel's two halves, stacked in one layout and tabbed in the other.
  const glyphList = (<>
        {onOpenGlyph && active && (
          <TextGlyphList browse masterId={master} version={version} current={glyph} title={(name) => t("Open {glyph}", { glyph: name })} onPick={(g) => onOpenGlyph(g.name)} />
        )}
  </>);
  /** Under the layers: the placed picture, and the background's actions. */
  const shapeTree = (
        <ShapesPanel
          paths={paths}
          comps={comps}
          editingBackground={editingBackground}
          layer={layer}
          strokeCall={strokeCall}
          glyph={glyph}
          masterId={masterId}
          orderAll={orderAll}
          strokePath={strokePath}
          selection={selection}
          compSel={compSel}
          draggedShape={draggedShape}
          setSelection={setSelection}
          setCompSel={setCompSel}
          strokeTarget={strokeTarget} onRename={renamePath}
          onReorder={endPenPath}
        />
  );
  const treeIcon = (d: string) => <svg className="tree-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
  /** The tree's rows for the placed picture and the background. */
  const underLayers = (<>
      {layer.image && (
        <li className="layer-item">
          <button type="button" className={`layer-row picture-layer${imgSel ? " is-selected" : ""}`} aria-pressed={imgSel} title={layer.image.path.split(/[\\/]/).pop()}
            onClick={() => { setTool("select"); setSelection(new Set()); setCompSel(new Set()); setAnchorSel(new Set()); setGuideSel(null); setImgSel(true); }}>
            {treeIcon("M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4")}<span className="layer-name"><bdi>{pictureName(layer.image.path)}</bdi></span><span className="k-caption muted tree-note">{t("picture")}</span>
          </button>
        </li>
      )}
      <li className="layer-item">
        <button type="button" className={`layer-row${editingBackground ? " is-selected" : ""}`} aria-expanded={backgroundRow || editingBackground || imgSel} onClick={() => setBackgroundRow((o) => !o)}>
          {treeIcon("M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z")}<span className="layer-name">{t("Background")}</span>
        </button>
        {(backgroundRow || editingBackground || imgSel) && (
          <div className="tree-sub background-actions">
            <button type="button" className="btn btn-secondary btn-sm" disabled={!!layer.glyphLocked || editingBackground} onClick={() => { void runCommand("to-background"); }}>{t("Send shape")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!!layer.glyphLocked} onClick={() => { void runCommand("swap-background"); }}>{t("Swap")}</button>
            <button type="button" className="btn btn-secondary btn-sm" aria-pressed={editingBackground} onClick={() => { void runCommand("edit-background"); }}>{t("Edit")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!!layer.glyphLocked} onClick={() => { void runCommand("clear-background"); }}>{t("Clear")}</button>
          </div>
        )}
        {editingBackground && shapeTree}
      </li>
  </>);
  const layerPanels = layer && (
        <LayersPanel
          shapes={drawingColour || editingBackground ? null : shapeTree}
          orderAll={orderAll}
          setOrderAll={setOrderAll}
          colourCount={layer?.colorLayers?.length ?? 0}
          masterShapes={drawingColour && (
            <div className="shapes-panel">
              <ol className="shape-list">
                {(masterPaths ?? []).map((path, i) => (
                  <li key={i} className="shape-row">
                    <button type="button" className="shape-name k-body" onClick={() => { pickAfterLoad.current = i; onPickLayer?.(master); }}><bdi>{path.name || t("Path {n}", { n: i + 1 })}</bdi></button>
                  </li>
                ))}
              </ol>
            </div>
          )}
          colour={layer && (() => (
            <ColourLayers layer={layer} current={masterId} hidden={hiddenColours ?? NONE_HIDDEN} locked={!!layer.glyphLocked} onPick={(key) => onPickLayer?.(key)} onAdd={addColorLayer}
              shapes={drawingColour && !editingBackground ? shapeTree : null}
              renaming={colourRenaming} onRenaming={setColourRenaming}
              onRename={(key, name) => { colourCall(() => backend.renameColorLayer(glyph, key, name)); }}
              onHide={(key) => setHiddenByGlyph((all) => { const next = new Set(all[glyph]); if (!next.delete(key)) next.add(key); return { ...all, [glyph]: next }; })}
              onDrag={(key, onto) => { colourCall(() => backend.dragColorLayer(glyph, key, onto)); }} />
          ))}
          addLayerButton={addLayerButton}
          addingLayer={addingLayer}
          setAddingLayer={setAddingLayer}
          addBackup={addBackup}
          simple={simple}
          layerList={layerList}
          openLayerDialog={openLayerDialog}
          addColorLayer={addColorLayer}
          glyph={glyph}
          setSmartDialog={(v) => {
            if (typeof v !== "function" && v?.kind === "axes") openStretch();
            else setSmartDialog(v);
          }}
          layer={layer}
          master={master}
          onlyMaster={onlyMaster}
          hideBackups={hideBackups}
          masterId={masterId}
          markedLayers={markedLayers}
          seen={seen}
          setSeen={setSeen}
          draggedLayer={draggedLayer}
          onCommitted={onCommitted}
          setLayersVersion={setLayersVersion}
          onError={onError}
          setMarkedLayers={setMarkedLayers}
          onPickLayer={onPickLayer}
          setOnlyMaster={setOnlyMaster}
          setHideBackups={setHideBackups}
          currentLayer={currentLayer}
          useBackup={useBackup}
          removeCurrentLayer={removeCurrentLayer}
        >
          {underLayers}
        </LayersPanel>
  );
  /** The hint tool's controls: floating over the canvas, or inside Small sizes. */
  const ttControls = (where: "canvas" | "panel" | "more") => {
    if (!layer) return null;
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
    const card = (part?: "selected" | "rest") => (
      <TtPanel part={part} glyph={glyph} masterId={masterId} layerKey={layer} selected={sel} zones={ttLists.zones}
        stems={ttLists.stems.filter((x) => x.horizontal === !!sel?.horizontal)} locked={!!layer.glyphLocked} hasHints={hints.length > 0}
        canTriple={canTriple(hints, chosen)} onChange={replace} onReverse={() => sel && replace(reverseHint(sel))} onTriple={triple} onRemove={remove}
        onAutohint={autohint} onRemoveAll={() => { saveTt([]); setTtSelHint(null); setTtAlso([]); }}
        ppemText={ttPpemText} ppem={ttPpem} onPpem={setTtPpemText} previewError={ttPpem > 0 ? ttPreviewError : null}
        intent={ttIntent} onIntent={setTtIntent} show={ttShow} onShow={setTtShow} />
    );
    if (where === "panel") {
      return (
        <>
          <HandHints rows={hints.map((h) => hintRow(h, paths, layer.metrics))} selected={ttSel} horizontal={horizontal}
            onSelect={(i) => { setTtAxis(hints[i].horizontal ? "y" : "x"); setTtSelHint(hints[i]); setTtAlso([]); }}
            can={(kind) => !layer.glyphLocked && (kind === "delta" ? !!picked.length : canMake(kind, picked.length))}
            onAdd={addTt} onAxis={(axis) => { setTtAxis(axis); setTtSelHint(null); setTtAlso([]); }} />
          {sel && card("selected")}
        </>
      );
    }
    if (where === "more") {
      return <>
        <p className="k-caption muted">{tn(picked.length, "1 point picked", "{n} points picked")}</p>
        {card("rest")}
      </>;
    }
      const kinds: [Parameters<typeof makeHints>[0] | "delta", string, string][] = [
        ["anchor", t("Snap (A)"), t("Snaps each point to the pixel grid or its zone")],
        ["stem", t("Stem (S)"), t("Keeps the distance between two points even (points in pairs)")],
        ["align", t("Shift (F)"), t("Moves the other points with the first")],
        ["interpolate", t("Interpolate (G)"), t("Keeps the free point's place between the other two (3 points)")],
        ["diagonal", t("Diagonal"), t("A stem at an angle: two points of one edge, then two of the other (4 points)")],
        ["delta", t("Delta (E)"), t("Moves points at chosen sizes only")],
      ];
    return (
      <>
        <div className="annot-palette hoi-panel tt-panel" role="toolbar" aria-label={t("TrueType hints")}>
          <fieldset className="segmented tt-axis" aria-label={t("Hint direction")}>
            <button type="button" aria-pressed={horizontal} className={`segment${horizontal ? " is-selected" : ""}`} title={t("Hints that move points up and down")} onClick={() => { setTtAxis("y"); setTtSelHint(null); setTtAlso([]); }}>Y</button>
            <button type="button" aria-pressed={!horizontal} className={`segment${!horizontal ? " is-selected" : ""}`} title={t("Hints that move points sideways")} onClick={() => { setTtAxis("x"); setTtSelHint(null); setTtAlso([]); }}>X</button>
          </fieldset>
          {kinds.map(([kind, label, help]) => (
            <button key={kind} type="button" className="btn btn-secondary btn-sm" title={help} disabled={(kind === "delta" ? !picked.length : !canMake(kind, picked.length)) || !!layer.glyphLocked} onClick={() => addTt(kind)}>{label}</button>
          ))}
          <span className="k-caption muted">{tn(picked.length, "1 point picked", "{n} points picked")}</span>
        </div>
        {card()}
      </>
    );
  };
  // "At one size": the shift of the picked delta, or of the picked points' deltas, at the preview size.
  const ttDeltas = (layer?.ttHints ?? []).map((h, i) => ({ h, i })).filter(({ h, i }) => h.kind === "delta" && (ttSel === i || ttPicked.some((r) => r[0] === h.origin[0] && r[1] === h.origin[1])));
  const ttShift = ttDeltas.flatMap(({ h }) => deltaShifts(h)).find(([size]) => size === ttPpem)?.[1] ?? 0;
  const shiftAtSize = (value: number) => {
    const hints = layer?.ttHints ?? [];
    const next = shiftDeltas(hints, ttDeltas.map((d) => d.i), ttPicked.filter((r) => paths[r[0]]?.nodes[r[1]]), ttAxis === "y", ttPpem, value);
    saveTt(next);
  };
  const hintMode: HintMode = layer?.noAutohint ? "off" : tool === "tt" || (layer?.ttHints?.length ?? 0) > 0 ? "hand" : "auto";
  const openTech = () => {
    effects?.onCancel();
    setImgSel(false);
    setTechOpen(true);
    setTtPpemText((v) => v || "16");
    if (layer?.ttHints?.length) setTool("tt");
  };
  const techEntry = (
    <h3 className="tech-title">
      <button type="button" className="tech-entry" onClick={openTech}>
        <span className="k-body-strong">{t("Font tech")}</span>
        <span className="k-caption muted">{t("hints, bitmaps, SVG")}</span>
      </button>
    </h3>
  );
  const picture: PictureActions | null = imgSel && tool !== "tt" && layer.image && !editingBackground && !hasSelection ? {
    layer, image: imgEdit ?? layer.image,
    width: imageData?.width ?? 0, height: imageData?.height ?? 0,
    file: imageData?.file ?? layer.image.path, found: !!imageData?.dataUrl,
    disabled: !!layer.glyphLocked, cropping: imgCropping,
    put: (next) => { setImgEdit(null); if (!next) setImgSel(false); strokeCall(() => backend.setLayerImage(glyph, masterId, next)); },
    show: setImgEdit,
    crop: () => { setImgCropping((c) => !c); setImgSel(true); },
    replace: addImage, onError,
    detail: traceDetail, setDetail: setTraceDetail,
    trace: () => { void strokeCall(() => backend.traceLayerImage(glyph, masterId, traceDetail)); },
  } : null;
  const addGroups = (): AddGroup[] => {
    const locked = layer.glyphLocked ? t("This glyph is locked. Unlock it to edit.") : undefined;
    const outline = locked ?? (editingBackground ? t("Leave the background first (Ctrl+B).") : undefined);
    const mid = { x: Math.round((((col + 0.5) * size.w) / cols - view.ox) / view.s), y: Math.round((view.oy - size.h / 2) / view.s) };
    const node = selection.size === 1 ? parseKey([...selection][0]) : null;
    const needsNode = outline ?? (node && isOn(paths[node[0]].nodes[node[1]]) ? undefined : t("Select one point first."));
    const pick = (next: Tool) => { setTool(next); setPluginTool(null); pen.current = { path: null, pendingOut: null }; };
    const tool = (label: string, id: Tool, icon: AddItem["icon"]): AddItem => ({ label, icon, shortcut: toolKey(id, preset), blocked: locked, run: () => pick(id) });
    const part = (label: string, kind: "corner" | "cap" | "segment"): AddItem => ({ label, icon: "part", words: t("Component…"), blocked: needsNode, run: () => { if (node) addPart(kind, node[0], node[1]); } });
    const effect = (label: string, name: FilterName, words: string): AddItem => ({ label, icon: "spark", words, blocked: onFilter ? outline : t("Not available here."), run: () => onFilter?.(name) });
    return [
      { title: t("Shapes"), column: 0, items: [
        tool(t("Rectangle"), "rect", "rect"), tool(t("Ellipse"), "ellipse", "ellipse"), tool(t("Pen path"), "pen", "pen"),
        ...(onImportSvg ? [{ label: t("SVG or PDF…"), icon: "picture" as const, words: t("Import Outlines (SVG, PDF, EPS)…"), run: onImportSvg }] : []),
      ] },
      { title: t("Parts"), column: 0, items: [
        { label: t("Accent or part"), icon: "part", words: t("Component…"), shortcut: "Ctrl+Shift+C", blocked: locked, run: () => setPicking(true) },
        part(t("Corner or serif"), "corner"),
        { label: t("Brush"), icon: "spark", words: t("Stroke"), blocked: outline ?? (strokePath === null ? t("Select one path first.") : undefined), run: () => {
          if (strokePath !== null && !strokeTarget?.stroke) strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath, { width: 40, position: 0, join: "round", startCap: "butt", endCap: "butt" }));
          setStrokeOpen(true);
        } },
      ] },
      { title: t("Colour"), column: 1, items: [
        { label: t("Colour layer"), icon: "drop", blocked: locked, run: () => { addColorLayer(); } },
        { label: t("Colour picture (SVG)"), icon: "picture", blocked: locked, run: () => { addSvgDrawing(); } },
      ] },
      { title: t("Effects"), column: 1, items: [
        effect(t("Round corners…"), "round-corners", t("Round Corners…")), effect(t("Offset outline…"), "offset-curve", t("Offset Curve…")),
        effect(t("Extrude 3D…"), "extrude", t("Extrude…")), effect(t("Hatch…"), "hatch-outline", t("Hatch Outline…")), effect(t("Roughen…"), "roughen", t("Roughen…")),
      ] },
      { title: t("Helpers"), column: 2, items: [
        { label: t("Sketch to trace…"), icon: "picture", words: t("Add Image…"), blocked: locked, run: () => { addImage(); } },
        { label: t("Guide"), icon: "guide", run: () => addGuideAt(mid.x, mid.y, 0) },
        { label: t("Anchor"), icon: "anchor", words: t("Add Anchor"), blocked: outline, run: () => addAnchorAt(mid.x, mid.y) },
        { label: t("Note"), icon: "note", words: t("Annotate"), shortcut: toolKey("annotate", preset), run: () => pick("annotate") },
      ] },
      { title: t("Versions"), column: 2, items: [
        { label: t("Backup"), icon: "layers", blocked: locked, run: () => { addBackup(); } },
        { label: t("Between weights"), icon: "layers", words: t("Add an intermediate (brace) layer"), blocked: locked, run: () => { openLayerDialog("brace", false); } },
        { label: t("Alternate shape"), icon: "layers", words: t("Add an alternate design (bracket layers)"), blocked: locked, run: () => { openLayerDialog("bracket", false); } },
      ] },
      // What the drawing leaves out (D14).
      { title: t("More"), column: "more", items: [
        tool(t("Pencil path"), "pencil", "pencil"),
        { label: t("Bitmap picture"), icon: "picture", blocked: locked, run: () => { addBitmap(); } },
        part(t("Cap part"), "cap"), part(t("Segment part"), "segment"),
      ] },
    ];
  };
  const addButton = (
    <span className="tool-group">
      <button type="button" className="tool tool-main tool-add" aria-haspopup="dialog" aria-expanded={adding} title={`${t("Add anything")} · Shift+A`} aria-label={t("Add anything")} onClick={() => setAdding(true)}>
        <AddIcon size={18} />
        <span className="tool-label">{t("Add")}</span>
      </button>
    </span>
  );
  // The same focus as "Focus on This Path": the selected path, else the first.
  const toggleFocusPath = () => {
    if (focusPath !== null) return setFocusPath(null);
    if (selection.size) return setFocusPath(parseKey([...selection][0])[0]);
    setFocusPath(paths.length ? 0 : null);
  };
  const viewControls = (
    <ViewControls
      toggles={([["nodes", "Points", showNodes], ["metrics", "Metrics", showMetrics], ["metricNames", "Metric names", metricNames], ["anchors", "Anchors", showAnchors], ["guides", "Guides", showGuides], ["zones", "Zones", showZones], ["background", "Background", showBackground], ["neighbours", "Neighbouring letters", neighboursOn], ["ascender", "Ascender line", ascenderLine]] as const).map(([id, label, on]) => ({ id, label: t(label), on }))}
      onToggle={(id) => (id === "metricNames" ? toggleMetricNames() : id === "neighbours" ? toggleNeighbours() : id === "ascender" ? toggleAscenderLine() : onToggleView?.(id))} showSidebar={showSidebar} onToggleSidebar={onToggleSidebar} showPreview={showPreview} onTogglePreview={onTogglePreview}
      zoom={view.s} onZoom={(f) => { const a = drawingArea(); if (a) zoomAt(f, a.cx, a.h / 2); }} onFit={fit} onActualSize={() => runCommand("zoom-actual")}
          onSelectionZoom={() => runCommand("zoom-selection")}
          onFullScreen={onFullScreen}
          presets={viewItems ? [...viewItems,
            { id: "focus", group: "other" as const, label: t("Focus on one path"), on: focusPath !== null, toggle: toggleFocusPath },
            { id: "metricNames", group: "helpers" as const, label: t("Metric names"), on: metricNames, toggle: toggleMetricNames },
            { id: "ascender", group: "helpers" as const, label: t("Ascender line"), on: ascenderLine, toggle: toggleAscenderLine },
            { id: "neighbours", group: "behind" as const, label: t("Neighbouring letters"), on: neighboursOn, toggle: toggleNeighbours }] : undefined} />
  );
  // The right panel's sections, placed one way in each layout (SMO-534).
  /** Whole shapes alone are picked: the panel as the Shape drawing has it. */
  const shapeMode = selection.size > 1 && !compSel.size && !anchorSel.size && !selGuide && !editingBackground && wholeShapes(paths, selection);
  const positionFields = (partMore?: boolean) => (<>
        {hasSelection && (
          <PositionSection
            partMore={partMore}
            selGuide={selGuide}
            guideSel={guideSel}
            currentLayer={currentLayer}
            master={master}
            onError={onError}
            updateGuide={updateGuide}
            switchGuideScope={switchGuideScope}
            oneNode={oneNode}
            one={one}
            paths={paths}
            selection={selection}
            setPaths={setPaths}
            commit={commit}
            oneComp={oneComp}
            setComponentAlign={setComponentAlign}
            compSel={compSel}
            moveComp={moveComp}
            comps={comps}
            setComps={setComps}
            oneAnchor={oneAnchor}
            renameAnchorTo={renameAnchorTo}
            layer={layer}
            setAnchorContext={setAnchorContext}
            moveAnchorsBy={moveAnchorsBy}
            anchorSel={anchorSel}
            tf={tf}
            setTf={setTf}
            shape={shapeMode ? { origin: xyOrigin, turn: (rot) => applyTransform({ rot, allMasters: everyMaster }), slant: (kx) => applyTransform({ kx, allMasters: everyMaster }) } : undefined}
          />
        )}
  </>);
  const positionSection = positionFields();
  /** One picked part has its own drawn order of sections. */
  const partView = !!oneComp && !editingBackground;
  const alignSection = (<>
        {(selection.size > 0 || compSel.size > 0 || anchorSel.size > 0) && !editingBackground && (
          <AlignSection
            layer={layer}
            runAlign={runAlign}
            showAlignGhost={showAlignGhost}
            alignTo={alignTo}
            setAlignTo={setAlignTo}
            part={shapeMode ? "align" : undefined}
          />
        )}
  </>);
  const combineSection = (<>
        {selection.size > 0 && !editingBackground && (
          <CombineSection
            layer={layer}
            paths={paths}
            runCommand={runCommand}
          />
        )}
  </>);
  /** "Same as" and "Centre", in the masters "Changes go to" says. */
  const matchSpacing = (metrics: MetricChanges) => {
    backend.batchSetMetrics([glyph], master, metrics, everyMaster).then((r) => {
      onStructureChanged?.(r.status);
      if (r.skipped.length) onWarning?.(t("{name} has no outline to space.", { name: glyph }));
    }, onError);
  };
  /** Whether the panel is showing its main view on Masters, where the masters are checked. */
  const matchShown = split && showSidebar && !stretching && !(trying && effects) && !picture && !tech;
  const hintsSection = (!simple || layer.hints.length > 0) && (
        <PostScriptHintsSection
          hintsOpen={hintsOpen}
          setHintsOpen={setHintsOpen}
          layer={layer}
          setHints={setHints}
          editingBackground={editingBackground}
          selHints={selHints}
          pickHints={pickHints}
          onError={onError}
          paths={paths}
          selection={selection}
          ascender={ascender}
          descender={descender}
          version={version}
          setNoAutohint={setNoAutohint}
          autohint={autohint}
          onStructureChanged={onStructureChanged}
          onCommitted={onCommitted}
        />
  );
  const spacingSection = (<>
        <SpacingSection
          onError={onError}
          layer={layer}
          editingBackground={editingBackground}
          setMetric={setMetric}
          syncMetrics={syncMetrics}
          setMetricsKey={setMetricsKey}
          actions={hasSelection || editingBackground ? undefined : {
            partner: sameAs(glyph, glyphNames), disabled: !!layer.glyphLocked,
            sameAs: (other) => matchSpacing({ lsb: { like: other }, rsb: { like: other } }),
            centre: () => matchSpacing({ lsb: { centre: true }, rsb: { centre: true } }),
          }}
        />
  </>);
  const changePenStroke = (next: PenStroke) => {
    const was = penStrokeNow.current;
    penStrokeNow.current = next;
    setPenStroke(next);
    storePenStroke(next);
    // The path being drawn follows the setting that changed.
    const i = pen.current.path;
    const stroke = i === null ? undefined : paths[i]?.stroke;
    if (next.on && was.on && stroke) {
      const drawn = paths.map((path, pi) => (pi === i ? { ...path, stroke: withPenChange(stroke, was, next) } : path));
      setPaths(drawn);
      commit(drawn);
    }
  };
  const changesGoTo = (
    <div className="changes-go-to">
      <span className="k-caption muted">{t("Changes go to")}</span>
      <Segmented label={t("Changes go to")} value={everyMaster ? "all" : "one"} onChange={(v) => setTogether(v === "all")}
        options={[{ value: "one", label: t("This master") }, { value: "all", label: t("All masters") }]} />
    </div>
  );
  const penStrokeSection = tool === "pen" && !simple && !editingBackground && !layer.glyphLocked
    ? <PenStrokeSection value={penStroke} onChange={changePenStroke} onError={onError} /> : null;
  const penStrokes = (<>
        {strokePath !== null && strokeTarget && (!simple || !!strokeTarget.stroke) && (
        <StrokeSection
          strokeOpen={strokeOpen}
          setStrokeOpen={setStrokeOpen}
          editingBackground={editingBackground}
          layer={layer}
          strokePath={strokePath}
          strokeTarget={strokeTarget}
          strokeCall={strokeCall}
          glyph={glyph}
          masterId={masterId}
          pens={pens}
          penNode={penNode}
          setPenSel={setPenSel}
          glyphs={glyphs}
          onError={onError}
          penAt={penAt}
          penPoint={penPoint}
        />
        )}
  </>);
  const cornerParts = (<>
        {(layer.parts ?? []).length > 0 && (
        <PartsSection
          partsOpen={partsOpen}
          setPartsOpen={setPartsOpen}
          layer={layer}
          editingBackground={editingBackground}
          strokeCall={strokeCall}
          glyph={glyph}
          masterId={masterId}
          glyphs={glyphs}
          onError={onError}
        />
        )}
  </>);
  const pluginSection = (<>
        <PluginPalettes plugins={palettes} glyph={glyph} masterId={masterId} version={version} active={active} onApply={(name, params, g, m) => onPluginRun?.(name, params, g, m) ?? Promise.resolve()} />
  </>);
  const variationSection = (<>
        <VariationPreview glyph={glyph} masterId={master} version={version} />
  </>);
  const transformSection = (<>
        <TransformSection
          transformOpen={transformOpen}
          setTransformOpen={setTransformOpen}
          onError={onError}
          tf={tf}
          applyTransform={applyTransform}
          setTf={setTf}
          lastTf={lastTf}
          editingBackground={editingBackground}
        />
  </>);
  const fitSection = (<>
        <FitCurveSection
          fitOpen={fitOpen}
          setFitOpen={setFitOpen}
          paths={paths}
          selection={selection}
          fitRange={fitRange}
          paletteInfo={paletteInfo}
          layer={layer}
          applyFit={applyFit}
        />
  </>);
  const dimensionsSection = (<>
        <DimensionsSection
          dimensionsOpen={dimensionsOpen}
          setDimensionsOpen={setDimensionsOpen}
          paths={paths}
          selection={selection}
          paletteInfo={paletteInfo}
          glyphs={glyphs}
          glyph={glyph}
          master={master}
          setPaletteInfo={setPaletteInfo}
          onCommitted={onCommitted}
          onError={onError}
        />
  </>);
  const techSections = (<>
        {(!simple || pictures.length > 0) && (
        <PicturesSection
          picturesOpen={picturesOpen}
          setPicturesOpen={setPicturesOpen}
          pictures={pictures}
          layer={layer}
          shownPicture={shownPicture}
          setShownPicture={setShownPicture}
          onError={onError}
          pictureCall={pictureCall}
          glyph={glyph}
          newPpem={newPpem}
          setNewPpem={setNewPpem}
          addBitmap={addBitmap}
          addSvgDrawing={addSvgDrawing}
        />
        )}
        {!matchShown && hintsSection}
        <PixelPreviewPanel glyph={glyph} unicode={layer.unicode} master={master} version={version} active={active} />
  </>);
  const anchorsSection = !editingBackground && (
          <AnchorsSection
            layer={layer}
            addAnchorAt={addAnchorAt}
            anchors={anchors}
            resetAnchors={resetAnchors}
            setAnchorSel={setAnchorSel}
          />
  );
  const picked = selection.size > 0 || compSel.size > 0 || anchorSel.size > 0;
  const pointMode = selection.size > 0 && !compSel.size && !anchorSel.size && !editingBackground && !wholeShapes(paths, selection);
  /** The one whole shape that is picked, which the panel names (SMO-534). */
  const namedPath = strokePath !== null && !pointMode && !compSel.size && !anchorSel.size && !editingBackground && !selGuide && wholeShapes(paths, selection) ? strokePath : null;
  const colourPaint = currentLayer?.kind === "color" && !hasSelection && !editingBackground ? layer.paint : undefined;
  const colourNumber = (layer.colorLayers?.findIndex((l) => l.key === masterId) ?? -1) + 1;
  const colourActions = (paint: Paint): BarAction[] => {
    const fill = (type: Paint["type"]) => { if (type !== paint.type) savePaint(switchPaint(paint, type, layer.width, layer.metrics.capHeight, layer.palette?.length ?? 0), layer.stroke ?? null, layer.paintVaries ? master : "all").catch(onError); };
    const locked = !!layer.glyphLocked;
    return [
      { id: "solid", label: t("Solid"), pressed: paint.type === "solid", disabled: locked, onSelect: () => fill("solid") },
      { id: "gradient", label: t("Gradient"), pressed: paint.type !== "solid", disabled: locked, onSelect: () => { if (paint.type === "solid") fill("linear"); } },
      { id: "text", label: t("Text colour"), pressed: paint.type === "solid" && textColoured(paint), disabled: locked, onSelect: () => { savePaint({ type: "solid", color: TEXT_COLOR, alpha: 1 }, layer.stroke ?? null, layer.paintVaries ? master : "all").catch(onError); } },
      { id: "copy", label: t("Copy colours to…"), separatorBefore: true, onSelect: () => setCopyingColours(true) },
      { id: "duplicate", label: t("Duplicate layer"), disabled: locked, onSelect: () => { colourCall(() => backend.duplicateColorLayer(glyph, masterId), true); } },
      { id: "more", label: "⋯", name: t("More actions"), menu: true, onSelect: (button) => { const r = button.getBoundingClientRect(); setColourMenu({ x: r.left, y: r.bottom + 4 }); } },
    ];
  };
  const colourName = layer.colorLayers?.[colourNumber - 1]?.name || t("Colour {n}", { n: colourNumber });
  /** The main panel with nothing picked, as the Add drawing has it. */
  const nothing = !hasSelection && !colourPaint && !editingBackground;
  const pickedPaths = [...new Set([...selection].map((k) => parseKey(k)[0]))];
  const cornerNames = [...new Set((layer.parts ?? []).filter((p) => p.kind === "corner" && pickedPaths.includes(p.path)).map((p) => p.glyph))];
  /** The name of the shape the picked points are on, when they share one. */
  const pointShape = pointMode && pickedPaths.length === 1 ? paths[pickedPaths[0]]?.name : undefined;
  // One picked point takes a corner part of its own; more take one on every corner of their paths.
  const onePoint = pointMode && selection.size === 1 ? parseKey([...selection][0]) : null;
  const partAt = onePoint ? (layer.parts ?? []).findIndex((p) => p.kind === "corner" && p.path === onePoint[0] && p.node === onePoint[1]) : -1;
  const pickCorner = (name: string | null) => {
    if (!onePoint) { strokeCall(() => backend.setCornerParts(glyph, masterId, pickedPaths, name)); return; }
    const old = layer.parts?.[partAt];
    if (old) strokeCall(() => backend.setPathPart(glyph, masterId, partAt, name ? { ...old, glyph: name } : null));
    else if (name) strokeCall(() => backend.addPathPart(glyph, masterId, { kind: "corner", glyph: name, path: onePoint[0], node: onePoint[1] }));
  };
  const cornersSection = (part: string, onPart: (name: string | null) => void) => (
    <CornersSection part={part} parts={glyphs.map((g) => g.name).filter((n) => n.startsWith("_corner"))}
      disabled={!!layer.glyphLocked} onInvalid={onError}
      onRound={effects && ((radius) => { effects.onApply("round-corners", { radius, paths: pickedPaths }, [glyph], everyMaster).catch(onError); })}
      onPart={onPart}>
      {cornerParts}
    </CornersSection>
  );
  const pointCorners = pointMode && cornersSection(onePoint ? layer.parts?.[partAt]?.glyph ?? "" : cornerNames.length === 1 ? cornerNames[0] : "", pickCorner);
  const letter = layer.unicode ? String.fromCodePoint(parseInt(layer.unicode, 16)) : "";
  /** Masters' panel as drawn: its own sections, and everything else under More. */
  const mastersSections = (rest: ReactNode) => !matchShown ? rest : (<>
        {!editingBackground && <MastersPoints glyph={glyph} masters={columnMasters} masterId={masterId} edited={layer} paths={paths} selection={selection} locked={!!layer.glyphLocked}
          onMove={moveMasterPoint} together={everyMaster} onTogether={setTogether} onError={onError} />}
        {!editingBackground && <MastersStems glyph={glyph} masters={columnMasters} masterId={masterId} edited={layer} locked={!!layer.glyphLocked} onWidth={setMasterWidth} onStem={setMasterStem} onError={onError} />}
        <MastersMatch active={active} edited={layer} version={version} onFix={fixMasters} onShow={onOpenGlyph} onError={onError} />
        <Fold id="masters-axis-map" title={t("Axis map")} defaultOpen={false}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => sideBySide?.onView("map")}>{t("Open the map")}</button>
        </Fold>
        <Fold id="masters-smart" title={t("Smart glyph axes")} defaultOpen={false}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={openStretch}>{layer.smartAxes?.length ? t("Open the stretch view") : t("Make it stretch")}</button>
        </Fold>
        {hintsSection && <Fold id="masters-hints" title={t("Hints")} defaultOpen={false}>{hintsSection}</Fold>}
        <Fold id="masters-rest" title={t("More")} defaultOpen={false}>{rest}</Fold>
  </>);
  /** Masters has its own list on the left, with the layers and the rest under More. */
  const mastersList = (tabs: ReactNode) => !split || !sideBySide || stretching ? tabs : (
    <MastersList switcher={<MastersSwitch value="edit" onChange={sideBySide.onView} />} version={version} masterId={otherLayer?.masterId ?? masterId} hidden={hiddenMasters} glyph={glyph} onPick={(id) => onPickLayer?.(id)} onShow={showMaster}
      onStyle={(location) => setStyleAt({ ...location })} onAddMaster={sideBySide.onSettings} onAddStyle={sideBySide.onStyles} onOpenGlyph={active ? onOpenGlyph : undefined}
      special={<>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openLayerDialog("brace", false)}>+ {t("Intermediate")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openLayerDialog("bracket", false)}>+ {t("Alternate")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={addColorLayer}>+ {t("Colour")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={addBackup}>+ {t("Backup")}</button>
      </>}>
      <Fold id="masters-more" title={t("More")} defaultOpen={false}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={sideBySide.onSettings}>{t("Master settings")}</button>
        {tabs}
      </Fold>
      {onHelp && <button type="button" className="btn btn-link edit-help" onClick={onHelp}>? {t("Help and shortcuts")}</button>}
    </MastersList>
  );
  return (
    <div className="editor">
      <div className={`editor-columns${split ? " is-split" : ""}`}>
      {showSidebar && (
        <><LeftRail>{split && sideBySide && !stretching && <MastersSwitch value="edit" onChange={sideBySide.onView} />}</LeftRail>
        <aside className="edit-left" aria-label={t("Layers and shapes")}>
        {split && sideBySide && stretching && <MastersSwitch value="edit" onChange={sideBySide.onView} />}
        {mastersList(<LeftTabs glyphs={glyphList} layers={layerPanels}
            footers={{
              layers: onHelp && <button type="button" className="btn btn-link edit-help" onClick={onHelp}>? {t("Help and shortcuts")}</button>,
              glyphs: (
                <div className="left-foot">
                  {onAddGlyphs && <button type="button" className="btn btn-secondary btn-sm" onClick={onAddGlyphs}>+ {t("Add glyphs")}</button>}
                  {onHelp && <button type="button" className="btn btn-link btn-sm" onClick={onHelp}>? {t("Help")}</button>}
                </div>
              ),
              parts: stretching ? onHelp && <button type="button" className="btn btn-link edit-help" onClick={onHelp}>? {t("Help and shortcuts")}</button> : <p className="left-foot k-caption muted">{t("Drag a part onto the glyph. Edit it once and every use updates.")}</p>,
            }}
            show={stretching ? "parts" : undefined}
            parts={stretching ? <SmartStretchSummary glyph={glyph} stretch={stretch} shapes={paths.map((path, n) => path.name || t("Path {n}", { n: n + 1 }))}
              onShape={(n) => { setStretchingGlyph(null); setSelection(new Set(paths[n].nodes.map((_, ni) => nodeKey(n, ni)))); }} /> : <PartsPanel masterId={master} version={version * 100000 + layerRev} current={glyph} picked={new Set([...compSel].map((i) => comps[i]?.base ?? ""))} locked={!!layer.glyphLocked || editingBackground} onOpen={onOpenGlyph}
              onPlace={placePart} onShowUses={onOpenGlyph ? showUsers : undefined} onError={onError}
              onCreated={(s, name) => { onStructureChanged?.(s); onOpenGlyph?.(name); }} />} />)}
        {shapeWindow && <ShapeOrderDialog glyph={glyph} masterId={masterId} onReorder={reorderLayer} onClose={() => setShapeWindow(false)} />}
        </aside></>
      )}
      <div className={`canvas-wrap${split ? " is-split" : ""}${tech ? " is-tech" : ""}`} ref={wrapRef}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(PART_DRAG)) e.preventDefault(); }}
        onDrop={(e) => {
          const raw = e.dataTransfer.getData(PART_DRAG);
          if (!raw) return;
          e.preventDefault();
          placePart(JSON.parse(raw) as PartView, { x: e.clientX, y: e.clientY });
        }}>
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
        <EditorCanvas
          effectPreview={trying ? effectPreview : null}
          svgRef={svgRef}
          layer={layer}
          size={size}
          cursorStyle={cursorStyle}
          setHoverPath={setHoverPath}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          setCursor={setCursor}
          setHover={setHover}
          activeTool={activeTool}
          local={local}
          toWorld={toWorld}
          round={round}
          hitNode={hitNode}
          selection={selection}
          setSelection={setSelection}
          setCompSel={setCompSel}
          setAnchorSel={setAnchorSel}
          editingBackground={editingBackground}
          hitFill={hitFill}
          paths={paths}
          setBoxFor={setBoxFor}
          showExtraNodes={showExtraNodes}
          toScreen={toScreen}
          hitPath={hitPath}
          hitComponent={hitComponent}
          setCtxMenu={setCtxMenu}
          tool={tool}
          hitAnnotation={hitAnnotation}
          onPickAround={onPickAround}
          hitAnchor={hitAnchor}
          around={around}
          boxFor={boxShown ? selection : null}
          pointMode={selection.size > 0 && !wholeShapes(paths, selection)}
          onPartTransform={(i, transform) => {
            const next = comps.map((c, j) => (j === i ? { ...c, transform, dx: 0, dy: 0, align: false } : c));
            setComps(next);
            commit(paths, next, undefined, true);
          }}
          onSpacing={(change) => (change.lsb !== undefined ? setMetric("lsb", change.lsb) : setMetric("width", change.width))}
          wrapRef={wrapRef}
          hitGuide={hitGuide}
          setGuideSel={setGuideSel}
          localGuides={localGuides}
          globalGuides={globalGuides}
          updateGuide={updateGuide}
          showNodes={showNodes}
          nodeScale={nodeScale}
          view={view}
          comps={comps}
          onOpenGlyph={onOpenGlyph}
          runPathEdit={runPathEdit}
          setPaths={setPaths}
          commit={commit}
          masterBackground={masterBackground}
          showMetrics={showMetrics && !tech}
          grids={grids}
          lines={lines}
          metricNames={metricNames}
          ascender={ascender}
          descender={descender}
          x0={x0}
          x1={x1}
          showZones={showZones}
          sparse={sparse}
          columns={split}
          showHints={showHints}
          showImage={showImage}
          imgEdit={imgEdit}
          imgDrag={imgDrag}
          imageData={imageData}
          glyph={glyph}
          world={world}
          imgSel={imgSel}
          handleImage={handleImage}
          imgCropping={imgCropping}
          shownPicture={shownPicture}
          pictures={pictures}
          showBackground={showBackground}
          showBackgroundNodes={showBackgroundNodes}
          controls={controls}
          neighbours={neighbours}
          compSel={compSel}
          showBoundingBox={showBoundingBox}
          smartDrag={smartDrag}
          glyphNames={glyphNames}
          masterOverlays={masterOverlays}
          focusPath={focusPath}
          enginePaths={enginePaths}
          outline={outline}
          masterFill={masterFill}
          masterId={masterId}
          fillPreview={fillPreview}
          showInflections={showInflections}
          strokedCentres={strokedCentres}
          strokeTarget={strokeTarget}
          pens={pens}
          penAt={penAt}
          setPenSel={setPenSel}
          preview={preview}
          hoverPath={hoverPath}
          alignGhost={alignGhost}
          knobPaint={knobPaint}
          bare={!!colourPaint || !!picture || (tech && activeTool !== "tt")}
          hiddenColours={hiddenColours}
          fullColour={!!colourPaint}
          currentLayer={currentLayer}
          altDown={altDown}
          pendingOut={pendingOut}
          lastPen={lastPen}
          zoneLines={zoneLines}
          dupNodes={dupNodes}
          cloudAnchor={cloudAnchor}
          cloud={cloud}
          showAnchors={showAnchors}
          anchors={anchors}
          anchorSel={anchorSel}
          showGuides={showGuides}
          guideDraft={guideDraft}
          guideSel={guideSel}
          snapGuide={snapGuide}
          hover={hover}
          guideMeasures={guideMeasures}
          masterStroke={masterStroke}
          compat={compat}
          showCompatibility={showCompatibility}
          showAllMasters={showAllMasters}
          onPickLayer={onPickLayer}
          swapShapes={swapShapes}
          setStartNode={setStartNode}
          reporterItems={reporterItems}
          measureLine={measureLine}
          rulerDown={rulerDown}
          measurement={measurement}
          showAnnotations={showAnnotations}
          annShape={annShape}
          annSel={annSel}
          annDrag={annDrag}
          hoi={hoi}
          hoiKnobs={hoiKnobs}
          hoiSel={hoiSel}
          ttPreview={ttPreview}
          techView={tech}
          ttCells={ttCells}
          ttShow={ttShow}
          ttAxis={ttAxis}
          ttMarkerAt={ttMarkerAt}
          ttSel={ttSel}
          ttAlso={ttAlso}
          ttPoints={ttPoints}
          ttPicked={ttPicked}
          pixelDraft={pixelDraft}
          knifeLine={knifeLine}
          snapLine={snapLine}
          spinAt={spinAt}
          pencilPts={pencilPts}
          lassoPts={lassoPts}
          marquee={marquee}
          setKnobPaint={setKnobPaint}
          dragPaint={dragPaint}
          selHints={selHints}
          pickHints={pickHints}
          setHints={setHints}
          active={active}
        />
        {split && sideBySide && (
          <MasterPanes glyph={glyph} shown={columns.shown} col={col} layerName={otherLayer?.label} width={size.w / cols} view={view} edited={layer} nodeScale={nodeScale} showNodes={showNodes}
            paths={paths} picked={selection.size === 1 && !compSel.size ? pickedPoint([...selection][0]) : undefined} onPick={onPickLayer} />
        )}
        <CanvasScrollBars width={size.w} height={size.h}
          box={boundsOf([
            // The glyph with a margin, and whatever was placed or drawn outside it.
            toScreen(-100, ascender + 100), toScreen(layer.width + 100, descender - 100),
            ...paths.flatMap((p) => p.nodes.map((n) => toScreen(n.x, n.y))),
            ...anchors.map((a) => toScreen(a.x, a.y)),
            ...(showAnnotations ? (layer.annotations ?? []).flatMap((a) => annotationExtent(a, toScreen(a.x, a.y), view.s, t("Note"))) : []),
          ])}
          onScroll={(dx, dy) => setView((v) => ({ ...v, ox: v.ox + dx, oy: v.oy + dy }))} />
        {active && colourPaint && !painting && (
          <div className="colour-bar"><SelectionBar label={t("Colour layer")} actions={colourActions(colourPaint)} />
            {colourMenu && <ContextMenu x={colourMenu.x} y={colourMenu.y} label={t("More actions")} onClose={() => setColourMenu(null)} items={[
              { label: t("Paint…"), onSelect: () => setPainting(true) },
              { label: t("Move down"), onSelect: () => { void moveColorLayer(false); } },
              { label: t("Move up"), onSelect: () => { void moveColorLayer(true); } },
              { label: t("Remove"), onSelect: () => { void removeCurrentLayer(); }, separatorBefore: true },
            ]} />}
          </div>
        )}
        {!trying && !split && active && activeTool === "select" && !pluginTool && !layer.glyphLocked && !editingBackground && !ctxMenu && !selGuide && !anchorSel.size && (
          <DrawSelectionBar paths={paths} selection={selection} comps={comps} compSel={compSel} view={view} size={size} runCommand={runCommand}
            onPaths={(next, deselect) => { setPaths(next); commit(next); if (deselect) setSelection(new Set()); }}
            onFlip={(how) => applyTransform({ ...how, allMasters: everyMaster })}
            onMask={(path, mask) => strokeCall(() => backend.setPathMask(glyph, masterId, path, mask))}
            onColour={openColour} onSwap={setReplacing} onEditPart={onOpenGlyph} onShowUses={onOpenGlyph ? showUsers : undefined} onDecompose={decomposeSelected}
            onMore={(at, node, path, comp) => {
              const world = { wx: (at.x - view.ox) / view.s, wy: (view.oy - at.y) / view.s };
              setCtxMenu({ ...at, ...world, node, path, comp, extra: null });
            }} />
        )}
        {activeTool === "annotate" && (() => {
          const list = layer.annotations ?? [];
          const one = annSel.length === 1 ? annSel[0] : -1;
          const sel = list[one];
          const put = (patch: Partial<Annotation>) => saveAnnotations(list.map((x, i) => (i === one ? { ...x, ...patch } : x)));
          const tools: [AnnotSub, string, string][] = [["select", "↖", t("Select annotations")], ["text", "T", t("Text note")], ["arrow", "↗", t("Arrow")], ["circle", "○", t("Circle")], ["plus", "+", t("Plus: make thicker")], ["minus", "−", t("Minus: make thinner")]];
          return (
            <AnnotateBar
              tools={tools}
              annSub={annSub}
              setAnnSub={setAnnSub}
              annSel={annSel}
              sel={sel}
              one={one}
              put={put}
              onError={onError}
              saveAnnotations={saveAnnotations}
              list={list}
              setAnnSel={setAnnSel}
            />
          );
        })()}
        {activeTool === "tt" && !tech && !trying && ttControls("canvas")}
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
            <CurvesBar
              hoi={hoi}
              setHoiAxis={setHoiAxis}
              setHoiSel={setHoiSel}
              k={k}
              type={type}
              choose={choose}
              kind={kind}
              onError={onError}
              put={put}
              midOf={midOf}
            />
          );
        })()}
        {askPixelGlyph && (
          <PixelGlyphDialog
            setAskPixelGlyph={setAskPixelGlyph}
            layer={layer}
            onStructureChanged={onStructureChanged}
            onCommitted={onCommitted}
            onError={onError}
          />
        )}
        {ctxMenu && <ContextMenu x={ctxMenu.x} y={ctxMenu.y} label={t("Glyph editor")} items={() => contextItems(ctxMenu)} onClose={closeCtxMenu} />}
        {editingBackground && (
          <div className="bg-banner" role="status">{t("Editing the background · Ctrl+B returns to the outline")}</div>
        )}
        {/* Where the panel shows "Do the masters match?", it says this without covering a column. */}
        {!matchShown && layer.issues.length > 0 && (
          <div className="notice notice-warning issues-banner k-label" role="status">
            ⚠ {t("This glyph's masters can't be interpolated:")}
            <ul>{layer.issues.map((i) => <li key={i}>{translateMessage(i)}</li>)}</ul>
          </div>
        )}
        {!matchShown && layer.issues.length === 0 && (layer.interpolationWarnings?.length ?? 0) > 0 && (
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
        {paths.length === 0 && comps.length === 0 && !preview && !layer.colorLayers?.length && !(layer.image && showImage) && (
          <div className="canvas-empty">
            <p className="k-subtitle">{t("Empty glyph")}</p>
            <p className="canvas-empty-keys k-caption muted">
              <kbd>P</kbd> {t("Draw")} <kbd>{toolKey("rect", preset)}</kbd> {t("Rectangle")} <kbd>{"Ctrl+V"}</kbd> {t("Paste")} <kbd>{"Ctrl+Shift+C"}</kbd> {t("Add component")}
            </p>
          </div>
        )}
        {trying && <>
          <p className="effect-mode k-caption muted">{t("{glyph} · trying an effect", { glyph })}</p>
          {effectPreview != null && <p className="effect-badge k-caption">{t("Preview · dashed line is the old shape")}</p>}
        </>}
        {tech && active && !stretching && !trying && <TechSamples text={sampleText ?? (layer.unicode ? String.fromCodePoint(parseInt(layer.unicode, 16)) : "")} master={master} version={version * 100000 + layerRev} />}
        {picture && active && activeTool === "select" && !trying && showImage && (
          <PictureBar actions={picture} view={view} size={size} />
        )}
        {stretching && (
          <SmartStretchCards glyph={glyph} stretch={stretch} locked={!!layer.glyphLocked} masterKey={master}
            onDraw={drawEnd} onAddProperty={addProperty} onDone={() => setStretchingGlyph(null)}
            onEdit={(key) => { setStretchingGlyph(null); onPickLayer?.(key); }} />
        )}
        {!stretching && currentLayer?.kind === "smart" && (
          <button type="button" className="btn btn-secondary btn-sm stretch-back" onClick={() => { onPickLayer?.(master); openStretch(); }}>{t("Back to the stretch view")}</button>
        )}
        {layer.glyphLocked && (
          <output className="locked-badge canvas-badge k-caption" title={t("This glyph is locked. Unlock it to edit.")}>{t("Locked")}</output>
        )}
        <EditToolbar tool={tool} selectShape={selectShape} preset={preset} hasTtHints={(layer?.ttHints?.length ?? 0) > 0} hasCurves={!!layer?.hasCurves}
          onText={onTextMode}
          pluginTools={pluginTools} pluginTool={pluginTool} onPluginTool={setPluginTool}
          onTool={(id) => { setTool(id); setPluginTool(null); pen.current = { path: null, pendingOut: null }; }}
          onSelectShape={setSelectShape} onAddComponent={() => setPicking(true)}
          onAdd={split ? () => setAdding(true) : undefined}
          extra={<>{!sparse && !split && <>{addButton}<span className="toolbar-sep" aria-hidden="true" /></>}{viewControls}</>} />
        {adding && <AddMenu groups={addGroups()} onClose={() => setAdding(false)} />}
        {tech && <p className="effect-mode part-mode k-caption muted">{t("{glyph} · small sizes", { glyph })}</p>}
        {picture && !tech && <p className="effect-mode part-mode k-caption muted">{t("{glyph} · sketch selected", { glyph })}</p>}
        {partView && !tech && <p className="effect-mode part-mode k-caption muted">{t("{glyph} · made from {parts}", { glyph, parts: comps.length === 2 ? t("{a} and {b}", { a: comps[0].base, b: comps[1].base }) : comps.map((c) => c.base).join(", ") })}</p>}
        {colourPaint && colourPaint.type !== "solid" && <p className="effect-mode k-caption muted">{t("{glyph} · {name} layer · drag the two dots to turn the gradient", { glyph, name: colourName })}</p>}
        {!split && <p className="k-caption canvas-status">
          <span className="status-first">
            <bdi className="status-layer" title={currentLayer?.label}>{currentLayer ? (currentLayer.kind === "master" ? currentLayer.label : `${currentLayer.masterName} · ${currentLayer.kind === "smart" ? poleName(currentLayer.label) : currentLayer.label}`) : master}</bdi>
            {comps.length > 0 && <span>{" · "}{t("made from {parts}", { parts: comps.map((c) => c.base).join(", ") })}</span>}
            <span>{" · "}{t("{selected} of {total} points selected", { selected: selectionCounts(paths, selection).nodes, total: paths.reduce((n, p) => n + p.nodes.filter(isOn).length, 0) })}</span>
          </span>
          <span>{" · "}<span className="toolbar-hint" title={hint(activeTool, selectShape === "lasso")}>{toolStatus(activeTool, preset, selectShape === "lasso")}</span>
          {cursor && <>{" · "}<bdi dir="ltr">x {cursor.x}  y {cursor.y}</bdi></>}</span>
        </p>}
      </div>
      {showSidebar && (
        <aside className="edit-sidebar" aria-label={t("Sidebar")}
          onPointerDownCapture={(e) => { const b = (e.target as Element).closest<HTMLElement>("button"); if (b) b.dataset.byMouse = ""; }}
          onBlurCapture={(e) => { delete (e.target as HTMLElement).dataset.byMouse; }}>
        {mastersSections(<>
        {stretching ? (
          <SmartStretchPanel glyph={glyph} stretch={stretch} locked={!!layer.glyphLocked} onAxes={setAxes} onAddProperty={addProperty} onOpenGlyph={onOpenGlyph}
            onExpert={() => setSmartDialog({ kind: "axes", axes: layer.smartAxes ?? [], poles: layerList.filter((l) => l.kind === "smart" && l.masterId === master).map((l) => ({ key: l.key, label: l.label, pole: l.pole ?? {} })) })} />
        ) : trying && effects ? (<>
          <header className="inspector-head is-one-line">
            <h2 className="k-title">{t("Effects")}</h2>
            <span className="k-caption muted">{t("on {glyph}", { glyph })}</span>
          </header>
          {changesGoTo}
          <div className="inspector-section"><EffectCards effects={effects} /></div>
          <EffectSettings key={trying} effects={effects} name={trying} glyph={glyph} masterId={masterId} version={version * 100000 + layerRev}
            baseD={pathsToSvg(layer.paths) + layer.componentSvg} selectedPaths={[...new Set([...selection].map((k) => parseKey(k)[0]))]}
            locked={!!layer.glyphLocked} allMasters={everyMaster} onPreview={setEffectPreview} />
          {!editingBackground && <PenStrokeSection value={penStroke} onChange={changePenStroke} onError={onError} />}
          {!!strokeTarget?.stroke && penStrokes}
          {!editingBackground && <CombineSection plain layer={layer} paths={paths} runCommand={runCommand} />}
          {techEntry}
          {((layer.parts ?? []).length > 0 || (strokePath !== null && !strokeTarget?.stroke)) && (
            <Fold id="effectMore" title={t("More")} defaultOpen={false}>{!strokeTarget?.stroke && penStrokes}{cornerParts}</Fold>
          )}
        </>) : picture ? (
          <PicturePanel actions={picture} onNote={(kind) => { setTool("annotate"); setAnnSub(kind); }} more={backgroundPanel}>
            {techEntry}
          </PicturePanel>
        ) : tech ? (
          <TechPanel glyph={glyph} locked={!!layer.glyphLocked} mode={hintMode}
            onMode={(mode) => { setNoAutohint(mode === "off"); setTool(mode === "hand" ? "tt" : "select"); setTechOpen(true); }}
            onDone={() => { setTechOpen(false); if (tool === "tt" || tool === "pixel") setTool("select"); }}
            hand={tool === "tt" ? ttControls("panel") : null}
            size={{ text: ttPpemText, onText: setTtPpemText }}
            shift={{ value: ttShift, disabled: !!layer.glyphLocked || !ttPpem || (!ttDeltas.length && !ttPicked.length), onShift: shiftAtSize }}
            intent={ttIntent} onIntent={setTtIntent} compare={ttShow.unhinted} onCompare={() => setTtShow((v) => ({ ...v, unhinted: !v.unhinted }))}
            onBitmapSize={() => { setTechMore(true); setPicturesOpen(true); }}
            pixelTool={tool === "pixel"} onPixelTool={() => setTool("pixel")}
            onPng={() => { addBitmap().catch(onError); }} onSvg={() => { addSvgDrawing().catch(onError); }}>
            <Fold id="compatibility" title={t("Curve compatibility")} summary={t("for variable fonts")} defaultOpen={false}>
              <section className="inspector-section tech-section">
                {layer.issues.length + (layer.interpolationWarnings?.length ?? 0) === 0
                  ? <p className="k-caption muted">{t("No problems found in this glyph.")}</p>
                  : <ul className="k-caption">{[...layer.issues, ...(layer.interpolationWarnings ?? [])].map((i) => <li key={i}>{translateMessage(i)}</li>)}</ul>}
                {layer.canFixInterpolation && <button type="button" className="btn btn-secondary btn-sm" onClick={fixInterpolation}>{t("Fix order, direction and start points")}</button>}
              </section>
            </Fold>
            <section className="inspector-section tech-more" aria-label={t("More")}>
              <header className="ui-section-head">
                <h3 className="ui-section-title"><button type="button" aria-expanded={techMore} onClick={() => setTechMore((o) => !o)}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
                  {t("More")}
                </button></h3>
              </header>
              {techMore && <>
                <label className="tt-card-field">
                  <span className="k-caption muted">{t("Preview text")}</span>
                  <input className="metric-input text-field" aria-label={t("Preview text")} placeholder={t("Type some text to preview.")} value={sampleText ?? (layer.unicode ? String.fromCodePoint(parseInt(layer.unicode, 16)) : "")} onChange={(e) => setSampleText(e.target.value)} />
                </label>
                {tool === "tt" ? ttControls("more") : !!layer.ttHints?.length && <>
                  <p className="k-caption">{t("Hand hints are used for this glyph. Remove them to hint it automatically.")}</p>
                  <div className="tech-buttons"><button type="button" className="btn btn-secondary btn-sm" disabled={!!layer.glyphLocked} onClick={() => { void saveTt([]); setTtSelHint(null); setTtAlso([]); }}>{t("Remove hints")}</button></div>
                </>}
                {techSections}
              </>}
            </section>
          </TechPanel>
        ) : <>
        {showInfo && <><header className="inspector-head is-one-line">
          {renaming !== null && renaming === namedPath
            ? <ShapeName takeFocus name={paths[namedPath].name ?? ""} placeholder={t("Path {n}", { n: namedPath + 1 })} disabled={!!layer.glyphLocked}
                onRename={(name) => renamePath(namedPath, name)} onDone={() => setRenaming(null)} />
            : <h2 className="k-title">{namedPath !== null && !colourPaint
                ? <button type="button" className="title-rename" title={t("Double-click to rename")}
                    onDoubleClick={() => { if (!layer.glyphLocked) setRenaming(namedPath); }}
                    onKeyDown={(e) => { if ((e.key === "F2" || e.key === "Enter") && !layer.glyphLocked) { e.preventDefault(); setRenaming(namedPath); } }}>
                    <bdi>{paths[namedPath].name || t("Path {n}", { n: namedPath + 1 })}</bdi></button>
                : <bdi>{colourPaint ? colourName : pointMode ? tn(selection.size, "{n} point", "{n} points") : hasSelection ? selectionTitle : layer.glyph}</bdi>}</h2>}
          <span className="k-caption muted">{colourPaint ? t("colour layer {n} of {total}", { n: colourNumber, total: layer.colorLayers?.length ?? 0 }) : namedPath !== null ? t("path in {glyph}", { glyph: layer.glyph }) : oneComp ? t("part in {glyph}", { glyph: layer.glyph }) : pointShape ? t("on the {shape} of {glyph}", { shape: pointShape.toLocaleLowerCase(), glyph: layer.glyph }) : hasSelection ? t("in {glyph}", { glyph: layer.glyph }) : [layer.unicode ? `U+${layer.unicode}` : t("unencoded"), nothing && t("nothing selected")].filter(Boolean).join(" · ")}</span>
        </header>
        {!colourPaint && !editingBackground && changesGoTo}
        </>}
        {penStrokeSection}
        {colourPaint && (
          <ColourPanel key={masterId} layer={layer} paint={colourPaint} glyph={glyph} masterId={master} glyphNames={glyphNames} masterCount={masterCount ?? 1} version={version} locked={!!layer.glyphLocked}
            extras={colourExtras} onSave={savePaint} onPalette={(s) => { onStructureChanged?.(s); backend.glyphLayer(glyph, masterId).then(setLayer, onError); }} onCopy={() => setCopyingColours(true)} onError={onError} />
        )}
        {oneComp && !editingBackground && (
          <ComponentSection glyph={glyph} version={version * 100000 + layerRev} component={oneComp}
            onSwap={() => setReplacing([...compSel][0])} onEdit={onOpenGlyph && (() => onOpenGlyph(oneComp.base))}
            onSeparate={() => decomposeSelected([...compSel])} onAnchor={(a) => setComponentAnchor([...compSel][0], a)}
            onStretch={(values) => setComponentSmart([...compSel][0], values)}
            onBuilt={(s, n) => { onStructureChanged?.(s); onWarning?.(tn(n, "Built {n} glyph.", "Built {n} glyphs.")); }} onError={onError}
            position={showInfo && <>{positionSection}<AlignSection layer={layer} runAlign={runAlign} showAlignGhost={showAlignGhost} alignTo={alignTo} setAlignTo={setAlignTo} part="align" /></>} />
        )}
        {!hasSelection && !colourPaint && (!!layer.smartAxes?.length || /^_(smart|part)\./.test(glyph)) && (
          <div className="stretch-add">
            <button type="button" className="btn btn-secondary btn-sm" onClick={openStretch}>{layer.smartAxes?.length ? t("Open the stretch view") : t("Make it stretch")}</button>
          </div>
        )}
        {pointMode && (
          <PointPanel paths={paths} selection={selection} locked={!!layer.glyphLocked} glyph={glyph} masterId={masterId} glyphNames={glyphNames}
            position={showInfo && positionSection} runCommand={runCommand}
            onTension={(curves, percent) => { const next = fitCurves(paths, curves, { kind: "tension", percent }); if (next) { setPaths(next); commit(next); } }}
            corners={pointCorners}
            onPaths={(next, deselect) => { setPaths(next); commit(next); if (deselect) setSelection(new Set()); }} onError={onError} />
        )}
        {shapeMode && <>
          {showInfo && positionSection}
          {alignSection}
        </>}
        {pointMode && effects && (
          <LineSection title={t("Effects")} summary={t("round, offset, extrude…")} addLabel={t("Add an effect")} expanded={effectsOpen} onAdd={() => setEffectsOpen((o) => !o)}>
            {effectsOpen && <EffectCards effects={effects} />}
          </LineSection>
        )}
        {partView && effects && (
          <LineSection title={t("Effects")} summary={t("round, offset, extrude…")} addLabel={t("Add an effect")} expanded={effectsOpen} onAdd={() => setEffectsOpen((o) => !o)}>
            {effectsOpen && <EffectCards effects={effects} />}
          </LineSection>
        )}
        {!shapeMode && !pointMode && !partView && ((showInfo && hasSelection) || (picked && !editingBackground)) && (
          <Fold id="position" title={t("Position and size")}>
            {showInfo && positionSection}
            {alignSection}
          </Fold>
        )}
        {shapeMode && <>
          <FillSection layers={layer.colorLayers?.length ?? 0} filled={fillPreview} locked={!!layer.glyphLocked}
            onToggleFill={() => onToggleView?.("fill")} onAdd={addColorLayer} onOpen={openColour} />
          {strokeTarget && !strokeTarget.stroke && !simple && (
            <LineSection title={t("Stroke")} summary={t("pen or brush")} addLabel={t("Stroke this path")} disabled={!!layer.glyphLocked}
              onAdd={() => { setStrokeOpen(true); strokeCall(() => backend.setPathStroke(glyph, masterId, strokePath!, { width: 40, position: 0, join: "round", startCap: "butt", endCap: "butt" })); }} />
          )}
          {strokeTarget?.stroke && penStrokes}
          {cornersSection(cornerNames.length === 1 ? cornerNames[0] : "", (name) => strokeCall(() => backend.setCornerParts(glyph, masterId, pickedPaths, name)))}
          {effects && (
            <LineSection title={t("Effects")} summary={t("round, offset, extrude…")} addLabel={t("Add an effect")} expanded={effectsOpen} onAdd={() => setEffectsOpen((o) => !o)}>
              {effectsOpen && <EffectCards effects={effects} />}
            </LineSection>
          )}
        </>}
        {!shapeMode && !colourPaint && <>{penStrokes}{!pointMode && cornerParts}</>}
        {!pointMode && !colourPaint && (partView && layer.autoMetrics ? (
          <section className="inspector-section part-follows" aria-label={t("Spacing")}>
            <h3 className="inspector-title">{t("Spacing")}</h3>
            <span className="k-caption muted">{t("Follows {name}", { name: layer.autoMetrics })}</span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!!layer.glyphLocked} onClick={() => setComponentAlign([0], false)}>{t("Set by hand")}</button>
          </section>
        ) : spacingSection)}
        {!pointMode && !colourPaint && !partView && glyphSection && (nothing ? glyphSection : <Fold id="glyph" title={t("Glyph")} summary={[layer.glyph, layer.unicode && `U+${layer.unicode}`].filter(Boolean).join(" · ")} defaultOpen={false}>{glyphSection}</Fold>)}
        {!pointMode && !colourPaint && !editingBackground && !partView && (nothing ? anchorsSection : <Fold id="anchors" title={t("Anchors")} summary={anchors.length ? String(anchors.length) : t("none")} defaultOpen={false}>{anchorsSection}</Fold>)}
        {nothing && <>
          <LineSection title={t("Colour")} summary={layer.colorLayers?.length ? t("colour layers: {n}", { n: layer.colorLayers.length }) : t("none")}
            onSummary={layer.colorLayers?.length ? openColour : undefined} addLabel={t("Add a colour layer")} onAdd={addColorLayer} disabled={!!layer.glyphLocked} />
          <LineSection title={t("Guides")} summary={localGuides.length ? String(localGuides.length) : t("none")}
            onSummary={localGuides.length ? () => setGuideSel({ scope: "local", index: 0 }) : undefined}
            addLabel={t("Add Horizontal Guide")} onAdd={() => addGuideAt(Math.round(layer.width / 2), Math.round(layer.metrics.xHeight / 2), 0)} disabled={!!layer.glyphLocked} />
          {letter.trim() && <InAWord letter={letter} masterId={master} version={version * 100000 + layerRev} onError={onError} />}
        </>}
        {editingBackground && imagePanels}
        {techEntry}
        {/* What the drawings leave out (D1). */}
        <Fold id="more" title={t("More")} defaultOpen={false}>
          {shapeMode && <>
            {namedPath !== null && <ShapeName key={namedPath} name={paths[namedPath].name ?? ""} placeholder={t("Path {n}", { n: namedPath + 1 })} disabled={!!layer.glyphLocked} onRename={(name) => renamePath(namedPath, name)} />}
            <section className="inspector-section" aria-label={t("X and Y refer to this point of the selection")}>
              <span className="k-caption muted">{t("X and Y refer to this point of the selection")}</span>
              <fieldset className="origin-picker" aria-label={t("X and Y refer to this point of the selection")}>
                {ORIGIN_LABELS.map((label, i) => (
                  <button key={label} type="button" aria-pressed={xyOrigin === i} className={`origin-dot${xyOrigin === i ? " is-active" : ""}`}
                    title={t(label)} aria-label={t(label)} onClick={() => setXyOrigin(i)} />
                ))}
              </fieldset>
              <span className="k-caption muted">{countLabel(selectionCounts(paths, selection))}</span>
            </section>
            <AlignSection layer={layer} runAlign={runAlign} showAlignGhost={showAlignGhost} alignTo={alignTo} setAlignTo={setAlignTo} part="rest" />
          </>}
          {picked && !editingBackground && selection.size > 0 && <Fold id="combine" title={t("Combine")}>{combineSection}</Fold>}
          {effects && !shapeMode && !hasSelection && !editingBackground && <Fold id="effects" title={t("Effects")}><EffectCards effects={effects} /></Fold>}
          {transformSection}
          {colourPaint && <div ref={setColourExtras} />}
          {colourPaint && cornerParts}
          {partView && <>
            {showInfo && positionFields(true)}
            <AlignSection layer={layer} runAlign={runAlign} showAlignGhost={showAlignGhost} alignTo={alignTo} setAlignTo={setAlignTo} part="rest" />
            {glyphSection && <Fold id="glyph" title={t("Glyph")} summary={[layer.glyph, layer.unicode && `U+${layer.unicode}`].filter(Boolean).join(" · ")} defaultOpen={false}>{glyphSection}</Fold>}
            <Fold id="anchors" title={t("Anchors")} summary={anchors.length ? String(anchors.length) : t("none")} defaultOpen={false}>{anchorsSection}</Fold>
          </>}
          {(pointMode || !!colourPaint) && <>
            {pointMode && alignSection}
            {spacingSection}
            {glyphSection && <Fold id="glyph" title={t("Glyph")} summary={[layer.glyph, layer.unicode && `U+${layer.unicode}`].filter(Boolean).join(" · ")} defaultOpen={false}>{glyphSection}</Fold>}
            <Fold id="anchors" title={t("Anchors")} summary={anchors.length ? String(anchors.length) : t("none")} defaultOpen={false}>{anchorsSection}</Fold>
          </>}
          {fitSection}
          {dimensionsSection}
          {pluginSection}
          {variationSection}
          {!editingBackground && imagePanels}
        </Fold>
        </>}
        </>)}
        </aside>
      )}
      {split && sideBySide && (
        <BetweenMasters active={active} glyph={glyph} names={glyphNames} masterId={master} version={version} edited={layer} at={styleAt} onSaved={sideBySide.onStyleSaved} onError={onError} />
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
      {users && onOpenGlyph && <ComponentPicker title={t("Glyphs Using “{name}”", { name: usersOf })} names={users.map((u) => u.name)} exclude={usersOf}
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
      {copyingColours && <CopyColoursDialog glyph={glyph} masterId={master} onCancel={() => setCopyingColours(false)}
        onCopy={async (targets) => {
          const r = await backend.copyColors(glyph, targets);
          setCopyingColours(false);
          onStructureChanged?.(r.status);
          onWarning?.(tn(r.changed, "Colours copied to {n} glyph.", "Colours copied to {n} glyphs."));
        }} />}
      {compFromSel && (
        <ComponentFromSelectionDialog
          compFromSel={compFromSel}
          setCompFromSel={setCompFromSel}
          chain={chain}
          glyph={glyph}
          masterId={masterId}
          currentSelection={currentSelection}
          accept={accept}
          setSelection={setSelection}
          setCompSel={setCompSel}
          onStructureChanged={onStructureChanged}
        />
      )}
      {smartDialog && <SmartDialog glyph={glyph} mode={smartDialog} onCancel={() => setSmartDialog(null)} onSave={saveSmartDialog} />}
      {layerDialog && <LayerDialog glyph={glyph} axes={layerDialog.axes} mode={layerDialog.mode} onCancel={() => setLayerDialog(null)} onSave={saveLayerDialog} />}
    </div>
  );
}
