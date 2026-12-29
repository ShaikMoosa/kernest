import { pluginType } from "./PluginManagerDialog";
import { Fragment, useEffect, useState } from "react";
import { backend, errorMessage, type Appearance, type PluginInfo, type PythonInfo, type ScriptEntry, type Settings, type Onboarding, type UpdateInfo, type UserSettings as User } from "../lib/backend";
import { AppearanceSettings } from "./AppearanceSettings";
import { UserSettings } from "./UserSettings";
import { UpdateSettings } from "./UpdateSettings";
import type { ThemePref } from "../lib/theme";
import { SHORTCUT_ACTIONS, effectiveShortcut, scriptActionId, shortcutFromEvent } from "../lib/shortcuts";
import { NO_SHORTCUT, type MenuAction } from "../lib/menuActions";
import { quietScripts, setQuietScripts } from "../lib/scriptConsole";
import { PresetPicker } from "./PresetPicker";
import { CloseIcon, SearchIcon } from "./Icons";
import { t, type Lang } from "../lib/i18n";
import { settingsIndex, settingsTabs } from "../lib/settingsPages";
import { LookSettings } from "./LookSettings";
import { SampleStringsSettings } from "./SampleStringsSettings";
import { GlyphDataSettings } from "./GlyphDataSettings";

interface Props {
  /** The tab to open on (Help › Keyboard Shortcuts, Window › Plugin Manager). */
  initialTab?: Tab;
  /** The new layout's full page instead of the dialog: the app holds which page is shown. */
  page?: { onTab: (tab: Tab) => void; onboarding: Onboarding; onOnboarding: (next: Onboarding) => Promise<void> };
  settings: Settings;
  theme: ThemePref;
  language: Lang;
  updateInfo: UpdateInfo | null;
  onAppearance: (next: Appearance) => Promise<void>;
  /** Settings › User changed (SMO-69). */
  onUser: (next: User) => Promise<void>;
  onToggleUpdates: (enabled: boolean) => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  onToggleBeta: (beta: boolean) => Promise<void>;
  plugins: PluginInfo[];
  /** The Scripts folder, so each script can have a shortcut. */
  scripts: ScriptEntry[];
  onClose: () => void;
  onSetPluginEnabled: (name: string, enabled: boolean) => void;
  onSetShortcut: (action: string, shortcut: string) => void;
  onResetShortcuts: () => void;
  /** Every menu item, so each can have a shortcut (SMO-503). */
  menuActions: MenuAction[];
  onSetPythonPath: (path: string | null) => void;
  onOpenPluginsFolder: () => void;
  onReloadPlugins: () => void;
  /** Custom glyph data was read again: reload Font View (SMO-57). */
  onGlyphDataReloaded?: () => void;
}

export type Tab = "appearance" | "editor" | "user" | "updates" | "samples" | "glyphdata" | "plugins" | "shortcuts" | "python";

