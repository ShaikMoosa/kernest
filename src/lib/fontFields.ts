// Small pieces the Font settings fields share.
import { createContext } from "react";
import type { VerticalMetrics } from "./backend";

/** SMO-75 · The text tokens the export fills in (kernest_core::tokens::TOKENS). */
export const TEXT_TOKENS: [string, string][] = [
  ["familyName", "The family name (an instance's own family, if it has one)"],
  ["styleName", "The style being exported, such as Bold"],
  ["year", "The year of the export"],
  ["version", "The version, such as 1.002"],
  ["versionMajor", "The major version number"],
  ["versionMinor", "The minor version number"],
  ["designer", "The designer"],
  ["manufacturer", "The manufacturer"],
  ["vendorID", "The four-letter vendor ID"],
];
/** Where number fields report input that isn't a number. */
export const FieldError = createContext<(message: string) => void>(() => {});

export const num = (s: string) => Number(s.trim().replace("−", "-"));

/** The line spacing and underline numbers of a master. */
export const LINE_SPACING: { key: keyof VerticalMetrics; label: string }[] = [
  { key: "typoAscender", label: "Typo ascender" },
  { key: "typoDescender", label: "Typo descender" },
  { key: "typoLineGap", label: "Typo line gap" },
  { key: "hheaAscender", label: "hhea ascender" },
  { key: "hheaDescender", label: "hhea descender" },
  { key: "hheaLineGap", label: "hhea line gap" },
  { key: "winAscent", label: "Win ascent" },
  { key: "winDescent", label: "Win descent" },
  { key: "underlineThickness", label: "Underline thickness" },
  { key: "underlinePosition", label: "Underline position" },
];
