// The app's commands in one list: what each does, its label, its shortcut and
// where it sits in the menus. Menus, menu search and keyboard shortcuts read it.
import { setSimpleMode } from "./lib/mode";
import { sendSampleCommand } from "./lib/sampleCommands";
import { backend, isTauri, type Onboarding, type FamilyReport, type DocStatus, type FilterName, type FilterParams, type FontView, type PluginInfo, type PluginParams, type ScriptEntry, type Settings, type UndoStep } from "./lib/backend";
import { REPO_URL, openExternal, type RecentFont } from "./lib/desktop";
import { type Menu, type MenuItem } from "./components/TitleBar";
import { SHORTCUT_ACTIONS, effectiveShortcut, scriptActionId } from "./lib/shortcuts";
import { type ThemePref } from "./lib/theme";
import { sendEditCommand } from "./components/EditView";
import { LANGUAGES, t, tn, type Lang } from "./lib/i18n";
import { NAME_FORMATS, type NameFormat } from "./lib/glyphNames";
import type { Tab } from "./components/SettingsDialog";

/** The shortcut shown for a command, honouring any rebinding stored in settings. */
export function shortcutLabel(shortcuts: Record<string, string>, id: string): string | undefined {
  const a = SHORTCUT_ACTIONS.find((x) => x.id === id);
  return a ? effectiveShortcut(a, shortcuts) : undefined;
}

/** "Undo Edit Outlines in “a”", "Undo Change Metrics in 5 glyphs", or plain "Undo". */
export function undoLabel(redo: boolean, step: UndoStep | null | undefined): string {
  if (!step) return redo ? t("Redo") : t("Undo");
  const action = t(step.action);
  if (step.glyph) return redo ? t("Redo {action} in “{name}”", { action, name: step.glyph }) : t("Undo {action} in “{name}”", { action, name: step.glyph });
  if (step.glyphs > 1) return redo ? tn(step.glyphs, "Redo {action} in {n} glyph", "Redo {action} in {n} glyphs", { action }) : tn(step.glyphs, "Undo {action} in {n} glyph", "Undo {action} in {n} glyphs", { action });
  return redo ? t("Redo {action}", { action }) : t("Undo {action}", { action });
}

/** Asks the app to run a script; the menu is built while rendering, so it can't run one itself. */
const requestScript = (e: ScriptEntry) => window.dispatchEvent(new CustomEvent("kernest:script", { detail: e }));

/** Builds the Script menu's folder submenus from the discovered scripts. */
function buildScriptMenu(scripts: ScriptEntry[], shortcuts: Record<string, string>, run: (e: ScriptEntry) => void): MenuItem[] {
  const root: MenuItem[] = [];
  const folders = new Map<string, MenuItem>();
  const ensureFolder = (path: string): MenuItem[] => {
    if (!path) return root;
    const existing = folders.get(path);
    if (existing) return existing.submenu!;
    const parts = path.split("/");
    const parent = ensureFolder(parts.slice(0, -1).join("/"));
    const item: MenuItem = { label: parts[parts.length - 1], submenu: [] };
    parent.push(item);
    folders.set(path, item);
    return item.submenu!;
  };
  for (const s of scripts) ensureFolder(s.folder).push({ label: s.name, shortcut: shortcuts[scriptActionId(s)], tooltip: s.doc ?? undefined, onSelect: () => run(s) });
  if (root.length) root[0].separatorBefore = true;
  return root;
}

export interface CommandContext {
  showNewFont: () => Promise<void>;
  open: () => Promise<void>;
  importSource: (folder?: boolean | undefined) => Promise<void>;
  save: () => Promise<boolean>;
  saveAs: () => Promise<boolean>;
  active: string | null;
  closeTabRemembered: (id: string) => void;
  closeFont: () => Promise<void>;
  showExport: () => void;
  openInfo: () => void;
  undoRedo: (redo: boolean) => Promise<void>;
  newTextTab: () => void;
  openKerning: () => void;
  showAddGlyphs: () => void;
  removeGlyphs: (names: string[]) => Promise<void>;
  glyphTargets: string[];
  setAnchors: (names: string[]) => Promise<void>;
  repeatFilter: () => void;
  toggleMetrics: () => void;
  toggleAnchors: () => void;
  toggleGuides: () => void;
  toggleBackground: () => void;
  toggleBoundingBox: () => void;
  toggleCompatibility: () => void;
  openMacro: () => void;
  togglePreview: () => void;
  openPreviewWindow: () => void;
  openSettings: () => void;
  inGlyph: boolean;
  editBackgrounds: (edit: "toBackground" | "addToBackground" | "swap") => void;
}

