import { useCallback, useEffect, useState } from "react";
import { backend, errorMessage, isTauri, type CatalogueEntry, type PluginInfo, type PythonModule, type ScriptEntry } from "../lib/backend";
import { askUser } from "../lib/confirm";
import { openExternal } from "../lib/desktop";
import { logScripts, setLogScripts } from "../lib/scriptConsole";
import { CloseIcon, SparkIcon } from "./Icons";
import { t, translateMessage } from "../lib/i18n";

interface Props {
  plugins: PluginInfo[];
  scripts: ScriptEntry[];
  repositories: string[];
  /** Something was installed, removed or switched: the menus reload. */
  onChanged: () => void;
  onSetEnabled: (name: string, enabled: boolean) => void;
  onSetRepositories: (repositories: string[]) => Promise<void>;
  onOpenPluginsFolder: () => void;
  onClose: () => void;
  /** Shown as a page, which can pick a package to install. */
  page?: { onInstallFile: () => void; view: View; onView: (view: View) => void; onScripts: () => void };
}

type Shown = "all" | "installed" | "not";
type View = "installed" | "browse" | "module";
type Kind = "plugin" | "script" | "module";

/** A row: something the catalogue offers, something installed, or both. */
interface Item {
  kind: Kind;
  name: string;
  type: string;
  description: string;
  installed: string | null;
  entry?: CatalogueEntry;
  plugin?: PluginInfo;
}

/** A plug-in's type, or a script's folder, as the lists show it. */
export function pluginType(type: string): string {
  switch (type) {
    case "filter": return t("Filter");
    case "reporter": return t("Reporter");
    case "general": return t("General");
    case "palette": return t("Palette");
    case "tool": return t("Tool");
    case "fileformat": return t("File format");
    default: return type;
  }
}

/** The page's names for the kinds, after what a plug-in does. */
function kindName(type: string): string {
  switch (type) {
    case "filter": return t("Effect");
    case "reporter": return t("Overlay");
    case "palette": return t("Panel");
    case "general": return t("Command");
    case "fileformat": return t("File type");
    default: return pluginType(type);
  }
}

const KINDS = ["filter", "reporter", "palette", "tool", "general", "fileformat"];
const kindsName = (type: string) => ({ filter: t("Effects"), reporter: t("Overlays"), palette: t("Panels"), tool: t("Tools"), general: t("Commands"), fileformat: t("File types") })[type] ?? type;
/** Where each kind turns up once it is on. */
const kindPlace = (type: string) => ({ filter: t("Draw › Effects"), reporter: t("View menu"), palette: t("Right panel"), tool: t("Toolbar › More"), general: t("Script menu"), fileformat: t("File menu, Import and Export") })[type] ?? "";

/** Whether version `a` is later than `b`, part by part. */
const newer = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
};

/**
 * SMO-74 · Plug-ins, scripts and Python modules: what is installed and what the
 * catalogues offer. The catalogues are read only while this window is open.
 */
