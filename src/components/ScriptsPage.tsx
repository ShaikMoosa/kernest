import { ContextMenu } from "./ContextMenu";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { backend, errorMessage, isTauri, type OutputLine, type PythonInfo, type PythonModule, type ScriptEntry } from "../lib/backend";
import { askUser } from "../lib/confirm";
import { baseName, pickScript, pickScriptSavePath } from "../lib/desktop";
import { logScripts, setLogScripts } from "../lib/scriptConsole";
import { highlight } from "../lib/scriptHighlight";
import { scriptActionId } from "../lib/shortcuts";
import { t, tn, translateMessage } from "../lib/i18n";

interface Props {
  visible: boolean;
  scripts: ScriptEntry[];
  shortcuts: Record<string, string>;
  output: OutputLine[];
  running: boolean;
  error: string | null;
  /** Whether the last run changed the font; null before one finishes. */
  changed: boolean | null;
  /** Every glyph, and those selected when the page was opened. */
  allGlyphs: string[];
  selected: string[];
  onRun: (run: { code?: string; path?: string }, glyphs: string[]) => void;
  onStop: () => void;
  onReload: () => void;
  onOpenFolder: () => void;
  onShortcuts: () => void;
  onPythonSettings: () => void;
  onPlugins: (view: "installed" | "browse" | "module") => void;
}

/** Shown in the empty module box: many font scripts need it. */
const SUGGESTED = "fontTools";

/** The macro panel's code, so both keep the same draft. */
const DRAFT_KEY = "kernest.macro";
const FILE_KEY = "kernest.scriptFile";

/** A script file in the editor, with what is on disk. */
interface Opened {
  path: string;
  code: string;
  saved: string;
  /** Run without asking: it is in the Scripts folder, or was already agreed to. */
  trusted: boolean;
}

const read = (key: string) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* the editor still works */ }
};
const loadOpened = (): Opened | null => {
  try {
    const o = JSON.parse(read(FILE_KEY) ?? "null");
    return o && typeof o.path === "string" ? { ...o, trusted: false } : null;
  } catch {
    return null;
  }
};

const examples = () => [
  { label: t("List letters without Unicode"), code: `# ${t("Letters with no Unicode value")}\nfor name in font.selected_glyphs:\n    if not font.glyphs[name].unicodes:\n        print(name)\n` },
  { label: t("Round every width to 10"), code: "for name in font.selected_glyphs:\n    for layer in font.glyphs[name].layers:\n        layer.width = round(layer.width / 10) * 10\n" },
  { label: t("List empty letters"), code: "for name in font.selected_glyphs:\n    if not any(layer.shapes for layer in font.glyphs[name].layers):\n        print(name)\n" },
];