/** What each command with a shortcut id does. */
export function shortcutCommands({
  showNewFont,
  open,
  importSource,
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
  openSettings,
  inGlyph,
  editBackgrounds,
}: CommandContext): Record<string, () => void> {
  return {
    "new-font": showNewFont,
    "open": open,
    "import": () => importSource(false),
    "save": save,
    "save-as": saveAs,
    "close": () => { if (active !== null) closeTabRemembered(active); else closeFont(); },
    "export": showExport,
    "font-info": openInfo,
    "undo": () => undoRedo(false),
    "redo": () => undoRedo(true),
    "new-text-tab": newTextTab,
    "kerning": openKerning,
    "add-glyphs": showAddGlyphs,
    "remove-glyph": () => removeGlyphs(glyphTargets),
    "set-anchors": () => setAnchors(glyphTargets),
    "add-component": () => sendEditCommand("add-component"),
    "edit-background": () => sendEditCommand("edit-background"),
    "selection-to-background": () => (inGlyph ? sendEditCommand("to-background") : editBackgrounds("toBackground")),
    "add-to-background": () => (inGlyph ? sendEditCommand("add-to-background") : editBackgrounds("addToBackground")),
    "correct-direction": () => sendEditCommand("correct-direction"),
    "tidy-up": () => sendEditCommand("tidy-up"),
    "harmonize": () => sendEditCommand("harmonize"),
    "align-selection": () => sendEditCommand("align-selection"),
    "repeat-filter": repeatFilter,
    "show-metrics": toggleMetrics,
    "show-anchors": toggleAnchors,
    "show-guides": toggleGuides,
    "show-background": toggleBackground,
    "show-bounding-box": toggleBoundingBox,
    "show-compatibility": toggleCompatibility,
    "macro-panel": openMacro,
    "show-preview": togglePreview,
    "preview-window": openPreviewWindow,
    "select-sample": () => sendSampleCommand(0),
    "next-sample": () => sendSampleCommand(1),
    "previous-sample": () => sendSampleCommand(-1),
    "settings": () => openSettings(),
    "duplicate": () => sendEditCommand("duplicate"),
  };
}

