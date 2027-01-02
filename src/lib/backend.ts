// Typed access to the Rust backend (Tauri commands).
// When the UI runs in a plain browser (`npm run dev` without Tauri) an in-memory
// mock stands in, so screens can be previewed and tested without the desktop shell.

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type PathStroke, type PenPoint, clonePaths, pathsToSvg, pointBounds, rectPath, transformPaths, type EditPath } from "./outline";
import { translateMessage } from "./i18n";
import type { ColorLabel } from "./colorLabels";
/** A metric's new value: a number, or `times × old + plus` from each layer's own value. */
export type MetricValue = number | { times: number; plus: number } | { centre: true } | { like: string };
export interface StrokeChange { stroke: Stroke; pick: number | null; width: number }
export type MetricChanges = { lsb?: MetricValue; rsb?: MetricValue; width?: MetricValue };

export type { ColorLabel } from "./colorLabels";
import { designBounds } from "./axisMap";

export interface GlyphSetInfo {
  id: string;
  name: string;
  count: number;
  /** Some of the set's characters, for the New Font preview. */
  sample: string;
}

export interface MasterInfo {
  id: string;
  name: string;
  /** The master's icon glyph drawn in this master (SMO-68). */
  icon?: MasterIcon;
}

/** A master icon: SVG path data in font units (y up) and the box to show it in. */
export interface MasterIcon {
  svg: string;
  width: number;
  ascender: number;
  descender: number;
}

/** Arrow-key steps in font units: plain, with Shift and with Ctrl (SMO-68). */
export interface KeyboardIncrements {
  small: number;
  big: number;
  huge: number;
}

export const DEFAULT_INCREMENTS: KeyboardIncrements = { small: 1, big: 10, huge: 100 };

export interface Metrics {
  ascender: number;
  capHeight: number;
  xHeight: number;
  descender: number;
  italicAngle: number;
}

/** Which strokes a shared change is about. */
export type Stroke = "upright" | "flat";

export interface SpacingSuggestion {
  name: string;
  lsb: number;
  rsb: number;
  newLsb: number;
  newRsb: number;
  /** The outline and advance as they are now. */
  svg: string;
  width: number;
}

export interface SpacingReport {
  list: SpacingSuggestion[];
  /** A monospaced font: nothing is suggested. */
  monospaced: boolean;
  /** Neither n nor o is drawn. */
  noSmall: boolean;
  /** Neither H nor O is drawn. */
  noCapitals: boolean;
}

export interface GroupSuggestion {
  group: string;
  /** The glyphs that would join it. */
  names: string[];
}

export interface GuideOutline {
  svg: string;
  width: number;
}

export interface GuideLetter {
  name: string;
  extraLayers: boolean;
  drawn: boolean;
  svg: string;
  width: number;
}

export interface GuideReport {
  /** How high the top of n reaches; null while n can't be read. */
  arch: number | null;
  /** Each letter drawn by hand and the ones made from it. */
  groups: {
    source: string;
    /** The font's glyph for the source. */
    glyph: string;
    outline: GuideOutline | null;
    /** Why nothing can be made from it yet. */
    problem: string | null;
    letters: GuideLetter[];
  }[];
}

export interface StemReport {
  current: number;
  thinnest: number;
  thickest: number;
  stems: number;
  glyphs: number;
  names: string[];
  unmatched: string[];
  /** For flat bars, the thicknesses to choose from. */
  choices: { width: number; bars: number }[];
  previews: { name: string; before: string; after: string; beforeWidth: number; afterWidth: number }[];
}

export interface DocStatus {
  revision?: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** What Undo and Redo would do in the history in use, for the Edit menu. */
  undo?: UndoStep | null;
  redo?: UndoStep | null;
  /** SMO-72: [edit number, count] of the latest edit that removed TrueType hints
   * because it renumbered their nodes. */
  ttHintsRemoved?: [number, number];
}

/** One undo step as the Edit menu names it (SMO-83): an action such as "Edit Outlines",
 * the glyph it's in, and how many glyphs a Font View group covers. */
export interface UndoStep {
  action: string;
  glyph: string | null;
  glyphs: number;
}

/** A custom glyph data file read for the open font (SMO-57). */
export interface GlyphDataFile {
  path: string;
  entries: number;
  /** Why the file was skipped, when it was. */
  error?: string;
}

export interface GlyphSummary {
  name: string;
  /** The placed image in the shown master, if any. */
  image?: LayerImage;
  unicode: string | null;
  /** Every Unicode value, the first being `unicode`. */
  unicodes: string[];
  character: string | null;
  category: string;
  subcategory: string;
  script: string;
  export: boolean;
  width: number;
  lsb: number | null;
  rsb: number | null;
  leftGroup: string | null;
  rightGroup: string | null;
  tags: string[];
  /** The name this glyph exports under when production names are used. */
  productionName?: string;
  /** The glyph's note (SMO-55). */
  note?: string;
  /** Cell badges: a metrics key out of date, review notes, hand-set glyph info. */
  metricsOutOfSync?: boolean;
  annotations?: boolean;
  customInfo?: boolean;
  /** When the glyph last changed, as `YYYY-MM-DDTHH:MM:SSZ` (SMO-55). */
  lastChange?: string;
  /** Metrics keys of the glyph's layer in the shown master (SMO-55). */
  metricsKeys?: { left?: string; right?: string; width?: string };
  /** The glyph id this glyph exports with (SMO-275); absent when it doesn't export. */
  glyphId?: number;
  /** Names of the components in the shown master's layer (SMO-275). */
  components?: string[];
  /** The glyph's colour label, and its layer's in the shown master (SMO-52). */
  colorLabel?: ColorLabel;
  layerColorLabel?: ColorLabel;
  /** Overrides set on the glyph itself (Glyphs' terms); absent means glyph data. */
  categoryOverride?: string;
  subcategoryOverride?: string;
  caseOverride?: string;
  scriptOverride?: string;
  sortName?: string;
  /** Writing direction set on the glyph; absent means automatic (from glyph data). */
  direction?: "LTR" | "RTL" | "BIDI";
  /** Vertical metrics in this master: advance, origin and sidebearings. */
  vertical?: VerticalMetricsView;
  /** SVG path data in font units, y up. Empty when the glyph has no outlines. */
  svg: string;
  /** False when this glyph's masters can't be interpolated. */
  compatible: boolean;
  /** Compatible masters that would morph badly (start points, direction, order, kinks). */
  interpolationWarnings?: boolean;
  /** A locked glyph refuses every edit and is skipped by filters. */
  locked?: boolean;
  /** Colour layers in this master, bottom to top (colour glyphs only). */
  color?: ColorLayerView[];
}

/** A glyph's vertical metrics in one master, for vertical typesetting. */
export interface VerticalMetricsView {
  advance: number;
  origin: number;
  tsb: number | null;
  bsb: number | null;
  /** True when the layer has its own vertical values (not the defaults). */
  own: boolean;
}

/** A colour stop on a gradient: position 0–1, palette index, opacity 0–1. */
export interface ColorStop {
  offset: number;
  color: number;
  alpha: number;
}

/** How a colour layer is filled. Coordinates are in font units. */
/** The file formats Save As offers (SMO-464). */
export type SaveFormat = "kernest" | "glyphs" | "glyphspackage" | "ufo";

export type Paint =
  | { type: "solid"; color: number; alpha: number }
  | { type: "linear"; start: [number, number]; end: [number, number]; stops: ColorStop[] }
  | { type: "radial"; center: [number, number]; radius: number; focus?: [number, number] | null; stops: ColorStop[] };

/** A colour layer's stroke. `left` of an outline drawn the PostScript way is inside. */
export interface ColorStroke {
  /** Palette index. */
  color: number;
  alpha: number;
  /** In font units. */
  width: number;
  align: "center" | "left" | "right";
}

/** A colour layer as drawn: its outline (SVG path data, font units, y up) and paint. */
export interface ColorLayerView {
  key: string;
  /** Empty shows as "Colour n". */
  name: string;
  svg: string;
  paint: Paint;
  stroke?: ColorStroke | null;
  /** The stroke's outline; empty without a stroke. */
  strokeSvg?: string;
}

/** A kernest:// link (SMO-75): the font to open and the glyphs to show in tabs. */
export interface KernestLink {
  path: string;
  glyphs: string[];
  /** Glyphs asked for by their exported name, such as uni01F4. */
  productions: string[];
  /** The master to show them in, by name. */
  layer: string | null;
  /** The file isn't there: say so instead of opening it. */
  missing: boolean;
}

export interface FontView {
  /** Linked files a `.kernest` font couldn't load. */
  linkWarnings?: string[];
  familyName: string;
  path: string | null;
  unitsPerEm: number;
  masters: MasterInfo[];
  masterId: string;
  metrics: Metrics;
  glyphs: GlyphSummary[];
  /** The default colour palette (CSS colours), for drawing colour glyphs. */
  palette?: string[];
  /** Saved smart and list filters for the Font View sidebar. */
  filters: GlyphFilter[];
  status: DocStatus;
}

/** One smart-filter condition. Boolean rules match when the property equals `value`. */
export type FilterRule =
  | { type: "category"; value: string }
  | { type: "subcategory"; value: string }
  | { type: "case"; value: string }
  | { type: "script"; value: string }
  | { type: "hasComponents"; value: boolean }
  | { type: "hasAnchors"; value: boolean }
  | { type: "hasUnicode"; value: boolean }
  | { type: "compatible"; value: boolean }
  | { type: "interpolationWarnings"; value: boolean }
  | { type: "export"; value: boolean }
  | { type: "metricsKeysOutOfSync"; value: boolean }
  | { type: "colorGlyph"; value: boolean }
  | { type: "smartGlyph"; value: boolean }
  | { type: "nameContains"; value: string }
  | { type: "nameStarts"; value: string }
  | { type: "nameEnds"; value: string }
  | { type: "tagsContain"; value: string }
  | { type: "pathCount" | "componentCount" | "containsComponent" | "colorLabel" | "predicate"; value: string }
  | { type: "hasHints" | "hasCorners" | "hasAnnotations" | "hasSpecialLayers" | "hasMetricsKeys" | "hasKerningGroups" | "autoAligned"; value: boolean };

/** All/Any over rules and nested groups. An empty group matches every glyph. */
export interface FilterRuleGroup {
  all: boolean;
  /** No rule may match. */
  none?: boolean;
  rules: FilterRule[];
  groups: FilterRuleGroup[];
}

/** A saved Font View filter: smart filters use `rules`, list filters use `glyphs`. */
export interface GlyphFilter {
  name: string;
  kind: "smart" | "list";
  rules?: FilterRuleGroup;
  glyphs?: string[];
  /** The sidebar folder this filter sits in (SMO-56); absent for the top level. */
  folder?: string;
}

/** A component reference: base glyph name and affine transform [xx, xy, yx, yy, dx, dy]. */
export interface ComponentEdit {
  base: string;
  transform: number[];
  /** Values on the base glyph's smart axes (smart components only). */
  smart?: Record<string, number>;
  /** Smart handles to drag on the canvas (anchors named after smart axes). */
  handles?: SmartHandle[];
  /** Whether anchors place this component; false once it is moved by hand (default true). */
  align?: boolean;
  /** The anchor it attaches to when not its plain one, such as "top_viet" (SMO-89). */
  anchor?: string;
  /** Locked (SMO-62): dragging, nudging and transforms leave it where it is. */
  locked?: boolean;
}

/** A smart handle: where an axis' anchor sits now and at the axis' ends. */
export interface SmartHandle {
  axis: string;
  at: [number, number];
  atMin: [number, number];
  atMax: [number, number];
  min: number;
  max: number;
  value: number;
  /** A Width or Height handle on the component's bounding box: the edge it moves (SMO-90). */
  edge?: "left" | "right" | "bottom" | "top";
  /** For a box handle: [value, edge position] at evenly spaced values. */
  samples?: [number, number][];
}

/** An axis of a smart glyph, such as Width 0–100. */
export interface SmartAxis {
  name: string;
  min: number;
  max: number;
}

export interface ComponentView extends ComponentEdit {
  /** Whether anchors place this component (false once it is moved by hand). */
  align: boolean;
  /** This component's resolved outline, SVG path data in font units. */
  svg: string;
  /** The base glyph's smart axes, if it is a smart glyph. */
  smartAxes?: SmartAxis[];
  /** Drawn as a placeholder: the base is missing, empty in this master, or contains this glyph. */
  placeholder?: "missing" | "empty" | "circular";
  /** Alternate anchors before it that it could attach to instead, such as "top_viet". */
  anchorChoices?: string[];
  /** The anchor it is placed on: name, x, y in font units. */
  sitsOn?: [string, number, number];
}

/** A guide line through (x, y), at `angle` degrees from horizontal. */
export interface Guide {
  x: number;
  y: number;
  angle: number;
  name?: string;
  /** The angle can't be changed by dragging or typing. */
  angleLocked?: boolean;
  /** What a layer's guide moves with when its sidebearings or width change. */
  follows?: "left" | "right" | "both";
  /** The glyphs a master's guide shows in; unset, all of them. */
  glyphs?: string;
  locked?: boolean;
  /** A measurement guide: distances to the outline are shown along it (SMO-37). */
  showMeasurement?: boolean;
}

/** The edit view's snap grid; a spacing or subdivision of 0 turns it off. */
export interface Grid {
  spacing: number;
  subdivision: number;
}

/** The reference drawing behind the outline, shaped like the foreground. */
export interface BackgroundView {
  paths: EditPath[];
  components: ComponentView[];
  componentSvg: string;
  anchors: { name: string; x: number; y: number }[];
}


/** Which parts of a layer an edit touches; all empty means the whole layer. */
export interface Selection {
  /** [path index, node index] pairs. */
  nodes: [number, number][];
  components: number[];
  anchors: string[];
}

export const EMPTY_SELECTION: Selection = { nodes: [], components: [], anchors: [] };

export type BackgroundEdit = "toBackground" | "addToBackground" | "swap" | "clear";

/** One crossing of the measure line with the outline; t is 0–1 along the line. */
export interface MeasureHit {
  x: number;
  y: number;
  t: number;
}

export interface Measurement {
  hits: MeasureHit[];
  /** Gaps between consecutive crossings, in font units. */
  distances: number[];
  /** The line's angle in degrees, and its length in font units. */
  angle: number;
  length: number;
}

/** A mark placed on an anchor: its outline (SVG path data, y up) and where it moves to. */
export interface CloudMark {
  glyph: string;
  svg: string;
  dx: number;
  dy: number;
}

export type PartGroup = "accents" | "blocks" | "ends" | "brushes";

/** A glyph made to be reused, with its picture. */
export interface PartView {
  name: string;
  group: PartGroup;
  svg: string;
  /** min x, min y, max x, max y; null while nothing is drawn. */
  bounds: [number, number, number, number] | null;
  stretches: boolean;
  /** The anchors it attaches by, without their underscore. */
  attaches: string[];
}

export interface PartSuggestion {
  name: string;
  character: string;
}

/** A stretching part at the property values asked for. */
export interface SmartStretchView {
  axes: SmartAxis[];
  poles: { key: string; values: Record<string, number>; matches: boolean }[];
  shapes: { svg: string; anchors: [number, number][] }[];
  /** min x, min y, max x, max y over every shape; null while nothing is drawn. */
  bounds: [number, number, number, number] | null;
  usedIn: { name: string; character: string | null }[];
}

export interface LayerView {
  glyph: string;
  unicode: string | null;
  masterId: string;
  metrics: Metrics;
  width: number;
  lsb: number | null;
  rsb: number | null;
  paths: EditPath[];
  components: ComponentView[];
  /** All components resolved to outlines, SVG path data in font units. */
  componentSvg: string;
  /** The outlines the engine draws for stroked paths and paths with parts (missing in the browser preview). */
  strokeSvg?: string;
  /** Paths (counting paths only) drawn by the engine rather than filled by the editor. */
  enginePaths?: number[];
  /** The layer has masks: strokeSvg is the whole masked outline. */
  engineAll?: boolean;
  /** Review notes on the canvas. */
  annotations?: Annotation[];
  /** Manual TrueType hints on this layer (SMO-72); missing when there are none. */
  ttHints?: TtHint[];
  /** The layer has interpolation curves. */
  hasCurves?: boolean;
  /** The placed image, if any. */
  image?: LayerImage | null;
  /** Drawing order of the shapes (paths and components numbered separately). */
  shapeOrder?: { kind: "path" | "component"; index: number }[];
  /** Corner, cap and segment components on this layer's paths. */
  parts?: PathPart[];
  /** Extra nodes (SMO-62): where the layer's closed paths cross. */
  extraNodes?: ExtraNode[];
  anchors: { name: string; x: number; y: number }[];
  /** Contexts of contextual anchors such as `*top`, by anchor name (SMO-50). */
  anchorContexts?: Record<string, string>;
  /** This layer's manual PostScript hints (empty means auto stems are used). */
  hints: Hint[];
  /** The automatic stem hints the master's stems produce for this layer. */
  autoHints: Hint[];
  /** What custom parameters such as `CJK Grid` draw for this glyph. */
  display?: GlyphDisplay;
  /** The master's alignment zones (bottom zones have a negative size). */
  zones?: Zone[];
  /** Metrics keys such as "=n" (left/right sidebearing, width). */
  metricsKeys: { left?: string; right?: string; width?: string };
  /** The glyph this composite takes its width and sidebearings from (its first
   * component, placed by its anchors). Typed values become =+n offsets. */
  autoMetrics?: string;
  /** Sides whose metrics key gives another value than the layer has now ("lsb", "rsb", "width"). */
  metricsOutOfSync?: string[];
  /** This glyph's smart axes, if it is a smart glyph. */
  smartAxes?: SmartAxis[];
  /** Why this glyph's masters can't be interpolated (empty when they can). */
  issues: string[];
  /** Compatible masters that would morph badly, and whether Fix can repair them. */
  interpolationWarnings?: string[];
  canFixInterpolation?: boolean;
  /** True when the whole glyph is locked against edits. */
  glyphLocked: boolean;
  /** The glyph is never autohinted. */
  noAutohint?: boolean;
  /** This master's colour layers, bottom to top, and the default palette. */
  colorLayers?: ColorLayerView[];
  palette?: string[];
  /** This layer's paint, when it is a colour layer. */
  paint?: Paint;
  stroke?: ColorStroke | null;
  /** Whether this colour layer looks different in another master. */
  paintVaries?: boolean;
  /** Local guides of this layer. */
  guides: Guide[];
  /** Global guides of this layer's master, drawn in every glyph. */
  masterGuides: Guide[];
  /** The reference drawing behind the outline, if any. */
  background?: BackgroundView;
  /** The font's snap grid, if set. */
  grid?: Grid;
  /** Arrow-key steps (missing in the browser preview: the defaults). */
  keyboardIncrements?: KeyboardIncrements;
  /** New components are placed by hand (Disable Automatic Alignment). */
  disablesAutomaticAlignment?: boolean;
  status: DocStatus;
}

export type Location = Record<string, number>;

/** A node a TrueType hint uses: [path, node] (paths counted without components). */
export type NodeRef = [number, number];

export type TtHintKind = "anchor" | "stem" | "align" | "interpolate" | "diagonal" | "delta";
export type TtRounding = "round" | "roundUp" | "roundDown" | "dontRound" | "gdiOnly";
/** How the hinted preview is meant to be drawn. */
export type TtIntent = "grayscale" | "clearType" | "directWrite";

/** A manual TrueType hint (SMO-72). `horizontal` hints move nodes up and down (y). */
export interface TtHint {
  kind: TtHintKind;
  horizontal?: boolean;
  origin: NodeRef;
  target?: NodeRef | null;
  /** An anchor's rounding direction from Glyphs ("up" or "down"). */
  direction?: string | null;
  other1?: NodeRef | null;
  other2?: NodeRef | null;
  rounding?: TtRounding;
  stem?: number | null;
  /** One of the three stems of a triple hint. */
  triple?: boolean;
  /** Glyphs keys Kernest keeps but doesn't read yet. */
  extra?: string;
}

/** A bracket layer's range on one axis: min ≤ value ≤ max; null = no limit. */
export interface AxisRange {
  tag: string;
  min?: number | null;
  max?: number | null;
}

export interface LayerInfo {
  /** Pass as `masterId` to the layer commands to edit this layer. */
  key: string;
  kind: "master" | "brace" | "bracket" | "smart" | "color" | "backup";
  label: string;
  /** A colour layer's paint. */
  paint?: Paint;
  /** The layer's colour label as RGBA. */
  labelColor?: [number, number, number, number];
  masterId: string;
  masterName: string;
  location?: Location;
  /** A smart pole's position on the glyph's properties. */
  pole?: Record<string, number>;
  bracket?: AxisRange[];
}

export interface Axis {
  name: string;
  tag: string;
  min: number;
  default: number;
  max: number;
  hidden?: boolean;
  /** avar: user → design points, sorted by user value. Empty = user == design. */
  map?: [number, number][];
  /** STAT: the named values on this axis, in user coordinates. Empty = no names. */
  labels?: AxisValue[];
}

/** One STAT axis value label. Values are in user coordinates, as in the exported font. */
export interface AxisValue {
  name: string;
  value: number;
  /** Optional range of user values this label covers (a format 2 axis value). */
  min?: number | null;
  max?: number | null;
  /** Whether apps may leave this name out of a style name (e.g. "Regular"). */
  elidable?: boolean;
  /** A linked user value (a format 3 axis value), e.g. Bold linking to Regular. */
  linkedValue?: number | null;
}

/** A Glyphs custom parameter kept from the source; `value` is Glyphs syntax. */
export interface CustomParameter {
  name: string;
  value: string;
  disabled?: boolean;
}

/** A note or correction mark on a layer. */
/** How a node travels from one master to the next one up an axis (see Rust `hoi::HoiKind`). */
export type HoiKind =
  | { type: "through"; x: number; y: number }
  | { type: "handles"; a: [number, number]; b: [number, number] }
  | { type: "rotation"; center: [number, number]; turn?: "auto" | "clockwise" | "counterclockwise" };

/** One node's interpolation curve along one axis, kept on the lower master. */
export interface HoiCurve {
  axis: string;
  path: number;
  node: number;
  kind: HoiKind;
}

/** What the interpolation-curve tool shows for one master layer and axis. */
export interface HoiView {
  axes: string[];
  axis: string;
  upName?: string | null;
  downName?: string | null;
  /** Node positions per path in the next master up / down (null when not compatible). */
  up?: [number, number][][] | null;
  down?: [number, number][][] | null;
  curves: HoiCurve[];
}

export interface Annotation {
  kind: "text" | "arrow" | "circle" | "plus" | "minus";
  x: number;
  y: number;
  text?: string;
  /** Arrow direction in degrees (0 points right). */
  angle?: number;
  /** Text box width or circle diameter; 0 means the default. */
  size?: number;
}

/** An image placed on a layer, positioned by its bottom-left corner. */
export interface LayerImage {
  path: string;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  angle?: number;
  /** [x, y, width, height] in image points from the bottom-left corner. */
  crop?: [number, number, number, number] | null;
  locked?: boolean;
  /** How far the editor fades it, in percent; 45 when absent. */
  fade?: number;
}

/** The picture of a layer image, for drawing. */
/** A glyph's sbix bitmap (kind "bitmap") or SVG drawing (kind "svg"), placed in font units. */
export interface GlyphPicture {
  kind: "bitmap" | "svg";
  /** Pixel size, for bitmaps (0 for the SVG). */
  ppem: number;
  path: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The SVG's scale (1 for bitmaps). */
  scale: number;
  dataUrl: string | null;
  file: string;
}

export interface InstallReport {
  /** Styles now available in other apps. */
  installed: string[];
  report: ExportReport;
}

export interface ExportDestination {
  id: "user-fonts" | "adobe" | "web-preview";
  path: string;
  exists: boolean;
}

/** What Kerning › Compress or Clean Up changed. */
export interface KernTidy {
  moved: number;
  removed: number;
  kept: number;
}

export interface ImageData {
  dataUrl: string | null;
  width: number;
  height: number;
  file: string;
}

/** A corner, cap or segment component placed on a path node. */
export interface PathPart {
  kind: "corner" | "cap" | "segment";
  glyph: string;
  path: number;
  node: number;
  scale?: [number, number];
  align?: "out" | "in" | "middle" | "unaligned";
  fit?: boolean;
  /** Corner only: on the extra node where this path's segment ending at `node`
   *  crosses path `crossing[0]`'s segment ending at node `crossing[1]` (SMO-62). */
  crossing?: [number, number];
}

/** Where two closed paths cross (Glyphs' extra node): segment ends and position. */
export interface ExtraNode {
  path: number;
  node: number;
  path2: number;
  node2: number;
  x: number;
  y: number;
}

/** OpenType line spacing and underline values; a missing one is worked out on export. */
export interface VerticalMetrics {
  typoAscender?: number | null;
  typoDescender?: number | null;
  typoLineGap?: number | null;
  hheaAscender?: number | null;
  hheaDescender?: number | null;
  hheaLineGap?: number | null;
  winAscent?: number | null;
  winDescent?: number | null;
  underlineThickness?: number | null;
  underlinePosition?: number | null;
}

/** Delta steps (eighths of a pixel) by design location, then by ppem. */
export type TtDeltas = Record<string, Record<string, number>>;

export interface TtZone {
  name: string;
  position: number;
  size: number;
  align?: string | null;
  filter?: string | null;
  deltas?: TtDeltas;
}

export interface TtStem {
  name: string;
  horizontal: boolean;
  width: number;
  filter?: string | null;
  deltas?: TtDeltas;
}

export interface MasterView {
  ttZones?: TtZone[] | null;
  ttStems?: TtStem[] | null;
  deltaKey?: string;
  id: string;
  name: string;
  location: Location;
  metrics: Metrics;
  alignmentZones: Zone[];
  stems: Stem[];
  /** Missing in the browser preview. */
  vertical?: VerticalMetrics;
  /** Glyphs custom parameters set on this master. */
  customParameters?: CustomParameter[];
  /** Glyphs' stock icon name, kept for Save As .glyphs (SMO-68). */
  iconName?: string | null;
  /** The glyph the master's icon is drawn from. */
  iconGlyph?: string | null;
}

/** A current glyph whose incoming layer from another font can't interpolate. */
export interface ForeignGlyphIssue {
  glyph: string;
  issues: string[];
}

