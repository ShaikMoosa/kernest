// The pages of the two settings screens, listed once: each screen shows them and search finds them.

import { t } from "./i18n";

/** The tabs of the Settings dialog. */
export const settingsTabs = () => [
  { id: "appearance", label: t("Appearance") },
  { id: "user", label: t("Files and backups") },
  { id: "updates", label: t("Updates") },
  { id: "samples", label: t("Sample strings") },
  { id: "glyphdata", label: t("Glyph data") },
  { id: "plugins", label: t("Plug-ins") },
  { id: "shortcuts", label: t("Keyboard shortcuts") },
  { id: "python", label: t("Python") },
] as const;

/** What a page of the new layout holds under the names the old one gives it, for search. */
export const formerNames = (id: string): string[] => ({
  general: [t("General")],
  exports: [t("Styles (instances)")],
  features: [t("OpenType features")],
  masters: [t("Weights (masters)"), t("Axes")],
  tech: [t("Custom parameters"), t("Other"), t("Hinting")],
  order: [t("Other")],
} as Record<string, string[]>)[id] ?? [];

/** The sections of Font settings; the new layout calls the first one Details. */
export const infoGroups = (newLayout = false) => [
  { id: "general", label: newLayout ? t("Details") : t("General") },
  ...(newLayout ? [{ id: "lines", label: t("Heights and lines") }] : []),
  ...(newLayout ? [] : [{ id: "axes", label: t("Axes") }]),
  { id: "masters", label: newLayout ? t("Masters and axes") : t("Weights (masters)") },
  { id: "exports", label: newLayout ? t("Styles") : t("Styles (instances)") },
  ...(newLayout ? [{ id: "colours", label: t("Colour palettes") }] : []),
  { id: "features", label: newLayout ? t("Features") : t("OpenType features") },
  ...(newLayout
    ? [{ id: "tech", label: t("Font tech") }, { id: "order", label: t("Glyph order") }]
    : [{ id: "params", label: t("Custom parameters") }, { id: "other", label: t("Other") }]),
  { id: "notes", label: t("Notes") },
] as const;
