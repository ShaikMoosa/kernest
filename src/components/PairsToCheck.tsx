import { useEffect, useState } from "react";
import { backend, type TextItem } from "../lib/backend";
import { COMMON_PAIRS } from "../lib/commonPairs";
import { t } from "../lib/i18n";
import { glyphText } from "../lib/lineEdit";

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

const shownAs = (g: Glyph) => (g.unicode ? String.fromCodePoint(parseInt(g.unicode, 16)) : g.name);

export function PairsToCheck({ pairs, current, metrics, onPick }: { pairs: CheckPair[]; current: string; metrics: { ascender: number; descender: number }; onPick: (pair: CheckPair) => void }) {
  const at = pairs.findIndex((p) => p.key === current);
  // The five from the one in the text, so Next walks the whole list.
  const from = at < 0 ? 0 : Math.min(at, Math.max(0, pairs.length - SHOWN));
  return (
    <section className="text-inspector-section pairs-check">
      <div className="pairs-check-head">
        <h3 className="k-body-strong">{t("Pairs to check")}</h3>
        <span className="k-caption muted">{t("{count} left", { count: pairs.length })}</span>
      </div>
      {pairs.length === 0 ? <p className="k-caption muted">{t("The common pairs are all kerned.")}</p> : (
        <>
          <ul>
            {pairs.slice(from, from + SHOWN).map((p) => (
              <li key={p.key}>
                <button type="button" className={`list-item${p.key === current ? " is-selected" : ""}`} aria-pressed={p.key === current} onClick={() => onPick(p)}>
                  <svg viewBox={`0 ${-metrics.ascender} ${p.left.width + p.right.width} ${metrics.ascender - metrics.descender}`} aria-hidden="true">
                    <path d={p.left.svg} transform="scale(1 -1)" />
                    <path d={p.right.svg} transform={`translate(${p.left.width} 0) scale(1 -1)`} />
                  </svg>
                  <span><bdi>{shownAs(p.left)} {shownAs(p.right)}</bdi></span>
                  <span className="list-meta">{t("not kerned")}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-secondary btn-sm" title={t("Enter in the text field shows the next pair")} onClick={() => onPick(pairs[(at + 1) % pairs.length])}>{t("Next pair")}</button>
        </>
      )}
    </section>
  );
}