/** S44 · Settings: plug-ins, keyboard shortcuts and the Python runtime. */
export function SettingsDialog({ settings, theme, language, updateInfo, onAppearance, onUser, onToggleUpdates, onToggleBeta, onCheckUpdates, plugins, scripts, onClose, onSetPluginEnabled, onSetShortcut, onResetShortcuts, menuActions, onSetPythonPath, onOpenPluginsFolder, onReloadPlugins, onGlyphDataReloaded, initialTab, page }: Props) {
  const [own, setOwn] = useState<Tab>(initialTab ?? "appearance");
  const tab = page ? initialTab ?? "appearance" : own;
  const setTab = page ? page.onTab : setOwn;
  const [find, setFind] = useState("");
  const isPage = !!page;
  const [shortcutQuery, setShortcutQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "custom" | "menu" | "command">("all");
  const [recording, setRecording] = useState<string | null>(null);
  const [quiet, setQuiet] = useState(quietScripts);
  const [python, setPython] = useState<PythonInfo | null>(null);
  const [pythonPath, setPythonPath] = useState(settings.pythonPath ?? "");
  const [pythonError, setPythonError] = useState<string | null>(null);

  useEffect(() => {
    // A page is closed with its tab, not with Escape.
    if (isPage) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !recording) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, recording, isPage]);

  // While rebinding, capture the next combination and keep it from reaching the app.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") { setRecording(null); return; }
      const text = shortcutFromEvent(e);
      if (text) { onSetShortcut(recording, text); setRecording(null); }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [recording, onSetShortcut]);

  useEffect(() => {
    let cancelled = false;
    backend.pythonInfo().then((info) => { if (!cancelled) { setPython(info); setPythonError(null); } }, (e) => { if (!cancelled) setPythonError(errorMessage(e)); });
    return () => { cancelled = true; };
  }, [settings.pythonPath]);

  /** The shortcut list: menu by menu, then scripts, then commands no menu holds. */
  const shortcutRows = () => {
    const shown = (text: string | undefined) => (text && text !== NO_SHORTCUT ? text : "");
    const commands = SHORTCUT_ACTIONS.map((a) => ({
      id: a.id,
      label: t(a.label),
      group: a.scope === "text" ? t("Text tabs") : t("Commands"),
      kind: "command",
      current: shown(effectiveShortcut(a, settings.shortcuts)),
    }));
    const items = menuActions.map((a) => ({ id: a.id, label: a.label, group: a.group, kind: "menu", current: shown(settings.shortcuts[a.id]) }));
    const own = scripts.map((s) => {
      const id = scriptActionId(s);
      return { id, label: s.name, group: t("Scripts"), kind: "command", current: shown(settings.shortcuts[id]) };
    });
    // The app's own commands get the keys first, then scripts, then menu items.
    const order = [...commands, ...own, ...items];
    const q = shortcutQuery.trim().toLowerCase();
    return order
      .map((a, i) => ({ ...a, taken: a.current ? order.slice(0, i).find((x) => x.current === a.current)?.label : undefined }))
      .filter((a) => {
        if (filter === "custom" && settings.shortcuts[a.id] === undefined) return false;
        if (filter === "menu" && a.kind !== "menu") return false;
        if (filter === "command" && a.kind !== "command") return false;
        return !q || a.label.toLowerCase().includes(q) || a.current.toLowerCase().includes(q) || a.group.toLowerCase().includes(q);
      });
  };

  const tabs: readonly { id: Tab; label: string }[] = settingsTabs(!!page);

  // "Find a setting": the pages whose name or settings hold what was typed.
  const query = find.trim().toLowerCase();
  const holds = (text: string) => text.toLowerCase().includes(query);
  const found = tabs
    .map((tb) => ({ ...tb, matches: query ? (settingsIndex().find((s) => s.page === tb.id)?.labels ?? []).filter(holds) : [] }))
    .filter((tb) => !query || holds(tb.label) || tb.matches.length > 0);
  // Goes to the setting itself once its page is drawn.
  const jump = (id: Tab, label: string) => {
    setTab(id);
    requestAnimationFrame(() => {
      const panel = document.getElementById("settings-panel");
      const all = [...(panel?.querySelectorAll<HTMLElement>("[aria-label], [placeholder], label, button, h4, span") ?? [])];
      // A control's own name first: the words beside it may read the same.
      const at = all.find((el) => [el.getAttribute("aria-label"), el.getAttribute("placeholder")].includes(label)) ?? all.find((el) => el.textContent === label);
      const control = at?.matches("input, select, button") ? at : at?.querySelector<HTMLElement>("input, select, button") ?? at;
      // A heading takes focus too, so the keyboard carries on from there.
      if (control && !control.matches("input, select, button")) control.tabIndex = -1;
      control?.scrollIntoView({ block: "center" });
      control?.focus();
    });
  };
  // Up and down move along the pages shown.
  const tabKeys = (e: React.KeyboardEvent) => {
    const current = found.findIndex((tb) => tb.id === tab);
    const index = e.key === "ArrowDown" ? (current + 1) % found.length : e.key === "ArrowUp" ? (current + found.length - 1) % found.length : e.key === "Home" ? 0 : e.key === "End" ? found.length - 1 : -1;
    if (index >= 0 && found[index]) { e.preventDefault(); setTab(found[index].id); document.getElementById(`settings-tab-${found[index].id}`)?.focus(); }
  };

  const panel = (
    <>
          {tab === "appearance" && !page && <AppearanceSettings appearance={settings.appearance} theme={theme} language={language} onChange={onAppearance} />}
          {tab === "appearance" && page && <LookSettings appearance={settings.appearance} theme={theme} language={language} onChange={onAppearance} onboarding={page.onboarding} onOnboarding={page.onOnboarding} onOpenPage={setTab} />}
          {tab === "editor" && <AppearanceSettings editorOnly appearance={settings.appearance} theme={theme} language={language} onChange={onAppearance} />}
          {tab === "user" && <UserSettings user={settings.user} onChange={onUser} />}
          {tab === "updates" && <UpdateSettings enabled={settings.updates.enabled} info={updateInfo} onToggle={onToggleUpdates} beta={settings.updates.beta} onBeta={onToggleBeta} onCheck={onCheckUpdates} />}
          {tab === "samples" && <SampleStringsSettings />}
          {tab === "glyphdata" && <GlyphDataSettings onReloaded={onGlyphDataReloaded} />}
          {tab === "plugins" && (
            <>
              <div className="settings-row">
                <span className="k-caption muted">{t("Plug-ins live in the Plugins folder. Disable one to hide it from the menus.")}</span>
                <span className="spacer" />
                <button type="button" className="btn btn-secondary" onClick={onReloadPlugins}>{t("Reload")}</button>
                <button type="button" className="btn btn-secondary" onClick={onOpenPluginsFolder}>{t("Open Plugins Folder")}</button>
              </div>
              {plugins.length === 0 && <p className="k-caption muted">{t("No plug-ins installed.")}</p>}
              <ul className="settings-list">
                {plugins.map((p) => (
                  <li key={p.id} className="settings-item">
                    <label className="check-row">
                      <input type="checkbox" checked={p.enabled} onChange={(e) => onSetPluginEnabled(p.name, e.target.checked)} />
                      <span className="k-label">{p.name}</span>
                    </label>
                    <span className="settings-meta k-caption muted">
                      {pluginType(p.type)}{p.version ? ` · ${p.version}` : ""}
                    </span>
                    {p.description && <span className="settings-desc k-caption muted">{p.description}</span>}
                  </li>
                ))}
              </ul>
              {page && (
                <>
                  <h4 className="k-label">{t("Scripts")}</h4>
                  {scripts.length === 0 && <p className="k-caption muted">{t("No scripts found.")}</p>}
                  <ul className="settings-list">{scripts.map((s) => <li key={s.path} className="settings-item"><span className="k-label"><bdi>{s.name}</bdi></span></li>)}</ul>
                </>
              )}
            </>
          )}
          {tab === "shortcuts" && <PresetPicker />}
          {tab === "shortcuts" && (
            <>
              <div className="settings-row">
                <div className="segmented" role="group" aria-label={t("Show")}>
                  {([["all", t("All")], ["custom", t("Customized")], ["menu", t("Menu")], ["command", t("Commands")]] as const).map(([id, label]) => (
                    <button key={id} type="button" className={`segment${filter === id ? " is-selected" : ""}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
                  ))}
                </div>
                <label className="search shortcut-search">
                  <SearchIcon size={14} />
                  <input placeholder={t("Search actions")} value={shortcutQuery} onChange={(e) => setShortcutQuery(e.target.value)} aria-label={t("Search actions")} />
                </label>
                <span className="spacer" />
                <button type="button" className="btn btn-secondary" onClick={onResetShortcuts}>{t("Reset All")}</button>
              </div>
              <p className="k-caption muted">{t("Click Change, then press the keys. Escape cancels.")}</p>
              <ul className="settings-list shortcut-list">
                {shortcutRows().map((a, i, all) => {
                  const overridden = settings.shortcuts[a.id] !== undefined;
                  return (
                    <Fragment key={a.id}>
                      {all[i - 1]?.group !== a.group && <li className="shortcut-group k-caption muted">{a.group}</li>}
                      <li className="settings-item shortcut-item">
                        <span className="k-label">{a.label}</span>
                        {a.taken && <span className="k-caption muted">{t("Already used by {action}, which comes first.", { action: a.taken })}</span>}
                        <span className="spacer" />
                        {recording === a.id ? (
                          <span className="shortcut-recording k-label">{t("Press keys…")}</span>
                        ) : (
                          <kbd className="shortcut-keys">{a.current || "—"}</kbd>
                        )}
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRecording(recording === a.id ? null : a.id)}>
                          {recording === a.id ? t("Cancel") : t("Change")}
                        </button>
                        {a.current && <button type="button" className="icon-btn" aria-label={t("Remove the shortcut of {action}", { action: a.label })} title={t("Remove shortcut")} onClick={() => onSetShortcut(a.id, NO_SHORTCUT)}><CloseIcon /></button>}
                        {overridden && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSetShortcut(a.id, "")}>{t("Reset")}</button>}
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
            </>
          )}
          {tab === "python" && (
            <>
              <p className="k-caption muted">{t("Scripts and plug-ins run in Python. Kernest bundles its own; you can point it at another install.")}</p>
              <label className="check-row">
                <input type="checkbox" checked={quiet} onChange={(e) => { setQuietScripts(e.target.checked); setQuiet(e.target.checked); }} />
                <span className="k-label">{t("Open the console only when a script prints something or fails")}</span>
              </label>
              <div className="settings-python-info">
                <div className="settings-row"><span className="k-label">{t("Version")}</span><span className="k-caption">{python?.version ?? t("Not found")}</span></div>
                <div className="settings-row"><span className="k-label">{t("Path")}</span><span className="k-caption settings-path">{python?.path ?? "—"}</span></div>
                {python?.bundled && <span className="k-caption muted">{t("Using the bundled Python.")}</span>}
                {pythonError && <p className="notice notice-danger k-label">{pythonError}</p>}
              </div>
              <label className="field">
                <span className="k-label">{t("Custom Python path")}</span>
                <input className="text-input" value={pythonPath} aria-label={t("Custom Python path")} placeholder={t("Leave empty to use the bundled Python")} onChange={(e) => setPythonPath(e.target.value)} />
              </label>
              <div className="settings-row">
                <span className="spacer" />
                <button type="button" className="btn btn-secondary" onClick={() => { setPythonPath(""); onSetPythonPath(null); }}>{t("Use Bundled")}</button>
                <button type="button" className="btn btn-primary" onClick={() => onSetPythonPath(pythonPath.trim() || null)}>{t("Apply")}</button>
              </div>
            </>
          )}
    </>
  );

  if (page) {
    const current = tabs.find((tb) => tb.id === tab);
    return (
      <div className="settings-page">
        <aside className="settings-nav">
          <h2 className="k-subtitle">{t("Settings")}</h2>
          <label className="search">
            <SearchIcon size={14} />
            <input placeholder={t("Find a setting")} aria-label={t("Find a setting")} value={find} onChange={(e) => setFind(e.target.value)} />
          </label>
          <div className="settings-pages" role="tablist" aria-orientation="vertical" aria-label={t("Settings")} onKeyDown={tabKeys}>
            {found.map((tb, i) => (
              <Fragment key={tb.id}>
                {(tb.id === "python" || tb.id === "glyphdata") && found[i - 1]?.id !== "python" && <span className="k-caption muted settings-experts" role="presentation">{t("For experts")}</span>}
                <button id={`settings-tab-${tb.id}`} type="button" role="tab" aria-selected={tab === tb.id} aria-controls="settings-panel" tabIndex={tab === tb.id || (!found.some((f) => f.id === tab) && i === 0) ? 0 : -1} className={`list-item${tab === tb.id ? " is-selected" : ""}`} onClick={() => setTab(tb.id)}>{tb.label}</button>
                {tb.matches.map((label) => <button key={label} type="button" className="settings-match k-caption" onClick={() => jump(tb.id, label)}>{label}</button>)}
              </Fragment>
            ))}
          </div>
          {found.length === 0 && <p className="k-caption muted" role="status">{t("No setting matches.")}</p>}
        </aside>
        <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="settings-body settings-main">
          <header>
            <h3>{current?.label}</h3>
            {tab === "appearance" && <span className="muted">{t("Changes apply straight away")}</span>}
          </header>
          {panel}
        </div>
      </div>
    );
  }

  return (
    <div className="scrim" role="presentation">
      <div className="dialog dialog-md settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="dialog-header">
          <h2 id="settings-title" className="k-subtitle">{t("Settings")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="settings-layout">
        <div className="settings-tabs" role="tablist" aria-orientation="vertical" aria-label={t("Settings")} onKeyDown={tabKeys}>
          {tabs.map((tb) => (
            <button key={tb.id} id={`settings-tab-${tb.id}`} role="tab" aria-selected={tab === tb.id} aria-controls="settings-panel" tabIndex={tab === tb.id ? 0 : -1} className={`list-item${tab === tb.id ? " is-selected" : ""}`} onClick={() => setTab(tb.id)}>{tb.label}</button>
          ))}
        </div>
        <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="dialog-body settings-body">
          {!["appearance", "user", "updates"].includes(tab) && <h3 className="settings-title">{tabs.find((tb) => tb.id === tab)?.label}</h3>}
          {panel}
        </div>
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t("Close")}</button>
        </footer>
      </div>
    </div>
  );
}
