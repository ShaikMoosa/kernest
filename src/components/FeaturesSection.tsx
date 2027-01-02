import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { backend, type DocStatus, type FeatureSnippet, type FeaturesView } from "../lib/backend";
import { featureOutline, insertSnippet, moveItem } from "../lib/featureList";
import { t, translateMessage } from "../lib/i18n";
import { FeatureCards, featureBlock } from "./font/FeatureCards";
import { AddIcon } from "./Icons";
import { Segmented } from "./ui/Segmented";
import { FontHead } from "./font/FontPage";

/** Must match the line-height of .fea-gutter and .fea-area in app.css. */
const LINE_HEIGHT = 20;

interface Props {
  version: number;
  onChanged: (status: DocStatus) => void;
  onError: (e: unknown) => void;
  /** The cards, with the code one switch away. */
  cards: { masterId: string; unitsPerEm: number; onImport: () => void; find: string; onLoaded: () => void };
}

/** The token around `at` in `text`: $name, ${expr} or $[predicate]; null if none. */
export function tokenAt(text: string, at: number): string | null {
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  const nextBreak = text.indexOf("\n", at);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const line = text.slice(lineStart, lineEnd);
  const pos = at - lineStart;
  for (let i = line.lastIndexOf("$", pos); i >= 0; i = line.lastIndexOf("$", i - 1)) {
    let end = -1;
    const next = line[i + 1];
    if (next === "[" || next === "{") {
      const close = next === "[" ? "]" : "}";
      let depth = 0;
      for (let j = i + 1; j < line.length; j++) {
        if (line[j] === next) depth++;
        else if (line[j] === close && --depth === 0) { end = j + 1; break; }
      }
    } else {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i + 1));
      if (m) end = i + 1 + m[0].length;
    }
    if (end > 0 && pos >= i && pos <= end) return line.slice(i, end);
    if (i === 0) break;
  }
  return null;
}