/** What adding one master from another font would do, shown before committing. */
export interface ForeignMasterPreview {
  masterId: string;
  name: string;
  location: Location;
  /** Glyphs the source master has a layer for. */
  glyphCount: number;
  /** Current glyphs that also exist in the source master. */
  matched: number;
  /** Current glyphs the source lacks; they become empty layers. */
  missing: string[];
  incompatible: ForeignGlyphIssue[];
}

/** The result of adding a master from another font: the new info and the empty-layer glyphs. */
export interface AddMasterFromResult {
  info: FontInfo;
  missing: string[];
}

/** One differing Font Info or metrics field; `field` is a stable label key. */
export interface FieldDiff {
  field: string;
  current: string;
  other: string;
}

/** A master present on one side only, or whose metrics differ. */
export interface MasterDiff {
  name: string;
  onlyIn?: "current" | "other";
  metrics: FieldDiff[];
}

/** A glyph present on one side only, or whose structure, outline or width differs. */
export interface GlyphDiff {
  name: string;
  onlyIn?: "current" | "other";
  paths?: [number, number];
  nodes?: [number, number];
  components?: [number, number];
  width?: [number, number];
  /** Same structure, but points or components sit elsewhere (SMO-64). */
  outline?: boolean;
}

/** A kerning pair with differing values, or present on one side only. */
export interface KernDiff {
  direction?: KernDirection;
  /** The master it differs in (the current side's name). */
  master: string;
  left: string;
  right: string;
  current?: number;
  other?: number;
}

/** A feature, lookup or the prefix whose code differs (SMO-64). */
export interface FeatureDiff {
  name: string;
  onlyIn?: "current" | "other";
  current?: string;
  other?: string;
}

/** One side of a glyph in the compare report, to draw. */
export interface CompareSide {
  svg: string;
  width: number;
  ascender: number;
  descender: number;
}

/** S42 · The compare-fonts report window payload. */
export interface CompareView {
  /** The master each side's glyphs were read from; "" for another font's. */
  currentId?: string;
  otherId?: string;
  fileName: string;
  familyName: string;
  /** "fonts": the open font and a file; "masters": two masters of the open font. */
  mode: "fonts" | "masters";
  currentLabel: string;
  otherLabel: string;
  features: FeatureDiff[];
  /** Set when units per em differ: the other side was scaled by it. */
  scale?: number;
  info: FieldDiff[];
  masters: MasterDiff[];
  glyphs: GlyphDiff[];
  kerning: KernDiff[];
}

/** SMO-28 · Glyph processing for one export (Glyphs' parameters); lists take * and ? wildcards. */
export interface GlyphProcessing {
  /** Only these glyphs are exported ("Keep Glyphs"). */
  keepGlyphs?: string[];
  /** Glyphs whose components become outlines ("Decompose Glyphs"). */
  decomposeGlyphs?: string[];
  /** Every component becomes outlines ("Decompose Components in Variable Font"). */
  decomposeComponents?: boolean;
  /** Filters run before overlaps are removed ("PreFilter"), e.g. RoundCorner;20. */
  preFilters?: string[];
  /** Filters run after overlaps are removed ("Filter"). */
  filters?: string[];
  /** Overlaps stay even when the export removes them ("Remove Overlap" off). */
  keepOverlaps?: boolean;
}

export interface Instance extends GlyphProcessing {
  name: string;
  location: Location;
  export?: boolean;
  /** OS/2 weight class (100–900); unset means automatic from the location. */
  weightClass?: number;
  /** OS/2 width class (1–9); unset means automatic from the location. */
  widthClass?: number;
  /** Style linking: this instance is the bold/italic of the `base` instance. */
  styleLink?: StyleLink;
  /** Glyph swaps at export: each pair trades drawings ("Rename Glyphs"). */
  renameGlyphs?: [string, string][];
  /** Glyphs left out of this export ("Remove Glyphs"). */
  removeGlyphs?: string[];
  /** This instance's own family name; unset means the font's family name. */
  familyName?: string;
  /** Family names in other languages, by Glyphs language tag ("DEU", "JAN"…). */
  localizedFamilyNames?: Record<string, string>;
  /** Masters (by name) this instance is interpolated without ("Disable Masters"). */
  disabledMasters?: string[];
  /** False exports this instance without TrueType autohinting ("Autohint"); unset means hinted. */
  autohint?: boolean;
  /** Export-specific feature code (Replace Feature, Remove Features…), applied in order. */
  featureParameters?: CustomParameter[];
  /** Naming overrides (Glyphs naming parameters); omitted when none are set. */
  names?: NameOverrides;
  /** OS/2 and post parameters of its own (fsType, panose…), winning over the master's and font's. */
  customParameters?: CustomParameter[];
}

/** An instance's naming overrides; unset fields use the names export derives. */
export interface NameOverrides {
  /** nameID 6 and the CFF FontName. */
  postscriptFontName?: string;
  /** nameID 4, the full font name. */
  fullName?: string;
  /** nameID 18, the Mac compatible full name. */
  compatibleFullName?: string;
  /** nameID 1, the family name for style linking. */
  styleMapFamilyName?: string;
  /** Output file name without extension. */
  fileName?: string;
  /** Name records set by hand ("Name Table Entry"). */
  records?: NameRecord[];
  /** Axis tags whose STAT label at this instance's location is elidable ("Elidable STAT Axis Value Name"). */
  elidableStatAxes?: string[];
  /** The axis whose STAT entry takes this instance's style name ("Style Name as STAT entry"). */
  styleNameStatAxis?: string;
}

/** One name table record. */
export interface NameRecord {
  nameId: number;
  platformId: number;
  encodingId: number;
  languageId: number;
  value: string;
}

/** A record in Glyphs' "Name Table Entry" syntax, as short as its ids allow. */
export function nameRecordText(r: NameRecord): string {
  const ids = r.platformId === 3 && r.encodingId === 1 && r.languageId === 0x409 ? `${r.nameId}`
    : r.platformId === 1 && r.encodingId === 0 && r.languageId === 0 ? `${r.nameId} 1`
    : `${r.nameId} ${r.platformId} ${r.encodingId} ${r.languageId}`;
  return `${ids}; ${r.value}`;
}

/** A virtual master: a named location only glyphs with intermediate layers there use. */
export interface VirtualMaster {
  name: string;
  location: Location;
}

export interface NewFontSetup {
  familyName: string;
  glyphSets: string[];
  unitsPerEm?: number;
  metrics?: Metrics;
  axes?: Axis[];
  masters?: { name: string; location: Location }[];
  instances?: Instance[];
}

export interface StyleLink {
  bold: boolean;
  italic: boolean;
  /** The instance this one is the bold/italic of (empty for a regular family). */
  base: string;
}

/** One named variable font built from a subset of the family's axes and glyphs. */
export interface VariableFontSetting extends GlyphProcessing {
  name: string;
  fileName: string;
  /** Per-axis user-range restrictions; an absent bound uses the full axis range. Omitted when empty. */
  axes?: VariableAxisSubset[];
  /** This variable font's own [user, design] mapping points by axis tag ("Axis Mappings"); an axis not listed uses the font's. */
  axisMappings?: Record<string, [number, number][]>;
  /** Glyphs to include (empty = all); components are pulled in automatically. Omitted when empty. */
  glyphs?: string[];
  renameGlyphs?: [string, string][];
  removeGlyphs?: string[];
  /** Masters (by name) left out ("Disable Masters"); the axes shrink to the rest. */
  disabledMasters?: string[];
  /** The variable font's own family name; unset uses the font's. */
  familyName?: string;
  /** Name records set by hand for this variable font. */
  nameRecords?: NameRecord[];
  /** Export-specific feature code (Replace Feature, Remove Features…), applied in order. */
  featureParameters?: CustomParameter[];
  /** The master (by name) this variable font uses as its default ("Variable Font Origin"); unset keeps the font's default master. */
  origin?: string;
  /** Whether export writes a STAT table ("Export STAT Table"); unset means yes. */
  exportStat?: boolean;
}

export interface VariableAxisSubset {
  tag: string;
  min?: number | null;
  max?: number | null;
}

/** The naming fields on Font Info › General. Empty strings clear a field. */
export interface FontNames {
  designer: string;
  designerUrl: string;
  manufacturer: string;
  manufacturerUrl: string;
  copyright: string;
  vendorId: string;
  license: string;
  licenseUrl: string;
  description: string;
  trademark: string;
  sampleText: string;
}

export const EMPTY_NAMES: FontNames = {
  designer: "", designerUrl: "", manufacturer: "", manufacturerUrl: "", copyright: "",
  vendorId: "", license: "", licenseUrl: "", description: "", trademark: "", sampleText: "",
};

/** TrueType autohinting settings (ttfautohint options). */
export interface Hinting {
  /** Smallest and largest text sizes, in pixels per em, that get hinting. */
  rangeMin: number;
  rangeMax: number;
  /** Up to this size the x-height is rounded up; 0 turns it off. */
  increaseXHeight: number;
  /** Hint composite glyphs as a whole. */
  hintComposites: boolean;
  /** Above this size no hinting runs (-G); unset is 200, 0 means no limit. */
  hintingLimit?: number;
  /** Stem width for glyphs the hinter can't measure (-H); unset uses the first horizontal stem. */
  fallbackStemWidth?: number;
  /** Stem width mode for grayscale, GDI and DirectWrite (-a), such as "qsq". */
  stemWidthMode?: string;
  /** Script for glyphs no script covers (-D), such as "latn". */
  defaultScript?: string;
  /** Fallback script (-f); unset is none. */
  fallbackScript?: string;
  /** Sizes where the x-height isn't snapped (-X), such as "8-12, 15"; unset is automatic. */
  xHeightSnappingExceptions?: string;
  /** Blue zones for usWinAscent/Descent (-W). */
  windowsCompatibility?: boolean;
  /** Hint as a symbol font (-s). */
  symbol?: boolean;
  /** Let the hinter move components (-p). */
  adjustSubglyphs?: boolean;
  /** Scale fallback-script glyphs instead of hinting them (-S). */
  fallbackScaling?: boolean;
  /** Add the TTFA table (-t). */
  ttfaTable?: boolean;
  /** Leave the hinter's details out of the version string (-n). */
  noInfo?: boolean;
  /** The font's own choice; absent leaves it to each export's tick. */
  sharpness?: Sharpness;
}

/** One gasp range: sizes up to `maxPpem` use `flags` (1 gridfit, 2 grayscale, 4 symmetric gridfit, 8 symmetric smoothing). */
export interface GaspRange {
  maxPpem: number;
  flags: number;
}

export type Sharpness = "automatic" | "byHand" | "off";

export const DEFAULT_HINTING: Hinting = { rangeMin: 8, rangeMax: 50, increaseXHeight: 14, hintComposites: false };

/** An alignment zone: `position` is the flat edge, `size` the overshoot
 * (positive = a top zone, negative = a bottom zone; the baseline zone is 0, negative). */
export interface Zone {
  position: number;
  size: number;
}

/** A standard stem width used for hinting. */
export interface Stem {
  name: string;
  horizontal: boolean;
  value: number;
}

/** A manual PostScript hint on a layer. Width 0 makes it a ghost hint;
 * `ghostTop` then picks the edge (top/right when true, bottom/left when false). */
export interface Hint {
  horizontal: boolean;
  position: number;
  width: number;
  ghostTop?: boolean;
  /** The node on the stem's lower or left edge; the hint follows it. */
  origin?: NodeRef;
  /** The node on the other edge. */
  target?: NodeRef;
}

/** PostScript blue zone controls (CFF Private DICT). */
export interface PsHinting {
  blueScale: number;
  blueShift: number;
  blueFuzz: number;
  /** FamilyBlues: bottom/top pairs for the family's top zones and baseline. */
  familyBlues?: number[];
  /** FamilyOtherBlues: bottom/top pairs below the baseline. */
  familyOtherBlues?: number[];
  /** StemSnapH in place of the masters' horizontal stems. */
  stemSnapH?: number[];
  /** StemSnapV in place of the masters' vertical stems. */
  stemSnapV?: number[];
  /** Flex hints for shallow curve pairs in OTF exports (SMO-71). */
  flex?: boolean;
}

export const DEFAULT_PS_HINTING: PsHinting = { blueScale: 0.039625, blueShift: 7, blueFuzz: 1 };

/** One character in the pixel preview, at one size. Paths are SVG data in pixels, y down, baseline at 0. */
export interface PixelGlyph {
  ch: string;
  name: string;
  advance: number;
  hinted: string;
  unhinted: string;
}

export interface PixelSize {
  ppem: number;
  glyphs: PixelGlyph[];
}

/** One glyph hinted at one size, for the TrueType Instructor's preview (SMO-72). */
export interface TtPreview {
  ppem: number;
  unitsPerEm: number;
  /** Advance width in pixels. */
  advance: number;
  /** SVG path data in pixels, y down, baseline at 0. */
  hinted: string;
  /** Why hinting could not be applied (the outline is then unhinted). */
  problem: string;
}

/** The Instructor's waterfall: the glyph hinted at each size. */
export interface TtWaterfall {
  unitsPerEm: number;
  /** The unhinted outline in font units, y down. */
  unhinted: string;
  sizes: { ppem: number; advance: number; hinted: string }[];
  problem: string;
}

export interface PixelPreview {
  unitsPerEm: number;
  sizes: PixelSize[];
  /** Why hinting could not be applied (empty when it could); hinted then shows unhinted. */
  problem: string;
  status: DocStatus;
}

/** A CID-keyed font's collection and how many glyphs its imported mapping names. */
export interface CidView {
  registry: string;
  ordering: string;
  supplement: number;
  /** Glyph names in the imported mapping (0: none). */
  mapped: number;
  /** Identity orderings number glyphs by glyph id and need no mapping. */
  identity: boolean;
}

/** A vertical metric with a name and the glyphs it is for (SMO-492). */
export interface NamedMetric {
  name: string;
  filter?: string;
  /** By master id. */
  values: Record<string, Zone>;
}

/** The Dimensions notepad (SMO-482): master id → script → field name → note. */
export type Dimensions = Record<string, Record<string, Record<string, string>>>;

/** What the Dimensions and Fit Curve palettes show. */
export interface PaletteInfo {
  /** `color` and `colorDark` are the master's "Master Color" (#rrggbbaa). */
  masters: { id: string; name: string; stems: Stem[]; color?: string; colorDark?: string; stroke?: string; strokeDark?: string }[];
  dimensions: Dimensions;
  /** From the font's `Fit Curve Panel Settings` parameter, if it has one. */
  fitRange: [number, number] | null;
  status: DocStatus;
}

export interface FontInfo {
  /** Missing in the browser preview. */
  namedMetrics?: NamedMetric[];
  stemFilters?: Record<string, string>;
  deltaMasterId?: string | null;
  /** The font's own TTFZones: its family zones. */
  ttFamilyZones?: TtZone[] | null;
  familyName: string;
  /** By Glyphs language tag; missing in the browser preview. */
  localizedFamilyNames?: Record<string, string>;
  unitsPerEm: number;
  versionMajor: number;
  versionMinor: number;
  names: FontNames;
  /** When the font was made (head.created), in UTC like "2026-01-01T00:00:00Z"; null: the export time. */
  date?: string | null;
  /** Designer notes, saved with the font but never exported. */
  notes: string;
  axes: Axis[];
  masters: MasterView[];
  instances: Instance[];
  /** Extra variable fonts to export from this family, beyond the full one. */
  variableFonts: VariableFontSetting[];
  exportPresets: ExportPreset[];
  /** TrueType autohinting settings. */
  hinting: Hinting;
  /** TTFAutohint control instructions, applied to TrueType exports. */
  controlInstructions: string;
  /** PostScript blue zone controls. */
  psHinting: PsHinting;
  /** The gasp table for TrueType exports; empty leaves it to the autohinter. */
  gasp: GaspRange[];
  /** Write a legacy kern table into static fonts ("Export kern Table"). */
  exportKernTable: boolean;
  /** CID-keyed font settings (SMO-59); null exports a name-keyed CFF. */
  cid: CidView | null;
  /** Collections offered in Font Info, such as Adobe-Japan1-7. */
  cidPresets: string[];
  /** The edit view's snap grid, if set. */
  grid: Grid | null;
  /** Arrow-key steps (SMO-68). */
  keyboardIncrements: KeyboardIncrements;
  /** Components added from now on are placed by hand. */
  disablesAutomaticAlignment: boolean;
  /** The glyph names are the exported names; production names aren't used. */
  disablesNiceNames: boolean;
  /** The format version .glyphs files are written in: 2 or 3 (SMO-464). */
  glyphsVersion: number;
  /** Applications use the typo metrics for line spacing (OS/2 fsSelection bit 7). */
  useTypoMetrics: boolean;
  /** Source parameters Kernest keeps but doesn't use (written back to .glyphs). */
  customParameters: CustomParameter[];
  /** Problems with the OS/2 and post parameters that export would report (SMO-27). */
  os2Warnings?: string[];
  /** Virtual masters: named locations used only by glyphs with intermediate layers there. */
  virtualMasters: VirtualMaster[];
  /** Number values for feature tokens ($padding): by name, then by master id. */
  numbers: Record<string, Record<string, number>>;
  /** Colour palettes (CSS colours #rrggbbaa); every palette has the same length. */
  palettes: string[][];
  /** Per-master palette overrides keyed by master id; empty means none. */
  masterPalettes: Record<string, string[][]>;
  defaultMasterId: string;
  /** The working glyph order; export follows it (.notdef always first). */
  glyphOrder: string[];
  /** Design-space problems that block interpolation or export. */
  warnings: string[];
  /** Number of glyphs whose masters can't be interpolated. */
  incompatible: number;
  status: DocStatus;
}

export interface UndoResult {
  kind: "layer" | "kerning" | "groups" | "font";
  glyph: string | null;
  masterId: string | null;
  status: DocStatus;
}

export type MetricName = "lsb" | "rsb" | "width";

/** Which sides of a pair are kerned as groups ("group") or as the glyph itself. */
export type KernMode = "group" | "leftException" | "rightException" | "exception";

export type TextItem =
  | {
      type: "glyph";
      name: string;
      unicode: string | null;
      /** Drawn from the default master because its masters can't be interpolated. */
      incompatible: boolean;
      width: number;
      lsb: number | null;
      rsb: number | null;
      leftGroup: string | null;
      rightGroup: string | null;
      topGroup: string | null;
      bottomGroup: string | null;
      /** Resolved right to left by the bidi algorithm, for laying the line out. */
      rtl: boolean;
      /** Vertical advance and origin height (font units), for vertical text. */
      vAdvance: number;
      vOrigin: number;
      tsb: number | null;
      bsb: number | null;
      /** Cursive attachment anchors, when the glyph has them. */
      entry?: [number, number] | null;
      exit?: [number, number] | null;
      /** Kerning with the next glyph on the line (none between directions). */
      kern: number;
      kernKind: "group" | "exception" | null;
      kernLeft: string | null;
      kernRight: string | null;
      /** Metrics keys on the current master (absent when none). */
      metricsKeys?: { left?: string; right?: string; width?: string };
      svg: string;
      /** Colour layers, bottom to top (colour glyphs only). */
      color?: ColorLayerView[];
    }
  | { type: "missing"; text: string; rtl: boolean };

/** A text tab's writing direction. */
export type TextDirection = "ltr" | "rtl" | "vertical";

/** Editor drawing asked for by custom parameters; grids are [columns, rows]. */
export interface GlyphDisplay {
  cjkGrid?: [number, number];
  cjkGuides?: number[];
  designGrid?: [number, number];
  shoulderHeight?: number;
  smallCapHeight?: number;
  background?: string;
  backgroundDark?: string;
}

export interface TextLayout {
  lines: TextItem[][];
  metrics: Metrics;
  /** `Preview Ascender`, `Preview Descender` and `EditView Line Height`. */
  previewAscender?: number;
  previewDescender?: number;
  lineHeight?: number;
  /** The default colour palette, for drawing colour glyphs. */
  palette?: string[];
  status: DocStatus;
}

export interface KernPair {
  left: string;
  right: string;
  value: number;
}

/** Which of the font's three kerning tables; it matches the text direction. */
export type KernDirection = "ltr" | "rtl" | "vertical";
/** A glyph's kerning groups, by the edge each is for. */
export type GroupSide = "left" | "right" | "top" | "bottom";

export interface KerningList {
  pairs: KernPair[];
  groups: string[];
  /** Glyphs in each group when it is the first side of a pair (which of their
   * groups that is depends on the direction). */
  leftMembers?: Record<string, string[]>;
  /** Glyphs in each group when it is the second side of a pair. */
  rightMembers?: Record<string, string[]>;
  status: DocStatus;
}

/** A problem in the hand-written feature text, at a 1-based line and column. */
export interface FeatureDiagnostic {
  line: number;
  column: number;
  message: string;
}

export interface FeaturesView {
  /** The designer's hand-written feature code. */
  text: string;
  /** The code generated from the automatic features that are switched on. */
  generated: string;
  automatic: string[];
  /** Every feature Kernest could generate from the glyph names, in the order they are generated. */
  available: string[];
  /** Available features neither on nor switched off: what Update would switch on. */
  pending: string[];
  /** Features the designer wrote by hand (never generated). */
  handwritten: string[];
  /** Automatic features, and kern or mark, that are switched off. */
  off: string[];
  /** The characters of one kerned pair. */
  kernPair: [string, string] | null;
  hasKerning: boolean;
  /** Whether an accent has an anchor to attach by. */
  hasAnchors: boolean;
  diagnostics: FeatureDiagnostic[];
  status: DocStatus;
}

/** One entry of the feature Snippets menu (SMO-24). */
export interface FeatureSnippet {
  title: string;
  code: string;
  /** The FeatureSnippets file it came from; "" for Kernest's own. */
  source: string;
  /** The heading it is listed under. */
  group?: string;
  /** Why that file couldn't be read; the entry then has no code. */
  error?: string | null;
}

/** What importing a .fea file would change, shown before applying. */
export interface FeatureImportPreview {
  added: string[];
  replaced: string[];
  diagnostics: FeatureDiagnostic[];
}

/** One shaped glyph in the text view's feature preview. */
export interface ShapedGlyph {
  name: string;
  svg: string;
  color?: ColorLayerView[];
  advance: number;
  /** Vertical advance (negative: down), for vertical text. */
  yAdvance: number;
  xOffset: number;
  yOffset: number;
  /** Byte offset in the line's text, for caret placement. */
  cluster: number;
}

export interface ShapedView {
  lines: ShapedGlyph[][];
  metrics: Metrics;
  palette?: string[];
  status: DocStatus;
}

export interface ExportedFile {
  path: string;
  kind: "variable" | "static";
  format: "ttf" | "otf" | "woff2" | "woff";
  style: string;
  bytes: number;
}

export interface ExportReport {
  files: ExportedFile[];
  /** Targets that could not be built, with the reason. */
  problems: string[];
  /** Things worth a look in fonts that were built. */
  warnings: string[];
}

export interface AddGlyphsResult {
  kept?: string[];
  added: string[];
  /** Already in the font (same name or code point). */
  skipped: string[];
  status: DocStatus;
  /** Glyphs built from their parts on request. */
  built: number;
}

export interface RenameResult {
  status: DocStatus;
  /** Feature-code lines the rename rewrote, shown as a warning. */
  changedFeatureLines: string[];
}

/** Accents to build in the same undo step as adding. */
export interface Compose {
  added: boolean;
  existing: string[];
  replace: boolean;
}

/** One glyph the Add glyphs screen would add or build. */
export interface BrowseRow {
  name: string;
  codepoint: number | null;
  typed: boolean;
  recipe: boolean;
  inFont: boolean;
  empty: boolean;
  category: string;
  script: string;
  parts: string[] | null;
}

export interface Browse {
  rows: BrowseRow[];
  sets: { id: string; name: string; count: number; missing: number }[];
}

export interface LanguageCoverage {
  language: string;
  sets: string[];
  present: number;
  total: number;
}

export interface MissingGlyph {
  name: string;
  unicode: string;
}

/** One anchor's move, in font units. */
export interface AnchorMove {
  name: string;
  dx: number;
  dy: number;
}

export interface DefaultAnchorsResult {
  /** How many of the named glyphs received anchors. */
  updated: number;
  status: DocStatus;
}

export interface CompositesResult {
  built: string[];
  /** No recipe, missing parts, or already drawn. */
  skipped: string[];
  status: DocStatus;
}

