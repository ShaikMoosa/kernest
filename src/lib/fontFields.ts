// Small pieces the Font settings fields share.
import { createContext } from "react";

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