export interface MenuContext {
  showNewFont: () => Promise<void>;
  openGlyphsFile: () => Promise<void>;
  openGlyphsPackage: () => Promise<void>;
  openUfo: () => Promise<void>;
  recents: RecentFont[];
  openAny: (path: string) => Promise<void | FontView>;
  openSample: () => Promise<void>;
  newProject: () => Promise<void>;
  fail: (e: unknown) => void;
  openProject: () => Promise<void>;
  importSource: (folder?: boolean | undefined) => Promise<void>;
  font: FontView | null;
  importSvgFiles: () => Promise<void>;
  importMetrics: () => Promise<void>;
  exportMetrics: () => Promise<void>;
  importOutlinePdfs: () => Promise<void>;
  /** Missing when no glyph is selected or open. */
  exportOutlinePdfs: (() => Promise<void>) | undefined;
  importFeatures: () => Promise<void>;
  enabledOf: (type: string) => PluginInfo[];
  pluginFile: (p: PluginInfo, action: "import" | "export") => Promise<void>;
  saveAsGlyphs: () => Promise<void>;
  revertToSaved: () => Promise<void>;
  closeFont: () => Promise<void>;
  setExportingUfo: React.Dispatch<React.SetStateAction<boolean>>;
  exportAllPresets: () => Promise<void>;
  setToast: React.Dispatch<React.SetStateAction<{ kind: "info" | "danger"; text: string; action?: { label: string; run: () => void; } | undefined; } | null>>;
  generateInstances: () => Promise<void>;
  compareFont: () => Promise<void>;
  setFamily: React.Dispatch<React.SetStateAction<FamilyReport | null>>;
  setPickMasters: React.Dispatch<React.SetStateAction<boolean>>;
  openSettingsAt: (tab?: Tab | undefined) => void;
  /** The Files page. */
  openFiles?: () => void;
  /** The Plug-ins page; absent with no font open, when the window is used instead. */
  openPlugins?: () => void;
  /** The Help page. */
  openHelp?: () => void;
  selectMaster: (id: string) => void;
  /** Absent while the window is wide enough to show both panels. */
  rightPanel?: { shown: boolean; toggle: () => void };
  /** Absent while the guided tour is off. */
  tour?: { done: number; open: () => void };
  /** Opens the guided tour's checklist, for a tour that is just starting. */
  showTour: () => void;
  status: DocStatus;
  inGlyph: boolean;
  pasteSvg: () => void;
  glyphTargets: string[];
  copyGlyphs: () => Promise<void>;
  copyNames: (format: NameFormat) => Promise<void>;
  setPasteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  selectCommand: (cmd: "select-all" | "deselect-all" | "invert-selection") => (() => boolean) | undefined;
  toggleSelectionSync: () => void;
  keepSelectionSync: boolean;
  setActive: React.Dispatch<React.SetStateAction<string | null>>;
  fontViewCommand: (cmd: string) => boolean;
  setRenameOpen: React.Dispatch<React.SetStateAction<boolean>>;
  active: string | null;
  activeGlyph: string | null;
  clearBackgrounds: () => Promise<void>;
  assignBackgrounds: () => Promise<void>;
  editBackgrounds: (edit: "toBackground" | "addToBackground" | "swap") => Promise<void>;
  setGlyphInfoOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onStructureChanged: (s: DocStatus) => Promise<void>;
  refreshAll: (masterId?: string | undefined) => Promise<void>;
  showAddGlyphs: () => void;
  duplicateGlyphs: (names: string[]) => Promise<void>;
  addImages: () => Promise<void>;
  setComposites: React.Dispatch<React.SetStateAction<{ initial: string; } | null>>;
  decomposeTargets: () => Promise<void>;
  autohintTargets: () => Promise<void>;
  toggleGlyphLocked: (names: string[]) => Promise<void>;
  updateMetrics: () => Promise<void>;
  fontSelection: string[];
  runBatch: (operation: string, allMasters?: boolean) => Promise<void>;
  filterGlyph: string;
  setFilterDialog: React.Dispatch<React.SetStateAction<FilterName | null>>;
  pluginFilters: PluginInfo[];
  setPluginFilter: React.Dispatch<React.SetStateAction<PluginInfo | null>>;
  lastFilter: React.RefObject<{ name: FilterName; params: FilterParams; allMasters: boolean; } | null>;
  closeTabRemembered: (id: string) => void;
  reopenClosedTab: () => void;
  cycleTab: (dir: 1 | -1) => void;
  toggleFullScreen: () => Promise<void>;
  simple: boolean;
  toggleNodes: () => void;
  showNodes: boolean;
  showMetrics: boolean;
  showAnchors: boolean;
  showGuides: boolean;
  showBackground: boolean;
  toggleBackgroundNodes: () => void;
  showBackgroundNodes: boolean;
  toggleSnapToBackground: () => void;
  snapToBackground: boolean;
  toggleHints: () => void;
  showHints: boolean;
  toggleInfo: () => void;
  showInfo: boolean;
  toggleFillPreview: () => void;
  fillPreview: boolean;
  toggleImage: () => void;
  showImage: boolean;
  toggleAnnotations: () => void;
  showAnnotations: boolean;
  showBoundingBox: boolean;
  showCompatibility: boolean;
  toggleInflections: () => void;
  showInflections: boolean;
  toggleExtraNodes: () => void;
  showExtraNodes: boolean;
  toggleMarkCloud: () => void;
  showMarkCloud: boolean;
  toggleAllMasters: () => void;
  showAllMasters: boolean;
  toggleZones: () => void;
  showZones: boolean;
  toggleSidebar: () => void;
  showSidebar: boolean;
  showPreview: boolean;
  reporterPlugins: PluginInfo[];
  enabledReporters: string[];
  toggleReporter: (name: string) => void;
  setTheme: (theme: ThemePref) => void;
  theme: ThemePref;
  setLang: (l: Lang) => void;
  lang: Lang;
  openTextPreview: () => void;
  setPluginManager: React.Dispatch<React.SetStateAction<boolean>>;
  lastScript: React.RefObject<string | null>;
  runLastScript: () => void;
  runScriptFile: () => Promise<void>;
  reloadScripts: () => void;
  openScriptsFolder: () => void;
  scripts: ScriptEntry[];
  settings: Settings;
  generalPlugins: PluginInfo[];
  runPluginCommand: (p: PluginInfo, params: PluginParams, apply: boolean) => Promise<void>;
  setMenuSearch: React.Dispatch<React.SetStateAction<boolean>>;
  openHandbook: () => void;
  changeOnboarding: (onboarding: Onboarding) => Promise<void>;
  navigateTour: (step: number) => void;
  checkUpdatesNow: () => Promise<void>;
  setAbout: React.Dispatch<React.SetStateAction<boolean>>;
  run: Record<string, () => void>;
}