export interface ImportResult {
  view: FontView;
  /** What was left out or changed while converting. */
  warnings: string[];
  /** The file or package that was imported. */
  source: string;
  /** Save writes back to `source`. */
  inPlace?: boolean;
}

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface Backend {
  glyphSets(): Promise<GlyphSetInfo[]>;
  newFont(setup: NewFontSetup): Promise<FontView>;
  openSample(): Promise<FontView>;
  openFont(path: string): Promise<FontView>;
  saveFont(path?: string): Promise<string>;
  closeFont(): Promise<void>;
  fontView(masterId?: string): Promise<FontView>;
  /** Lines up contour order, direction and start points with the default master. */
  fixInterpolation(glyph: string): Promise<{ changed: number; status: DocStatus }>;
  /** Every glyph's safe fixes, as one undo step. */
  fixAllInterpolation(): Promise<{ changed: number; status: DocStatus }>;
  glyphLayer(glyph: string, masterId: string): Promise<LayerView>;
  /** Replaces outlines and width; components are replaced too when given. */
  /** `together`: the other masters' points move as far as these did. */
  updateLayer(glyph: string, masterId: string, width: number, paths: EditPath[], components?: ComponentEdit[], together?: boolean): Promise<LayerView>;
  /** "shift" moves the outlines sideways by `value` inside the same width. */
  setMetric(glyph: string, masterId: string, metric: MetricName | "shift", value: number): Promise<LayerView>;
  /** One master's upright stems in one glyph, undone from the glyph's tab. */
  setMasterStem(glyph: string, masterId: string, width: number): Promise<LayerView>;
  /** Replaces a layer's manual PostScript hints (empty restores the auto stems). */
  setGlyphHints(glyph: string, masterId: string, hints: Hint[]): Promise<LayerView>;
  /** The automatic stem hints for a layer. */
  autohintGlyph(glyph: string, masterId: string): Promise<Hint[]>;
  /** Keeps a glyph out of PostScript autohinting. */
  setGlyphNoAutohint(glyph: string, masterId: string, noAutohint: boolean): Promise<LayerView>;
  /** Picks the undo history: the glyph's own in its Edit View tab (a name), the font's otherwise (null). */
  setUndoContext(glyph: string | null): Promise<DocStatus>;
  undo(): Promise<UndoResult | null>;
  redo(): Promise<UndoResult | null>;
  /** Lays out text for a master, or at an interpolated `location` (axis tag → value). */
  textLayout(text: string, masterId: string, location?: Location, direction?: TextDirection): Promise<TextLayout>;
  /** Kerns two glyphs; `mode` decides whether their groups or the glyphs are kerned. 0 removes the pair. */
  setGlyphKerning(masterId: string, left: string, right: string, mode: KernMode, value: number, direction?: KernDirection): Promise<{ left: string; right: string; value: number; status: DocStatus }>;
  kerningList(masterId: string, direction?: KernDirection): Promise<KerningList>;
  /** Sets a pair by its sides (glyph names or @groups). 0 removes the pair. */
  setKerningPair(masterId: string, left: string, right: string, value: number, direction?: KernDirection): Promise<DocStatus>;
  setGlyphGroups(glyph: string, leftGroup: string | null, rightGroup: string | null): Promise<DocStatus>;
  setGlyphVerticalGroups(glyph: string, topGroup: string | null, bottomGroup: string | null): Promise<DocStatus>;
  fontInfo(): Promise<FontInfo>;
  setFontInfo(familyName: string, unitsPerEm: number, versionMajor: number, versionMinor: number): Promise<FontInfo>;
  /** Sets the naming fields (Font Info › General). */
  setFontNames(names: FontNames): Promise<FontInfo>;
  /** Font Info › Date (SMO-32); null or "" clears it. */
  setFontDate(date: string | null): Promise<FontInfo>;
  /** Sets the designer notes (saved, never exported). */
  setNotes(text: string): Promise<FontInfo>;
  /** The Features editor: hand-written text, generated code and diagnostics. */
  features(): Promise<FeaturesView>;
  setFeatures(text: string): Promise<FeaturesView>;
  setAutomaticFeatures(automatic: string[]): Promise<FeaturesView>;
  /** Switches the kerning or accent positioning written at export. */
  setBuiltInFeature(tag: "kern" | "mark", on: boolean): Promise<FeaturesView>;
  /** Features › Update: switches on every newly available automatic feature, except those switched off. */
  updateFeatures(): Promise<FeaturesView>;
  /** The order the generated features are written in (dragged in the list). */
  setFeatureOrder(order: string[]): Promise<FeaturesView>;
  /** Kernest's snippets plus FeatureSnippets*.json/.plist files in the Kernest data folder. */
  featureSnippets(): Promise<FeatureSnippet[]>;
  showSnippetFolder(): Promise<void>;
  /** Warnings for export-specific feature code parameters against the font's code; empty when all apply. */
  checkFeatureParameters(parameters: CustomParameter[]): Promise<string[]>;
  /** Warnings for an export's glyph processing (renames, patterns, filters); empty when all apply. */
  checkGlyphProcessing(renameGlyphs: [string, string][], removeGlyphs: string[], processing: GlyphProcessing): Promise<string[]>;
  previewFeatureImport(path: string): Promise<FeatureImportPreview>;
  importFeatures(path: string): Promise<FeaturesView>;
  /** Shapes text with feature settings like "ss01=1" against a compiled preview. */
  shapeText(text: string, masterId: string, location?: Location, features?: string[], direction?: TextDirection, language?: string): Promise<ShapedView>;
  /** Hinted and unhinted outlines of text at pixel sizes, for the edit view's pixel preview. */
  pixelPreview(text: string, masterId: string, location: Location | undefined, sizes: number[]): Promise<PixelPreview>;
  setAxes(axes: Axis[]): Promise<FontInfo>;
  /** Sets the TrueType autohinting settings. */
  setHinting(hinting: Hinting): Promise<FontInfo>;
  /** Replaces a master's alignment zones (Font Info › Masters). */
  setAlignmentZones(masterId: string, zones: Zone[]): Promise<FontInfo>;
  /** Replaces a master's standard stems (Font Info › Masters). */
  setStems(masterId: string, stems: Stem[]): Promise<FontInfo>;
  /** Sets the TTFAutohint control instructions (empty clears them). */
  setControlInstructions(text: string): Promise<FontInfo>;
  /** Sets or clears (null restores defaults) the PostScript blue zone controls. */
  setPsHinting(ps: PsHinting | null): Promise<FontInfo>;
  setGasp(gasp: GaspRange[]): Promise<FontInfo>;
  /** Sets (or clears, with null) the edit view's snap grid. */
  setGrid(grid: Grid | null): Promise<FontInfo>;
  /** Sets the arrow-key steps (SMO-68). */
  setKeyboardIncrements(increments: KeyboardIncrements): Promise<FontInfo>;
  /** Disable Automatic Alignment and Disable Nice Names (SMO-68). */
  setOtherSwitches(noAlignment: boolean, noNiceNames: boolean): Promise<FontInfo>;
  /** The format version .glyphs files are written in (SMO-464). */
  setGlyphsVersion(version: number): Promise<FontInfo>;
  /** Sets (or clears, with null) the glyph a master's icon is drawn from (SMO-68). */
  setMasterIcon(masterId: string, glyph: string | null): Promise<FontInfo>;
  /** Replaces a master's global guides, drawn in every glyph of that master. */
  setMasterGuides(masterId: string, guides: Guide[]): Promise<FontInfo>;
  setVerticalMetrics(masterId: string, vertical: VerticalMetrics): Promise<FontInfo>;
  setUseTypoMetrics(on: boolean): Promise<FontInfo>;
  setExportKernTable(on: boolean): Promise<FontInfo>;
  /** Font Info › CID-keyed font: the collection, or null to export a name-keyed CFF. */
  setCid(ros: { registry: string; ordering: string; supplement: number } | null): Promise<FontInfo>;
  /** Reads a glyph-name-to-CID mapping file into the font. */
  importCidMapping(path: string): Promise<FontInfo>;
  clearCidMapping(): Promise<FontInfo>;
  setCustomParameters(parameters: CustomParameter[]): Promise<FontInfo>;
  /** One master's custom parameters (OS/2 values per master, SMO-27). */
  setMasterCustomParameters(masterId: string, parameters: CustomParameter[]): Promise<FontInfo>;
  /** A master's TrueType zones and stems (SMO-498); null uses the PostScript ones again. */
  setTtZones(masterId: string, zones: TtZone[] | null): Promise<FontInfo>;
  setTtStems(masterId: string, stems: TtStem[] | null): Promise<FontInfo>;
  ttFromPostscript(masterId: string, stems: boolean): Promise<FontInfo>;
  setVirtualMasters(virtualMasters: VirtualMaster[]): Promise<FontInfo>;
  /** Replaces the number values for feature tokens. */
  setNumbers(numbers: Record<string, Record<string, number>>): Promise<FontInfo>;
  /** What a feature token ($padding, ${expr}, $[predicate]) stands for. */
  describeFeatureToken(token: string): Promise<string>;
  /** Replaces a layer's local guides. */
  setGuides(glyph: string, masterId: string, guides: Guide[]): Promise<LayerView>;
  /** Moves guide `index` between the layer's local list and the master's global list. */
  setGuideScope(glyph: string, masterId: string, index: number, toGlobal: boolean): Promise<LayerView>;
  /** Applies affine [xx, xy, yx, yy, dx, dy] around `origin` to the selection (empty = whole layer). */
  transform(glyph: string, masterId: string, selection: Selection, affine: number[], origin: [number, number], allMasters: boolean, onBackground?: boolean): Promise<LayerView>;
  /** Aligns or distributes the selection; `to` replaces the selection's box on that axis. */
  alignSelection(glyph: string, masterId: string, selection: Selection, op: AlignOp, to?: number, origin?: number, together?: boolean): Promise<LayerView>;
  /** What `alignSelection` would draw, without changing the font; null when nothing moves. */
  alignPreview(glyph: string, masterId: string, selection: Selection, op: AlignOp, to?: number, origin?: number): Promise<LayerView | null>;
  /** Moves the selection to / adds it to / swaps it with / clears the background. */
  backgroundEdit(glyph: string, masterId: string, edit: BackgroundEdit, selection: Selection): Promise<LayerView>;
  /** Sets the named glyphs' backgrounds to their drawings in another font (one undo step). */
  assignBackground(path: string, glyphs: string[], masterId: string): Promise<{ status: DocStatus; count: number }>;
  /** Clears the named glyphs' backgrounds (one undo step). */
  clearBackgrounds(glyphs: string[], masterId: string): Promise<{ status: DocStatus; count: number }>;
  /** Moves or swaps these glyphs' outlines with their backgrounds, as one undo step. */
  editBackgrounds(glyphs: string[], masterId: string, edit: BackgroundEdit): Promise<{ status: DocStatus; count: number }>;
  /** Replaces the background's outlines and anchors (drawing in background edit mode). */
  updateBackground(glyph: string, masterId: string, paths: EditPath[], components: ComponentEdit[], anchors: { name: string; x: number; y: number }[]): Promise<LayerView>;
  /** Where the segment p0–p1 crosses the outline, and the gaps between crossings. */
  measure(glyph: string, masterId: string, p0: [number, number], p1: [number, number], onBackground?: boolean): Promise<Measurement>;
  /** The text tab's measurement line: where height `y` crosses each glyph's outline, left to right. */
  measureTextLine(glyphs: string[], masterId: string, y: number): Promise<number[][]>;
  /** Sets the colour palettes (#rrggbb or #rrggbbaa). */
  setPalettes(palettes: string[][]): Promise<FontInfo>;
  /** Sets or clears one master's palette override (null clears it). */
  setMasterPalettes(masterId: string, palettes: string[][] | null): Promise<FontInfo>;
  /** Adds a colour layer on top of the glyph's others, in every master. */
  addColorLayer(glyph: string, masterId: string): Promise<{ key: string; status: DocStatus }>;
  /** Sets a colour layer's paint (in every master). */
  setColorPaint(glyph: string, key: string, paint: Paint): Promise<{ key: string; status: DocStatus }>;
  /** Sets a colour layer's paint in one master only. */
  setMasterPaint(glyph: string, key: string, masterId: string, paint: Paint): Promise<{ key: string; status: DocStatus }>;
  /** Puts a copy of a colour layer just above it, in every master. */
  duplicateColorLayer(glyph: string, key: string): Promise<{ key: string; status: DocStatus }>;
  /** Names a colour layer, in every master; an empty name goes back to "Colour n". */
  renameColorLayer(glyph: string, key: string, name: string): Promise<{ key: string; status: DocStatus }>;
  /** Moves a colour layer to where another is in the stack. */
  dragColorLayer(glyph: string, key: string, onto: string): Promise<{ key: string; status: DocStatus }>;
  /** Gives other glyphs this glyph's colours; answers with how many changed. */
  copyColors(glyph: string, targets: string[]): Promise<{ changed: number; status: DocStatus }>;
  /** Reads one master's paint and effective palette for a colour layer. */
  masterColorPaint(glyph: string, key: string, masterId: string): Promise<{ paint: Paint; stroke: ColorStroke | null; palette: string[] }>;
  /** Sets a colour layer's paint and stroke, in every master (`null`) or in one. */
  setColorStyle(glyph: string, key: string, masterId: string | null, paint: Paint, stroke: ColorStroke | null): Promise<{ key: string; status: DocStatus }>;
  /** Opens (or brings forward) the separate preview window (SMO-36). */
  openPreviewWindow(): Promise<void>;
  /** The font as it would export, at a master or a location. */
  previewFontBytes(masterId: string, location?: Location): Promise<ArrayBuffer>;
  /** A window held on one glyph (desktop app only). */
  openGlyphWindow(glyph: string): Promise<void>;
  /** SMO-465: another font window, which opens `request` or follows `link`. */
  openFontWindow(request: string | null, link?: KernestLink): Promise<void>;
  /** Brings forward the window that already has this font, which follows `link`; false when none does. */
  focusFont(path: string, link?: KernestLink): Promise<boolean>;
  /** The fonts open in the other windows. */
  openFonts(): Promise<OpenFont[]>;
  /** Whether this window is the font window used last (it drives the previews). */
  isActiveDocument(): Promise<boolean>;
  compareFamily(): Promise<FamilyReport>;
  exportAll(variable: boolean, statics: boolean, outDir: string, options?: ExportFormats, leaveEmpty?: boolean): Promise<ExportReport>;
  /** The Export screen's quick check of the open font. */
  quickCheck(): Promise<QuickCheck>;
  /** Builds the chosen fonts aside, checks them and throws them away. */
  fullCheck(variable: boolean, statics: boolean, options: ExportFormats, instances: string[], leaveEmpty: boolean, profile: string | null): Promise<FullCheck>;
  fixCheck(fixes: ("direction" | "notdef")[]): Promise<DocStatus>;
  /** Family, weight and slant of each written font file. */
  exportedFaces(files: string[]): Promise<{ family: string; weight: string; italic: boolean }[]>;
  readFontFile(path: string): Promise<ArrayBuffer>;
  exitApp(): Promise<void>;
  componentBases(names: string[]): Promise<ClipGlyph[]>;
  /** The copied glyphs, shared by all font windows. */
  setGlyphClipboard(text: string): Promise<void>;
  glyphClipboard(): Promise<string | null>;
  /** Moves a colour layer up or down the stack. */
  moveColorLayer(glyph: string, key: string, up: boolean): Promise<{ key: string; status: DocStatus }>;
  /** Adds a master copied from `copyFrom` (outlines, metrics, kerning). */
  addMaster(copyFrom: string, name: string, location: Location): Promise<FontInfo>;
  /** A new master at an instance's place, with what the font interpolates there. */
  addMasterAtInstance(name: string, location: Location): Promise<FontInfo>;
  /** Reports compatibility of every master in another font against this one, before adding. */
  previewForeignMasters(path: string): Promise<ForeignMasterPreview[]>;
  /** Adds a master copied from another font's `masterId`, placed at `location` here. */
  addMasterFrom(path: string, masterId: string, name: string, location: Location): Promise<AddMasterFromResult>;
  /** S42 · Read-only report of how another font differs from the open one. */
  compareFonts(path: string): Promise<CompareView>;
  /** File › Compare Masters…: two masters of the open font. */
  compareMasters(a: string, b: string): Promise<CompareView>;
  /** How much differs between two masters, without making a report. */
  compareCounts(a: string, b: string): Promise<{ spacing: number; kerning: number; details: number }>;
  /** A glyph from both sides of the last comparison. */
  compareGlyph(glyph: string): Promise<{ current?: CompareSide | null; other?: CompareSide | null }>;
  /** S43 · One interpolated master per instance, opened as a new unsaved document. */
  generateInstances(): Promise<FontView>;
  scaleUpm(upm: number): Promise<FontInfo>;
  setNamedMetrics(metrics: NamedMetric[]): Promise<FontInfo>;
  setLocalizedFamilyNames(names: Record<string, string>): Promise<FontInfo>;
  setStemFilter(name: string, filter: string): Promise<FontInfo>;
  paletteInfo(): Promise<PaletteInfo>;
  /** `value` null removes the field; a null master removes it from every master. */
  setDimension(masterId: string | null, script: string, name: string, value: string | null): Promise<PaletteInfo>;
  glyphMetricLines(glyph: string, masterId: string): Promise<[string, number, number][]>;
  moveMaster(id: string, to: number): Promise<FontInfo>;
  setMetricEverywhere(field: keyof Metrics, value: number): Promise<FontInfo>;
  updateMaster(id: string, name: string, location: Location, metrics: Metrics): Promise<FontInfo>;
  removeMaster(id: string): Promise<FontInfo>;
  setInstances(instances: Instance[]): Promise<FontInfo>;
  /** Reads name table entries, one per line in Glyphs' syntax ("0; © 2026 Me"). */
  parseNameRecords(text: string): Promise<NameRecord[]>;
  /** Replaces the list of extra variable fonts built from this family. */
  setVariableFonts(variableFonts: VariableFontSetting[]): Promise<FontInfo>;
  setExportPresets(presets: ExportPreset[]): Promise<FontInfo>;
  exportPreset(name: string, outDir?: string): Promise<ExportReport>;
  checkFonts(paths: string[], profile?: "opentype" | "universal"): Promise<QualityReport>;
  saveQualityReport(path: string, report: QualityReport): Promise<string>;
  /** Reorders the working glyphs; export follows the new order. */
  setGlyphOrder(order: string[]): Promise<FontInfo>;
  compatibility(): Promise<{ glyph: string; issues: string[] }[]>;
  /** The glyphs whose masters don't match (Masters › "Do the masters match?"). */
  /** With `glyph`, only that glyph is checked. */
  mastersMatch(glyph?: string): Promise<Mismatch[]>;
  shapeMatches(glyph: string, from: string, to: string): Promise<ShapeMatch[]>;
  /** Gives `to` the shapes `glyph` has in `from` (one undo step). */
  copyMasterShapes(glyph: string, from: string, to: string): Promise<DocStatus>;
  /** The glyph's stem and width in each master (Masters › "Stem and width"). */
  masterFigures(glyph: string): Promise<MasterFigures[]>;
  /** Puts the other masters' shapes in the default master's order (one undo step). */
  matchShapeOrder(glyph: string): Promise<{ status: DocStatus }>;
  /** Stops smooth points kinking between the masters (one undo step). */
  lineUpHandles(glyph: string): Promise<{ status: DocStatus }>;
  /** Compiles a variable font and/or static fonts (TrueType) into `outDir`. */
  exportFont(variable: boolean, statics: boolean, outDir: string, options?: ExportFormats, instances?: string[], skip?: string[], leaveEmpty?: boolean): Promise<ExportReport>;
  /** The files an export with these choices would write. */
  exportPlan(variable: boolean, statics: boolean, options: ExportFormats, instances?: string[], everyFont?: boolean): Promise<PlannedFile[]>;
  /** Installs TTF and OTF files an export has just written. */
  installExported(files: string[]): Promise<InstallReport>;
  /** Writes editable UFO sources and a designspace into `outDir`. */
  exportUfo(outDir: string, options?: UfoExportOptions): Promise<UfoExportReport>;
  /** Builds static TTFs and loads them for this Windows session only. */
  testInstall(instances?: string[]): Promise<InstallReport>;
  /** Unloads the Test Install fonts; returns how many were loaded. */
  testUninstall(): Promise<number>;
  /** Installs static TTFs into the per-user Fonts folder (no admin rights). */
  installForUser(instances?: string[]): Promise<InstallReport>;
  /** Quick export destinations: the per-user Fonts folder, Adobe's and the web preview's. */
  exportDestinations(): Promise<ExportDestination[]>;
  /** Exports WOFF2 into the web preview folder and returns the local page address.
   *  With `files`, shows those web fonts instead of building its own. */
  webPreview(files?: WebFile[]): Promise<string>;
  /** Sets (or clears, with null) a metrics key such as "=n" and applies it. */
  setMetricsKey(glyph: string, masterId: string, metric: MetricName, key: string | null): Promise<LayerView>;
  /** Renames a kerning group in every glyph and pair (`leftSide`: the group a glyph has as the left of a pair). */
  renameKerningGroup(side: GroupSide, old: string, name: string): Promise<DocStatus>;
  /** Glyph › Update Metrics: applies every metrics key in the font. */
  updateMetrics(): Promise<{ problems: string[]; status: DocStatus }>;
  /** Font View › Batch: applies a path operation to every selected glyph (one undo step);
   *  `allMasters` reaches every master and brace layer, compatible or not. */
  batchPathOperation(glyphs: string[], masterId: string, operation: BatchOperation, allMasters?: boolean): Promise<{ status: DocStatus }>;
  /** The source letters, and the ones that can be made from them. */
  guide(masterId: string): Promise<GuideReport>;
  /** Makes these letters in every master (one undo step). */
  makeLetters(letters: string[]): Promise<{ status: DocStatus }>;
  /** Makes n wider or narrower between its stems. */
  widenN(masterId: string, width: number): Promise<{ status: DocStatus }>;
  /** Makes the top of n reach this height. */
  setArch(masterId: string, height: number): Promise<{ status: DocStatus }>;
  /** The glyphs with an upright stem as thick as the commonest one in `glyphs`. */
  similarStems(glyphs: string[], masterId: string): Promise<string[]>;
  /** Upright stems: what a change to these glyphs would touch; `width` adds before and after. */
  stemPlan(stroke: Stroke, pick: number | null, glyphs: string[], masterId: string, width: number | null, allMasters: boolean): Promise<StemReport>;
  /** Makes the matching strokes the asked thickness (one undo step). */
  applyStems(changes: StrokeChange[], glyphs: string[], masterId: string, allMasters: boolean): Promise<{ status: DocStatus }>;
  /** Font View palette › Transformations: the affine around point `origin` (0–8) of each glyph's box. */
  batchTransform(glyphs: string[], masterId: string, affine: number[], origin: number, allMasters: boolean): Promise<{ status: DocStatus }>;
  /** Font View palette › Metrics: sets the given width and sidebearings on every selected glyph. */
  batchSetMetrics(glyphs: string[], masterId: string, metrics: MetricChanges, allMasters: boolean): Promise<{ status: DocStatus; skipped: string[] }>;
  /** Font View: image files dropped on glyphs become their layer images (one undo step). */
  dropImagesOnGlyphs(masterId: string, drops: { glyph: string; file: string }[]): Promise<{ status: DocStatus; placed: string[]; problems: string[] }>;
  /** Font View › Batch › Update Metrics: applies metrics keys only to the selected glyphs. */
  updateMetricsFor(glyphs: string[]): Promise<{ problems: string[]; status: DocStatus }>;
  /** The named glyphs with every master's layer, for the Kernest clipboard. */
  copyGlyphs(names: string[]): Promise<ClipGlyph[]>;
  /** Edit › Paste Special: same-named glyphs, the selection in order, or as components. */
  pasteSpecial(mode: PasteMode, targets: string[], glyphs: ClipGlyph[], bases: ClipGlyph[], parts?: PasteParts): Promise<{ status: DocStatus }>;
  updateGlyphInfo(names: string[]): Promise<DocStatus>;
  searchGlyphInfo(query: string): Promise<GlyphInfoRow[]>;
  /** Opens a .glyphs, .glyphspackage, .ufo or .designspace source as a new, unsaved font. */
  importFont(path: string, face?: number): Promise<ImportResult>;
  /** The names of the fonts in a .ttc collection; empty for a single font. */
  collectionFaces(path: string): Promise<string[]>;
  /** Opens a .glyphs file that Save writes back. */
  openGlyphs(path: string): Promise<ImportResult>;
  /** What saving a .glyphs file would lose or overwrite; empty otherwise. */
  glyphsSaveCheck(): Promise<string[]>;
  /** What writing a .glyphs copy of the open font would lose. */
  glyphsCopyCheck(): Promise<string[]>;
  /** Writes the open font as a .glyphs source (a copy out). Returns the path written. */
  saveGlyphs(path: string): Promise<string>;
  /** What Save As in `format` would not keep. `master` is the weight a UFO holds. */
  saveAsCheck(format: SaveFormat, version: number, master: string): Promise<string[]>;
  /** Saves as `format`; `moved` is false when only a copy was written. */
  saveAs(path: string, format: Exclude<SaveFormat, "kernest">, version: number, master: string): Promise<{ path: string; moved: boolean }>;
  /** Pastes SVG text into one glyph's layer as one undo step. */
  importSvgText(glyph: string, masterId: string, svg: string, placement: SvgPlacement): Promise<SvgTextResult>;
  previewDrawings(drawings: Drawing[]): Promise<DrawingPreview[]>;
  importDrawings(drawings: Drawing[], masterId: string, options: DrawingOptions): Promise<DrawingsResult>;
  listImportFiles(folder: string): Promise<string[]>;
  /** Imports one SVG file per glyph, matched by file name, as one undo step. */
  /** SVG, PDF or EPS files, one per glyph by name; a single unmatched file goes to `target`. */
  importSvgFiles(paths: string[], masterId: string, placement: SvgPlacement, target?: string, addMissing?: boolean): Promise<SvgFilesResult>;
  /** Adds another app's SVG or EPS outlines to a layer; `outside` means nothing was pasted yet. */
  /** Without `text`, pastes the PDF on the clipboard; `empty` when there is none. */
  pasteOutlines(glyph: string, masterId: string, text?: string, fit?: boolean): Promise<{ outside: boolean; empty: boolean; warnings: string[]; status: DocStatus }>;
  /** The system clipboard's text, empty when it holds none. */
  clipboardText(): Promise<string>;
  /** One PDF per glyph into `folder`, for editing in a vector app (issue 212). */
  exportOutlinePdfs(glyphs: string[], masterId: string, folder: string, replace: boolean): Promise<PdfExport>;
  /** Edited PDFs back onto the glyphs they are named after, as one undo step. */
  importOutlinePdfs(paths: string[], masterId: string): Promise<PdfImport>;
  /** Puts the layer on the clipboard as SVG and PDF. */
  copyOutlines(glyph: string, masterId: string): Promise<void>;
  exportMetrics(masterId: string, path: string): Promise<void>;
  /** Reads a metrics source (AFM or another font) without changing the open font. */
  readMetricsSource(path: string): Promise<MetricsSourceInfo>;
  /** Imports widths/sidebearings/kerning from a source into one master, as one undo step. */
  importMetrics(path: string, masterId: string, sourceMasterId: string, keep: KeepSide, widths: boolean, kerning: boolean, only?: string[], keepAligned?: boolean): Promise<MetricsResult>;
  /** Adds glyphs typed as names/characters/code points plus whole glyph sets. */
  addGlyphs(text: string, glyphSets: string[], replace?: boolean, without?: string[], compose?: Compose): Promise<AddGlyphsResult>;
  /** Tags or kerning groups on several glyphs, as one undo step. A null group side is kept. */
  setGlyphsTags(names: string[], tags: string[]): Promise<DocStatus>;
  setGlyphsGroups(names: string[], leftGroup: string | null, rightGroup: string | null): Promise<DocStatus>;
  /** Groups the ungrouped letters could join or form, from how alike a side looks. */
  suggestGroups(side: "left" | "right"): Promise<GroupSuggestion[]>;
  /** New sidebearings for letters that differ from what n, o, H and O suggest. */
  suggestSpacing(masterId: string): Promise<SpacingReport>;
  applySpacingSuggestions(masterId: string, suggestions: SpacingSuggestion[]): Promise<DocStatus>;
  /** A value for each [left, right] pair of glyph names, or null where none is needed. */
  suggestKerning(masterId: string, pairs: [string, string][]): Promise<(number | null)[]>;
  /** Adds left-to-right pairs that have no value yet (one undo step). */
  applyKerningSuggestions(masterId: string, pairs: KernPair[]): Promise<DocStatus>;
  /** Puts them in those groups (one undo step). */
  acceptGroupSuggestions(side: "left" | "right", suggestions: GroupSuggestion[]): Promise<DocStatus>;
  browseGlyphs(text: string, glyphSets: string[]): Promise<Browse>;
  /** Glyph › Duplicate Glyph: copies named a.001 after each glyph. */
  duplicateGlyphs(names: string[]): Promise<{ added: string[]; status: DocStatus }>;
  /** Removes glyphs; components using them are decomposed. */
  /** `decompose` false drops components that use them; `unlinkKeys` clears metrics keys that follow them. */
  removeGlyphs(names: string[], decompose?: boolean, unlinkKeys?: boolean): Promise<DocStatus>;
  /** Marks glyphs as exported or not (unexported glyphs are left out of fonts). */
  setGlyphExport(names: string[], exportGlyph: boolean): Promise<DocStatus>;
  /** Replaces one glyph's tags (trimmed, deduped). One undoable step. */
  setGlyphTags(glyph: string, tags: string[]): Promise<DocStatus>;
  /** The custom GlyphData*.xml files read for the open font (SMO-57). */
  glyphDataFiles(): Promise<GlyphDataFile[]>;
  /** Reads the custom glyph data files again; reload Font View afterwards. */
  reloadGlyphData(): Promise<GlyphDataFile[]>;
  /** Sets a glyph's note (empty clears it). One undoable step. */
  setGlyphNote(glyph: string, note: string): Promise<DocStatus>;
  setGlyphUnicodes(glyph: string, unicodes: string, take: boolean): Promise<DocStatus>;
  /** Sets a glyph's production name (empty clears it). One undoable step. */
  setProductionName(glyph: string, name: string): Promise<DocStatus>;
  /** Sets the colour label of glyphs, or of their layer `layer`; null clears it. */
  setColorLabel(glyphs: string[], layer: string | null, label: ColorLabel | null): Promise<DocStatus>;
  /** A name Component from Selection suggests (`_part.<glyph>`). */
  suggestComponentName(glyph: string): Promise<string>;
  /** Turns the selected paths and components into a new glyph, placed as a component. */
  componentFromSelection(glyph: string, masterId: string, selection: Selection, name: string): Promise<LayerView>;
  /** Sets category, subCategory, case, script or sortName on glyphs; "" is automatic. */
  setGlyphProperty(glyphs: string[], property: GlyphProperty, value: string): Promise<DocStatus>;
  setWritingDirection(glyph: string, direction: string): Promise<DocStatus>;
  setVerticalMetric(glyph: string, masterId: string, which: "advance" | "origin" | "tsb" | "bsb" | "reset", value: number | null): Promise<DocStatus>;
  /** Replaces the saved smart and list filters. One undoable step. */
  setFilters(filters: GlyphFilter[]): Promise<DocStatus>;
  /** The glyph names a filter matches; read-only preview for the rule builder. */
  evaluateFilter(filter: GlyphFilter): Promise<string[]>;
  /** Renames glyphs from an old→new map and updates every reference. One undoable step. */
  renameGlyphs(renames: Record<string, string>): Promise<RenameResult>;
  /** Per language: how many of its code points the font encodes, out of how many. */
  languageCoverage(): Promise<LanguageCoverage[]>;
  /** The glyphs a language still needs; read-only, for the sidebar's Missing list. */
  missingGlyphs(language: string): Promise<MissingGlyph[]>;
  /** Adds every glyph a language is missing, as one undoable step. */
  addMissing(language: string): Promise<AddGlyphsResult>;
  /** Correct Path Direction or Add Extremes on one layer (Add Extremes: only `paths`, if given). */
  pathOperation(glyph: string, masterId: string, operation: PathOperation, paths?: number[]): Promise<LayerView>;
  /** Node-context-menu path edits; `warning` when only the current master could change. */
  pathEdit(glyph: string, masterId: string, operation: PathEditOperation, opts?: { paths?: number[]; nodes?: [number, number][]; points?: [number, number][] }): Promise<PathEditResult>;
  /** Locks or unlocks one path (index among the layer's paths, not components). */
  setPathLocked(glyph: string, masterId: string, path: number, locked: boolean): Promise<LayerView>;
  /** Locks or unlocks one component (index among components); locking places it by hand. */
  setComponentLocked(glyph: string, masterId: string, component: number, locked: boolean): Promise<LayerView>;
  setPathStroke(glyph: string, masterId: string, path: number, stroke: PathStroke | null): Promise<LayerView>;
  setPenPoint(glyph: string, masterId: string, path: number, from: number | null, point: PenPoint | null): Promise<LayerView>;
  expandStrokes(glyph: string, masterId: string): Promise<LayerView>;
  addPixelGlyph(size: number): Promise<DocStatus>;
  /** A corner part on every corner of these shapes, or (null) none; one undo step. */
  setCornerParts(glyph: string, masterId: string, paths: number[], part: string | null): Promise<LayerView>;
  addPathPart(glyph: string, masterId: string, part: PathPart): Promise<LayerView>;
  setPathMask(glyph: string, masterId: string, path: number, mask: boolean): Promise<LayerView>;
  setPathName(glyph: string, masterId: string, path: number, name: string): Promise<LayerView>;
  hoiView(glyph: string, masterId: string, axis: string): Promise<HoiView>;
  /** The glyphs that use `glyph` as a component, directly or nested, in font order. */
  glyphsUsing(glyph: string): Promise<GlyphUse[]>;
  /** View › Show Master Compatibility / Show All Masters (Handbook 10.5.4, 10.8.1). */
  masterCompatibility(glyph: string, masterId: string): Promise<Compatibility>;
  setHoi(glyph: string, masterId: string, axis: string, path: number, node: number, kind: HoiKind | null): Promise<LayerView>;
  /** Replaces a layer's manual TrueType hints (the TrueType Instructor, SMO-72). */
  setTtHints(glyph: string, masterId: string, hints: TtHint[]): Promise<LayerView>;
  /** The glyph hinted at `ppem` as a TTF export hints it. */
  ttPreview(glyph: string, masterId: string, ppem: number, intent: TtIntent): Promise<TtPreview>;
  ttWaterfall(glyph: string, masterId: string, sizes: number[], intent: TtIntent): Promise<TtWaterfall>;
  /** Each node's point number in the exported TrueType outline: [path, node, point]. */
  ttPoints(glyph: string, masterId: string): Promise<[number, number, number][]>;
  /** Snap and Stem hints for these glyphs, replacing their hints in this master. */
  autohintTt(glyphs: string[], masterId: string): Promise<DocStatus>;
  setAnnotations(glyph: string, masterId: string, annotations: Annotation[]): Promise<LayerView>;
  setLayerImage(glyph: string, masterId: string, image: LayerImage | null): Promise<LayerView>;
  addLayerImage(glyph: string, masterId: string, file: string): Promise<LayerView>;
  /** Adds outlines traced from the layer's picture; detail is 0 (smoothest) to 100. */
  traceLayerImage(glyph: string, masterId: string, detail: number): Promise<LayerView>;
  layerImageData(glyph: string, masterId: string): Promise<ImageData | null>;
  /** sbix bitmaps (smallest first) and the SVG drawing of a glyph. */
  glyphPictures(glyph: string): Promise<GlyphPicture[]>;
  addGlyphBitmap(glyph: string, file: string, ppem: number): Promise<GlyphPicture[]>;
  /** Changes a bitmap's iColor pixel size from `ppem` to `to`, scaling it. */
  resizeGlyphBitmap(glyph: string, ppem: number, to: number): Promise<GlyphPicture[]>;
  addGlyphSvg(glyph: string, file: string): Promise<GlyphPicture[]>;
  /** Moves the bitmap for ppem (0 = the SVG); scale resizes the SVG. */
  placeGlyphPicture(glyph: string, ppem: number, x: number, y: number, scale?: number): Promise<GlyphPicture[]>;
  removeGlyphPicture(glyph: string, ppem: number): Promise<GlyphPicture[]>;
  reorderShapes(glyph: string, masterId: string, order: number[], allLayers: boolean): Promise<LayerView>;
  setPathPart(glyph: string, masterId: string, index: number, part: PathPart | null): Promise<LayerView>;
  decomposeParts(glyph: string, masterId: string): Promise<LayerView>;
  setPixels(glyph: string, masterId: string, cells: [number, number][], on: boolean): Promise<LayerView>;
  /** Locks or unlocks a whole glyph against edits. */
  setGlyphLocked(glyph: string, locked: boolean): Promise<DocStatus>;
  /** Runs a filter over the chosen glyphs (empty = the current one) as one undo step. */
  runFilter(current: string, masterId: string, glyphs: string[], name: FilterName, params: FilterParams, allMasters: boolean): Promise<FilterResult>;
  /** A filter's result on one layer without changing the document: the dialogs' live preview. */
  filterPreview(glyph: string, masterId: string, name: FilterName, params: FilterParams): Promise<LayerView>;
  /** Master, brace and bracket layers of a glyph. */
  glyphLayers(glyph: string): Promise<LayerInfo[]>;
  addBraceLayer(glyph: string, masterId: string, location: Location): Promise<{ key: string; status: DocStatus }>;
  addBracketLayers(glyph: string, masterId: string, ranges: AxisRange[]): Promise<{ key: string; status: DocStatus }>;
  updateLayerPosition(glyph: string, key: string, location?: Location, ranges?: AxisRange[]): Promise<{ key: string; status: DocStatus }>;
  removeLayer(glyph: string, key: string): Promise<DocStatus>;
  addBackupLayer(glyph: string, masterId: string, name: string): Promise<{ key: string; status: DocStatus }>;
  useBackupLayer(glyph: string, key: string): Promise<DocStatus>;
  /** Moves an extra layer before another of its master ("" puts it last). */
  reorderLayer(glyph: string, key: string, before: string): Promise<DocStatus>;
  renameBackupLayer(glyph: string, key: string, name: string): Promise<DocStatus>;
  /** Gives a glyph smart axes (an empty list makes it ordinary again). */
  /** `renames` maps old property names to new ones; `poles` moves pole layers, by key. */
  setSmartAxes(glyph: string, axes: SmartAxis[], renames?: Record<string, string>, poles?: Record<string, Record<string, number>>): Promise<DocStatus>;
  /** Adds a smart pole layer at a position on the glyph's smart axes. */
  addSmartPole(glyph: string, masterId: string, pole: Record<string, number>): Promise<{ key: string; status: DocStatus }>;
  /** Sets a component's smart values (component `index` among the layer's components). */
  setComponentSmart(glyph: string, masterId: string, index: number, values: Record<string, number>): Promise<LayerView>;

  addAnchor(glyph: string, masterId: string, name: string, x: number, y: number, allMasters: boolean): Promise<LayerView>;
  moveAnchors(glyph: string, masterId: string, moves: AnchorMove[], allMasters: boolean): Promise<LayerView>;
  renameAnchor(glyph: string, masterId: string, oldName: string, newName: string, allMasters: boolean): Promise<LayerView>;
  /** A contextual anchor's context, such as "f *" (empty removes it). */
  setAnchorContext(glyph: string, masterId: string, name: string, context: string | null, allMasters: boolean): Promise<LayerView>;
  removeAnchors(glyph: string, masterId: string, names: string[], allMasters: boolean): Promise<LayerView>;
  setDefaultAnchors(glyphs: string[]): Promise<DefaultAnchorsResult>;
  /** Back to the anchors suggested for the glyph. */
  resetAnchors(glyph: string, masterId: string, allMasters: boolean): Promise<LayerView>;
  /** The marks that attach to an anchor, drawn on it (Appearance › Mark Cloud). */
  markCloud(glyph: string, masterId: string, anchor: string): Promise<CloudMark[]>;
  partPreviews(masterId: string): Promise<PartView[]>;
  smartView(glyph: string, masterId: string, values: Record<string, number>[]): Promise<SmartStretchView>;
  /** Accented glyphs the mark could also build, next to `glyph`. */
  partSuggestions(glyph: string, mark: string): Promise<PartSuggestion[]>;
  /** `indices` count the layer's components only. */
  setComponentAlign(glyph: string, masterId: string, indices: number[], align: boolean): Promise<LayerView>;
  /** Which anchor a component attaches to, such as "top_viet" (null: its plain one), in every master. */
  setComponentAnchor(glyph: string, masterId: string, index: number, anchor: string | null): Promise<LayerView>;
  /** `replace` also rebuilds glyphs that already have outlines. */
  createComposites(names: string[], replace?: boolean): Promise<CompositesResult>;
  /** Adds `base` as a component to every master of `glyph` (SMO-496). */
  addComponentToAll(glyph: string, masterId: string, base: string): Promise<LayerView>;
  /** Turns the components at `indices` of one layer into outlines. */
  decomposeComponents(glyph: string, masterId: string, indices: number[]): Promise<LayerView>;
  /** Paths Kernest was started with (Explorer's "Open in Kernest", "Open with"); once. */
  takeLaunchPaths(): Promise<string[]>;
  /** kernest:// links Kernest was started with (SMO-75), once. */
  takeLaunchLinks(): Promise<KernestLink[]>;
  getSettings(): Promise<Settings>;
  setAppearance(appearance: Appearance): Promise<Settings>;
  /** Settings › User (SMO-69). */
  setUserSettings(user: UserSettings): Promise<Settings>;
  /** A crash log written since the last launch, once (its file name). */
  takeCrashLog(): Promise<string | null>;
  /** When each font was last changed on disk, in ms; null when it is not there. */
  fontChangedTimes(paths: string[]): Promise<(number | null)[]>;
  /** Opens the Logs or Backups folder in Explorer. */
  openKernestFolder(which: "logs" | "backups"): Promise<void>;
  /** Backs up the open font if it has changes not yet saved or backed up; the backup's path. */
  backupFont(): Promise<string | null>;
  /** The open font's backups, newest first. */
  listBackups(): Promise<Backup[]>;
  /** Puts a backup into the open font as one undoable step. */
  restoreBackup(path: string): Promise<DocStatus>;
  /** Writes a copy; `exists` means something was there and nothing was written. */
  saveCopy(folder: string, name: string, format: SaveFormat, version: number, master: string, overwrite: boolean): Promise<{ path: string; exists: boolean }>;
  setOnboarding(onboarding: Onboarding): Promise<Settings>;
  recordMilestone(milestone: Milestone): Promise<Settings>;
  setUpdateCheck(enabled: boolean): Promise<Settings>;
  setUpdateBeta(beta: boolean): Promise<Settings>;
  /** force: check now (Help › Check for Updates…), even when automatic checks are off. */
  checkUpdates(force?: boolean): Promise<UpdateInfo>;
  /** Downloads the setup program for `version`, checks its checksum, runs it and quits. */
  installUpdate(version: string): Promise<void>;
  /** Kerning › Compress (compress) or Clean Up, in one master or all, as one undo step. */
  tidyKerning(masterId: string, allMasters: boolean, compress: boolean, direction?: KernDirection): Promise<{ tidy: KernTidy; status: DocStatus }>;
  /** Kerning › Paste: adds pairs; overwrite replaces values already there. */
  pasteKerning(masterId: string, pairs: KernPair[], overwrite: boolean, direction?: KernDirection): Promise<DocStatus>;
  setPluginEnabled(name: string, enabled: boolean): Promise<Settings>;
  setShortcut(action: string, shortcut: string): Promise<Settings>;
  resetShortcuts(): Promise<Settings>;
  setPythonPath(path: string | null): Promise<Settings>;
  /** Scripts in the Scripts folder (folders become submenus). */
  listScripts(): Promise<ScriptEntry[]>;
  /** Plug-ins in the Plugins folder, with their enabled state. */
  listPlugins(): Promise<PluginInfo[]>;
  /** Runs a macro (`code`) or a script file (`path`) as one undo step. */
  runScript(opts: RunScriptOptions): Promise<ScriptResult>;
  cancelScript(): Promise<void>;
  /** Runs a filter plug-in over the chosen glyphs as one undo step. */
  runFilterPlugin(opts: RunFilterPluginOptions): Promise<ScriptResult>;
  /** A reporter's drawing instructions for one glyph, without changing the font. */
  reporterDraw(name: string, glyph: string, masterId: string): Promise<DrawItem[]>;
  /** What a palette plug-in prints for a glyph; nothing it changes is kept. */
  palettePreview(name: string, glyph: string, masterId: string, params: PluginParams): Promise<ScriptResult>;
  /** What a package (a plug-in's folder or zip) holds, to ask before installing. */
  inspectPlugin(path: string): Promise<PackageInfo>;
  installPlugin(path: string, replace: boolean): Promise<void>;
  removePlugin(name: string): Promise<void>;
  /** Removes a script installed from a catalogue. */
  removeScript(name: string): Promise<void>;
  /** Reads the plug-in catalogues from the network. */
  fetchCatalogue(): Promise<Catalogue>;
  installFromCatalogue(entry: CatalogueEntry): Promise<void>;
  setRepositories(repositories: string[]): Promise<Settings>;
  openTemplatesFolder(): Promise<void>;
  openScriptsFolder(): Promise<void>;
  scriptsFolder(): Promise<string>;
  readScript(path: string): Promise<string>;
  writeScript(path: string, code: string): Promise<void>;
  openPluginsFolder(): Promise<void>;
  /** Subscribes to streamed script output; resolves to an unsubscribe function. */
  onScriptOutput(cb: (line: OutputLine) => void): Promise<() => void>;
  /** The Python Kernest would run, for Settings › Python. */
  pythonInfo(): Promise<PythonInfo>;
  /** Modules installed for scripts (SMO-475). */
  listPythonModules(): Promise<PythonModule[]>;
  /** Installs one from the Python Package Index; resolves to the new list. */
  installPythonModule(name: string): Promise<PythonModule[]>;
}

