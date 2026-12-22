import { useEffect, useMemo, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { backend, type FontInfo, type Location } from "./lib/backend";
import { findAll, findNext, replaceAll, replaceAt } from "./lib/findReplace";
import { loadGroups, onSamplesChanged, sampleText } from "./lib/samples";
import { PREVIEW_EVENTS, type PreviewFontState } from "./lib/previewEvents";
import { t, tn } from "./lib/i18n";

const KEY = "kernest.textPreview";
interface Saved { text: string; size: number; vertical: boolean; rtl: boolean }

function load(): Saved {
  const base: Saved = { text: "", size: 18, vertical: false, rtl: false };
  try {
    return { ...base, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>) };
  } catch {
    return base;
  }
}

/**
 * SMO-485 · Window › Text Preview (Handbook 3.10.3): long passages in the font as it
 * would export, shaped by the web view's text engine. Characters the font lacks use
 * a system font.
 */
export function TextPreviewWindow() {
  const [saved, setSaved] = useState(load);
  const set = (part: Partial<Saved>) => setSaved((old) => ({ ...old, ...part }));
  const { text, size, vertical, rtl } = saved;
  useEffect(() => {
    const id = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* too long to keep */ } }, 400);
    return () => clearTimeout(id);
  }, [saved]);

  // The main window says when the font changes.
  const [{ version, glyph }, setFontState] = useState<PreviewFontState>({ version: 0, glyph: null });
  useEffect(() => {
    let off: (() => void) | undefined;
    let live = true;
    listen<PreviewFontState>(PREVIEW_EVENTS.font, (e) => setFontState(e.payload)).then((u) => {
      if (live) { off = u; emit(PREVIEW_EVENTS.ready); } else u();
    });
    return () => { live = false; off?.(); };
  }, []);

  const [info, setInfo] = useState<FontInfo | null>(null);
  useEffect(() => { backend.fontInfo().then(setInfo, () => setInfo(null)); }, [version]);
  // "m:<id>" a master, "i:<name>" an instance.
  const [style, setStyle] = useState("");
  const master = info?.masters.find((m) => `m:${m.id}` === style) ?? info?.masters[0];
  const instance = info?.instances.find((i) => `i:${i.name}` === style);
  const masterId = master?.id;
  const location: Location | undefined = instance?.location;
  const at = JSON.stringify(location ?? null);

  const [family, setFamily] = useState("");
  const [error, setError] = useState("");
  const face = useRef<FontFace | null>(null);
  const builds = useRef(0);
  useEffect(() => {
    if (!masterId) return;
    let live = true;
    const id = setTimeout(() => {
      const name = `kernest-preview-${++builds.current}`;
      backend.previewFontBytes(masterId, JSON.parse(at) ?? undefined)
        .then((bytes) => new FontFace(name, bytes).load())
        .then((loaded) => {
          if (!live) return;
          if (face.current) document.fonts.delete(face.current);
          document.fonts.add(loaded);
          face.current = loaded;
          setFamily(name);
          setError("");
        })
        .catch((e) => { if (live) setError(String(e)); });
    }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [masterId, at, version]);
  useEffect(() => { document.title = t("Text Preview"); }, []);

  const [pinned, setPinned] = useState(false);
  const togglePin = () => {
    const next = !pinned;
    getCurrentWindow().setAlwaysOnTop(next).then(() => setPinned(next), () => {});
  };

  const [groups, setGroups] = useState(loadGroups);
  useEffect(() => onSamplesChanged(() => setGroups(loadGroups())), []);
  const insertGroup = async (i: number) => {
    // A font that can't be read leaves the glyph codes out.
    const glyphs = await backend.fontView(masterId).then((v) => v.glyphs, () => []);
    const chars = new Map(glyphs.flatMap((g) => (g.character ? [[g.name, g.character] as const] : [])));
    const lines = groups[i].strings.map((s) => sampleText(s, chars, glyph)).join("\n");
    setSaved((old) => ({ ...old, text: old.text ? `${old.text}\n${lines}` : lines }));
  };

  // What is being typed in the size field, which may not be a size yet.
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);

  const area = useRef<HTMLTextAreaElement>(null);
  const [searching, setSearching] = useState(false);
  const findBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (searching) findBox.current?.focus(); }, [searching]);
  const [query, setQuery] = useState("");
  const [by, setBy] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [regex, setRegex] = useState(false);
  const options = useMemo(() => ({ matchCase, regex }), [matchCase, regex]);
  const matches = useMemo(() => (searching ? findAll(text, query, options).length : 0), [searching, text, query, options]);
  const select = (from: number) => {
    const hit = findNext(text, query, options, from);
    const el = area.current;
    if (!hit || !el) return;
    // Focusing after the selection is set scrolls it into view.
    el.blur();
    el.setSelectionRange(hit[0], hit[1]);
    el.focus();
  };
  const replaceOne = () => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: from, selectionEnd: to } = el;
    const hit = findNext(text, query, options, from);
    if (!hit || hit[0] !== from || hit[1] !== to) return select(from);
    set({ text: replaceAt(text, query, by, options, from) });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); setSearching(true); }
      if (e.key === "Escape") setSearching(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = (on: boolean, label: string, flip: () => void, title?: string) => (
    <button type="button" className={`btn btn-secondary btn-sm${on ? " is-on" : ""}`} aria-pressed={on} onClick={flip} title={title}>{label}</button>
  );

  return (
    <div className="proof-window">
      <div className="toolbar" role="toolbar" aria-label={t("Text Preview")}>
        <select className="select" aria-label={t("Style")} value={instance ? style : `m:${masterId ?? ""}`} onChange={(e) => setStyle(e.target.value)}>
          <optgroup label={t("Masters")}>{info?.masters.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name}</option>)}</optgroup>
          {!!info?.instances.length && <optgroup label={t("Instances")}>{info.instances.map((i) => <option key={i.name} value={`i:${i.name}`}>{i.name}</option>)}</optgroup>}
        </select>
        <input className="text-input proof-size" type="number" min={6} max={400} value={sizeDraft ?? size} aria-label={t("Size")}
          onChange={(e) => {
            setSizeDraft(e.target.value);
            const n = Number(e.target.value);
            if (n >= 6 && n <= 400) set({ size: n });
          }}
          onBlur={() => setSizeDraft(null)} />
        <select className="select" aria-label={t("Insert sample strings")} value="" onChange={(e) => e.target.value && insertGroup(Number(e.target.value))}>
          <option value="">{t("Sample group…")}</option>
          {groups.map((g, i) => <option key={i} value={i}>{g.name}</option>)}
        </select>
        {toggle(searching, t("Find"), () => setSearching(!searching), "Ctrl+F")}
        {toggle(vertical, t("Vertical"), () => set({ vertical: !vertical }))}
        {toggle(rtl, t("Right to left"), () => set({ rtl: !rtl }))}
        <span className="spacer" />
        {toggle(pinned, t("Keep on Top"), togglePin, t("Keep this window in front of the main window"))}
      </div>
      {searching && (
        <div className="toolbar">
          <input ref={findBox} className="text-input" value={query} aria-label={t("Find")} placeholder={t("Find")} spellCheck={false}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") select(area.current?.selectionEnd ?? 0); }} />
          <input className="text-input" value={by} aria-label={t("Replace with")} placeholder={t("Replace with")} spellCheck={false} onChange={(e) => setBy(e.target.value)} />
          <button type="button" className="btn btn-secondary btn-sm" disabled={!matches} onClick={() => select(area.current?.selectionEnd ?? 0)}>{t("Next")}</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!matches} onClick={replaceOne}>{t("Replace")}</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!matches} onClick={() => set({ text: replaceAll(text, query, by, options) })}>{t("Replace All")}</button>
          {toggle(matchCase, t("Match case"), () => setMatchCase(!matchCase))}
          {toggle(regex, t("Pattern"), () => setRegex(!regex), t("Search by regular expression, such as \\s for spaces or \\d for digits"))}
          <output className="k-caption muted">{query ? tn(matches, "{n} match", "{n} matches") : ""}</output>
        </div>
      )}
      {error && <p className="k-caption proof-error" role="alert">{error}</p>}
      {!info && <p className="k-caption muted">{t("Open a font in the main window to preview text in it.")}</p>}
      <textarea ref={area} className={`proof-text${vertical ? " is-vertical" : ""}`} value={text} dir={rtl ? "rtl" : "ltr"} spellCheck={false}
        aria-label={t("Preview text")} placeholder={t("Type or paste text")}
        style={{ fontFamily: info && family ? `"${family}"` : undefined, fontSize: size }}
        onChange={(e) => set({ text: e.target.value })} />
    </div>
  );
}
