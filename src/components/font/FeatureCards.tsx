// SMO-537 · The Features page: a card with a switch for each
// feature, the picked one's code, and a line to try the features on.
import { useEffect, useState } from "react";
import { backend, type FeaturesView, type ShapedView } from "../../lib/backend";
import { featureOutline } from "../../lib/featureList";
import { t, tn } from "../../lib/i18n";
import { Switch } from "../ui/Switch";
import { Docked } from "./FontPage";

/** Plain names for the tags; a tag without one is shown as it is. */
const NAMES: Record<string, () => string> = {
  kern: () => t("Kerning"), mark: () => t("Accents"), liga: () => t("Ligatures"), dlig: () => t("Optional ligatures"),
  rlig: () => t("Required ligatures"), smcp: () => t("Small capitals"), c2sc: () => t("Capitals to small capitals"),
  frac: () => t("Fractions"), case: () => t("Capital punctuation"), tnum: () => t("Tabular figures"), onum: () => t("Old-style figures"),
  lnum: () => t("Lining figures"), pnum: () => t("Proportional figures"), sups: () => t("Superscript"), subs: () => t("Subscript"),
  numr: () => t("Numerators"), dnom: () => t("Denominators"), salt: () => t("Alternates"), locl: () => t("Localised forms"),
  ordn: () => t("Ordinals"), zero: () => t("Slashed zero"), ccmp: () => t("Composed letters"), aalt: () => t("All alternates"),
};

export function featureName(tag: string): string {
  const set = /^ss(\d\d)$/.exec(tag);
  if (set) return t("Alternates set {n}", { n: Number(set[1]) });
  return NAMES[tag]?.() ?? tag;
}

/** The cards that always show, first and in this order. */
const FIRST = ["kern", "mark", "liga", "smcp", "ss01", "frac"];

/** What a feature does, drawn with letters; a tag without one shows its own first rule. */
const EXAMPLES: Record<string, string> = { mark: "e + ´ → é", liga: "f i → fi", smcp: "Hh → Hʜ", frac: "1/2 → ½" };

/** What a feature needs before it can be switched on. */
const NEEDS: Record<string, () => string> = {
  kern: () => t("Needs kerning pairs"),
  mark: () => t("Needs anchors"),
  liga: () => t("Needs f_i"),
  smcp: () => t("Needs .sc letters"),
  ss01: () => t("Needs .ss01 letters"),
  frac: () => t("Needs numerators"),
};

/** The name a stylistic set gives itself, shown in apps' menus. */
const setName = (code: string) => /featureNames\s*\{\s*name(?:\s+\d+)*\s*"([^"]*)"/.exec(code)?.[1];

/** The rules of a feature block, without the lines that open and close it. */
const inner = (block: string) => block.split("\n").slice(1, -1).map((line) => line.replace(/^ {2}/, "")).join("\n");

/** Languages that change how letters are shaped, with their OpenType tags ("" is the shaper's own). */
const LANGUAGES: [string, string][] = [["", "en"], ["TRK", "tr"], ["ROM", "ro"], ["NLD", "nl"], ["CAT", "ca"], ["PLK", "pl"], ["SRB", "sr"]];

/** The features a shaper applies without being asked. */
const ON_BY_DEFAULT = new Set(["ccmp", "locl", "rlig", "liga", "calt", "clig", "kern", "mark", "mkmk", "isol", "init", "medi", "fina"]);

/** The lines of one feature's block in some feature code; "" when it has none. */
export function featureBlock(code: string, tag: string): string {
  const lines = code.split("\n");
  return featureOutline(code).filter((e) => e.kind === "feature" && e.name === tag)
    .map((e) => lines.slice(e.line - 1, e.end).join("\n")).join("\n");
}

interface Props {
  view: FeaturesView;
  /** The feature code as typed, saved or not. */
  text: string;
  /** Whether `text` has changes that aren't applied. */
  draft: boolean;
  masterId: string;
  unitsPerEm: number;
  version: number;
  onToggle: (tag: string, on: boolean) => void;
  /** The kerning and accent switches. */
  onBuiltIn: (tag: "kern" | "mark", on: boolean) => void;
  onReorder: (from: number, to: number) => void;
  /** Takes a generated feature over as hand-written code. */
  onEdit: (tag: string, code: string) => void;
  /** Opens the code view, at the snippets or at the classes and prefixes. */
  onCode: (at: "snippets" | "classes") => void;
  onUpdate: () => void;
  onImport: () => void;
}

const BUILT_IN = ["kern", "mark"];