export type PathOperation = "correct-direction" | "add-extremes" | "add-inflections" | "remove-overlap" | "to-cubic" | "to-quadratic";
export type BatchOperation =
  | "correct-direction"
  | "remove-overlap"
  | "tidy-up"
  | "round-coordinates"
  | "decompose"
  | "to-cubic"
  | "to-quadratic"
  | `fit-curve:${string}`;
export type PasteMode = "add" | "same-name" | "selection" | "components" | "parts";

/** What Paste Special › Parts takes from the copied glyphs. */
export interface PasteParts {
  /** Only this master's layer; null: every master. */
  masterId: string | null;
  outlines: boolean;
  anchors: boolean;
  groups: boolean;
  metricsKeys: boolean;
  lsb: boolean;
  rsb: boolean;
  width: boolean;
}

export interface GlyphInfoRow {
  name: string;
  unicode: number;
  category: string;
  script: string;
  inFont: boolean;
}
/** A font open in another window; `path` stands for it where a file is asked for. */
export interface OpenFont { path: string; familyName: string; fileName: string | null }
/** File › Compare Family: the settings in which the open fonts differ. */
export interface FamilyReport { fonts: string[]; rows: { key: string; values: string[] }[] }

/** A glyph on the Kernest clipboard, as the engine serialises it (all masters' layers). */
export interface ClipGlyph {
  name: string;
  unicodes?: number[];
  layers: unknown[];
  [key: string]: unknown;
}

export type AlignOp = "left" | "h-center" | "right" | "top" | "v-center" | "bottom" | "distribute-h" | "distribute-v" | "points";

export type GlyphProperty = "category" | "subCategory" | "case" | "script" | "sortName";

export type PathEditOperation =
  | "knife"
  | "open-corner"
  | "reconnect-nodes"
  | "connect-nodes"
  | "close-open-paths"
  | "make-node-first"
  | "reverse-contours"
  | "tidy-up"
  | "round-coordinates"
  | "harmonize"
  | "super-smooth"
  | "union"
  | "subtract"
  | "intersect";

export interface PathEditResult {
  layer: LayerView;
  /** Set when the edit could only be applied to the current master. */
  warning?: string;
}

export type FilterName = "round-corners" | "offset-curve" | "transformations"
  | "extrude" | "hatch-outline" | "roughen" | "rounded-font" | "transform-metrics" | "interpolate-background";

/** A filter's settings; each dialog only sends its own fields. */
export interface FilterParams {
  radius?: number;
  /** The effects: fit the result back into the drawing's box and keep the width. */
  keepBox?: boolean;
  /** Round Corners and Offset Curve: only these paths. */
  paths?: number[];
  offsetX?: number;
  offsetY?: number;
  makeStroke?: boolean;
  affine?: number[];
  origin?: [number, number];
  /** Extrude and Hatch Outline: direction in degrees (SMO-70). */
  angle?: number;
  /** Extrude: how far. */
  keepOriginal?: boolean;
  distance?: number;
  /** Hatch Outline: one bar every `spacing` units, `thickness` thick. */
  spacing?: number;
  thickness?: number;
  /** Roughen: segment length and the most a point moves across / up and down. */
  segment?: number;
  jitterX?: number;
  jitterY?: number;
  /** Transform Metrics: new width in % of the old, units added to the sidebearings. */
  widthPercent?: number;
  lsb?: number;
  rsb?: number;
  /** Interpolate with Background: how far towards the background, in %. */
  percent?: number;
}

export interface FilterResult {
  changed: string[];
  warnings?: string[];
  layer: LayerView;
}

/** How imported SVG outlines are placed in font units (S23). */
export type SvgPlacement = "fit-cap-height" | "keep-size" | "keep-as-is";

/** What the Import page does with a glyph that already has a drawing. */
export type Existing = "replace" | "background" | "skip";

export interface Backup {
  path: string;
  /** Seconds since 1970. */
  time: number;
  change: "first" | "glyphs" | "spacing" | "colour" | "features" | "other";
  glyphs: number;
}

export interface Drawing {
  path?: string;
  text?: string;
  glyph: string;
  /** The bottom and top to scale between; null keeps the drawing's size. */
  fit?: [number, number] | null;
}

export interface DrawingOptions {
  asDrawn: boolean;
  direction: boolean;
  extremes: boolean;
  existing: Existing;
  backup: boolean;
}

export interface DrawingPreview {
  d: string;
  /** Left, bottom, width and height. */
  bounds: [number, number, number, number];
  error: string | null;
}

export interface DrawingsResult {
  changed: string[];
  warnings: string[];
  status: DocStatus;
}

export interface SvgTextResult {
  warnings: string[];
  status: DocStatus;
}

export interface PdfExport {
  written: number;
  /** Files already there; nothing was written. */
  existing: string[];
  /** Glyphs with nothing of their own to edit. */
  leftOut: string[];
  /** Glyphs exported without their components, strokes, masks or open paths. */
  partial: string[];
}

export interface PdfImport {
  changed: string[];
  unchanged: number;
  skipped: { file: string; reason: "glyph" | "twice" | "locked" | "layer" | "size" | "empty" | "read"; detail: string }[];
  /** Files with strokes, text or images, which weren't brought in. */
  ignored: string[];
  status: DocStatus;
}

export interface SvgFilesResult {
  changed: string[];
  /** Files named after glyphs the font doesn't have. */
  unmatched?: string[];
  warnings: string[];
  status: DocStatus;
}

/** Which sidebearing stays fixed when an imported width is applied (S24). */
export type KeepSide = "left" | "right" | "both" | "center";

export interface MetricsSourceInfo {
  kind: "afm" | "metrics" | "font";
  masters: { id: string; name: string }[];
  glyphs: number;
  kerningPairs: number;
}

export interface MetricsResult {
  changed: string[];
  warnings: string[];
  status: DocStatus;
}

export type CheckSeverity = "PASS" | "WARN" | "FAIL" | "SKIP" | "INFO" | "ERROR";
export interface QualityCheck {
  id: string;
  title: string;
  status: CheckSeverity;
  file: string | null;
  glyphs: string[];
  messages: { code: string | null; message: string }[];
}
export interface QualityReport {
  profile: string;
  files: number;
  checks: QualityCheck[];
  failed: number;
  warnings: number;
  passed: number;
  skipped: number;
  errors: number;
}

export interface WebFile {
  path: string;
  style: string;
  variable: boolean;
}

export interface QuickCheck {
  /** Glyph names, for each thing found. */
  wrongDirection: string[];
  openPaths: string[];
  outOfSync: string[];
  empty: string[];
  /** How many glyphs export. */
  total: number;
  hasDesigner: boolean;
  emptyNotdef: boolean;
  notdefLocked: boolean;
}

export interface FullCheck {
  source: QuickCheck;
  /** What stopped the fonts, or some of them, from being built. */
  problems: string[];
  report: QualityReport | null;
  /** Why the built fonts couldn't be checked. */
  checkError: string | null;
}

export interface PlannedFile {
  file: string;
  format: string;
  variable: boolean;
}

export interface ExportPreset {
  name: string;
  formats: ("ttf" | "otf" | "woff2" | "woff")[];
  instances: string[];
  options: { variable: boolean; statics: boolean; removeOverlaps: boolean; applyMetricsKeys: boolean; autohint: boolean; productionNames: boolean; afm: boolean };
  folder: string;
}

export interface ExportFormats {
  ttf: boolean;
  otf: boolean;
  woff2: boolean;
  /** WOFF 1.0 web fonts, for older browsers. */
  woff?: boolean;
  /** Merge overlapping contours in static fonts. */
  removeOverlaps: boolean;
  /** Apply metrics keys before building. */
  applyMetricsKeys: boolean;
  /** Add TrueType hinting to TTF and WOFF2 files. */
  autohint: boolean;
  /** Name glyphs in the compiled fonts by their production names. */
  productionNames: boolean;
  /** Write an Adobe Font Metrics (.afm) file next to each static font (SMO-65). */
  afm: boolean;
}

/** Choices for exporting editable UFO sources (File › Export › UFO…). */
export interface UfoExportOptions {
  /** Name the glyphs by their production names. */
  productionNames?: boolean;
  /** Master ids to include; empty means every master. */
  masters: string[];
  /** Flatten smart components to outlines instead of keeping them as components. */
  decomposeSmart: boolean;
  /** Write colour layers as named UFO layers. */
  colorLayers: boolean;
}

export interface UfoExportReport {
  /** The UFO folders and designspace written. */
  files: string[];
  /** Anything the UFO format can't carry. */
  problems: string[];
}

// ---------- Scripts, plug-ins and settings (phase 6) ----------

