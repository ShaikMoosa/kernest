// Desktop integration: window controls, file dialogs and the recent-fonts list.

import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isTauri } from "./backend";
import { language, t } from "./i18n";

export const windowControls = {
  minimize: () => (isTauri ? getCurrentWindow().minimize() : Promise.resolve()),
  toggleMaximize: () => (isTauri ? getCurrentWindow().toggleMaximize() : Promise.resolve()),
  close: () => (isTauri ? getCurrentWindow().close() : Promise.resolve()),
};

/** What a path dropped on the window or passed by Explorer is. */
export function classifyPath(path: string): "kernest" | "source" | "compiled" | null {
  const parts = path.toLowerCase().split(/[\\/]/).filter(Boolean);
  if (parts.some((p) => p.endsWith(".kernest"))) return "kernest";
  const last = parts[parts.length - 1] ?? "";
  if (last.endsWith(".glyphs") || last.endsWith(".designspace")) return "source";
  if (parts.some((p) => p.endsWith(".ufo") || p.endsWith(".glyphspackage"))) return "source";
  if (last.endsWith(".otf") || last.endsWith(".ttf") || last.endsWith(".ttc") || last.endsWith(".pfb") || last.endsWith(".woff2")) return "compiled";
  return null;
}

/** A `.glyphs` file, or a `.glyphspackage` or `.ufo` (or a file inside one): opened and saved where it is. */
export function isNativeSource(path: string): boolean {
  return /\.glyphs$/i.test(path) || /\.(glyphspackage|ufo)([\\/]|$)/i.test(path);
}

/** The .glyphspackage or .ufo folder a path is in (or is); other paths are returned as they are. */
export function sourceRoot(path: string): string {
  const m = /^(.*?\.(?:glyphspackage|ufo))(?:[\\/]|$)/i.exec(path);
  return m ? m[1] : path;
}

/** The .kernest folder a path is in (or is), e.g. for a file dropped from inside it. */
export function kernestRoot(path: string): string {
  const m = /^(.*?\.kernest)(?:[\\/]|$)/i.exec(path);
  return m ? m[1] : path;
}

export const REPO_URL = "https://github.com/ShaikMoosa/kernest";
export const HANDBOOK_URL = `${REPO_URL}/blob/main/docs/HANDBOOK.md`;

/** Opens a web page in the default browser (not inside the app window). */
export function openExternal(url: string): Promise<void> {
  if (isTauri) return openUrl(url);
  window.open(url, "_blank", "noopener");
  return Promise.resolve();
}

export async function pickQualityReportPath(familyName: string): Promise<string | null> {
  if (!isTauri) return null;
  return save({ title: t("Save font check report"), defaultPath: `${familyName.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")}-checks.json`, filters: [{ name: "JSON", extensions: ["json"] }] });
}

/** A `.kernest` font is a folder, so Open picks a directory. */
export async function pickFontToOpen(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ directory: true, multiple: false, title: t("Open a .kernest font") });
  return typeof picked === "string" ? picked : null;
}

/** Any font that opens where it is. A folder font (.kernest, .glyphspackage, .ufo) is
 * picked by a file inside it, as one dialog can't offer both files and folders. */
export async function pickAnyFont(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ multiple: false, title: t("Open a font: for a folder, pick a file inside it"), filters: [{ name: t("Font sources"), extensions: ["glyphs", "json", "plist"] }] });
  return typeof picked === "string" ? picked : null;
}

/** A Glyphs file that is opened and saved where it is. */
export async function pickGlyphsToOpen(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ multiple: false, title: t("Open a .glyphs file"), filters: [{ name: t("Glyphs files"), extensions: ["glyphs"] }] });
  return typeof picked === "string" ? picked : null;
}

/** A `.glyphspackage` is a folder, so it has its own picker. */
export async function pickGlyphsPackageToOpen(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ directory: true, multiple: false, title: t("Open a .glyphspackage folder") });
  return typeof picked === "string" ? picked : null;
}

/** A UFO is a folder too. */
export async function pickUfoToOpen(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ directory: true, multiple: false, title: t("Open a .ufo folder") });
  return typeof picked === "string" ? picked : null;
}

/**
 * Import picks a file: a .glyphs or .designspace file, a compiled .otf/.ttf/.ttc/.pfb/.woff2
 * font, or any file inside a .glyphspackage or .ufo folder (such as fontinfo.plist).
 * With `folder`, it picks the .glyphspackage or .ufo folder itself.
 */
export async function pickSourceToImport(folder = false): Promise<string | null> {
  if (!isTauri) return null;
  const picked = folder
    ? await open({ directory: true, multiple: false, title: t("Import a .glyphspackage or .ufo folder") })
    : await open({
        multiple: false,
        title: t("Import a font"),
        filters: [
          { name: t("Font sources"), extensions: ["glyphs", "designspace", "plist"] },
          { name: t("Compiled fonts"), extensions: ["otf", "ttf", "ttc", "pfb", "woff2"] },
          { name: t("All files"), extensions: ["*"] },
        ],
      });
  return typeof picked === "string" ? picked : null;
}

