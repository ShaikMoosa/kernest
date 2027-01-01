import { type SetStateAction, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ConfirmHost } from "./components/ConfirmHost";
import { askChoices, askUser } from "./lib/confirm";
import { PanelToggles } from "./components/PanelToggles";
import { setSimpleMode, useNewLayout, useSimpleMode } from "./lib/mode";
import { open as pickFile, save as pickSaveFile } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { emit, listen } from "@tauri-apps/api/event";
import { PREVIEW_EVENTS, type PreviewFontState, type PreviewSource } from "./lib/previewEvents";
import { defaultPreviewText } from "./lib/previewPane";
import { backend, DEFAULT_USER, errorMessage, initialSettings, isTauri, type Appearance, type Milestone, type Onboarding, type UpdateInfo, type BatchOperation, type ClipGlyph, type MetricChanges, type CompareView, type FamilyReport, type DocStatus, type FeatureImportPreview, type FilterName, type FilterParams, type FontView, type KernDirection, type KernestLink, type GlyphSetInfo, type NewFontSetup, type DrawingsResult, type KeepSide, type MetricsSourceInfo, type OutputLine, type PasteMode, type PasteParts, type PluginInfo, type PluginParams, type ScriptEntry, type SaveFormat, type Settings, type SvgPlacement, type UserSettings } from "./lib/backend";
import { pickPluginPackage, classifyPath, forgetRecent, sourceRoot, isNativeSource, kernestRoot, HANDBOOK_URL, REPO_URL, loadRecents, openExternal, pickCompareSource, pickFeaFile, pickFontToOpen, pickGlyphsSavePath, pickGlyphsPackageToOpen, pickGlyphsToOpen, pickMetricsSource, pickMetricsSavePath, pickImportFolder, pickOutlinePdfs, pickSaveAsPath, pickScript, pickSourceToImport, pickSvgFiles, pickUfoToOpen, rememberRecent, showStartAtLaunch, type RecentFont, pickImages, pickMasterSource } from "./lib/desktop";
import { TitleBar } from "./components/TitleBar";
import { menuActions, withShortcuts, type MenuAction } from "./lib/menuActions";
import { SHORTCUT_ACTIONS, effectiveShortcut, matchShortcut, parseShortcut, scriptActionId } from "./lib/shortcuts";
import { logScripts, quietScripts } from "./lib/scriptConsole";
import { loadTheme, saveTheme, type ThemePref } from "./lib/theme";
import { applyCanvasColors } from "./lib/appearance";
import { StartWindow } from "./components/StartWindow";
import { MenuSearch } from "./components/MenuSearch";
import { ContextMenu } from "./components/ContextMenu";
import { Tooltips } from "./components/Tooltips";
import { GlyphInspector } from "./components/GlyphInspector";
import type { Tab as SettingsTab } from "./components/SettingsDialog";
import { NewFontDialog } from "./components/NewFontDialog";
import { WelcomeDialog, type StartAction } from "./components/WelcomeDialog";
import { GuidedTour } from "./components/GuidedTour";
import { AddGlyphsDialog } from "./components/AddGlyphsDialog";
import { AddGlyphsScreen, type AddGlyphsRequest } from "./components/AddGlyphsScreen";
import { CompositesDialog } from "./components/CompositesDialog";
import { PasteSpecialDialog } from "./components/PasteSpecialDialog";
import { OrganiseView } from "./components/OrganiseView";
import { GlyphInfoDialog } from "./components/GlyphInfoDialog";
import { RenameDialog } from "./components/RenameDialog";
import { FeatureLinesDialog } from "./components/FeatureLinesDialog";
import { FontViewScreen } from "./components/FontViewScreen";
import { EditView, sendEditCommand } from "./components/EditView";
import type { ViewItem } from "./components/EditToolbar";
import { AddIcon, CloseIcon } from "./components/Icons";
import { TextView } from "./components/TextView";
import { LineTab } from "./components/LineTab";
import { glyphText, lineOfGlyphs } from "./lib/lineEdit";
import { KerningView } from "./components/KerningView";
import { FontInfoView } from "./components/FontInfoView";
import { WorkspaceBar } from "./components/WorkspaceBar";
import { SpaceModes, type SpaceMode } from "./components/SpaceModes";
import { GroupsView } from "./components/GroupsView";
import { PreviewScreen } from "./components/PreviewScreen";
import { HistoryActions } from "./components/HistoryActions";
import { SearchPalette, type Place, type SettingsPlace } from "./components/SearchPalette";
import { showFontView } from "./lib/fontView";
import type { LessonId } from "./lib/lessons";
import { glyphToDraw, workspaceOf, type Workspace, stripTabs, tabAfterClose } from "./lib/workspaces";
import { formerNames, infoFields, infoGroups, settingsTabs } from "./lib/settingsPages";
import { ExportDialog } from "./components/ExportDialog";
import { ExportScreen } from "./components/ExportScreen";
import { UfoExportDialog } from "./components/UfoExportDialog";
import { FilterDialog } from "./components/FilterDialog";
import { SvgImportDialog } from "./components/SvgImportDialog";
import { MetricsImportDialog } from "./components/MetricsImportDialog";
import { FeatureImportDialog } from "./components/FeatureImportDialog";
import { ImportNotesDialog } from "./components/ImportNotesDialog";
import { SaveAsDialog } from "./components/SaveAsDialog";
import { AboutDialog } from "./components/AboutDialog";
import { ScriptDialog } from "./components/ScriptDialog";
import { PluginFilterDialog } from "./components/PluginFilterDialog";
import { PluginManagerDialog } from "./components/PluginManagerDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { WelcomePage } from "./components/WelcomePage";
import { HomePage } from "./components/HomePage";
import { FilesPage } from "./components/FilesPage";
import { ScriptsPage } from "./components/ScriptsPage";
import { HelpPage } from "./components/HelpPage";
import { rememberProject } from "./lib/recentProjects";
import { ImportPage, type ImportRequest } from "./components/ImportPage";
import { saveHomeCard } from "./lib/homeCards";
import { CompareDialog, type CompareValue, CompareMastersDialog, type Section as CompareSection } from "./components/CompareDialog";
import { MastersCompare } from "./components/MastersCompare";
import { MastersMap } from "./components/MastersMap";
import type { MastersView } from "./components/MastersSwitch";
import { ProjectDialog, savedFormats } from "./components/ProjectDialog";
import { isProjectPath, project, type ProjectView } from "./lib/project";
import { language, saveLanguage, t, tn, translateMessage, type Lang } from "./lib/i18n";
import { copyGlyphsToClipboard, readGlyphClipboard } from "./lib/glyphClipboard";
import { pickFontSource } from "./lib/fontSources";
import { useStable } from "./lib/useStable";
import { FamilyDialog, FontSourceHost } from "./components/OpenFonts";
import { formatGlyphNames, type NameFormat } from "./lib/glyphNames";
import { fileName, imageDropPlan, isImageDrop, isVectorDrop } from "./lib/imageDrop";
import { appMenus, shortcutCommands, shortcutLabel } from "./menus";

const CLEAN: DocStatus = { dirty: false, canUndo: false, canRedo: false };

const REPORTERS_KEY = "kernest.reporters";
const loadReporters = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(REPORTERS_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
};
const saveReporters = (v: string[]) => { try { localStorage.setItem(REPORTERS_KEY, JSON.stringify(v)); } catch { /* not persisted */ } };
const LAST_SCRIPT_KEY = "kernest.lastScript";
const loadLastScript = (): string | null => { try { return localStorage.getItem(LAST_SCRIPT_KEY); } catch { return null; } };
const saveLastScript = (p: string) => { try { localStorage.setItem(LAST_SCRIPT_KEY, p); } catch { /* not persisted */ } };

/** A View-menu toggle remembered across sessions ("0" = off, "1" = on). */
function useViewToggle(key: string, defaultOn: boolean): [boolean, () => void] {
  const [on, setOn] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? defaultOn : raw !== "0";
    } catch { return defaultOn; }
  });
  const toggle = useCallback(() => setOn((v) => {
    try { localStorage.setItem(key, v ? "0" : "1"); } catch { /* not persisted */ }
    return !v;
  }), [key]);
  return [on, toggle];
}

