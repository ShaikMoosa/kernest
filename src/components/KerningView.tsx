import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { backend, type DocStatus, type GroupSide, type KernDirection, type KernPair, type KerningList, type TextLayout } from "../lib/backend";
import { AddIcon, CloseIcon, SearchIcon } from "./Icons";
import { t, tn } from "../lib/i18n";
import { useNewLayout } from "../lib/mode";
import { askUser } from "../lib/confirm";
import { ContextMenu } from "./ContextMenu";
import { useUnkerned, type CheckPair } from "./PairsToCheck";
import { AppliesTo, InWords, PairDrawing, PairsSidebar, SpaceControl, useDrawings, usePreviewPairs, type Show } from "./PairsScreen";
import { useZoomKeys, ZOOM_FACTOR } from "../lib/useZoomKeys";
import { useShownVersion } from "../lib/useShownVersion";

function ValueField({ value, label, disabled, onCommit, onInvalid }: { value: number | null; label?: string; disabled?: boolean; onCommit: (v: number) => void; onInvalid: (message: string) => void }) {
  const shown = value === null ? "" : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <input className={label ? "metric-input" : `metric-input kern-value${(value ?? 0) > 0 ? " is-positive" : ""}`} value={text} disabled={disabled} aria-label={label ?? t("Kerning value")} onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => {
        const raw = e.currentTarget.value;
        const v = Number(raw.trim().replace("−", "-") || "0");
        if (Number.isFinite(v) && raw !== shown) onCommit(v);
        else {
          if (!Number.isFinite(v)) onInvalid(t("Enter a number, such as 40 or -40."));
          setText(shown);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") { setText(shown); (e.target as HTMLInputElement).blur(); }
      }} />
  );
}

/** The box a pair is drawn in: Ctrl+wheel or the zoom keys enlarge the drawing. */
function PairBox({ decorative, children }: { decorative?: boolean; children: React.ReactNode }) {
  const [zoom, setZoom] = useState(1);
  const zoomRef = useZoomKeys((step) => setZoom((z) => (step ? Math.min(6, Math.max(1, z * ZOOM_FACTOR ** step)) : 1)));
  return (
    <div ref={zoomRef} className={`kern-preview${zoom > 1 ? " is-zoomed" : ""}`} style={{ "--zoom": zoom } as React.CSSProperties} aria-hidden={decorative}>{children}</div>
  );
}

/** The selected pair drawn large, with the first glyph of each group standing in for it. */
function PairPreview({ masterId, left, right, value, direction, version }: { masterId: string; left: string | null; right: string | null; value: number; direction: KernDirection; version: number }) {
  const [layout, setLayout] = useState<TextLayout | null>(null);
  useEffect(() => {
    if (!left || !right) { setLayout(null); return; }
    let live = true;
    backend.textLayout(`/${left} /${right}`.replace(/ /g, ""), masterId).then((l) => { if (live) setLayout(l); }, () => { if (live) setLayout(null); });
    return () => { live = false; };
  }, [masterId, left, right, version]);
  const [first, second] = (layout?.lines[0] ?? []).flatMap((it) => (it.type === "glyph" ? [it] : []));
  const asc = layout?.metrics.ascender ?? 800, desc = layout?.metrics.descender ?? -200;
  let box: string | null = null;
  let at: [string, string] = ["", ""];
  if (first && second && direction === "vertical") {
    // A column: the second glyph under the first, both centred.
    const w = Math.max(first.width, second.width);
    const next = first.vAdvance + value;
    at = [`translate(${-first.width / 2} ${first.vOrigin})`, `translate(${-second.width / 2} ${next + second.vOrigin})`];
    box = `${-w / 2 - 60} 0 ${w + 120} ${next + second.vAdvance}`;
  } else if (first && second) {
    // Right to left, the glyph read first stands on the right.
    const [a, b] = direction === "rtl" ? [second, first] : [first, second];
    const moved = a.width + value;
    at = direction === "rtl" ? [`translate(${moved} 0)`, "translate(0 0)"] : ["translate(0 0)", `translate(${moved} 0)`];
    box = `${-60} ${-asc} ${moved + b.width + 120} ${asc - desc}`;
  }
  return (
    <PairBox decorative>
      {box ? <svg viewBox={box}>{[first, second].map((g, i) => <path key={i} d={g.svg} transform={`${at[i]} scale(1 -1)`} />)}</svg> : <span className="k-caption muted">{t("Select a pair to preview it")}</span>}
    </PairBox>
  );
}

