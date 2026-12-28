import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { documentDir } from "@tauri-apps/api/path";
import { backend, errorMessage, isTauri, type DocStatus, type ExportDestination, type ExportFormats, type ExportPreset, type ExportReport, type FontInfo } from "./backend";
import { openExternal } from "./desktop";
import { t, tn } from "./i18n";

const DIR_KEY = "kernest.exportFolder";

function loadDir(): string {
  try {
    return localStorage.getItem(DIR_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveDir(dir: string) {
  try {
    localStorage.setItem(DIR_KEY, dir);
  } catch {
    // The folder is a convenience only.
  }
}

/** The WOFF 1.0 format name, as shown next to its checkbox. */
export const WOFF_LABEL = "WOFF";

const FORMATS_KEY = "kernest.exportFormats";
const DEFAULT_FORMATS: ExportFormats = { ttf: true, otf: false, woff2: false, woff: false, removeOverlaps: true, applyMetricsKeys: true, autohint: true, productionNames: false, afm: false };

function loadFormats(): ExportFormats {
  try {
    return { ...DEFAULT_FORMATS, ...JSON.parse(localStorage.getItem(FORMATS_KEY) ?? "{}") };
  } catch {
    return DEFAULT_FORMATS;
  }
}

function saveFormats(f: ExportFormats) {
  try {
    localStorage.setItem(FORMATS_KEY, JSON.stringify(f));
  } catch {
    // A convenience only.
  }
}

export const kb = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`);
export const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;

interface Options {
  fontPath: string | null;
  version: number;
  onChanged: (status: DocStatus) => void;
  onExported?: () => void;
  /** Asking for a variable font and no format gives its TTF (the Export screen). */
  variableAlone?: boolean;
}

/** What the Export dialog and the Export screen know and do. */
export function useExport({ fontPath, version, onChanged, onExported, variableAlone = false }: Options) {
  const [info, setInfo] = useState<FontInfo | null>(null);
  const [variable, setVariable] = useState(true);
  const [statics, setStatics] = useState(true);
  const [formats, setFormats] = useState<ExportFormats>(loadFormats);
  const setFormat = (k: keyof ExportFormats, v: boolean) => setFormats((f) => ({ ...f, [k]: v }));
  const [dir, setDir] = useState(() => loadDir() || (fontPath ? fontPath.replace(/[\\/][^\\/]+$/, "") : ""));
  const [busy, setBusy] = useState(false);
  // SMO-465: the fonts open in other windows can be exported in the same run.
  const [others, setOthers] = useState(0);
  const [everyFont, setEveryFont] = useState(false);
  useEffect(() => { backend.openFonts().then((f) => setOthers(f.length), () => setOthers(0)); }, []);
  const [report, setReport] = useState<ExportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState("");
  const [presetName, setPresetName] = useState("");
  const [allInstances, setAllInstances] = useState(true);
  const [selectedInstances, setSelectedInstances] = useState<string[]>([]);
  const [dirEdited, setDirEdited] = useState(true);
  const [destinations, setDestinations] = useState<ExportDestination[]>([]);
  const [installNote, setInstallNote] = useState<string | null>(null);
  useEffect(() => { backend.exportDestinations().then(setDestinations, () => setDestinations([])); }, []);
  // A font that was never saved has no folder of its own: offer Documents › Fonts.
  useEffect(() => {
    if (!isTauri) return;
    documentDir().then((d) => setDir((now) => now || `${d.replace(/[\\/]+$/, "")}\\Fonts`), () => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    backend.fontInfo().then(result => { if (!cancelled) setInfo(result); }, e => { if (!cancelled) setError(errorMessage(e)); });
    return () => { cancelled = true; };
  }, [version]);
  function choosePreset(name: string) {
    setSelectedPreset(name); setPresetName(name); setError(null);
    const preset = info?.exportPresets.find(p => p.name === name);
    if (!preset) return;
    const { variable, statics, ...options } = preset.options;
    setVariable(variable); setStatics(statics);
    setFormats({ ...options, ttf: preset.formats.includes("ttf"), otf: preset.formats.includes("otf"), woff2: preset.formats.includes("woff2"), woff: preset.formats.includes("woff") });
    setSelectedInstances(preset.instances); setAllInstances(preset.instances.length === 0);
    const parent = fontPath?.replace(/[\\/][^\\/]+$/, "");
    const folder = preset.folder || "build";
    setDir(/^(?:[A-Za-z]:[\\/]|[\\/]{2}|\/)/.test(folder) ? folder : parent ? `${parent}/${folder}` : "");
    setDirEdited(false);
  }

  async function savePreset(remove = false) {
    if (!info) return;
    const name = presetName.trim();
    if (!remove && !name) return setError(t("Enter a preset name."));
    if (!remove && name !== selectedPreset && info.exportPresets.some(p => p.name === name)) return setError(t("Preset name \"{name}\" is used twice.", { name }));
    if (!remove && statics && !allInstances && selectedInstances.length === 0) return setError(t("Choose at least one instance."));
    setBusy(true); setError(null);
    try {
      const preset: ExportPreset = {
        name, formats: (["ttf", "otf", "woff2", "woff"] as const).filter(f => used[f]), instances: allInstances ? [] : selectedInstances,
        options: { variable: wantVariable, statics: usedStatics, removeOverlaps: formats.removeOverlaps, applyMetricsKeys: formats.applyMetricsKeys, autohint: formats.autohint, productionNames: formats.productionNames, afm: formats.afm },
        folder: !dirEdited ? info.exportPresets.find(p => p.name === selectedPreset)?.folder ?? dir.trim() : dir.trim(),
      };
      const list = info.exportPresets.filter(p => p.name !== selectedPreset);
      if (!remove) list.push(preset);
      const result = await backend.setExportPresets(list);
      setInfo(result); onChanged(result.status);
      setSelectedPreset(remove ? "" : name); setPresetName(remove ? "" : name);
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  const canVariable = !!info && info.masters.length > 1 && info.axes.length > 0;
  const variableNote = !info
    ? ""
    : !canVariable
      ? t("Needs at least two masters and an axis (Font settings).")
      : info.incompatible > 0
        ? tn(info.incompatible, "{n} glyph is incompatible and will block the variable font.", "{n} glyphs are incompatible and will block the variable font.")
        : `${tn(info.masters.length, "{n} master", "{n} masters")} · ${info.axes.map((a) => a.tag).join(", ")}`;
  const exportedInstances = info?.instances.filter((i) => i.export !== false) ?? [];
  const staticStyles = !allInstances ? selectedInstances : exportedInstances.length ? exportedInstances.map((i) => i.name) : (info?.masters.map((m) => m.name) ?? []);
  const wantVariable = variable && canVariable;
  const anyFormat = formats.ttf || formats.otf || formats.woff2 || formats.woff === true;
  // "As one variable font" alone is a TTF of it, and no static fonts.
  const alone = variableAlone && !anyFormat && wantVariable;
  const used: ExportFormats = alone ? { ...formats, ttf: true } : formats;
  const usedStatics = statics && !alone;
  const noFormat = !used.ttf && !used.otf && !used.woff2 && !used.woff;
  const nothing = noFormat || (everyFont ? !variable && !statics : (!wantVariable && !statics) || (statics && !allInstances && selectedInstances.length === 0));
  // Every style in every chosen format, for the button ("Export 4 fonts").
  const fileCount = ((usedStatics ? staticStyles.length : 0) + (wantVariable ? 1 : 0)) * (["ttf", "otf", "woff2", "woff"] as const).filter((f) => used[f]).length;

  async function browse() {
    const picked = await open({ directory: true, multiple: false, title: t("Export fonts to"), defaultPath: dir || undefined });
    if (typeof picked === "string") { setDir(picked); setDirEdited(true); }
  }

  /** Builds the fonts, leaving out the files named in `skip`. Resolves to what was written. */
  async function run(skip: string[] = []): Promise<ExportReport | null> {
    if (!dir.trim()) { setError(t("Choose a folder to export to.")); return null; }
    setBusy(true);
    setError(null);
    setReport(null);
    setInstallNote(null);
    try {
      saveDir(dir.trim());
      saveFormats(formats);
      const result = everyFont
        ? await backend.exportAll(variable, usedStatics, dir.trim(), used)
        : await backend.exportFont(wantVariable, usedStatics, dir.trim(), used, allInstances ? [] : selectedInstances, skip);
      setReport(result);
      if (result.files.length) onExported?.();
      return result;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  /** Test Install, Install for me or the web preview: their own builds, not the Export settings. */
  async function trial(kind: "test" | "user" | "web", keepReport = false) {
    setBusy(true);
    setError(null);
    if (!keepReport) setReport(null);
    setInstallNote(null);
    try {
      const instances = allInstances ? [] : selectedInstances;
      if (kind === "web") {
        const url = await backend.webPreview();
        await openExternal(url);
        setInstallNote(t("The web preview is open at {url}. Use Preview in browser again after changes; the page reloads the fonts by itself.", { url }));
      } else {
        const r = kind === "test" ? await backend.testInstall(instances) : await backend.installForUser(instances);
        if (!keepReport) setReport(r.report);
        setInstallNote(kind === "test"
          ? t("Loaded for this session: {styles}. Other apps see them after they refresh their font list; they go away when Kernest quits.", { styles: r.installed.join(", ") })
          : t("Installed for you: {styles}. Restart apps that were already open to see them.", { styles: r.installed.join(", ") }));
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return {
    info, others, everyFont, setEveryFont, variable, setVariable, statics, setStatics, formats, setFormat, setFormats,
    dir, setDir, setDirEdited, browse, busy, report, error, setError, installNote, destinations,
    selectedPreset, presetName, setPresetName, choosePreset, savePreset,
    allInstances, setAllInstances, selectedInstances, setSelectedInstances,
    canVariable, wantVariable, variableNote, exportedInstances, staticStyles, used, usedStatics, nothing, fileCount, run, trial,
  };
}
