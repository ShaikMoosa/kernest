import { useEffect, useRef, useState } from "react";
import { backend, errorMessage, type Browse, type BrowseRow, type GlyphInfoRow, type LanguageCoverage } from "../lib/backend";
import { t, tn } from "../lib/i18n";
import { Card } from "./ui/Card";
import { Segmented } from "./ui/Segmented";
import { Switch } from "./ui/Switch";

export type AddGlyphsTab = "language" | "set" | "character";

/** What the screen asks the app to do. */
export interface AddGlyphsRequest {
  text: string;
  sets: string[];
  without: string[];
  replace: boolean;
  /** Whether `text` and the sets hold anything to add or a recipe to run. */
  add: boolean;
  /** Build accents for the glyphs that get added. */
  buildAdded: boolean;
  /** Glyphs already in the font to build from their parts. */
  buildExisting: string[];
}

interface Props {
  tab?: AddGlyphsTab;
  /** Names to start with, such as the selection for Create Composites. */
  text?: string;
  onCancel: () => void;
  onAdd: (request: AddGlyphsRequest) => Promise<void>;
}

const EMPTY: Browse = { rows: [], sets: [] };
const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

/** A mark sits on a dotted circle; a glyph without a visible character shows its name. */
function face(row: { codepoint: number | null; category: string; name: string }) {
  if (row.codepoint === null || row.category === "Separator") return <small>{row.name}</small>;
  return <span dir="auto">{(row.category === "Mark" ? "◌" : "") + String.fromCodePoint(row.codepoint)}</span>;
}