/** A glyph's vertical metrics, shown with vertical kerning. */
function VerticalInfo({ glyph, masterId, version, onChanged, onError }: { glyph: string; masterId: string; version: number; onChanged: (status: DocStatus) => void; onError: (e: unknown) => void }) {
  const [info, setInfo] = useState<{ tsb: number | null; bsb: number | null; origin: number; height: number } | null>(null);
  useEffect(() => {
    let live = true;
    backend.textLayout(`/${glyph}`, masterId, undefined, "vertical").then((l) => {
      const g = l.lines[0]?.[0];
      if (live) setInfo(g?.type === "glyph" ? { tsb: g.tsb, bsb: g.bsb, origin: g.vOrigin, height: g.vAdvance } : null);
    }, onError);
    return () => { live = false; };
  }, [glyph, masterId, version, onError]);
  if (!info) return null;
  const set = (which: "advance" | "origin" | "tsb" | "bsb", v: number) => backend.setVerticalMetric(glyph, masterId, which, v).then(onChanged, onError);
  return (
    <section className="kern-vertical-info">
      <h3 className="k-body-strong">{t("Vertical info — {glyph}", { glyph })}</h3>
      <div className="kern-vertical-fields">
        {([["tsb", t("TSB"), info.tsb], ["bsb", t("BSB"), info.bsb], ["origin", t("Origin"), info.origin], ["advance", t("Height"), info.height]] as const).map(([which, label, value]) => (
          <label key={which} className="info-field">
            <span className="k-caption muted">{label}</span>
            <ValueField value={value === null ? null : Math.round(value)} label={label} disabled={value === null} onCommit={(v) => set(which, v)} onInvalid={onError} />
          </label>
        ))}
      </div>
    </section>
  );
}

const DIRECTIONS: KernDirection[] = ["ltr", "rtl", "vertical"];
/** The edge of a glyph each side of a pair is grouped by. */
const EDGES: Record<KernDirection, [GroupSide, GroupSide]> = { ltr: ["right", "left"], rtl: ["left", "right"], vertical: ["bottom", "top"] };

/** Kerning › Copy keeps the pairs here, so Paste works in another master or font. */
// Kept where every font window can read it (SMO-465).
const CLIP_KEY = "kernest.kerningClipboard";
interface CopiedKerning { from: string; pairs: KernPair[]; direction?: KernDirection }
function readCopied(): CopiedKerning | null {
  try {
    return JSON.parse(localStorage.getItem(CLIP_KEY) ?? "null");
  } catch {
    return null;
  }
}

type Match = "contains" | "exact" | "starts";
interface SearchOptions { match: Match; groups: boolean; exceptions: boolean; left: boolean; right: boolean; selected: boolean }
const DEFAULT_OPTIONS: SearchOptions = { match: "contains", groups: true, exceptions: true, left: true, right: true, selected: false };

interface Props {
  /** The text being spaced, for Used in the preview and In words. */
  previewText?: string;
  /** The new layout's Words / Pairs switch, first in the bar. */
  modes?: React.ReactNode;
  masterId: string;
  masterName: string;
  version: number;
  /** False while its tab is hidden: the font isn't read again until it shows. */
  onScreen?: boolean;
  onChanged: (status: DocStatus) => void;
  onError: (e: unknown) => void;
  /** Glyphs selected in the Font View, for "Only glyphs selected in the Glyphs tab". */
  fontSelection?: string[];
  /** Opens a text tab, where Alt+←/→ kerns at the cursor. */
  onOpenText?: () => void;
  /** A pair to select, from a click on a kerning bar in a text tab; `seq` changes on each click. */
  focus?: { left: string; right: string; direction: KernDirection; seq: number } | null;
}