export function FeatureCards({ view, text, draft, masterId, unitsPerEm, version, onToggle, onBuiltIn, onReorder, onEdit, onCode, onUpdate, onImport }: Props) {
  const [picked, setPicked] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const written = view.handwritten;
  const real = [...view.available, ...written.filter((tag) => !view.available.includes(tag))];
  const cards = [...FIRST, ...real.filter((tag) => !FIRST.includes(tag))];
  const can = (name: string) => (name === "kern" ? view.hasKerning : name === "mark" ? view.hasAnchors : real.includes(name));
  const on = (name: string) => (BUILT_IN.includes(name)
    ? written.includes(name) || (can(name) && !view.off.includes(name))
    : written.includes(name) || view.automatic.includes(name));
  // The switch of a built-in feature adds what is made from pairs or anchors.
  // Kerning is added after code written by hand; accents are not, so that switch
  // has nothing to do there.
  const checked = (name: string) => {
    if (!BUILT_IN.includes(name)) return on(name);
    return can(name) ? !view.off.includes(name) : written.includes(name);
  };
  const locked = (name: string) => {
    if (name === "kern") return !can(name);
    if (name === "mark") return !can(name) || (written.includes(name) && !view.off.includes(name));
    return written.includes(name) || !real.includes(name);
  };
  const codeOf = (name: string) => featureBlock(written.includes(name) ? text : view.generated, name);
  // Opens on the first feature that has code to show.
  const tag = cards.includes(picked) ? picked : cards.find((name) => codeOf(name) !== "") ?? real[0];
  const code = tag === undefined ? "" : codeOf(tag);

  const example = (name: string) => {
    if (name === "kern" && view.kernPair) return `${view.kernPair.join(" ")} → ${view.kernPair.join("")}`;
    if (EXAMPLES[name]) return EXAMPLES[name];
    const block = codeOf(name);
    if (/^ss\d\d$/.test(name)) {
      const letters = block.match(/^\s*sub\s/gm)?.length ?? 0;
      return letters ? tn(letters, "{n} letter ends in .{tag}", "{n} letters end in .{tag}", { tag: name }) : `a → a.${name}`;
    }
    const first = /^\s*sub\s+(.+?)\s+by\s+(.+?);/m.exec(block);
    return first ? `${first[1]} → ${first[2]}` : " ";
  };
  const status = (name: string) => {
    const named = setName(codeOf(name));
    if (named) return t("On, named “{name}”", { name: named });
    if (name === "kern" && written.includes(name) && view.hasKerning) {
      return view.off.includes(name) ? t("Written by hand only") : t("Written by hand, plus your pairs");
    }
    if (name === "mark" && written.includes(name)) return t("Written by hand");
    if (BUILT_IN.includes(name)) {
      if (!view.hasKerning && name === "kern") return written.includes(name) ? t("Written by hand") : NEEDS.kern();
      if (!view.hasAnchors && name === "mark") return NEEDS.mark();
      return name === "kern" ? t("Made from your pairs") : t("Made from anchors");
    }
    if (written.includes(name)) return t("Written by hand");
    if (!real.includes(name)) return NEEDS[name]?.() ?? t("Switched off");
    return view.automatic.includes(name) ? t("Made from your glyph names") : t("Switched off");
  };
  // Kerning and accents are written after the rest, whatever the order says.
  const order = [...BUILT_IN.filter(on), ...view.available];

  return (
    <div className="fs-body">
      <div className="ff-main">
        <ul className="ff-cards">
          {cards.map((name) => (
            <li key={name} className={`fi-section ff-card${name === tag ? " is-selected" : ""}`}>
              <div className="ff-title">
                <h3 className="k-subtitle">
                  {real.includes(name) || BUILT_IN.includes(name)
                    ? <button type="button" className="ff-pick" aria-pressed={name === tag} onClick={() => setPicked(name)}>{featureName(name)}</button>
                    : featureName(name)}
                </h3>
                <code className="ff-tag">{name}</code>
              </div>
              <p className="ff-example" dir="ltr">{example(name)}</p>
              <Switch label={status(name)} checked={checked(name)} disabled={locked(name)}
                onChange={(v) => (name === "kern" || name === "mark" ? onBuiltIn(name, v) : onToggle(name, v))} />
            </li>
          ))}
        </ul>

        {tag !== undefined && (
          <section className="fi-section ff-code" aria-label={t("Code for {tag}", { tag })}>
            <div className="fi-head">
              <h3 className="k-subtitle">{t("Code for {tag}", { tag })}</h3>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" disabled={code === ""} onClick={() => onEdit(tag, code)}>{t("Edit by hand")}</button>
            </div>
            <p className="k-caption muted">{written.includes(tag) ? t("Your own code, used as it is.")
              : BUILT_IN.includes(tag) ? (tag === "kern" ? t("Made from your pairs when you export") : t("Made from your anchors when you export"))
              : t("Written for you. Editing by hand stops automatic updates for this feature only.")}</p>
            {code !== "" ? <pre className="fea-generated" dir="ltr">{inner(code)}</pre> : !on(tag) && <p className="k-caption muted">{t("Switched off")}</p>}
            <div className="fi-row">
              {view.diagnostics.length > 0
                ? <button type="button" className="fea-diag ff-status" onClick={() => onCode("classes")}>{t("The feature code has errors. Open Code to see them.")}</button>
                : !draft && <span className="ff-ok k-caption" role="status">{t("No problems")}</span>}
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCode("snippets")}>{t("Snippets")} ▾</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCode("classes")}>{t("Classes and prefixes")}</button>
            </div>
          </section>
        )}
      </div>

      <Docked group="features" label={t("Try it")} className="fs-side fp-lined">
        <TryIt tags={cards.filter(on)} masterId={masterId} unitsPerEm={unitsPerEm} version={version} features={view} />

        {order.length > 0 && (
          <section>
            <h4 className="k-body-strong">{t("Order")}</h4>
            <ol className="ff-order">
              {order.map((name) => {
                const fixed = BUILT_IN.includes(name);
                const i = view.available.indexOf(name);
                return (
                  <li key={name}>
                    <button type="button" className="fea-move" draggable={!fixed} disabled={fixed} aria-label={t("Move {tag}", { tag: name })}
                      title={fixed ? t("Written when you export, after the other features.") : t("Drag to change the order, or press Alt with the arrow keys.")}
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", name); setDragged(name); }}
                      onDragEnd={() => setDragged(null)}
                      onDragOver={(e) => { if (dragged && !fixed) e.preventDefault(); }}
                      onDrop={(e) => { e.preventDefault(); if (dragged) onReorder(view.available.indexOf(dragged), i); setDragged(null); }}
                      onKeyDown={(e) => {
                        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                        e.preventDefault();
                        onReorder(i, e.key === "ArrowUp" ? i - 1 : i + 1);
                      }}>
                      <span className="fea-grip" aria-hidden="true">⋮⋮</span>
                      <span className="k-body fea-tag">{name}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="k-caption muted">{t("Drag to change the order.")}</p>
          </section>
        )}

        <section>
          <div className="fi-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onUpdate}
            title={t("Switch on the automatic features the glyph names now allow. Features you switched off stay off.")}>
            {view.pending.length > 0 ? tn(view.pending.length, "Update all ({n} new)", "Update all ({n} new)") : t("Update all")}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onImport}>{t("Import .fea…")}</button>
          </div>
        </section>
      </Docked>
    </div>
  );
}

/** A line of the designer's own text, shaped with the features switched here. */
function TryIt({ tags, masterId, unitsPerEm, version, features }: { tags: string[]; masterId: string; unitsPerEm: number; version: number; features: FeaturesView }) {
  const [sample, setSample] = useState("HILT");
  const [language, setLanguage] = useState("");
  // Only what differs from the shaper's own choice, so the preview starts as apps show it.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [shaped, setShaped] = useState<ShapedView | null>(null);
  const settings = JSON.stringify(Object.entries(chosen).map(([tag, v]) => `${tag}=${v ? 1 : 0}`));
  useEffect(() => {
    let live = true;
    // Shaping compiles a preview font; don't do it on every keystroke.
    const id = setTimeout(() => {
      backend.shapeText(sample, masterId, undefined, JSON.parse(settings), undefined, language || undefined).then((r) => { if (live) setShaped(r); }, () => { if (live) setShaped(null); });
    }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [sample, masterId, settings, language, version, features]);

  const scale = 48 / unitsPerEm;
  const glyphs = shaped?.lines[0] ?? [];
  const ascender = shaped?.metrics.ascender ?? 800;
  const height = (ascender - (shaped?.metrics.descender ?? -200)) * scale + 8;
  const placed = glyphs.map((g, i) => ({ ...g, x: glyphs.slice(0, i).reduce((sum, before) => sum + before.advance, 0) }));
  const width = glyphs.reduce((sum, g) => sum + g.advance, 0) * scale;
  const names = new Intl.DisplayNames([document.documentElement.lang || "en"], { type: "language" });

  return (
    <>
      <section>
        <h4 className="k-body-strong">{t("Try it")}</h4>
        <textarea className="k-body ff-text" rows={2} value={sample} onChange={(e) => setSample(e.target.value)} aria-label={t("Type here")} />
        <div className="ff-shaped" dir="ltr">
          {/* The drawing is the sample text above, so its name is all a screen reader needs. */}
          <span className="sr-only">{t("Preview of {text}", { text: sample })}</span>
          <svg width={Math.max(1, width) + 8} height={height} aria-hidden="true">
            {placed.map((g, i) => (
              <path key={i} d={g.svg} data-glyph={g.name} transform={`translate(${4 + (g.x + g.xOffset) * scale} ${ascender * scale + 4 - g.yOffset * scale}) scale(${scale} ${-scale})`} />
            ))}
          </svg>
        </div>
        <label className="fp-field"><span className="k-caption muted">{t("Language")}</span>
          <select className="select" value={language} aria-label={t("Language")} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map(([tag, code]) => <option key={code} value={tag}>{names.of(code)}</option>)}
          </select>
        </label>
      </section>
      <section>
        <h4 className="k-body-strong">{t("Switched on")}</h4>
        {tags.map((tag) => (
          <Switch key={tag} label={featureName(tag)} checked={chosen[tag] ?? ON_BY_DEFAULT.has(tag)} onChange={(v) => setChosen({ ...chosen, [tag]: v })} />
        ))}
      </section>
    </>
  );
}
