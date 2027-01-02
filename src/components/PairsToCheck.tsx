import { useEffect, useState } from "react";
import { backend, type KernPair, type TextItem } from "../lib/backend";
import { COMMON_PAIRS } from "../lib/commonPairs";
import { t } from "../lib/i18n";
import { glyphText, pairGroups } from "../lib/lineEdit";

type Glyph = Extract<TextItem, { type: "glyph" }>;
export interface CheckPair { key: string; left: Glyph; right: Glyph }

const SHOWN = 5;

/** The common pairs the font draws and has not kerned yet. */
export function useUnkerned(masterId: string, version: number, on: boolean): CheckPair[] {
  const [pairs, setPairs] = useState<CheckPair[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    // One line per pair, so the engine works out the kerning each one gets, groups included.
    const lines = COMMON_PAIRS.map(([l, r]) => glyphText(l) + glyphText(r)).join("\\n");
    // A run of edits is read once, when it pauses.
    const later = setTimeout(() => {
      backend.textLayout(lines, masterId).then((layout) => {
        if (!live) return;
        setPairs(layout.lines.flatMap((line) => {
          const [left, right] = line;
          if (line.length !== 2 || left.type !== "glyph" || right.type !== "glyph" || !left.svg || !right.svg || left.kern !== 0) return [];
          return [{ key: `${left.name} ${right.name}`, left, right }];
        }));
      }, () => {});
    }, 300);
    return () => { live = false; clearTimeout(later); };
  }, [masterId, version, on]);
  return pairs;
}

/** A suggested value for each pair, by the pair's key. */
function useSuggested(pairs: CheckPair[], masterId: string): Map<string, number> {
  const [values, setValues] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let live = true;
    backend.suggestKerning(masterId, pairs.map((p) => [p.left.name, p.right.name])).then((found) => {
      if (live) setValues(new Map(pairs.flatMap((p, i) => (found[i] === null || found[i] === undefined ? [] : [[p.key, found[i]] as [string, number]]))));
    }, () => { if (live) setValues(new Map()); });
    return () => { live = false; };
  }, [pairs, masterId]);
  return values;
}

/** The pair to store for a suggestion: by the letters' groups where they have them. */
const toStore = (p: CheckPair, value: number): KernPair => {
  const [left, right] = pairGroups("ltr", p.left, p.right);
  return { left: left ? `@${left}` : p.left.name, right: right ? `@${right}` : p.right.name, value };
};

const shownAs = (g: Glyph) => (g.unicode ? String.fromCodePoint(parseInt(g.unicode, 16)) : g.name);

export function PairsToCheck({ pairs, current, metrics, masterId, onPick, onUse }: { pairs: CheckPair[]; current: string; metrics: { ascender: number; descender: number }; masterId: string; onPick: (pair: CheckPair) => void; onUse: (pairs: KernPair[]) => void }) {
  const values = useSuggested(pairs, masterId);
  const at = pairs.findIndex((p) => p.key === current);
  // The five from the one in the text, so Next walks the whole list.
  const from = at < 0 ? 0 : Math.min(at, Math.max(0, pairs.length - SHOWN));
  const shown = pairs.slice(from, from + SHOWN);
  const offered = shown.flatMap((p) => (values.has(p.key) ? [toStore(p, values.get(p.key)!)] : []));
  // Two pairs of the same groups are one kerning value.
  const distinct = [...new Map(offered.map((p) => [`${p.left} ${p.right}`, p])).values()];
  // The one in the text, or the first: its Use is the next thing to press.
  const next = at < 0 ? shown[0]?.key : current;
  return (
    <section className="text-inspector-section pairs-check">
      <div className="pairs-check-head">
        <h3 className="k-body-strong">{t("Pairs to check")}</h3>
        <span className="k-caption muted">{t("{count} left", { count: pairs.length })}</span>
      </div>
      {pairs.length === 0 ? <p className="k-caption muted">{t("The common pairs are all kerned.")}</p> : (
        <>
          <ul>
            {shown.map((p) => (
              <li key={p.key} className={p.key === next ? "is-next" : undefined}>
                <button type="button" className={`list-item${p.key === current ? " is-selected" : ""}`} aria-pressed={p.key === current} onClick={() => onPick(p)}>
                  <svg viewBox={`0 ${-metrics.ascender} ${p.left.width + p.right.width} ${metrics.ascender - metrics.descender}`} aria-hidden="true">
                    <path d={p.left.svg} transform="scale(1 -1)" />
                    <path d={p.right.svg} transform={`translate(${p.left.width} 0) scale(1 -1)`} />
                  </svg>
                  <span><bdi>{shownAs(p.left)} {shownAs(p.right)}</bdi></span>
                  <span className="list-meta">{values.has(p.key) ? <bdi dir="ltr">0 → {String(values.get(p.key)).replace("-", "−")}</bdi> : t("not kerned")}</span>
                </button>
                {values.has(p.key) && <button type="button" className={`btn btn-sm ${p.key === next ? "btn-primary" : "btn-secondary"}`} aria-label={t("Use {value} for {left} {right}", { value: values.get(p.key)!, left: p.left.name, right: p.right.name })} onClick={() => onUse([toStore(p, values.get(p.key)!)])}>{t("Use")}</button>}
              </li>
            ))}
          </ul>
          <div className="pairs-check-foot">
            {distinct.length > 1 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => onUse(distinct)}>{t("Use all {count}", { count: distinct.length })}</button>}
            <button type="button" className="btn btn-secondary btn-sm" title={t("Enter in the text field shows the next pair")} onClick={() => onPick(pairs[(at + 1) % pairs.length])}>{t("Next pair")} <kbd className="muted" aria-hidden="true">{t("Enter")}</kbd></button>
          </div>
        </>
      )}
    </section>
  );
}