export type Milestone = "created" | "drawn" | "built" | "spaced" | "kerned" | "instance" | "exported";
export type CanvasElement = "cornerNode" | "smoothNode" | "zones" | "stroke" | "background" | "otherLayers" | "canvas" | "kerningNegative" | "kerningPositive";
export interface Appearance {
  theme: "system" | "light" | "dark" | null;
  language: "en" | "es" | "ar" | "zh" | null;
  handleSize: "small" | "medium" | "large";
  textWidth: number;
  /** Text tabs follow the direction of their text's first letter. */
  autoDirection: boolean;
  /** Screen pixels within which dragged nodes snap; 0 turns magnetic snapping off. */
  snapDistance?: number;
  colors: { light: Partial<Record<CanvasElement, string>>; dark: Partial<Record<CanvasElement, string>> };
  /** Font View cells show Unicode values (SMO-69); missing means yes. */
  cellUnicode?: boolean;
  /** The glyph editor's canvas stays light in the dark theme (SMO-69). */
  lightEditor?: boolean;
  /** Text tabs stay light in the dark theme (SMO-69). */
  lightText?: boolean;
}

/** Settings › User (SMO-69). */
export interface UserSettings {
  /** Imported glyph names stay as they are; off gives `uni0041` and the like standard names. */
  keepImportedNames: boolean;
  disableAlignmentOnImport: boolean;
  /** Minutes between automatic backups of a font with changes; 0 is never. */
  backupMinutes: number;
  /** Backups kept per font. */
  keepBackups: number;
  crashSeen?: string | null;
}

export const DEFAULT_USER: UserSettings = { keepImportedNames: true, disableAlignmentOnImport: false, backupMinutes: 5, keepBackups: 10 };
export interface Onboarding {
  welcomeDone: boolean;
  experience: "beginner" | "experienced" | null;
  tourEnabled: boolean;
  tourStep: number;
  completed: Milestone[];
}
export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  /** What's new in the latest release, in a line or two. */
  notes?: string | null;
  available: boolean;
  checkedAt: number | null;
  error: string | null;
  /** A portable copy is updated by downloading the new zip. */
  portable?: boolean;
}

export function initialSettings(): Settings {
  return {
    pluginEnabled: {}, shortcuts: {}, pythonPath: null,
    appearance: { theme: null, language: null, handleSize: "medium", textWidth: 16000, autoDirection: true, snapDistance: 6, colors: { light: {}, dark: {} } },
    onboarding: { welcomeDone: false, experience: null, tourEnabled: false, tourStep: 0, completed: [] },
    updates: { enabled: false, beta: false, lastChecked: null, latestVersion: null, error: null },
    user: { ...DEFAULT_USER },
  };
}

export interface Settings {
  /** Plug-in name → enabled; a name absent here is enabled. */
  pluginEnabled: Record<string, boolean>;
  /** Plug-in repositories added to Kernest's own. */
  repositories?: string[];
  /** Action id → shortcut text; empty means the default. */
  shortcuts: Record<string, string>;
  /** Overrides the bundled Python when set. */
  pythonPath: string | null;
  appearance: Appearance;
  onboarding: Onboarding;
  updates: { enabled: boolean; beta: boolean; lastChecked: number | null; latestVersion: string | null; error: string | null };
  /** Missing in older settings files: the defaults. */
  user?: UserSettings;
}

export interface PythonInfo {
  path: string;
  version: string | null;
  bundled: boolean;
}

export interface ScriptEntry {
  name: string;
  path: string;
  /** Submenu path relative to the Scripts folder ("" at the top level). */
  folder: string;
  /** The script's `__doc__`, shown as its menu tooltip. */
  doc?: string | null;
}

export interface PluginParam {
  name: string;
  label: string;
  type: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
}

export type PluginParams = Record<string, number | string | boolean>;

export interface PackageInfo {
  manifest: { name: string; type: string; version: string; description: string };
  installedVersion?: string | null;
}

export interface CatalogueEntry {
  name: string;
  /** `plugin`, `script` or `module`. */
  kind: string;
  type: string;
  version: string;
  description: string;
  homepage: string;
  minKernest: string;
  url: string;
  sha256: string;
  repository: string;
  installedVersion?: string | null;
}

export interface Catalogue {
  entries: CatalogueEntry[];
  problems: string[];
}

export interface PluginInfo {
  /** A file-format plug-in's extension, and what it can do with it. */
  extension?: string;
  imports?: boolean;
  exports?: boolean;
  name: string;
  type: string;
  entry: string;
  version: string;
  minKernest: string;
  description: string;
  parameters: PluginParam[];
  enabled: boolean;
  /** Folder name under Plugins, the stable id. */
  id: string;
}

export interface OutputLine {
  stream: string;
  text: string;
}

/** A reporter drawing instruction, in font units over the canvas. */
export type DrawItem =
  | { kind: "line"; x0: number; y0: number; x1: number; y1: number; color?: string; width?: number }
  | { kind: "path"; d: string; color?: string; fill?: string }
  | { kind: "text"; x: number; y: number; text: string; size?: number; color?: string };

export interface ScriptResult {
  ok: boolean;
  output: OutputLine[];
  error?: string;
  applied: boolean;
  revision: number;
  draw: DrawItem[];
  /** Lines of text a script asked to open in new tabs. */
  tabs?: string[];
}

export interface PythonModule {
  name: string;
  version: string;
}

export interface RunScriptOptions {
  /** Also write the output to scripts.log in the logs folder. */
  log?: boolean;
  code?: string;
  path?: string;
  current?: string;
  masterId?: string;
  glyphs?: string[];
}

export interface RunFilterPluginOptions {
  name: string;
  params: PluginParams;
  current?: string;
  masterId?: string;
  glyphs?: string[];
  /** False keeps the font as it is (a file-format export). */
  apply?: boolean;
  /** Also writes what it prints to the log file. */
  log?: boolean;
}

/** For commands that run off the main thread: one at a time, so answers arrive in the order asked. */
function inOrder<A extends unknown[], R>(run: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  let last: Promise<unknown> = Promise.resolve();
  return (...args) => {
    const next = last.then(() => run(...args));
    last = next.catch(() => {});
    return next;
  };
}

const tauriBackend: Backend = {
  glyphSets: () => invoke("glyph_sets"),
  newFont: (setup) => invoke("new_font", { setup }),
  openSample: () => invoke("open_sample"),
  openFont: (path) => invoke("open_font", { path }),
  saveFont: (path) => invoke("save_font", { path: path ?? null }),
  closeFont: () => invoke("close_font"),
  fontView: inOrder(async (masterId) => {
    for (let again = 2; ; again--) {
      const view = await invoke<FontView>("font_view", { masterId: masterId ?? null });
      // A large font takes a while to read: an edit made meanwhile would be missing.
      if (!again || (await invoke<DocStatus>("doc_status")).revision === view.status.revision) return view;
    }
  }),
  fixInterpolation: (glyph) => invoke("fix_interpolation", { glyph }),
  fixAllInterpolation: () => invoke("fix_all_interpolation"),
  glyphLayer: (glyph, masterId) => invoke("glyph_layer", { glyph, masterId }),
  updateLayer: (glyph, masterId, width, paths, components, together) =>
    invoke("update_layer", { glyph, masterId, width, paths, components: components ?? null, together: together ?? false }),
  setMetric: (glyph, masterId, metric, value) => invoke("set_metric", { glyph, masterId, metric, value }),
  setMasterStem: (glyph, masterId, width) => invoke("set_master_stem", { glyph, masterId, width }),
  setGlyphHints: (glyph, masterId, hints) => invoke("set_glyph_hints", { glyph, masterId, hints }),
  autohintGlyph: (glyph, masterId) => invoke("autohint_glyph", { glyph, masterId }),
  setGlyphNoAutohint: (glyph, masterId, noAutohint) => invoke("set_glyph_no_autohint", { glyph, masterId, noAutohint }),
  setUndoContext: (glyph) => invoke("set_undo_context", { glyph }),
  undo: () => invoke("undo"),
  redo: () => invoke("redo"),
  textLayout: (text, masterId, location, direction) => invoke("text_layout", { text, masterId, location: location ?? null, direction: direction ?? null }),
  setGlyphKerning: (masterId, left, right, mode, value, direction) => invoke("set_glyph_kerning", { masterId, left, right, mode, value, direction }),
  kerningList: (masterId, direction) => invoke("kerning_list", { masterId, direction }),
  setKerningPair: (masterId, left, right, value, direction) => invoke("set_kerning_pair", { masterId, left, right, value, direction }),
  setGlyphGroups: (glyph, leftGroup, rightGroup) => invoke("set_glyph_groups", { glyph, leftGroup, rightGroup }),
  setGlyphVerticalGroups: (glyph, topGroup, bottomGroup) => invoke("set_glyph_vertical_groups", { glyph, topGroup, bottomGroup }),
  fontInfo: () => invoke("font_info"),
  setFontInfo: (familyName, unitsPerEm, versionMajor, versionMinor) => invoke("set_font_info", { familyName, unitsPerEm, versionMajor, versionMinor }),
  setFontNames: (names) => invoke("set_font_names", { names }),
  setFontDate: (date) => invoke("set_font_date", { date }),
  setNotes: (text) => invoke("set_notes", { text }),
  features: () => invoke("features"),
  setFeatures: (text) => invoke("set_features", { text }),
  setAutomaticFeatures: (automatic) => invoke("set_automatic_features", { automatic }),
  setBuiltInFeature: (tag, on) => invoke("set_built_in_feature", { tag, on }),
  updateFeatures: () => invoke("update_features"),
  setFeatureOrder: (order) => invoke("set_feature_order", { order }),
  featureSnippets: () => invoke("feature_snippets"),
  showSnippetFolder: () => invoke("show_snippet_folder"),
  checkFeatureParameters: (parameters) => invoke("check_feature_parameters", { parameters }),
  checkGlyphProcessing: (renameGlyphs, removeGlyphs, processing) => invoke("check_glyph_processing", { renameGlyphs, removeGlyphs, processing }),
  previewFeatureImport: (path) => invoke("preview_feature_import", { path }),
  importFeatures: (path) => invoke("import_features", { path }),
  shapeText: inOrder((text, masterId, location, features, direction, language) => invoke("shape_text", { text, masterId, location: location ?? null, features: features ?? [], direction: direction ?? null, language: language ?? null })),
  pixelPreview: (text, masterId, location, sizes) => invoke("pixel_preview", { text, masterId, location: location ?? null, sizes }),
  setHinting: (hinting) => invoke("set_hinting", { hinting }),
  setAlignmentZones: (masterId, zones) => invoke("set_alignment_zones", { masterId, zones }),
  setStems: (masterId, stems) => invoke("set_stems", { masterId, stems }),
  setControlInstructions: (text) => invoke("set_control_instructions", { text }),
  setPsHinting: (ps) => invoke("set_ps_hinting", { psHinting: ps }),
  setGasp: (gasp) => invoke("set_gasp", { gasp }),
  setGrid: (grid) => invoke("set_grid", { grid }),
  setKeyboardIncrements: (increments) => invoke("set_keyboard_increments", { increments }),
  setOtherSwitches: (noAlignment, noNiceNames) => invoke("set_other_switches", { noAlignment, noNiceNames }),
  setGlyphsVersion: (version) => invoke("set_glyphs_version", { version }),
  setMasterIcon: (masterId, glyph) => invoke("set_master_icon", { masterId, glyph }),
  setMasterGuides: (masterId, guides) => invoke("set_master_guides", { masterId, guides }),
  setVerticalMetrics: (masterId, vertical) => invoke("set_vertical_metrics", { masterId, vertical }),
  setUseTypoMetrics: (on) => invoke("set_use_typo_metrics", { on }),
  setExportKernTable: (on) => invoke("set_export_kern_table", { on }),
  setCid: (ros) => invoke("set_cid", { registry: ros?.registry ?? null, ordering: ros?.ordering ?? null, supplement: ros?.supplement ?? null }),
  importCidMapping: (path) => invoke("import_cid_mapping", { path }),
  clearCidMapping: () => invoke("clear_cid_mapping"),
  setCustomParameters: (parameters) => invoke("set_custom_parameters", { parameters }),
  setMasterCustomParameters: (masterId, parameters) => invoke("set_master_custom_parameters", { masterId, parameters }),
  setTtZones: (masterId, zones) => invoke("set_tt_zones", { masterId, zones }),
  setTtStems: (masterId, stems) => invoke("set_tt_stems", { masterId, stems }),
  ttFromPostscript: (masterId, stems) => invoke("tt_from_postscript", { masterId, stems }),
  setVirtualMasters: (virtualMasters) => invoke("set_virtual_masters", { virtualMasters }),
  setNumbers: (numbers) => invoke("set_numbers", { numbers }),
  describeFeatureToken: (token) => invoke("describe_feature_token", { token }),
  setGuides: (glyph, masterId, guides) => invoke("set_guides", { glyph, masterId, guides }),
  setGuideScope: (glyph, masterId, index, toGlobal) => invoke("set_guide_scope", { glyph, masterId, index, toGlobal }),
  transform: (glyph, masterId, selection, affine, origin, allMasters, onBackground) =>
    invoke("transform", { glyph, masterId, selection, affine, origin, allMasters, onBackground: onBackground ?? false }),
  alignSelection: (glyph, masterId, selection, op, to, origin, together) => invoke("align_selection", { glyph, masterId, selection, op, to: to ?? null, origin: origin ?? null, together: together ?? false }),
  alignPreview: (glyph, masterId, selection, op, to, origin) => invoke("align_preview", { glyph, masterId, selection, op, to: to ?? null, origin: origin ?? null }),
  backgroundEdit: (glyph, masterId, edit, selection) => invoke("background_edit", { glyph, masterId, edit, selection }),
  assignBackground: (path, glyphs, masterId) => invoke("assign_background", { path, glyphs, masterId }),
  clearBackgrounds: (glyphs, masterId) => invoke("clear_backgrounds", { glyphs, masterId }),
  editBackgrounds: (glyphs, masterId, edit) => invoke("edit_backgrounds", { glyphs, masterId, edit }),
  updateBackground: (glyph, masterId, paths, components, anchors) => invoke("update_background", { glyph, masterId, paths, components, anchors }),
  measure: (glyph, masterId, p0, p1, onBackground) => invoke("measure", { glyph, masterId, p0, p1, onBackground: onBackground ?? false }),
  measureTextLine: (glyphs, masterId, y) => invoke("measure_text_line", { glyphs, masterId, y }),
  setPalettes: (palettes) => invoke("set_palettes", { palettes }),
  setMasterPalettes: (masterId, palettes) => invoke("set_master_palettes", { masterId, palettes }),
  addColorLayer: (glyph, masterId) => invoke("add_color_layer", { glyph, masterId }),
  setColorPaint: (glyph, key, paint) => invoke("set_color_paint", { glyph, key, paint }),
  setMasterPaint: (glyph, key, masterId, paint) => invoke("set_master_paint", { glyph, key, masterId, paint }),
  masterColorPaint: (glyph, key, masterId) => invoke("master_color_paint", { glyph, key, masterId }),
  setColorStyle: (glyph, key, masterId, paint, stroke) => invoke("set_color_style", { glyph, key, masterId, paint, stroke }),
  openPreviewWindow: () => invoke("open_preview_window"),
  previewFontBytes: (masterId, location) => invoke("preview_font_bytes", { masterId, location: location ?? null }),
  openGlyphWindow: (glyph) => invoke("open_glyph_window", { glyph }),
  openFontWindow: (request, link) => invoke("open_font_window", { request, link }),
  focusFont: (path, link) => invoke("focus_font", { path, link }),
  openFonts: () => invoke("open_fonts"),
  isActiveDocument: () => invoke("is_active_document"),
  compareFamily: () => invoke("compare_family"),
  exportAll: (variable, statics, outDir, options, leaveEmpty) => invoke("export_all", { variable, statics, outDir, ...options, leaveEmpty }),
  quickCheck: () => invoke("quick_check"),
  fullCheck: (variable, statics, options, instances, leaveEmpty, profile) => invoke("full_check", { variable, statics, ...options, instances, leaveEmpty, profile }),
  fixCheck: (fixes) => invoke("fix_check", { fixes }),
  exportedFaces: (files) => invoke("exported_faces", { files }),
  readFontFile: (path) => invoke("read_font_file", { path }),
  exitApp: () => invoke("exit_app"),
  componentBases: (names) => invoke("component_bases", { names }),
  setGlyphClipboard: (text) => invoke("set_glyph_clipboard", { text }),
  glyphClipboard: () => invoke("glyph_clipboard"),
  duplicateColorLayer: (glyph, key) => invoke("duplicate_color_layer", { glyph, key }),
  renameColorLayer: (glyph, key, name) => invoke("rename_color_layer", { glyph, key, name }),
  copyColors: (glyph, targets) => invoke("copy_colors", { glyph, targets }),
  dragColorLayer: (glyph, key, onto) => invoke("drag_color_layer", { glyph, key, onto }),
  moveColorLayer: (glyph, key, up) => invoke("move_color_layer", { glyph, key, up }),
  setAxes: (axes) => invoke("set_axes", { axes }),
  addMaster: (copyFrom, name, location) => invoke("add_master", { copyFrom, name, location }),
  scaleUpm: (upm) => invoke("scale_upm", { upm }),
  setNamedMetrics: (metrics) => invoke("set_named_metrics", { metrics }),
  setLocalizedFamilyNames: (names) => invoke("set_localized_family_names", { names }),
  setStemFilter: (name, filter) => invoke("set_stem_filter", { name, filter }),
  paletteInfo: () => invoke("palette_info"),
  setDimension: (masterId, script, name, value) => invoke("set_dimension", { masterId, script, name, value }),
  glyphMetricLines: (glyph, masterId) => invoke("glyph_metric_lines", { glyph, masterId }),
  moveMaster: (id, to) => invoke("move_master", { id, to }),
  setMetricEverywhere: (field, value) => invoke("set_metric_everywhere", { field, value }),
  addMasterAtInstance: (name, location) => invoke("add_master_at_instance", { name, location }),
  previewForeignMasters: (path) => invoke("preview_foreign_masters", { path }),
  addMasterFrom: (path, masterId, name, location) => invoke("add_master_from", { path, masterId, name, location }),
  compareFonts: (path) => invoke("compare_fonts", { path }),
  compareMasters: (a, b) => invoke("compare_masters", { a, b }),
  compareCounts: (a, b) => invoke("compare_counts", { a, b }),
  compareGlyph: (glyph) => invoke("compare_glyph", { glyph }),
  generateInstances: () => invoke("generate_instances"),
  updateMaster: (id, name, location, metrics) => invoke("update_master", { id, name, location, metrics }),
  removeMaster: (id) => invoke("remove_master", { id }),
  setInstances: (instances) => invoke("set_instances", { instances }),
  parseNameRecords: (text) => invoke("parse_name_records", { text }),
  setVariableFonts: (variableFonts) => invoke("set_variable_fonts", { variableFonts }),
  setExportPresets: (presets) => invoke("set_export_presets", { presets }),
  exportPreset: (name, outDir) => invoke("export_preset", { name, outDir }),
  checkFonts: (paths, profile) => invoke("check_fonts", { paths, profile }),
  saveQualityReport: (path, report) => invoke("save_quality_report", { path, report }),
  setGlyphOrder: (order) => invoke("set_glyph_order", { order }),
  compatibility: () => invoke("compatibility"),
  mastersMatch: (glyph) => invoke("masters_match", { glyph }),
  shapeMatches: (glyph, from, to) => invoke("shape_matches", { glyph, from, to }),
  copyMasterShapes: (glyph, from, to) => invoke("copy_master_shapes", { glyph, from, to }),
  masterFigures: (glyph) => invoke("master_figures", { glyph }),
  matchShapeOrder: (glyph) => invoke("match_shape_order", { glyph }),
  lineUpHandles: (glyph) => invoke("line_up_handles", { glyph }),
  exportFont: (variable, statics, outDir, options, instances, skip, leaveEmpty) => invoke("export_font", { variable, statics, outDir, ...options, instances, skip, leaveEmpty }),
  exportPlan: (variable, statics, options, instances, everyFont) => invoke("export_plan", { variable, statics, ...options, woff: options.woff === true, instances, everyFont }),
  installExported: (files) => invoke("install_exported", { files }),
  testInstall: (instances) => invoke("test_install", { instances }),
  testUninstall: () => invoke("test_uninstall"),
  installForUser: (instances) => invoke("install_for_user", { instances }),
  exportDestinations: () => invoke("export_destinations"),
  webPreview: (files) => invoke("web_preview", { files }),
  exportUfo: (outDir, options) => invoke("export_ufo", { outDir, ...options }),
  setMetricsKey: (glyph, masterId, metric, key) => invoke("set_metrics_key", { glyph, masterId, metric, key }),
  renameKerningGroup: (side, old, name) => invoke("rename_kerning_group", { side, old, new: name }),
  updateMetrics: () => invoke("update_metrics"),
  batchPathOperation: (glyphs, masterId, operation, allMasters) =>
    invoke("batch_path_operation", { glyphs, masterId, operation, allMasters: allMasters ?? false }),
  batchTransform: (glyphs, masterId, affine, origin, allMasters) =>
    invoke("batch_transform", { glyphs, masterId, affine, origin, allMasters }),
  guide: (masterId) => invoke("guide", { masterId }),
  makeLetters: (letters) => invoke("make_letters", { letters }),
  widenN: (masterId, width) => invoke("widen_n", { masterId, width }),
  setArch: (masterId, height) => invoke("set_arch", { masterId, height }),
  similarStems: (glyphs, masterId) => invoke("similar_stems", { glyphs, masterId }),
  stemPlan: (stroke, pick, glyphs, masterId, width, allMasters) => invoke("stem_plan", { stroke, pick, glyphs, masterId, width, allMasters }),
  applyStems: (changes, glyphs, masterId, allMasters) => invoke("apply_stems", { changes, glyphs, masterId, allMasters }),
  batchSetMetrics: (glyphs, masterId, metrics, allMasters) =>
    invoke("batch_set_metrics", { glyphs, masterId, lsb: metrics.lsb ?? null, rsb: metrics.rsb ?? null, width: metrics.width ?? null, allMasters }),
  dropImagesOnGlyphs: (masterId, drops) => invoke("drop_images_on_glyphs", { masterId, drops }),
  updateMetricsFor: (glyphs) => invoke("update_metrics_for", { glyphs }),
  copyGlyphs: (names) => invoke("copy_glyphs", { names }),
  pasteSpecial: (mode, targets, glyphs, bases, parts) => invoke("paste_special", { mode, targets, glyphs, bases, parts }),
  updateGlyphInfo: (names) => invoke("update_glyph_info", { names }),
  searchGlyphInfo: (query) => invoke("search_glyph_info", { query }),
  importFont: (path, face) => invoke("import_font", { path, face }),
  collectionFaces: (path) => invoke("collection_faces", { path }),
  openGlyphs: (path) => invoke("open_glyphs", { path }),
  glyphsSaveCheck: () => invoke("glyphs_save_check"),
  glyphsCopyCheck: () => invoke("glyphs_copy_check"),
  saveGlyphs: (path) => invoke("save_glyphs", { path }),
  saveAsCheck: (format, version, master) => invoke("save_as_check", { format, version, master }),
  saveAs: (path, format, version, master) => invoke("save_as", { path, format, version, master }),
  importSvgText: (glyph, masterId, svg, placement) => invoke("import_svg_text", { glyph, masterId, svg, placement }),
  previewDrawings: (drawings) => invoke("preview_drawings", { drawings }),
  importDrawings: (drawings, masterId, options) => invoke("import_drawings", { drawings, masterId, options }),
  listImportFiles: (folder) => invoke("list_import_files", { folder }),
  importSvgFiles: (paths, masterId, placement, target, addMissing) => invoke("import_svg_files", { paths, masterId, placement, target: target ?? null, addMissing }),
  pasteOutlines: (glyph, masterId, text, fit) => invoke("paste_outlines", { glyph, masterId, text, fit }),
  copyOutlines: (glyph, masterId) => invoke("copy_outlines", { glyph, masterId }),
  exportOutlinePdfs: (glyphs, masterId, folder, replace) => invoke("export_outline_pdfs", { glyphs, masterId, folder, replace }),
  importOutlinePdfs: (paths, masterId) => invoke("import_outline_pdfs", { paths, masterId }),
  clipboardText: () => invoke("clipboard_text"),
  exportMetrics: (masterId, path) => invoke("export_metrics", { masterId, path }),
  readMetricsSource: (path) => invoke("read_metrics_source", { path }),
  importMetrics: (path, masterId, sourceMasterId, keep, widths, kerning, only, keepAligned) => invoke("import_metrics", { path, masterId, sourceMasterId, keep, widths, kerning, only, keepAligned }),
  addGlyphs: (text, glyphSets, replace, without, compose) => invoke("add_glyphs", { text, glyphSets, replace, without, compose }),
  setGlyphsTags: (names, tags) => invoke("set_glyphs_tags", { names, tags }),
  setGlyphsGroups: (names, leftGroup, rightGroup) => invoke("set_glyphs_groups", { names, leftGroup, rightGroup }),
  suggestGroups: (side) => invoke("suggest_groups", { side }),
  suggestSpacing: (masterId) => invoke("suggest_spacing", { masterId }),
  applySpacingSuggestions: (masterId, suggestions) => invoke("apply_spacing_suggestions", { masterId, suggestions }),
  suggestKerning: (masterId, pairs) => invoke("suggest_kerning", { masterId, pairs }),
  applyKerningSuggestions: (masterId, pairs) => invoke("apply_kerning_suggestions", { masterId, pairs }),
  acceptGroupSuggestions: (side, suggestions) => invoke("accept_group_suggestions", { side, suggestions }),
  browseGlyphs: (text, glyphSets) => invoke("browse_glyphs", { text, glyphSets }),
  removeGlyphs: (names, decompose, unlinkKeys) => invoke("remove_glyphs", { names, decompose: decompose ?? null, unlinkKeys: unlinkKeys ?? null }),
  duplicateGlyphs: (names) => invoke("duplicate_glyphs", { names }),
  setGlyphExport: (names, exportGlyph) => invoke("set_glyph_export", { names, export: exportGlyph }),
  setGlyphTags: (glyph, tags) => invoke("set_glyph_tags", { glyph, tags }),
  glyphDataFiles: () => invoke("glyph_data_files"),
  reloadGlyphData: () => invoke("reload_glyph_data"),
  setGlyphNote: (glyph, note) => invoke("set_glyph_note", { glyph, note }),
  setGlyphUnicodes: (glyph, unicodes, take) => invoke("set_glyph_unicodes", { glyph, unicodes, take }),
  setProductionName: (glyph, name) => invoke("set_production_name", { glyph, name }),
  setColorLabel: (glyphs, layer, label) => invoke("set_color_label", { glyphs, layer, label }),
  suggestComponentName: (glyph) => invoke("suggest_component_name", { glyph }),
  componentFromSelection: (glyph, masterId, selection, name) => invoke("component_from_selection", { glyph, masterId, selection, name }),
  setGlyphProperty: (glyphs, property, value) => invoke("set_glyph_property", { glyphs, property, value }),
  setWritingDirection: (glyph, direction) => invoke("set_writing_direction", { glyph, direction }),
  setVerticalMetric: (glyph, masterId, which, value) => invoke("set_vertical_metric", { glyph, masterId, which, value }),
  setFilters: (filters) => invoke("set_filters", { filters }),
  evaluateFilter: (filter) => invoke("evaluate_filter", { filter }),
  renameGlyphs: (renames) => invoke("rename_glyphs", { renames }),
  languageCoverage: () => invoke("language_coverage"),
  missingGlyphs: (language) => invoke("missing_glyphs", { language }),
  addMissing: (language) => invoke("add_missing", { language }),
  pathOperation: (glyph, masterId, operation, paths) => invoke("path_operation", { glyph, masterId, operation, paths }),
  pathEdit: (glyph, masterId, operation, opts) => invoke("path_edit", { glyph, masterId, operation, paths: opts?.paths, nodes: opts?.nodes, points: opts?.points }),
  setPathLocked: (glyph, masterId, path, locked) => invoke("set_path_locked", { glyph, masterId, path, locked }),
  setComponentLocked: (glyph, masterId, component, locked) => invoke("set_component_locked", { glyph, masterId, component, locked }),
  setPathStroke: (glyph, masterId, path, stroke) => invoke("set_path_stroke", { glyph, masterId, path, stroke }),
  setPenPoint: (glyph, masterId, path, from, point) => invoke("set_pen_point", { glyph, masterId, path, from, point }),
  expandStrokes: (glyph, masterId) => invoke("expand_strokes", { glyph, masterId }),
  addPixelGlyph: (size) => invoke("add_pixel_glyph", { size }),
  addPathPart: (glyph, masterId, part) => invoke("add_path_part", { glyph, masterId, part }),
  setCornerParts: (glyph, masterId, paths, part) => invoke("set_corner_parts", { glyph, masterId, paths, part }),
  setPathMask: (glyph, masterId, path, mask) => invoke("set_path_mask", { glyph, masterId, path, mask }),
  setPathName: (glyph, masterId, path, name) => invoke("set_path_name", { glyph, masterId, path, name }),
  hoiView: (glyph, masterId, axis) => invoke("hoi_view", { glyph, masterId, axis }),
  glyphsUsing: (glyph) => invoke("glyphs_using", { glyph }),
  masterCompatibility: (glyph, masterId) => invoke("master_compatibility", { glyph, masterId }),
  setHoi: (glyph, masterId, axis, path, node, kind) => invoke("set_hoi", { glyph, masterId, axis, path, node, kind }),
  setTtHints: (glyph, masterId, hints) => invoke("set_tt_hints", { glyph, masterId, hints }),
  ttPreview: (glyph, masterId, ppem, intent) => invoke("tt_preview", { glyph, masterId, ppem, intent }),
  ttWaterfall: (glyph, masterId, sizes, intent) => invoke("tt_waterfall", { glyph, masterId, sizes, intent }),
  ttPoints: (glyph, masterId) => invoke("tt_points", { glyph, masterId }),
  autohintTt: (glyphs, masterId) => invoke("autohint_tt", { glyphs, masterId }),
  setAnnotations: (glyph, masterId, annotations) => invoke("set_annotations", { glyph, masterId, annotations }),
  setLayerImage: (glyph, masterId, image) => invoke("set_layer_image", { glyph, masterId, image }),
  addLayerImage: (glyph, masterId, file) => invoke("add_layer_image", { glyph, masterId, file }),
  traceLayerImage: (glyph, masterId, detail) => invoke("trace_layer_image", { glyph, masterId, detail }),
  layerImageData: (glyph, masterId) => invoke("layer_image_data", { glyph, masterId }),
  glyphPictures: (glyph) => invoke("glyph_pictures", { glyph }),
  addGlyphBitmap: (glyph, file, ppem) => invoke("add_glyph_bitmap", { glyph, file, ppem }),
  resizeGlyphBitmap: (glyph, ppem, to) => invoke("resize_glyph_bitmap", { glyph, ppem, to }),
  addGlyphSvg: (glyph, file) => invoke("add_glyph_svg", { glyph, file }),
  placeGlyphPicture: (glyph, ppem, x, y, scale) => invoke("place_glyph_picture", { glyph, ppem, x, y, scale }),
  removeGlyphPicture: (glyph, ppem) => invoke("remove_glyph_picture", { glyph, ppem }),
  reorderShapes: (glyph, masterId, order, allLayers) => invoke("reorder_shapes", { glyph, masterId, order, allLayers }),
  setPathPart: (glyph, masterId, index, part) => invoke("set_path_part", { glyph, masterId, index, part }),
  decomposeParts: (glyph, masterId) => invoke("decompose_parts", { glyph, masterId }),
  setPixels: (glyph, masterId, cells, on) => invoke("set_pixels", { glyph, masterId, cells, on }),
  setGlyphLocked: (glyph, locked) => invoke("set_glyph_locked", { glyph, locked }),
  runFilter: (current, masterId, glyphs, name, params, allMasters) => invoke("run_filter", { current, masterId, glyphs, name, params, allMasters }),
  filterPreview: (glyph, masterId, name, params) => invoke("filter_preview", { glyph, masterId, name, params }),
  glyphLayers: (glyph) => invoke("glyph_layers", { glyph }),
  addBraceLayer: (glyph, masterId, location) => invoke("add_brace_layer", { glyph, masterId, location }),
  addBracketLayers: (glyph, masterId, ranges) => invoke("add_bracket_layers", { glyph, masterId, ranges }),
  updateLayerPosition: (glyph, key, location, ranges) => invoke("update_layer_position", { glyph, key, location, ranges }),
  removeLayer: (glyph, key) => invoke("remove_layer", { glyph, key }),
  addBackupLayer: (glyph, masterId, name) => invoke("add_backup_layer", { glyph, masterId, name }),
  useBackupLayer: (glyph, key) => invoke("use_backup_layer", { glyph, key }),
  reorderLayer: (glyph, key, before) => invoke("reorder_layer", { glyph, key, before }),
  renameBackupLayer: (glyph, key, name) => invoke("rename_backup_layer", { glyph, key, name }),
  takeLaunchPaths: () => invoke("take_launch_paths"),
  takeLaunchLinks: () => invoke("take_launch_links"),
  setSmartAxes: (glyph, axes, renames, poles) => invoke("set_smart_axes", { glyph, axes, renames: renames ?? null, poles: poles ?? null }),
  addSmartPole: (glyph, masterId, pole) => invoke("add_smart_pole", { glyph, masterId, pole }),
  setComponentSmart: (glyph, masterId, index, values) => invoke("set_component_smart", { glyph, masterId, index, values }),
  addAnchor: (glyph, masterId, name, x, y, allMasters) => invoke("add_anchor", { glyph, masterId, name, x, y, allMasters }),
  moveAnchors: (glyph, masterId, moves, allMasters) => invoke("move_anchors", { glyph, masterId, moves, allMasters }),
  renameAnchor: (glyph, masterId, oldName, newName, allMasters) => invoke("rename_anchor", { glyph, masterId, oldName, newName, allMasters }),
  setAnchorContext: (glyph, masterId, name, context, allMasters) => invoke("set_anchor_context", { glyph, masterId, name, context, allMasters }),
  removeAnchors: (glyph, masterId, names, allMasters) => invoke("remove_anchors", { glyph, masterId, names, allMasters }),
  setDefaultAnchors: (glyphs) => invoke("set_default_anchors", { glyphs }),
  resetAnchors: (glyph, masterId, allMasters) => invoke("reset_anchors", { glyph, masterId, allMasters }),
  markCloud: (glyph, masterId, anchor) => invoke("mark_cloud", { glyph, masterId, anchor }),
  partPreviews: (masterId) => invoke("part_previews", { masterId }),
  smartView: (glyph, masterId, values) => invoke("smart_view", { glyph, masterId, values }),
  partSuggestions: (glyph, mark) => invoke("part_suggestions", { glyph, mark }),
  setComponentAlign: (glyph, masterId, indices, align) => invoke("set_component_align", { glyph, masterId, indices, align }),
  setComponentAnchor: (glyph, masterId, index, anchor) => invoke("set_component_anchor", { glyph, masterId, index, anchor }),
  createComposites: (names, replace) => invoke("create_composites", { names, replace: replace ?? null }),
  addComponentToAll: (glyph, masterId, base) => invoke("add_component_to_all", { glyph, masterId, base }),
  decomposeComponents: (glyph, masterId, indices) => invoke("decompose_components", { glyph, masterId, indices }),
  getSettings: () => invoke("get_settings"),
  setAppearance: (appearance) => invoke("set_appearance", { appearance }),
  setUserSettings: (user) => invoke("set_user_settings", { user }),
  takeCrashLog: () => invoke("take_crash_log"),
  fontChangedTimes: (paths) => invoke("font_changed_times", { paths }),
  openKernestFolder: (which) => invoke("open_kernest_folder", { which }),
  backupFont: () => invoke("backup_font"),
  listBackups: () => invoke("list_backups"),
  restoreBackup: (path) => invoke("restore_backup", { path }),
  saveCopy: (folder, name, format, version, master, overwrite) => invoke("save_copy", { folder, name, format, version, master, overwrite }),
  setOnboarding: (onboarding) => invoke("set_onboarding", { onboarding }),
  recordMilestone: (milestone) => invoke("record_milestone", { milestone }),
  setUpdateCheck: (enabled) => invoke("set_update_check", { enabled }),
  setUpdateBeta: (beta) => invoke("set_update_beta", { beta }),
  checkUpdates: (force) => invoke("check_updates", { force }),
  installUpdate: (version) => invoke("install_update", { version }),
  tidyKerning: (masterId, allMasters, compress, direction) => invoke("tidy_kerning", { masterId, allMasters, compress, direction }),
  pasteKerning: (masterId, pairs, overwrite, direction) => invoke("paste_kerning", { masterId, pairs, overwrite, direction }),
  setPluginEnabled: (name, enabled) => invoke("set_plugin_enabled", { name, enabled }),
  setShortcut: (action, shortcut) => invoke("set_shortcut", { action, shortcut }),
  resetShortcuts: () => invoke("reset_shortcuts"),
  setPythonPath: (path) => invoke("set_python_path", { path }),
  listScripts: () => invoke("list_scripts"),
  listPlugins: () => invoke("list_plugins"),
  runScript: (opts) => invoke("run_script", { code: opts.code ?? null, path: opts.path ?? null, current: opts.current ?? null, masterId: opts.masterId ?? null, glyphs: opts.glyphs ?? [], log: opts.log ?? false }),
  cancelScript: () => invoke("cancel_script"),
  runFilterPlugin: (opts) => invoke("run_filter_plugin", { name: opts.name, params: opts.params, current: opts.current ?? null, masterId: opts.masterId ?? null, glyphs: opts.glyphs ?? [], apply: opts.apply ?? true, log: opts.log ?? false }),
  palettePreview: (name, glyph, masterId, params) => invoke("palette_preview", { name, glyph, masterId, params }),
  inspectPlugin: (path) => invoke("inspect_plugin", { path }),
  installPlugin: (path, replace) => invoke("install_plugin", { path, replace }),
  removePlugin: (name) => invoke("remove_plugin", { name }),
  removeScript: (name) => invoke("remove_script", { name }),
  fetchCatalogue: () => invoke("fetch_catalogue"),
  installFromCatalogue: (entry) => invoke("install_from_catalogue", { entry }),
  setRepositories: (repositories) => invoke("set_repositories", { repositories }),
  openTemplatesFolder: () => invoke("open_templates_folder"),
  reporterDraw: (name, glyph, masterId) => invoke("reporter_draw", { name, glyph, masterId }),
  openScriptsFolder: () => invoke("open_scripts_folder"),
  scriptsFolder: () => invoke("scripts_folder"),
  readScript: (path) => invoke("read_script", { path }),
  writeScript: (path, code) => invoke("write_script", { path, code }),
  openPluginsFolder: () => invoke("open_plugins_folder"),
  onScriptOutput: (cb) => getCurrentWindow().listen<OutputLine>("script-output", (e) => cb(e.payload)),
  pythonInfo: () => invoke("python_info"),
  listPythonModules: () => invoke("list_python_modules"),
  installPythonModule: (name) => invoke("install_python_module", { name }),
};

