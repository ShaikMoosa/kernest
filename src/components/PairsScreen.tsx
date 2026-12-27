// The new layout's Pairs screen (SMO-536): the parts around KerningView's table.
import { useEffect, useState, type ReactNode } from "react";
import { backend, type GroupSide, type KernDirection, type KernPair, type TextItem, type TextLayout } from "../lib/backend";
import { t } from "../lib/i18n";
import { glyphText, pairGroups } from "../lib/lineEdit";
import type { CheckPair } from "./PairsToCheck";
import { Segmented } from "./ui/Segmented";

export type Glyph = Extract<TextItem, { type: "glyph" }>;
export type Show = "all" | "groups" | "single" | "preview";
export interface Drawings { glyphs: Record<string, Glyph>; ascender: number; descender: number }

/** The outlines of the glyphs the rows stand for, asked for in one layout. */
export function useDrawings(masterId: string, names: string[], version: number): Drawings {
  const [drawn, setDrawn] = useState<Drawings>({ glyphs: {}, ascender: 800, descender: -200 });
  const wanted = names.join("\n");
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    backend.textLayout(wanted.split("\n").map(glyphText).join("\\n"), masterId).then((layout) => {
      if (!live) return;
      const glyphs = Object.fromEntries(layout.lines.flat().flatMap((it) => (it.type === "glyph" ? [[it.name, it]] : [])));
      setDrawn({ glyphs, ascender: layout.metrics.ascender, descender: layout.metrics.descender });
    }, () => {});
    return () => { live = false; };
  }, [masterId, wanted, version]);
  return drawn;
}

/** Two glyphs set with their kerning; `first` is the one read first. */
export function PairDrawing({ first, second, value, direction, drawings }: { first: Glyph | undefined; second: Glyph | undefined; value: number; direction: KernDirection; drawings: Drawings }) {
  if (!first || !second) return null;
  const { ascender: asc, descender: desc } = drawings;
  let at: [string, string];
  let box: string;
  if (direction === "vertical") {
    const w = Math.max(first.width, second.width);
    const next = first.vAdvance + value;
    at = [`translate(${-first.width / 2} ${first.vOrigin})`, `translate(${-second.width / 2} ${next + second.vOrigin})`];
    box = `${-w / 2} 0 ${w} ${next + second.vAdvance}`;
  } else {
    // Right to left, the glyph read first stands on the right.
    const [a, b] = direction === "rtl" ? [second, first] : [first, second];
    const moved = a.width + value;
    at = direction === "rtl" ? [`translate(${moved} 0)`, "translate(0 0)"] : ["translate(0 0)", `translate(${moved} 0)`];
    box = `0 ${-asc} ${Math.max(1, moved + b.width)} ${asc - desc}`;
  }
  return (
    <svg className="pair-drawing" viewBox={box} aria-hidden="true">
      {[first, second].map((g, i) => <path key={i} d={g.svg} transform={`${at[i]} scale(1 -1)`} />)}
    </svg>
  );
}

/** Where each glyph of a kerned line starts, and how long the line is. */
function setLine(items: Glyph[], rtl: boolean) {
  let width = 0;
  const paths: { d: string; x: number }[] = [];
  for (const g of rtl ? [...items].reverse() : items) {
    if (rtl) width += g.kern;
    paths.push({ d: g.svg, x: width });
    width += g.width + (rtl ? 0 : g.kern);
  }
  return { paths, width };
}