/** The menu bar. */
export function appMenus({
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
  importSource,
  font,
  importSvgFiles,
  importMetrics,
  exportMetrics,
  importOutlinePdfs,
  exportOutlinePdfs,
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
  openFiles,
  openPlugins,
  openHelp,
  selectMaster,
  rightPanel,
  tour,
  showTour,
  status,
  inGlyph,
  pasteSvg,
  glyphTargets,
  copyGlyphs,
  copyNames,
  setPasteOpen,
  selectCommand,
  toggleSelectionSync,
  keepSelectionSync,
  setActive,
  fontViewCommand,
  setRenameOpen,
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
}: MenuContext): Menu[] {
  const shortcutText = (id: string) => shortcutLabel(settings.shortcuts, id);
  return [
    {
      label: t("File"),
      items: [
        { label: t("New…"), shortcut: shortcutText("new-font"), onSelect: run["new-font"] },
        { label: t("New from Glyph Sets…"), onSelect: showNewFont },
        { label: t("Open…"), shortcut: shortcutText("open"), onSelect: run["open"] },
        { label: t("Open .glyphs File…"), onSelect: openGlyphsFile },
        { label: t("Open .glyphspackage…"), onSelect: openGlyphsPackage },
        { label: t("Open UFO…"), onSelect: openUfo },
        { label: t("Open Recent"), submenu: recents.length
          ? recents.filter((r, i) => recents.findIndex((x) => x.path.replace(/\\/g, "/").toLowerCase() === r.path.replace(/\\/g, "/").toLowerCase()) === i).slice(0, 10).map((r) => ({ label: `${r.familyName} — ${r.path.split(/[\\/]/).pop()}`, onSelect: () => { openAny(r.path); } }))
          : [{ label: t("No recent fonts") }] },
        { label: t("Open Sample Font"), onSelect: openSample },
        { label: t("New Project…"), onSelect: () => { newProject().catch(fail); }, separatorBefore: true },
        { label: t("Open Project…"), onSelect: () => { openProject().catch(fail); } },
        { label: t("Import…"), shortcut: shortcutText("import"), onSelect: run["import"], separatorBefore: true },
        { label: t("Import Folder…"), onSelect: () => importSource(true) },
        { label: t("Import Outlines (SVG, PDF, EPS)…"), onSelect: font ? importSvgFiles : undefined },
        { label: t("Import Edited PDFs…"), onSelect: font ? () => { importOutlinePdfs(); } : undefined },
        { label: t("Import Metrics…"), onSelect: font ? importMetrics : undefined },
        { label: t("Export Metrics…"), onSelect: font ? exportMetrics : undefined },
        { label: t("Import Features…"), onSelect: font ? importFeatures : undefined },
        ...enabledOf("fileformat").flatMap((p) => [
          ...(p.imports ? [{ label: t("Import with {name}…", { name: p.name }), onSelect: font ? () => { pluginFile(p, "import").catch(fail); } : undefined }] : []),
          ...(p.exports ? [{ label: t("Export with {name}…", { name: p.name }), onSelect: font ? () => { pluginFile(p, "export").catch(fail); } : undefined }] : []),
        ]),
        { label: t("Save"), shortcut: shortcutText("save"), onSelect: font ? run["save"] : undefined, separatorBefore: true },
        { label: t("Save As…"), shortcut: shortcutText("save-as"), onSelect: font ? run["save-as"] : undefined },
        { label: t("Save As .glyphs…"), onSelect: font ? saveAsGlyphs : undefined },
        ...(openFiles ? [{ label: t("Copies, Backups and Projects…"), onSelect: font ? openFiles : undefined }] : []),
        { label: t("Revert to Saved"), onSelect: font?.path ? () => { revertToSaved().catch(fail); } : undefined },
        { label: t("Close Font"), onSelect: font ? closeFont : undefined },
        { label: t("Export"), separatorBefore: true, submenu: [
          { label: t("Font…"), shortcut: shortcutText("export"), onSelect: font ? run["export"] : undefined },
          { label: t("UFO…"), onSelect: font ? () => setExportingUfo(true) : undefined },
          { label: t("Selected Outlines as PDF…"), onSelect: exportOutlinePdfs && (() => { exportOutlinePdfs(); }) },
          { label: t("Export All Presets"), onSelect: font ? () => { exportAllPresets(); } : undefined, separatorBefore: true },
          { label: t("Test in other apps"), onSelect: font ? () => backend.testInstall().then((r) => setToast({ kind: "info", text: t("Loaded for this session: {styles}", { styles: r.installed.join(", ") }) }), fail) : undefined, separatorBefore: true },
          { label: t("Preview in browser"), onSelect: font ? () => backend.webPreview().then((url) => openExternal(url), fail) : undefined },
        ] },
        { label: t("Generate Instances"), onSelect: font ? generateInstances : undefined },
        { label: t("Font Settings…"), shortcut: shortcutText("font-info"), onSelect: font ? run["font-info"] : undefined, separatorBefore: true },
        { label: t("Compare with Font…"), onSelect: font ? compareFont : undefined },
        { label: t("Compare Family…"), onSelect: font ? () => { backend.compareFamily().then(setFamily, fail); } : undefined },
        { label: t("Compare Masters…"), onSelect: font && font.masters.length > 1 ? () => setPickMasters(true) : undefined },
        { label: t("Settings…"), shortcut: shortcutText("settings"), onSelect: () => openSettingsAt() },
        { label: t("Exit"), shortcut: "Alt+F4", onSelect: isTauri ? () => { backend.exitApp().catch(fail); } : undefined, separatorBefore: true },
      ],
    },
    {
      label: t("Edit"),
      items: [
        { label: undoLabel(false, status.undo), shortcut: shortcutText("undo"), onSelect: status.canUndo ? run["undo"] : undefined },
        { label: undoLabel(true, status.redo), shortcut: shortcutText("redo"), onSelect: status.canRedo ? run["redo"] : undefined },
        { label: t("Cut"), shortcut: "Ctrl+X", onSelect: inGlyph ? () => sendEditCommand("cut") : undefined, separatorBefore: true },
        { label: t("Copy"), shortcut: "Ctrl+C", onSelect: inGlyph ? () => sendEditCommand("copy") : undefined },
        { label: t("Paste"), shortcut: "Ctrl+V", onSelect: inGlyph ? () => sendEditCommand("paste") : undefined },
        { label: t("Paste SVG…"), onSelect: inGlyph ? pasteSvg : undefined },
        { label: t("Duplicate"), shortcut: shortcutText("duplicate"), onSelect: inGlyph ? run["duplicate"] : undefined },
        { label: t("Copy Glyphs"), onSelect: font && glyphTargets.length ? copyGlyphs : undefined, separatorBefore: true },
        { label: t("Copy Glyph Names"), submenu: NAME_FORMATS.map((f) => ({ label: t(f.label), onSelect: font && glyphTargets.length ? () => copyNames(f.id) : undefined })) },
        { label: t("Paste Special…"), onSelect: font ? () => setPasteOpen(true) : undefined },
        { label: t("Select All"), onSelect: selectCommand("select-all"), separatorBefore: true },
        { label: t("Deselect All"), onSelect: selectCommand("deselect-all") },
        { label: t("Invert Selection"), onSelect: selectCommand("invert-selection") },
        { label: t("Keep Layer Selection in Sync"), onSelect: toggleSelectionSync, checked: keepSelectionSync },
        { label: t("Find…"), onSelect: font ? () => { setActive(null); setTimeout(() => fontViewCommand("find"), 50); } : undefined, separatorBefore: true },
        { label: t("Find and Replace…"), onSelect: font ? () => setRenameOpen(true) : undefined },
        { label: t("Select Sample Text…"), shortcut: shortcutText("select-sample"), onSelect: active?.startsWith("text:") && !activeGlyph ? run["select-sample"] : undefined },
        { label: t("Select Next Sample String"), shortcut: shortcutText("next-sample"), onSelect: active?.startsWith("text:") && !activeGlyph ? run["next-sample"] : undefined },
        { label: t("Select Previous Sample String"), shortcut: shortcutText("previous-sample"), onSelect: active?.startsWith("text:") && !activeGlyph ? run["previous-sample"] : undefined },
        { label: t("Edit Background"), shortcut: shortcutText("edit-background"), onSelect: inGlyph ? run["edit-background"] : undefined, separatorBefore: true },
        { label: t("Selection to Background"), shortcut: shortcutText("selection-to-background"), onSelect: inGlyph || (font && glyphTargets.length) ? run["selection-to-background"] : undefined },
        { label: t("Add to Background"), shortcut: shortcutText("add-to-background"), onSelect: inGlyph || (font && glyphTargets.length) ? run["add-to-background"] : undefined },
        { label: t("Swap with Background"), onSelect: inGlyph ? () => sendEditCommand("swap-background") : font && glyphTargets.length ? () => editBackgrounds("swap") : undefined },
        { label: t("Clear Background"), onSelect: inGlyph ? () => sendEditCommand("clear-background") : font && glyphTargets.length ? clearBackgrounds : undefined },
        { label: t("Assign Background from Another Font…"), onSelect: font && glyphTargets.length ? assignBackgrounds : undefined },
      ],
    },
    {
      label: t("Glyph"),
      items: [
        { label: t("Add Glyphs…"), shortcut: shortcutText("add-glyphs"), onSelect: font ? run["add-glyphs"] : undefined },
        { label: t("Glyph Info…"), onSelect: font ? () => setGlyphInfoOpen(true) : undefined },
        { label: t("Update Glyph Info"), onSelect: font && glyphTargets.length ? () => { backend.updateGlyphInfo(glyphTargets).then(async (status) => { onStructureChanged(status); await refreshAll(font.masterId); }, fail); } : undefined },
        { label: t("New Glyph…"), onSelect: font ? showAddGlyphs : undefined },
        { label: t("Duplicate Glyph"), onSelect: font && glyphTargets.length ? () => { duplicateGlyphs(glyphTargets); } : undefined },
        { label: t("Add Image…"), onSelect: font ? addImages : undefined },
        { label: glyphTargets.length > 1 ? tn(glyphTargets.length, "Remove {n} Glyph", "Remove {n} Glyphs") : t("Remove Glyph"), shortcut: shortcutText("remove-glyph"), onSelect: font && glyphTargets.length ? run["remove-glyph"] : undefined },
        { label: t("Rename Glyphs…"), onSelect: font ? () => setRenameOpen(true) : undefined },
        { label: t("Add Component…"), shortcut: shortcutText("add-component"), onSelect: inGlyph ? run["add-component"] : undefined, separatorBefore: true },
        { label: t("Component from Selection…"), onSelect: inGlyph ? () => sendEditCommand("component-from-selection") : undefined },
        { label: t("Set Anchors"), shortcut: shortcutText("set-anchors"), onSelect: font && glyphTargets.length ? run["set-anchors"] : undefined, separatorBefore: true },
        { label: t("Create Composites…"), onSelect: font ? () => setComposites({ initial: glyphTargets.join(" ") }) : undefined },
        { label: t("Decompose Components"), onSelect: font && glyphTargets.length ? () => { decomposeTargets(); } : undefined },
        { label: t("Autohint TrueType"), onSelect: font && glyphTargets.length ? () => { autohintTargets(); } : undefined },
        { label: t("Locked"), onSelect: font && glyphTargets.length ? () => toggleGlyphLocked(glyphTargets) : undefined, checked: glyphTargets.length > 0 && glyphTargets.every((n) => font?.glyphs.find((g) => g.name === n)?.locked), separatorBefore: true },
        { label: t("Update Metrics"), onSelect: font ? updateMetrics : undefined, separatorBefore: true },
      ],
    },
    {
      label: t("Path"),
      items: [
        { label: t("Open Corner"), onSelect: inGlyph ? () => sendEditCommand("open-corner") : undefined },
        { label: t("Reconnect Points"), onSelect: inGlyph ? () => sendEditCommand("reconnect-nodes") : undefined },
        { label: t("Connect Points"), onSelect: inGlyph ? () => sendEditCommand("connect-nodes") : undefined },
        { label: t("Close Open Paths"), onSelect: inGlyph ? () => sendEditCommand("close-open-paths") : undefined },
        { label: t("Make Point First"), onSelect: inGlyph ? () => sendEditCommand("make-node-first") : undefined },
        { label: t("Reverse Selected Contours"), onSelect: inGlyph ? () => sendEditCommand("reverse-contours") : undefined },
        { label: t("Correct Path Direction"), shortcut: shortcutText("correct-direction"), onSelect: inGlyph ? run["correct-direction"] : undefined, separatorBefore: true },
        { label: t("Add Extremes"), onSelect: inGlyph ? () => sendEditCommand("add-extremes") : undefined },
        { label: t("Add Points at Inflections"), onSelect: inGlyph ? () => sendEditCommand("add-inflections") : undefined },
        { label: t("Remove Overlap"), onSelect: inGlyph ? () => sendEditCommand("remove-overlap") : undefined },
        { label: t("Union"), onSelect: inGlyph ? () => sendEditCommand("union") : undefined },
        { label: t("Subtract"), onSelect: inGlyph ? () => sendEditCommand("subtract") : undefined },
        { label: t("Intersect"), onSelect: inGlyph ? () => sendEditCommand("intersect") : undefined },
        { label: t("Tidy up Paths"), shortcut: shortcutText("tidy-up"), onSelect: inGlyph ? run["tidy-up"] : undefined, separatorBefore: true },
        { label: t("Align Selection"), shortcut: shortcutText("align-selection"), onSelect: inGlyph ? run["align-selection"] : undefined },
        { label: t("Harmonize"), shortcut: shortcutText("harmonize"), onSelect: inGlyph ? run["harmonize"] : undefined },
        { label: t("Super-smooth Points"), shortcut: "Alt+Shift+Enter", onSelect: inGlyph ? () => sendEditCommand("super-smooth") : undefined },
        { label: t("Round Coordinates"), onSelect: inGlyph ? () => sendEditCommand("round-coordinates") : undefined },
        // SMO-477: the selected paths in a glyph, or the glyphs selected in Font View.
        { label: t("Other"), submenu: ([["to-cubic", t("Convert to Cubic")], ["to-quadratic", t("Convert to Quadratic")]] as const).map(([id, label]) => (
          { label, onSelect: inGlyph ? () => sendEditCommand(id) : font && active === null && fontSelection.length ? () => { runBatch(id); } : undefined })) },
        { label: t("Transformations…"), onSelect: font && filterGlyph ? () => setFilterDialog("transformations") : undefined, separatorBefore: true },
        { label: t("Focus on Selected Path"), onSelect: inGlyph ? () => sendEditCommand("focus-path") : undefined, separatorBefore: true },
        { label: t("Clear Focus"), onSelect: inGlyph ? () => sendEditCommand("clear-focus") : undefined },
      ],
    },
    {
      label: t("Filter"),
      items: [
        { label: t("Round Corners…"), onSelect: font && filterGlyph ? () => setFilterDialog("round-corners") : undefined },
        { label: t("Offset Curve…"), onSelect: font && filterGlyph ? () => setFilterDialog("offset-curve") : undefined },
        { label: t("Transformations…"), onSelect: font && filterGlyph ? () => setFilterDialog("transformations") : undefined },
        { label: t("Extrude…"), onSelect: font && filterGlyph ? () => setFilterDialog("extrude") : undefined, separatorBefore: true },
        { label: t("Hatch Outline…"), onSelect: font && filterGlyph ? () => setFilterDialog("hatch-outline") : undefined },
        { label: t("Roughen…"), onSelect: font && filterGlyph ? () => setFilterDialog("roughen") : undefined },
        { label: t("Rounded Font…"), onSelect: font && filterGlyph ? () => setFilterDialog("rounded-font") : undefined },
        { label: t("Transform Metrics…"), onSelect: font && filterGlyph ? () => setFilterDialog("transform-metrics") : undefined },
        { label: t("Interpolate with Background…"), onSelect: font && filterGlyph ? () => setFilterDialog("interpolate-background") : undefined },
        { label: t("Shape Order…"), onSelect: inGlyph ? () => sendEditCommand("shape-order") : undefined },
        ...pluginFilters.map((p, i) => ({ label: p.name, onSelect: font && filterGlyph ? () => setPluginFilter(p) : undefined, separatorBefore: i === 0 })),
        { label: t("Repeat Last Filter"), shortcut: shortcutText("repeat-filter"), onSelect: font && lastFilter.current ? run["repeat-filter"] : undefined, separatorBefore: true },
      ],
    },
    { label: t("View"), items: [
      { label: t("New Tab"), shortcut: shortcutText("new-text-tab"), onSelect: font ? run["new-text-tab"] : undefined },
      { label: t("Close Tab"), shortcut: shortcutText("close"), onSelect: active !== null ? () => closeTabRemembered(active) : undefined },
      { label: t("Reopen Closed Tab"), onSelect: font ? reopenClosedTab : undefined },
      { label: t("Next Tab"), shortcut: "Ctrl+Tab", onSelect: font ? () => cycleTab(1) : undefined },
      { label: t("Previous Tab"), shortcut: "Ctrl+Shift+Tab", onSelect: font ? () => cycleTab(-1) : undefined },
      { label: t("Zoom In"), onSelect: inGlyph ? () => sendEditCommand("zoom-in") : undefined, separatorBefore: true },
      { label: t("Zoom Out"), onSelect: inGlyph ? () => sendEditCommand("zoom-out") : undefined },
      { label: t("Zoom to Active Layer"), onSelect: inGlyph ? () => sendEditCommand("zoom-fit") : undefined },
      { label: t("Actual Size"), shortcut: "Ctrl+Alt+0", onSelect: inGlyph ? () => sendEditCommand("zoom-actual") : undefined },
      { label: t("Zoom to Selection"), shortcut: "Shift+2", onSelect: inGlyph ? () => sendEditCommand("zoom-selection") : undefined },
      { label: t("Full Screen"), shortcut: "F11", onSelect: isTauri ? () => { toggleFullScreen().catch(fail); } : undefined },
      { label: t("Simple Mode"), onSelect: () => setSimpleMode(!simple), checked: simple, separatorBefore: true },
      { label: t("Show Points"), onSelect: toggleNodes, checked: showNodes, separatorBefore: true },
      { label: t("Show Metrics"), shortcut: shortcutText("show-metrics"), onSelect: run["show-metrics"], checked: showMetrics },
      { label: t("Show Anchors"), shortcut: shortcutText("show-anchors"), onSelect: run["show-anchors"], checked: showAnchors },
      { label: t("Show Guides"), shortcut: shortcutText("show-guides"), onSelect: run["show-guides"], checked: showGuides },
      { label: t("Show Background"), shortcut: shortcutText("show-background"), onSelect: run["show-background"], checked: showBackground },
      { label: t("Show Background Points"), onSelect: toggleBackgroundNodes, checked: showBackgroundNodes },
      { label: t("Snap to Background"), onSelect: toggleSnapToBackground, checked: snapToBackground },
      { label: t("Show Hints"), onSelect: toggleHints, checked: showHints },
      { label: t("Show Info"), onSelect: toggleInfo, checked: showInfo },
      { label: t("Fill Preview"), onSelect: toggleFillPreview, checked: fillPreview },
      { label: t("Show Image"), onSelect: toggleImage, checked: showImage },
      { label: t("Show Annotations"), onSelect: toggleAnnotations, checked: showAnnotations },
      { label: t("Show Bounding Box"), shortcut: shortcutText("show-bounding-box"), onSelect: run["show-bounding-box"], checked: showBoundingBox },
      { label: t("Show Master Compatibility"), shortcut: shortcutText("show-compatibility"), onSelect: run["show-compatibility"], checked: showCompatibility },
      { label: t("Show Inflections"), onSelect: toggleInflections, checked: showInflections },
      { label: t("Show Extra Points"), onSelect: toggleExtraNodes, checked: showExtraNodes },
      { label: t("Show Mark Cloud"), onSelect: toggleMarkCloud, checked: showMarkCloud },
      { label: t("Show All Masters"), onSelect: toggleAllMasters, checked: showAllMasters },
      { label: t("Show Alignment Zones"), onSelect: toggleZones, checked: showZones },
      { label: t("Show Sidebar"), onSelect: toggleSidebar, checked: showSidebar },
      ...(rightPanel ? [{ label: t("Show Right Panel"), onSelect: rightPanel.toggle, checked: rightPanel.shown }] : []),
      { label: t("Show Preview"), shortcut: shortcutText("show-preview"), onSelect: run["show-preview"], checked: showPreview },
      ...(reporterPlugins.length ? [{
        label: t("Reporters"),
        submenu: reporterPlugins.map((p) => ({ label: p.name, checked: enabledReporters.includes(p.name), onSelect: () => toggleReporter(p.name) })),
      }] : []),
      ...(font && font.masters.length > 1 ? [{
        label: t("Master"), separatorBefore: true,
        submenu: font.masters.map((m) => ({ label: m.name, icon: m.icon, checked: m.id === font.masterId, onSelect: () => selectMaster(m.id) })),
      }] : []),
      { label: t("Theme"), separatorBefore: true, submenu: [
        { label: t("Theme: System"), onSelect: () => setTheme("system"), checked: theme === "system" },
        { label: t("Theme: Light"), onSelect: () => setTheme("light"), checked: theme === "light" },
        { label: t("Theme: Dark"), onSelect: () => setTheme("dark"), checked: theme === "dark" },
      ] },
      { label: t("Language"), submenu: LANGUAGES.map((l) => ({ label: l.name, onSelect: () => setLang(l.id), checked: lang === l.id })) },
    ] },
    {
      label: t("Window"),
      items: [
        { label: t("Glyphs"), onSelect: font ? () => setActive(null) : undefined },
        { label: t("New Text Tab"), shortcut: shortcutText("new-text-tab"), onSelect: font ? run["new-text-tab"] : undefined },
        { label: t("Kerning"), shortcut: shortcutText("kerning"), onSelect: font ? run["kerning"] : undefined },
        { label: t("Preview Window"), shortcut: shortcutText("preview-window"), onSelect: isTauri ? run["preview-window"] : undefined },
        { label: t("Text Preview"), onSelect: font && isTauri ? openTextPreview : undefined },
        { label: t("Glyph Info…"), onSelect: font ? () => setGlyphInfoOpen(true) : undefined },
        { label: t("Macro Panel"), shortcut: shortcutText("macro-panel"), onSelect: run["macro-panel"] },
        { label: t("Plugin Manager"), onSelect: openPlugins ?? (() => setPluginManager(true)), separatorBefore: true },
        { label: t("Settings…"), shortcut: shortcutText("settings"), onSelect: () => openSettingsAt() },
      ],
    },
    {
      label: t("Script"),
      items: [
        { label: t("Macro Panel…"), shortcut: shortcutText("macro-panel"), onSelect: run["macro-panel"] },
        { label: t("Run Last Script"), onSelect: lastScript.current ? runLastScript : undefined },
        { label: t("Run Script File…"), onSelect: runScriptFile },
        { label: t("Reload Scripts"), onSelect: reloadScripts, separatorBefore: true },
        { label: t("Open Scripts Folder"), onSelect: openScriptsFolder },
        ...buildScriptMenu(scripts, settings.shortcuts, requestScript),
        ...generalPlugins.map((p, i) => ({ label: p.name, separatorBefore: i === 0, onSelect: font ? () => { runPluginCommand(p, {}, true); } : undefined })),
        ...(reporterPlugins.length ? [{
          label: t("Reporters"),
          separatorBefore: true,
          submenu: reporterPlugins.map((p) => ({ label: p.name, checked: enabledReporters.includes(p.name), onSelect: () => toggleReporter(p.name) })),
        }] : []),
      ],
    },
    {
      label: t("Help"),
      items: [
        { label: t("Search Menus…"), shortcut: "Alt+Q", onSelect: () => setMenuSearch(true) },
        ...(openHelp ? [{ label: t("Help and First Steps"), onSelect: openHelp, separatorBefore: true }] : []),
        ...(tour ? [{ label: `${t("Getting started")} · ${t("{n} of 6", { n: tour.done })}`, onSelect: tour.open }] : []),
        { label: t("Kernest Handbook"), shortcut: "F1", onSelect: openHandbook, separatorBefore: !openHelp },
        { label: t("Keyboard Shortcuts"), onSelect: () => openSettingsAt("shortcuts") },
        { label: t("Welcome to Kernest"), onSelect: () => changeOnboarding({ ...settings.onboarding, welcomeDone: false }).catch(fail) },
        { label: t("Restart guided tour"), onSelect: font ? () => changeOnboarding({ ...settings.onboarding, tourEnabled: true, tourStep: 0 }).then(() => { navigateTour(0); showTour(); }).catch(fail) : undefined },
        { label: t("Reset getting-started checklist"), onSelect: () => changeOnboarding({ ...settings.onboarding, completed: [], tourEnabled: true, tourStep: 0 }).then(() => { navigateTour(0); showTour(); }).catch(fail) },
        { label: t("What's New"), onSelect: () => { openExternal(`${REPO_URL}/releases/latest`).catch(fail); }, separatorBefore: true },
        { label: t("Check for Updates…"), onSelect: () => { checkUpdatesNow(); } },
        { label: t("Report a Problem on GitHub…"), onSelect: () => { openExternal(`${REPO_URL}/issues/new`).catch(fail); } },
        { label: t("About Kernest"), onSelect: () => setAbout(true), separatorBefore: true },
      ],
    },
  ];
}