export default function App() {
  const [font, setFont] = useState<FontView | null>(null);
  const simple = useSimpleMode();
  const newLayout = useNewLayout();
  // The Font settings page in front, remembered across sessions.
  const [infoGroup, setInfoGroup] = useState(() => { try { return localStorage.getItem("kernest.fontInfoGroup") ?? "general"; } catch { return "general"; } });
  useEffect(() => { try { localStorage.setItem("kernest.fontInfoGroup", infoGroup); } catch { /* a convenience only */ } }, [infoGroup]);
  const [status, setStatus] = useState<DocStatus>(CLEAN);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null); // null = Font tab
  const [versions, setVersions] = useState<Record<string, number>>({});
  const [fontStale, setFontStale] = useState(false);
  const [recents, setRecents] = useState<RecentFont[]>(() => loadRecents());
  const [glyphSets, setGlyphSets] = useState<GlyphSetInfo[] | null>(null);
  const [addGlyphSets, setAddGlyphSets] = useState<GlyphSetInfo[] | null>(null);
  const [glyphInfoOpen, setGlyphInfoOpen] = useState(false);
  const [fontSelection, setFontSelection] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportingUfo, setExportingUfo] = useState(false);
  const [about, setAbout] = useState(false);
  const [theme, setThemeState] = useState<ThemePref>(loadTheme);
  // The UI language; changing it re-renders everything (t() reads the current one).
  const [lang, setLangState] = useState<Lang>(language);
  const setLang = (l: Lang) => { changeAppearance({ ...settings.appearance, language: l }).catch(fail); };
  const setTheme = (theme: ThemePref) => { changeAppearance({ ...settings.appearance, theme }).catch(fail); };
  const [showMetrics, toggleMetrics] = useViewToggle("kernest.showMetrics", true);
  const [showAnchors, toggleAnchors] = useViewToggle("kernest.showAnchors", true);
  const [showNodes, toggleNodes] = useViewToggle("kernest.showNodes", true);
  const [showGuides, toggleGuides] = useViewToggle("kernest.showGuides", true);
  const [showBackground, toggleBackground] = useViewToggle("kernest.showBackground", true);
  const [showImage, toggleImage] = useViewToggle("kernest.showImage", true);
  const [showAnnotations, toggleAnnotations] = useViewToggle("kernest.showAnnotations", true);
  const [showBoundingBox, toggleBoundingBox] = useViewToggle("kernest.showBoundingBox", false);
  const [showCompatibility, toggleCompatibility] = useViewToggle("kernest.showCompatibility", false);
  const [showInflections, toggleInflections] = useViewToggle("kernest.showInflections", false);
  const [showExtraNodes, toggleExtraNodes] = useViewToggle("kernest.showExtraNodes", false);
  const [showMarkCloud, toggleMarkCloud] = useViewToggle("kernest.showMarkCloud", true);
  const [showAllMasters, toggleAllMasters] = useViewToggle("kernest.showAllMasters", false);
  const [keepSelectionSync, toggleSelectionSync] = useViewToggle("kernest.keepSelectionSync", true);
  const [showZones, toggleZones] = useViewToggle("kernest.showZones", true);
  const [showSidebar, toggleSidebar] = useViewToggle("kernest.showSidebar", true);
  const [showHints, toggleHints] = useViewToggle("kernest.showHints", true);
  const [showInfo, toggleInfo] = useViewToggle("kernest.showInfo", true);
  const [fillPreview, toggleFillPreview] = useViewToggle("kernest.fillPreview", true);
  const [showBackgroundNodes, toggleBackgroundNodes] = useViewToggle("kernest.showBackgroundNodes", false);
  const [snapToBackground, toggleSnapToBackground] = useViewToggle("kernest.snapToBackground", true);
  const [showPreview, togglePreview] = useViewToggle("kernest.showPreview", false);
  /** The new layout's Import page, when it is up (SMO-542), and where drops go while it is. */
  const [importRequest, setImportRequest] = useState<ImportRequest | null>(null);
  const importDropRef = useRef<((paths: string[]) => void) | null>(null);
  const [importNotes, setImportNotes] = useState<{ source: string; familyName: string; warnings: string[]; inPlace?: boolean } | null>(null);
  const [toast, setToast] = useState<{ kind: "info" | "danger"; text: string; action?: { label: string; run: () => void } } | null>(null);
  // ---------- Scripts, plug-ins and settings (phase 6) ----------
  const [scripts, setScripts] = useState<ScriptEntry[]>([]);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [settingsReady, setSettingsReady] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  // Help › Check for Updates… shows its result even when automatic checks are off.
  const [manualUpdateCheck, setManualUpdateCheck] = useState(false);
  useEffect(() => applyCanvasColors(settings.appearance, theme), [settings.appearance, theme]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [compare, setCompare] = useState<CompareView | null>(null);
  const [family, setFamily] = useState<FamilyReport | null>(null);
  // SMO-67: the open Glyphs project, if any.
  const [projectView, setProjectView] = useState<ProjectView | null>(null);
  const [scriptChanged, setScriptChanged] = useState<boolean | null>(null);
  const [extrasView, setExtrasView] = useState<"installed" | "browse" | "module">("installed");
  const [scriptDialog, setScriptDialog] = useState<{ mode: "macro" | "script"; name?: string } | null>(null);
  const [scriptOutput, setScriptOutput] = useState<OutputLine[]>([]);
  const [scriptRunning, setScriptRunning] = useState(false);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [pluginFilter, setPluginFilter] = useState<PluginInfo | null>(null);
  const [pluginManager, setPluginManager] = useState(false);
  const palettePlugins = useMemo(() => plugins.filter((p) => p.type === "palette" && p.enabled), [plugins]);
  const pluginToolNames = useMemo(() => plugins.filter((p) => p.type === "tool" && p.enabled).map((p) => p.name), [plugins]);
  const [enabledReporters, setEnabledReporters] = useState<string[]>(loadReporters);
  const lastScript = useRef<string | null>(loadLastScript());
  const scriptBusy = useRef(false);
  /** Whether the script now running has printed anything. */
  const scriptPrinted = useRef(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = status.dirty;
  // SMO-72: an edit that renumbered nodes removed their TrueType hints; said once.
  const hintEdit = status.ttHintsRemoved?.[0] ?? 0;
  const hintCount = status.ttHintsRemoved?.[1] ?? 0;
  const shownHintEdit = useRef(0);
  useEffect(() => {
    if (hintEdit > shownHintEdit.current && hintCount > 0) {
      shownHintEdit.current = hintEdit;
      setToast({ kind: "info", text: tn(hintCount, "Removed 1 TrueType hint: the edit renumbered its nodes. Undo brings it back.", "Removed {n} TrueType hints: the edit renumbered their nodes. Undo brings them back.") });
    }
  }, [hintEdit, hintCount]);
  // SMO-69: automatic backups while there are unsaved changes (Settings › User).
  const backupMinutes = settings.user?.backupMinutes ?? 5;
  const backupFailed = useRef(false);
  useEffect(() => {
    if (!isTauri || backupMinutes <= 0) return;
    const id = window.setInterval(() => {
      if (!dirtyRef.current) return;
      backend.backupFont().then(() => { backupFailed.current = false; }, (e) => {
        // Said once, not every few minutes.
        if (!backupFailed.current) setToast({ kind: "danger", text: translateMessage(errorMessage(e)) });
        backupFailed.current = true;
      });
    }, backupMinutes * 60_000);
    return () => window.clearInterval(id);
  }, [backupMinutes]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "danger" || toast.action ? 8000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // Scripts, plug-ins and settings load once; script output streams in live.
  useEffect(() => {
    backend.listScripts().then(setScripts, () => {});
    backend.listPlugins().then(setPlugins, () => {});
    backend.getSettings().then(s => {
      setSettings(s);
      if (s.appearance.theme) { saveTheme(s.appearance.theme); setThemeState(s.appearance.theme); }
      if (s.appearance.language) { saveLanguage(s.appearance.language); setLangState(s.appearance.language); }
      setSettingsReady(true);
    }, e => setToast({ kind: "danger", text: errorMessage(e) }));
    const off = backend.onScriptOutput((line) => {
      scriptPrinted.current = true;
      setScriptOutput((prev) => [...prev, line]);
    });
    return () => { off.then((f) => f()); };
  }, []);

  const fail = useCallback((e: unknown) => setToast({ kind: "danger", text: errorMessage(e) }), []);
  const openHandbook = useCallback(() => { openExternal(HANDBOOK_URL).catch(fail); }, [fail]);
  const changeAppearance = useCallback(async (appearance: Appearance) => {
    const next = await backend.setAppearance(appearance);
    setSettings(s => ({ ...s, appearance: next.appearance }));
    if (appearance.theme) { saveTheme(appearance.theme); setThemeState(appearance.theme); }
    if (appearance.language) { saveLanguage(appearance.language); setLangState(appearance.language); }
  }, []);
  const changeUser = useCallback(async (user: UserSettings) => {
    const next = await backend.setUserSettings(user);
    setSettings(s => ({ ...s, user: next.user }));
  }, []);
  const changeOnboarding = useCallback(async (onboarding: Onboarding) => {
    const next = await backend.setOnboarding(onboarding);
    setSettings(s => ({ ...s, onboarding: next.onboarding }));
  }, []);
  const checkForUpdates = useCallback(async () => {
    const info = await backend.checkUpdates();
    setUpdateInfo(info);
    setSettings(s => ({ ...s, updates: { ...s.updates, lastChecked: info.checkedAt, latestVersion: info.latestVersion, error: info.error } }));
  }, []);
  const toggleUpdates = useCallback(async (enabled: boolean) => {
    const next = await backend.setUpdateCheck(enabled);
    setSettings(s => ({ ...s, updates: next.updates }));
  }, []);
  useEffect(() => {
    if (!settingsReady || !settings.updates.enabled) { setUpdateInfo(null); return; }
    checkForUpdates().catch(fail);
    const timer = setInterval(() => checkForUpdates().catch(fail), 3600000);
    return () => clearInterval(timer);
  }, [settingsReady, settings.updates.enabled, checkForUpdates, fail]);
  const completedMilestones = useRef(settings.onboarding.completed);
  completedMilestones.current = settings.onboarding.completed;
  const recordMilestone = useCallback((milestone: Milestone) => {
    if (completedMilestones.current.includes(milestone)) return;
    completedMilestones.current = [...completedMilestones.current, milestone];
    backend.recordMilestone(milestone).then(s => setSettings(current => ({ ...current, onboarding: { ...current.onboarding, completed: s.onboarding.completed } })), fail);
  }, [fail]);

  const show = useCallback((view: FontView) => {
    setFont(view);
    setStatus(view.status);
    setFontStale(false);
  }, []);

  const [organise, setOrganise] = useState<{ tab: "rename" | "paste"; seq: number } | null>(null);
  // Masters › Edit: glyphs are drawn with their masters beside each other (SMO-539).
  const [sideBySide, setSideBySide] = useState(false);
  /** Masters' screen: drawing, the map, or the list of what doesn't match. */
  const [mastersView, setMastersView] = useState<MastersView>("edit");
  const loadDocument = useCallback((view: FontView) => {
    show(view);
    setSideBySide(false);
    setMastersView("edit");
    setOrganise(null);
    setTabs([]);
    setActive(null);
    setVersions({});
    // Another font opened from the menus or a drop closes the New font page.
    setGlyphSets(null);
    setImportRequest(null);
    uncover();
    recordMilestone("created");
  }, [show, recordMilestone]);

  /** Asks before throwing away unsaved changes. Resolves true when it is OK to continue. */
  // S50 · "Save changes to …?" before closing, opening or replacing an edited font.
  const [saveAsPrompt, setSaveAsPrompt] = useState<{ glyphsVersion: number; resolve: (saved: boolean) => void } | null>(null);
  const [savePrompt, setSavePrompt] = useState<{ name: string; resolve: (choice: "save" | "discard" | "cancel") => void } | null>(null);
  const saveRef = useRef<() => Promise<boolean>>(async () => false);
  const fontNameRef = useRef("");
  const confirmDiscard = useCallback(async () => {
    if (!dirtyRef.current) return true;
    const choice = await new Promise<"save" | "discard" | "cancel">((resolve) => setSavePrompt({ name: fontNameRef.current, resolve }));
    setSavePrompt(null);
    if (choice === "save") return saveRef.current();
    return choice === "discard";
  }, []);

  // Closing the window (caption button, Alt+F4) also asks first.
  useEffect(() => {
    if (!isTauri) return;
    const win = getCurrentWindow();
    const unlisten = win.onCloseRequested(async (e) => {
      if (!(await confirmDiscard())) e.preventDefault();
    });
    return () => { unlisten.then((f) => f()); };
  }, [confirmDiscard]);

  // SMO-465: each font has its own window. A window that holds one keeps it, and
  // whatever is opened next goes to a new window.
  const hasFont = useRef(false);
  useEffect(() => { hasFont.current = !!font; }, [font]);
  const inNewWindow = async (request: string) => {
    if (!isTauri || !hasFont.current) return false;
    await backend.openFontWindow(request).catch(fail);
    return true;
  };
  /** A font file that is already open is brought forward; else as `inNewWindow`. */
  const elsewhere = async (path: string) => {
    if (await backend.focusFont(path)) return true;
    return inNewWindow(path);
  };

  const showNewFont = useStable(async () => {
    if (await inNewWindow("kernest:new")) return;
    if (await confirmDiscard()) backend.glyphSets().then((sets) => { uncover(); setGlyphSets(sets); }, fail);
  });

  const openPath = useCallback(async (path: string, confirmed = false) => {
    if (!confirmed && !(await confirmDiscard())) return;
    try {
      if (isNativeSource(path)) {
        const r = await backend.openGlyphs(path);
        loadDocument(r.view);
        if (r.inPlace) setRecents(rememberRecent(r.source, r.view.familyName));
        if (r.warnings.length > 0) setImportNotes({ source: r.source, familyName: r.view.familyName, warnings: r.warnings, inPlace: r.inPlace });
        return r.view;
      }
      const view = await backend.openFont(path);
      loadDocument(view);
      setRecents(rememberRecent(view.path ?? path, view.familyName));
      if (view.linkWarnings?.length) setImportNotes({ source: path, familyName: view.familyName, warnings: view.linkWarnings, inPlace: true });
      return view;
    } catch (e) {
      fail(e);
    }
  }, [confirmDiscard, loadDocument, fail]);

  const open = useStable(async () => {
    if (!isTauri) return fail(t("Opening files needs the desktop app (npm run tauri dev)."));
    const path = await pickFontToOpen();
    if (path && !(await elsewhere(path)) && (await confirmDiscard())) await openPath(path, true);
  });

  const openGlyphsFile = useStable(async () => {
    if (!isTauri) return fail(t("Opening files needs the desktop app (npm run tauri dev)."));
    const path = await pickGlyphsToOpen();
    if (path && !(await elsewhere(path)) && (await confirmDiscard())) await openPath(path, true);
  });

  const openGlyphsPackage = useStable(async () => {
    if (!isTauri) return fail(t("Opening files needs the desktop app (npm run tauri dev)."));
    const path = await pickGlyphsPackageToOpen();
    if (path && !(await elsewhere(path)) && (await confirmDiscard())) await openPath(path, true);
  });

  const openUfo = useStable(async () => {
    if (!isTauri) return fail(t("Opening files needs the desktop app (npm run tauri dev)."));
    const path = await pickUfoToOpen();
    if (path && !(await elsewhere(path)) && (await confirmDiscard())) await openPath(path, true);
  });

  const importPath = useCallback(async (path: string, confirmed = false) => {
    if (!confirmed && !(await confirmDiscard())) return;
    try {
      // SMO-477: a .ttc holds several fonts; one of them opens.
      let face: number | undefined;
      if (path.toLowerCase().endsWith(".ttc")) {
        const faces = await backend.collectionFaces(path);
        if (faces.length > 1) {
          const picked = await askChoices({ title: t("Font collection"), message: t("This file holds several fonts. Which one do you want to open?"), okLabel: t("Open"), single: true,
            choices: faces.map((label, i) => ({ id: String(i), label, checked: i === 0 })) });
          if (!picked) return;
          face = Number(Object.keys(picked).find((id) => picked[id]) ?? 0);
        }
      }
      setToast({ kind: "info", text: t("Importing…") });
      const r = await backend.importFont(path, face);
      loadDocument(r.view);
      if (r.warnings.length > 0) {
        setToast(null);
        setImportNotes({ source: r.source, familyName: r.view.familyName, warnings: r.warnings });
      } else {
        setToast({ kind: "info", text: t("Imported {name}. Use Save As to keep it as a .kernest font.", { name: r.view.familyName }) });
      }
      return r.view;
    } catch (e) {
      fail(e);
    }
  }, [confirmDiscard, loadDocument, fail]);

  const importSource = useStable(async (folder: boolean = false) => {
    if (!isTauri) return fail(t("Importing fonts needs the desktop app (npm run tauri dev)."));
    const path = await pickSourceToImport(folder);
    if (path && !(await elsewhere(path)) && (await confirmDiscard())) await importPath(path, true);
  });

  /** Import… is a page in the new layout; a folder still goes straight to its picker. */
  const showImport = useStable(async (folder: boolean = false) => {
    if (newLayout && !folder) { uncover(); setImportRequest({ kind: "font" }); }
    else await importSource(folder);
  });

  /** SMO-67: opens a .glyphsproject in the Project window. */
  const openProjectAt = useCallback(async (path: string) => {
    try {
      setProjectView(await project.open(path));
    } catch (e) {
      fail(t("Couldn't open the project: {reason}", { reason: translateMessage(errorMessage(e)) }));
    }
  }, [fail]);

  const openProject = useCallback(async () => {
    if (!isTauri) return fail(t("Projects need the desktop app."));
    const picked = await pickFile({ multiple: false, title: t("Open a Glyphs project"), filters: [{ name: t("Glyphs project"), extensions: ["glyphsproject"] }] });
    if (typeof picked === "string") await openProjectAt(picked);
  }, [fail, openProjectAt]);

  /** A new project starts from a font and takes its instances. */
  const newProject = useCallback(async () => {
    if (!isTauri) return fail(t("Projects need the desktop app."));
    const picked = await pickFile({ multiple: false, title: t("Choose the project's font"), filters: [{ name: t("Font sources"), extensions: ["glyphs", "designspace", "plist"] }] });
    if (typeof picked !== "string") return;
    try {
      setProjectView(await project.create(picked));
    } catch (e) {
      fail(t("Couldn't open the project: {reason}", { reason: translateMessage(errorMessage(e)) }));
    }
  }, [fail]);

  // The Files page lists the projects you have had open.
  useEffect(() => {
    if (projectView?.path) rememberProject({ path: projectView.path, styles: projectView.instances.length });
  }, [projectView]);

  /** Exports a listed project without opening its window, unless it still needs a folder. */
  const exportProject = useStable(async (path: string) => {
    try {
      const view = await project.open(path);
      const formats = savedFormats();
      if (!view.exportFolder || !(formats.ttf || formats.otf || formats.woff2 || formats.variable)) { setProjectView(view); return; }
      const report = await project.export(formats);
      await project.close().catch(() => {});
      const problems = report.problems.map((p) => translateMessage(p));
      setToast(problems.length
        ? { kind: "danger", text: problems.slice(0, 3).join(" ") }
        : { kind: "info", text: tn(report.files.length, "Exported 1 font to {folder}.", "Exported {n} fonts to {folder}.", { folder: view.exportFolder }) });
    } catch (e) {
      fail(e);
    }
  });

  /** The Files page's Restore: the backup's content, as one undoable step. */
  const restoreBackup = useStable(async (path: string) => {
    const restored = await backend.restoreBackup(path);
    onStructureChanged(restored);
    const view = await backend.fontView();
    await refreshAll(view.masterId);
    bumpVersions(view.glyphs.map((g) => g.name));
    setToast({ kind: "info", text: t("Restored the backup. Undo brings the newer version back.") });
  });

  const closeProject = useCallback(async () => {
    if (projectView?.dirty) {
      const msg = t("Close the project without saving your changes?");
      const ok = await askUser({ title: t("Project"), message: msg, okLabel: t("Close"), danger: true });
      if (!ok) return;
    }
    await project.close().catch(() => {});
    setProjectView(null);
  }, [projectView]);

  /** Opens a .kernest font or imports a source or compiled font, from Explorer or a drop on the window. */
  const openAny = async (path: string) => {
    if (isProjectPath(path)) return openProjectAt(path);
    const kind = classifyPath(path);
    if (kind === "kernest" || kind === "source" || kind === "compiled") {
      const file = kind === "kernest" ? kernestRoot(path) : sourceRoot(path);
      if (await elsewhere(file)) return;
      return kind === "kernest" || isNativeSource(file) ? openPath(file) : importPath(file);
    }
    fail(t("Kernest opens .kernest fonts, .glyphs files, .glyphspackage and .ufo folders and .glyphsproject projects, and imports .designspace, .otf, .ttf, .ttc, .pfb and .woff2 fonts."));
  };

  const openSample = async () => {
    if (await inNewWindow("kernest:sample")) return;
    if (await confirmDiscard()) backend.openSample().then(loadDocument, fail);
  };
  /** What this window was opened to do. */
  const startWith = useEffectEvent((request: string) => {
    if (request === "kernest:new") showNewFont().catch(fail);
    else if (request === "kernest:sample") openSample().catch(fail);
    else openAnyRef.current(request);
  });

  // Fonts from outside: the paths Kernest was started with, paths from a second launch
  // ("Open in Kernest" while it's running), and files dropped on the window.
  const [dropping, setDropping] = useState(false);
  const openAnyRef = useRef(openAny);
  openAnyRef.current = openAny;
  /** Installs a dropped plug-in package; false when the path isn't one. Set further down. */
  const installDroppedRef = useRef<(path: string) => Promise<boolean>>(async () => false);
  // SMO-58: pictures dropped on the Font View become glyphs' images instead.
  const [imageDropTarget, setImageDropTarget] = useState<string | null>(null);
  const imageDropRef = useRef<{ enabled: boolean; place: (paths: string[], target: string | null) => void }>({ enabled: false, place: () => {} });
  // SMO-66: SVG, PDF or EPS files dropped on a glyph cell, or on an open glyph.
  const vectorDropRef = useRef<{ enabled: boolean; inGlyph: string | null; drop: (paths: string[], target: string | null) => void }>({ enabled: false, inGlyph: null, drop: () => {} });
  useEffect(() => {
    if (!isTauri) return;
    // SMO-69: a crash log from the last session is offered once.
    const main = getCurrentWindow().label === "main";
    if (main) backend.takeCrashLog().then((log) => {
      if (log) setToast({ kind: "info", text: t("Kernest ran into an internal error last time and saved a crash log."), action: { label: t("Open Logs Folder"), run: () => { backend.openKernestFolder("logs").catch((e) => setToast({ kind: "danger", text: errorMessage(e) })); } } });
    }, () => {});
    const openRest = (paths: string[]) => { for (const more of paths) backend.openFontWindow(more).catch(fail); };
    backend.takeLaunchPaths().then((p) => {
      if (p[0]) { startWith(p[0]); openRest(p.slice(1)); }
      // Start window › Show at launch turned off: reopen the most recent font instead.
      else if (main && !showStartAtLaunch()) { const last = loadRecents()[0]; if (last) openAnyRef.current(last.path); }
    }, () => {});
    const offOpen = getCurrentWindow().listen<string[]>("open-paths", async (e) => {
      if (!e.payload[0]) return;
      await openAnyRef.current(e.payload[0]);
      openRest(e.payload.slice(1));
    });
    // The glyph cell or list row under the pointer (positions come in physical pixels).
    const glyphAt = (pos: { x: number; y: number }) => {
      const r = window.devicePixelRatio || 1;
      const el = document.elementFromPoint(pos.x / r, pos.y / r)?.closest<HTMLElement>("[data-glyph]");
      return el?.dataset.glyph ?? null;
    };
    let images = false;
    let vectors = false;
    const offDrop = getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload;
      // The Import page sorts what is dropped on it by its kind.
      if (importDropRef.current) {
        setDropping(p.type === "enter" || p.type === "over");
        if (p.type === "drop") importDropRef.current(p.paths);
        return;
      }
      if (p.type === "enter") {
        images = imageDropRef.current.enabled && isImageDrop(p.paths);
        vectors = vectorDropRef.current.enabled && isVectorDrop(p.paths);
      }
      // The glyph a drop would go to: the cell under the pointer, or the open glyph.
      const target = (pos: { x: number; y: number }) => vectorDropRef.current.inGlyph ?? glyphAt(pos);
      if (p.type === "enter" || p.type === "over") {
        if (images) setImageDropTarget(glyphAt(p.position));
        else if (vectors) setImageDropTarget(target(p.position));
        else setDropping(true);
      } else if (p.type === "leave") {
        setDropping(false);
        setImageDropTarget(null);
      } else if (p.type === "drop") {
        setDropping(false);
        setImageDropTarget(null);
        if (images) imageDropRef.current.place(p.paths, glyphAt(p.position));
        else if (vectors) vectorDropRef.current.drop(p.paths, target(p.position));
        else if (p.paths[0]) {
          // A plug-in's folder, plugin.json or zip installs it; anything else opens.
          const path = p.paths[0];
          if (/\.(glyphs|glyphspackage|ufo|kernest|designspace|glyphsproject|ttf|otf|woff2?|fea)$/i.test(path)) openAnyRef.current(path);
          else installDroppedRef.current(path).then((handled) => { if (!handled) openAnyRef.current(path); }, fail);
        }
      }
    });
    return () => {
      offOpen.then((f) => f());
      offDrop.then((f) => f());
    };
  }, [fail]);

  const finishWelcome = async (action: StartAction | null, experience: "beginner" | "experienced") => {
    // New to type design: start with the expert tools out of the way.
    setSimpleMode(experience === "beginner");
    await changeOnboarding({ ...settings.onboarding, welcomeDone: true, experience, tourEnabled: action !== null && experience === "beginner", tourStep: 0 });
    if (action === "new") await showNewFont();
    if (action === "open") await open();
    if (action === "sample") await openSample();
    if (action === "import") await importSource(false);
  };

  const refreshStatusAfterSave = useCallback(async () => {
    const view = await backend.fontView(font?.masterId);
    show(view);
  }, [font?.masterId, show]);

  // Resolves to whether the font is saved once the Save As dialog is done with.
  const saveAs = useStable(async (): Promise<boolean> => {
    if (!font) return false;
    try {
      const { glyphsVersion } = await backend.fontInfo();
      return await new Promise<boolean>((resolve) => setSaveAsPrompt((open) => {
        open?.resolve(false);
        return { glyphsVersion, resolve };
      }));
    } catch (e) {
      fail(e);
      return false;
    }
  });

  const save = useCallback(async (): Promise<boolean> => {
    if (!font) return false;
    if (!font.path) return saveAs();
    try {
      const notes = await backend.glyphsSaveCheck();
      if (notes.length && !(await askUser({ title: t("Save this .glyphs file?"), message: notes.map(translateMessage).join(" "), okLabel: t("Save"), danger: true }))) return false;
      const saved = await backend.saveFont();
      setRecents(rememberRecent(saved, font.familyName));
      await refreshStatusAfterSave();
      setToast({ kind: "info", text: t("Saved {name}", { name: font.familyName }) });
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }, [font, saveAs, refreshStatusAfterSave, fail]);

  const submitSaveAs = useStable(async (format: SaveFormat, name: string, version: number) => {
    const prompt = saveAsPrompt;
    if (!font || !prompt) return;
    const done = (saved: boolean) => { setSaveAsPrompt(null); prompt.resolve(saved); };
    const label = { kernest: t("Kernest font"), glyphs: t("Glyphs file"), glyphspackage: t("Glyphs package"), ufo: t("Unified Font Object") }[format];
    try {
      const path = await pickSaveAsPath(name, format, label, font.path);
      if (!path) return;
      const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
      // Picking the open file itself is a Save, with the same questions.
      if (format !== "kernest" && font.path && norm(path) === norm(font.path)) {
        if (format !== "ufo" && version !== prompt.glyphsVersion) await backend.setGlyphsVersion(version);
        done(await save());
        return;
      }
      if (format === "kernest") {
        const saved = await backend.saveFont(path);
        setRecents(rememberRecent(saved, font.familyName));
        setToast({ kind: "info", text: t("Saved to {path}", { path: saved }) });
        await refreshStatusAfterSave();
        done(true);
        return;
      }
      const { path: saved, moved } = await backend.saveAs(path, format, version, font.masterId);
      if (moved) setRecents(rememberRecent(saved, font.familyName));
      setToast({ kind: "info", text: moved ? t("Saved to {path}", { path: saved }) : t("Saved a copy to {path}", { path: saved }) });
      await refreshStatusAfterSave();
      done(moved);
    } catch (e) {
      fail(e);
    }
  });

  const saveAsGlyphs = useStable(async () => {
    if (!font) return;
    try {
      const path = await pickGlyphsSavePath(font.familyName);
      if (!path) return;
      // Picking the open file itself is a Save, with the same questions.
      const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();
      if (font.path && norm(path) === norm(font.path)) {
        await save();
        return;
      }
      const notes = await backend.glyphsCopyCheck();
      if (notes.length && !(await askUser({ title: t("Save this .glyphs file?"), message: notes.map(translateMessage).join(" "), okLabel: t("Save"), danger: true }))) return;
      const saved = await backend.saveGlyphs(path);
      setToast({ kind: "info", text: t("Saved to {path}", { path: saved }) });
    } catch (e) {
      fail(e);
    }
  });

  saveRef.current = save;
  fontNameRef.current = font?.familyName ?? "";

  const closeFont = useCallback(async () => {
    if (!(await confirmDiscard())) return;
    await backend.closeFont().catch(() => {});
    setFont(null);
    setStatus(CLEAN);
    setTabs([]);
    setActive(null);
  }, [confirmDiscard]);

  // The taskbar tells the font windows apart.
  const familyName = font?.familyName;
  useEffect(() => {
    if (isTauri) getCurrentWindow().setTitle(familyName ? `${familyName} — Kernest` : "Kernest").catch(() => {});
  }, [familyName]);

  // ---------- Tabs ----------
  // Tab ids: "text:<n>" for Edit View tabs (a line of text), "kerning" for the kerning
  // window, "info" for Font settings.

  // Whatever a menu or a shortcut asks to show must not open behind a covering page.
  const uncover = useStable(() => {
    // The previous layout has dialogs, not pages: they stay, with what was typed in them.
    if (!newLayout) return;
    setImportRequest(null);
    setGlyphSets(null);
    if (!welcoming) return;
    // Leaving a first launch's Welcome this way is Skip: its defaults apply. A Welcome
    // reopened from Help has been answered before, so those answers stay.
    const first = !settings.onboarding.experience;
    if (first) setSimpleMode(true);
    changeOnboarding({ ...settings.onboarding, welcomeDone: true, ...(first && { experience: "beginner" as const, tourEnabled: false, tourStep: 0 }) }).catch(fail);
  });
  /** A menu's switch to the grid or a tab: it shows, not behind a page. */
  const showTab = useCallback((tab: SetStateAction<string | null>) => { uncover(); setActive(tab); }, [uncover]);
  const openTab = useCallback((id: string) => {
    uncover();
    setMastersView("edit");
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    setActive(id);
  }, []);
  const textCounter = useRef(0);
  // SMO-463: the glyph each tab is editing in place (none while it is in text mode),
  // and the glyph a tab was opened for.
  const [editingGlyphs, setEditingGlyphs] = useState<Record<string, string | null>>({});
  const editingRef = useRef(editingGlyphs);
  useEffect(() => { editingRef.current = editingGlyphs; }, [editingGlyphs]);
  const openedFor = useRef<Record<string, string>>({});
  const setEditing = useCallback((id: string, name: string | null) => setEditingGlyphs((m) => ((m[id] ?? null) === name ? m : { ...m, [id]: name })), []);
  const tabsRef = useRef<string[]>([]);
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);
  const openGlyph = useCallback((name: string) => {
    const open = tabsRef.current.find((id) => editingRef.current[id] === name);
    if (open) { uncover(); setMastersView("edit"); setActive(open); return; }
    const id = `text:${++textCounter.current}`;
    openedFor.current[id] = name;
    setEditing(id, name);
    openTab(id);
  }, [openTab, setEditing]);
  /** The glyph of the tab in front, seen or not. */
  const tabGlyph = active ? editingGlyphs[active] ?? null : null;
  // Masters' Map and Compare stand in front of that tab, so picking or opening a tab leaves it.
  const [tabSeen, setTabSeen] = useState(active);
  if (tabSeen !== active) {
    setTabSeen(active);
    setMastersView("edit");
  }
  const comparing = newLayout && sideBySide && mastersView !== "edit" && !!tabGlyph && (font?.masters.length ?? 0) > 1;
  // Welcome, New font and Import are pages over the editor in the new layout: what they
  // cover takes no keys, so Delete or an arrow there can't change a glyph out of sight.
  const welcoming = settingsReady && !settings.onboarding.welcomeDone;
  const covered = newLayout && (welcoming || !!glyphSets || !!importRequest);
  /** The glyph being worked on: none while Map or Compare hides it, so no command reaches it. */
  const behindGlyph = comparing ? null : tabGlyph;
  const activeGlyph = covered ? null : behindGlyph;

  // SMO-75: a kernest:// link opens its font, then a tab for each of its glyphs
  // (glyphs the font doesn't have are named in a message). An effect event: the
  // listeners below always call the current one without re-registering.
  const openLink = useEffectEvent(async (link: KernestLink) => {
    if (link.missing) {
      setToast({ kind: "danger", text: t("The file in the kernest:// link wasn't found: {path}", { path: link.path }) });
      return;
    }
    const kind = classifyPath(link.path);
    const same = (p: string) => p.replace(/\\/g, "/").toLowerCase();
    // A .kernest font, a Glyphs source or a UFO is opened as itself; other sources are imported.
    const nativeSource = isNativeSource(link.path);
    const file = kind === "kernest" ? kernestRoot(link.path) : sourceRoot(link.path);
    const opens = kind === "kernest" || nativeSource;
    const here = opens && !!font?.path && same(font.path) === same(file);
    // Another font than this window's opens in its own window, tabs and all.
    if (!here && !isProjectPath(link.path)) {
      if (opens && (await backend.focusFont(file, link))) return;
      if (hasFont.current) { await backend.openFontWindow(null, link); return; }
    }
    // Unsaved changes are asked about first: Cancel leaves everything as it is.
    if (!here && !(await confirmDiscard())) return;
    let view: Pick<FontView, "glyphs" | "masters"> | undefined;
    if (here) view = font;
    else if (opens) view = await openPath(file, true);
    else if (kind === "source" || kind === "compiled") view = await importPath(link.path, true);
    else if (isProjectPath(link.path)) await openProjectAt(link.path);
    // No font loaded (Cancel, a file that can't be read, a project): no tabs.
    if (!view || !(link.glyphs.length || link.productions.length || link.layer)) return;
    if (link.layer) {
      const wanted = link.layer.toLowerCase();
      const master = view.masters.find((m) => m.name.toLowerCase() === wanted || m.id === link.layer);
      if (master) await backend.fontView(master.id).then(show, fail);
      else setToast({ kind: "info", text: t("The font has no master named {name}.", { name: link.layer }) });
    }
    const names = new Set(view.glyphs.map((g) => g.name));
    const found = link.glyphs.filter((g) => names.has(g));
    const missing = link.glyphs.filter((g) => !names.has(g));
    for (const wanted of link.productions) {
      // Its production name, its own name, or the code point a uniXXXX name stands for.
      const code = /^uni([0-9A-F]{4})$/.exec(wanted)?.[1];
      const g = view.glyphs.find((x) => x.productionName === wanted) ?? view.glyphs.find((x) => x.name === wanted)
        ?? (code ? view.glyphs.find((x) => x.unicodes.includes(code)) : undefined);
      if (g) found.push(g.name);
      else missing.push(wanted);
    }
    found.forEach((g) => openGlyph(g));
    if (missing.length) setToast({ kind: "info", text: t("The font has no glyph named {names}.", { names: missing.join(", ") }) });
  });
  // kernest:// links, at launch and from a second launch.
  useEffect(() => {
    if (!isTauri) return;
    backend.takeLaunchLinks().then(async (links) => { for (const link of links) await openLink(link); }, () => {});
    const off = getCurrentWindow().listen<KernestLink>("open-link", (e) => { openLink(e.payload); });
    return () => { off.then((f) => f()); };
  }, []);
  // Text tabs are named after their sample text.
  const [textTitles, setTextTitles] = useState<Record<string, string>>({});
  const titleSetters = useRef(new Map<string, (title: string) => void>());
  const textTitleSetter = (id: string) => {
    let f = titleSetters.current.get(id);
    if (!f) { f = (title: string) => setTextTitles((m) => (m[id] === title ? m : { ...m, [id]: title })); titleSetters.current.set(id, f); }
    return f;
  };
  const newTextTab = useCallback(() => openTab(`text:${++textCounter.current}`), [openTab]);
  // The text a tab a script or the Glyphs screen opened starts with.
  const openedText = useRef<Record<string, string>>({});
  const openTexts = useCallback((texts: string[] = []) => {
    for (const text of texts) {
      const id = `text:${++textCounter.current}`;
      openedText.current[id] = text;
      openTab(id);
    }
  }, [openTab]);
  const openKerning = useCallback(() => openTab("kerning"), [openTab]);
  // SMO-535: several glyphs on one line, the first of them being edited.
  const editTogether = (names: string[]) => {
    if (names.length < 2) { if (names[0]) openGlyph(names[0]); return; }
    const id = `text:${++textCounter.current}`;
    openedText.current[id] = lineOfGlyphs(names);
    openedFor.current[id] = names[0];
    setEditing(id, names[0]);
    openTab(id);
  };
  // A click on a kerning bar in a text tab opens the Kerning window on that pair.
  const [kerningFocus, setKerningFocus] = useState<{ left: string; right: string; direction: KernDirection; seq: number } | null>(null);
  const openKerningPair = useCallback((left: string, right: string, direction: KernDirection) => {
    setKerningFocus((f) => ({ left, right, direction, seq: (f?.seq ?? 0) + 1 }));
    openTab("kerning");
  }, [openTab]);
  // SMO-36: the preview pane under glyph tabs (text kept per glyph) and the preview window.
  const [previewTexts, setPreviewTexts] = useState<Record<string, string>>({});
  // The new layout's one preview is a tab; Text Preview opens it on the long text (SMO-536).
  const [paragraphAsked, setParagraphAsked] = useState<{ seq: number }>();
  const openTextPreview = () => {
    if (newLayout) {
      setParagraphAsked((p) => ({ seq: (p?.seq ?? 0) + 1 }));
      return openTab("preview");
    }
    if (!isTauri) return fail(t("The preview window needs the desktop app (npm run tauri dev)."));
    backend.openTextPreviewWindow().catch(fail);
  };
  const openPreviewWindow = useCallback(() => {
    if (!isTauri) return fail(t("The preview window needs the desktop app (npm run tauri dev)."));
    backend.openPreviewWindow().catch(fail);
  }, [fail]);
  // Stable, so it can use the screens named further down: they run only on a click.
  const navigateTour = useStable((step: number) => {
    if (!font) return;
    if (step !== 5) setExporting(false);
    if (step === 0) setActive(null);
    if (step === 1) {
      // Stay on a letter still waiting to be drawn, else go to an empty A or V
      // (the sample font has shapes to trace behind them).
      const named = (name: string | null) => font.glyphs.find(g => g.name === name);
      const open = named(activeGlyph);
      const empty = (g: (typeof font.glyphs)[number]) => g.lsb === null;
      const glyph = (open && (empty(open) || open.name === "A" || open.name === "V") ? open : undefined)
        ?? [named("A"), named("V")].find(g => g && empty(g))
        ?? open ?? named("n") ?? font.glyphs.find(g => g.name !== "space");
      if (glyph) openGlyph(glyph.name);
      else setToast({ kind: "info", text: t("Add a glyph before starting to draw.") });
    }
    if (step === 2) openTextWorkspace();
    if (step === 3) openKerning();
    // The new layout has screens of its own for styles and export.
    if (step === 4) { if (newLayout) openInfoAt("exports"); else openTab("info"); }
    if (step === 5) showExport();
  });

  const closeTab = useCallback((name: string) => {
    setTabs((t) => {
      const i = t.indexOf(name);
      const next = t.filter((x) => x !== name);
      // Closing a tab or a page must not land on a page the bar doesn't show.
      const after = newLayout ? tabAfterClose(t, name) : next[Math.min(i, next.length - 1)] ?? null;
      setActive((a) => (a === name ? after : a));
      return next;
    });
  }, [newLayout]);

  // Closed tabs, newest last, for View › Reopen Closed Tab.
  const closedTabs = useRef<string[]>([]);
  const closeTabRemembered = useCallback((id: string) => {
    closedTabs.current = [...closedTabs.current.filter((x) => x !== id), id].slice(-20);
    closeTab(id);
  }, [closeTab]);
  const [menuSearch, setMenuSearch] = useState(false);
  // Right-click on a tab (SMO-511).
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const closeTabMenu = useCallback(() => setTabMenu(null), []);
  // Switching to the previous layout closes the pages only the new one has. Turned off
  // from Settings, its window takes the page's place.
  useEffect(() => {
    if (newLayout) return;
    const only = ["settings", "files", "plugins", "scripts", "help", "export"];
    if (active === "settings") setSettingsOpen(true);
    if (active && only.includes(active)) setActive(null);
    setTabs((list) => (list.some((id) => only.includes(id)) ? list.filter((id) => !only.includes(id)) : list));
  }, [newLayout]); // eslint-disable-line react-hooks/exhaustive-deps
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);
  // Keys for menu commands defined later in the render (Alt+Q, F11, Ctrl+Tab).
  const menuKeys = useRef<{ search: () => void; fullScreen: () => void; cycle: (dir: 1 | -1) => void }>({ search: () => {}, fullScreen: () => {}, cycle: () => {} });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.altKey && !e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "q") || (e.ctrlKey && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === "k" || e.key === "/"))) { e.preventDefault(); menuKeys.current.search(); }
      else if (e.key === "F11") { e.preventDefault(); menuKeys.current.fullScreen(); }
      else if (e.ctrlKey && !e.altKey && e.key === "Tab") { e.preventDefault(); menuKeys.current.cycle(e.shiftKey ? -1 : 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Glyph tabs whose glyph no longer exists (removed, or an undone add) are closed.
  useEffect(() => {
    if (!font) return;
    const names = new Set(font.glyphs.map((g) => g.name));
    // A tab that holds nothing but that glyph goes; a longer text stays.
    const gone = tabs.filter((id) => {
      const g = openedFor.current[id];
      return g !== undefined && !names.has(g) && (textTitles[id] ?? `/${g}`) === `/${g}`;
    });
    for (const id of gone) closeTab(id);
  }, [font, tabs, textTitles, closeTab]);

  // The Font View is refreshed lazily when it becomes visible after edits.
  useEffect(() => {
    if (font && active === null && fontStale) backend.fontView(font.masterId).then(show, fail);
  }, [active, fontStale, font, show, fail]);

  // Bumped on every change, so text and kerning tabs refresh.
  const [docVersion, setDocVersion] = useState(0);
  // SMO-36: the preview window mirrors the current tab: a text tab's text, or a glyph
  // tab's preview text. Other tabs, and no font, send null so the window empties.
  // The new preview keeps the text of the tab it was opened from.
  const tabSource = useMemo((): PreviewSource | null => {
    if (!font || active === null) return null;
    if (activeGlyph) {
      const g = activeGlyph;
      return { text: previewTexts[g] ?? defaultPreviewText(g), masterId: font.masterId, version: docVersion * 100000 + (versions[g] ?? 0), title: g };
    }
    if (active.startsWith("text:")) {
      const text = textTitles[active] ?? "";
      return { text, masterId: font.masterId, version: docVersion, title: text };
    }
    return null;
  }, [font, active, activeGlyph, previewTexts, textTitles, docVersion, versions]);
  const [lastSource, setLastSource] = useState<PreviewSource | null>(null);
  if (tabSource && tabSource !== lastSource) setLastSource(tabSource);
  // In the new layout other tabs keep the last text too, redrawn as the font changes.
  const previewSource = useMemo(() => {
    if (font && (active === "preview" || (newLayout && !activeGlyph && !active?.startsWith("text:")))) return lastSource && { ...lastSource, masterId: font.masterId, version: docVersion };
    return tabSource;
  }, [font, active, activeGlyph, newLayout, lastSource, docVersion, tabSource]);
  const previewSourceRef = useRef(previewSource);
  // Only the font window used last drives the preview windows (SMO-465).
  const sendSource = useCallback((source: PreviewSource | null) => {
    if (isTauri) backend.isActiveDocument().then((active) => (active ? emit(PREVIEW_EVENTS.source, source) : undefined)).catch(() => {});
  }, []);
  useEffect(() => {
    previewSourceRef.current = previewSource;
    sendSource(previewSource);
  }, [previewSource, sendSource]);
  // The Text Preview window reloads the font on a new number, so count every change:
  // an edit, and also another font (which resets the glyph versions).
  const fontState = useRef<PreviewFontState>({ version: 0, glyph: null });
  const sendFontState = useCallback(() => {
    if (isTauri) backend.isActiveDocument().then((active) => (active ? emit(PREVIEW_EVENTS.font, fontState.current) : undefined)).catch(() => {});
  }, []);
  useEffect(() => {
    fontState.current = { ...fontState.current, version: fontState.current.version + 1 };
    sendFontState();
  }, [docVersion, versions, font?.path, sendFontState]);
  const [lastGlyph, setLastGlyph] = useState<string | null>(null);
  if (activeGlyph && activeGlyph !== lastGlyph) setLastGlyph(activeGlyph);
  // Home's card for this font: noted while it is open, so Home never opens a font to draw it.
  useEffect(() => {
    if (font?.path) saveHomeCard(font.path, font, recents.map((r) => r.path), activeGlyph ?? undefined);
  }, [font, activeGlyph, recents]);
  // /Placeholder in a sample string there stands for the glyph last edited.
  useEffect(() => {
    if (!activeGlyph) return;
    fontState.current = { ...fontState.current, glyph: activeGlyph };
    sendFontState();
  }, [activeGlyph, sendFontState]);
  useEffect(() => {
    if (!isTauri) return;
    const offs = [
      listen(PREVIEW_EVENTS.ready, () => { sendSource(previewSourceRef.current); sendFontState(); }),
      listen<string>("document-active", (e) => {
        if (e.payload !== getCurrentWindow().label) return;
        sendSource(previewSourceRef.current);
        sendFontState();
      }),
      listen<string>(PREVIEW_EVENTS.openGlyph, async (e) => {
        if (!(await backend.isActiveDocument())) return;
        openGlyph(e.payload);
        getCurrentWindow().setFocus().catch(() => {});
      }),
    ];
    return () => { offs.forEach((p) => p.then((f) => f())); };
  }, [sendFontState, openGlyph, sendSource]);
  // Glyph tabs showing a brace or bracket layer instead of the current master's layer.
  const [layerOf, setLayerOf] = useState<Record<string, string | undefined>>({});
  useEffect(() => setLayerOf({}), [font?.masterId]);

  const onCommitted = useCallback((s: DocStatus) => {
    setStatus(s);
    setFontStale(true);
    setDocVersion((v) => v + 1);
  }, []);

  /**
   * After a structural change (axes, masters, info) everything may differ: refresh the
   * font (keeping the current master if it still exists) and every open tab.
   */
  const refreshAll = useCallback(async (masterId?: string) => {
    const view = await backend.fontView(masterId).catch(() => backend.fontView());
    show(view);
    setDocVersion((v) => v + 1);
    // Every open glyph tab reloads (its outlines may have changed with the masters).
    // Tabs of glyphs that no longer exist are closed instead (see the effect above).
    const names = new Set(view.glyphs.map((g) => g.name));
    setVersions((v) => {
      const next = { ...v };
      for (const id of tabsRef.current) {
        const g = editingRef.current[id];
        if (g && names.has(g)) next[g] = (next[g] ?? 0) + 1;
      }
      return next;
    });
  }, [show]);
  const onStructureChanged = useCallback((s: DocStatus) => {
    setStatus(s);
    // Returned so callers that activate freshly saved data (filters) wait for the
    // refreshed font prop before selecting it.
    return refreshAll(font?.masterId).catch(fail);
  }, [refreshAll, font?.masterId, fail]);

  const showAddGlyphs = useCallback(() => {
    if (font) backend.glyphSets().then(setAddGlyphSets, fail);
  }, [font, fail]);

  /** The glyphs a Glyph-menu action acts on: the open glyph tab, or the Font View selection. */
  // behindTargets is for what the Import page itself brings in: the glyphs it was opened on.
  const behindTargets = useMemo(() => (behindGlyph ? [behindGlyph] : active === null ? fontSelection : []), [behindGlyph, active, fontSelection]);
  const glyphTargets = useMemo(() => (covered ? [] : behindTargets), [covered, behindTargets]);

  // ---------- Filters ----------
  const [filterDialog, setFilterDialog] = useState<FilterName | null>(null);
  // The last applied filter, remembered across sessions for Repeat Last Filter.
  // State beside the ref, so rendering never reads the ref.
  const [canRepeat, setCanRepeat] = useState(() => localStorage.getItem("kernest.lastFilter") !== null);
  const lastFilter = useRef<{ name: FilterName; params: FilterParams; allMasters: boolean } | null>(
    (() => { try { return JSON.parse(localStorage.getItem("kernest.lastFilter") ?? "null"); } catch { return null; } })()
  );
  /** The glyph a filter dialog previews: the open tab, else the first selected or drawn glyph. */
  const filterGlyph = comparing || covered ? "" : activeGlyph ?? fontSelection[0] ?? font?.glyphs[0]?.name ?? "";
  /** The glyph a script or plug-in is run from. */
  const currentGlyph = filterGlyph || undefined;
  const behindCurrent = (comparing ? "" : behindGlyph ?? fontSelection[0] ?? font?.glyphs[0]?.name) || undefined;
  // What scripts work on: the glyphs chosen before the Scripts page came to the front.
  const beforeScripts = useRef<{ glyphs: string[]; current?: string }>({ glyphs: [] });
  if (active !== "scripts") beforeScripts.current = { glyphs: behindTargets, current: behindCurrent };
  const activeRef = useRef(active);
  activeRef.current = active;

  const applyFilter = useCallback(async (name: FilterName, params: FilterParams, glyphs: string[], allMasters: boolean) => {
    if (!font || !filterGlyph) return;
    const masterId = layerOf[filterGlyph] ?? font.masterId;
    const r = await backend.runFilter(filterGlyph, masterId, glyphs, name, params, allMasters);
    lastFilter.current = { name, params: { ...params, paths: undefined }, allMasters };
    setCanRepeat(true);
    localStorage.setItem("kernest.lastFilter", JSON.stringify(lastFilter.current));
    setFilterDialog(null);
    onStructureChanged(r.layer.status);
    const notes = (r.warnings ?? []).map((w) => translateMessage(w));
    if (r.changed.length) notes.unshift(tn(r.changed.length, "Filter applied to {n} glyph.", "Filter applied to {n} glyphs."));
    if (notes.length) setToast({ kind: "info", text: notes.join(" ") });
  }, [font, filterGlyph, layerOf, onStructureChanged]);

  // In the new layout a filter is tried in the glyph's right panel; leaving the
  // glyph lets it go, so it doesn't come back as a dialog.
  const effectsInPanel = newLayout && !!activeGlyph && showSidebar;
  const [filterTab, setFilterTab] = useState(active);
  if (filterTab !== active) {
    setFilterTab(active);
    setFilterDialog(null);
  }

  /** Filter › Repeat Last Filter: the last settings over the current scope. */
  const repeatFilter = useCallback(() => {
    const last = lastFilter.current;
    if (!last || !font) return;
    const glyphs = active === null ? fontSelection : [];
    applyFilter(last.name, last.params, glyphs, last.allMasters).catch(fail);
  }, [font, active, fontSelection, applyFilter, fail]);

  // ---------- Import SVG outlines (S23) ----------
  const [svgDialog, setSvgDialog] = useState<{ mode: "files" | "paste"; files?: string[]; glyph?: string } | null>(null);
  // Dropped outline files open the same dialog; a single file can go to the glyph
  // it was dropped on (the dialog's `glyph`).
  useEffect(() => {
    vectorDropRef.current = {
      enabled: !!font,
      inGlyph: activeGlyph,
      drop: async (paths, target) => {
        // A PDF dropped on the open glyph can be its outlines or a picture to trace.
        if (activeGlyph && paths.length === 1 && /\.pdf$/i.test(paths[0])) {
          const picked = await askChoices({
            title: t("Dropped PDF"),
            message: t("What should {file} be in {glyph}?", { file: fileName(paths[0]), glyph: activeGlyph }),
            okLabel: t("Continue"),
            single: true,
            choices: [
              { id: "outlines", label: t("Outlines, imported from its shapes"), checked: true },
              { id: "picture", label: t("A picture behind the outline, to trace"), checked: false },
            ],
          });
          if (!picked) return;
          if (picked.picture) {
            imageDropRef.current.place(paths, activeGlyph);
            return;
          }
        }
        setSvgDialog({ mode: "files", files: paths, glyph: target ?? undefined });
      },
    };
  });

  const importSvgFiles = useCallback(async () => {
    if (!font) return;
    const files = await pickSvgFiles();
    if (!files.length) return;
    if (newLayout) setImportRequest({ kind: "drawings", paths: files });
    else setSvgDialog({ mode: "files", files });
  }, [font, newLayout]);

  const pasteSvg = () => {
    if (activeGlyph) setSvgDialog({ mode: "paste", glyph: activeGlyph });
  };

  const applySvg = async (placement: SvgPlacement, svgText: string | null) => {
    if (!font || !svgDialog) return;
    if (svgDialog.mode === "files") {
      const target = svgDialog.glyph;
      const r = await backend.importSvgFiles(svgDialog.files ?? [], target ? layerOf[target] ?? font.masterId : font.masterId, placement, target);
      setSvgDialog(null);
      onStructureChanged(r.status);
      const notes = r.warnings.map((w) => translateMessage(w));
      if (r.changed.length) notes.unshift(tn(r.changed.length, "Imported outlines into {n} glyph.", "Imported outlines into {n} glyphs."));
      if (notes.length) setToast({ kind: "info", text: notes.join(" ") });
      // SMO-478 · Files named after glyphs the font lacks: add them and import.
      const missing = r.unmatched ?? [];
      if (missing.length && (await askUser({ title: t("Add missing glyphs"), message: tn(missing.length, "{n} file is named after a glyph this font doesn't have. Add the glyph and import it?", "{n} files are named after glyphs this font doesn't have. Add the glyphs and import them?"), okLabel: t("Add") }))) {
        onStructureChanged((await backend.importSvgFiles(missing, font.masterId, placement, undefined, true)).status);
        await refreshAll(font.masterId);
      }
    } else {
      const glyph = svgDialog.glyph ?? "";
      const r = await backend.importSvgText(glyph, layerOf[glyph] ?? font.masterId, svgText ?? "", placement);
      setSvgDialog(null);
      onStructureChanged(r.status);
      const notes = r.warnings.map((w) => translateMessage(w));
      if (notes.length) setToast({ kind: "info", text: notes.join(" ") });
    }
  };

  // ---------- Import metrics (S24) ----------
  const [metricsDialog, setMetricsDialog] = useState<{ path: string; info: MetricsSourceInfo } | null>(null);

  // A menu may hand these a click event, so only a string is a path.
  const importMetrics = useCallback(async (given?: unknown) => {
    if (!font) return;
    const path = typeof given === "string" ? given : await pickMetricsSource();
    if (!path) return;
    try {
      const info = await backend.readMetricsSource(path);
      setMetricsDialog({ path, info });
    } catch (e) {
      fail(e);
    }
  }, [font, fail]);

  const applyMetrics = async (sourceMasterId: string, keep: KeepSide, widths: boolean, kerning: boolean, selectedOnly: boolean, keepAligned: boolean) => {
    if (!font || !metricsDialog) return;
    const r = await backend.importMetrics(metricsDialog.path, font.masterId, sourceMasterId, keep, widths, kerning, selectedOnly ? behindTargets : [], keepAligned);
    setMetricsDialog(null);
    setImportRequest(null);
    onStructureChanged(r.status);
    const notes = r.warnings.map((w) => translateMessage(w));
    if (r.changed.length) notes.unshift(tn(r.changed.length, "Imported metrics for {n} glyph.", "Imported metrics for {n} glyphs."));
    if (notes.length) setToast({ kind: "info", text: notes.join(" ") });
  };

  /** The first few of a list, and how many more there are. */
  const shortList = (names: string[]) => (names.length > 5 ? t("{names} and {n} more", { names: names.slice(0, 5).join(", "), n: names.length - 5 }) : names.join(", "));

  // Issue 212: outlines out to a vector app as PDFs, and the edited ones back.
  const exportOutlinePdfs = async () => {
    const names = glyphTargets;
    if (!font || !names.length) return;
    const folder = await pickImportFolder(t("Export outlines as PDF"));
    if (!folder) return;
    try {
      let r = await backend.exportOutlinePdfs(names, font.masterId, folder, false);
      if (r.existing.length) {
        if (!(await askUser({ title: t("Replace files"), message: tn(r.existing.length, "{n} file is already in this folder. Replace it?", "{n} files are already in this folder. Replace them?"), okLabel: t("Replace") }))) return;
        r = await backend.exportOutlinePdfs(names, font.masterId, folder, true);
      }
      const notes = [tn(r.written, "Exported {n} PDF.", "Exported {n} PDFs.")];
      if (r.partial.length) notes.push(t("Components, strokes, masks and open paths stay in Kernest: {names}.", { names: shortList(r.partial) }));
      if (r.leftOut.length) notes.push(t("Left out, with no outlines of their own: {names}.", { names: shortList(r.leftOut) }));
      setToast({ kind: "info", text: notes.join(" ") });
    } catch (e) {
      fail(e);
    }
  };

  const importOutlinePdfs = async () => {
    if (!font) return;
    const files = await pickOutlinePdfs();
    if (!files.length) return;
    try {
      const r = await backend.importOutlinePdfs(files, font.masterId);
      onStructureChanged(r.status);
      const why = { glyph: t("no glyph has this name"), twice: t("another file already replaced this glyph"), locked: t("the glyph is locked"), layer: t("the glyph has no layer for this master"), size: t("the page is not the size Kernest exported"), empty: t("it has no filled outlines"), read: t("it couldn't be read") };
      const notes = [tn(r.changed.length, "Replaced the outlines of {n} glyph.", "Replaced the outlines of {n} glyphs.")];
      if (r.unchanged) notes.push(tn(r.unchanged, "{n} glyph was unchanged.", "{n} glyphs were unchanged."));
      if (r.skipped.length) notes.push(t("Left out: {files}.", { files: shortList(r.skipped.map((s) => `${s.file} (${why[s.reason]})`)) }));
      if (r.ignored.length) notes.push(t("Strokes, text and images aren't imported; convert them to outlines: {files}.", { files: shortList(r.ignored) }));
      setToast({ kind: "info", text: notes.join(" ") });
    } catch (e) {
      fail(e);
    }
  };

  const exportMetrics = async () => {
    if (!font) return;
    const path = await pickMetricsSavePath(font.familyName);
    if (path) backend.exportMetrics(font.masterId, path).then(() => setToast({ kind: "info", text: t("Metrics exported.") }), fail);
  };

  // ---------- Import features (.fea) ----------
  const [featureDialog, setFeatureDialog] = useState<{ path: string; preview: FeatureImportPreview } | null>(null);

  const importFeatures = useCallback(async (given?: unknown) => {
    if (!font) return;
    const path = typeof given === "string" ? given : await pickFeaFile();
    if (!path) return;
    try {
      const preview = await backend.previewFeatureImport(path);
      setFeatureDialog({ path, preview });
    } catch (e) {
      fail(e);
    }
  }, [font, fail]);

  /** The one section Masters' Compare asked the report to open at. */
  const [compareOnly, setCompareOnly] = useState<CompareSection>();
  // S42 · Compare the open font with another one; the report changes nothing.
  // A menu may hand this a click event, so only a string is a path.
  const compareFont = useCallback(async (given?: unknown) => {
    if (!font) return;
    const path = typeof given === "string" ? given : await pickFontSource(pickCompareSource);
    if (!path) return;
    try {
      comparedPath.current = path;
      setCompare(await backend.compareFonts(path));
    } catch (e) {
      fail(e);
    }
  }, [font, fail]);

  // SMO-494 · Use Left / Use Right: writes one compared value through the ordinary
  // edit commands (so it can be undone), then compares again.
  const comparedPath = useRef("");
  const useCompared = async (v: CompareValue, into: "left" | "right") => {
    if (!font || !compare) return;
    const fonts = compare.mode !== "masters";
    const target = (into === "right" ? compare.otherId : compare.currentId) ?? "";
    try {
      const info = await backend.fontInfo();
      // Kerning and metric rows name their master.
      const named = (name: string) => info.masters.find((m) => m.name === name);
      if (v.kind === "width") await backend.setMetric(v.glyph, target, "width", v.value);
      else if (v.kind === "kerning") {
        const m = fonts ? named(v.master) : info.masters.find((x) => x.id === target);
        if (!m) return fail("That master doesn't exist.");
        await backend.setKerningPair(m.id, v.left, v.right, v.value ?? 0, v.direction);
      } else if (v.kind === "metric") {
        const m = fonts ? named(v.master) : info.masters.find((x) => x.id === target);
        if (!m) return fail("That master doesn't exist.");
        await backend.updateMaster(m.id, m.name, m.location, { ...m.metrics, [v.field]: v.value });
      } else if (v.field === "familyName" || v.field === "version") {
        const [major, minor] = v.field === "version" ? v.value.split(".").map(Number) : [info.versionMajor, info.versionMinor];
        await backend.setFontInfo(v.field === "familyName" ? v.value : info.familyName, info.unitsPerEm, major, minor);
      } else await backend.setFontNames({ ...info.names, [v.field]: v.value });
      await refreshAll(font.masterId);
      setCompare(fonts ? await backend.compareFonts(comparedPath.current) : await backend.compareMasters(compare.currentId ?? "", compare.otherId ?? ""));
    } catch (e) {
      fail(e);
    }
  };

  // SMO-64 · File › Compare Masters…: two masters of the open font.
  const [pickMasters, setPickMasters] = useState(false);
  const compareMasters = async (a: string, b: string) => {
    try {
      setCompare(await backend.compareMasters(a, b));
      setPickMasters(false);
    } catch (e) {
      fail(e);
    }
  };

  // S43 · Expand the instances into interpolated masters in a new unsaved document.
  const generateInstances = useCallback(async () => {
    if (!font) return;
    if (!(await confirmDiscard())) return;
    try {
      const view = await backend.generateInstances();
      loadDocument(view);
      setToast({ kind: "info", text: t("Generated {n} masters as a new font.", { n: view.masters.length }) });
    } catch (e) {
      fail(e);
    }
  }, [font, confirmDiscard, loadDocument, fail]);

  const applyFeatureImport = useCallback(async () => {
    if (!font || !featureDialog) return;
    const r = await backend.importFeatures(featureDialog.path);
    setFeatureDialog(null);
    setImportRequest(null);
    onCommitted(r.status);
    setToast({ kind: "info", text: t("Imported features.") });
  }, [font, featureDialog, onCommitted]);

  // ---------- Scripts, plug-ins and settings ----------

  /** Runs a macro or script file against the open font; one run is one undo step.
   *  Resolves true when it ran without an error. */
  const doRun = useCallback(async (opts: { code?: string; path?: string; glyphs?: string[] }) => {
    if (!font) return false;
    setScriptRunning(true);
    setScriptError(null);
    setScriptChanged(null);
    try {
      const before = beforeScripts.current;
      const r = await backend.runScript({ ...opts, current: before.current, masterId: font.masterId, glyphs: opts.glyphs ?? before.glyphs, log: logScripts() });
      setScriptChanged(r.applied);
      if (r.error) setScriptError(translateMessage(r.error));
      if (r.applied) onStructureChanged((await backend.fontView(font.masterId)).status);
      openTexts(r.tabs);
      return !r.error;
    } catch (e) {
      setScriptError(errorMessage(e));
      return false;
    } finally {
      setScriptRunning(false);
    }
  }, [font, onStructureChanged, openTexts]);

  /** A script running with its console still closed; it opens on output or an error. */
  const unseenScript = useRef<{ name?: string } | null>(null);

  const runScriptPath = useCallback((path: string, name?: string) => {
    // With the console closed nothing else stops a second run over the first.
    if (scriptBusy.current) return;
    scriptBusy.current = true;
    setScriptOutput([]);
    setScriptError(null);
    scriptPrinted.current = false;
    // The Scripts page shows the output itself.
    const onPage = activeRef.current === "scripts";
    const quiet = !onPage && quietScripts();
    unseenScript.current = quiet ? { name } : null;
    if (!quiet && !onPage) setScriptDialog({ mode: "script", name });
    lastScript.current = path;
    saveLastScript(path);
    doRun({ path }).then((ok) => {
      scriptBusy.current = false;
      if (!quiet || !ok || scriptPrinted.current) return;
      // Nothing to show: stop waiting, or a later macro's output would open this script's console.
      unseenScript.current = null;
      setToast({ kind: "info", text: t("Ran {name}.", { name: name ?? path.split(/[\\/]/).pop() ?? path }) });
    });
  }, [doRun]);

  useEffect(() => {
    if (!unseenScript.current || (scriptOutput.length === 0 && !scriptError)) return;
    setScriptDialog({ mode: "script", name: unseenScript.current.name });
    unseenScript.current = null;
  }, [scriptOutput, scriptError]);

  useEffect(() => {
    const onRun = (e: Event) => {
      const script = (e as CustomEvent<ScriptEntry>).detail;
      runScriptPath(script.path, script.name);
    };
    window.addEventListener("kernest:script", onRun);
    return () => window.removeEventListener("kernest:script", onRun);
  }, [runScriptPath]);

  /** The Scripts page in the new layout; the Macro Panel window otherwise. */
  const openMacro = useStable(() => {
    if (newLayout && font) { openTab("scripts"); return; }
    setScriptOutput([]);
    setScriptError(null);
    setScriptDialog({ mode: "macro" });
  });

  const runFromPage = useStable((run: { code?: string; path?: string }, glyphs: string[]) => {
    if (scriptBusy.current) return;
    scriptBusy.current = true;
    setScriptOutput([]);
    doRun({ ...run, glyphs }).finally(() => { scriptBusy.current = false; });
  });

  const runLastScript = useCallback(() => {
    if (lastScript.current) runScriptPath(lastScript.current);
  }, [runScriptPath]);

  /** Script › Run Script File…: an ad-hoc file outside the Scripts folder, so warn first. */
  const runScriptFile = useCallback(async () => {
    if (!isTauri) return fail(t("Running scripts needs the desktop app (npm run tauri dev)."));
    const path = await pickScript();
    if (!path) return;
    const ok = await askUser({
      title: t("Run Script"),
      message: t("This script is outside your Scripts folder. It can change your font and run any code on your computer. Run it?"),
      okLabel: t("Run"),
      danger: true,
    });
    if (ok) runScriptPath(path);
  }, [fail, runScriptPath]);

  const cancelScriptRun = useCallback(() => { backend.cancelScript().catch(() => {}); }, []);

  const toggleReporter = useCallback((name: string) => {
    setEnabledReporters((prev) => {
      const next = prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name];
      saveReporters(next);
      return next;
    });
  }, []);

  /** A general or file-format plug-in, with what it prints in the console. */
  const runPluginCommand = async (p: PluginInfo, params: PluginParams, apply: boolean) => {
    if (!font || scriptBusy.current) return;
    scriptBusy.current = true;
    setScriptRunning(true);
    setScriptOutput([]);
    setScriptError(null);
    if (activeRef.current !== "scripts") setScriptDialog({ mode: "script", name: p.name });
    setScriptChanged(null);
    try {
      const r = await backend.runFilterPlugin({ name: p.name, params, apply, current: behindCurrent, masterId: font.masterId, glyphs: behindTargets, log: logScripts() });
      if (r.error) setScriptError(translateMessage(r.error));
      if (r.applied) onStructureChanged((await backend.fontView(font.masterId)).status);
      openTexts(r.tabs);
    } catch (e) {
      setScriptError(translateMessage(errorMessage(e)));
    } finally {
      scriptBusy.current = false;
      setScriptRunning(false);
    }
  };

  /** File › Import or Export through a file-format plug-in. */
  const pluginFile = async (p: PluginInfo, action: "import" | "export") => {
    if (!isTauri || !p.extension) return;
    const filters = [{ name: p.name, extensions: [p.extension] }];
    const path = action === "import"
      ? await pickFile({ multiple: false, filters })
      : await pickSaveFile({ filters, defaultPath: `${font?.familyName ?? "font"}.${p.extension}` });
    if (typeof path === "string") await runPluginCommand(p, { action, path }, action === "import");
  };

  /** A palette's Apply or a tool's click: one undo step, what it prints as a note. */
  const runPluginOnGlyph = async (name: string, params: PluginParams, glyph: string, masterId: string) => {
    if (!font) return;
    try {
      const r = await backend.runFilterPlugin({ name, params, current: glyph, masterId, glyphs: [glyph], log: logScripts() });
      if (r.error) return fail(translateMessage(r.error));
      if (r.applied) await onStructureChanged((await backend.fontView(font.masterId)).status);
      const text = r.output.map((l) => l.text).join(" ").trim();
      if (text) setToast({ kind: "info", text });
    } catch (e) {
      fail(translateMessage(errorMessage(e)));
    }
  };

  /** Asks about a dropped package, then installs it. False when it isn't one. */
  const installDropped = async (path: string) => {
    let info;
    try {
      info = await backend.inspectPlugin(path);
    } catch (e) {
      if (!/\.zip$|plugin\.json$/i.test(path)) return false;
      fail(translateMessage(errorMessage(e)));
      return true;
    }
    const { name, version } = info.manifest;
    const replace = info.installedVersion != null;
    const ok = await askUser({
      title: replace ? t("Replace {name}?", { name }) : t("Install {name}?", { name }),
      message: (replace ? `${t("Version {old} is installed; this is version {new}.", { old: info.installedVersion ?? "", new: version })} ` : "")
        + t("A plug-in can run any code on your computer. Install only what you trust."),
      okLabel: t("Install"),
      danger: true,
    });
    if (ok) {
      try {
        await backend.installPlugin(path, replace);
        setPlugins(await backend.listPlugins());
        setToast({ kind: "info", text: t("Installed {name}.", { name }) });
      } catch (e) {
        fail(translateMessage(errorMessage(e)));
      }
    }
    return true;
  };
  useEffect(() => { installDroppedRef.current = installDropped; });

  /** A filter plug-in runs over the chosen glyphs as one undo step; errors stay in the dialog. */
  const applyPluginFilter = async (plugin: PluginInfo, params: Record<string, number | string | boolean>, glyphs: string[]) => {
    if (!font) return;
    const r = await backend.runFilterPlugin({ name: plugin.name, params, current: currentGlyph, masterId: font.masterId, glyphs });
    if (!r.ok) throw new Error(r.error ? translateMessage(r.error) : t("The plug-in failed."));
    setPluginFilter(null);
    onStructureChanged((await backend.fontView(font.masterId)).status);
    openTexts(r.tabs);
    setToast({ kind: "info", text: t("Plug-in applied.") });
  };

  const reloadScripts = useCallback(() => { backend.listScripts().then(setScripts, fail); }, [fail]);
  const reloadPlugins = useCallback(() => { backend.listPlugins().then(setPlugins, fail); }, [fail]);
  const openScriptsFolder = useCallback(() => { backend.openScriptsFolder().catch(fail); }, [fail]);
  const openPluginsFolder = useCallback(() => { backend.openPluginsFolder().catch(fail); }, [fail]);

  const setPluginEnabled = useCallback((name: string, enabled: boolean) => {
    backend.setPluginEnabled(name, enabled).then((s) => { setSettings(s); reloadPlugins(); }, fail);
  }, [fail, reloadPlugins]);
  const setShortcut = useCallback((action: string, shortcut: string) => {
    backend.setShortcut(action, shortcut).then(setSettings, fail);
  }, [fail]);
  const resetShortcuts = useCallback(() => { backend.resetShortcuts().then(setSettings, fail); }, [fail]);
  const setPythonPath = useCallback((path: string | null) => { backend.setPythonPath(path).then(setSettings, fail); }, [fail]);

  const removeGlyphs = useCallback(async (names: string[]) => {
    if (!font || names.length === 0) return;
    const shown = names.slice(0, 6).join(", ") + (names.length > 6 ? ` ${tn(names.length - 6, "and {n} more", "and {n} more")}` : "");
    const msg = names.length === 1
      ? t("Remove the glyph {names}?\n\nYou can undo this with Ctrl+Z.", { names: shown })
      : tn(names.length, "Remove {n} glyph: {names}?\n\nYou can undo this with Ctrl+Z.", "Remove {n} glyphs: {names}?\n\nYou can undo this with Ctrl+Z.", { names: shown });
    const picked = await askChoices({
      title: t("Remove Glyph"),
      message: msg,
      okLabel: t("Remove"),
      danger: true,
      choices: [
        { id: "decompose", label: t("Turn components that use it into outlines (otherwise they are removed)"), checked: true },
        { id: "unlink", label: t("Clear metrics keys that follow it, keeping their values"), checked: true },
      ],
    });
    if (!picked) return;
    try {
      const s = await backend.removeGlyphs(names, picked.decompose, picked.unlink);
      setFontSelection([]);
      onStructureChanged(s);
      setToast({ kind: "info", text: names.length === 1 ? t("Removed {name}", { name: names[0] }) : tn(names.length, "Removed {n} glyph", "Removed {n} glyphs") });
    } catch (e) {
      fail(e);
    }
  }, [font, onStructureChanged, fail]);

  /** Glyph › Update Metrics: re-applies every metrics key in the font. */
  const updateMetrics = useCallback(async () => {
    try {
      const r = await backend.updateMetrics();
      onStructureChanged(r.status);
      setToast(r.problems.length
        ? { kind: "danger", text: tn(r.problems.length, "Metrics updated; {n} key couldn't be applied: {problems}", "Metrics updated; {n} keys couldn't be applied: {problems}", { problems: r.problems.slice(0, 3).map((p) => translateMessage(p)).join("; ") }) }
        : { kind: "info", text: t("Metrics updated") });
    } catch (e) {
      fail(e);
    }
  }, [onStructureChanged, fail]);

  /** Glyph › Set Anchors: default anchors on the targeted glyphs, in every master. */
  const setAnchors = useCallback(async (names: string[]) => {
    if (!font || names.length === 0) return;
    try {
      const r = await backend.setDefaultAnchors(names);
      onStructureChanged(r.status);
      setToast({ kind: "info", text: r.updated ? tn(r.updated, "Set anchors on {n} glyph", "Set anchors on {n} glyphs") : t("These glyphs take no default anchors.") });
    } catch (e) {
      fail(e);
    }
  }, [font, onStructureChanged, fail]);

  const [composites, setComposites] = useState<{ initial: string } | null>(null);

  // ---------- Batch rename ----------
  const [renameOpen, setRenameOpen] = useState(false);
  const [featureLines, setFeatureLines] = useState<string[] | null>(null);

  /** Renames glyphs and updates every reference; warns about changed feature lines. */
  const applyRename = useCallback(async (renames: Record<string, string>) => {
    const r = await backend.renameGlyphs(renames);
    // Waited for, so a caller can open the glyph under its new name.
    await onStructureChanged(r.status);
    if (r.changedFeatureLines.length) setFeatureLines(r.changedFeatureLines);
    else setToast({ kind: "info", text: tn(Object.keys(renames).length, "Renamed {n} glyph", "Renamed {n} glyphs") });
  }, [onStructureChanged]);

  /** Unicode values typed in Font View. A value another glyph already uses is moved
   *  over only after asking. */
  const setUnicodes = useCallback(async (glyph: string, text: string) => {
    try {
      onStructureChanged(await backend.setGlyphUnicodes(glyph, text, false));
    } catch (e) {
      const raw = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
      if (!raw.includes("already belongs to")) { fail(e); throw e; }
      const msg = `${translateMessage(raw)} ${t("Move it to {glyph}?", { glyph })}`;
      const ok = await askUser({ title: t("Unicode"), message: msg, okLabel: t("Move") });
      if (!ok) throw e;
      await backend.setGlyphUnicodes(glyph, text, true).then(onStructureChanged, (e2) => { fail(e2); throw e2; });
    }
  }, [onStructureChanged, fail]);

  /** A single name edited in the list view goes through the same rename engine. */
  const renameOne = useCallback((glyph: string, name: string) => {
    applyRename({ [glyph]: name }).catch(fail);
  }, [applyRename, fail]);

  /** Glyph › Locked: a locked glyph refuses edits and is skipped by filters. */
  const toggleGlyphLocked = useCallback(async (names: string[]) => {
    if (!font || names.length === 0) return;
    const lock = !names.every((n) => font.glyphs.find((g) => g.name === n)?.locked);
    try {
      let s: DocStatus | null = null;
      for (const n of names) s = await backend.setGlyphLocked(n, lock);
      if (s) onStructureChanged(s);
      setToast({ kind: "info", text: lock ? tn(names.length, "Locked {n} glyph", "Locked {n} glyphs") : tn(names.length, "Unlocked {n} glyph", "Unlocked {n} glyphs") });
    } catch (e) {
      fail(e);
    }
  }, [font, onStructureChanged, fail]);

  /** Glyph › Create Composites: build glyphs from their parts (Aacute = A + acutecomb). */
  const createComposites = useCallback(async (names: string[], replace?: boolean) => {
    const r = await backend.createComposites(names, replace);
    setComposites(null);
    onStructureChanged(r.status);
    const skipped = r.skipped.length ? ` · ${tn(r.skipped.length, "{n} skipped (no recipe, missing parts or already drawn)", "{n} skipped (no recipe, missing parts or already drawn)")}` : "";
    setToast({ kind: "info", text: r.built.length ? `${tn(r.built.length, "Built {n} composite", "Built {n} composites")}${skipped}` : t("Nothing built: no recipes, missing parts, or the glyphs already have outlines.") });
  }, [onStructureChanged]);

  /** The new layout's Add glyphs screen stands in for Add Glyphs, Glyph Info and Create Composites (SMO-535). */
  const closeAddScreen = useCallback(() => {
    setAddGlyphSets(null);
    setComposites(null);
    setGlyphInfoOpen(false);
  }, []);
  const addFromScreen = async (request: AddGlyphsRequest) => {
    // Adding and building accents are one call, so one undo step that either happens or doesn't.
    const r = await backend.addGlyphs(request.add ? request.text : "", request.add ? request.sets : [], request.replace, request.without,
      { added: request.buildAdded, existing: request.buildExisting, replace: request.replace });
    closeAddScreen();
    onStructureChanged(r.status);
    const addedNote = r.added.length ? tn(r.added.length, "Added {n} glyph", "Added {n} glyphs") : "";
    const skippedNote = r.skipped.length ? tn(r.skipped.length, "{n} already in the font", "{n} already in the font") : "";
    const builtNote = r.built ? tn(r.built, "Built {n} composite", "Built {n} composites") : "";
    const parts = [addedNote, builtNote, skippedNote].filter(Boolean);
    setToast({ kind: "info", text: parts.join(" · ") || t("Nothing built: no recipes, missing parts, or the glyphs already have outlines.") });
  };

  // Font View hands these to its menus and palette; they aren't hook dependencies,
  // so they're plain functions (React Compiler can't keep a manual memo here).
  /** Font View › Batch: one edit over the whole selection, in a single undo step. */
  const runBatch = async (operation: string, allMasters = false) => {
    if (!font || fontSelection.length === 0) return;
    const names = fontSelection;
    try {
      if (operation === "set-anchors") {
        await setAnchors(names);
        return;
      }
      if (operation === "create-composite") {
        await createComposites(names);
        return;
      }
      if (operation === "update-metrics") {
        const r = await backend.updateMetricsFor(names);
        onStructureChanged(r.status);
        setToast(r.problems.length
          ? { kind: "danger", text: tn(r.problems.length, "Metrics updated; {n} key couldn't be applied: {problems}", "Metrics updated; {n} keys couldn't be applied: {problems}", { problems: r.problems.slice(0, 3).map((p) => translateMessage(p)).join("; ") }) }
          : { kind: "info", text: t("Metrics updated") });
        return;
      }
      const r = await backend.batchPathOperation(names, font.masterId, operation as BatchOperation, allMasters);
      onStructureChanged(r.status);
      setToast({ kind: "info", text: allMasters
        ? tn(names.length, "Applied to {n} glyph in every master", "Applied to {n} glyphs in every master")
        : tn(names.length, "Applied to {n} glyph", "Applied to {n} glyphs") });
    } catch (e) {
      fail(e);
    }
  };

  /** Font View palette (SMO-58): Transformations and Metrics over the selection. */
  const batchTransform = async (names: string[], affine: number[], origin: number, allMasters: boolean) => {
    if (!font) return;
    try {
      const r = await backend.batchTransform(names, font.masterId, affine, origin, allMasters);
      onStructureChanged(r.status);
      setToast({ kind: "info", text: tn(names.length, "Transformed {n} glyph", "Transformed {n} glyphs") });
    } catch (e) {
      fail(e);
    }
  };
  const batchMetrics = async (names: string[], metrics: MetricChanges, allMasters: boolean) => {
    if (!font) return;
    try {
      const r = await backend.batchSetMetrics(names, font.masterId, metrics, allMasters);
      onStructureChanged(r.status);
      setToast(r.skipped.length
        ? { kind: "info", text: tn(r.skipped.length, "Metrics set; {n} glyph has no outlines, so its sidebearings stay: {names}", "Metrics set; {n} glyphs have no outlines, so their sidebearings stay: {names}", { names: r.skipped.slice(0, 5).join(", ") }) }
        : { kind: "info", text: tn(names.length, "Metrics set on {n} glyph", "Metrics set on {n} glyphs") });
    } catch (e) {
      fail(e);
    }
  };

  const bumpVersions = (names: string[]) =>
    setVersions((v) => ({ ...v, ...Object.fromEntries(names.map((n) => [n, (v[n] ?? 0) + 1])) }));
  /** Glyph › Add Image…: one picture goes onto the glyph at hand, several by name. */
  const addImages = async () => {
    try {
      const paths = await pickImages();
      if (paths.length) await placeImages(paths, behindGlyph ?? (behindTargets.length === 1 ? behindTargets[0] : null));
    } catch (e) {
      fail(e);
    }
  };
  /** The glyphs a background action changes: in the editor, the open one, or the
   *  whole Font View selection when the open one is part of it. */
  const backgroundTargets = () => (activeGlyph && fontSelection.length > 1 && fontSelection.includes(activeGlyph) ? fontSelection : glyphTargets);
  // A menu may hand these a click event, so only a list is a choice of glyphs.
  const assignBackgrounds = async (given?: unknown) => {
    const names = Array.isArray(given) ? (given as string[]) : backgroundTargets();
    if (!font || !names.length) return;
    try {
      const path = await pickFontSource(() => pickMasterSource(t("Assign background from")));
      if (!path) return;
      const r = await backend.assignBackground(path, names, font.masterId);
      onStructureChanged(r.status);
      bumpVersions(names);
      const missed = names.length - r.count;
      const done = r.count ? tn(r.count, "Assigned {n} background", "Assigned {n} backgrounds") : t("The other font has no drawing for the chosen glyphs.");
      setToast({ kind: "info", text: r.count && missed ? `${done} · ${tn(missed, "{n} glyph got none", "{n} glyphs got none")}` : done });
    } catch (e) {
      fail(e);
    }
  };
  const clearBackgrounds = async (given?: unknown) => {
    const names = Array.isArray(given) ? (given as string[]) : backgroundTargets();
    if (!font || !names.length) return;
    try {
      const r = await backend.clearBackgrounds(names, font.masterId);
      onStructureChanged(r.status);
      bumpVersions(names);
      setToast({ kind: "info", text: tn(r.count, "Cleared {n} background", "Cleared {n} backgrounds") });
    } catch (e) {
      fail(e);
    }
  };
  /** Selection to / Add to / Swap with Background for every chosen glyph at once. */
  const editBackgrounds = async (edit: "toBackground" | "addToBackground" | "swap", given?: string[]) => {
    const names = given ?? backgroundTargets();
    if (!font || !names.length) return;
    try {
      const r = await backend.editBackgrounds(names, font.masterId, edit);
      onStructureChanged(r.status);
      bumpVersions(names);
      const done = !r.count
        ? (edit === "swap" ? t("The chosen glyphs have nothing to swap.") : t("The chosen glyphs have no outlines to move."))
        : edit === "swap"
          ? tn(r.count, "Swapped {n} glyph with its background", "Swapped {n} glyphs with their backgrounds")
          : tn(r.count, "Moved {n} outline to the background", "Moved {n} outlines to the background");
      const missed = names.length - r.count;
      setToast({ kind: "info", text: r.count && missed ? `${done} · ${tn(missed, "{n} glyph unchanged", "{n} glyphs unchanged")}` : done });
    } catch (e) {
      fail(e);
    }
  };
  const placeImages = async (paths: string[], target: string | null) => {
    if (!font) return;
    // With a glyph open, one picture goes onto it, on the layer being drawn; several
    // are matched to glyphs by file name.
    if (activeGlyph && paths.length === 1) {
      try {
        const layer = await backend.addLayerImage(activeGlyph, layerOf[activeGlyph] ?? font.masterId, paths[0]);
        onCommitted(layer.status);
        setVersions((v) => ({ ...v, [activeGlyph]: (v[activeGlyph] ?? 0) + 1 }));
        setToast({ kind: "info", text: t("Placed the image in {glyph}", { glyph: activeGlyph }) });
      } catch (e) {
        fail(e);
      }
      return;
    }
    const plan = imageDropPlan(paths, font.glyphs.map((g) => g.name), target);
    const unmatched = plan.unmatched.map((p) => t("{file}: no glyph has that name; drop a single image on a cell to choose one.", { file: fileName(p) }));
    await placeDrops(plan.drops, unmatched);
  };
  const placeDrops = async (drops: { glyph: string; file: string }[], unmatched: string[] = []) => {
    if (!font) return;
    try {
      const r = drops.length ? await backend.dropImagesOnGlyphs(font.masterId, drops) : null;
      if (r) {
        onStructureChanged(r.status);
        bumpVersions(r.placed);
      }
      const problems = [...(r?.problems.map((p) => translateMessage(p)) ?? []), ...unmatched];
      const placed = r?.placed.length ?? 0;
      setToast(problems.length
        ? { kind: placed ? "info" : "danger", text: `${placed ? tn(placed, "Placed {n} image", "Placed {n} images") + " · " : ""}${problems.slice(0, 3).join(" ")}${problems.length > 3 ? " …" : ""}` }
        : { kind: "info", text: placed === 1 ? t("Placed the image in {glyph}", { glyph: r!.placed[0] }) : tn(placed, "Placed {n} image", "Placed {n} images") });
    } catch (e) {
      fail(e);
    }
  };
  const importedDrawings = async (r: DrawingsResult) => {
    if (!font) return;
    setImportRequest(null);
    onStructureChanged(r.status);
    const notes = r.warnings.map((w) => translateMessage(w));
    if (r.changed.length) notes.unshift(tn(r.changed.length, "Imported outlines into {n} glyph.", "Imported outlines into {n} glyphs."));
    if (notes.length) setToast({ kind: "info", text: notes.join(" ") });
    bumpVersions(r.changed);
    await refreshAll(font.masterId);
  };
  // The drag listener is set up once; after each render it reads the current handler.
  useEffect(() => {
    imageDropRef.current = { enabled: !!font && (active === null || !!activeGlyph), place: placeImages };
  });

  // ---------- Copy & Paste Special ----------
  const [pasteOpen, setPasteOpen] = useState(false);

  /** The glyphs the copy actions act on, in font order. */
  const targetGlyphs = useMemo(() => {
    if (!font) return [];
    const names = new Set(glyphTargets);
    return font.glyphs.filter((g) => names.has(g.name));
  }, [font, glyphTargets]);

  const copyGlyphs = useCallback(async () => {
    if (targetGlyphs.length === 0) return;
    try {
      const n = await copyGlyphsToClipboard(targetGlyphs.map((g) => g.name));
      setToast({ kind: "info", text: tn(n, "Copied {n} glyph", "Copied {n} glyphs") });
    } catch (e) {
      fail(e);
    }
  }, [targetGlyphs, fail]);

  const copyNames = useCallback(async (format: NameFormat) => {
    if (targetGlyphs.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatGlyphNames(targetGlyphs, format));
      setToast({ kind: "info", text: tn(targetGlyphs.length, "Copied {n} name", "Copied {n} names") });
    } catch (e) {
      fail(e);
    }
  }, [targetGlyphs, fail]);

  const pasteSpecial = async (mode: PasteMode, glyphs: ClipGlyph[], bases: ClipGlyph[], parts?: PasteParts) => {
    const r = await backend.pasteSpecial(mode, glyphTargets, glyphs, bases, parts);
    setPasteOpen(false);
    onStructureChanged(r.status);
    setToast({ kind: "info", text: tn(glyphs.length, "Pasted {n} glyph", "Pasted {n} glyphs") });
  };

  /** The new layout shows Rename and Paste Special where the grid is; over a glyph tab they stay dialogs (SMO-535). */
  const closeOrganise = useCallback(() => setOrganise(null), []);
  const askOrganise = (tab: "rename" | "paste") => {
    if (newLayout && active === null) setOrganise((o) => ({ tab, seq: (o?.seq ?? 0) + 1 }));
    else if (tab === "rename") setRenameOpen(true);
    else setPasteOpen(true);
  };

  const updateGlyphInfo = (names: string[]) => {
    if (!font) return;
    backend.updateGlyphInfo(names).then(async (s) => { onStructureChanged(s); await refreshAll(font.masterId); }, fail);
  };

  /** Font View drag (or Font Info text): a new working glyph order, in one undo step. */
  const reorderGlyphs = useCallback(async (order: string[]) => {
    try {
      const info = await backend.setGlyphOrder(order);
      onStructureChanged(info.status);
    } catch (e) {
      fail(e);
    }
  }, [onStructureChanged, fail]);

  const undoRedo = useCallback(async (redo: boolean) => {
    if (!font || covered) return;
    try {
      const r = redo ? await backend.redo() : await backend.undo();
      if (!r) return;
      setStatus(r.status);
      if (r.kind === "font") return refreshAll(font.masterId);
      setFontStale(true);
      setDocVersion((v) => v + 1);
      const g = r.glyph;
      if (r.kind === "layer" && g) setVersions((v) => ({ ...v, [g]: (v[g] ?? 0) + 1 }));
      if (active === null) backend.fontView(font.masterId).then(show, fail);
    } catch (e) {
      fail(e);
    }
  }, [font, active, show, fail, refreshAll, covered]);

  // Undo history in use (SMO-83): the glyph's own in its Edit View tab, the font's elsewhere.
  const undoGlyph = font ? activeGlyph : null;
  useEffect(() => {
    if (!font) return;
    backend.setUndoContext(undoGlyph).then(setStatus, () => {});
  }, [font, undoGlyph]);

  const openInfo = useCallback(() => openTab("info"), [openTab]);
  // Font settings at one of its pages, from a workspace or from search.
  const [infoAsked, setInfoAsked] = useState(0);
  const [infoFind, setInfoFind] = useState("");
  const openInfoAt = (group: string, find = "") => { setInfoGroup(group); setInfoFind(find); setInfoAsked((n) => n + 1); openInfo(); };
  // The tab last drawn in, which Draw goes back to.
  const lastDrawn = useRef<string | null>(null);
  useEffect(() => { if (active !== null && activeGlyph) lastDrawn.current = active; }, [active, activeGlyph]);
  // The new layout's colours and narrow-window panels hang off this (SMO-533).
  useEffect(() => { document.documentElement.dataset.layout = newLayout ? "new" : ""; }, [newLayout]);
  // Beside the workspaces the tabs have less room: keep the one in front in sight.
  useEffect(() => { if (newLayout) document.querySelector(".doc-tabs .is-selected")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [newLayout, active]);
  const openTextWorkspace = () => {
    const text = tabs.find((id) => id.startsWith("text:") && !editingRef.current[id]);
    if (text) setActive(text); else newTextTab();
  };
  // Groups changed while spacing: the app's glyph list reads them again (SMO-536).
  const onRegrouped = (s: DocStatus) => {
    onCommitted(s);
    if (font) backend.fontView(font.masterId).then(show, fail);
  };
  const spaceModes = (mode: SpaceMode) => (newLayout ? <SpaceModes mode={mode} onChange={(to) => (to === "pairs" ? openKerning() : to === "groups" ? openTab("groups") : openTextWorkspace())} /> : undefined);
  // The new layout exports on a screen of its own; the old one in its dialog.
  const showExport = () => { if (newLayout) openTab("export"); else setExporting(true); };

  const openWorkspace = (to: Workspace) => {
    // Masters and Font are asked for again even when in front: that drops a typed filter.
    // Space from Preview goes back to Words: Preview has no switch of its own.
    if (to !== "masters" && to !== "font" && to === workspaceOf(active, !!tabGlyph, infoGroup, sideBySide) && !(to === "space" && active === "preview")) return;
    if (to === "glyphs") setActive(null);
    else if (to === "space") openTextWorkspace();
    else if (to === "draw" || (to === "masters" && (font?.masters.length ?? 0) > 1)) {
      // A font with one master has nothing to compare: its Masters page adds more.
      setSideBySide(to === "masters");
      const drawing = [lastDrawn.current, ...tabs].find((id) => id && tabs.includes(id) && editingRef.current[id]);
      // From the grid, a selected glyph wins over going back to the last one drawn.
      const picked = active === null ? fontSelection : [];
      const glyph = glyphToDraw(picked, font?.glyphs.map((g) => g.name) ?? []);
      if (drawing && !(glyph && picked.includes(glyph))) setActive(drawing); else if (glyph) openGlyph(glyph);
    } else {
      const fontPage = infoGroup === "masters" ? "general" : infoGroup;
      openInfoAt(to === "masters" ? "masters" : fontPage);
    }
  };

  const inGlyph = font !== null && activeGlyph !== null;

  // One handler per shortcut action id; the registry below decides when each fires.
  const run = shortcutCommands({
    showNewFont,
    open,
    importSource: showImport,
    save,
    saveAs,
    active,
    closeTabRemembered,
    closeFont,
    showExport,
    openInfo,
    undoRedo,
    newTextTab,
    openKerning,
    showAddGlyphs,
    removeGlyphs,
    glyphTargets,
    setAnchors,
    repeatFilter,
    toggleMetrics,
    toggleAnchors,
    toggleGuides,
    toggleBackground,
    toggleBoundingBox,
    toggleCompatibility,
    openMacro,
    togglePreview,
    openPreviewWindow,
    openSettings: () => openSettingsAt(),
    inGlyph,
    editBackgrounds,
  });
  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });

  /** The menu items that can be given shortcuts, as of the last render. */
  const menuActionsRef = useRef<MenuAction[]>([]);

  // Windows shortcuts (Ctrl, not Cmd), honouring any rebinding stored in settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        return openHandbook();
      }
      // Ctrl+Shift+Z is the familiar redo, alongside the listed Ctrl+Y.
      if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return undoRedo(true);
      }
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      for (const a of SHORTCUT_ACTIONS) {
        const s = parseShortcut(effectiveShortcut(a, settings.shortcuts));
        if (!s || !matchShortcut(e, s)) continue;
        // Text-tab shortcuts are handled by the text tab.
        if (a.scope === "text") continue;
        if (a.scope === "font" && !font) continue;
        // Some glyph actions also work on the glyphs picked in the overview.
        if (a.scope === "glyph" && !inGlyph && !(a.overview && active === null && glyphTargets.length && !inField)) continue;
        if (a.needsTargets && glyphTargets.length === 0) continue;
        if (a.allowInField === false && inField) continue;
        const fn = runRef.current[a.id];
        if (!fn) continue;
        e.preventDefault();
        fn();
        return;
      }
      // Shortcuts given to scripts; the app's own come first.
      if (font && !inField) {
        const script = scripts.find((x) => {
          const s = parseShortcut(settings.shortcuts[scriptActionId(x)] ?? "");
          return s && matchShortcut(e, s);
        });
        if (script) {
          e.preventDefault();
          runScriptPath(script.path, script.name);
          return;
        }
      }
      // Shortcuts given to menu items.
      if (!inField) {
        const item = menuActionsRef.current.find((x) => {
          const s = parseShortcut(settings.shortcuts[x.id] ?? "");
          return s && matchShortcut(e, s);
        });
        if (item?.run) {
          e.preventDefault();
          item.run();
          return;
        }
      }
      // Ctrl+1…9: the first to ninth master, unless a shortcut of your own took the key.
      if (font && !inField && e.ctrlKey && !e.shiftKey && !e.altKey && /^Digit[1-9]$/.test(e.code)) {
        const m = font.masters[Number(e.code.slice(5)) - 1];
        if (m) {
          e.preventDefault();
          if (m.id !== font.masterId) backend.fontView(m.id).then(show, fail);
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settings.shortcuts, font, active, inGlyph, glyphTargets, openHandbook, undoRedo, show, fail, scripts, runScriptPath]);

  /** The editor inspector's glyph properties (SMO-507). */
  const glyphSection = (name: string) => {
    const g = font?.glyphs.find((x) => x.name === name);
    if (!g) return null;
    return (
      <GlyphInspector key={g.name} glyph={g} onRename={(next) => { applyRename({ [g.name]: next }).then(() => openGlyph(next), fail); }} onSetUnicodes={(text) => setUnicodes(g.name, text)}
        onSetGroups={(left, right) => { backend.setGlyphGroups(g.name, left, right).then(onStructureChanged, fail); }}
        onSetExport={(on) => { backend.setGlyphExport([g.name], on).then(onStructureChanged, fail); }}
        onSetProperty={(names, property, value) => backend.setGlyphProperty(names, property, value).then(onStructureChanged, (e) => { fail(e); throw e; })} />
    );
  };

  const masterIcon = font?.masters.find((m) => m.id === font.masterId)?.icon;
  // Long names would crowd the tabs off the bar.
  const masterNames = font?.masters.map((m) => m.name) ?? [];
  const masterButtons = 3 >= masterNames.length && 30 >= masterNames.join("").length;
  const tabLabel = (id: string) => (editingGlyphs[id] ? editingGlyphs[id]! : id === "kerning" ? t("Kerning") : id === "groups" ? t("Groups") : id === "preview" ? t("Preview") : id === "export" ? t("Export") : id === "settings" ? t("Settings") : id === "files" ? t("Files") : id === "plugins" ? t("Plug-ins") : id === "scripts" ? t("Scripts") : id === "help" ? t("Help") : id === "info" ? t("Font settings")
    : textTitles[id] ? (textTitles[id].length > 18 ? `${textTitles[id].slice(0, 17)}…` : textTitles[id]) : t("Text {n}", { n: id.slice(5) }));
  const barTabs = newLayout ? stripTabs(tabs) : tabs;
  const glyphList = useMemo(() => (font ? font.glyphs.map((g) => ({ name: g.name, width: g.width, script: g.script })) : []), [font]);

  /** The shortcut shown in a menu, honouring any rebinding stored in settings. */
  const shortcutText = (id: string) => shortcutLabel(settings.shortcuts, id);
  const pluginFilters = plugins.filter((p) => p.type === "filter" && p.enabled);
  const reporterPlugins = plugins.filter((p) => p.type === "reporter" && p.enabled);
  const enabledOf = (type: string) => plugins.filter((p) => p.type === type && p.enabled);
  const generalPlugins = enabledOf("general");


  // ---------- Menu bar extras (S46, S47) ----------
  const fontViewCommand = (cmd: string) => window.dispatchEvent(new CustomEvent("kernest:fontview", { detail: cmd }));
  const selectCommand = (cmd: "select-all" | "deselect-all" | "invert-selection") =>
    inGlyph ? () => sendEditCommand(cmd) : font && active === null ? () => fontViewCommand(cmd) : undefined;
  const reopenClosedTab = () => {
    const id = closedTabs.current.pop();
    if (id) openTab(id);
  };
  const cycleTab = (dir: 1 | -1) => {
    if (!font) return;
    const order: (string | null)[] = [null, ...barTabs];
    const i = Math.max(0, order.indexOf(active));
    showTab(order[(i + dir + order.length) % order.length]);
  };
  const revertToSaved = async () => {
    if (!font?.path) return;
    if (status.dirty && !(await confirmDiscard())) return;
    await openPath(font.path, true);
  };
  const duplicateGlyphs = async (names: string[]) => {
    try {
      const r = await backend.duplicateGlyphs(names);
      onStructureChanged(r.status);
      setToast({ kind: "info", text: t("Duplicated as {names}", { names: r.added.join(", ") }) });
    } catch (e) {
      fail(e);
    }
  };
  const decomposeTargets = async () => {
    if (!font || !glyphTargets.length) return;
    try {
      const r = await backend.batchPathOperation(glyphTargets, font.masterId, "decompose");
      onStructureChanged(r.status);
    } catch (e) {
      fail(e);
    }
  };
  const autohintTargets = async () => {
    if (!font || !glyphTargets.length) return;
    try {
      const status = await backend.autohintTt(glyphTargets, font.masterId);
      onStructureChanged(status);
      await refreshAll(font.masterId);
    } catch (e) {
      fail(e);
    }
  };
  const exportAllPresets = async () => {
    try {
      const info = await backend.fontInfo();
      if (!info.exportPresets.length) return setToast({ kind: "info", text: t("Save an export preset in the Export dialog first.") });
      let files = 0;
      const problems: string[] = [];
      for (const p of info.exportPresets) {
        const r = await backend.exportPreset(p.name);
        files += r.files.length;
        problems.push(...r.problems.map((x) => `${p.name}: ${translateMessage(x)}`));
      }
      setToast(problems.length
        ? { kind: "danger", text: problems.slice(0, 2).join("; ") }
        : { kind: "info", text: tn(files, "Exported {n} font with every preset", "Exported {n} fonts with every preset") });
    } catch (e) {
      fail(e);
    }
  };
  const toggleFullScreen = async () => {
    if (!isTauri) return;
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  };
  // The new layout shows a page of its own (on the one last open); the old one, and a window
  // with no font, show the dialog.
  const pluginManagerProps = {
    plugins,
    scripts,
    repositories: settings.repositories ?? [],
    onChanged: () => { reloadPlugins(); reloadScripts(); },
    onSetEnabled: setPluginEnabled,
    onSetRepositories: async (list: string[]) => { setSettings(await backend.setRepositories(list)); },
    onOpenPluginsFolder: openPluginsFolder,
  };
  const openSettingsAt = (tab?: SettingsTab) => {
    if (newLayout && font) { if (tab) setSettingsTab(tab); openTab("settings"); }
    else { setSettingsTab(tab === "editor" ? "appearance" : tab); setSettingsOpen(true); }
  };
  // The settings pages search can open: the app's own, and the font's when one is open.
  const searchPlaces = (): SettingsPlace[] => [
    ...settingsTabs(newLayout && !!font).map(({ id, label }) => ({ path: t("Settings"), label, onSelect: () => openSettingsAt(id) })),
    // The new name, with the old one still findable.
    ...(font ? infoGroups(newLayout).map(({ id, label }) => ({ path: t("Font settings"), label, oldNames: newLayout ? formerNames(id) : [], onSelect: () => openInfoAt(id) })) : []),
    // The new layout's search also goes straight to a field, with the page filtered to it.
    ...(font && newLayout ? infoFields().flatMap(({ group, labels }) => {
      const page = infoGroups(true).find((g) => g.id === group)?.label ?? "";
      return labels.map((label) => ({ path: `${t("Font settings")} › ${page}`, label, onSelect: () => openInfoAt(group, label) }));
    }) : []),
  ];
  // Where search by meaning can send someone, beyond the menus (SMO-541).
  const showGlyphsAs = (mode: "board" | "guide") => { setActive(null); showFontView(mode); };
  const meaningPlaces = (): Record<string, Place | undefined> => ({
    appearance: { label: t("Appearance"), where: t("Settings"), onSelect: () => openSettingsAt("appearance") },
    ...(font ? {
      masters: { label: t("Add a Bold or Light master"), where: t("Masters"), onSelect: () => openInfoAt("masters") },
      board: { label: t("Change stems on many letters"), where: `${t("Glyphs")} › ${t("Board")}`, onSelect: () => showGlyphsAs("board") },
      guide: { label: t("Make letters from n, o and H"), where: `${t("Glyphs")} › ${t("Guide")}`, onSelect: () => showGlyphsAs("guide") },
      space: { label: t("Check letter spacing"), where: t("Space|workspace"), onSelect: () => openWorkspace("space") },
      groups: { label: t("Kerning groups"), where: `${t("Space|workspace")} › ${t("Groups")}`, onSelect: () => openTab("groups") },
      export: { label: t("Export the font"), where: t("Export"), onSelect: showExport },
      details: { label: t("Font name and credits"), where: t("Font settings"), onSelect: () => openInfoAt("general") },
    } : {}),
  });
  const tryLesson = (lesson: LessonId): (() => void) | undefined => {
    if (lesson === "kerning") return () => openWorkspace("space");
    if (lesson === "colour") return () => openInfoAt("colours");
    const name = lesson === "overshoot" ? "O" : "n";
    return font?.glyphs.some((g) => g.name === name) ? () => openGlyph(name) : undefined;
  };
  const checkUpdatesNow = async () => {
    try {
      const info = await backend.checkUpdates(true);
      setUpdateInfo(info);
      setManualUpdateCheck(true);
      setDismissedUpdate(null);
      setToast(info.error
        ? { kind: "danger", text: translateMessage(info.error) }
        : info.available
          ? { kind: "info", text: t("Kernest {version} is available.", { version: info.latestVersion ?? "" }) }
          : { kind: "info", text: t("Kernest {version} is up to date.", { version: info.currentVersion }) });
    } catch (e) {
      fail(e);
    }
  };
  menuKeys.current = { search: () => setMenuSearch(true), fullScreen: () => { toggleFullScreen().catch(fail); }, cycle: cycleTab };

  const menus = appMenus({
    showNewFont,
    openGlyphsFile,
    openGlyphsPackage,
    openUfo,
    recents,
    openAny,
    openSample,
    newProject,
    fail,
    openProject,
    importSource: showImport,
    font,
    importSvgFiles,
    importMetrics,
    exportMetrics,
    importOutlinePdfs,
    exportOutlinePdfs: font && glyphTargets.length ? exportOutlinePdfs : undefined,
    importFeatures,
    enabledOf,
    pluginFile,
    saveAsGlyphs,
    revertToSaved,
    closeFont,
    setExportingUfo,
    exportAllPresets,
    setToast,
    generateInstances,
    compareFont,
    setFamily,
    setPickMasters,
    openSettingsAt,
    openFiles: newLayout ? () => openTab("files") : undefined,
    openPlugins: newLayout && font ? () => openTab("plugins") : undefined,
    openHelp: newLayout && font ? () => openTab("help") : undefined,
    status,
    inGlyph,
    pasteSvg,
    glyphTargets,
    copyGlyphs,
    copyNames,
    setPasteOpen: () => askOrganise("paste"),
    selectCommand,
    toggleSelectionSync,
    keepSelectionSync,
    setActive: showTab,
    fontViewCommand,
    setRenameOpen: () => askOrganise("rename"),
    active,
    activeGlyph,
    clearBackgrounds,
    assignBackgrounds,
    editBackgrounds,
    setGlyphInfoOpen,
    onStructureChanged,
    refreshAll,
    showAddGlyphs,
    duplicateGlyphs,
    addImages,
    setComposites,
    decomposeTargets,
    autohintTargets,
    toggleGlyphLocked,
    updateMetrics,
    fontSelection,
    runBatch,
    filterGlyph,
    setFilterDialog,
    pluginFilters,
    setPluginFilter,
    lastFilter,
    closeTabRemembered,
    reopenClosedTab,
    cycleTab,
    toggleFullScreen,
    simple,
    toggleNodes,
    showNodes,
    showMetrics,
    showAnchors,
    showGuides,
    showBackground,
    toggleBackgroundNodes,
    showBackgroundNodes,
    toggleSnapToBackground,
    snapToBackground,
    toggleHints,
    showHints,
    toggleInfo,
    showInfo,
    toggleFillPreview,
    fillPreview,
    toggleImage,
    showImage,
    toggleAnnotations,
    showAnnotations,
    showBoundingBox,
    showCompatibility,
    toggleInflections,
    showInflections,
    toggleExtraNodes,
    showExtraNodes,
    toggleMarkCloud,
    showMarkCloud,
    toggleAllMasters,
    showAllMasters,
    toggleZones,
    showZones,
    toggleSidebar,
    showSidebar,
    showPreview,
    reporterPlugins,
    enabledReporters,
    toggleReporter,
    setTheme,
    theme,
    setLang,
    lang,
    openTextPreview,
    setPluginManager,
    lastScript,
    runLastScript,
    runScriptFile,
    reloadScripts,
    openScriptsFolder,
    scripts,
    settings,
    generalPlugins,
    runPluginCommand,
    setMenuSearch,
    openHandbook,
    changeOnboarding,
    navigateTour,
    checkUpdatesNow,
    setAbout,
    run,
  });
  const actions = menuActions(menus, new Set(scripts.map((x) => x.name)));
  useEffect(() => { menuActionsRef.current = actions; });

  const title = font ? `${font.path ? fileName(font.path.replace(/[\\/]+$/, "")) : font.familyName}${status.dirty ? ` • ${t("Edited")}` : ""} — Kernest` : "Kernest";

  const viewClasses = [
    settings.appearance.cellUnicode === false ? " hide-cell-unicode" : "",
    settings.appearance.lightEditor ? " light-editor" : "",
    settings.appearance.lightText ? " light-text" : "",
  ].join("");

  /** The Show switches of the new layout's View popover, as its design groups them. */
  const viewItems = (): ViewItem[] => {
    const item = (group: ViewItem["group"], id: string, label: string, on: boolean, toggle: () => void): ViewItem => ({ group, id, label, on, toggle });
    return [
      item("letter", "nodes", t("Points"), showNodes, toggleNodes),
      item("letter", "extraNodes", t("Extra points"), showExtraNodes, toggleExtraNodes),
      item("letter", "inflections", t("Curve bends"), showInflections, toggleInflections),
      item("letter", "fill", t("Filled in"), fillPreview, toggleFillPreview),
      item("letter", "boundingBox", t("Bounding box"), showBoundingBox, toggleBoundingBox),
      item("letter", "info", t("Info"), showInfo, toggleInfo),
      item("helpers", "metrics", t("Lines and heights"), showMetrics, toggleMetrics),
      item("helpers", "guides", t("Guides"), showGuides, toggleGuides),
      item("helpers", "anchors", t("Anchors"), showAnchors, toggleAnchors),
      item("helpers", "markCloud", t("Accents in place"), showMarkCloud, toggleMarkCloud),
      item("helpers", "annotations", t("Notes"), showAnnotations, toggleAnnotations),
      item("helpers", "zones", t("Alignment zones"), showZones, toggleZones),
      item("helpers", "hints", t("Hints"), showHints, toggleHints),
      item("behind", "background", t("Background"), showBackground, toggleBackground),
      item("behind", "backgroundNodes", t("Background points"), showBackgroundNodes, toggleBackgroundNodes),
      item("behind", "image", t("Picture"), showImage, toggleImage),
      item("behind", "allMasters", t("Other masters"), showAllMasters, toggleAllMasters),
      item("behind", "compatibility", t("Master mismatch"), showCompatibility, toggleCompatibility),
      item("other", "snapBackground", t("Snap to background"), snapToBackground, toggleSnapToBackground),
      item("other", "selectionSync", t("Same layer in all tabs"), keepSelectionSync, toggleSelectionSync),
      item("other", "sidebar", t("Side panels"), showSidebar, toggleSidebar),
      item("other", "preview", t("Preview strip"), showPreview, togglePreview),
    ];
  };

  /** What the Settings dialog and the new layout's Settings page both take. */
  const settingsProps = {
    settings: settings,
    theme: theme,
    language: lang,
    updateInfo: updateInfo,
    onAppearance: changeAppearance,
    onUser: changeUser,
    onToggleUpdates: toggleUpdates,
    onToggleBeta: async (beta: boolean) => { setSettings(await backend.setUpdateBeta(beta)); },
    onCheckUpdates: checkForUpdates,
    plugins: plugins,
    scripts: scripts,
    onSetPluginEnabled: setPluginEnabled,
    onSetShortcut: setShortcut,
    onResetShortcuts: resetShortcuts,
    menuActions: actions,
    onSetPythonPath: setPythonPath,
    onOpenPluginsFolder: openPluginsFolder,
    onReloadPlugins: reloadPlugins,
    onGlyphDataReloaded: () => { if (font) refreshAll(font.masterId).catch(fail); },
  };

  const createFont = async (setup: NewFontSetup) => {
    loadDocument(await backend.newFont(setup));
    setGlyphSets(null);
  };

  return (
    <div className={`app${viewClasses}`}>
      <TitleBar title={title} menus={withShortcuts(menus, settings.shortcuts)} onSearch={() => setMenuSearch(true)} />
      {updateInfo?.available && updateInfo.latestVersion !== dismissedUpdate && (settings.updates.enabled || manualUpdateCheck) && (
        <div className="update-notice" role="status">
          <svg className="update-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 9h-5v9H9v-9H4z" fill="currentColor" /></svg>
          <span className="update-text">
            <strong className="k-label">{t("Kernest {version} is available", { version: updateInfo.latestVersion ?? "" })}</strong>
            <span className="k-caption muted">
              {updateInfo.notes ? `${t("New:")} ${updateInfo.notes} · ` : ""}
              <button type="button" className="link-btn" onClick={() => openExternal(`${REPO_URL}/releases/latest`).catch(fail)}>{t("View release notes on GitHub")}</button>
            </span>
          </span>
          <button type="button" className="btn btn-secondary btn-sm" disabled={updating} onClick={() => setDismissedUpdate(updateInfo.latestVersion)}>{t("Later")}</button>
          {updateInfo.portable ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openExternal(`${REPO_URL}/releases/latest`).catch(fail)}>{t("Get the portable zip")}</button>
          ) : (
          <button type="button" className="btn btn-primary btn-sm" disabled={updating || !updateInfo.latestVersion}
            title={t("Downloads the setup program, checks it against the release's checksums, installs it and restarts Kernest")}
            onClick={async () => {
              if (!updateInfo.latestVersion || !(await confirmDiscard())) return;
              setUpdating(true);
              try {
                await backend.installUpdate(updateInfo.latestVersion);
              } catch (e) {
                fail(e);
                setUpdating(false);
              }
            }}>{updating ? t("Downloading…") : t("Download & install")}</button>
          )}
        </div>
      )}
      {welcoming && newLayout && <WelcomePage appearance={settings.appearance} theme={theme} language={lang} onAppearance={changeAppearance} onComplete={finishWelcome} />}
      {/* Kept, but hidden and out of the keyboard's reach, while the Welcome page is up. */}
      {glyphSets && !welcoming && newLayout && (
        <NewFontDialog page sets={glyphSets} onCancel={() => setGlyphSets(null)} onCreate={createFont} />
      )}
      {importRequest && !glyphSets && !welcoming && newLayout && (
        <ImportPage request={importRequest} font={font} glyph={comparing ? null : tabGlyph} plugins={plugins.filter((p) => p.imports)} drop={importDropRef}
          onCancel={() => setImportRequest(null)}
          onChooseFont={(folder) => { importSource(folder); }}
          onFontPath={(path) => { openAny(path); }}
          onMetrics={importMetrics}
          onFeatures={importFeatures}
          onPlugin={(p) => { setImportRequest(null); pluginFile(p, "import").catch(fail); }}
          onDrawings={(r) => { importedDrawings(r).catch(fail); }}
          onPictures={async (drops) => { await placeDrops(drops); setImportRequest(null); }}
        />
      )}
      <div className="app-body" hidden={covered}>
      {font ? (
        <>
          <div className={`commandbar${newLayout ? " has-workspaces" : ""}`}>
            <div className="doc-tabs" role="tablist" aria-label={t("Open tabs")}>
              {!newLayout && (
                <button role="tab" aria-selected={active === null} className={`doc-tab${active === null ? " is-selected" : ""}`} onClick={() => setActive(null)}>
                  <span className="k-label">{t("Glyphs")}</span>
                </button>
              )}
              {barTabs.map((id) => (
                <div key={id} role="tab" tabIndex={0} aria-selected={active === id} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { setMastersView("edit"); setActive(id); } }} onContextMenu={(e) => { e.preventDefault(); setTabMenu({ x: e.clientX, y: e.clientY, id }); }} className={`doc-tab${active === id ? " is-selected" : ""}${editingGlyphs[id] ? "" : " is-tool"}`} onClick={() => { setMastersView("edit"); setActive(id); }}>
                  <span className="k-label"><bdi>{active === id && editingGlyphs[id] ? t("{name} — editing", { name: editingGlyphs[id]! }) : tabLabel(id)}</bdi></span>
                  <button className="tab-close" aria-label={t("Close {name}", { name: tabLabel(id) })} onClick={(e) => { e.stopPropagation(); closeTabRemembered(id); }}>
                    <CloseIcon size={12} />
                  </button>
                </div>
              ))}
              <button className="icon-btn" title={t("New Text Tab (Ctrl+T)")} aria-label={t("New Text Tab")} onClick={newTextTab}><AddIcon size={14} /></button>
            </div>
            {newLayout && <WorkspaceBar current={workspaceOf(active, !!tabGlyph, infoGroup, sideBySide)} onOpen={openWorkspace} />}
            <div className="commandbar-end">
            <span className="spacer" />
            <PanelToggles />
            {settingsReady && settings.onboarding.welcomeDone && settings.onboarding.tourEnabled && (
              <GuidedTour onboarding={settings.onboarding} onChange={changeOnboarding} onNavigate={navigateTour} editing={!!activeGlyph} />
            )}
            {font.masters.length > 1 && (
              <div className="master-picker">
                {!masterButtons && <span className="k-caption muted">{t("Master")}</span>}
                {masterIcon && (
                  <svg className="master-icon" aria-hidden="true" viewBox={`0 ${-masterIcon.ascender} ${Math.max(masterIcon.width, 1)} ${Math.max(masterIcon.ascender - masterIcon.descender, 1)}`}>
                    <path d={masterIcon.svg} transform="scale(1,-1)" />
                  </svg>
                )}
                {/* A few short names are one click each; more, or long ones, stay in a list. */}
                {masterButtons ? (
                  <fieldset className="segmented" aria-label={t("Master")}>
                    {font.masters.map((m) => <button key={m.id} type="button" aria-pressed={m.id === font.masterId} className={`segment${m.id === font.masterId ? " is-selected" : ""}`} onClick={() => { backend.fontView(m.id).then(show, fail); }}>{m.name}</button>)}
                  </fieldset>
                ) : (
                  <select className="select" value={font.masterId} onChange={(e) => { backend.fontView(e.target.value).then(show, fail); }}>
                  {font.masters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                )}
              </div>
            )}
            {newLayout && <HistoryActions status={status} hasFile={!!font.path} undoShortcut={shortcutText("undo")} redoShortcut={shortcutText("redo")} onUndo={() => { undoRedo(false); }} onRedo={() => { undoRedo(true); }} />}
            {/* The new layout's button opens the one preview; the strip under Draw stays in View. */}
            {(activeGlyph || newLayout) && <button className="btn btn-secondary" aria-pressed={newLayout ? active === "preview" : showPreview} onClick={newLayout ? () => openTab("preview") : togglePreview} aria-label={newLayout ? t("Preview") : undefined}>
              {newLayout && <svg className="preview-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></svg>}
              <span className="preview-label">{t("Preview")}</span>
            </button>}
            {/* In the new layout, Space and Font stand in for these two. */}
            {!newLayout && <button className="btn btn-secondary" title={t("Text (Ctrl+T)")} onClick={openTextWorkspace}>{t("Text")}</button>}
            {!newLayout && <button className="btn btn-secondary" onClick={openInfo} title={t("Font settings (Ctrl+I)")}>{t("Font settings")}</button>}
            <button className="btn btn-primary" aria-current={newLayout && active === "export" ? "page" : undefined} onClick={showExport} title={t("Export fonts (Ctrl+E)")}>{t("Export")}</button>
            </div>
          </div>
          {active === null && <FontViewScreen center={newLayout && organise && font ? (
            <OrganiseView asked={organise} allNames={font.glyphs.map((g) => g.name)} selection={fontSelection} masterId={font.masterId}
              onClose={closeOrganise} onRename={applyRename}
              onReorder={async (order) => { onStructureChanged((await backend.setGlyphOrder(order)).status); }}
              onPaste={async (mode, targets, glyphs, bases, parts) => {
                onStructureChanged((await backend.pasteSpecial(mode, targets, glyphs, bases, parts)).status);
                setToast({ kind: "info", text: tn(glyphs.length, "Pasted {n} glyph", "Pasted {n} glyphs") });
              }} />
          ) : undefined} glyphActions={{
            copy: (names) => { copyGlyphsToClipboard(names).then((n) => setToast({ kind: "info", text: tn(n, "Copied {n} glyph", "Copied {n} glyphs") }), fail); },
            paste: () => {
              readGlyphClipboard().then(async (clip) => {
                if (!clip) return;
                onStructureChanged((await backend.pasteSpecial("add", [], clip.glyphs, clip.bases)).status);
                setToast({ kind: "info", text: tn(clip.glyphs.length, "Pasted {n} glyph", "Pasted {n} glyphs") });
              }).catch(fail);
            },
            pasteSpecial: () => askOrganise("paste"),
            duplicate: (names) => { duplicateGlyphs(names); },
            remove: (names) => { removeGlyphs(names); },
            toggleLocked: (names) => { toggleGlyphLocked(names); },
            assignBackground: assignBackgrounds,
            clearBackground: clearBackgrounds,
            editBackground: (names, edit) => { editBackgrounds(edit, names); },
            copyNames: (names, format) => {
              const glyphs = names.map((n) => font.glyphs.find((g) => g.name === n)).filter((g) => g !== undefined);
              navigator.clipboard.writeText(formatGlyphNames(glyphs, format)).then(() => setToast({ kind: "info", text: tn(glyphs.length, "Copied {n} name", "Copied {n} names") }), fail);
            },
            editTogether,
            typeWith: (names) => openTexts([lineOfGlyphs(names, new Map(font.glyphs.map((g) => [g.name, g.character])))]),
          }} effects={{ current: filterDialog, glyphs: fontSelection, onPick: setFilterDialog, onCancel: () => setFilterDialog(null), onApply: applyFilter,
            onRepeat: canRepeat ? repeatFilter : undefined, plugins: pluginFilters.map((f) => ({ name: f.name, open: () => setPluginFilter(f) })) }}
          key={font.familyName + font.path} font={font} onOpenGlyph={openGlyph} onSelectionChange={setFontSelection} onAddGlyphs={showAddGlyphs} onSetExport={(names, on) => backend.setGlyphExport(names, on).then(onStructureChanged, fail)} onSetFilters={(filters) => backend.setFilters(filters).then(onStructureChanged, fail)} onSetTags={(glyph, tags) => backend.setGlyphTags(glyph, tags).then(onStructureChanged, fail)} onSetNote={(glyph, note) => backend.setGlyphNote(glyph, note).then(onStructureChanged, fail)} onSetMetricsKey={(glyph, metric, key) => backend.setMetricsKey(glyph, font.masterId, metric, key).then((r) => onStructureChanged(r.status), fail)} onSetProductionName={(glyph, name) => backend.setProductionName(glyph, name).then(onStructureChanged, fail)} onSetDirection={(glyph, direction) => backend.setWritingDirection(glyph, direction).then(onStructureChanged, fail)} onSetColorLabel={(names, layer, label) => backend.setColorLabel(names, layer, label).then(onStructureChanged, (e) => { fail(e); throw e; })} onSetGlyphProperty={(names, property, value) => backend.setGlyphProperty(names, property, value).then(onStructureChanged, (e) => { fail(e); throw e; })} onSetVertical={(glyph, which, value) => backend.setVerticalMetric(glyph, font.masterId, which, value).then(onStructureChanged, fail)} onSetUnicodes={setUnicodes} onSetGroups={(glyph, left, right) => backend.setGlyphGroups(glyph, left, right).then(onStructureChanged, fail)} onRenameGlyphs={() => askOrganise("rename")} onSetTagsMany={(names, tags) => backend.setGlyphsTags(names, tags).then(onStructureChanged, fail)} onSetGroupsMany={(names, left, right) => backend.setGlyphsGroups(names, left, right).then(onStructureChanged, fail)} onUpdateGlyphInfo={updateGlyphInfo} onBatch={runBatch} onBatchTransform={batchTransform} onStems={onStructureChanged} onBatchMetrics={batchMetrics} imageDropTarget={imageDropTarget} showImage={showImage} onReorder={reorderGlyphs} onRenameGlyph={renameOne} onSetMetric={(glyph, metric, value) => backend.setMetric(glyph, font.masterId, metric, value).then((r) => onStructureChanged(r.status), fail)} onAddMissing={(language) => backend.addMissing(language).then((r) => onStructureChanged(r.status), fail)}
            onAddNamed={(name) => backend.addGlyphs(name, []).then((r) => { onStructureChanged(r.status); setToast({ kind: "info", text: r.added.length ? tn(r.added.length, "Added {n} glyph", "Added {n} glyphs") : t("{name} is already in the font", { name }) }); }, fail)} />}
          {comparing && mastersView === "map" && (
            <MastersMap version={docVersion} names={new Set(font.glyphs.map((g) => g.name))} glyph={tabGlyph!} onSwitch={setMastersView} onSettings={() => openInfoAt("masters")} onChanged={onStructureChanged} onError={fail} />
          )}
          {comparing && mastersView === "compare" && (
            <MastersCompare masters={font.masters} version={docVersion} onSwitch={setMastersView} onOpen={(name) => { setMastersView("edit"); openGlyph(name); }}
              onReport={(a, b, only) => { backend.compareMasters(a, b).then((r) => { setCompareOnly(only); setCompare(r); }, fail); }}
              onOtherFont={() => { setCompareOnly(undefined); compareFont().catch(fail); }} onChanged={onStructureChanged} onError={fail} />
          )}
          {tabs.map((id) => (
            <div key={id} className="tab-panel" hidden={active !== id || comparing}>
              {id === "info" ? (
                <FontInfoView version={docVersion} onScreen={active === id && !comparing} group={infoGroup} onGroup={setInfoGroup} asked={infoAsked} askedFind={infoFind} onFound={setInfoFind} onChanged={onStructureChanged} onError={fail} onGenerateInstances={generateInstances} onImportFeatures={importFeatures} glyphs={font.glyphs} />
              ) : id === "export" ? (
                <ExportScreen key={font.path ?? font.familyName} fontPath={font.path} version={docVersion} masterId={font.masterId} visible={active === id && !comparing} onChanged={onStructureChanged}
                  onExported={() => recordMilestone("exported")} onFontInfo={() => openTab("info")} onGlyph={openGlyph} onExportUfo={() => setExportingUfo(true)} onSaveGlyphs={() => { saveAsGlyphs(); }}
                  onUpdateSpacing={() => { updateMetrics(); }} onAddDesigner={() => openInfoAt("general", t("Designer"))} />
              ) : id === "plugins" ? (
                // Drawn only while in front: the catalogue is read only while the page is open.
                active === id && !comparing && <PluginManagerDialog {...pluginManagerProps} onClose={() => closeTabRemembered(id)}
                  page={{ view: extrasView, onView: setExtrasView, onScripts: () => openTab("scripts"), onInstallFile: () => { pickPluginPackage().then((path) => path ? installDropped(path).then((handled) => { if (!handled) fail(t("That isn't a plug-in package.")); }) : undefined).catch(fail); } }} />
              ) : id === "help" ? (
                <HelpPage visible={active === id && !comparing} onboarding={settings.onboarding}
                  onStartAgain={() => changeOnboarding({ ...settings.onboarding, completed: [], tourStep: 0, tourEnabled: true })} onShow={navigateTour}
                  updates={settings.updates} info={updateInfo} onToggle={toggleUpdates} onBeta={settingsProps.onToggleBeta} onCheck={checkUpdatesNow}
                  onHandbook={(anchor) => { openExternal(anchor ? `${HANDBOOK_URL}#${anchor}` : HANDBOOK_URL).catch(fail); }}
                  onShortcuts={() => openSettingsAt("shortcuts")} onWhatsNew={() => { openExternal(`${REPO_URL}/releases/latest`).catch(fail); }}
                  onReport={() => { openExternal(`${REPO_URL}/issues/new`).catch(fail); }} onAbout={() => setAbout(true)} onTry={tryLesson} />
              ) : id === "scripts" ? (
                <ScriptsPage visible={active === id && !comparing} scripts={scripts} shortcuts={settings.shortcuts} output={scriptOutput} running={scriptRunning} error={scriptError} changed={scriptChanged}
                  allGlyphs={font.glyphs.map((g) => g.name)} selected={beforeScripts.current.glyphs} onRun={runFromPage} onStop={cancelScriptRun} onReload={reloadScripts} onOpenFolder={openScriptsFolder}
                  onShortcuts={() => openSettingsAt("shortcuts")} onPythonSettings={() => openSettingsAt("python")} onPlugins={(view) => { setExtrasView(view); openTab("plugins"); }} />
              ) : id === "files" ? (
                <FilesPage visible={active === id && !comparing} font={font} dirty={status.dirty} user={settings.user ?? DEFAULT_USER} onUser={changeUser}
                  onSaveAs={() => { saveAs(); }} onSaved={(path) => setToast({ kind: "info", text: t("Saved a copy: {path}", { path }) })}
                  confirm={(title, message, okLabel) => askUser({ title, message, okLabel, danger: true })}
                  onLook={compareFont} onRestored={restoreBackup}
                  onOpenFolder={(which) => { backend.openKernestFolder(which).catch(fail); }}
                  onNewProject={() => { newProject().catch(fail); }}
                  onOpenProject={(path) => { (path ? openProjectAt(path) : openProject()).catch(fail); }}
                  onExportProject={exportProject} onCompare={() => { compareFont(); }} />
              ) : id === "settings" ? (
                // Drawn only while in front, so a shortcut being recorded never takes keys elsewhere.
                active === id && !comparing && <SettingsDialog {...settingsProps} initialTab={settingsTab} onClose={() => closeTabRemembered(id)}
                  page={{ onTab: setSettingsTab, onboarding: settings.onboarding, onOnboarding: changeOnboarding }} />
              ) : id === "preview" ? (
                <PreviewScreen visible={active === id} onStyleShown={() => recordMilestone("instance")} source={previewSource} masterId={font.masterId} version={docVersion} glyph={lastGlyph} paragraph={paragraphAsked} onOpenGlyph={openGlyph}
                  onOpenWindow={isTauri ? openPreviewWindow : undefined} />
              ) : id === "groups" ? (
                <GroupsView onScreen={active === id && !comparing} modes={spaceModes("groups")} masterId={font.masterId} version={docVersion} onChanged={onRegrouped} onError={fail} />
              ) : id === "kerning" ? (
                <KerningView onScreen={active === id && !comparing} previewText={textTitles[[...tabs].reverse().find((tab) => tab.startsWith("text:")) ?? ""] ?? ""} modes={spaceModes("pairs")} masterId={font.masterId} masterName={font.masters.find((m) => m.id === font.masterId)?.name ?? ""} version={docVersion} onChanged={s => { onCommitted(s); recordMilestone("kerned"); }} onError={fail} fontSelection={fontSelection} onOpenText={newTextTab} focus={kerningFocus} />
              ) : (
                <LineTab active={active === id && !comparing && !covered} startEditing={openedFor.current[id] !== undefined} onEditing={(name) => setEditing(id, name)}
                  text={(line) => (
                    <TextView onRegrouped={onRegrouped} onOpenPairs={openKerning} onHelp={() => openSettingsAt("shortcuts")} modes={spaceModes("words")} masterId={font.masterId} version={docVersion} active={line.active} editing={line.editing} onEdit={line.onEdit} onPlaced={line.onPlaced} startText={openedText.current[id] ?? (openedFor.current[id] === undefined ? undefined : glyphText(openedFor.current[id]))} glyphs={font.glyphs} onChanged={onCommitted} onError={fail} onOpenGlyph={openGlyph} onOpenKerning={openKerningPair} shortcuts={settings.shortcuts} textWidth={settings.appearance.textWidth} autoDirection={settings.appearance.autoDirection} onMilestone={recordMilestone} onTitle={textTitleSetter(id)} />
                  )}
                  editor={(line) => {
                    const glyph = line.placed.name;
                    return (
                      <EditView sideBySide={newLayout && sideBySide ? { onView: setMastersView, onSettings: () => openInfoAt("masters"), onStyleSaved: (name, already) => { if (!already) { setDocVersion((v) => v + 1); refreshStatusAfterSave().catch(fail); } setToast({ kind: "info", text: already ? t("Already a style: {name}", { name }) : t("Style saved: {name}", { name }) }); } } : undefined} masterCount={font.masters.length} glyph={glyph} masterId={layerOf[glyph] ?? font.masterId} masterKey={font.masterId} onPickLayer={(key) => setLayerOf((m) => ({ ...m, [glyph]: key === font.masterId ? undefined : key }))} version={versions[glyph] ?? 0} active={active === id && !comparing && !covered} around={line.placed.around} startView={line.startView} startTool={line.startTool} onView={line.onView} onPickAround={line.onPick} onTextMode={line.onTextMode} glyphs={glyphList} onCommitted={onCommitted} onStructureChanged={onStructureChanged} onError={fail} onWarning={(text) => setToast({ kind: "info", text })} showMetrics={showMetrics} showAnchors={showAnchors} showNodes={showNodes} showGuides={showGuides} showBackground={showBackground} showImage={showImage} showAnnotations={showAnnotations} showBoundingBox={showBoundingBox} showCompatibility={showCompatibility} showInflections={showInflections} showExtraNodes={showExtraNodes} showMarkCloud={showMarkCloud} showAllMasters={showAllMasters} keepSelectionSync={keepSelectionSync} showZones={showZones} showSidebar={showSidebar} showHints={showHints} showInfo={showInfo} fillPreview={fillPreview} showBackgroundNodes={showBackgroundNodes} snapToBackground={snapToBackground} onAssignBackground={assignBackgrounds} onClearBackgrounds={clearBackgrounds} onToggleSidebar={toggleSidebar} onToggleView={(v) => ({ nodes: toggleNodes, metrics: toggleMetrics, anchors: toggleAnchors, guides: toggleGuides, background: toggleBackground, zones: toggleZones, backgroundNodes: toggleBackgroundNodes, snapBackground: toggleSnapToBackground })[v]()} handleSize={settings.appearance.handleSize} snapDistance={settings.appearance.snapDistance ?? 6} onDrawn={() => recordMilestone("drawn")} reporters={enabledReporters} palettes={palettePlugins} pluginTools={pluginToolNames} onPluginRun={runPluginOnGlyph}
                        onAligned={(text) => setToast({ kind: "info", text, action: { label: t("Undo"), run: () => { undoRedo(false); } } })}
                        glyphSection={glyphSection(glyph)}
                        showPreview={showPreview} onTogglePreview={togglePreview} previewText={previewTexts[glyph]} onPreviewText={(text) => setPreviewTexts((m) => ({ ...m, [glyph]: text }))}
                        onOpenPreviewWindow={isTauri ? openPreviewWindow : undefined} onOpenGlyph={openGlyph} onHelp={() => openSettingsAt("shortcuts")}
                        onFilter={setFilterDialog} onImportSvg={importSvgFiles} viewItems={viewItems()}
                        effects={{ current: filterDialog, glyphs: fontSelection, onPick: setFilterDialog, onCancel: () => setFilterDialog(null), onApply: applyFilter,
                          onRepeat: canRepeat ? repeatFilter : undefined, plugins: pluginFilters.map((f) => ({ name: f.name, open: () => setPluginFilter(f) })) }} />
                    );
                  }} />
              )}
            </div>
          ))}
        </>
      ) : newLayout ? (
        <HomePage
          recents={recents}
          onNew={showNewFont}
          onOpen={open}
          onOpenGlyphs={openGlyphsFile}
          onOpenPackage={openGlyphsPackage}
          onOpenUfo={openUfo}
          onOpenProject={() => { openProject().catch(fail); }}
          onOpenRecent={openAny}
          onContinue={(path, glyph) => { openAny(path).then((view) => { if (glyph && view && view.glyphs.some((g) => g.name === glyph)) openGlyph(glyph); }, fail); }}
          onForgetRecent={(p) => setRecents(forgetRecent(p))}
          onSample={openSample}
          onTour={() => { changeOnboarding({ ...settings.onboarding, tourEnabled: true, tourStep: 0 }).then(openSample, fail); }}
          onImport={() => { showImport(); }}
          updateInfo={settings.updates.enabled || manualUpdateCheck ? updateInfo : null}
          onHandbook={(section) => { openExternal(section ? `${HANDBOOK_URL}#${section}` : HANDBOOK_URL).catch(fail); }}
          onShortcuts={() => openSettingsAt("shortcuts")}
          onWhatsNew={() => { openExternal(`${REPO_URL}/releases/latest`).catch(fail); }}
          onSettings={() => openSettingsAt()}
          onPlugins={() => openSettingsAt("plugins")}
        />
      ) : (
        <StartWindow
          recents={recents}
          onNew={showNewFont}
          onOpen={open}
          onOpenGlyphs={openGlyphsFile}
          onOpenPackage={openGlyphsPackage}
          onOpenUfo={openUfo}
          onOpenRecent={openAny}
          onForgetRecent={(p) => setRecents(forgetRecent(p))}
          onSample={openSample}
          onImport={() => importSource(false)}
          updateInfo={settings.updates.enabled || manualUpdateCheck ? updateInfo : null}
          onHandbook={(section) => { openExternal(section ? `${HANDBOOK_URL}#${section}` : HANDBOOK_URL).catch(fail); }}
          onShortcuts={() => openSettingsAt("shortcuts")}
          onWhatsNew={() => { openExternal(`${REPO_URL}/releases/latest`).catch(fail); }}
        />
      )}
      </div>
      {about && <AboutDialog onClose={() => setAbout(false)} />}
      {family && <FamilyDialog report={family} onClose={() => setFamily(null)} />}
      {savePrompt && (
        <div className="scrim" role="presentation">
          <div className="dialog save-prompt" role="alertdialog" aria-modal="true" aria-labelledby="save-prompt-title" aria-describedby="save-prompt-text"
            onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); savePrompt.resolve("cancel"); } }}>
            <div className="save-prompt-body">
              <span className="save-prompt-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></svg>
              </span>
              <div>
                <h2 id="save-prompt-title" className="k-subtitle">{t("Save changes to “{name}”?", { name: savePrompt.name })}</h2>
                <p id="save-prompt-text" className="k-body muted">{t("Your changes will be lost if you don't save them.")}</p>
              </div>
            </div>
            <footer className="dialog-footer">
              <button type="button" className="btn btn-secondary" onClick={() => savePrompt.resolve("discard")}>{t("Don't Save")}</button>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary" onClick={() => savePrompt.resolve("cancel")}>{t("Cancel")}</button>
              <button type="button" className="btn btn-primary" autoFocus onClick={() => savePrompt.resolve("save")}>{t("Save")}</button>
            </footer>
          </div>
        </div>
      )}
      {dropping && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-card k-subtitle">{t("Drop to open a .kernest or .glyphs font, or import .ufo or .designspace")}</div>
        </div>
      )}
      {importNotes && <ImportNotesDialog {...importNotes} onClose={() => setImportNotes(null)} />}
      {saveAsPrompt && font && (
        <SaveAsDialog
          defaultName={font.path ? fileName(font.path.replace(/[\\/]+$/, "")).replace(/\.(kernest|glyphs|glyphspackage|ufo)$/i, "") : font.familyName}
          glyphsVersion={saveAsPrompt.glyphsVersion}
          master={{ id: font.masterId, name: font.masters.find((m) => m.id === font.masterId)?.name ?? "" }}
          masterCount={font.masters.length}
          saveShortcut={shortcutText("save") ?? ""}
          onCancel={() => { setSaveAsPrompt(null); saveAsPrompt.resolve(false); }}
          onSave={submitSaveAs}
        />
      )}
      {exporting && font && <ExportDialog fontPath={font.path} version={docVersion} onChanged={onStructureChanged} onClose={() => setExporting(false)} onExported={() => recordMilestone("exported")} onFontInfo={() => { setExporting(false); openTab("info"); }} onGlyph={name => { setExporting(false); openGlyph(name); }} />}
      {exportingUfo && font && <UfoExportDialog fontPath={font.path} onClose={() => setExportingUfo(false)} />}
      {filterDialog && font && filterGlyph && !effectsInPanel && (
        <FilterDialog
          name={filterDialog}
          glyph={filterGlyph}
          masterId={layerOf[filterGlyph] ?? font.masterId}
          selection={active === null ? fontSelection : []}
          onCancel={() => setFilterDialog(null)}
          onApply={applyFilter}
        />
      )}
      {svgDialog && font && (
        <SvgImportDialog
          mode={svgDialog.mode}
          files={svgDialog.files}
          glyph={svgDialog.glyph}
          onCancel={() => setSvgDialog(null)}
          onApply={applySvg}
        />
      )}
      {metricsDialog && font && (
        <MetricsImportDialog
          path={metricsDialog.path}
          info={metricsDialog.info}
          selected={behindTargets.length}
          onCancel={() => setMetricsDialog(null)}
          onApply={applyMetrics}
        />
      )}
      {featureDialog && font && (
        <FeatureImportDialog
          path={featureDialog.path}
          preview={featureDialog.preview}
          onCancel={() => setFeatureDialog(null)}
          onApply={applyFeatureImport}
        />
      )}
      {welcoming && !newLayout && <WelcomeDialog onComplete={finishWelcome} />}
      {glyphSets && !newLayout && (
        <NewFontDialog sets={glyphSets} onCancel={() => setGlyphSets(null)} onCreate={createFont} />
      )}
      {newLayout && (addGlyphSets || composites || glyphInfoOpen) && (
        <AddGlyphsScreen
          key={glyphInfoOpen ? "info" : composites ? "composites" : "add"}
          tab={glyphInfoOpen ? "character" : "set"}
          text={composites?.initial}
          onCancel={closeAddScreen}
          onAdd={addFromScreen}
        />
      )}
      {!newLayout && addGlyphSets && (
        <AddGlyphsDialog
          sets={addGlyphSets}
          onCancel={() => setAddGlyphSets(null)}
          onAdd={async (text, sets, recipes) => {
            let r = await backend.addGlyphs(text, sets);
            if (r.kept?.length && (await askUser({ title: t("Replace glyphs"), message: t("These glyphs already have something in them: {names}. Replace them with the recipe?", { names: r.kept.join(", ") }), okLabel: t("Replace"), cancelLabel: t("Keep Existing"), danger: true }))) {
              const again = await backend.addGlyphs(text, sets, true);
              r = { ...again, added: [...r.added, ...again.added] };
            }
            let built = 0;
            let s = r.status;
            if (recipes && r.added.length) {
              const c = await backend.createComposites(r.added);
              built = c.built.length;
              s = c.status;
            }
            setAddGlyphSets(null);
            onStructureChanged(s);
            const skipped = r.skipped.length ? ` · ${tn(r.skipped.length, "{n} already in the font", "{n} already in the font")}` : "";
            const compositesNote = built ? ` · ${tn(built, "built {n} composite", "built {n} composites")}` : "";
            setToast({ kind: "info", text: r.added.length ? `${tn(r.added.length, "Added {n} glyph", "Added {n} glyphs")}${skipped}${compositesNote}` : tn(r.skipped.length, "Nothing added: all {n} already in the font", "Nothing added: all {n} already in the font") });
          }}
        />
      )}
      {!newLayout && composites && (
        <CompositesDialog initial={composites.initial} onCancel={() => setComposites(null)} onCreate={createComposites} />
      )}
      {renameOpen && font && (
        <RenameDialog
          allNames={font.glyphs.map((g) => g.name)}
          selection={fontSelection}
          onCancel={() => setRenameOpen(false)}
          onRename={applyRename}
        />
      )}
      {pasteOpen && font && (
        <PasteSpecialDialog targets={glyphTargets} masterId={font?.masterId ?? ""} onCancel={() => setPasteOpen(false)} onPaste={pasteSpecial} />
      )}
      {featureLines && <FeatureLinesDialog lines={featureLines} onClose={() => setFeatureLines(null)} />}
      {scriptDialog && (
        <ScriptDialog
          mode={scriptDialog.mode}
          name={scriptDialog.name}
          output={scriptOutput}
          running={scriptRunning}
          error={scriptError}
          canRun={font !== null}
          onRun={(code) => doRun({ code })}
          onCancelRun={cancelScriptRun}
          onClose={() => setScriptDialog(null)}
          scripts={scripts}
          shortcuts={settings.shortcuts}
          onShortcuts={() => { setScriptDialog(null); openSettingsAt("shortcuts"); }}
        />
      )}
      {pluginManager && (
        <PluginManagerDialog {...pluginManagerProps} onClose={() => setPluginManager(false)} />
      )}
      {pluginFilter && font && (
        <PluginFilterDialog
          plugin={pluginFilter}
          selection={active === null ? fontSelection : []}
          onCancel={() => setPluginFilter(null)}
          onApply={applyPluginFilter}
        />
      )}
      {menuSearch && !newLayout && <MenuSearch menus={withShortcuts(menus, settings.shortcuts)} onClose={() => setMenuSearch(false)} />}
      {menuSearch && newLayout && <SearchPalette menus={withShortcuts(menus, settings.shortcuts)} glyphs={font?.glyphs ?? []} settings={searchPlaces()}
        places={meaningPlaces()} onNeedsLetter={font && !inGlyph ? () => openWorkspace("draw") : undefined}
        onGlyph={openGlyph} onHandbook={(anchor) => { openExternal(`${HANDBOOK_URL}#${anchor}`).catch(fail); }} onClose={() => setMenuSearch(false)} />}
      {tabMenu && <ContextMenu x={tabMenu.x} y={tabMenu.y} label={t("Tab")} onClose={closeTabMenu} items={[
        { label: t("Close Tab"), shortcut: shortcutText("close"), onSelect: () => closeTabRemembered(tabMenu.id) },
        { label: t("Close Other Tabs"), onSelect: barTabs.length > 1 ? () => { for (const other of barTabs) if (other !== tabMenu.id) closeTabRemembered(other); setActive(tabMenu.id); } : undefined },
        ...(editingGlyphs[tabMenu.id] ? [{ label: t("Open in Window"), separatorBefore: true, onSelect: isTauri ? () => { setActive(tabMenu.id); backend.openGlyphWindow(editingGlyphs[tabMenu.id]!).catch(fail); } : undefined }] : []),
        { label: t("Preview Window"), separatorBefore: true, shortcut: shortcutText("preview-window"), onSelect: isTauri ? () => { setActive(tabMenu.id); openPreviewWindow(); } : undefined },
      ]} />}
      <ConfirmHost />
      <FontSourceHost />
      <Tooltips />
      {settingsOpen && (
        <SettingsDialog {...settingsProps} initialTab={settingsTab} onClose={() => { setSettingsOpen(false); setSettingsTab(undefined); }} />
      )}
      {compare && (
        <CompareDialog report={compare} only={compareOnly} currentFamily={font?.familyName ?? ""} onClose={() => { setCompare(null); setCompareOnly(undefined); }} onOpenGlyph={openGlyph} onUse={useCompared} />
      )}
      {!newLayout && glyphInfoOpen && <GlyphInfoDialog onClose={() => setGlyphInfoOpen(false)} onAdd={(c) => backend.addGlyphs(c, []).then((r) => onStructureChanged(r.status), fail)} />}
      {projectView && <ProjectDialog view={projectView} onChange={setProjectView} onClose={() => { closeProject().catch(fail); }} />}
      {pickMasters && font && (
        <CompareMastersDialog masters={font.masters} onCompare={(a, b) => { compareMasters(a, b).catch(() => {}); }} onClose={() => setPickMasters(false)} />
      )}
      {toast && (
        <div className={`toast toast-${toast.kind} k-label`} role="status" onClick={() => setToast(null)}>
          {toast.text}
          {toast.action && (
            <button type="button" className="btn btn-secondary btn-sm toast-action" onClick={(e) => { e.stopPropagation(); toast.action?.run(); setToast(null); }}>{toast.action.label}</button>
          )}
        </div>
      )}
    </div>
  );
}