/** Font Info · Features: automatic switches, generated code, and the hand-written editor. */
export function FeaturesSection({ version, onChanged, onError, cards }: Props) {
  const [mode, setMode] = useState<"cards" | "code">("cards");
  // The search during which Cards was chosen again, so it stays until the text changes.
  const [keptCards, setKeptCards] = useState("");
  const [view, setView] = useState<FeaturesView | null>(null);
  // The features arrive after the page is drawn, so a search has to look again.
  const onLoaded = cards.onLoaded;
  useEffect(() => { if (view) onLoaded?.(); }, [view, onLoaded]);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  // Draft while editing, kept in a ref so a toggle landing mid-edit doesn't lose it.
  const [draft, setDraftState] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const setDraft = (v: string | null) => { draftRef.current = v; setDraftState(v); };
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // Alt+click on a token ($padding, ${padding*2}, $[case == upper]) explains it.
  const [tokenInfo, setTokenInfo] = useState<{ token: string; text: string; error: boolean } | null>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  // SMO-24: the dragged automatic feature, the Snippets menu and Update's result.
  const [dragTag, setDragTag] = useState<string | null>(null);
  const [snippets, setSnippets] = useState<FeatureSnippet[] | null>(null);
  const [updated, setUpdated] = useState<string | null>(null);
  const snippetsRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Opening the menu puts focus on its first snippet, so it works from the keyboard.
  useEffect(() => {
    if (snippets) menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus();
  }, [snippets]);
  useEffect(() => {
    if (!snippets) return;
    const close = (e: MouseEvent) => { if (!snippetsRef.current?.contains(e.target as Node)) setSnippets(null); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [snippets]);

  const reload = useCallback(() => backend.features().then(
    (v) => { setView(v); setUnavailable(null); },
    (e) => setUnavailable(e instanceof Error ? e.message : String(e)),
  ), []);
  useEffect(() => { reload(); }, [reload, version]);

  const apply = async (task: () => Promise<FeaturesView>) => {
    try {
      const next = await task();
      setView(next);
      onChanged(next.status);
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };

  // The heading while the features can't be shown yet.
  const head = (
    <FontHead id="fi-features" title={t("Features")} subtitle={t("OpenType layout code. Code you write here replaces the generated feature with the same tag.")} />
  );
  if (unavailable) return <section className="fi-section" aria-labelledby="fi-features">{head}<p className="k-caption muted">{translateMessage(unavailable)}</p></section>;
  if (!view) return <section className="fi-section" aria-labelledby="fi-features">{head}<p className="k-caption muted">{t("Loading…")}</p></section>;

  const text = draft ?? view.text;
  const lineCount = text.split("\n").length;
  const outline = featureOutline(text);
  const jump = (line: number) => {
    const el = areaRef.current;
    if (!el) return;
    const ls = text.split("\n");
    let idx = 0;
    for (let i = 0; i < line - 1 && i < ls.length; i++) idx += ls[i].length + 1;
    el.focus();
    el.setSelectionRange(idx, idx + (ls[line - 1]?.length ?? 0));
    el.scrollTop = Math.max(0, (line - 1) * LINE_HEIGHT - el.clientHeight / 2);
    if (gutterRef.current) gutterRef.current.scrollTop = el.scrollTop;
  };
  const toggle = (tag: string, on: boolean) => {
    const next = on ? [...view.automatic, tag] : view.automatic.filter((x) => x !== tag);
    setUpdated(null);
    apply(() => backend.setAutomaticFeatures(next));
  };
  const builtIn = (tag: "kern" | "mark", on: boolean) => { setUpdated(null); apply(() => backend.setBuiltInFeature(tag, on)); };
  const reorder = (from: number, to: number) => {
    const next = moveItem(view.available, from, to);
    if (next.some((tag, i) => tag !== view.available[i])) { setUpdated(null); apply(() => backend.setFeatureOrder(next)); }
  };
  const update = async () => {
    const added = view.pending;
    if (await apply(() => backend.updateFeatures())) {
      setUpdated(added.length > 0 ? t("Switched on: {tags}.", { tags: added.join(", ") }) : t("Features are up to date."));
    }
  };
  const openSnippets = () => {
    if (snippets) { setSnippets(null); return; }
    backend.featureSnippets().then(setSnippets, onError);
  };
  const menuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { setSnippets(null); areaRef.current?.focus(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)")];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  };
  const insert = (code: string) => {
    const el = areaRef.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    const r = insertSnippet(text, at[0], at[1], code);
    setDraft(r.text);
    setSnippets(null);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(r.caret, r.caret); });
  };

  // Find a setting reaches the code view too: typing something only it holds shows it.
  const find = cards.find.trim().toLowerCase();
  if (keptCards && find !== keptCards) setKeptCards("");
  // What only the code view holds. The cards carry it too, so a search for it keeps the page.
  const codeOnly = [t("Snippets"), t("Update"), t("Automatic features, in the order they are written. Drag to reorder, or Alt+arrow keys."), t("Tokens and conditions (Alt+click a token to see what it stands for)"), t("Generated code"), view.generated, text]
    .join(" ").toLowerCase();
  // Chinese words are often two characters long.
  const shortest = /[\u3400-\u9fff]/.test(find ?? "") ? 2 : 3;
  const inCode = !!find && find.length >= shortest && find !== keptCards && codeOnly.includes(find);
  const shownMode = inCode ? "code" : mode;

  const bar = (
    <FontHead id="fi-features" title={t("Features")} subtitle={t("Clever things your font does while people type")}>
      <Segmented label={t("Feature view")} options={[{ value: "cards", label: t("Cards") }, { value: "code", label: t("Code") }]} value={shownMode} onChange={(next) => { setMode(next); setKeptCards(next === "cards" ? find ?? "" : ""); }} />
      <button type="button" className="btn btn-primary btn-sm" onClick={() => { setMode("code"); if (!snippets) openSnippets(); }}>
        <AddIcon size={14} /> {t("Feature")}
      </button>
    </FontHead>
  );
  if (shownMode === "cards") {
    return (
      <div className="ff-page" data-find={codeOnly}>
        {bar}
        {updated && <output className="k-caption muted">{updated}</output>}
        <FeatureCards view={view} text={text} masterId={cards.masterId} unitsPerEm={cards.unitsPerEm} version={version} onToggle={toggle} onBuiltIn={builtIn} onReorder={reorder} onUpdate={update} onImport={cards.onImport} draft={draft !== null}
          onCode={(at) => {
            setMode("code");
            if (at === "snippets") { if (!snippets) openSnippets(); return; }
            const first = outline.find((e) => e.kind === "class" || e.kind === "prefix");
            if (first) requestAnimationFrame(() => requestAnimationFrame(() => jump(first.line)));
          }}
          onEdit={(tag, code) => {
            // The block becomes hand-written code, which replaces the generated one.
            // An unapplied edit may hold the block already.
            if (!view.handwritten.includes(tag) && featureBlock(text, tag) === "") setDraft(`${text.trim() === "" ? "" : `${text.trimEnd()}\n\n`}${code}\n`);
            setMode("code");
          }} />
        {draft !== null && <p className="k-caption muted">{t("The code has changes you haven't applied. Open Code to apply or discard them.")}</p>}
      </div>
    );
  }

  return (
    <div className="ff-page">
    {bar}
    <section className="fi-section" aria-labelledby="fi-features">
      <div className="fea-toolbar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={update}
          title={view.pending.length > 0
            ? t("Switch on the automatic features the glyph names now allow: {tags}", { tags: view.pending.join(", ") })
            : t("Switch on the automatic features the glyph names now allow. Features you switched off stay off.")}>
          {t("Update")}{view.pending.length > 0 ? ` (${view.pending.length})` : ""}
        </button>
        <div className="fea-snippets" ref={snippetsRef}>
          <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" aria-expanded={snippets !== null} onClick={openSnippets}>{t("Snippets")} ▾</button>
          {snippets && (
            <div className="menu fea-snippet-menu" role="menu" tabIndex={-1} ref={menuRef} onKeyDown={menuKey}>
              {[...snippets].sort((a, b) => (a.group ?? "").localeCompare(b.group ?? "")).map((sn, i, all) => (
                <Fragment key={i}>
                  {sn.group && all[i - 1]?.group !== sn.group && <div className="k-caption muted fea-snippet-group" role="presentation">{sn.group}</div>}
                  <button type="button" role="menuitem" className="menu-item" disabled={!!sn.error}
                    title={sn.error ? translateMessage(sn.error) : sn.code}
                    onClick={() => insert(sn.code)}>
                    <span>{sn.source ? sn.title : translateMessage(sn.title)}</span>
                    {sn.source && <span className="menu-shortcut">{sn.error ? t("Can't read") : sn.source}</span>}
                  </button>
                </Fragment>
              ))}
              <button type="button" role="menuitem" className="menu-item" onClick={() => { setSnippets(null); backend.showSnippetFolder().catch(onError); }}>{t("Show snippet folder")}</button>
            </div>
          )}
        </div>
        {updated && <output className="k-caption muted">{updated}</output>}
      </div>
      {view.available.length === 0 && view.handwritten.length === 0 ? (
        <p className="k-caption muted">{t("No features yet. Name glyph alternates like a.ss01 or ligatures like f_i and they appear here.")}</p>
      ) : (
        <>
          {view.available.length > 0 && (
            <div className="fea-auto" aria-label={t("Automatic features, in the order they are written. Drag to reorder, or Alt+arrow keys.")}>
              {view.available.map((tag, i) => (
                <span key={tag} className={`check-row fea-auto-item${dragTag === tag ? " is-dragging" : ""}`}>
                  <input type="checkbox" aria-label={tag} title={t("Generate this feature from the glyph names")}
                    checked={view.automatic.includes(tag)} onChange={(e) => toggle(tag, e.target.checked)} />
                  <button type="button" className="fea-move" draggable
                    aria-label={t("Move {tag}", { tag })}
                    title={t("Drag to change the order, or press Alt with the arrow keys.")}
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", tag); e.dataTransfer.effectAllowed = "move"; setDragTag(tag); }}
                    onDragEnd={() => setDragTag(null)}
                    onDragOver={(e) => { if (dragTag) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } }}
                    onDrop={(e) => { e.preventDefault(); if (dragTag) reorder(view.available.indexOf(dragTag), i); setDragTag(null); }}
                    onKeyDown={(e) => {
                      if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                      e.preventDefault();
                      const back = e.key === "ArrowUp" || e.key === (document.dir === "rtl" ? "ArrowRight" : "ArrowLeft");
                      reorder(i, back ? i - 1 : i + 1);
                    }}>
                    <span className="fea-grip" aria-hidden="true">⋮⋮</span>
                    <span className="k-body fea-tag">{tag}</span>
                  </button>
                </span>
              ))}
            </div>
          )}
          {view.handwritten.length > 0 && (
            <p className="k-caption muted">{t("Written by hand: {tags}. Your code is used as-is.", { tags: view.handwritten.join(", ") })}</p>
          )}
          {view.generated !== "" && (
            <details className="fea-generated-wrap">
              <summary className="k-caption">{t("Generated code")}</summary>
              <pre className="fea-generated" dir="ltr">{view.generated}</pre>
            </details>
          )}
        </>
      )}
      <div className="fea-split">
      {outline.length > 0 && (
        <nav className="fea-outline" aria-label={t("Feature code outline")}>
          {([["prefix", t("Prefixes")], ["class", t("Classes")], ["feature", t("Features")]] as const).map(([kind, heading]) => {
            const list = outline.filter((e) => e.kind === kind);
            return list.length === 0 ? null : (
              <div key={kind}>
                <h3 className="k-caption muted">{heading}</h3>
                <ul>
                  {list.map((e) => {
                    const failed = view.diagnostics.some((d) => d.line >= e.line && d.line <= e.end);
                    return (
                      <li key={`${e.name}:${e.line}`}>
                        <button type="button" className={`fea-entry${failed ? " is-error" : ""}`} onClick={() => jump(e.line)}>
                          <code>{e.name}</code>
                          {failed && <span className="fea-entry-mark" title={t("Has an error")}>!<span className="sr-only">{t("Has an error")}</span></span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
      )}
      <div className="fea-editor" dir="ltr">
        <div className="fea-gutter" ref={gutterRef} aria-hidden="true">
          {Array.from({ length: lineCount }, (_, i) => <div key={i}>{i + 1}</div>)}
        </div>
        <textarea
          ref={areaRef}
          className="fea-area"
          aria-label={t("Feature code")}
          spellCheck={false}
          wrap="off"
          value={text}
          placeholder={"feature ss01 {\n  sub a by a.ss01;\n} ss01;"}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => {
            if (!e.altKey) return;
            const token = tokenAt(e.currentTarget.value, e.currentTarget.selectionStart);
            if (!token) { setTokenInfo(null); return; }
            backend.describeFeatureToken(token).then(
              (text) => setTokenInfo({ token, text, error: false }),
              (err) => setTokenInfo({ token, text: translateMessage(err instanceof Error ? err.message : String(err)), error: true }),
            );
          }}
          onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop; }}
        />
      </div>
      </div>
      {tokenInfo && (
        <div className={`fea-token${tokenInfo.error ? " is-error" : ""}`} role="status">
          {!tokenInfo.text.startsWith(tokenInfo.token) && <code>{tokenInfo.token}</code>}
          <span>{tokenInfo.text}</span>
          <button type="button" className="link-btn" onClick={() => setTokenInfo(null)}>{t("Close")}</button>
        </div>
      )}
      <details className="fea-cheats">
        <summary className="k-caption">{t("Tokens and conditions (Alt+click a token to see what it stands for)")}</summary>
        <dl className="fea-cheat-list">
          <dt><code>{"$padding"}</code> <code>{"${padding*2}"}</code></dt><dd>{t("A number value from Font settings › Masters and axes; it varies in variable fonts.")}</dd>
          <dt><code>{"${period:LSB}"}</code> <code>{"${b:anchors.top.x}"}</code></dt><dd>{t("A glyph's width, LSB, RSB or anchor position, per master; works in expressions such as ${period:LSB*2}.")}</dd>
          <dt><code>{"[$[case == smallCaps]]"}</code></dt><dd>{t("The glyphs that match: name, category, subCategory, case, script, direction, unicode, tags, export, leftKerningGroup, rightKerningGroup, layer.width, layer.anchors.top.y. Compare with == != < > <= >= BEGINSWITH ENDSWITH CONTAINS LIKE IN, and combine with AND, OR, NOT and brackets.")}</dd>
          <dt><code>{"standalone lookup NAME { … } NAME;"}</code></dt><dd>{t("Inside a feature: a lookup that only other rules call (sub x' lookup NAME;); the feature itself doesn't run it.")}</dd>
          <dt><code>{"lookup NAME { … } ;"}</code></dt><dd>{t("The lookup's name after the closing brace is optional.")}</dd>
          <dt><code>{"#ifdef VARIABLE"}</code> … <code>{"#endif"}</code></dt><dd>{t("Code only for variable fonts (#ifndef for static ones; #else for the other kind).")}</dd>
          <dt><code>{"condition 600 < wght < 900;"}</code></dt><dd>{t("Inside a feature: the rules after it apply only there (a feature variation in variable fonts). Values are axis values as in Font settings › Masters and axes.")}</dd>
          <dt><code>{"pos @A 10 (wdth:80) 20;"}</code></dt><dd>{t("A value that changes across the design space, at master locations.")}</dd>
          <dt><code>{"lookupflag;"}</code> <code>{"delete x;"}</code></dt><dd>{t("Reset the lookup flags; remove a glyph (written as sub x by NULL).")}</dd>
        </dl>
      </details>
      {view.diagnostics.length > 0 ? (
        <ul className="fea-diags">
          {view.diagnostics.map((d, i) => (
            <li key={i}>
              <button type="button" className="fea-diag" onClick={() => jump(d.line)}>
                <span className="fea-diag-loc">{t("Line {line}, column {column}", { line: d.line, column: d.column })}</span>
                <span>{translateMessage(d.message)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : draft === null && text.trim() !== "" ? (
        <p className="k-caption fea-ok" role="status">{t("Compiled with no errors.")}</p>
      ) : null}
      {draft !== null && (
        <div className="fi-actions">
          <span className="spacer" />
          <button className="btn btn-secondary btn-sm" onClick={() => setDraft(null)}>{t("Discard")}</button>
          <button className="btn btn-primary btn-sm" onClick={async () => { const v = draftRef.current; if (v !== null && await apply(() => backend.setFeatures(v))) setDraft(null); }}>{t("Apply features")}</button>
        </div>
      )}
    </section>
    </div>
  );
}