/** Picks one SVG file per glyph to import (File › Import SVG…). */
export async function pickSvgFiles(): Promise<string[]> {
  if (!isTauri) return [];
  const picked = await open({
    multiple: true,
    title: t("Import outlines"),
    filters: [
      { name: t("Vector drawings"), extensions: ["svg", "pdf", "eps"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
}

/** Picks the edited PDFs to bring back (File › Import Edited PDFs…). */
export async function pickOutlinePdfs(): Promise<string[]> {
  if (!isTauri) return [];
  const picked = await open({
    multiple: true,
    title: t("Import edited PDFs"),
    filters: [{ name: t("PDF outlines"), extensions: ["pdf", "ai"] }],
  });
  return Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
}

/** Picks an AFM file or another font to import metrics from (File › Import Metrics…). */
export async function pickMetricsSource(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Import metrics from"),
    filters: [
      { name: t("Kernest metrics"), extensions: ["kmetrics"] },
      { name: t("AFM metrics"), extensions: ["afm"] },
      { name: t("Kernest font"), extensions: ["kernest"] },
      { name: t("Font sources"), extensions: ["glyphs", "designspace", "plist"] },
      { name: t("Compiled fonts"), extensions: ["otf", "ttf", "ttc", "pfb", "woff2"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

/** Picks where to write a metrics file (File › Export Metrics…). */
export async function pickMetricsSavePath(name: string): Promise<string | null> {
  if (!isTauri) return null;
  return save({
    title: t("Export metrics"),
    defaultPath: `${name}.kmetrics`,
    filters: [{ name: t("Kernest metrics"), extensions: ["kmetrics"] }],
  });
}

/** Picks another font to copy masters from (Font Info › Masters › Add from font…). */
const IMAGE_FILTER = ["png", "jpg", "jpeg", "gif", "tif", "tiff", "psd", "pdf"];

/** Glyph › Add Image…: several pictures at once, matched to glyphs by file name. */
export async function pickImages(): Promise<string[]> {
  if (!isTauri) return [];
  const picked = await open({ multiple: true, title: t("Add Image"), filters: [{ name: t("Images"), extensions: IMAGE_FILTER }] });
  return Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
}

/** A folder whose drawings and pictures the Import page lists. */
export async function pickImportFolder(title?: string): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ directory: true, title: title ?? t("Import Folder…") });
  return typeof picked === "string" ? picked : null;
}

/** A plug-in package to install: a zip, or the plugin.json in its folder. */
export async function pickPluginPackage(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({ title: t("Install from file…"), filters: [{ name: t("Plug-ins"), extensions: ["zip", "json"] }] });
  return typeof picked === "string" ? picked : null;
}

/** Glyph › Add Image…: a picture to place on the layer. */
export async function pickImage(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Add Image"),
    filters: [{ name: t("Images"), extensions: IMAGE_FILTER }],
  });
  return typeof picked === "string" ? picked : null;
}

/** A PNG for a glyph's sbix bitmap. */
export async function pickPng(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Add Bitmap"),
    filters: [{ name: t("PNG, JPEG and TIFF pictures"), extensions: ["png", "jpg", "jpeg", "tif", "tiff"] }],
  });
  return typeof picked === "string" ? picked : null;
}

/** An SVG file for a glyph's SVG drawing. */
export async function pickSvgDrawing(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Add SVG Drawing"),
    filters: [{ name: t("SVG files"), extensions: ["svg"] }],
  });
  return typeof picked === "string" ? picked : null;
}