/** A word with the pair in it: from the preview text, else between two n. */
export function InWords({ masterId, left, right, direction, previewText, version }: { masterId: string; left: string; right: string; direction: KernDirection; previewText: string; version: number }) {
  const [layout, setLayout] = useState<TextLayout | null>(null);
  useEffect(() => {
    let live = true;
    const fallback = ["n", "n", left, right, "n", "n"].map(glyphText).join("");
    const pairIn = (l: TextLayout | null) => !!l?.lines[0]?.some((it, i, line) => it.type === "glyph" && it.name === left && line[i + 1]?.type === "glyph" && (line[i + 1] as Glyph).name === right);
    const lay = (text: string) => backend.textLayout(text, masterId, undefined, direction);
    (async () => {
      for (const word of previewText.split(/\s+/).filter(Boolean).slice(0, 40)) {
        const l = await lay(word);
        if (pairIn(l)) return l;
      }
      return lay(fallback);
    })().then((l) => { if (live) setLayout(l); }, () => { if (live) setLayout(null); });
    return () => { live = false; };
  }, [masterId, left, right, direction, previewText, version]);
  const items = (layout?.lines[0] ?? []).flatMap((it) => (it.type === "glyph" ? [it] : []));
  const { paths, width: x } = setLine(items, direction === "rtl");
  if (!layout || !x) return null;
  return (
    <svg className="pairs-words" viewBox={`0 ${-layout.metrics.ascender} ${x} ${layout.metrics.ascender - layout.metrics.descender}`} aria-hidden="true">
      {paths.map((p, i) => <path key={i} d={p.d} transform={`translate(${p.x} 0) scale(1 -1)`} />)}
    </svg>
  );
}

/** The pairs the preview text uses, as the table's `left|right` keys. */
export function usePreviewPairs(masterId: string, direction: KernDirection, text: string, version: number): Set<string> {
  const [keys, setKeys] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    backend.textLayout(text, masterId, undefined, direction).then((l) => {
      if (live) setKeys(new Set(l.lines.flat().flatMap((it) => (it.type === "glyph" && it.kern !== 0 && it.kernLeft && it.kernRight ? [`${it.kernLeft}|${it.kernRight}`] : []))));
    }, () => {});
    return () => { live = false; };
  }, [masterId, direction, text, version]);
  return keys;
}

const DIRECTION_MARKS: Record<KernDirection, string> = { ltr: "→", rtl: "←", vertical: "↓" };

export function PairsSidebar({ modes, show, onShow, counts, unkerned, onAdd, direction, onDirection }: {
  modes: ReactNode; show: Show; onShow: (show: Show) => void; counts: Record<Show, number>;
  unkerned: CheckPair[]; onAdd: (pair: CheckPair) => void; direction: KernDirection; onDirection: (d: KernDirection) => void;
}) {
  const filters: [Show, string][] = [["all", t("All pairs")], ["groups", t("Whole groups")], ["single", t("One pair only")], ["preview", t("Used in the preview")]];
  const names: Record<KernDirection, string> = { ltr: t("Left to right"), rtl: t("Right to left"), vertical: t("Vertical") };
  const shownAs = (g: Glyph) => (g.unicode ? String.fromCodePoint(parseInt(g.unicode, 16)) : g.name);
  return (
    <aside className="pairs-sidebar" aria-label={t("Kerning filters")}>
      {modes}
      <section>
        <h3 className="k-body-strong">{t("Show")}</h3>
        {filters.map(([id, label]) => (
          <button key={id} type="button" className={`list-item${show === id ? " is-selected" : ""}`} aria-pressed={show === id} onClick={() => onShow(id)}>
            <span>{label}</span><span className="list-meta">{counts[id]}</span>
          </button>
        ))}
      </section>
      {direction === "ltr" && (
        <section>
          <h3 className="k-body-strong">{t("Not kerned yet")}</h3>
          {unkerned.length === 0 && <p className="k-caption muted">{t("The common pairs are all kerned.")}</p>}
          {unkerned.slice(0, 4).map((p) => (
            <div key={p.key} className="pairs-todo">
              <bdi className="k-body-strong">{shownAs(p.left)}{shownAs(p.right)}</bdi>
              <span className="k-caption muted">{t("common")}</span>
              <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Add {left} {right}", { left: p.left.name, right: p.right.name })} onClick={() => onAdd(p)}>{t("Add")}</button>
            </div>
          ))}
        </section>
      )}
      <section>
        <h3 className="k-body-strong">{t("Direction")}</h3>
        <fieldset className="segmented" aria-label={t("Kerning direction")}>
          {(Object.keys(DIRECTION_MARKS) as KernDirection[]).map((d) => (
            <button key={d} type="button" className={`segment${direction === d ? " is-selected" : ""}`} aria-pressed={direction === d} aria-label={names[d]} title={names[d]} onClick={() => onDirection(d)}>{DIRECTION_MARKS[d]}</button>
          ))}
        </fieldset>
        <p className="k-caption muted">{t("Each direction has its own pairs and groups. Vertical kerning uses top and bottom groups.")}</p>
      </section>
    </aside>
  );
}

