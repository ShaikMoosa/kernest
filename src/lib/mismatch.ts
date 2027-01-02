// What is wrong with a letter's masters, in the words of the Masters drawings.
import type { Mismatch } from "./backend";
import { t, translateMessage } from "./i18n";

/** A Compare card's title, for a letter that can't be blended. */
export function mismatchTitle(m: Mismatch): string {
  if (m.kind === "order") return t("Different shape order");
  if (m.kind === "points" && m.points) return Math.abs(m.points[0] - m.points[1]) === 1 ? t("One extra point") : t("Different number of points");
  return t("Shapes don’t match");
}

/** Under the title. */
export function mismatchDetail(m: Mismatch): string {
  if (m.kind === "order" && m.shape) return t("Shape {a} in {reference} is shape {b} in {master}", { a: m.shape[0], reference: m.reference, b: m.shape[1], master: m.master });
  if (m.kind === "points" && m.points) return t("{reference} has {a} points, {master} has {b}", { reference: m.reference, a: m.points[0], master: m.master, b: m.points[1] });
  return translateMessage(m.message);
}

/** Compare's "What happens", for a letter that only looks odd. */
export function mismatchHappens(m: Mismatch): string {
  if (m.kind === "start") return t("The start point is on another side");
  if (m.kind === "direction") return t("A shape runs the other way round");
  if (m.kind === "order") return t("Two shapes may have changed places");
  if (m.kind === "kink") return m.near ? t("A kink appears near {name}", { name: m.near }) : t("A kink appears in between");
  if (m.kind === "thin") return t("A stroke gets thinner in the middle");
  return translateMessage(m.message);
}

/** Edit's one line after the letter's name. */
export function mismatchShort(m: Mismatch): string {
  const values = { master: m.master };
  if (m.kind === "start") return t("start point differs in {master}", values);
  if (m.kind === "direction") return t("a shape runs the other way in {master}", values);
  if (m.kind === "order") return t("shape order differs in {master}", values);
  if (m.kind === "points") return t("point count differs in {master}", values);
  if (m.kind === "thin") return t("a stroke gets thinner in between");
  if (m.kind === "kink") return m.near ? t("a kink appears near {name}", { name: m.near }) : t("a kink appears in between");
  return translateMessage(m.message);
}