export async function pickMasterSource(title = t("Add masters from")): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title,
    filters: [
      { name: t("Kernest font"), extensions: ["kernest"] },
      { name: t("Font sources"), extensions: ["glyphs", "designspace", "plist"] },
      { name: t("Compiled fonts"), extensions: ["otf", "ttf", "ttc", "pfb", "woff2"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

/** Picks another font to compare against the open one (File › Compare with Font…). */
export async function pickCompareSource(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Compare with font"),
    filters: [
      { name: t("Kernest font"), extensions: ["kernest"] },
      { name: t("Font sources"), extensions: ["glyphs", "designspace", "plist"] },
      { name: t("Compiled fonts"), extensions: ["otf", "ttf", "ttc", "pfb", "woff2"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

/** Picks a glyph-name-to-CID mapping file (Font Info › CID-keyed font, SMO-59). */
export async function pickCidMapping(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Import CID mapping from"),
    filters: [
      { name: t("CID mapping"), extensions: ["txt", "map"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

/** Picks a .fea file to merge into the feature code (File › Import Features…). */
export async function pickFeaFile(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Import features from"),
    filters: [
      { name: t("OpenType features"), extensions: ["fea"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

export async function pickSavePath(familyName: string): Promise<string | null> {
  if (!isTauri) return null;
  return save({
    title: t("Save font as"),
    defaultPath: `${familyName}.kernest`,
    filters: [{ name: t("Kernest font"), extensions: ["kernest"] }],
  });
}

/** `name` with what Windows doesn't allow in a file name replaced. */
function fileName(name: string): string {
  return Array.from(name, (c) => (c < " " || '<>:"/\\|?*'.includes(c) ? "_" : c)).join("");
}

/** Picks where Save As writes, starting beside the open file. */
export async function pickSaveAsPath(name: string, extension: string, label: string, current?: string | null): Promise<string | null> {
  if (!isTauri) return null;
  const folder = current?.replace(/[\\/]+$/, "").match(/^.*[\\/]/)?.[0] ?? "";
  return save({
    title: t("Save font as"),
    defaultPath: `${folder}${fileName(name)}.${extension}`,
    filters: [{ name: label, extensions: [extension] }],
  });
}

/** Picks where to write a Glyphs 3 `.glyphs` copy of the open font. */
export async function pickGlyphsSavePath(familyName: string): Promise<string | null> {
  if (!isTauri) return null;
  return save({
    title: t("Save as .glyphs"),
    defaultPath: `${familyName}.glyphs`,
    filters: [{ name: t("Glyphs font"), extensions: ["glyphs"] }],
  });
}

/** Picks a Python script to run once (Script › Run Script File…). */
export async function pickScript(): Promise<string | null> {
  if (!isTauri) return null;
  const picked = await open({
    multiple: false,
    title: t("Run a Python script"),
    filters: [
      { name: t("Python script"), extensions: ["py"] },
      { name: t("All files"), extensions: ["*"] },
    ],
  });
  return typeof picked === "string" ? picked : null;
}

export interface RecentFont {
  path: string;
  familyName: string;
  openedAt: number;
}

const RECENTS_KEY = "kernest.recentFonts";

/** A Windows path with backslashes, as Explorer shows it. */
export function windowsPath(path: string): string {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\") ? path.replace(/\//g, "\\") : path;
}

/** Paths compared as Windows does: case and slash direction don't matter. */
function samePath(path: string): string {
  return path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

/** The folder a recent font is in, shortened from the user's profile folder (Documents\Fonts). */
export function shortFolder(path: string): string {
  const parts = windowsPath(path).split("\\");
  parts.pop();
  const folder = parts.join("\\");
  const m = /^[a-zA-Z]:\\Users\\[^\\]+\\(.+)$/.exec(folder);
  return m ? m[1] : folder;
}

/** The file or folder name at the end of a path. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

const MAX_RECENTS = 12;
const START_AT_LAUNCH_KEY = "kernest.showStartAtLaunch";

/** Start window › Show at launch. Off: Kernest reopens the most recent font when it starts. */
export function showStartAtLaunch(): boolean {
  try { return localStorage.getItem(START_AT_LAUNCH_KEY) !== "0"; } catch { return true; }
}

export function setShowStartAtLaunch(show: boolean) {
  try { localStorage.setItem(START_AT_LAUNCH_KEY, show ? "1" : "0"); } catch { /* a convenience only */ }
}

export function loadRecents(): RecentFont[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const list = raw ? (JSON.parse(raw) as RecentFont[]) : [];
    if (!Array.isArray(list)) return [];
    // One entry per file, however its path was spelled ("/" or "\\", any case).
    const seen = new Set<string>();
    return list
      .filter((r) => typeof r.path === "string")
      .map((r) => ({ ...r, path: windowsPath(r.path) }))
      .filter((r) => !seen.has(samePath(r.path)) && !!seen.add(samePath(r.path)));
  } catch {
    return [];
  }
}

export function rememberRecent(path: string, familyName: string): RecentFont[] {
  path = windowsPath(path);
  const next = [{ path, familyName, openedAt: Date.now() }, ...loadRecents().filter((r) => samePath(r.path) !== samePath(path))].slice(0, MAX_RECENTS);
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable; the list is a convenience only.
  }
  return next;
}

export function forgetRecent(path: string): RecentFont[] {
  const next = loadRecents().filter((r) => samePath(r.path) !== samePath(path));
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function relativeDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const days = Math.floor((now.setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86_400_000);
  // Dates in the UI language, with Latin digits (as in the rest of Kernest).
  const locale = `${language()}-u-nu-latn`;
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return t("Today, {time}", { time });
  if (days === 1) return t("Yesterday");
  return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

/** "Edited today", as Home's cards say when a font was last changed on disk. */
export function editedText(ts: number): string {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return t("Edited today");
  if (days === 1) return t("Edited yesterday");
  if (days >= 7 && days < 14) return t("Edited last week");
  return t("Edited {date}", { date: new Date(ts).toLocaleDateString(`${language()}-u-nu-latn`, { month: "short", day: "numeric" }) });
}

/** Where to save a new script; it opens in the Scripts folder. */
export async function pickScriptSavePath(folder: string): Promise<string | null> {
  if (!isTauri) return null;
  return save({ title: t("Save script"), defaultPath: `${folder}\\${t("New script")}.py`, filters: [{ name: t("Python script"), extensions: ["py"] }] });
}