/** The one place to add glyphs: by language, by set or by character (SMO-535). */
export function AddGlyphsScreen({ tab: startTab = "set", text: startText = "", onCancel, onAdd }: Props) {
  const [tab, setTab] = useState<AddGlyphsTab>(startTab);
  const [typed, setTyped] = useState(startText);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [chosenSets, setChosenSets] = useState<string[]>([]);
  const [chosenLanguages, setChosenLanguages] = useState<string[]>([]);
  const [left, setLeft] = useState<string[]>([]);
  const [recipes, setRecipes] = useState(true);
  const [keep, setKeep] = useState(true);
  // The preview and what it was made for, so Add waits for the list to catch up.
  const [browse, setBrowse] = useState<Browse & { key: string }>({ ...EMPTY, key: "|" });
  const [languages, setLanguages] = useState<LanguageCoverage[]>([]);
  const [found, setFound] = useState<GlyphInfoRow[]>([]);
  const [about, setAbout] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const text = [typed.trim(), ...picked].filter(Boolean).join(" ");
  const sets = [...new Set([...chosenSets, ...languages.filter((l) => chosenLanguages.includes(l.language)).flatMap((l) => l.sets)])];
  const setKey = sets.join(" ");

  useEffect(() => {
    field.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  useEffect(() => {
    let cancelled = false;
    backend.languageCoverage().then((l) => { if (!cancelled) setLanguages(l); }, () => {});
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    // A short wait, so a half-typed name isn't looked up letter by letter.
    const timer = window.setTimeout(() => {
      backend.browseGlyphs(text, setKey ? setKey.split(" ") : []).then(
        (b) => { if (!cancelled) { setBrowse({ ...b, key: `${text}|${setKey}` }); setProblem(null); } },
        (e) => { if (!cancelled) setProblem(errorMessage(e)); },
      );
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [text, setKey]);
  useEffect(() => {
    if (tab !== "character") return;
    let cancelled = false;
    backend.searchGlyphInfo(query).then((r) => { if (!cancelled) setFound(r); }, () => { if (!cancelled) setFound([]); });
    return () => { cancelled = true; };
  }, [tab, query]);

  // A glyph already in the font is only worked on when it was typed and can be built.
  const rebuilds = (r: BrowseRow) => r.inFont && r.typed && r.parts !== null && (r.recipe || recipes) && (r.empty || !keep);
  const shown = browse.rows.filter((r) => !r.inFont || rebuilds(r));
  const chosen = shown.filter((r) => !left.includes(r.name));
  const buildable = chosen.filter((r) => r.parts !== null).length;
  const already = browse.rows.length - shown.length;
  const stale = browse.key !== `${text}|${setKey}`;
  const onlyBuilds = chosen.length > 0 && chosen.every((r) => r.inFont);

  // Enter in a box would add at once; Ctrl+Enter does, as in the Add Glyphs dialog.
  const onFieldKey = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (e.ctrlKey) submit();
  };

  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, id: string) =>
    set((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || stale || problem || chosen.length === 0) return;
    setBusy(true);
    try {
      await onAdd({
        text,
        sets,
        without: left,
        replace: !keep,
        add: chosen.some((r) => !r.inFont || r.recipe),
        buildAdded: recipes,
        buildExisting: chosen.filter((r) => r.inFont && !r.recipe).map((r) => r.name),
      });
    } catch (err) {
      setProblem(errorMessage(err));
      setBusy(false);
    }
  }

  // Until one is pointed at, the card tells of the first that would be added.
  const info = browse.rows.find((r) => r.name === about) ?? found.find((r) => r.name === about) ?? shown.find((r) => r.parts !== null) ?? shown.find((r) => r.category === "Uppercase") ?? shown[0];
  const aboutRow = info && {
    name: info.name,
    codepoint: "unicode" in info ? info.unicode : info.codepoint,
    category: info.category,
    script: info.script,
    parts: "parts" in info ? info.parts : null,
  };

  const checklist = (items: { id: string; name: string; note: string; count: string }[], checked: string[], onToggle: (id: string) => void) => (
    <ul className="add-list">
      {items.map((i) => (
        <li key={i.id}>
          <label className={checked.includes(i.id) ? "is-selected" : undefined}>
            <input type="checkbox" checked={checked.includes(i.id)} onChange={() => onToggle(i.id)} />
            <strong>{i.name}</strong>
            <span className="spacer" />
            <span className="k-caption muted">{i.note}</span>
            <span className="k-caption muted add-count">{i.count}</span>
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="scrim add-scrim" role="presentation">
      <dialog open className="dialog-native add-screen" aria-modal="true" aria-labelledby="add-screen-title">
        <form onSubmit={submit}>
          <section className="add-browse">
            <h2 id="add-screen-title" className="k-subtitle">{t("Add glyphs")}</h2>
            {tab === "character" ? (
              <input ref={field} className="text-input" type="search" value={query} aria-label={t("Search glyphs")}
                placeholder={t("Name, character, U+0041, category or script")} onChange={(e) => setQuery(e.target.value)} onKeyDown={onFieldKey} />
            ) : (
              <input ref={field} className="text-input" value={typed} spellCheck={false} aria-label={t("Glyph names, characters or code points")}
                placeholder={t("Type é ñ €, Aacute or U+20AC")} onChange={(e) => setTyped(e.target.value)} onKeyDown={onFieldKey} />
            )}
            <Segmented label={t("Browse")} value={tab} onChange={setTab}
              options={[{ value: "language", label: t("By language") }, { value: "set", label: t("By set") }, { value: "character", label: t("By character") }]} />
            {tab === "set" && checklist(
              browse.sets.map((s) => ({ id: s.id, name: t(s.name), note: s.missing === 0 ? t("You have all") : "", count: tn(s.count, "{n} glyph", "{n} glyphs") })),
              chosenSets, (id) => toggle(setChosenSets, id))}
            {tab === "language" && checklist(
              languages.map((l) => ({ id: l.language, name: t(l.language), note: l.present === l.total ? t("You have all") : "", count: tn(l.total, "{n} glyph", "{n} glyphs") })),
              chosenLanguages, (id) => toggle(setChosenLanguages, id))}
            {tab === "character" && (
              <ul className="add-list">
                {found.map((r) => (
                  <li key={r.unicode} className={`add-row${picked.includes(r.name) ? " is-selected" : ""}`}>
                    <input type="checkbox" aria-label={r.name} checked={picked.includes(r.name)} disabled={r.inFont} onFocus={() => setAbout(r.name)} onChange={() => toggle(setPicked, r.name)} />
                    {/* The whole row picks it too, and describes a glyph the font already has. */}
                    <button type="button" onMouseEnter={() => setAbout(r.name)} onFocus={() => setAbout(r.name)} onClick={() => { setAbout(r.name); if (!r.inFont) toggle(setPicked, r.name); }}>
                      <span className="add-char" dir="auto">{String.fromCodePoint(r.unicode)}</span>
                      <strong>{r.name}</strong>
                      <span className="spacer" />
                      <span className="k-caption muted">{r.inFont ? t("In font") : ""}</span>
                      <span className="k-caption muted add-count">{hex(r.unicode)}</span>
                    </button>
                  </li>
                ))}
                {found.length === 0 && <li className="k-caption muted">{t("Nothing matches the filters.")}</li>}
              </ul>
            )}
            <p className="k-caption muted">{t("Custom glyph data from Settings is used here too.")}</p>
          </section>

          <section className="add-preview">
            <header>
              <div>
                <output className="k-subtitle">{tn(chosen.length, "{n} glyph to add", "{n} glyphs to add")}</output>
                <p className="k-caption muted">
                  {shown.length > 0 && t("Click one to leave it out")}
                  {browse.rows.length === 0 && t("Tick a set on the left, or type characters above.")}
                  {already > 0 && `${shown.length ? " · " : ""}${tn(already, "{n} already in the font", "{n} already in the font")}`}
                </p>
              </div>
              {buildable > 0 && <span className="add-badge">{tn(buildable, "{n} can be built from parts", "{n} can be built from parts")}</span>}
            </header>
            {problem && <p className="notice notice-danger k-label" role="alert">{problem}</p>}
            <div className="add-tiles">
              {shown.map((r) => (
                <button key={r.name} type="button" className="add-tile" aria-pressed={!left.includes(r.name)} aria-label={r.name} title={r.name}
                  onMouseEnter={() => setAbout(r.name)} onFocus={() => setAbout(r.name)} onClick={() => toggle(setLeft, r.name)}>
                  {face(r)}
                </button>
              ))}
            </div>
            <div className="add-cards">
              <Card title={t("Build accents for me")}>
                <Switch label={t("Build é from e and acute")} hint={t("Needs the letter and the accent in the font or in this list")} checked={recipes} onChange={setRecipes} />
                <Switch label={t("Keep existing outlines")} checked={keep} onChange={setKeep} />
              </Card>
              {aboutRow && (
                <Card title={t("About {name}", { name: aboutRow.name })}>
                  <div className="add-about">
                    <div className="add-about-face">{face(aboutRow)}</div>
                    <div>
                      <strong>{aboutRow.name}{aboutRow.codepoint !== null && ` · ${hex(aboutRow.codepoint)}`}</strong>
                      <p className="k-caption muted">
                        {[t(aboutRow.category), aboutRow.script && t(aboutRow.script), aboutRow.parts && t("made from {parts}", { parts: aboutRow.parts.join(" + ") })].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                  </div>
                </Card>
              )}
            </div>
          </section>

          <footer className="dialog-footer">
            <span className="k-caption muted">{t("New glyphs get a layer in every master.")}</span>
            <span className="spacer" />
            <button type="button" className="btn btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || stale || !!problem || chosen.length === 0}>
              {onlyBuilds ? tn(chosen.length, "Build {n} glyph", "Build {n} glyphs") : tn(chosen.length, "Add {n} glyph", "Add {n} glyphs")}
            </button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}