export function PluginManagerDialog({ plugins, scripts, repositories, onChanged, onSetEnabled, onSetRepositories, onOpenPluginsFolder, onClose, page }: Props) {
  const view = page?.view ?? "installed";
  const setView = (next: View) => page?.onView(next);
  const [only, setOnly] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown>("all");
  const [kind, setKind] = useState<Kind>("plugin");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [entries, setEntries] = useState<CatalogueEntry[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [modules, setModules] = useState<PythonModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState(repositories.join("\n"));
  const [log, setLog] = useState(logScripts);

  const fail = (e: unknown) => setError(translateMessage(errorMessage(e)));

  /** Reads the lists again; `loading` is set by whoever asks, and starts true. */
  const load = useCallback(() => {
    backend.listPythonModules().then(setModules, () => {});
    backend.fetchCatalogue().then(
      (c) => { setEntries(c.entries); setProblems(c.problems); },
      (e) => setProblems([errorMessage(e)]),
    ).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);
  const isPage = !!page;
  useEffect(() => {
    if (isPage) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, isPage]);

  const offered = (k: Kind, name: string) => entries.find((e) => e.kind === k && e.name === name);
  const items: Item[] = [
    ...plugins.map((p): Item => ({ kind: "plugin", name: p.name, type: p.type, description: p.description, installed: p.version || "?", entry: offered("plugin", p.name), plugin: p })),
    ...scripts.filter((s) => !offered("script", s.name)).map((s): Item => ({ kind: "script", name: s.name, type: s.folder, description: s.doc ?? "", installed: "" })),
    ...modules.map((m): Item => ({ kind: "module", name: m.name, type: "", description: offered("module", m.name)?.description ?? "", installed: m.version, entry: offered("module", m.name) })),
    ...entries
      .filter((e) => !(e.kind === "plugin" && plugins.some((p) => p.name === e.name)) && !(e.kind === "module" && modules.some((m) => m.name === e.name)))
      .map((e): Item => ({ kind: e.kind as Kind, name: e.name, type: e.type, description: e.description, installed: e.installedVersion ?? null, entry: e })),
  ];
  const wanted = query.trim().toLowerCase();
  const rows = items
    .filter((i) => i.kind === kind)
    .filter((i) => shown === "all" || (shown === "installed") === (i.installed !== null))
    .filter((i) => !wanted || `${i.name} ${i.description}`.toLowerCase().includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
  const current = rows.find((i) => i.name === picked) ?? rows[0];

  const run = async (name: string, work: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await work();
      onChanged();
      setLoading(true);
      load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const install = (item: Item) => run(item.name, async () => {
    const entry = item.entry!;
    if (entry.kind === "module") return backend.installPythonModule(entry.name);
    // Anything from outside Kernest's own catalogue is asked about first.
    const ok = await askUser({
      title: t("Install {name}?", { name: entry.name }),
      message: t("It comes from {address}. A plug-in or script can run any code on your computer. Install only what you trust.", { address: entry.repository }),
      okLabel: t("Install"),
      danger: true,
    });
    if (ok) await backend.installFromCatalogue(entry);
  });

  const remove = (item: Item) => run(item.name, async () => {
    const ok = await askUser({ title: t("Remove {name}?", { name: item.name }), message: t("Its folder is deleted from this computer."), okLabel: t("Remove"), danger: true });
    if (!ok) return;
    if (item.kind === "plugin") await backend.removePlugin(item.name);
    else await backend.removeScript(item.name);
  });

  const action = (item: Item) => {
    // A script folder without a version is the user's own: never replaced or removed.
    const own = item.kind === "script" && item.installed === "";
    const update = !own && item.installed !== null && item.entry && item.kind !== "module" && item.entry.version && newer(item.entry.version, item.installed);
    if (item.installed === null || update) {
      return <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void install(item)}>{busy === item.name ? t("Installing…") : update ? t("Update") : t("Install")}</button>;
    }
    // Plug-ins can be removed, and so can scripts that came from a catalogue.
    if (item.kind === "plugin" || (item.kind === "script" && item.entry && !own)) {
      return <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void remove(item)}>{t("Remove")}</button>;
    }
    return <span className="k-caption muted">{t("Installed")} ✓</span>;
  };

  const saveSources = (list: string[]) => onSetRepositories(list).then(() => { setSourceError(null); setLoading(true); load(); return true; }, (e) => { setSourceError(translateMessage(errorMessage(e))); return false; });

  if (page) {
    const installedCount = items.filter((i) => i.kind === "plugin" && i.installed !== null).length;
    const cards = items
      .filter((i) => view === "browse" ? !!i.entry : view === "installed" ? i.kind === "plugin" && i.installed !== null : i.kind === view)
      .filter((i) => !only || (i.kind === "plugin" && i.type === only))
      .filter((i) => !wanted || `${i.name} ${i.description}`.toLowerCase().includes(wanted))
      .sort((a, b) => a.name.localeCompare(b.name));
    const heading = { installed: t("Installed"), browse: t("Browse"), module: t("Modules") }[view];
    const nav = (id: View, label: string, count?: number) => (
      <button type="button" className={`list-item${view === id ? " is-selected" : ""}`} aria-current={view === id ? "true" : undefined} onClick={() => { setView(id); if (id === "module") setOnly(null); }}>
        <span>{label}</span>{count !== undefined && <span className="muted">{count}</span>}
      </button>
    );
    const card = (item: Item) => {
      const plugin = item.plugin;
      const update = item.installed !== null && !!item.installed && item.kind !== "module" && !!item.entry?.version && newer(item.entry.version, item.installed);
      const removable = item.installed !== null && (item.kind === "plugin" || (item.kind === "script" && !!item.entry && item.installed !== ""));
      return (
        <li key={`${item.kind} ${item.name}`} className="extras-card">
          <div className="extras-card-title">
            <SparkIcon /><h2><bdi>{item.name}</bdi></h2>
            {item.type && <span className="extras-badge">{item.kind === "plugin" ? kindName(item.type) : item.type}</span>}
          </div>
          <p className="k-caption muted" dir="auto">{item.description || t("No description.")}</p>
          <p className="k-caption muted">{[update ? t("Catalogue version {version}", { version: item.entry!.version }) : "", item.entry?.minKernest ? t("Needs Kernest {version} or newer.", { version: item.entry.minKernest }) : ""].filter(Boolean).join(" · ")}</p>
          <div className="extras-card-foot">
            {plugin && <label className="extras-switch"><input type="checkbox" role="switch" className="switch" checked={plugin.enabled} aria-label={t("Use {name}", { name: item.name })} onChange={(e) => onSetEnabled(item.name, e.target.checked)} /><span>{plugin.enabled ? t("On") : t("Off")}</span></label>}
            {(item.installed === null || update) && <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void install(item)}>{busy === item.name ? t("Installing…") : update ? t("Update") : t("Install")}</button>}
            {!plugin && item.installed !== null && !update && <span className="k-caption muted">{t("Installed")} ✓</span>}
            <span className="spacer" />
            {(removable || item.entry?.homepage) && (
              <details className="extras-more" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
                <summary className="icon-btn" aria-label={t("More for {name}", { name: item.name })}>⋯</summary>
                <div>
                  {item.entry?.homepage && <button type="button" className="btn btn-secondary btn-sm" onClick={() => openExternal(item.entry!.homepage).catch(fail)}>{t("Website")}</button>}
                  {removable && <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => void remove(item)}>{t("Remove")}</button>}
                </div>
              </details>
            )}
          </div>
        </li>
      );
    };
    return (
      <div className="extras-page">
        <nav className="extras-nav" aria-label={t("Extras")}>
          <h1>{t("Extras")}</h1>
          <input className="text-input" type="search" placeholder={t("Find a plug-in")} aria-label={t("Find a plug-in")} value={query} onChange={(e) => setQuery(e.target.value)} />
          {nav("installed", t("Installed"), installedCount)}
          {nav("browse", t("Browse"))}
          <button type="button" className="list-item" onClick={page.onScripts}><span>{t("Scripts")}</span></button>
          {nav("module", t("Modules"))}
          <p className="k-caption muted">{t("Show only")}</p>
          {KINDS.map((k) => <button key={k} type="button" className={`list-item${only === k ? " is-selected" : ""}`} aria-pressed={only === k} onClick={() => { setOnly(only === k ? null : k); if (view === "module") setView("installed"); }}>{kindsName(k)}</button>)}
          <button type="button" className="btn btn-link extras-folder" disabled={!isTauri} onClick={onOpenPluginsFolder}>{t("Open folder")}</button>
        </nav>
        <div className="extras-main">
          <header className="extras-head">
            <div><h1>{heading}</h1><p className="k-caption muted">{t("Add to what Kernest can do")}</p></div>
            <span className="spacer" />
            <button type="button" className="btn btn-secondary" disabled={!isTauri} onClick={page.onInstallFile}>{t("Install from file…")}</button>
            <button type="button" className="btn btn-primary" onClick={() => setView("browse")}>{t("Browse")}</button>
          </header>
          {loading && <output className="k-caption muted">{t("Reading the catalogue…")}</output>}
          {problems.map((p) => <p key={p} className="notice notice-warning k-label">⚠ {translateMessage(p)}</p>)}
          {error && <p className="notice notice-danger k-label" role="alert">{error}</p>}
          <ul className="extras-grid" aria-label={heading}>
            {cards.map(card)}
            {view === "installed" && <li className="extras-drop">{t("Drop a plug-in here")}</li>}
            {view !== "installed" && cards.length === 0 && !loading && <li className="k-caption muted">{t("Nothing here.")}</li>}
          </ul>
          <section className="extras-box" aria-labelledby="extras-where">
            <h2 id="extras-where">{t("Where they appear")}</h2>
            <dl className="extras-places">{KINDS.map((k) => <div key={k}><dt className="extras-badge">{kindName(k)}</dt><dd>{kindPlace(k)}</dd></div>)}</dl>
          </section>
          <section className="extras-box" aria-labelledby="extras-sources">
            <h2 id="extras-sources">{t("Sources")}</h2>
            <p className="k-caption muted">{t("Add only sources you trust. A plug-in can change your font and run code.")}</p>
            {repositories.map((r) => (
              <div key={r} className="extras-source"><bdi dir="ltr" className="k-code">{r}</bdi><button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: r })} title={t("Remove from list")} onClick={() => void saveSources(repositories.filter((x) => x !== r))}><CloseIcon size={12} /></button></div>
            ))}
            <form className="extras-add" onSubmit={(e) => { e.preventDefault(); if (source.trim()) void saveSources([...repositories, source.trim()]).then((ok) => { if (ok) setSource(""); }); }}>
              <input className="text-input k-code" dir="ltr" placeholder="https://" aria-label={t("Source address")} value={source} spellCheck={false} onChange={(e) => setSource(e.target.value)} />
              <button type="submit" className="btn btn-secondary" disabled={!source.trim()}>{t("Add source")}</button>
            </form>
            {sourceError && <p className="notice notice-danger k-label" role="alert">{sourceError}</p>}
            <p className="k-caption muted">{t("Kernest goes online for the list only while this page is open.")}</p>
          </section>
          <section className="extras-box" aria-labelledby="extras-own">
            <h2 id="extras-own">{t("Make your own")}</h2>
            <div className="extras-own">
              <p className="k-caption muted">{t("Start from a template for each kind.")}</p>
              <button type="button" className="btn btn-secondary" disabled={!isTauri} onClick={() => backend.openTemplatesFolder().catch(fail)}>{t("Templates")}</button>
            </div>
            <details className="extras-log">
              <summary>{t("More")}</summary>
              <label className="check-row">
                <input type="checkbox" checked={log} onChange={(e) => { setLog(e.target.checked); setLogScripts(e.target.checked); }} />
                <span className="k-body">{t("Also write script and plug-in output to the log file")}</span>
              </label>
            </details>
          </section>
        </div>
      </div>
    );
  }

  const segment = <T extends string>(value: T, current: T, pick: (v: T) => void, label: string) => (
    <button key={value} type="button" aria-pressed={current === value} className={`segment${current === value ? " is-selected" : ""}`} onClick={() => pick(value)}>{label}</button>
  );

  return (
    <div className="scrim" role="presentation">
      <dialog open className="dialog plugin-manager dialog-native" aria-modal="true" aria-labelledby="plugin-manager-title">
        <header className="dialog-header">
          <h2 id="plugin-manager-title" className="k-subtitle">{t("Plugin Manager")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <div className="row plugin-manager-filters">
            <fieldset className="segmented" aria-label={t("Show")}>
              {segment<Shown>("all", shown, setShown, t("All"))}
              {segment<Shown>("installed", shown, setShown, t("Installed"))}
              {segment<Shown>("not", shown, setShown, t("Not installed"))}
            </fieldset>
            <fieldset className="segmented" aria-label={t("Kind")}>
              {segment<Kind>("plugin", kind, setKind, t("Plug-ins"))}
              {segment<Kind>("script", kind, setKind, t("Scripts"))}
              {segment<Kind>("module", kind, setKind, t("Modules"))}
            </fieldset>
            <input className="text-input" type="search" placeholder={t("Search")} aria-label={t("Search")} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {loading && <output className="k-caption muted">{t("Reading the catalogue…")}</output>}
          {problems.map((p) => <p key={p} className="notice notice-warning k-label">⚠ {translateMessage(p)}</p>)}
          <div className="plugin-manager-panes">
            <ul className="plugin-manager-list" aria-label={t("Plug-ins")}>
              {rows.map((item) => (
                <li key={item.name} className={current?.name === item.name ? "is-selected" : ""}>
                  <button type="button" className="plugin-manager-row" aria-pressed={current?.name === item.name} onClick={() => setPicked(item.name)}>
                    <span className="k-body">{item.name}</span>
                    {item.type && <span className="k-caption muted">{pluginType(item.type)}</span>}
                  </button>
                  {action(item)}
                </li>
              ))}
              {rows.length === 0 && !loading && <li className="k-caption muted">{t("Nothing here.")}</li>}
            </ul>
            <section className="plugin-manager-detail" aria-label={t("Description")}>
              {current && (
                <>
                  <h3 className="k-body-strong">{current.name}</h3>
                  <p className="k-caption muted">{[current.installed ? t("Installed version {version}", { version: current.installed }) : "", current.entry?.version ? t("Catalogue version {version}", { version: current.entry.version }) : ""].filter(Boolean).join(" · ")}</p>
                  <p className="k-body">{current.description || t("No description.")}</p>
                  {current.entry?.minKernest && <p className="k-caption muted">{t("Needs Kernest {version} or newer.", { version: current.entry.minKernest })}</p>}
                  {current.entry?.homepage && <button type="button" className="btn btn-secondary btn-sm" onClick={() => openExternal(current.entry!.homepage).catch(fail)}>{t("Website")}</button>}
                  {current.plugin && (
                    <label className="check-row">
                      <input type="checkbox" checked={current.plugin.enabled} onChange={(e) => onSetEnabled(current.name, e.target.checked)} />
                      <span className="k-body">{t("Enabled")}</span>
                    </label>
                  )}
                </>
              )}
            </section>
          </div>
          {error && <p className="notice notice-danger k-label" role="alert">{error}</p>}
          <label className="field">
            <span className="k-label">{t("Repositories — extra repository (one address per line)")}</span>
            <textarea className="text-input plugin-manager-repos" rows={2} value={extra} spellCheck={false} onChange={(e) => setExtra(e.target.value)}
              onBlur={() => { if (extra.trim() !== repositories.join("\n")) onSetRepositories(extra.split("\n")).then(() => { setError(null); setLoading(true); load(); }, fail); }} />
            <span className="k-caption muted">{t("Whoever runs a repository decides what its plug-ins do. Add only ones you trust.")}</span>
          </label>
          <label className="check-row">
            <input type="checkbox" checked={log} onChange={(e) => { setLog(e.target.checked); setLogScripts(e.target.checked); }} />
            <span className="k-body">{t("Also write script and plug-in output to the log file")}</span>
          </label>
          <div className="row">
            <span className="k-caption muted">{t("Drag a plug-in onto the window to install it. It is ready at once.")}</span>
            <span className="spacer" />
            <button type="button" className="btn btn-secondary btn-sm" disabled={!isTauri} onClick={() => backend.openTemplatesFolder().catch(fail)}>{t("Plug-in templates")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!isTauri} onClick={onOpenPluginsFolder}>{t("Open Plugins Folder")}</button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
