// A filter's values, their limits and wording, shared by the filter dialog and the
// Effects panel (SMO-538).
import type { FilterName, FilterParams } from "./backend";
import { mulAffine, originPoint, svgBounds } from "./outline";
import { t } from "./i18n";

export interface Values {
  radius: string; offsetX: string; offsetY: string; makeStroke: boolean; keepOriginal: boolean; keepBox: boolean;
  mx: string; my: string; sx: string; sy: string; rot: string; kx: string; ky: string; origin: number;
  // SMO-70
  angle: string; distance: string; spacing: string; thickness: string;
  segment: string; jitterX: string; jitterY: string;
  widthPercent: string; lsb: string; rsb: string; percent: string;
}

const DEFAULTS: Values = {
  radius: "10", offsetX: "10", offsetY: "0", makeStroke: false, keepOriginal: false, keepBox: true, mx: "0", my: "0", sx: "100", sy: "100", rot: "0", kx: "0", ky: "0", origin: 4,
  angle: "45", distance: "30", spacing: "20", thickness: "8", segment: "20", jitterX: "5", jitterY: "5",
  widthPercent: "100", lsb: "0", rsb: "0", percent: "50",
};

/** The default radius differs between Round Corners and Rounded Font. */
const DEFAULT_RADIUS: Partial<Record<FilterName, string>> = { "rounded-font": "20" };

export const loadFilter = (name: FilterName): { values: Values; allMasters: boolean } => {
  try {
    const saved = JSON.parse(localStorage.getItem(`kernest.filter.${name}`) ?? "null");
    if (saved && typeof saved === "object") {
      return { values: { ...DEFAULTS, ...saved.values }, allMasters: saved.allMasters !== false };
    }
  } catch {
    // Start from the defaults.
  }
  return { values: { ...DEFAULTS, radius: DEFAULT_RADIUS[name] ?? DEFAULTS.radius }, allMasters: true };
};

/** The filter's name, translated. */
export function filterTitle(name: FilterName): string {
  switch (name) {
    case "round-corners": return t("Round Corners");
    case "offset-curve": return t("Offset Curve");
    case "transformations": return t("Transformations");
    case "extrude": return t("Extrude");
    case "hatch-outline": return t("Hatch Outline");
    case "roughen": return t("Roughen");
    case "rounded-font": return t("Rounded Font");
    case "transform-metrics": return t("Transform Metrics");
    case "interpolate-background": return t("Interpolate with Background");
  }
}

/** What the filter does, in a sentence. */
export function filterNote(name: FilterName): string {
  switch (name) {
    case "round-corners": return t("Rounds sharp corners with a curve of this radius. Every master keeps the same number of points.");
    case "offset-curve": return t("Moves the outline outwards or inwards. Make stroke turns a path into a filled band.");
    case "transformations": return t("Moves, scales, rotates and skews the drawing. Locked paths stay put.");
    case "extrude": return t("Sweeps the outline in a direction, like a shadow or a 3D block, and merges the result.");
    case "hatch-outline": return t("Fills the outline with parallel bars instead of a solid shape.");
    case "roughen": return t("Redraws the outline as short straight segments and moves each point a little at random. Each glyph gets its own pattern, the same every time.");
    case "rounded-font": return t("Rounds every corner, outside and inside, with this radius. Parts thinner than twice the radius disappear.");
    case "transform-metrics": return t("Scales the advance width, keeping the drawing centred, then adds to the sidebearings.");
    case "interpolate-background": return t("Moves the outline towards the background layer; 0% keeps it, 100% makes it the background. The background must match the outline point for point.");
  }
}

const num = (s: string) => {
  const n = Number(s);
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};

/** The settings as the engine takes them, or null while a field is not a number. */
export function filterParams(name: FilterName, v: Values, baseD: string): FilterParams | null {
  if (name === "round-corners") {
    const radius = num(v.radius);
    return radius === null || radius < 0 ? null : { radius };
  }
  if (name === "offset-curve") {
    const x = num(v.offsetX), y = num(v.offsetY);
    return x === null || y === null ? null : { offsetX: x, offsetY: y, makeStroke: v.makeStroke };
  }
  if (name === "extrude") {
    const angle = num(v.angle), distance = num(v.distance);
    return angle === null || distance === null ? null : { angle, distance, keepOriginal: v.keepOriginal };
  }
  if (name === "hatch-outline") {
    const angle = num(v.angle), spacing = num(v.spacing), thickness = num(v.thickness);
    return angle === null || spacing === null || thickness === null || thickness < 1 || spacing <= thickness ? null : { angle, spacing, thickness };
  }
  if (name === "roughen") {
    const segment = num(v.segment), jitterX = num(v.jitterX), jitterY = num(v.jitterY);
    return segment === null || jitterX === null || jitterY === null || segment < 1 || jitterX < 0 || jitterY < 0 ? null : { segment, jitterX, jitterY };
  }
  if (name === "rounded-font") {
    const radius = num(v.radius);
    return radius === null || radius < 0.5 ? null : { radius };
  }
  if (name === "transform-metrics") {
    const widthPercent = num(v.widthPercent), lsb = num(v.lsb), rsb = num(v.rsb);
    return widthPercent === null || lsb === null || rsb === null || widthPercent <= 0 ? null : { widthPercent, lsb, rsb };
  }
  if (name === "interpolate-background") {
    const percent = num(v.percent);
    return percent === null ? null : { percent };
  }
  const mx = num(v.mx), my = num(v.my), sx = num(v.sx), sy = num(v.sy), rot = num(v.rot), kx = num(v.kx), ky = num(v.ky);
  if ([mx, my, sx, sy, rot, kx, ky].some((n) => n === null)) return null;
  const b = svgBounds(baseD);
  const o = b ? originPoint(b, v.origin) : { x: 0, y: 0 };
  const r = (rot! * Math.PI) / 180;
  const scale = [sx! / 100, 0, 0, sy! / 100, 0, 0];
  const skew = [1, Math.tan((ky! * Math.PI) / 180), Math.tan((kx! * Math.PI) / 180), 1, 0, 0];
  const rotate = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
  const move = [1, 0, 0, 1, mx!, my!];
  // Same order as the Edit View's transform panel: scale, skew, rotate, then move.
  const affine = mulAffine(move, mulAffine(rotate, mulAffine(skew, scale)));
  return { affine, origin: [o.x, o.y] };
}

/** Why Apply is off, when the fields hold numbers the filter can't use. */
export function filterProblem(name: FilterName, v: Values, p: FilterParams | null): string | null {
  if (p) return null;
  const n = (k: keyof Values) => num(v[k] as string);
  if (name === "hatch-outline" && n("spacing") !== null && n("thickness") !== null && n("angle") !== null)
    return t("The bars need a thickness of at least 1 and a spacing larger than it.");
  if (name === "roughen" && n("segment") !== null && n("jitterX") !== null && n("jitterY") !== null)
    return t("The segment length must be at least 1, and the amounts 0 or more.");
  if (name === "rounded-font" && n("radius") !== null) return t("The radius must be at least 0.5.");
  if (name === "round-corners" && n("radius") !== null) return t("The radius can't be negative.");
  if (name === "transform-metrics" && n("widthPercent") !== null && n("lsb") !== null && n("rsb") !== null)
    return t("The width must be above 0% and the sidebearings numbers.");
  return t("Enter numbers in every field.");
}
