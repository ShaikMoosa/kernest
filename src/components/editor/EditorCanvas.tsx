import { corners, shownPart } from "../../lib/imageTransform";
import { SpacingHandles } from "./SpacingHandles";
import { boxPoint, showHandle } from "../../lib/smartBox";
import { type CloudMark, type Compatibility, type Annotation, type HoiKind, type NodeRef, type TtHint, type TtPreview, type HoiView, type GlyphPicture, type ImageData, type LayerImage, type SmartHandle, type DrawItem, type ExtraNode, type Guide, type Hint, type LayerInfo, type LayerView, type Measurement, type Paint, type PathEditOperation, type TextItem } from "../../lib/backend";
import { handleOwner, isOn, nodeKey, parseKey, pathsToSvg, svgBounds, type Bounds, type EditPath, pointAt } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { selectedBounds } from "../../lib/infoMeasure";
import { classifyHeight, zoneRange } from "../../lib/zones";
import { type LassoPt } from "../../lib/lasso";
import { ColorGlyph } from "../ColorGlyph";
import { GradientKnobs } from "../GradientKnobs";
import { hintsFor, indexOfHint } from "../../lib/ttHints";
import { guideShows } from "../../lib/guides";
import { BOX_PAD, padded, HANDLES, gaps, handlePoint } from "../../lib/shapeBox";
import { type Tool } from "../EditToolbar";
import { formatDistance, rulerAngle } from "../../lib/measureLine";
import { MeasureLabels } from "../MeasureLabels";
import { ARROW_LENGTH, annotationHandle, noteBox } from "../../lib/annotations";
import { inflectionPoints } from "../../lib/editTools";
import { hitSegment, pathNodeKeys, toggleSmooth } from "../../lib/editTools";
import { MasterOverlay } from "../MasterOverlay";
import { glyphUnder, type LineGlyph } from "../../lib/lineEdit";
import { PsHintLayer } from "../PsHintLayer";
import { Pt, View, Comp, GuideRef, HIT, placeholderOf, hoiAt } from "../editor/shared";
import { AnchorMark, ZoneHighlight, NodeMark } from "../editor/parts";
import type { GridLine } from "../../lib/displayGrid";
import type { PenPoint } from "../../lib/outline";
import type { EditNode } from "../../lib/outline";
import { PartBox } from "./PartBox";
import { snapLabel, stemSpan } from "../../lib/ttHintNames";