/** A slider that writes on release, so one drag is one undo step, with step buttons. */
export function SpaceControl({ pair, label, onSet }: { pair: KernPair; label: string; onSet: (value: number) => void }) {
  const [value, setValue] = useState(pair.value);
  // Another pair, or a value written elsewhere, moves the slider.
  const now = `${pair.left}|${pair.right}|${pair.value}`;
  const [seen, setSeen] = useState(now);
  if (seen !== now) {
    setSeen(now);
    setValue(pair.value);
  }
  const reach = Math.max(200, Math.abs(Math.round(pair.value)));
  const release = () => { if (value !== pair.value) onSet(value); };
  return (
    <section className="pairs-block">
      <h3 className="k-body-strong">{t("Space")}</h3>
      <div className="pairs-row"><span className="k-caption">{label}</span><span className="k-code">{Math.round(value)}</span></div>
      <input type="range" min={-reach} max={reach} value={value} aria-label={label} onChange={(e) => setValue(Number(e.target.value))} onPointerUp={release} onKeyUp={release} onBlur={release} />
      <div className="pairs-steps">
        {[-10, -1, 1, 10].map((step) => (
          <button key={step} type="button" className="btn btn-secondary btn-sm" onClick={() => onSet(Math.round(pair.value) + step)}>{step > 0 ? `+${step}` : `−${-step}`}</button>
        ))}
      </div>
    </section>
  );
}

const EDGES: Record<KernDirection, [GroupSide, GroupSide]> = { ltr: ["right", "left"], rtl: ["left", "right"], vertical: ["bottom", "top"] };

/** Which letters the pair's value is for: these two, or their kerning groups. */
export function AppliesTo({ pair, first, second, direction, onApply }: {
  /** `first` and `second` as just laid out, so their groups are current. */
  pair: KernPair; first: Glyph; second: Glyph; direction: KernDirection;
  onApply: (left: string, right: string) => void;
}) {
  const [firstGroup, secondGroup] = pairGroups(direction, first, second);
  const left = pair.left.startsWith("@"), right = pair.right.startsWith("@");
  const value = left && right ? "both" : left ? "first" : right ? "second" : "pair";
  type Choice = "pair" | "first" | "second" | "both";
  const choices: { value: Choice; label: string }[] = [
    { value: "pair", label: t("This pair") },
    ...(firstGroup ? [{ value: "first" as const, label: t("All like {glyph}", { glyph: first.name }) }] : []),
    ...(secondGroup ? [{ value: "second" as const, label: t("All like {glyph}", { glyph: second.name }) }] : []),
    ...(firstGroup && secondGroup ? [{ value: "both" as const, label: t("Both groups") }] : []),
  ];
  const apply = (to: Choice) => onApply(
    (to === "first" || to === "both") && firstGroup ? `@${firstGroup}` : first.name,
    (to === "second" || to === "both") && secondGroup ? `@${secondGroup}` : second.name,
  );
  return (
    <section className="pairs-block">
      <h3 className="k-body-strong">{t("Applies to")}</h3>
      {choices.length > 1 ? <Segmented<Choice> label={t("Applies to")} value={value} options={choices} onChange={(to) => { if (to !== value) apply(to); }} /> : null}
      <p className="k-caption muted">{value !== "pair" ? t("Every glyph in the group gets this value.") : choices.length > 1 ? t("Only these two. A group pair stays for the other letters.") : t("These letters have no {edge} group to share it with.", { edge: EDGES[direction].join(" / ") })}</p>
    </section>
  );
}