const inFolder = (path: string, folder: string) => path.replace(/\//g, "\\").toLowerCase().startsWith(`${folder.replace(/\//g, "\\").toLowerCase()}\\`);

/** The Scripts page: write, run and keep scripts (SMO-542). */
export function ScriptsPage({ visible, scripts, shortcuts, output, running, error, changed, allGlyphs, selected, onRun, onStop, onReload, onOpenFolder, onShortcuts, onPythonSettings, onPlugins }: Props) {
  const [draft, setDraft] = useState(() => read(DRAFT_KEY) ?? "");
  const [opened, setOpened] = useState<Opened | null>(loadOpened);
  const [query, setQuery] = useState("");
  const [whole, setWhole] = useState(true);
  const [python, setPython] = useState<PythonInfo | null>(null);
  const [modules, setModules] = useState<PythonModule[]>([]);
  const [module, setModule] = useState("");
  const [installing, setInstalling] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [log, setLog] = useState(logScripts);
  /** A script's "⋯" menu. */
  const [assign, setAssign] = useState<{ x: number; y: number; name: string } | null>(null);
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const console_ = useRef<HTMLDivElement>(null);
  const code = opened ? opened.code : draft;
  const edited = !!opened && opened.code !== opened.saved;
  const glyphs = whole ? allGlyphs : selected;
  const fail = (e: unknown) => setProblem(translateMessage(errorMessage(e)));

  useEffect(() => { write(DRAFT_KEY, draft); }, [draft]);
  useEffect(() => { write(FILE_KEY, opened ? JSON.stringify(opened) : null); }, [opened]);
  useEffect(() => {
    if (!visible) return;
    backend.pythonInfo().then(setPython, () => setPython(null));
    backend.listPythonModules().then(setModules, fail);
  }, [visible]);
  useEffect(() => {
    const el = console_.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output, error, running, changed]);

  const change = (next: string) => (opened ? setOpened({ ...opened, code: next }) : setDraft(next));
  const show = (next: Opened | null) => {
    setOpened(next);
    setProblem(null);
    setNotice(null);
    setScroll({ x: 0, y: 0 });
  };
  /** Asks before unsaved changes to a file are dropped. */
  const leave = async () => !edited || askUser({ title: t("Discard your changes?"), message: t("{file} has changes that are not saved.", { file: baseName(opened!.path) }), okLabel: t("Discard"), danger: true });

  /** Reads the open file again. True when it had changed outside Kernest. */
  async function refresh(): Promise<boolean> {
    if (!opened) return false;
    const { path, saved } = opened;
    let disk: string;
    try { disk = await backend.readScript(path); } catch { return false; }
    if (disk === saved) { setNotice(null); return false; }
    // Unsaved typing stays; Save asks before it writes over the other change.
    if (edited) setNotice(t("This file changed outside Kernest. Saving will ask before writing over it."));
    else {
      setOpened((o) => (o && o.path === path && o.code === saved ? { path, code: disk, saved: disk, trusted: false } : o));
      setNotice(t("This file changed outside Kernest, so it was read again."));
    }
    return true;
  }
  // Coming back to the page, or to Kernest from another editor.
  const look = useEffectEvent(() => { refresh(); });
  useEffect(() => {
    if (!visible) return;
    look();
    const onFocus = () => look();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [visible]);

  async function load(path: string) {
    if (opened?.path === path) { await refresh(); return; }
    if (!(await leave())) return;
    try {
      const [text, folder] = await Promise.all([backend.readScript(path), backend.scriptsFolder()]);
      show({ path, code: text, saved: text, trusted: inFolder(path, folder) });
    } catch (e) {
      fail(e);
    }
  }

  async function save() {
    try {
      const path = opened?.path ?? (await pickScriptSavePath(await backend.scriptsFolder()));
      if (!path) return;
      if (opened) {
        const disk = await backend.readScript(path).catch(() => null);
        if (disk !== null && disk !== opened.saved && disk !== code && !(await askUser({ title: t("Save over the outside change?"), message: t("{file} changed outside Kernest since you opened it.", { file: baseName(path) }), okLabel: t("Save over it"), danger: true }))) return;
      }
      await backend.writeScript(path, code);
      // What is saved is what you can see, so running it needs no second question.
      show({ path, code, saved: code, trusted: true });
      onReload();
    } catch (e) {
      fail(e);
    }
  }

  async function run() {
    if (running || !code.trim()) return;
    setProblem(null);
    if (!opened || edited) {
      onRun({ code }, glyphs);
      return;
    }
    // What runs is what you see: show a changed file before running it.
    if (await refresh()) return;
    if (!opened.trusted) {
      const folder = await backend.scriptsFolder();
      if (!inFolder(opened.path, folder) && !(await askUser({ title: t("Run Script"), message: t("This script is outside your Scripts folder. It can change your font and run any code on your computer. Run it?"), okLabel: t("Run"), danger: true }))) return;
      setOpened({ ...opened, trusted: true });
    }
    onRun({ path: opened.path }, glyphs);
  }

  async function example(next: string) {
    if (opened) {
      if (!(await leave())) return;
    } else if (draft.trim() && !examples().some((e) => e.code === draft) && !(await askUser({ title: t("Replace your script?"), message: t("The example takes the place of the new script you have written."), okLabel: t("Replace"), danger: true }))) {
      return;
    }
    show(null);
    setDraft(next);
  }

  function install(e: React.FormEvent) {
    e.preventDefault();
    if (!module.trim() || installing) return;
    setInstalling(true);
    setProblem(null);
    backend.installPythonModule(module.trim()).then((list) => { setModules(list); setModule(""); }, fail).finally(() => setInstalling(false));
  }

  const wanted = query.trim().toLowerCase();
  const found = scripts.filter((s) => !wanted || `${s.folder} ${s.name} ${s.doc ?? ""}`.toLowerCase().includes(wanted));
  const nav = (label: string, onClick: () => void, on = false) => <button type="button" className={`list-item${on ? " is-selected" : ""}`} aria-current={on ? "true" : undefined} onClick={onClick}>{label}</button>;
  const lines = code.split("\n").length;
  const move = { transform: `translate(${-scroll.x}px, ${-scroll.y}px)` };
  const title = opened ? baseName(opened.path) : t("New script");

  return (
    <div className="scripts-page" hidden={!visible} onKeyDown={(e) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey) return;
      if (e.key === "Enter") { e.preventDefault(); run(); }
      else if (e.key.toLowerCase() === "s") { e.preventDefault(); e.stopPropagation(); save(); }
    }}>
      <nav className="extras-nav" aria-label={t("Extras")}>
        <h1>{t("Extras")}</h1>
        <input className="text-input" type="search" placeholder={t("Find a script")} aria-label={t("Find a script")} value={query} onChange={(e) => setQuery(e.target.value)} />
        {nav(t("Installed"), () => onPlugins("installed"))}
        {nav(t("Browse"), () => onPlugins("browse"))}
        {nav(t("Scripts"), () => {}, true)}
        {nav(t("Modules"), () => onPlugins("module"))}
        <p className="k-caption muted">{t("My scripts")}</p>
        {nav(t("New script"), async () => { if (await leave()) show(null); }, !opened)}
        {found.map((s) => (
          <div key={s.path} className="scripts-mine" title={s.doc ?? undefined}>
            <button type="button" className={`list-item${opened?.path === s.path ? " is-selected" : ""}`} aria-current={opened?.path === s.path ? "true" : undefined} onClick={() => load(s.path)}><bdi>{s.folder ? `${s.folder} / ${s.name}` : s.name}</bdi></button>
            {shortcuts[scriptActionId(s)] && <span className="k-caption muted" dir="ltr">{shortcuts[scriptActionId(s)]}</span>}
            <button type="button" className="icon-btn" aria-haspopup="menu" aria-label={t("More for {name}", { name: s.name })} title={t("More for {name}", { name: s.name })}
              onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); setAssign({ x: box.left, y: box.bottom, name: s.name }); }}>⋯</button>
          </div>
        ))}
        {scripts.length === 0 && <p className="k-caption muted">{t("No scripts in the Scripts folder yet.")}</p>}
        {assign && <ContextMenu x={assign.x} y={assign.y} label={assign.name} onClose={() => setAssign(null)} items={[{ label: t("assign…"), onSelect: onShortcuts }]} />}
        <div className="scripts-foot">
          <button type="button" className="btn btn-link" disabled={!isTauri} onClick={onOpenFolder}>{t("Open folder")}</button>
          <button type="button" className="btn btn-link" onClick={onReload}>{t("Reload")}</button>
        </div>
      </nav>
      <div className="scripts-main">
        <header className="extras-head">
          <div><h1><bdi>{title}</bdi>{edited && <span aria-label={t("unsaved changes")}> •</span>}</h1><p className="k-caption muted">{t("Python. Each run is one step to undo.")}</p></div>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" disabled={!isTauri} onClick={async () => { const path = await pickScript(); if (path) load(path); }}>{t("Open file…")}</button>
          <button type="button" className="btn btn-secondary" disabled={!isTauri || !code.trim()} onClick={save}>{t("Save")}</button>
          {running
            ? <button type="button" className="btn btn-primary" onClick={onStop}>{t("Stop")}</button>
            : <button type="button" className="btn btn-primary" disabled={!code.trim()} title={t("Ctrl+Enter runs")} onClick={run}>{t("Run")}</button>}
        </header>
        {notice && <p className="notice notice-warning k-label" role="status">{notice}</p>}
        {problem && <p className="notice notice-danger k-label" role="alert">{problem}</p>}
        <div className="scripts-editor" dir="ltr">
          <div className="scripts-numbers" aria-hidden="true"><div style={{ transform: `translateY(${-scroll.y}px)` }}>{Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}</div></div>
          <div className="scripts-code">
            <pre aria-hidden="true" style={move}>{highlight(code).map((p, i) => (p.kind ? <span key={i} className={`is-${p.kind}`}>{p.text}</span> : p.text))}</pre>
            <textarea value={code} wrap="off" spellCheck={false} aria-label={t("Python code")} placeholder={t("font.glyphs['A'].layers[font.master_id].width = 600")}
              onChange={(e) => change(e.target.value)} onScroll={(e) => setScroll({ x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop })} />
          </div>
        </div>
        <div className="scripts-output" ref={console_} role="log" aria-live="polite" aria-label={t("Output")}>
          <div className="is-status" dir="auto">{t("Output")}</div>
          {output.map((line, i) => <div key={i} className={line.stream === "stderr" ? "is-stderr" : undefined} dir="auto">{line.text}</div>)}
          {running && <div className="is-status" dir="auto">{t("Running…")}</div>}
          {error && <div className="is-stderr" dir="auto">{error}</div>}
          {!running && !error && changed !== null && <div className="is-status" dir="auto">{changed ? t("Finished. The font was changed.") : t("Finished. Nothing was changed.")}</div>}
        </div>
      </div>
      <aside className="scripts-side">
        <section>
          <h2>{t("Run on")}</h2>
          <fieldset className="segmented" aria-label={t("Run on")}>
            <button type="button" className={`segment${whole ? " is-selected" : ""}`} aria-pressed={whole} onClick={() => setWhole(true)}>{t("Whole font")}</button>
            <button type="button" className={`segment${whole ? "" : " is-selected"}`} aria-pressed={!whole} disabled={selected.length === 0} onClick={() => setWhole(false)}>{t("Selection")}</button>
          </fieldset>
          <p className="k-caption muted">{tn(glyphs.length, "{n} glyph", "{n} glyphs")}</p>
        </section>
        <section>
          <h2>{t("Examples")}</h2>
          {examples().map((e) => <button key={e.label} type="button" className="btn btn-secondary scripts-wide" onClick={() => example(e.code)}>{e.label}</button>)}
        </section>
        <section>
          <h2>{t("Python")}</h2>
          <div className="scripts-row">
            <span className="k-caption">{python ? (python.bundled ? t("Built in") : `Python ${python.version ?? ""}`) : ""}</span>
            <span className={`extras-badge${python?.version ? " is-ready" : ""}`} title={python?.path}>{python?.version ? t("Ready") : t("Not found")}</span>
          </div>
          <button type="button" className="btn btn-secondary scripts-wide" onClick={onPythonSettings}>{t("Use another Python…")}</button>
        </section>
        <section>
          <h2>{t("Modules")}</h2>
          <form className="scripts-row" onSubmit={install}>
            <input className="text-input k-code" dir="ltr" placeholder={SUGGESTED} aria-label={t("Module name")} spellCheck={false} value={module} onChange={(e) => setModule(e.target.value)} />
            <button type="submit" className="btn btn-secondary" disabled={!module.trim() || installing}>{installing ? t("Installing…") : t("Install")}</button>
          </form>
          {modules.length > 0 && <ul className="scripts-modules">{modules.map((m) => <li key={m.name}><bdi dir="ltr">{m.name} {m.version}</bdi></li>)}</ul>}
          <p className="k-caption muted">{t("Modules are downloaded from the Python Package Index. Install only ones you trust.")}</p>
        </section>
        <section>
          <h2>{t("Log")}</h2>
          <label className="scripts-row"><span className="k-caption">{t("Also write to a file")}</span><input type="checkbox" role="switch" className="switch" aria-checked={log} checked={log} onChange={(e) => { setLog(e.target.checked); setLogScripts(e.target.checked); }} /></label>
        </section>
      </aside>
    </div>
  );
}