interface Props {
  svgRef: React.RefObject<SVGSVGElement | null>;
  layer: LayerView;
  size: { w: number; h: number; };
  cursorStyle: "grabbing" | "grab" | "zoom-out" | "zoom-in" | "copy" | "default" | "crosshair";
  setHoverPath: React.Dispatch<React.SetStateAction<number | null>>;
  onPointerDown: (e: React.PointerEvent<SVGSVGElement>) => void;
  onPointerMove: (e: React.PointerEvent<SVGSVGElement>) => void;
  onPointerUp: (e: React.PointerEvent<SVGSVGElement>) => void;
  setCursor: React.Dispatch<React.SetStateAction<Pt | null>>;
  setHover: React.Dispatch<React.SetStateAction<{ guide: string; handle: number; }>>;
  activeTool: Tool;
  local: (e: { clientX: number; clientY: number; }) => Pt;
  toWorld: (sx: number, sy: number) => Pt;
  round: (p: Pt) => Pt;
  hitNode: (sp: Pt) => string | null;
  selection: Set<string>;
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>;
  setCompSel: React.Dispatch<React.SetStateAction<Set<number>>>;
  setAnchorSel: React.Dispatch<React.SetStateAction<Set<string>>>;
  editingBackground: boolean;
  hitFill: (wp: Pt) => number | null;
  paths: EditPath[];
  setBoxFor: React.Dispatch<React.SetStateAction<Set<string> | null>>;
  showExtraNodes: boolean;
  toScreen: (x: number, y: number) => Pt;
  hitPath: (wp: Pt) => number | null;
  hitComponent: (wp: Pt) => number | null;
  setCtxMenu: React.Dispatch<React.SetStateAction<{ x: number; y: number; wx: number; wy: number; node: [number, number] | null; path: number | null; comp: number | null; extra: ExtraNode | null; } | null>>;
  tool: Tool;
  hitAnnotation: (sp: Pt) => number | null;
  onPickAround: ((at: { line: number; index: number; }) => void) | undefined;
  hitAnchor: (sp: Pt) => string | null;
  around: LineGlyph[];
  boxFor: Set<string> | null;
  /** Some points are picked, not whole shapes. */
  pointMode: boolean;
  onSpacing: (change: { lsb?: number; width: number }) => void;
  onPartTransform: (index: number, transform: number[]) => void;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  hitGuide: (sp: Pt) => GuideRef | null;
  setGuideSel: React.Dispatch<React.SetStateAction<GuideRef | null>>;
  localGuides: Guide[];
  globalGuides: Guide[];
  updateGuide: (ref: GuideRef, patch: Partial<Guide>) => void;
  showNodes: boolean;
  nodeScale: 1 | 0.75 | 1.5;
  view: View;
  comps: Comp[];
  onOpenGlyph: ((name: string) => void) | undefined;
  runPathEdit: (operation: PathEditOperation, opts?: { paths?: number[] | undefined; nodes?: [number, number][] | undefined; points?: [number, number][] | undefined; } | undefined) => void;
  setPaths: React.Dispatch<React.SetStateAction<EditPath[]>>;
  commit: (next: EditPath[], nextComps?: Comp[] | undefined, width?: number | undefined) => void;
  masterBackground: string | undefined;
  showMetrics: boolean;
  grids: { grid: GridLine[]; guides: GridLine[]; };
  lines: [string, number][];
  metricNames: boolean;
  ascender: number;
  descender: number;
  x0: number;
  x1: number;
  showZones: boolean;
  sparse?: boolean;
  /** Masters' cards: no sidebearing lines, and the cards name the picked point. */
  columns?: boolean;
  showHints: boolean;
  showImage: boolean;
  imgEdit: LayerImage | null;
  imgDrag: { dx: number; dy: number; } | null;
  imageData: ImageData | null;
  glyph: string;
  world: string;
  imgSel: boolean;
  handleImage: () => LayerImage | null;
  imgCropping: boolean;
  shownPicture: number | null;
  pictures: GlyphPicture[];
  showBackground: boolean;
  showBackgroundNodes: boolean;
  controls: [string, string] | null;
  neighbours: { left: TextItem; right: TextItem; } | null;
  compSel: Set<number>;
  showBoundingBox: boolean;
  smartDrag: { ci: number; h: SmartHandle; value: number; } | null;
  glyphNames: Set<string>;
  masterOverlays: { below: { fill: string | undefined; key: string; d: string; }[]; above: { fill: string | undefined; key: string; d: string; }[]; rest: { key: string; d: string; }[]; };
  focusPath: number | null;
  enginePaths: Set<number>;
  outline: string;
  masterFill: (key: string) => string | undefined;
  masterId: string;
  fillPreview: boolean;
  showInflections: boolean;
  strokedCentres: string;
  strokeTarget: EditPath | undefined;
  pens: PenPoint[];
  penAt: number | null;
  setPenSel: React.Dispatch<React.SetStateAction<number | null>>;
  preview: EditPath | null;
  hoverPath: number | null;
  alignGhost: LayerView | null;
  /** What an effect being tried would turn the glyph into. */
  effectPreview?: string | null;
  knobPaint: Paint | null;
  /** Colour layers not to draw, by key. */
  hiddenColours?: ReadonlySet<string>;
  /** Draws the colours as they will look, with nothing faded. */
  fullColour?: boolean;
  /** Only the letter: no points, sidebearing lines or outline fill (a colour layer with nothing picked). */
  bare?: boolean;
  currentLayer: LayerInfo | undefined;
  altDown: boolean;
  pendingOut: Pt | null;
  lastPen: EditNode | undefined;
  zoneLines: number[];
  dupNodes: Set<string>;
  cloudAnchor: string | null;
  cloud: CloudMark[];
  showAnchors: boolean;
  anchors: { name: string; x: number; y: number; }[];
  anchorSel: Set<string>;
  showGuides: boolean;
  guideDraft: Guide | null;
  guideSel: GuideRef | null;
  snapGuide: GuideRef | null;
  hover: { guide: string; handle: number; };
  guideMeasures: Record<string, Measurement>;
  masterStroke: (key: string) => string | undefined;
  compat: Compatibility | null;
  showCompatibility: boolean;
  showAllMasters: boolean;
  onPickLayer: ((key: string) => void) | undefined;
  swapShapes: (key: string, a: number, b: number) => Promise<void>;
  setStartNode: (key: string, path: number, node: number) => Promise<void>;
  reporterItems: DrawItem[];
  measureLine: { p0: Pt; p1: Pt; } | null;
  rulerDown: boolean;
  measurement: Measurement | null;
  showAnnotations: boolean;
  annShape: { index: number; a: Annotation; } | null;
  annSel: number[];
  annDrag: { dx: number; dy: number; } | null;
  hoi: HoiView | null;
  hoiKnobs: () => { pi: number; ni: number; p0: [number, number]; p1?: [number, number] | undefined; down?: [number, number] | undefined; kind: HoiKind | null; mid: [number, number]; }[];
  hoiSel: { pi: number; ni: number; } | null;
  ttPreview: TtPreview | null;
  /** The Small sizes view shows the hinted pixels with any tool. */
  techView?: boolean;
  ttCells: { cells: [number, number][]; left: number; right: number; top: number; bottom: number; } | null;
  ttShow: { unhinted: boolean; hinted: boolean; points: boolean; };
  ttAxis: "y" | "x";
  ttMarkerAt: (h: TtHint) => Pt | null;
  ttSel: number | null;
  ttAlso: TtHint[];
  ttPoints: [number, number, number][];
  ttPicked: NodeRef[];
  pixelDraft: { on: boolean; cells: [number, number][]; } | null;
  knifeLine: { p0: Pt; p1: Pt; } | null;
  snapLine: { x?: number | undefined; y?: number | undefined; } | null;
  spinAt: Pt | null;
  pencilPts: Pt[] | null;
  lassoPts: LassoPt[] | null;
  marquee: { x0: number; y0: number; x1: number; y1: number; } | null;
  setKnobPaint: React.Dispatch<React.SetStateAction<Paint | null>>;
  dragPaint: (paint: Paint) => Promise<void>;
  selHints: number[];
  pickHints: (next: number[]) => void;
  setHints: (next: Hint[]) => void;
  active: boolean;
}

