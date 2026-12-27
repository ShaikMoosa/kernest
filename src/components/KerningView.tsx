import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { backend, type DocStatus, type GroupSide, type KernDirection, type KernPair, type KerningList, type TextLayout } from "../lib/backend";
import { AddIcon, CloseIcon, SearchIcon } from "./Icons";
import { t, tn } from "../lib/i18n";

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
    <div className="kern-preview" aria-hidden="true">
      {box ? <svg viewBox={box}>{[first, second].map((g, i) => <path key={i} d={g.svg} transform={`${at[i]} scale(1 -1)`} />)}</svg> : <span className="k-caption muted">{t("Select a pair to preview it")}</span>}
    </div>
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
  /** The new layout's Words / Pairs switch, first in the bar. */
  modes?: React.ReactNode;
  masterId: string;
  masterName: string;
  version: number;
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
export function KerningView({ masterId, masterName, version, onChanged, onError, fontSelection = [], onOpenText, focus, modes }: Props) {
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
      return (options.left && sideMatches(p.left, true)) || (options.right && sideMatches(p.right, false));
    });
    // membersOf reads data, which is a dependency already.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query, options, fontSelection]);
  const groupPairs = data?.pairs.filter(isGroupPair).length ?? 0;
  const pairKey = (p: KernPair) => `${p.left}|${p.right}`;
  const sorted = sort
    ? [...shown].sort((a, b) => (sort.by === "value" ? a.value - b.value : a[sort.by].localeCompare(b[sort.by])) * (sort.down ? -1 : 1))
    : shown;
  const current = shown.find((p) => pairKey(p) === selected) ?? null;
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
          {current && ([[current.left, true], [current.right, false]] as const).filter(([side]) => side.startsWith("@")).map(([side, left]) => (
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
          ))}
        </aside>
      </div>
    </div>
  );
}
