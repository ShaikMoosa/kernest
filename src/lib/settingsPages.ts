// The pages of the two settings screens, listed once: each screen shows them and search finds them.

import { t } from "./i18n";

/** The tabs of the Settings dialog, or the pages of the new layout's Settings. */
export const settingsTabs = (newLayout = false) => newLayout
  ? [
    { id: "appearance", label: t("Look") },
    { id: "editor", label: t("Glyph editor") },
    { id: "user", label: t("Files and backups") },
    { id: "shortcuts", label: t("Shortcuts") },
    { id: "samples", label: t("Sample texts") },
    { id: "plugins", label: t("Plug-ins and scripts") },
    { id: "updates", label: t("Updates") },
    // The two "For experts" pages come last.
    { id: "python", label: t("Python") },
    { id: "glyphdata", label: t("Glyph data") },
  ] as const
  : [
    { id: "appearance", label: t("Appearance") },
    { id: "user", label: t("Files and backups") },
    { id: "updates", label: t("Updates") },
    { id: "samples", label: t("Sample strings") },
    { id: "glyphdata", label: t("Glyph data") },
    { id: "plugins", label: t("Plug-ins") },
    { id: "shortcuts", label: t("Keyboard shortcuts") },
    { id: "python", label: t("Python") },
  ] as const;

/** The settings of the new layout's pages, so "Find a setting" can go straight to one. */
export const settingsIndex = (): { page: string; labels: string[] }[] => [
  { page: "appearance", labels: [t("Theme"), t("Interface size"), t("Points"), t("Language"), t("Simple mode"), t("Show Unicode under letters"), t("Show tips while I work"), t("New layout (preview)"), t("Canvas colours"), t("Keep the glyph editor light"), t("Keep text light"), t("Sample texts"), t("Snap"), t("Text width"), t("Text direction follows the language")] },
  { page: "editor", labels: [t("Handle size"), t("Snap distance (px)"), t("Text line width (1/1000 em)"), t("Canvas colours"), t("Restore standard appearance")] },
  { page: "user", labels: [t("Keep glyph names from imported files"), t("Turn off automatic alignment for imported files"), t("Back up every (minutes, 0 = never)"), t("Backups kept per font"), t("Open Backups Folder"), t("Open Logs Folder")] },
  { page: "shortcuts", labels: [t("Start from"), t("Search, or press keys"), t("Two actions, one key"), t("Print a sheet"), t("Reset All")] },
  { page: "plugins", labels: [t("Open Plugins Folder"), t("Scripts")] },
  { page: "python", labels: [t("Custom Python path"), t("Open the console only when a script prints something or fails")] },
];

/** What a page of the new layout holds under the names the old one gives it, for search. */
export const formerNames = (id: string): string[] => ({
  general: [t("General"), t("Credits and licence")],
  exports: [t("Styles (instances)"), t("Add instance"), t("Autohint")],
  features: [t("OpenType features")],
  masters: [t("Weights (masters)"), t("Axes")],
  tech: [t("Custom parameters"), t("Other"), t("Hinting")],
  order: [t("Other")],
} as Record<string, string[]>)[id] ?? [];

/** Whether a page's title or former name is what was typed, so a page asked for by name shows whole. */
export const namesPage = (id: string, query: string): boolean =>
  [infoGroups(true).find((g) => g.id === id)?.label ?? "", ...formerNames(id)]
    .some((name) => name.toLowerCase() === query || (query.length >= 4 && name.toLowerCase().startsWith(query)));

/** The fields of the new layout's Font pages, so search can go straight to one. */
export const infoFields = (): { group: string; labels: string[] }[] => [
  { group: "general", labels: [t("Family name"), t("Version"), t("Units per em"), t("Designer"), t("Designer URL"), t("Manufacturer"), t("Manufacturer URL"), t("License"), t("License URL"), t("Copyright"), t("Trademark"), t("Description"), t("Sample text")] },
  { group: "lines", labels: [t("Line spacing"), t("Typo ascender"), t("Typo descender"), t("Typo line gap"), t("hhea ascender"), t("hhea descender"), t("hhea line gap"), t("Win ascent"), t("Win descent"), t("Underline thickness"), t("Underline position")] },
  { group: "exports", labels: [t("Instance name"), t("Instance family name"), t("PostScript name"), t("Full name"), t("Style map family"), t("File name"), t("Name table entries"), t("Keep Glyphs"), t("Decompose Glyphs"), t("PreFilter"), t("Filter"), t("Remove overlaps"), t("Add an export switch"), t("Variable font name"), t("Export STAT table")] },
  { group: "colours", labels: [t("Per-master colours")] },
  { group: "features", labels: [t("Snippets"), t("Tokens and conditions")] },
  { group: "masters", labels: [t("Axis name"), t("Axis tag"), t("Master name"), t("Alignment zones"), t("Stems")] },
  { group: "tech", labels: [t("Hinting"), t("gasp table"), t("Export kern table"), t("Grid"), t("Spacing"), t("Subdivision"), t("Keyboard increments"), t("Disable automatic alignment"), t("Disable nice names"), t(".glyphs format"), t("Custom parameters"), t("CID-keyed font")] },
  { group: "order", labels: [t("Glyph order")] },
  { group: "notes", labels: [t("Notes")] },
];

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