/** S07 · Kerning window: every pair in the current master, one direction at a time. */
export function KerningView({ masterId, masterName, version: fontVersion, onScreen = true, onChanged, onError, fontSelection = [], onOpenText, focus, modes, previewText = "" }: Props) {
  const version = useShownVersion(fontVersion, onScreen);
  const newLayout = useNewLayout();
  const [showing, setShowing] = useState<Show>("all");
  // A pair picked from Not kerned yet: shown at 0, stored once it gets a value.
  const [pending, setPending] = useState<{ left: string; right: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; which: "copy" | "paste" } | null>(null);
  const [direction, setDirection] = useState<KernDirection>("ltr");
  const [data, setData] = useState<KerningList | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState({ left: "", right: "", value: "" });
  const [showMembers, setShowMembers] = useState(false);
  const [allMasters, setAllMasters] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(readCopied);
  useEffect(() => {
    const changed = (e: StorageEvent) => { if (e.key === CLIP_KEY) setCopied(readCopied()); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const [options, setOptions] = useState<SearchOptions>(DEFAULT_OPTIONS);
  const [selected, setSelected] = useState<string | null>(null);
  // Ctrl+click and Shift+click mark more pairs, to copy or delete them together.
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [sort, setSort] = useState<{ by: "left" | "value" | "right"; down: boolean } | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  // Select the pair a text tab asked for, clearing any search that would hide it.
  const [focused, setFocused] = useState<number | null>(null);
  if (focus && focus.seq !== focused) {
    setFocused(focus.seq);
    setDirection(focus.direction);
    setQuery("");
    setOptions(DEFAULT_OPTIONS);
    setSelected(`${focus.left}|${focus.right}`);
  }
  useEffect(() => {
    tableRef.current?.querySelector("tr.is-selected")?.scrollIntoView({ block: "nearest" });
  }, [selected, data]);
  // A slow answer for a tab already left is dropped.
  const shownDirection = useRef(direction);
  useLayoutEffect(() => { shownDirection.current = direction; }, [direction]);
  const reload = useCallback(() => backend.kerningList(masterId, direction).then((list) => { if (shownDirection.current === direction) setData(list); }, onError), [masterId, direction, onError]);
  useEffect(() => { reload(); }, [reload, version]);

  const tidy = async (compress: boolean) => {
    try {
      const r = await backend.tidyKerning(masterId, allMasters, compress, direction);
      onChanged(r.status);
      await reload();
      const { moved, removed, kept } = r.tidy;
      setNote(compress
        ? t("Compress: {moved} moved to groups, {removed} removed as the same as their group, {kept} kept as exceptions.", { moved, removed, kept })
        : t("Clean Up: {removed} pairs removed (zero, naming nothing, or the same as their group).", { removed }));
    } catch (e) {
      onError(e);
    }
  };
  const copy = () => {
    // Several marked pairs are copied on their own; otherwise the whole master.
    const some = marked.size > 1 ? (data?.pairs ?? []).filter((p) => marked.has(`${p.left}|${p.right}`)) : data?.pairs ?? [];
    const next = { from: masterName, pairs: some.map((p) => ({ ...p })), direction };
    setCopied(next);
    try {
      localStorage.setItem(CLIP_KEY, JSON.stringify(next));
    } catch {
      // Without storage the copy stays in this window.
    }
    const text = next.pairs.map((p) => `${p.left}\t${p.right}\t${p.value}`).join("\n");
    navigator.clipboard?.writeText(text).catch(() => {});
    setNote(t("Copied {n} pairs from {master}.", { n: next.pairs.length, master: masterName }));
  };
  // Pairs name groups by their direction, so they only paste into the same one.
  const pasteable = copied && (copied.direction ?? "ltr") === direction ? copied : null;
  const paste = async (overwrite: boolean) => {
    const copied = pasteable;
    if (!copied) return;
    try {
      onChanged(await backend.pasteKerning(masterId, copied.pairs, overwrite, direction));
      await reload();
      setNote(overwrite
        ? t("Pasted {n} pairs from {master}, replacing values already here.", { n: copied.pairs.length, master: copied.from })
        : t("Pasted pairs from {master}, keeping values already here.", { master: copied.from }));
    } catch (e) {
      onError(e);
    }
  };
  const membersOf = (side: string, left: boolean) => (left ? data?.leftMembers : data?.rightMembers)?.[side.slice(1)] ?? [];
  const members = (side: string, left: boolean) => {
    if (!showMembers || !side.startsWith("@")) return null;
    const list = membersOf(side, left);
    return <div className="kern-members k-caption muted">{list.length ? list.join(" ") : t("no glyphs")}</div>;
  };

  const set = async (left: string, right: string, value: number) => {
    try {
      onChanged(await backend.setKerningPair(masterId, left, right, value, direction));
      await reload();
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };

  const isGroupPair = (p: KernPair) => p.left.startsWith("@") && p.right.startsWith("@");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const picked = new Set(fontSelection);
    const sideMatches = (side: string, left: boolean) => {
      if (options.selected) {
        const glyphs = side.startsWith("@") ? membersOf(side, left) : [side];
        if (!glyphs.some((g) => picked.has(g))) return false;
      }
      if (!q) return true;
      const s = side.toLowerCase();
      return options.match === "exact" ? s === q || s === `@${q}` : options.match === "starts" ? s.replace(/^@/, "").startsWith(q.replace(/^@/, "")) : s.includes(q);
    };
    return (data?.pairs ?? []).filter((p) => {
      if (isGroupPair(p) ? !options.groups : !options.exceptions) return false;
      if (!q && !options.selected) return true;
      // Two letters name a pair: "To".
      if (newLayout && !options.selected && q.length === 2 && p.left.toLowerCase() === q[0] && p.right.toLowerCase() === q[1]) return true;
      return (options.left && sideMatches(p.left, true)) || (options.right && sideMatches(p.right, false));
    });
    // membersOf reads data, which is a dependency already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query, options, fontSelection, newLayout]);
  const groupPairs = data?.pairs.filter(isGroupPair).length ?? 0;
  const pairKey = (p: KernPair) => `${p.left}|${p.right}`;
  const previewPairs = usePreviewPairs(masterId, direction, newLayout ? previewText : "", version);
  const inShow = (p: KernPair, which: Show) => which === "all" || (which === "groups" ? isGroupPair(p) : which === "single" ? !isGroupPair(p) : previewPairs.has(pairKey(p)));
  const listed = newLayout ? shown.filter((p) => inShow(p, showing)) : shown;
  const sorted = sort
    ? [...listed].sort((a, b) => (sort.by === "value" ? a.value - b.value : a[sort.by].localeCompare(b[sort.by])) * (sort.down ? -1 : 1))
    : listed;
  const current = listed.find((p) => pairKey(p) === selected)
    ?? (pending && selected === pairKey({ ...pending, value: 0 }) ? { ...pending, value: 0 } : null);
  const chosen = sorted.filter((p) => marked.has(pairKey(p)) || pairKey(p) === selected);
  const pick = (key: string, e: React.MouseEvent) => {
    if (e.ctrlKey) {
      const next = new Set(marked);
      if (selected) next.add(selected);
      const added = !next.delete(key);
      if (added) next.add(key);
      setMarked(next);
      // Unmarking the current pair hands that over to another marked one.
      setSelected(added ? key : [...next][0] ?? null);
      return;
    } else if (e.shiftKey && selected) {
      const keys = sorted.map(pairKey);
      const [from, to] = [keys.indexOf(selected), keys.indexOf(key)].sort((a, b) => a - b);
      setMarked(new Set(keys.slice(from, to + 1)));
      return;
    } else {
      setMarked(new Set());
    }
    setSelected(key);
  };
  /** A value typed or nudged in the new layout: "All masters" writes it to each. */
  const change = async (left: string, right: string, value: number) => {
    if (allMasters) {
      try {
        const info = await backend.fontInfo();
        for (const m of info.masters) if (m.id !== masterId) onChanged(await backend.setKerningPair(m.id, left, right, value, direction));
      } catch (e) {
        onError(e);
        return false;
      }
    }
    return set(left, right, value);
  };
  /**
   * Moves the value to another of the pair's keys; a wider one replaces the narrower.
   * With "All masters" each master moves its own value. A different value already
   * under the new key is replaced only after asking.
   */
  const applyTo = async (pair: KernPair, left: string, right: string) => {
    const wider = (to: string, from: string) => to === from || (to.startsWith("@") && !from.startsWith("@"));
    try {
      const masters = allMasters ? (await backend.fontInfo()).masters : [{ id: masterId, name: masterName }];
      const moves: { id: string; name: string; value: number; was: number | undefined }[] = [];
      for (const m of masters) {
        const { pairs } = await backend.kerningList(m.id, direction);
        const at = (l: string, r: string) => pairs.find((p) => p.left === l && p.right === r)?.value;
        const value = at(pair.left, pair.right);
        if (value !== undefined) moves.push({ id: m.id, name: m.name, value, was: at(left, right) });
      }
      const lost = moves.filter((m) => m.was !== undefined && m.was !== m.value);
      if (lost.length && !(await askUser({
        title: t("Replace kerning?"),
        message: t("{left} {right} already has its own kerning: {values}. Replace it?", { left, right, values: lost.map((m) => `${m.name} ${m.was} → ${m.value}`).join(", ") }),
        okLabel: t("Replace"),
        danger: true,
      }))) return;
      for (const m of moves) {
        onChanged(await backend.setKerningPair(m.id, left, right, m.value, direction));
        if (wider(left, pair.left) && wider(right, pair.right)) onChanged(await backend.setKerningPair(m.id, pair.left, pair.right, 0, direction));
      }
      await reload();
    } catch (e) {
      onError(e);
      return;
    }
    setPending({ left, right });
    setSelected(`${left}|${right}`);
  };
  const addUnkerned = (p: CheckPair) => {
    setShowing("all");
    setQuery("");
    setMarked(new Set());
    setPending({ left: p.left.name, right: p.right.name });
    setSelected(`${p.left.name}|${p.right.name}`);
  };
  const copyToMasters = async (overwrite: boolean) => {
    const some = marked.size > 1 ? (data?.pairs ?? []).filter((p) => marked.has(pairKey(p))) : data?.pairs ?? [];
    try {
      const info = await backend.fontInfo();
      const others = info.masters.filter((m) => m.id !== masterId);
      for (const m of others) onChanged(await backend.pasteKerning(m.id, some, overwrite, direction));
      setNote(others.length ? t("Copied {n} pairs to the other masters.", { n: some.length }) : t("This font has only one master."));
    } catch (e) {
      onError(e);
    }
  };
  const remove = async () => {
    for (const p of chosen) {
      if (allMasters) {
        // In every master that has the pair, as one run of steps.
        try {
          const info = await backend.fontInfo();
          for (const m of info.masters) if (m.id !== masterId) onChanged(await backend.setKerningPair(m.id, p.left, p.right, 0, direction));
        } catch (e) {
          onError(e);
          break;
        }
      }
      if (!(await set(p.left, p.right, 0))) break;
    }
    setMarked(new Set());
    setSelected(null);
  };
  const tableKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "Delete" && chosen.length) { e.preventDefault(); remove(); return; }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const at = sorted.findIndex((p) => pairKey(p) === selected);
    const next = sorted[Math.max(0, Math.min(sorted.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
    if (next) { setSelected(pairKey(next)); setMarked(new Set()); }
  };
  const header = (by: "left" | "value" | "right", label: string, className?: string) => (
    <th className={className} aria-sort={sort?.by === by ? (sort.down ? "descending" : "ascending") : "none"}>
      <button type="button" className="kern-sort" onClick={() => setSort({ by, down: sort?.by === by && !sort.down })}>{label}{sort?.by === by ? (sort.down ? " ↓" : " ↑") : ""}</button>
    </th>
  );
  const [firstLabel, secondLabel] = {
    ltr: [t("Left"), t("Right")],
    rtl: [t("Right (first)"), t("Left (second)")],
    vertical: [t("Top (first)"), t("Bottom (second)")],
  }[direction];
  const show = (next: KernDirection) => {
    if (next === direction) return;
    setDirection(next);
    setData(null);
    setSelected(null);
    setMarked(new Set());
    setNote(null);
  };
  // The preview draws the first glyph of a group in place of the group.
  const stand = (side: string, left: boolean) => (side.startsWith("@") ? membersOf(side, left)[0] ?? null : side);

  const drawings = useDrawings(masterId, newLayout ? [...new Set([...sorted, ...(current ? [current] : [])].flatMap((p) => [stand(p.left, true), stand(p.right, false)]).filter((n): n is string => !!n))] : [], version);
  const unkerned = useUnkerned(masterId, version, newLayout && direction === "ltr");
  const draw = (p: KernPair) => <PairDrawing first={drawings.glyphs[stand(p.left, true) ?? ""]} second={drawings.glyphs[stand(p.right, false) ?? ""]} value={p.value} direction={direction} drawings={drawings} />;
  const matchOptions = (
    <>
          <select className="select kern-match" value={options.match} onChange={(e) => setOptions({ ...options, match: e.target.value as Match })} aria-label={t("How the filter matches")}>
            <option value="contains">{t("Pair contains")}</option>
            <option value="exact">{t("Pair side is exactly")}</option>
            <option value="starts">{t("Pair side starts with")}</option>
          </select>
          <label className="check-row"><input type="checkbox" checked={options.groups} onChange={(e) => setOptions({ ...options, groups: e.target.checked })} /><span className="k-body">{t("Is a group")}</span></label>
          <label className="check-row"><input type="checkbox" checked={options.exceptions} onChange={(e) => setOptions({ ...options, exceptions: e.target.checked })} /><span className="k-body">{t("Is not a group")}</span></label>
          <label className="check-row"><input type="checkbox" checked={options.left} onChange={(e) => setOptions({ ...options, left: e.target.checked })} /><span className="k-body">{direction === "ltr" ? t("Search left side") : t("Search first side")}</span></label>
          <label className="check-row"><input type="checkbox" checked={options.right} onChange={(e) => setOptions({ ...options, right: e.target.checked })} /><span className="k-body">{direction === "ltr" ? t("Search right side") : t("Search second side")}</span></label>
          <label className="check-row" title={fontSelection.length ? undefined : t("Select glyphs in the Glyphs tab first.")}>
            <input type="checkbox" checked={options.selected} disabled={!fontSelection.length && !options.selected} onChange={(e) => setOptions({ ...options, selected: e.target.checked })} />
            <span className="k-body">{t("Only glyphs selected in the Glyphs tab")}</span>
          </label>
          <button type="button" className="btn btn-link kern-reset" onClick={() => setOptions(DEFAULT_OPTIONS)}>{t("Reset options")}</button>
    </>
  );
  const groupEditor = current && ([[current.left, true], [current.right, false]] as const).filter(([side]) => side.startsWith("@")).map(([side, left]) => (
            <div key={`${side}:${left}`} className="kern-group-members">
              <p className="k-caption muted">{t("Group {name} · {side}", { name: side, side: left ? firstLabel : secondLabel })}</p>
              <label className="info-field" title={t("Renames the group in every glyph and pair")}>
                <span className="k-caption muted">{t("Rename group")}</span>
                <input key={`${side}:${left}`} className="metric-input anchor-name-input" aria-label={t("Rename group")} defaultValue={side.slice(1)}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  onBlur={async (e) => {
                    const name = e.target.value.trim().replace(/^@/, "");
                    if (!name || name === side.slice(1)) { e.target.value = side.slice(1); return; }
                    try {
                      onChanged(await backend.renameKerningGroup(EDGES[direction][left ? 0 : 1], side.slice(1), name));
                      setSelected(left ? `@${name}|${current.right}` : `${current.left}|@${name}`);
                      await reload();
                    } catch (err) {
                      e.target.value = side.slice(1);
                      onError(err);
                    }
                  }} />
              </label>
              <div className="kern-chips">{membersOf(side, left).map((g) => <span key={g} className="pill pill-static">{g}</span>)}</div>
            </div>
  ));

  if (newLayout) {
    const total = data?.pairs.length ?? 0;
    const firstName = current ? stand(current.left, true) : null, secondName = current ? stand(current.right, false) : null;
    const first = drawings.glyphs[firstName ?? ""], second = drawings.glyphs[secondName ?? ""];
    const counts = Object.fromEntries((["all", "groups", "single", "preview"] as const).map((w) => [w, data?.pairs.filter((p) => inShow(p, w)).length ?? 0])) as Record<Show, number>;
    const openMenu = (which: "copy" | "paste") => (e: React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.top, which }); };
    return (
      <div className="kerningview pairs-screen">
        <PairsSidebar modes={modes} show={showing} onShow={(w) => { setShowing(w); setMarked(new Set()); }} counts={counts} unkerned={unkerned} onAdd={addUnkerned} direction={direction} onDirection={show} />
        <div className="pairs-main">
          <header className="pairs-head">
            <div>
              <h2 className="k-title">{t("Kerning pairs")}</h2>
              <p className="k-caption muted">{tn(total, "{n} pair in {master}", "{n} pairs in {master}", { master: masterName })}</p>
            </div>
            <span className="spacer" />
            <label className="search kern-search">
              <SearchIcon />
              <input placeholder={t("T, @O or To")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Filter glyphs or @groups")} />
            </label>
            <button type="button" className="btn btn-primary" aria-pressed={adding} onClick={() => setAdding(!adding)}><AddIcon size={14} /> {t("Pair")}</button>
          </header>
          {note && (
            <output className="notice k-caption kern-note">
              {note} <button type="button" className="link-btn" onClick={() => setNote(null)}>{t("Close")}</button>
            </output>
          )}
          <div className="kern-table-wrap pairs-table" role="presentation" tabIndex={-1} onKeyDown={tableKey}>
            <table className="kern-table" ref={tableRef}>
              <thead>
                <tr><th>{t("Preview")}</th>{header("left", firstLabel)}{header("right", secondLabel)}{header("value", t("Space"), "num")}<th>{t("Applies to")}</th><th aria-label={t("Actions")} /></tr>
              </thead>
              <tbody>
                {adding && (
                  <tr className="add-row">
                    <td aria-hidden="true" />
                    <td><input className="metric-input side-input" placeholder={t("glyph or @group")} value={draft.left} onChange={(e) => setDraft({ ...draft, left: e.target.value })} list="kern-groups" aria-label={firstLabel} /></td>
                    <td><input className="metric-input side-input" placeholder={t("glyph or @group")} value={draft.right} onChange={(e) => setDraft({ ...draft, right: e.target.value })} list="kern-groups" aria-label={secondLabel} /></td>
                    <td className="num"><input className="metric-input kern-value" placeholder="0" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} aria-label={t("Kerning value")} /></td>
                    <td colSpan={2}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                        const v = Number(draft.value.replace("−", "-"));
                        if (!Number.isFinite(v) || v === 0) return onError(t("Enter a non-zero kerning value."));
                        if (await change(draft.left, draft.right, v)) { setSelected(`${draft.left}|${draft.right}`); setDraft({ left: "", right: "", value: "" }); setAdding(false); }
                      }}>{t("Add pair")}</button>
                    </td>
                  </tr>
                )}
                {sorted.map((p) => {
                  const key = pairKey(p);
                  const sides = Number(p.left.startsWith("@")) + Number(p.right.startsWith("@"));
                  return (
                    <tr key={key} className={selected === key || marked.has(key) ? "is-selected" : undefined} onClick={(e) => pick(key, e)} aria-selected={selected === key || marked.has(key)}>
                      <td className="pairs-cell">{draw(p)}</td>
                      <td className={p.left.startsWith("@") ? "side group" : "side"}>{p.left}{members(p.left, true)}</td>
                      <td className={p.right.startsWith("@") ? "side group" : "side"}>{p.right}{members(p.right, false)}</td>
                      <td className="num" onFocus={() => { setSelected(key); setMarked(new Set()); }}><ValueField value={p.value} onCommit={(v) => change(p.left, p.right, v)} onInvalid={onError} /></td>
                      <td><span className={`pill ${sides ? "pill-group" : "pill-exception"}`}>{sides === 2 ? t("Whole group") : sides === 1 ? t("One group") : t("One pair")}</span></td>
                      <td><button type="button" className="icon-btn kern-delete" aria-label={t("Delete {left} {right}", { left: p.left, right: p.right })} title={t("Delete pair")} onClick={(e) => { e.stopPropagation(); change(p.left, p.right, 0); }}><CloseIcon size={14} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data && sorted.length === 0 && (
              <div className="empty">
                <p className="k-subtitle">{total ? t("No pairs to show") : t("No kerning pairs in {master}", { master: masterName })}</p>
                <p className="k-caption muted">{t("Open a text tab (Ctrl+T), put the cursor between two glyphs and press Alt+←/→, or add a pair above.")}</p>
                {!total && onOpenText && <button type="button" className="btn btn-secondary" onClick={onOpenText}>{t("Open a Text Tab")}</button>}
              </div>
            )}
            <datalist id="kern-groups">{data?.groups.map((g) => <option key={g} value={`@${g}`}>{`@${g}`}</option>)}</datalist>
          </div>
          <footer className="pairs-foot">
            <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" disabled={!total} onClick={openMenu("copy")}>{t("Copy to other masters…")}</button>
            <button type="button" className="btn btn-secondary btn-sm" title={`${t("Clean Up")}: ${t("Removes zero pairs, pairs naming missing glyphs or groups, and exceptions equal to their group")}`} onClick={() => tidy(false)}>{t("Remove unused")}</button>
            <button type="button" className="btn btn-secondary btn-sm" title={`${t("Compress")}: ${t("Moves glyph pairs one step up to their groups (T–m → @T–m → @T–@n); real exceptions stay")}`} onClick={() => tidy(true)}>{t("Merge into groups")}</button>
            <button type="button" className="btn btn-secondary btn-sm" aria-haspopup="menu" disabled={!pasteable} onClick={openMenu("paste")}>{t("Paste")} ▾</button>
            {chosen.length > 1 && <button type="button" className="btn btn-danger btn-sm" onClick={remove}>{tn(chosen.length, "Delete {n} pair", "Delete {n} pairs")}</button>}
            <span className="spacer" />
            <span className="k-caption muted">{t("Set to 0 to remove a pair")}</span>
          </footer>
          {menu && (
            <ContextMenu x={menu.x} y={menu.y} label={menu.which === "copy" ? t("Copy to other masters…") : t("Paste")} onClose={() => setMenu(null)} items={menu.which === "copy" ? [
              { label: t("Keep values already there"), onSelect: () => copyToMasters(false) },
              { label: t("Replace values already there"), onSelect: () => copyToMasters(true) },
              { label: t("Copy to the clipboard"), onSelect: copy, separatorBefore: true },
            ] : [
              { label: t("Paste (Overwrite)"), onSelect: () => paste(true) },
              { label: t("Paste (Keep)"), onSelect: () => paste(false) },
            ]} />
          )}
        </div>
        <aside className="kern-side pairs-panel" aria-label={t("Pair details")}>
          {current && <div className="pairs-row"><h3 className="k-subtitle"><bdi>{current.left} {current.right}</bdi></h3><span className="k-caption muted">{t("pair")}</span></div>}
          <div className="pairs-row">
            <span className="k-caption muted">{t("Changes go to")}</span>
            <fieldset className="segmented" aria-label={t("Changes go to")}>
              {[false, true].map((all) => <button key={String(all)} type="button" className={`segment${allMasters === all ? " is-selected" : ""}`} aria-pressed={allMasters === all} title={all ? t("Values, deleting, Remove unused and Merge into groups work on every master") : undefined} onClick={() => setAllMasters(all)}>{all ? t("All masters") : t("This master")}</button>)}
            </fieldset>
          </div>
          {current ? (
            <>
              <PairBox>{draw(current)}</PairBox>
              <SpaceControl pair={current} label={t("Between {left} and {right}", { left: current.left, right: current.right })} onSet={(v) => change(current.left, current.right, v)} />
              {first && second && <AppliesTo pair={current} first={first} second={second} direction={direction} onApply={(l, r) => applyTo(current, l, r)} />}
              {direction !== "vertical" && firstName && secondName && (
                <section className="pairs-block">
                  <h3 className="k-body-strong">{t("In words")}</h3>
                  <InWords masterId={masterId} left={firstName} right={secondName} direction={direction} previewText={previewText} version={version} />
                </section>
              )}
              {groupEditor}
              {direction === "vertical" && [...new Set([firstName, secondName])].map((g) => g && (
                <VerticalInfo key={g} glyph={g} masterId={masterId} version={version} onChanged={onChanged} onError={onError} />
              ))}
            </>
          ) : <p className="k-caption muted">{t("Select a pair to preview it")}</p>}
          <details className="pairs-block">
            <summary className="k-body-strong">{t("Search options")}</summary>
            {matchOptions}
            <label className="check-row"><input type="checkbox" checked={showMembers} onChange={(e) => setShowMembers(e.target.checked)} /><span className="k-body">{t("Show All Glyphs")}</span></label>
          </details>
        </aside>
      </div>
    );
  }

  return (
    <div className="kerningview">
      <div className="toolbar">
        {modes}
        <h2 className="k-subtitle">{t("Kerning — {master}", { master: masterName })}</h2>
        <fieldset className="segmented" aria-label={t("Kerning direction")}>
          {DIRECTIONS.map((d) => (
            <button key={d} type="button" className={`segment${direction === d ? " is-selected" : ""}`} aria-pressed={direction === d} onClick={() => show(d)}>
              {{ ltr: t("Left to right"), rtl: t("Right to left"), vertical: t("Vertical") }[d]}
            </button>
          ))}
        </fieldset>
        <span className="spacer" />
        <label className="search kern-search">
          <SearchIcon />
          <input placeholder={t("Filter glyphs or @groups")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Filter glyphs or @groups")} />
        </label>
      </div>
      {note && (
        <p className="notice k-caption kern-note" role="status">
          {note} <button type="button" className="link-btn" onClick={() => setNote(null)}>{t("Close")}</button>
        </p>
      )}
      <div className="kern-body">
        <div className="kern-main">
          <div className="kern-table-wrap" role="presentation" tabIndex={-1} onKeyDown={tableKey}>
            <table className="kern-table" ref={tableRef}>
              <thead>
                <tr>{header("left", firstLabel)}{header("value", t("Value"), "num")}{header("right", secondLabel)}<th>{t("Type")}</th><th aria-label={t("Actions")} /></tr>
              </thead>
              <tbody>
                <tr className="add-row">
                  <td><input className="metric-input side-input" placeholder={t("glyph or @group")} value={draft.left} onChange={(e) => setDraft({ ...draft, left: e.target.value })} list="kern-groups" aria-label={firstLabel} /></td>
                  <td className="num"><input className="metric-input kern-value" placeholder="0" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} aria-label={t("Kerning value")} /></td>
                  <td><input className="metric-input side-input" placeholder={t("glyph or @group")} value={draft.right} onChange={(e) => setDraft({ ...draft, right: e.target.value })} list="kern-groups" aria-label={secondLabel} /></td>
                  <td colSpan={2}>
                    <button className="btn btn-secondary btn-sm" onClick={async () => {
                      const v = Number(draft.value.replace("−", "-"));
                      if (!Number.isFinite(v) || v === 0) return onError(t("Enter a non-zero kerning value."));
                      if (await set(draft.left, draft.right, v)) { setSelected(`${draft.left}|${draft.right}`); setDraft({ left: "", right: "", value: "" }); }
                    }}><AddIcon size={14} /> {t("Add pair")}</button>
                  </td>
                </tr>
                {sorted.map((p) => {
                  const group = isGroupPair(p);
                  const key = pairKey(p);
                  return (
                    <tr key={key} className={selected === key || marked.has(key) ? "is-selected" : undefined} onClick={(e) => pick(key, e)} aria-selected={selected === key || marked.has(key)}>
                      <td className={p.left.startsWith("@") ? "side group" : "side glyph"}>{p.left}{members(p.left, true)}</td>
                      <td className="num"><ValueField value={p.value} onCommit={(v) => set(p.left, p.right, v)} onInvalid={onError} /></td>
                      <td className={p.right.startsWith("@") ? "side group" : "side glyph"}>{p.right}{members(p.right, false)}</td>
                      <td><span className={`pill ${group ? "pill-group" : "pill-exception"}`}>{group ? t("group") : t("exception")}</span></td>
                      <td><button className="icon-btn kern-delete" aria-label={t("Delete {left} {right}", { left: p.left, right: p.right })} title={t("Delete pair")} onClick={(e) => { e.stopPropagation(); set(p.left, p.right, 0); }}><CloseIcon size={14} /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data && shown.length === 0 && (
              <div className="empty">
                <p className="k-subtitle">{data.pairs.length ? t("No pairs match “{query}”", { query }) : t("No kerning pairs in {master}", { master: masterName })}</p>
                <p className="k-caption muted">{t("Open a text tab (Ctrl+T), put the cursor between two glyphs and press Alt+←/→, or add a pair above.")}</p>
                {!data.pairs.length && (
                  <div className="row">
                    {onOpenText && <button type="button" className="btn btn-primary" onClick={onOpenText}>{t("Open a Text Tab")}</button>}
                    {pasteable && <button type="button" className="btn btn-secondary" onClick={() => paste(false)}>{t("Paste pairs from {master}", { master: pasteable.from })}</button>}
                  </div>
                )}
              </div>
            )}
            <datalist id="kern-groups">{data?.groups.map((g) => <option key={g} value={`@${g}`} />)}</datalist>
          </div>
          <p className="k-caption muted kern-direction-note">{t("Each direction has its own pairs and groups. Vertical kerning uses top and bottom groups.")}</p>
          {direction === "vertical" && current && [...new Set([stand(current.left, true), stand(current.right, false)])].map((g) => g && (
            <VerticalInfo key={g} glyph={g} masterId={masterId} version={version} onChanged={onChanged} onError={onError} />
          ))}
          <footer className="kern-footer">
            <button type="button" className="btn btn-danger btn-sm" disabled={!chosen.length} title={t("Delete pair")} aria-label={t("Delete the selected pair")}
              onClick={remove}>−</button>
            <button type="button" className="btn btn-secondary btn-sm" title={t("Removes zero pairs, pairs naming missing glyphs or groups, and exceptions equal to their group")} onClick={() => tidy(false)}>{t("Clean Up")}</button>
            <button type="button" className="btn btn-secondary btn-sm" title={t("Moves glyph pairs one step up to their groups (T–m → @T–m → @T–@n); real exceptions stay")} onClick={() => tidy(true)}>{t("Compress")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!data?.pairs.length} onClick={copy}>{t("Copy")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!pasteable} onClick={() => paste(true)}>{t("Paste (Overwrite)")}</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!pasteable} onClick={() => paste(false)}>{t("Paste (Keep)")}</button>
            <label className="check-row" title={t("Compress, Clean Up and deleting pairs work on every master")}>
              <input type="checkbox" checked={allMasters} onChange={(e) => setAllMasters(e.target.checked)} />
              <span className="k-caption">{t("All masters")}</span>
            </label>
            <label className="check-row" title={t("List the glyphs in each group under its name")}>
              <input type="checkbox" checked={showMembers} onChange={(e) => setShowMembers(e.target.checked)} />
              <span className="k-caption">{t("Show All Glyphs")}</span>
            </label>
            <span className="spacer" />
            <span className="k-caption muted">
              {chosen.length ? `${tn(chosen.length, "{n} selected", "{n} selected")} · ` : ""}
              {t("{pairs} pairs ({groups} group, {exceptions} exceptions)", { pairs: data?.pairs.length ?? 0, groups: groupPairs, exceptions: (data?.pairs.length ?? 0) - groupPairs })}
              {shown.length !== (data?.pairs.length ?? 0) ? ` · ${tn(shown.length, "{n} shown", "{n} shown")}` : ""}
              {" · "}{t("A value of 0 deletes a pair")}
            </span>
          </footer>
        </div>
        <aside className="kern-side" aria-label={t("Pair details")}>
          <PairPreview masterId={masterId} version={version} direction={direction} value={current?.value ?? 0} left={current ? stand(current.left, true) : null} right={current ? stand(current.right, false) : null} />
          <p className="k-overline muted">{t("Search options")}</p>
          {matchOptions}
          {groupEditor}
        </aside>
      </div>
    </div>
  );
}
