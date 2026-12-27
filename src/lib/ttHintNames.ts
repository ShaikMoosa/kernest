import type { TtHint } from "./backend";
import { t } from "./i18n";

/** The instruction's name and, for those with one, its key in the Instructor. */
export function hintName(h: TtHint): string {
  switch (h.kind) {
    case "anchor": return t("Snap (A)");
    case "stem": return t("Stem (S)");
    case "align": return t("Shift (F)");
    case "interpolate": return t("Interpolate (G)");
    case "delta": return t("Delta (E)");
    case "diagonal": return t("Diagonal");
  }
}