export function EditorCanvas({
  svgRef,
  layer,
  size,
  cursorStyle,
  setHoverPath,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  setCursor,
  setHover,
  activeTool,
  local,
  toWorld,
  round,
  hitNode,
  selection,
  setSelection,
  setCompSel,
  setAnchorSel,
  editingBackground,
  hitFill,
  paths,
  setBoxFor,
  showExtraNodes,
  toScreen,
  hitPath,
  hitComponent,
  setCtxMenu,
  tool,
  hitAnnotation,
  onPickAround,
  hitAnchor,
  around,
  boxFor,
  pointMode,
  onSpacing,
  onPartTransform,
  wrapRef,
  hitGuide,
  setGuideSel,
  localGuides,
  globalGuides,
  updateGuide,
  showNodes,
  nodeScale,
  view,
  comps,
  onOpenGlyph,
  runPathEdit,
  setPaths,
  commit,
  masterBackground,
  showMetrics,
  grids,
  lines,
  metricNames,
  ascender,
  descender,
  x0,
  x1,
  showZones, sparse, columns,
  showHints,
  showImage,
  imgEdit,
  imgDrag,
  imageData,
  glyph,
  world,
  imgSel,
  handleImage,
  imgCropping,
  shownPicture,
  pictures,
  showBackground,
  showBackgroundNodes,
  controls,
  neighbours,
  compSel,
  showBoundingBox,
  smartDrag,
  glyphNames,
  masterOverlays,
  focusPath,
  enginePaths,
  outline,
  masterFill,
  masterId,
  fillPreview,
  showInflections,
  strokedCentres,
  strokeTarget,
  pens,
  penAt,
  setPenSel,
  preview,
  hoverPath,
  alignGhost,
  effectPreview,
  knobPaint,
  hiddenColours,
  fullColour,
  bare,
  currentLayer,
  altDown,
  pendingOut,
  lastPen,
  zoneLines,
  dupNodes,
  cloudAnchor,
  cloud,
  showAnchors,
  anchors,
  anchorSel,
  showGuides,
  guideDraft,
  guideSel,
  snapGuide,
  hover,
  guideMeasures,
  masterStroke,
  compat,
  showCompatibility,
  showAllMasters,
  onPickLayer,
  swapShapes,
  setStartNode,
  reporterItems,
  measureLine,
  rulerDown,
  measurement,
  showAnnotations,
  annShape,
  annSel,
  annDrag,
  hoi,
  hoiKnobs,
  hoiSel,
  ttPreview,
  techView,
  ttCells,
  ttShow,
  ttAxis,
  ttMarkerAt,
  ttSel,
  ttAlso,
  ttPoints,
  ttPicked,
  pixelDraft,
  knifeLine,
  snapLine,
  spinAt,
  pencilPts,
  lassoPts,
  marquee,
  setKnobPaint,
  dragPaint,
  selHints,
  pickHints,
  setHints,
  active,
}: Props) {
  // The spacing letters beside a lone glyph, where they are drawn and double-clicked.
  const spacing = (controls && neighbours ? [neighbours.left, neighbours.right] : []).flatMap((g, i) => {
    if (g.type !== "glyph") return [];
    return [{ name: g.name, svg: g.svg, x: i === 0 ? -g.width : layer.width, y: 0, width: g.width }];
  });
  return (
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
          if (c !== null && comps[c] && onOpenGlyph) { onOpenGlyph(comps[c].base); return; }
          // A spacing letter opens only when nothing of this glyph, and no guide, was hit.
          if (hitFill(toWorld(sp.x, sp.y)) !== null) return;
          const letter = glyphUnder(spacing, toWorld(sp.x, sp.y), layer.width, layer.metrics);
          if (letter) onOpenGlyph?.(letter.name);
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
      {/* A tried effect shows the letter and its old shape, nothing else. */}
      {showMetrics && effectPreview == null && !bare && !columns && (
        <SpacingHandles view={view} width={layer.width} lsb={layer.lsb} rsb={layer.rsb}
          // The sidebearings cross the advance's ends at half the x-height (SMO-467).
          lean={Math.tan(((layer.metrics.italicAngle ?? 0) * Math.PI) / 180)} xHeight={layer.metrics.xHeight} capHeight={layer.metrics.capHeight}
          handles={!sparse && activeTool === "select" && !pointMode && !editingBackground && !layer.glyphLocked} onChange={onSpacing} />
      )}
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
              <image href={imageData!.dataUrl!} x={0} y={-h} width={w} height={h} clipPath={`url(#${clipId})`} preserveAspectRatio="none" className={`layer-image${im.locked ? " is-locked" : ""}`} style={{ opacity: 1 - (im.fade ?? 45) / 100 }} />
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
        return [!bare && name, ...at.map((c, i) => (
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
        {spacing.map((g, i) => <path key={i} d={g.svg} transform={`translate(${g.x} ${g.y})`} className="context-glyph" />)}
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
        </> : <path d={outline} className="glyph-fill" fillRule="nonzero" style={{ fill: bare ? "none" : masterFill(masterId) }} />}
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
            <title>{t("Extra point: right-click to add a corner component")}</title>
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
        {effectPreview != null && <g pointerEvents="none">
          <path d={effectPreview} className="effect-new" fillRule="nonzero" />
          <path d={pathsToSvg(paths) + layer.componentSvg} className="effect-old" />
        </g>}
      </g>
      {/* Colour layers, over the glyph's fill, under its points */}
      {(layer?.colorLayers?.length ?? 0) > 0 && (
        <g transform={`translate(${view.ox} ${view.oy}) scale(${view.s} ${view.s})`} pointerEvents="none">
          <ColorGlyph layers={(layer?.colorLayers ?? []).filter((l) => !hiddenColours?.has(l.key)).map((l) => (knobPaint && l.key === masterId ? { ...l, paint: knobPaint } : l))} palette={layer?.palette ?? []}
            opacity={fullColour ? 1 : currentLayer?.kind === "color" ? 0.55 : 0.35} highlight={!fullColour && currentLayer?.kind === "color" ? masterId : undefined} />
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
        const label = kind ? <text x={at.x + (c.locked ? 18 : 4)} y={at.y + 14} className={`component-label${broken ? " is-missing" : ""}`}>{kind ? `${c.base} · ${note}` : c.base}</text> : null;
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
      {showNodes && effectPreview == null && !bare && <>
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
      {(activeTool === "tt" || techView) && (() => {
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
                  {tg && !(techView && hint.kind === "stem") && <line x1={o.x} y1={o.y} x2={tg.x} y2={tg.y} className={hint.kind === "align" ? "tt-line tt-dashed" : "tt-line"} />}
                  {a && <line x1={a.x} y1={a.y} x2={o.x} y2={o.y} className="tt-line tt-dotted" />}
                  {b && hint.kind === "interpolate" && <line x1={b.x} y1={b.y} x2={o.x} y2={o.y} className="tt-line tt-dotted" />}
                  {a && b && hint.kind === "diagonal" && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="tt-line" />}
                  {!(techView && (hint.kind === "stem" || hint.kind === "anchor")) && <>
                    <circle cx={mp.x} cy={mp.y} r={8} className="tt-mark" />
                    <text x={mp.x} y={mp.y + 3.5} className="tt-mark-text" textAnchor="middle">{marks[hint.kind]}</text>
                  </>}
                </g>
              );
            })}
            {/* In the Small sizes view, stems and snaps are named where they are. */}
            {techView && (layer.ttHints ?? []).map((hint, index) => {
              const o = at(hint.origin);
              if (!o) return null;
              const span = stemSpan(hint, paths);
              if (span) {
                const tg = at(hint.target)!;
                const label = `${t("Stem")} ${span.length}`, w = label.length * 7 + 14;
                // The line runs the way the stem is measured, not from corner to corner.
                const end = hint.horizontal ? { x: o.x, y: tg.y } : { x: tg.x, y: o.y };
                const x = (o.x + end.x) / 2, y = (o.y + end.y) / 2;
                return (
                  <g key={`ttl${index}`}>
                    <line x1={o.x} y1={o.y} x2={end.x} y2={end.y} className="tt-span" />
                    <rect x={x - w / 2} y={y + 6} width={w} height={20} rx={5} className="tt-badge" />
                    <text x={x} y={y + 20} textAnchor="middle" className="tt-label">{label}</text>
                  </g>
                );
              }
              const node = paths[hint.origin[0]]?.nodes[hint.origin[1]];
              if (hint.kind !== "anchor" || !hint.horizontal || !node) return null;
              return (
                <g key={`ttl${index}`}>
                  <circle cx={o.x} cy={o.y} r={7} className="tt-dot" />
                  <text x={o.x + 12} y={node.y > 0 ? o.y - 8 : o.y + 18} className="tt-label">{snapLabel(node.y, layer.metrics)}</text>
                </g>
              );
            })}
            {techView && ttShow.unhinted && <path className="tt-unhinted" transform={world} d={pathsToSvg(paths) + layer.componentSvg} vectorEffect="non-scaling-stroke" />}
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
      {activeTool === "select" && compSel.size === 1 && !editingBackground && effectPreview == null && comps.map((c, i) => compSel.has(i) && (
        <PartBox key={`pb${i}`} comp={c} view={view} toScreen={toScreen} toWorld={toWorld} world={world}
          handles={!c.locked && !layer.glyphLocked} onResize={(next) => onPartTransform(i, next)} />
      ))}
      {/* A picked shape's handles and size (SMO-510). */}
      {activeTool === "select" && boxFor === selection && effectPreview == null && (() => {
        const b = selectedBounds(paths, selection);
        if (!b) return null;
        const around = padded(b, BOX_PAD / view.s);
        const top = toScreen(around.minX, around.maxY), low = toScreen(around.maxX, around.minY);
        const size = `${Math.round(b.maxX - b.minX)} × ${Math.round(b.maxY - b.minY)}`;
        const w = size.length * 7 + 16, mid = (top.x + low.x) / 2;
        return (
          <g className="shape-box" pointerEvents="none">
            <rect x={top.x} y={top.y} width={low.x - top.x} height={low.y - top.y} />
            {HANDLES.map((_, i) => {
              const at = toScreen(handlePoint(around, i).x, handlePoint(around, i).y);
              return <rect key={i} className={`shape-handle${hover.handle === i ? " is-hover" : ""}`} x={at.x - 4} y={at.y - 4} width={8} height={8} />;
            })}
            <rect className="badge" x={mid - w / 2} y={low.y + 9} width={w} height={20} rx={4} />
            <text x={mid} y={low.y + 23} textAnchor="middle">{size}</text>
          </g>
        );
      })()}
      {/* One picked point: what it is and where. */}
      {activeTool === "select" && showNodes && !columns && selection.size === 1 && compSel.size === 0 && (() => {
        const [pi, ni] = parseKey([...selection][0]);
        const n = paths[pi]?.nodes[ni];
        if (!n || !isOn(n)) return null;
        const at = toScreen(n.x, n.y);
        const text = `${n.smooth ? t("Smooth") : t("Corner")} · \u2066${Math.round(n.x)}, ${Math.round(n.y)}\u2069`;
        const w = text.length * 6.6 + 16;
        return (
          <g className="point-badge" pointerEvents="none">
            <circle cx={at.x} cy={at.y} r={9} />
            <rect x={at.x - w / 2} y={at.y - 36} width={w} height={20} rx={4} />
            <text x={at.x} y={at.y - 22} textAnchor="middle">{text}</text>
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
        <GradientKnobs key={masterId} paint={layer.paint} colours={layer.palette ?? []} toScreen={toScreen} toWorld={toWorld} onPreview={setKnobPaint} onCommit={dragPaint} />
      )}
      {showHints && !editingBackground && tool !== "tt" && layer.hints.length > 0 && (
        <PsHintLayer hints={layer.hints} paths={paths} selected={selHints} onSelect={pickHints} onChange={setHints}
          toScreen={toScreen} toWorld={toWorld} left={x0} right={x1} disabled={!!layer.glyphLocked} active={active} />
      )}
    </svg>
  );
}