// ---------- Browser preview mock ----------

const ASCII_NAMES: Record<number, string> = {
  0x20: "space", 0x21: "exclam", 0x22: "quotedbl", 0x23: "numbersign", 0x24: "dollar", 0x25: "percent",
  0x26: "ampersand", 0x27: "quotesingle", 0x28: "parenleft", 0x29: "parenright", 0x2a: "asterisk", 0x2b: "plus",
  0x2c: "comma", 0x2d: "hyphen", 0x2e: "period", 0x2f: "slash", 0x30: "zero", 0x31: "one", 0x32: "two",
  0x33: "three", 0x34: "four", 0x35: "five", 0x36: "six", 0x37: "seven", 0x38: "eight", 0x39: "nine",
  0x3a: "colon", 0x3b: "semicolon", 0x3c: "less", 0x3d: "equal", 0x3e: "greater", 0x3f: "question", 0x40: "at",
  0x5b: "bracketleft", 0x5c: "backslash", 0x5d: "bracketright", 0x5e: "asciicircum", 0x5f: "underscore",
  0x60: "grave", 0x7b: "braceleft", 0x7c: "bar", 0x7d: "braceright", 0x7e: "asciitilde",
};

function category(ch: string): string {
  if (/\p{Lu}/u.test(ch)) return "Uppercase";
  if (/\p{Ll}/u.test(ch)) return "Lowercase";
  if (/\p{N}/u.test(ch)) return "Number";
  if (/\s/u.test(ch)) return "Separator";
  if (/[$+<=>^`|~]/.test(ch)) return "Symbol";
  if (/\p{P}/u.test(ch)) return "Punctuation";
  return "Symbol";
}

const MOCK_OUTLINES: Record<string, [number, EditPath[]]> = {
  H: [680, [rectPath(80, 0, 170, 700), rectPath(510, 0, 600, 700), rectPath(80, 310, 600, 390)]],
  I: [250, [rectPath(80, 0, 170, 700)]],
  L: [540, [rectPath(80, 0, 170, 700), rectPath(80, 0, 500, 80)]],
  T: [600, [rectPath(255, 0, 345, 620), rectPath(40, 620, 560, 700)]],
  n: [600, [rectPath(75, 0, 160, 500), rectPath(440, 0, 525, 380), rectPath(75, 380, 525, 500)]],
  o: [580, [rectPath(50, 0, 530, 500)]],
  l: [240, [rectPath(75, 0, 160, 760)]],
};

interface Snapshot {
  width: number;
  paths: EditPath[];
  components: ComponentEdit[];
  hints?: Hint[];
}

/** A glyph's measured upright stem and its width in one master. */
export interface MasterFigures {
  master: string;
  stem: number | null;
  width: number;
}

/** A glyph whose masters don't match, with the first thing wrong and whether it can be repaired. */
export interface Mismatch {
  glyph: string;
  kind: "order" | "points" | "start" | "direction" | "kink" | "thin" | "other";
  /** The engine's own sentence, for what has no shorter wording. */
  message: string;
  /** The master that differs, and the one it differs from. */
  master: string;
  reference: string;
  /** Shape n of the reference is shape m of `master`, from 1. */
  shape: [number, number] | null;
  /** Points in the reference and in `master`. */
  points: [number, number] | null;
  /** A point one master has and the other doesn't. */
  extra: { master: string; path: number; node: number } | null;
  /** The style nearest to where a kink shows. */
  near: string | null;
  fixable: boolean;
  /** The masters can't be blended at all, rather than blending badly. */
  blocks: boolean;
  /** "Match the order" repairs it. */
  orderable: boolean;
}

/** One shape of a glyph in two masters, numbered by its place in the first. */
export interface ShapeMatch {
  /** Its point count in the first master; null when only the second has it. */
  points: number | null;
  /** Its place among the second master's shapes, from 0. */
  at: number | null;
  otherPoints: number | null;
  /** What keeps the two from matching, apart from their places. */
  differs: "open" | "points" | "types" | "direction" | "start" | null;
}

/** One segment in the master compatibility view (Handbook 10.5.4). */
export interface CompatSegment {
  from: [number, number];
  handles: [number, number][];
  to: [number, number];
  status: "ok" | "suspicious" | "incompatible";
}

/** A glyph's layer in the compatibility view: paths with their segments, components, anchors. */
export interface CompatLayer {
  key: string;
  name: string;
  master: boolean;
  paths: { index: number; start: [number, number]; center: [number, number]; closed: boolean; /** The on-curve points as [node index, position]. */
  points?: [number, [number, number]][];
  segments: CompatSegment[]; status: CompatSegment["status"] }[];
  components: { index: number; base: string; at: [number, number]; status: CompatSegment["status"] }[];
  anchors: { name: string; at: [number, number]; missingElsewhere: boolean }[];
}

/** Every master and intermediate layer of a glyph, judged against the layer being edited. */
export interface Compatibility {
  layers: CompatLayer[];
  compatible: boolean;
}

/** A glyph that uses another as a component (Handbook 9.1.5). */
export interface GlyphUse {
  name: string;
  /** It has the component itself, not only through another component. */
  direct: boolean;
}

interface MockGlyph extends Snapshot {
  name: string;
  unicode: string;
  character: string;
  category: string;
  leftGroup: string | null;
  rightGroup: string | null;
  note?: string;
  lastChange?: string;
  noAutohint?: boolean;
}

/** The current moment as stored (UTC, whole seconds), like kernest_core::fontdate::now. */
const nowStamp = () => new Date().toISOString().slice(0, 19) + "Z";

type MockChange =
  | { kind: "layer"; glyph: string; before: Snapshot; after: Snapshot }
  | { kind: "kerning"; before: KernPair[]; after: KernPair[] }
  | { kind: "groups"; glyph: string; before: [string | null, string | null]; after: [string | null, string | null] }
  | { kind: "font"; before: MockMeta; after: MockMeta };

/** Font-level data the preview mock can edit. (The mock shares one drawing across masters.) */
interface MockMeta {
  familyName: string;
  unitsPerEm: number;
  versionMajor: number;
  versionMinor: number;
  names: FontNames;
  date?: string | null;
  notes: string;
  axes: Axis[];
  masters: MasterView[];
  instances: Instance[];
  variableFonts: VariableFontSetting[];
  exportPresets: ExportPreset[];
  hinting?: Hinting;
  controlInstructions?: string;
  psHinting?: PsHinting | null;
  gasp?: GaspRange[];
  grid?: Grid | null;
}

interface MockDoc extends MockMeta {
  glyphs: MockGlyph[];
  kerning: KernPair[];
  undo: MockChange[];
  redo: MockChange[];
  revision: number;
  savedRevision: number;
}

const METRICS: Metrics = { ascender: 800, capHeight: 700, xHeight: 500, descender: -200, italicAngle: 0 };
let mock: MockDoc | null = null;

const snap = (s: Snapshot): Snapshot => ({ width: s.width, paths: clonePaths(s.paths), components: s.components.map((c) => ({ base: c.base, transform: [...c.transform] })), hints: (s.hints ?? []).map((h) => ({ ...h })) });

function mockDoc(familyName: string, codepoints: number[], withOutlines: boolean): MockDoc {
  const glyphs = codepoints.map((cp): MockGlyph => {
    const ch = String.fromCodePoint(cp);
    const name = ASCII_NAMES[cp] ?? (/[A-Za-z]/.test(ch) ? ch : `uni${cp.toString(16).toUpperCase().padStart(4, "0")}`);
    const drawn = withOutlines ? MOCK_OUTLINES[name] : undefined;
    return {
      name,
      unicode: cp.toString(16).toUpperCase().padStart(4, "0"),
      character: ch,
      category: category(ch),
      width: drawn?.[0] ?? (cp === 0x20 ? 250 : 600),
      paths: drawn ? clonePaths(drawn[1]) : [],
      components: [],
      leftGroup: null,
      rightGroup: null,
    };
  });
  const kerning = withOutlines ? [{ left: "T", right: "o", value: -60 }, { left: "L", right: "T", value: -80 }] : [];
  return {
    familyName, unitsPerEm: 1000, versionMajor: 1, versionMinor: 0, names: { ...EMPTY_NAMES }, notes: "", axes: [], instances: [], variableFonts: [], exportPresets: [],
    masters: [{ id: "m01", name: "Regular", location: {}, metrics: { ...METRICS }, alignmentZones: [], stems: [] }],
    glyphs, kerning, undo: [], redo: [], revision: 0, savedRevision: 0,
  };
}

const need = () => {
  if (!mock) throw "No font is open.";
  return mock;
};
const status = (d: MockDoc): DocStatus => ({ dirty: d.revision !== d.savedRevision, canUndo: d.undo.length > 0, canRedo: d.redo.length > 0 });
const findGlyph = (d: MockDoc, name: string) => {
  const g = d.glyphs.find((x) => x.name === name);
  if (!g) throw `No glyph named "${name}"`;
  return g;
};

/** Outlines of a component, resolved recursively (depth-limited like the Rust core). */
function resolveComponent(d: MockDoc, c: ComponentEdit, depth = 0): EditPath[] {
  const base = d.glyphs.find((g) => g.name === c.base);
  if (!base || depth > 16) return [];
  return transformPaths([...base.paths, ...base.components.flatMap((k) => resolveComponent(d, k, depth + 1))], c.transform);
}
const resolved = (d: MockDoc, g: MockGlyph) => [...g.paths, ...g.components.flatMap((c) => resolveComponent(d, c))];
const sb = (d: MockDoc, g: MockGlyph) => {
  const b = pointBounds(resolved(d, g));
  return b ? { lsb: b.minX, rsb: g.width - b.maxX } : { lsb: null, rsb: null };
};

function mockFontView(d: MockDoc, masterId?: string): FontView {
  const master = d.masters.find((m) => m.id === masterId) ?? d.masters[0];
  return {
    familyName: d.familyName,
    path: null,
    unitsPerEm: d.unitsPerEm,
    masters: d.masters.map((m) => ({ id: m.id, name: m.name })),
    masterId: master.id,
    metrics: master.metrics,
    status: status(d),
    filters: [],
    glyphs: d.glyphs.map((g) => ({ name: g.name, unicode: g.unicode, unicodes: g.unicode ? [g.unicode] : [], character: g.character, category: g.category, subcategory: "", script: "Latin", export: true, width: g.width, ...sb(d, g), leftGroup: null, rightGroup: null, tags: [], note: g.note, lastChange: g.lastChange, svg: pathsToSvg(resolved(d, g)), compatible: true })),
  };
}

function mockLayer(d: MockDoc, g: MockGlyph): LayerView {
  const components = g.components.map((c) => {
    // Placeholders like the desktop app's (SMO-88): a missing or empty base.
    const base = d.glyphs.find((x) => x.name === c.base);
    const placeholder = !base ? "missing" as const : base.paths.length + base.components.length === 0 ? "empty" as const : undefined;
    return { base: c.base, transform: [...c.transform], align: c.align ?? true, svg: pathsToSvg(resolveComponent(d, c)), placeholder };
  });
  // A composite led by an aligned component shows its base glyph's width (SMO-86).
  const first = g.paths.length === 0 ? g.components[0] : undefined;
  const autoBase = first && (first.align ?? true) ? d.glyphs.find((b) => b.name === first.base) : undefined;
  return {
    glyph: g.name, unicode: g.unicode, masterId: "m01", metrics: METRICS, width: autoBase ? autoBase.width : g.width, ...sb(d, g), autoMetrics: autoBase?.name,
    paths: clonePaths(g.paths), components, componentSvg: components.map((c) => c.svg).join(""), anchors: [], hints: (g.hints ?? []).map((h) => ({ ...h })), autoHints: [], noAutohint: g.noAutohint, metricsKeys: {}, issues: [], glyphLocked: false, guides: [], masterGuides: [], status: status(d),
  };
}

function wouldCycle(d: MockDoc, glyph: string, base: string): boolean {
  const stack = [base];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === glyph) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    d.glyphs.find((g) => g.name === n)?.components.forEach((c) => stack.push(c.base));
  }
  return false;
}

function record(d: MockDoc, c: MockChange) {
  d.undo.push(c);
  d.redo = [];
  d.revision++;
}

function mockApply(d: MockDoc, g: MockGlyph, next: Snapshot) {
  const before = snap(g);
  // Outline edits keep the layer's hints, as update_layer does.
  const after = snap(next.hints === undefined ? { ...next, hints: g.hints } : next);
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  Object.assign(g, after);
  g.lastChange = nowStamp();
  record(d, { kind: "layer", glyph: g.name, before, after });
}

// Kerning lookup mirrors kernest_core::kerning.
const leftKey = (d: MockDoc, name: string, group: boolean) => {
  const g = d.glyphs.find((x) => x.name === name)?.rightGroup;
  return group && g ? `@${g}` : name;
};
const rightKey = (d: MockDoc, name: string, group: boolean) => {
  const g = d.glyphs.find((x) => x.name === name)?.leftGroup;
  return group && g ? `@${g}` : name;
};
function pairValue(d: MockDoc, l: string, r: string) {
  const lg = leftKey(d, l, true), rg = rightKey(d, r, true);
  for (const [a, b] of [[l, r], [l, rg], [lg, r], [lg, rg]]) {
    const p = d.kerning.find((k) => k.left === a && k.right === b);
    if (p) return { value: p.value, kind: (a.startsWith("@") && b.startsWith("@") ? "group" : "exception") as "group" | "exception", left: a, right: b };
  }
  return null;
}
function setPair(d: MockDoc, left: string, right: string, value: number) {
  const before = d.kerning.map((p) => ({ ...p }));
  const v = Math.round(value);
  const i = d.kerning.findIndex((p) => p.left === left && p.right === right);
  const after = before.map((p) => ({ ...p }));
  if (i >= 0 && v === 0) after.splice(i, 1);
  else if (i >= 0) after[i].value = v;
  else if (v !== 0) after.push({ left, right, value: v });
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  d.kerning = after;
  record(d, { kind: "kerning", before, after });
}

function parseText(d: MockDoc, text: string): ({ name: string } | { missing: string })[][] {
  const byChar = new Map(d.glyphs.map((g) => [g.character, g.name]));
  return text.split("\n").map((line) => {
    const out: ({ name: string } | { missing: string })[] = [];
    const chars = [...line.replace(/\r$/, "")];
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === "/" && /[\p{L}\p{N}._-]/u.test(chars[i + 1] ?? "")) {
        let j = i + 1;
        while (j < chars.length && /[\p{L}\p{N}._-]/u.test(chars[j])) j++;
        const name = chars.slice(i + 1, j).join("");
        out.push(d.glyphs.some((g) => g.name === name) ? { name } : { missing: `/${name}` });
        i = chars[j] === " " ? j : j - 1;
        continue;
      }
      const name = byChar.get(chars[i]);
      out.push(name ? { name } : { missing: chars[i] });
    }
    return out;
  });
}

function undoStep(d: MockDoc, c: MockChange, forward: boolean): UndoResult {
  if (c.kind === "layer") Object.assign(findGlyph(d, c.glyph), snap(forward ? c.after : c.before));
  else if (c.kind === "kerning") d.kerning = (forward ? c.after : c.before).map((p) => ({ ...p }));
  else if (c.kind === "font") Object.assign(d, metaCopy(forward ? c.after : c.before));
  else {
    const g = findGlyph(d, c.glyph);
    [g.leftGroup, g.rightGroup] = forward ? c.after : c.before;
  }
  d.revision++;
  const glyph = c.kind === "layer" || c.kind === "groups" ? c.glyph : null;
  return { kind: c.kind, glyph, masterId: c.kind === "layer" || c.kind === "kerning" ? "m01" : null, status: status(d) };
}

const metaCopy = (m: MockMeta): MockMeta => JSON.parse(JSON.stringify({
  familyName: m.familyName, unitsPerEm: m.unitsPerEm, versionMajor: m.versionMajor, versionMinor: m.versionMinor,
  names: m.names, date: m.date ?? null, notes: m.notes, axes: m.axes, masters: m.masters, instances: m.instances, variableFonts: m.variableFonts, exportPresets: m.exportPresets, hinting: m.hinting, controlInstructions: m.controlInstructions, psHinting: m.psHinting, gasp: m.gasp, grid: m.grid,
}));

function mockInfo(d: MockDoc): FontInfo {
  const def = d.masters.find((m) => d.axes.every((a) => (m.location[a.tag] ?? a.default) === a.default)) ?? d.masters[0];
  const warnings: string[] = [];
  if (d.masters.length > 1 && d.axes.length === 0) warnings.push("There are several masters but no axes. Add an axis in Font settings › Axes.");
  if (d.axes.length && !d.masters.some((m) => d.axes.every((a) => (m.location[a.tag] ?? a.default) === a.default)))
    warnings.push("No master sits at the default location of every axis; interpolation needs one.");
  return { ...metaCopy(d), hinting: d.hinting ?? DEFAULT_HINTING, controlInstructions: d.controlInstructions ?? "", psHinting: d.psHinting ?? DEFAULT_PS_HINTING, gasp: d.gasp ?? [], exportKernTable: false, cid: null, cidPresets: ["Adobe-Japan1-7", "Adobe-GB1-6", "Adobe-CNS1-7", "Adobe-Korea1-2", "Adobe-KR-9", "Adobe-Identity-0"], grid: d.grid ?? null, keyboardIncrements: DEFAULT_INCREMENTS, disablesAutomaticAlignment: false, disablesNiceNames: false, glyphsVersion: 3, useTypoMetrics: false, customParameters: [], virtualMasters: [], numbers: {}, palettes: [], masterPalettes: {}, defaultMasterId: def.id, glyphOrder: d.glyphs.map((g) => g.name), warnings, incompatible: 0, status: status(d) };
}

/** Applies a font-level edit as one undoable step (mirrors History::apply_font). */
function editMeta(d: MockDoc, change: (m: MockMeta) => void): FontInfo {
  const before = metaCopy(d);
  const after = metaCopy(d);
  change(after);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    Object.assign(d, after);
    record(d, { kind: "font", before, after });
  }
  return mockInfo(d);
}

function checkLocation(d: MockDoc, loc: Location): Location {
  const out: Location = {};
  for (const a of d.axes) {
    const v = loc[a.tag] ?? a.default;
    if (!Number.isFinite(v) || v < a.min || v > a.max) throw `${a.name} must be between ${a.min} and ${a.max}.`;
    out[a.tag] = v;
  }
  return out;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const MOCK_SETS: Record<string, number[]> = {
  "latin-basic": range(0x20, 0x7e),
  "latin-1": range(0xa0, 0xff).filter((cp) => cp !== 0xad),
  punctuation: [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac],
  cyrillic: range(0x410, 0x44f),
  "latin-ext-a": range(0x100, 0x17f),
  "latin-ext-additional": range(0x1e00, 0x1eff),
  greek: range(0x370, 0x3ff).filter((cp) => ![0x378, 0x379, 0x380, 0x381, 0x382, 0x383, 0x38b, 0x38d, 0x3a2].includes(cp)),
  "cyrillic-extended": [...range(0x400, 0x4ff), ...range(0x500, 0x52f)],
  arabic: [...range(0x600, 0x6ff), ...range(0xfb50, 0xfdff), ...range(0xfe70, 0xfeff)],
  hebrew: range(0x590, 0x5ff),
};

const MOCK_LANGUAGES: [string, string[]][] = [
  ["Latin", ["latin-basic", "latin-1", "latin-ext-a", "latin-ext-additional"]],
  ["Greek", ["greek"]],
  ["Cyrillic", ["cyrillic", "cyrillic-extended"]],
  ["Arabic", ["arabic"]],
  ["Hebrew", ["hebrew"]],
];

const mockSample = (id: string) => String.fromCodePoint(...(MOCK_SETS[id] ?? []).filter((cp) => cp > 0x20).slice(0, 64));

const hexCp = (cp: number) => cp.toString(16).toUpperCase().padStart(4, "0");

const mockSettings: Settings = initialSettings();
const mockSettingsView = (): Settings => structuredClone(mockSettings);

const mockBackend: Backend = {
  async glyphSets() {
    return [
      { id: "latin-basic", name: "Latin Basic (ASCII)", count: 95, sample: mockSample("latin-basic") },
      { id: "latin-1", name: "Latin-1 Supplement", count: 95, sample: mockSample("latin-1") },
      { id: "punctuation", name: "General Punctuation", count: 9, sample: mockSample("punctuation") },
      { id: "cyrillic", name: "Cyrillic Basic", count: 64, sample: mockSample("cyrillic") },
      { id: "latin-ext-a", name: "Latin Extended-A", count: 128, sample: mockSample("latin-ext-a") },
      { id: "latin-ext-additional", name: "Latin Extended Additional", count: 256, sample: mockSample("latin-ext-additional") },
      { id: "greek", name: "Greek", count: 135, sample: mockSample("greek") },
      { id: "cyrillic-extended", name: "Cyrillic Extended", count: 298, sample: mockSample("cyrillic-extended") },
      { id: "arabic", name: "Arabic", count: 972, sample: mockSample("arabic") },
      { id: "hebrew", name: "Hebrew", count: 57, sample: mockSample("hebrew") },
    ];
  },
  async newFont(setup) {
    if (!setup.familyName.trim()) throw "Enter a family name.";
    const doc = mockDoc(setup.familyName.trim(), [...new Set(setup.glyphSets.flatMap((s) => MOCK_SETS[s] ?? []))], false);
    doc.unitsPerEm = setup.unitsPerEm ?? 1000;
    doc.axes = structuredClone(setup.axes ?? []);
    doc.instances = structuredClone(setup.instances ?? []);
    doc.masters = (setup.masters ?? [{ name: "Regular", location: {} }]).map((m, i) => ({ ...m, id: `m${String(i + 1).padStart(2, "0")}`, metrics: { ...(setup.metrics ?? METRICS) }, alignmentZones: [], stems: [] }));
    for (const glyph of doc.glyphs) glyph.width *= doc.unitsPerEm / 1000;
    doc.revision = 1;
    mock = doc;
    return mockFontView(doc);
  },
  async openSample() {
    mock = mockDoc("Kernest Sample", range(0x20, 0x7e), true);
    return mockFontView(mock);
  },
  async openFont() {
    throw "Opening files needs the desktop app (npm run tauri dev).";
  },
  async saveFont() {
    throw "Saving needs the desktop app (npm run tauri dev).";
  },
  async closeFont() {
    mock = null;
  },
  async fixInterpolation() {
    throw "Fixing interpolation needs the desktop app (npm run tauri dev).";
  },
  async fontView(masterId) {
    return mockFontView(need(), masterId);
  },
  async fontInfo() {
    return mockInfo(need());
  },
  async setFontInfo(familyName, unitsPerEm, versionMajor, versionMinor) {
    if (!familyName.trim()) throw "Enter a family name.";
    if (unitsPerEm < 16 || unitsPerEm > 16384) throw "Units per em must be between 16 and 16384.";
    return editMeta(need(), (m) => Object.assign(m, { familyName: familyName.trim(), unitsPerEm, versionMajor, versionMinor }));
  },
  async scaleUpm() { throw new Error("Not available in the browser preview."); },
  async setNamedMetrics() { throw new Error("Not available in the browser preview."); },
  async setLocalizedFamilyNames() { throw new Error("Not available in the browser preview."); },
  async setStemFilter() { throw new Error("Not available in the browser preview."); },
  async paletteInfo() {
    const info = mockInfo(need());
    return { masters: info.masters, dimensions: {}, fitRange: null, status: info.status };
  },
  async setDimension() { throw new Error("Not available in the browser preview."); },
  async glyphMetricLines() { return []; },
  async moveMaster() { throw new Error("Not available in the browser preview."); },
  async setMetricEverywhere() { throw new Error("Not available in the browser preview."); },
  async setFontNames(names) {
    const trim = Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.trim()])) as unknown as FontNames;
    return editMeta(need(), (m) => { m.names = trim; });
  },
  async setFontDate(date) {
    const d = (date ?? "").trim();
    const m = d.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?Z?$/);
    if (d && !m) throw `"${d}" isn't a date such as 2026-01-31 or 2026-01-31 14:30.`;
    if (m && Number(m[1]) < 1904) throw "Fonts can't store dates before 1904.";
    const iso = m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}Z` : null;
    return editMeta(need(), (meta) => { meta.date = iso; });
  },
  async setNotes(text) {
    return editMeta(need(), (m) => { m.notes = text; });
  },
  async features() {
    throw "The Features editor needs the desktop app (npm run tauri dev).";
  },
  async setFeatures() {
    throw "The Features editor needs the desktop app (npm run tauri dev).";
  },
  async setAutomaticFeatures() {
    throw "The Features editor needs the desktop app (npm run tauri dev).";
  },
  async setBuiltInFeature() {
    throw "The Features editor needs the desktop app (npm run tauri dev).";
  },
  async updateFeatures() {
    throw "The Features editor needs the desktop app (npm run tauri dev).";
  },
  async setFeatureOrder() {
    throw "The Features editor needs the desktop app (npm run tauri dev).";
  },
  async showSnippetFolder() {},
  async featureSnippets() {
    return [];
  },
  async checkFeatureParameters() {
    return [];
  },
  async checkGlyphProcessing() {
    return [];
  },
  async previewFeatureImport() {
    throw "Importing features needs the desktop app (npm run tauri dev).";
  },
  async importFeatures() {
    throw "Importing features needs the desktop app (npm run tauri dev).";
  },
  async shapeText() {
    throw "The feature preview needs the desktop app (npm run tauri dev).";
  },
  async setHinting(h) {
    const ok = (v: number) => Number.isInteger(v) && v >= 1 && v <= 1000;
    if (!ok(h.rangeMin) || !ok(h.rangeMax)) throw "Hinting sizes must be between 1 and 1000 pixels per em.";
    if (h.rangeMin > h.rangeMax) throw "The smallest hinted size can't be larger than the largest.";
    if (h.increaseXHeight !== 0 && !(ok(h.increaseXHeight) && h.increaseXHeight >= 6)) throw "Increase x-height must be 0 (off) or between 6 and 1000.";
    return editMeta(need(), (m) => { m.hinting = { ...h }; });
  },
  async setAlignmentZones(masterId, zones) {
    for (const z of zones) {
      if (!Number.isFinite(z.position) || !Number.isFinite(z.size)) throw "Zone positions and sizes must be numbers.";
      if (z.size === 0) throw "A zone needs a size other than 0.";
    }
    return editMeta(need(), (m) => {
      const x = m.masters.find((k) => k.id === masterId);
      if (!x) throw `No master with id "${masterId}"`;
      x.alignmentZones = zones.map((z) => ({ ...z }));
    });
  },
  async setStems(masterId, stems) {
    for (const s of stems) {
      if (!s.name.trim()) throw "Every stem needs a name.";
      if (!Number.isFinite(s.value) || s.value <= 0) throw "Stem widths must be greater than 0.";
    }
    return editMeta(need(), (m) => {
      const x = m.masters.find((k) => k.id === masterId);
      if (!x) throw `No master with id "${masterId}"`;
      x.stems = stems.map((s) => ({ ...s }));
    });
  },
  async setControlInstructions(text) {
    return editMeta(need(), (m) => { m.controlInstructions = text.trimEnd(); });
  },
  async setPsHinting(ps) {
    if (ps) {
      if (!Number.isFinite(ps.blueScale) || ps.blueScale <= 0) throw "Blue scale must be greater than 0.";
      if (!Number.isFinite(ps.blueShift) || ps.blueShift < 0) throw "Blue shift must be 0 or more.";
      if (!Number.isFinite(ps.blueFuzz) || ps.blueFuzz < 0) throw "Blue fuzz must be 0 or more.";
    }
    return editMeta(need(), (m) => {
      m.psHinting = ps && JSON.stringify(ps) !== JSON.stringify(DEFAULT_PS_HINTING) ? { ...ps } : null;
    });
  },
  async setGasp(gasp) {
    if (gasp.some((r, i) => i > 0 && r.maxPpem <= gasp[i - 1].maxPpem)) throw "gasp ranges must go up in size, each larger than the one before.";
    if (gasp.length > 0 && gasp[gasp.length - 1].maxPpem !== 65535) throw "The last gasp range must end at 65535, so it covers every size.";
    if (gasp.some((r) => r.flags < 0 || r.flags > 15)) throw "gasp flags go from 0 to 15.";
    return editMeta(need(), (m) => { m.gasp = gasp.map((r) => ({ ...r })); });
  },
  async pixelPreview() {
    throw "The pixel preview needs the desktop app (npm run tauri dev).";
  },
  async setGrid(grid) {
    const whole = (v: number) => Number.isInteger(v) && v >= 0 && v <= 65535;
    if (grid && (!whole(grid.spacing) || !whole(grid.subdivision))) throw "Grid spacing and subdivision must be whole numbers.";
    return editMeta(need(), (m) => { m.grid = grid && grid.spacing > 0 && grid.subdivision > 0 ? { ...grid } : null; });
  },
  async setMasterGuides() {
    throw "Guides need the desktop app (npm run tauri dev).";
  },
  async setKeyboardIncrements() {
    throw "These settings need the desktop app (npm run tauri dev).";
  },
  async setOtherSwitches() {
    throw "These settings need the desktop app (npm run tauri dev).";
  },
  async setGlyphsVersion() {
    throw "These settings need the desktop app (npm run tauri dev).";
  },
  async setMasterIcon() {
    throw "These settings need the desktop app (npm run tauri dev).";
  },
  async setVerticalMetrics() {
    throw "Line spacing needs the desktop app (npm run tauri dev).";
  },
  async setCid() {
    throw "CID-keyed fonts need the desktop app (npm run tauri dev).";
  },
  async importCidMapping() {
    throw "CID-keyed fonts need the desktop app (npm run tauri dev).";
  },
  async clearCidMapping() {
    throw "CID-keyed fonts need the desktop app (npm run tauri dev).";
  },
  async setExportKernTable() {
    throw "The kern table setting needs the desktop app (npm run tauri dev).";
  },
  async setUseTypoMetrics() {
    throw "Line spacing needs the desktop app (npm run tauri dev).";
  },
  async setVirtualMasters() {
    throw "Virtual masters need the desktop app (npm run tauri dev).";
  },
  async setNumbers() {
    throw "Number values need the desktop app (npm run tauri dev).";
  },
  async describeFeatureToken() {
    throw "Token previews need the desktop app (npm run tauri dev).";
  },
  async setTtZones() {
    throw "Custom parameters need the desktop app (npm run tauri dev).";
  },
  async setTtStems() {
    throw "Custom parameters need the desktop app (npm run tauri dev).";
  },
  async ttFromPostscript() {
    throw "Custom parameters need the desktop app (npm run tauri dev).";
  },
  async setMasterCustomParameters() {
    throw "Custom parameters need the desktop app (npm run tauri dev).";
  },
  async setCustomParameters() {
    throw "Custom parameters need the desktop app (npm run tauri dev).";
  },
  async setGuides() {
    throw "Guides need the desktop app (npm run tauri dev).";
  },
  async setGuideScope() {
    throw "Guides need the desktop app (npm run tauri dev).";
  },
  async transform() {
    throw "Transforms need the desktop app (npm run tauri dev).";
  },
  async alignPreview() {
    return null;
  },
  async alignSelection() {
    throw "Aligning needs the desktop app (npm run tauri dev).";
  },
  async assignBackground() {
    throw "The background layer needs the desktop app (npm run tauri dev).";
  },
  async clearBackgrounds() {
    throw "The background layer needs the desktop app (npm run tauri dev).";
  },
  async editBackgrounds() {
    throw "The background layer needs the desktop app (npm run tauri dev).";
  },
  async backgroundEdit() {
    throw "The background layer needs the desktop app (npm run tauri dev).";
  },
  async updateBackground() {
    throw "The background layer needs the desktop app (npm run tauri dev).";
  },
  async measure() {
    throw "Measuring needs the desktop app (npm run tauri dev).";
  },
  async measureTextLine() {
    throw "Measuring needs the desktop app (npm run tauri dev).";
  },
  async setAxes(axes) {
    const tags = new Set<string>();
    for (const a of axes) {
      if (!a.name.trim()) throw "Every axis needs a name.";
      if (a.tag.length !== 4) throw `Axis tag "${a.tag}" must be 4 ASCII characters, like wght.`;
      if (tags.has(a.tag)) throw `Axis tag "${a.tag}" is used twice.`;
      tags.add(a.tag);
      if (!(a.min <= a.default && a.default <= a.max)) throw `Axis "${a.name}" needs minimum ≤ default ≤ maximum.`;
    }
    return editMeta(need(), (m) => {
      const fix = (loc: Location) => {
        for (const k of Object.keys(loc)) if (!tags.has(k)) delete loc[k];
        for (const a of axes) loc[a.tag] ??= designBounds(a)[1];
      };
      m.masters.forEach((x) => fix(x.location));
      m.instances.forEach((x) => fix(x.location));
      m.axes = axes.map((a) => ({ ...a }));
    });
  },
  async addMaster(copyFrom, name, location) {
    const d = need();
    const src = d.masters.find((m) => m.id === copyFrom);
    if (!src) throw `No master with id "${copyFrom}".`;
    if (!name.trim()) throw "Enter a master name.";
    const loc = checkLocation(d, location);
    let n = 1;
    while (d.masters.some((m) => m.id === `m${String(n).padStart(2, "0")}`)) n++;
    return editMeta(d, (m) => m.masters.push({ id: `m${String(n).padStart(2, "0")}`, name: name.trim(), location: loc, metrics: { ...src.metrics }, alignmentZones: src.alignmentZones.map((z) => ({ ...z })), stems: src.stems.map((s) => ({ ...s })) }));
  },
  async previewForeignMasters() {
    throw "Adding masters from another font needs the desktop app (npm run tauri dev).";
  },
  async addMasterAtInstance() {
    throw "Masters need the desktop app (npm run tauri dev).";
  },
  async addMasterFrom() {
    throw "Adding masters from another font needs the desktop app (npm run tauri dev).";
  },
  async compareFonts() {
    throw "Comparing fonts needs the desktop app (npm run tauri dev).";
  },
  async compareCounts() {
    return { spacing: 0, kerning: 0, details: 0 };
  },
  async compareMasters() {
    throw "Comparing fonts needs the desktop app (npm run tauri dev).";
  },
  async compareGlyph() {
    throw "Comparing fonts needs the desktop app (npm run tauri dev).";
  },
  async generateInstances() {
    throw "Generating instances needs the desktop app (npm run tauri dev).";
  },
  async updateMaster(id, name, location, metrics) {
    const d = need();
    if (!name.trim()) throw "Enter a master name.";
    const loc = checkLocation(d, location);
    return editMeta(d, (m) => {
      const x = m.masters.find((k) => k.id === id);
      if (!x) throw `No master with id "${id}".`;
      Object.assign(x, { name: name.trim(), location: loc, metrics: { ...metrics } });
    });
  },
  async removeMaster(id) {
    const d = need();
    if (d.masters.length === 1) throw "A font needs at least one master.";
    return editMeta(d, (m) => { m.masters = m.masters.filter((k) => k.id !== id); });
  },
  async parseNameRecords() {
    throw "Name table entries need the desktop app (npm run tauri dev).";
  },
  async setInstances(instances) {
    const d = need();
    const names = new Set<string>();
    const clean = instances.map((i) => {
      const name = i.name.trim();
      if (!name) throw "Every instance needs a name.";
      const fam = (i.familyName ?? "").trim();
      const familyName = fam && fam !== d.familyName ? fam : undefined;
      if (familyName && [...familyName].length > 63) throw `Family name "${familyName}" is too long; use at most 63 characters.`;
      const key = `${familyName ?? ""}\u0000${name}`;
      if (names.has(key)) throw familyName ? `Instance name "${name}" is used twice in family "${familyName}".` : `Instance name "${name}" is used twice.`;
      names.add(key);
      return { ...i, name, location: checkLocation(d, i.location), export: i.export ?? true, familyName };
    });
    return editMeta(d, (m) => { m.instances = clean; });
  },
  async setVariableFonts(variableFonts) {
    const d = need();
    const names = new Set<string>();
    const files = new Set<string>();
    const clean = variableFonts.map((s) => {
      const name = s.name.trim();
      const fileName = s.fileName.trim();
      if (!name) throw "Every variable font needs a name.";
      if (names.has(name)) throw `Variable font name "${name}" is used twice.`;
      names.add(name);
      if (!fileName) throw `Variable font "${name}" needs a file name.`;
      if (/[\\/:]/.test(fileName)) throw `File name "${fileName}" must not contain a path.`;
      if (files.has(fileName)) throw `File name "${fileName}" is used twice.`;
      files.add(fileName);
      const tags = new Set<string>();
      const axes = (s.axes ?? []).map((sub) => {
        const a = d.axes.find((x) => x.tag === sub.tag);
        if (!a) throw `Variable font "${name}" subsets unknown axis "${sub.tag}".`;
        if (tags.has(sub.tag)) throw `Variable font "${name}" lists axis "${sub.tag}" twice.`;
        tags.add(sub.tag);
        const lo = sub.min ?? a.min;
        const hi = sub.max ?? a.max;
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi || lo < a.min || hi > a.max)
          throw `Variable font "${name}" range on "${a.name}" must sit inside the axis range, minimum ≤ maximum.`;
        return { tag: sub.tag, min: sub.min ?? null, max: sub.max ?? null };
      });
      const glyphs = s.glyphs ?? [];
      for (const g of glyphs)
        if (!d.glyphs.some((x) => x.name === g)) throw `Variable font "${name}" keeps unknown glyph "${g}".`;
      return { name, fileName, axes, glyphs: [...glyphs], renameGlyphs: s.renameGlyphs, removeGlyphs: s.removeGlyphs, disabledMasters: s.disabledMasters };
    });
    return editMeta(d, (m) => { m.variableFonts = clean; });
  },
  async setGlyphOrder() {
    throw "Glyph order needs the desktop app (npm run tauri dev).";
  },
  async setExportPresets(presets) {
    const d = need();
    return editMeta(d, (m) => { m.exportPresets = structuredClone(presets); });
  },
  async exportPreset() {
    throw "Exporting fonts needs the desktop app (npm run tauri dev).";
  },
  async checkFonts() {
    throw "Font quality checks need the desktop app (npm run tauri dev).";
  },
  async saveQualityReport() {
    throw "Saving needs the desktop app (npm run tauri dev).";
  },
  async exportFont() {
    throw "Exporting fonts needs the desktop app (npm run tauri dev).";
  },
  async exportPlan() {
    return [];
  },
  async quickCheck() {
    return { wrongDirection: [], openPaths: [], outOfSync: [], empty: [], total: 0, hasDesigner: true, emptyNotdef: false, notdefLocked: false };
  },
  async fullCheck() {
    return { source: await this.quickCheck(), problems: [], report: null, checkError: null };
  },
  async exportedFaces() {
    return [];
  },
  async readFontFile(): Promise<ArrayBuffer> {
    throw new Error("Font files need the desktop app.");
  },
  async fixCheck(): Promise<DocStatus> {
    throw new Error("Fixes need the desktop app.");
  },
  async installExported() {
    throw "Installing fonts needs the desktop app (npm run tauri dev).";
  },
  async testInstall() {
    throw "Testing in other apps needs the desktop app (npm run tauri dev).";
  },
  async testUninstall() {
    return 0;
  },
  async installForUser() {
    throw "Installing fonts needs the desktop app (npm run tauri dev).";
  },
  async exportDestinations() {
    return [];
  },
  async webPreview() {
    throw "The web preview needs the desktop app (npm run tauri dev).";
  },
  async exportUfo() {
    throw "Exporting UFO sources needs the desktop app (npm run tauri dev).";
  },
  async setGlyphVerticalGroups() {
    throw "Vertical kerning groups need the desktop app (npm run tauri dev).";
  },
  async renameKerningGroup() {
    throw "Kerning groups need the desktop app (npm run tauri dev).";
  },
  async setMetricsKey() {
    throw "Metrics keys need the desktop app (npm run tauri dev).";
  },
  async updateMetrics() {
    throw "Metrics keys need the desktop app (npm run tauri dev).";
  },
  async guide() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async makeLetters() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async widenN() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async setArch() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async similarStems() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async stemPlan() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async applyStems() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async batchPathOperation() {
    throw "Batch edits need the desktop app (npm run tauri dev).";
  },
  async batchTransform() {
    throw "Batch edits need the desktop app (npm run tauri dev).";
  },
  async batchSetMetrics() {
    throw "Batch edits need the desktop app (npm run tauri dev).";
  },
  async dropImagesOnGlyphs() {
    throw "Images need the desktop app (npm run tauri dev).";
  },
  async updateMetricsFor() {
    throw "Metrics keys need the desktop app (npm run tauri dev).";
  },
  async copyGlyphs() {
    throw "Copying glyphs needs the desktop app (npm run tauri dev).";
  },
  async pasteSpecial() {
    throw "Paste Special needs the desktop app (npm run tauri dev).";
  },
  async importFont() {
    throw "Importing fonts needs the desktop app (npm run tauri dev).";
  },
  async collectionFaces() {
    return [];
  },
  async openGlyphs() {
    throw "Opening .glyphs needs the desktop app (npm run tauri dev).";
  },
  async glyphsSaveCheck() {
    return [];
  },
  async glyphsCopyCheck() {
    return [];
  },
  async saveGlyphs() {
    throw "Saving .glyphs needs the desktop app (npm run tauri dev).";
  },
  async saveAsCheck() {
    return [];
  },
  async saveAs() {
    throw "Saving .glyphs needs the desktop app (npm run tauri dev).";
  },
  async previewDrawings() {
    return [];
  },
  async importDrawings() {
    throw new Error("Importing drawings needs the desktop app.");
  },
  async listImportFiles() {
    return [];
  },
  async importSvgText() {
    throw "Importing SVG needs the desktop app (npm run tauri dev).";
  },
  async importSvgFiles() {
    throw "Importing SVG needs the desktop app (npm run tauri dev).";
  },
  async exportOutlinePdfs() {
    throw "Exporting outlines needs the desktop app (npm run tauri dev).";
  },
  async importOutlinePdfs() {
    throw "Importing outlines needs the desktop app (npm run tauri dev).";
  },
  async readMetricsSource() {
    throw "Importing metrics needs the desktop app (npm run tauri dev).";
  },
  async importMetrics() {
    throw "Importing metrics needs the desktop app (npm run tauri dev).";
  },
  async pasteOutlines() { throw new Error("Not available in the browser preview."); },
  async copyOutlines() { throw new Error("Not available in the browser preview."); },
  async clipboardText() { return navigator.clipboard.readText(); },
  async exportMetrics() { throw new Error("Not available in the browser preview."); },
  async updateGlyphInfo() { throw new Error("Not available in the browser preview."); },
  async searchGlyphInfo() { return []; },
  async browseGlyphs() {
    throw "Adding glyphs needs the desktop app (npm run tauri dev).";
  },
  async addGlyphs() {
    throw "Adding glyphs needs the desktop app (npm run tauri dev).";
  },
  async duplicateGlyphs() {
    throw "Duplicating glyphs needs the desktop app (npm run tauri dev).";
  },
  async removeGlyphs() {
    throw "Removing glyphs needs the desktop app (npm run tauri dev).";
  },
  async setGlyphExport() {
    throw "Changing export settings needs the desktop app (npm run tauri dev).";
  },
  async setGlyphsTags() {
    throw "Tags need the desktop app (npm run tauri dev).";
  },
  async suggestSpacing() {
    return { list: [], monospaced: false, noSmall: false, noCapitals: false };
  },
  async applySpacingSuggestions() {
    throw "Spacing suggestions need the desktop app (npm run tauri dev).";
  },
  async suggestKerning(_masterId, pairs) {
    return pairs.map(() => null);
  },
  async applyKerningSuggestions() {
    throw "Kerning suggestions need the desktop app (npm run tauri dev).";
  },
  async suggestGroups() {
    throw "Kerning groups need the desktop app (npm run tauri dev).";
  },
  async acceptGroupSuggestions() {
    throw "Kerning groups need the desktop app (npm run tauri dev).";
  },
  async setGlyphsGroups() {
    throw "Kerning groups for several glyphs need the desktop app (npm run tauri dev).";
  },
  async setGlyphTags() {
    throw "Tags need the desktop app (npm run tauri dev).";
  },
  // The preview reads no files: custom glyph data needs the desktop app.
  async glyphDataFiles() {
    return [];
  },
  async reloadGlyphData() {
    return [];
  },
  async setGlyphNote(glyph, note) {
    // The preview keeps the note but leaves it out of undo.
    const d = need();
    const g = findGlyph(d, glyph);
    g.note = note.trim() ? note.trimEnd() : undefined;
    g.lastChange = nowStamp();
    d.revision++;
    return status(d);
  },
  async setGlyphUnicodes() {
    throw "Unicode values need the desktop app (npm run tauri dev).";
  },
  async setWritingDirection() {
    throw "Writing directions need the desktop app (npm run tauri dev).";
  },
  async setVerticalMetric() {
    throw "Vertical metrics need the desktop app (npm run tauri dev).";
  },
  async suggestComponentName(glyph) {
    return `_part.${glyph}`;
  },
  async componentFromSelection() {
    throw "Component from Selection needs the desktop app (npm run tauri dev).";
  },
  async setColorLabel() {
    throw "Colour labels need the desktop app (npm run tauri dev).";
  },
  async setGlyphProperty() {
    throw "Glyph properties need the desktop app (npm run tauri dev).";
  },
  async setProductionName() {
    throw "Production names need the desktop app (npm run tauri dev).";
  },
  async setFilters() {
    throw "Saving filters needs the desktop app (npm run tauri dev).";
  },
  async evaluateFilter() {
    throw "Filters need the desktop app (npm run tauri dev).";
  },
  async renameGlyphs() {
    throw "Renaming needs the desktop app (npm run tauri dev).";
  },
  async languageCoverage() {
    const glyphs = mock?.glyphs ?? [];
    return MOCK_LANGUAGES.map(([language, sets]) => {
      const cps = [...new Set(sets.flatMap((s) => MOCK_SETS[s] ?? []))];
      const present = cps.filter((cp) => glyphs.some((g) => g.unicode === hexCp(cp))).length;
      return { language, sets, present, total: cps.length };
    });
  },
  async missingGlyphs(language) {
    const glyphs = mock?.glyphs ?? [];
    const sets = MOCK_LANGUAGES.find(([l]) => l === language)?.[1] ?? [];
    const cps = [...new Set(sets.flatMap((s) => MOCK_SETS[s] ?? []))];
    return cps
      .filter((cp) => !glyphs.some((g) => g.unicode === hexCp(cp)))
      .map((cp) => ({ name: `uni${hexCp(cp)}`, unicode: hexCp(cp) }));
  },
  async addMissing() {
    throw "Adding glyphs needs the desktop app (npm run tauri dev).";
  },
  async pathOperation() {
    throw "Path operations need the desktop app (npm run tauri dev).";
  },
  async pathEdit() {
    throw "Path operations need the desktop app (npm run tauri dev).";
  },
  async setPathStroke() {
    throw "Strokes need the desktop app (npm run tauri dev).";
  },
  async setPenPoint() {
    throw "Strokes need the desktop app (npm run tauri dev).";
  },
  async expandStrokes() {
    throw "Strokes need the desktop app (npm run tauri dev).";
  },
  async setAnnotations() {
    throw "Annotations need the desktop app (npm run tauri dev).";
  },
  async setLayerImage() {
    throw "Images need the desktop app (npm run tauri dev).";
  },
  async addLayerImage() {
    throw "Images need the desktop app (npm run tauri dev).";
  },
  async traceLayerImage() {
    throw "Images need the desktop app (npm run tauri dev).";
  },
  async layerImageData() {
    return null;
  },
  async glyphPictures() {
    return [];
  },
  async addGlyphBitmap() {
    throw "Bitmaps need the desktop app (npm run tauri dev).";
  },
  async resizeGlyphBitmap() {
    throw "Bitmaps need the desktop app (npm run tauri dev).";
  },
  async addGlyphSvg() {
    throw "SVG drawings need the desktop app (npm run tauri dev).";
  },
  async placeGlyphPicture() {
    return [];
  },
  async removeGlyphPicture() {
    return [];
  },
  async hoiView() {
    return { axes: [], axis: "", curves: [] };
  },
  async masterCompatibility(glyph, masterId) {
    // The preview mock has one drawing for every master: one compatible layer.
    const g = need().glyphs.find((x) => x.name === glyph);
    if (!g) throw `There is no glyph named "${glyph}".`;
    const paths = g.paths.map((p, index) => {
      const nodes = p.nodes;
      const start = Math.max(0, nodes.findIndex((n) => n.kind !== "offcurve"));
      const at = (i: number): [number, number] => [nodes[i % nodes.length].x, nodes[i % nodes.length].y];
      const segments: CompatSegment[] = [];
      let from = at(start);
      let handles: [number, number][] = [];
      const end = p.closed ? start + nodes.length : nodes.length - 1;
      for (let i = start + 1; i <= end; i++) {
        if (nodes[i % nodes.length].kind === "offcurve") { handles.push(at(i)); continue; }
        segments.push({ from, handles, to: at(i), status: "ok" });
        from = at(i);
        handles = [];
      }
      return { index, start: at(start), center: at(start), closed: p.closed, segments, status: "ok" as const };
    });
    const components = g.components.map((c, i) => ({ index: g.paths.length + i, base: c.base, at: [c.transform[4], c.transform[5]] as [number, number], status: "ok" as const }));
    return { layers: [{ key: masterId, name: "Regular", master: true, paths, components, anchors: [] }], compatible: true };
  },
  async glyphsUsing(glyph) {
    const d = need();
    const uses = (g: MockGlyph, base: string) => g.components.some((c) => c.base === base);
    const found = new Set<string>();
    const queue = [glyph];
    while (queue.length) {
      const current = queue.pop()!;
      for (const g of d.glyphs) {
        if (g.name === glyph || found.has(g.name) || !uses(g, current)) continue;
        found.add(g.name);
        queue.push(g.name);
      }
    }
    return d.glyphs.filter((g) => found.has(g.name)).map((g) => ({ name: g.name, direct: uses(g, glyph) }));
  },
  async setHoi() {
    throw "Interpolation curves need the desktop app (npm run tauri dev).";
  },
  async setTtHints() {
    throw "TrueType hints need the desktop app (npm run tauri dev).";
  },
  async ttPreview() {
    throw "TrueType hints need the desktop app (npm run tauri dev).";
  },
  async ttWaterfall() {
    throw "TrueType hints need the desktop app (npm run tauri dev).";
  },
  async ttPoints() {
    return [];
  },
  async autohintTt() {
    throw "TrueType hints need the desktop app (npm run tauri dev).";
  },
  async setPathMask() {
    throw "Masks need the desktop app (npm run tauri dev).";
  },
  async setPathName() {
    throw "Shape names need the desktop app (npm run tauri dev).";
  },
  async reorderShapes() {
    throw "Masks need the desktop app (npm run tauri dev).";
  },
  async setCornerParts() {
    throw "Corner components need the desktop app (npm run tauri dev).";
  },
  async addPathPart() {
    throw "Corner components need the desktop app (npm run tauri dev).";
  },
  async setPathPart() {
    throw "Corner components need the desktop app (npm run tauri dev).";
  },
  async decomposeParts() {
    throw "Corner components need the desktop app (npm run tauri dev).";
  },
  async addPixelGlyph() {
    throw "The pixel tool needs the desktop app (npm run tauri dev).";
  },
  async setPixels() {
    throw "The pixel tool needs the desktop app (npm run tauri dev).";
  },
  async setPathLocked() {
    throw "Locking paths needs the desktop app (npm run tauri dev).";
  },
  async setComponentLocked() {
    throw "Locking components needs the desktop app (npm run tauri dev).";
  },
  async setGlyphLocked() {
    throw "Locking glyphs needs the desktop app (npm run tauri dev).";
  },
  async runFilter() {
    throw "Filters need the desktop app (npm run tauri dev).";
  },
  async filterPreview() {
    throw "Filters need the desktop app (npm run tauri dev).";
  },
  async glyphLayers(glyph) {
    const d = need();
    return d.masters.filter(() => findGlyph(d, glyph)).map((m) => ({ key: m.id, kind: "master" as const, label: m.name, masterId: m.id, masterName: m.name }));
  },
  async addBraceLayer() {
    throw "Intermediate layers need the desktop app (npm run tauri dev).";
  },
  async addBracketLayers() {
    throw "Alternate layers need the desktop app (npm run tauri dev).";
  },
  async updateLayerPosition() {
    throw "Intermediate and alternate layers need the desktop app (npm run tauri dev).";
  },
  async addBackupLayer() {
    throw "Backups need the desktop app (npm run tauri dev).";
  },
  async useBackupLayer() {
    throw "Backups need the desktop app (npm run tauri dev).";
  },
  async removeLayer() {
    throw "Intermediate and alternate layers need the desktop app (npm run tauri dev).";
  },
  async takeLaunchPaths() {
    return [];
  },
  async takeLaunchLinks() {
    return [];
  },
  async setPalettes() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async setMasterPalettes() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async addColorLayer() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async setColorPaint() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async setMasterPaint() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async setColorStyle() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async duplicateColorLayer() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async renameColorLayer() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async dragColorLayer() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async copyColors() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async masterColorPaint() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async openFontWindow() {
    throw "This needs the desktop app (npm run tauri dev).";
  },
  async focusFont() {
    return false;
  },
  async openFonts() {
    return [];
  },
  async isActiveDocument() {
    return true;
  },
  async compareFamily(): Promise<FamilyReport> {
    throw "This needs the desktop app (npm run tauri dev).";
  },
  async exportAll(): Promise<ExportReport> {
    throw "This needs the desktop app (npm run tauri dev).";
  },
  async exitApp() {},
  async setGlyphClipboard() {},
  async glyphClipboard() {
    return null;
  },
  async componentBases() {
    return [];
  },
  async openGlyphWindow() {
    throw "The preview window needs the desktop app (npm run tauri dev).";
  },
  async openPreviewWindow() {
    throw "The preview window needs the desktop app (npm run tauri dev).";
  },
  async previewFontBytes() {
    throw "The preview window needs the desktop app (npm run tauri dev).";
  },
  async moveColorLayer() {
    throw "Colour fonts need the desktop app (npm run tauri dev).";
  },
  async setSmartAxes() {
    throw "Smart components need the desktop app (npm run tauri dev).";
  },
  async addSmartPole() {
    throw "Smart components need the desktop app (npm run tauri dev).";
  },
  async setComponentSmart() {
    throw "Smart components need the desktop app (npm run tauri dev).";
  },
  async addAnchor() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async moveAnchors() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async renameAnchor() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async setAnchorContext() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async removeAnchors() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async setDefaultAnchors() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async markCloud() {
    return [];
  },
  async partPreviews() {
    return [];
  },
  async smartView() {
    return { axes: [], poles: [], shapes: [], bounds: null, usedIn: [] };
  },
  async partSuggestions() {
    return [];
  },
  async resetAnchors() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async reorderLayer() {
    throw "Layers need the desktop app (npm run tauri dev).";
  },
  async renameBackupLayer() {
    throw "Backups need the desktop app (npm run tauri dev).";
  },
  async setComponentAlign() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async setComponentAnchor() {
    throw "Anchors need the desktop app (npm run tauri dev).";
  },
  async createComposites() {
    throw "Building composites needs the desktop app (npm run tauri dev).";
  },
  async addComponentToAll() {
    throw "Building composites needs the desktop app (npm run tauri dev).";
  },
  async decomposeComponents() {
    throw "Building composites needs the desktop app (npm run tauri dev).";
  },
  async shapeMatches() {
    return [];
  },
  async copyMasterShapes() {
    throw "Copying between masters needs the desktop app (npm run tauri dev).";
  },
  async mastersMatch() {
    return [];
  },
  async fixAllInterpolation() {
    throw "Fixing interpolation needs the desktop app (npm run tauri dev).";
  },
  async lineUpHandles() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async matchShapeOrder() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async masterFigures() {
    return [];
  },
  async compatibility() {
    return [];
  },
  async glyphLayer(glyph) {
    const d = need();
    return mockLayer(d, findGlyph(d, glyph));
  },
  async updateLayer(glyph, _m, width, paths, components) {
    const d = need();
    const g = findGlyph(d, glyph);
    for (const c of components ?? []) {
      if (!d.glyphs.some((x) => x.name === c.base)) throw `There is no glyph named "${c.base}" to use as a component.`;
      if (wouldCycle(d, glyph, c.base)) throw `"${c.base}" can't be a component of "${glyph}": it would contain itself.`;
    }
    mockApply(d, g, { width, paths, components: components ?? g.components });
    return mockLayer(d, g);
  },
  async setMasterStem() {
    throw "Shared shapes need the desktop app (npm run tauri dev).";
  },
  async setMetric(glyph, _m, metric, value) {
    const d = need();
    const g = findGlyph(d, glyph);
    const b = pointBounds(resolved(d, g));
    if (metric === "width") mockApply(d, g, { ...g, width: value });
    else if (!b) throw `"${glyph}" has no outlines to set a sidebearing on`;
    else if (metric === "rsb") mockApply(d, g, { ...g, width: b.maxX + value });
    else {
      const dx = metric === "shift" ? value : value - b.minX;
      mockApply(d, g, {
        width: metric === "shift" ? g.width : g.width + dx,
        paths: transformPaths(g.paths, [1, 0, 0, 1, dx, 0]),
        components: g.components.map((c) => ({ base: c.base, transform: [c.transform[0], c.transform[1], c.transform[2], c.transform[3], c.transform[4] + dx, c.transform[5]] })),
      });
    }
    return mockLayer(d, g);
  },
  async setGlyphHints(glyph, _m, hints) {
    const d = need();
    const g = findGlyph(d, glyph);
    for (const h of hints) {
      if (!Number.isFinite(h.position) || !Number.isFinite(h.width) || h.width < 0) throw "Hint positions must be numbers and widths 0 or more.";
    }
    mockApply(d, g, { ...snap(g), hints: hints.map((h) => ({ ...h })) });
    return mockLayer(d, g);
  },
  async autohintGlyph() {
    return [];
  },
  async setGlyphNoAutohint(glyph, _m, noAutohint) {
    const d = need();
    const g = findGlyph(d, glyph);
    g.noAutohint = noAutohint;
    return mockLayer(d, g);
  },
  async setUndoContext() {
    // The browser mock keeps one history for the whole font.
    return status(need());
  },
  async undo() {
    const d = need();
    const c = d.undo.pop();
    if (!c) return null;
    d.redo.push(c);
    return undoStep(d, c, false);
  },
  async redo() {
    const d = need();
    const c = d.redo.pop();
    if (!c) return null;
    d.undo.push(c);
    return undoStep(d, c, true);
  },
  async textLayout(text) {
    const d = need();
    const lines = parseText(d, text).map((line) =>
      line.map((t, i): TextItem => {
        if ("missing" in t) return { type: "missing", text: t.missing, rtl: false };
        const g = findGlyph(d, t.name);
        const next = line[i + 1];
        const k = next && "name" in next ? pairValue(d, t.name, next.name) : null;
        return {
          type: "glyph", name: g.name, unicode: g.unicode, incompatible: false, width: g.width, ...sb(d, g), leftGroup: g.leftGroup, rightGroup: g.rightGroup, topGroup: null, bottomGroup: null,
          rtl: false, vAdvance: METRICS.ascender - METRICS.descender, vOrigin: METRICS.ascender, tsb: null, bsb: null,
          kern: k?.value ?? 0, kernKind: k?.kind ?? null, kernLeft: k?.left ?? null, kernRight: k?.right ?? null, svg: pathsToSvg(resolved(d, g)),
        };
      }),
    );
    return { lines, metrics: METRICS, status: status(d) };
  },
  async setGlyphKerning(_m, left, right, mode, value) {
    const d = need();
    findGlyph(d, left);
    findGlyph(d, right);
    const l = leftKey(d, left, mode === "group" || mode === "rightException");
    const r = rightKey(d, right, mode === "group" || mode === "leftException");
    setPair(d, l, r, value);
    return { left: l, right: r, value: Math.round(value), status: status(d) };
  },
  async kerningList() {
    const d = need();
    const groups = [...new Set(d.glyphs.flatMap((g) => [g.leftGroup, g.rightGroup]).filter((g): g is string => !!g))].sort();
    return { pairs: d.kerning.map((p) => ({ ...p })), groups, status: status(d) };
  },
  async setKerningPair(_m, left, right, value) {
    const d = need();
    for (const s of [left.trim(), right.trim()]) {
      if (!s) throw "A kerning pair needs a glyph or @group on both sides.";
      if (s.startsWith("@") ? s.length < 2 : !d.glyphs.some((g) => g.name === s)) throw `There is no glyph named "${s}".`;
    }
    setPair(d, left.trim(), right.trim(), value);
    return status(d);
  },
  async setGlyphGroups(glyph, leftGroup, rightGroup) {
    const d = need();
    const g = findGlyph(d, glyph);
    const clean = (s: string | null) => (s ? s.trim().replace(/^@/, "") || null : null);
    const after: [string | null, string | null] = [clean(leftGroup), clean(rightGroup)];
    if (after.some((s) => s && /\s/.test(s))) throw "Group names cannot contain spaces";
    const before: [string | null, string | null] = [g.leftGroup, g.rightGroup];
    if (before[0] !== after[0] || before[1] !== after[1]) {
      [g.leftGroup, g.rightGroup] = after;
      record(d, { kind: "groups", glyph, before, after });
    }
    return status(d);
  },
  async getSettings() {
    return mockSettingsView();
  },
  async setAppearance(appearance) {
    mockSettings.appearance = structuredClone(appearance);
    return mockSettingsView();
  },
  async setUserSettings(user) {
    mockSettings.user = structuredClone(user);
    return mockSettingsView();
  },
  async fontChangedTimes(paths) {
    return paths.map(() => null);
  },
  async takeCrashLog() {
    return null;
  },
  async openKernestFolder() {
    throw "Opening folders needs the desktop app (npm run tauri dev).";
  },
  async listBackups() {
    return [];
  },
  async restoreBackup(): Promise<DocStatus> {
    throw "Backups need the desktop app (npm run tauri dev).";
  },
  async saveCopy(): Promise<{ path: string; exists: boolean }> {
    throw "Saving needs the desktop app (npm run tauri dev).";
  },
  async backupFont() {
    return null;
  },
  async setOnboarding(onboarding) {
    mockSettings.onboarding = structuredClone(onboarding);
    return mockSettingsView();
  },
  async recordMilestone(milestone) {
    if (!mockSettings.onboarding.completed.includes(milestone)) mockSettings.onboarding.completed.push(milestone);
    return mockSettingsView();
  },
  async setUpdateBeta(beta) {
    mockSettings.updates.beta = beta;
    return mockSettingsView();
  },
  async setUpdateCheck(enabled) {
    mockSettings.updates.enabled = enabled;
    return mockSettingsView();
  },
  async checkUpdates() {
    return { currentVersion: __APP_VERSION__, latestVersion: null, available: false, checkedAt: null, error: null };
  },
  async installUpdate() {
    throw "Updating needs the desktop app.";
  },
  async tidyKerning() {
    throw "Compress and Clean Up need the desktop app (npm run tauri dev).";
  },
  async pasteKerning() {
    throw "Pasting kerning needs the desktop app (npm run tauri dev).";
  },
  async setPluginEnabled(name, enabled) {
    mockSettings.pluginEnabled[name] = enabled;
    return mockSettingsView();
  },
  async setShortcut(action, shortcut) {
    const s = shortcut.trim();
    if (s) mockSettings.shortcuts[action] = s;
    else delete mockSettings.shortcuts[action];
    return mockSettingsView();
  },
  async resetShortcuts() {
    mockSettings.shortcuts = {};
    return mockSettingsView();
  },
  async setPythonPath(path) {
    mockSettings.pythonPath = path && path.trim() ? path.trim() : null;
    return mockSettingsView();
  },
  async listScripts() {
    return [];
  },
  async listPlugins() {
    return [];
  },
  async runScript() {
    throw "Running scripts needs the desktop app (npm run tauri dev).";
  },
  async cancelScript() {},
  async runFilterPlugin() {
    throw "Running plug-ins needs the desktop app (npm run tauri dev).";
  },
  async reporterDraw() {
    return [];
  },
  async palettePreview() {
    return { ok: true, output: [], applied: false, revision: 0, draw: [] };
  },
  async inspectPlugin(): Promise<PackageInfo> {
    throw "Installing plug-ins needs the desktop app (npm run tauri dev).";
  },
  async installPlugin() {},
  async removePlugin() {},
  async removeScript() {},
  async fetchCatalogue() {
    return { entries: [], problems: [] };
  },
  async installFromCatalogue() {},
  async setRepositories(repositories: string[]) {
    mockSettings.repositories = repositories;
    return mockSettingsView();
  },
  async openTemplatesFolder() {},
  async scriptsFolder() {
    return "";
  },
  async readScript(): Promise<string> {
    throw "Scripts need the desktop app (npm run tauri dev).";
  },
  async writeScript(): Promise<void> {
    throw "Scripts need the desktop app (npm run tauri dev).";
  },
  async openScriptsFolder() {
    throw "Opening folders needs the desktop app (npm run tauri dev).";
  },
  async openPluginsFolder() {
    throw "Opening folders needs the desktop app (npm run tauri dev).";
  },
  async onScriptOutput() {
    return () => {};
  },
  async pythonInfo() {
    return { path: "", version: null, bundled: false };
  },
  async listPythonModules() {
    return [];
  },
  async installPythonModule() {
    throw "Installing modules needs the desktop app (npm run tauri dev).";
  },
};

export const backend: Backend = isTauri ? tauriBackend : mockBackend;

/** Turns a rejected command (a string from Rust, or an Error) into a message. */
/** An error as text in the UI language. */
export function errorMessage(e: unknown): string {
  if (typeof e === "string") return translateMessage(e);
  if (e instanceof Error) return translateMessage(e.message);
  return String(e);
}
