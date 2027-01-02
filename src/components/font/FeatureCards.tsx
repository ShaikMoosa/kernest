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

/** Features worth offering although the glyph names don't allow them yet. */
const WANTED: [string, () => string][] = [
  ["liga", () => t("Needs a ligature, such as f_i")],
  ["smcp", () => t("Needs small capitals, such as a.sc")],
  ["ss01", () => t("Needs alternates, such as a.ss01")],
  ["frac", () => t("Needs numerator and denominator figures")],
];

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
  masterId: string;
  unitsPerEm: number;
  version: number;
  onToggle: (tag: string, on: boolean) => void;
  onReorder: (from: number, to: number) => void;
  /** Takes a generated feature over as hand-written code. */
  onEdit: (tag: string, code: string) => void;
  onUpdate: () => void;
  onImport: () => void;
}

export function FeatureCards({ view, text, masterId, unitsPerEm, version, onToggle, onReorder, onEdit, onUpdate, onImport }: Props) {
  const [picked, setPicked] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);
  const written = view.handwritten;
  const cards = [...view.available, ...written.filter((tag) => !view.available.includes(tag))];
  const missing = WANTED.filter(([tag]) => !cards.includes(tag));
  const on = (tag: string) => written.includes(tag) || view.automatic.includes(tag);
  const tag = cards.includes(picked) ? picked : cards[0];
  const code = tag === undefined ? "" : featureBlock(written.includes(tag) ? text : view.generated, tag);

  return (
    <div className="fs-body">
      <div className="ff-main">
        <ul className="ff-cards">
          {(["kern", "mark"] as const).filter((k) => !cards.includes(k)).map((k) => (
            <li key={k} className="fi-section ff-card">
              <div className="ff-title"><h3 className="k-subtitle">{featureName(k)}</h3><code className="ff-tag">{k}</code></div>
              <p className="k-caption muted">{k === "kern" ? t("Made from your pairs when you export") : t("Made from your anchors when you export")}</p>
            </li>
          ))}
          {cards.map((name) => {
            const first = /^\s*sub\s+(.+?)\s+by\s+(.+?);/m.exec(featureBlock(written.includes(name) ? text : view.generated, name));
            return (
              <li key={name} className={`fi-section ff-card${name === tag ? " is-selected" : ""}`}>
                <div className="ff-title">
                  <h3 className="k-subtitle"><button type="button" className="ff-pick" aria-pressed={name === tag} onClick={() => setPicked(name)}>{featureName(name)}</button></h3>
                  <code className="ff-tag">{name}</code>
                </div>
                <p className="ff-example k-code" dir="ltr">{first ? `${first[1]} → ${first[2]}` : " "}</p>
                {written.includes(name)
                  ? <p className="k-caption muted">{t("Written by hand")}</p>
                  : <Switch label={view.automatic.includes(name) ? t("Made from your glyph names") : t("Switched off")} checked={view.automatic.includes(name)} onChange={(v) => onToggle(name, v)} />}
              </li>
            );
          })}
          {missing.map(([name, need]) => (
            <li key={name} className="fi-section ff-card is-missing">
              <div className="ff-title"><h3 className="k-subtitle">{featureName(name)}</h3><code className="ff-tag">{name}</code></div>
              <p className="k-caption muted">{need()}</p>
            </li>
          ))}
        </ul>

        {tag !== undefined && (
          <section className="fi-section" aria-label={t("Code for {tag}", { tag })}>
            <div className="fi-head">
              <h3 className="k-subtitle">{t("Code for {tag}", { tag })}</h3>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" disabled={code === ""} onClick={() => onEdit(tag, code)}>{t("Edit by hand")}</button>
            </div>
            <p className="k-caption muted">{written.includes(tag) ? t("Your own code, used as it is.") : t("Written for you. Editing by hand stops automatic updates for this feature only.")}</p>
            {code === "" ? <p className="k-caption muted">{t("Switched off")}</p> : <pre className="fea-generated" dir="ltr">{code}</pre>}
          </section>
        )}
      </div>

      <Docked group="features" label={t("Try it")} className="fs-side">
        <TryIt tags={["kern", ...cards.filter((c) => c !== "kern" && on(c))]} masterId={masterId} unitsPerEm={unitsPerEm} version={version} features={view} />

        {view.available.length > 0 && (
          <>
            <h3 className="k-label">{t("Order")}</h3>
            <ol className="ff-order">
              {view.available.map((name, i) => (
                <li key={name}>
                  <button type="button" className="fea-move" draggable aria-label={t("Move {tag}", { tag: name })}
                    title={t("Drag to change the order, or press Alt with the arrow keys.")}
                    onDragStart={(e) => { e.dataTransfer.setData("text/plain", name); setDragged(name); }}
                    onDragEnd={() => setDragged(null)}
                    onDragOver={(e) => { if (dragged) e.preventDefault(); }}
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
              ))}
            </ol>
          </>
        )}

        <div className="fi-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onUpdate}
            title={t("Switch on the automatic features the glyph names now allow. Features you switched off stay off.")}>
            {view.pending.length > 0 ? tn(view.pending.length, "Update all ({n} new)", "Update all ({n} new)") : t("Update all")}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onImport}>{t("Import .fea…")}</button>
        </div>
      </Docked>
    </div>
  );
}

/** A line of the designer's own text, shaped with the features switched here. */
function TryIt({ tags, masterId, unitsPerEm, version, features }: { tags: string[]; masterId: string; unitsPerEm: number; version: number; features: FeaturesView }) {
  const [sample, setSample] = useState("Hnoon fi");
  // Only what differs from the shaper's own choice, so the preview starts as apps show it.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [shaped, setShaped] = useState<ShapedView | null>(null);
  const settings = JSON.stringify(Object.entries(chosen).map(([tag, v]) => `${tag}=${v ? 1 : 0}`));
  useEffect(() => {
    let live = true;
    // Shaping compiles a preview font; don't do it on every keystroke.
    const id = setTimeout(() => {
      backend.shapeText(sample, masterId, undefined, JSON.parse(settings)).then((r) => { if (live) setShaped(r); }, () => { if (live) setShaped(null); });
    }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [sample, masterId, settings, version, features]);

  const scale = 48 / unitsPerEm;
  const glyphs = shaped?.lines[0] ?? [];
  const ascender = shaped?.metrics.ascender ?? 800;
  const height = (ascender - (shaped?.metrics.descender ?? -200)) * scale + 8;
  const placed = glyphs.map((g, i) => ({ ...g, x: glyphs.slice(0, i).reduce((sum, before) => sum + before.advance, 0) }));
  const width = glyphs.reduce((sum, g) => sum + g.advance, 0) * scale;

  return (
    <>
      <h3 className="k-label">{t("Try it")}</h3>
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
      <h3 className="k-label">{t("Switched on in this preview")}</h3>
      {tags.map((tag) => (
        <Switch key={tag} label={featureName(tag)} checked={chosen[tag] ?? ON_BY_DEFAULT.has(tag)} onChange={(v) => setChosen({ ...chosen, [tag]: v })} />
      ))}
    </>
  );
}
