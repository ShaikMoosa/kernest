// The Groups screen (SMO-536): kerning groups as cards, one side at a time.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { backend, type DocStatus, type FontView, type GlyphSummary, type GroupSuggestion } from "../lib/backend";
import { t, tn } from "../lib/i18n";
import { askUser } from "../lib/confirm";
import { ContextMenu } from "./ContextMenu";
import { AddIcon, CloseIcon, SearchIcon } from "./Icons";
import { Segmented } from "./ui/Segmented";
import { Switch } from "./ui/Switch";
import { useShownVersion } from "../lib/useShownVersion";

type Side = "right" | "left";
/** How many ungrouped letters are listed before the search has to narrow them. */
const LOOSE_SHOWN = 80;

const groupOf = (g: GlyphSummary, side: Side) => (side === "right" ? g.rightGroup : g.leftGroup);

/** The glyphs typed into "Add", one per word: a glyph name or a single character. */
function typed(text: string, glyphs: GlyphSummary[]): { names: string[]; unknown: string[] } {
  const names = new Set<string>(), unknown: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const found = glyphs.find((g) => g.name === word) ?? glyphs.find((g) => g.character === word);
    if (found) names.add(found.name);
    else unknown.push(word);
  }
  return { names: [...names], unknown };
}

/** The glyphs whose spacing follows another's, by the glyph they follow. */
function linked(glyphs: GlyphSummary[]) {
  const names = new Set(glyphs.map((g) => g.name));
  const follow = new Map<string, { followers: string[]; waiting: boolean }>();
  for (const g of glyphs) {
    const refs = new Set(Object.values(g.metricsKeys ?? {}).map((key) => key?.match(/^==?\|?([^-+*/@|=\d][^-+*/@|=]*)/)?.[1]?.trim()));
    for (const ref of refs) {
      if (!ref || !names.has(ref) || ref === g.name) continue;
      const entry = follow.get(ref) ?? { followers: [], waiting: false };
      entry.followers.push(g.name);
      entry.waiting ||= !!g.metricsOutOfSync;
      follow.set(ref, entry);
    }
  }
  return [...follow];
}

function Letter({ glyph, asc, desc }: { glyph: GlyphSummary; asc: number; desc: number }) {
  return glyph.svg
    ? <svg viewBox={`0 ${-asc} ${Math.max(1, glyph.width)} ${asc - desc}`} aria-hidden="true"><path d={glyph.svg} transform="scale(1 -1)" /></svg>
    : <span aria-hidden="true">{glyph.character?.trim() || glyph.name}</span>;
}

/** A text field that writes on Enter or on leaving it, and gives back the old text on Esc. */
function Field({ label, value, disabled, onCommit }: { label: string; value: string; disabled?: boolean; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  return (
    <input className="metric-input" aria-label={label} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)}
      onBlur={() => { if (text !== value) { onCommit(text.trim()); setText(value); } }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(value);
      }} />
  );
}

/** Puts the keyboard in the field as it opens (a stable ref, so only then). */
const focusField = (el: HTMLInputElement | null) => el?.focus();

interface Props {
  modes?: React.ReactNode;
  masterId: string;
  version: number;
  /** False while its tab is hidden: the font isn't read again until it shows. */
  onScreen?: boolean;
  onChanged: (status: DocStatus) => void;
  onError: (e: unknown) => void;
}

export function GroupsView({ modes, masterId, version: fontVersion, onScreen = true, onChanged, onError }: Props) {
  const version = useShownVersion(fontVersion, onScreen);
  const [font, setFont] = useState<FontView | null>(null);
  const [side, setSide] = useState<Side>("right");
  const [picked, setPicked] = useState<string | null>(null);
  const [letter, setLetter] = useState<string | null>(null);
  // Groups made here that have no letters yet: a group exists in the font only through them.
  const [drafts, setDrafts] = useState<string[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (searching) searchRef.current?.focus(); }, [searching]);
  const [allMasters, setAllMasters] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; group: string } | null>(null);
  const [drag, setDrag] = useState<{ name: string; x: number; y: number } | null>(null);
  const [edits, setEdits] = useState(0);
  // Suggested groups not yet taken or refused, and the letters left out of them.
  const [offered, setOffered] = useState<(GroupSuggestion & { joins: boolean })[] | null>(null);
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    backend.fontView(masterId).then((view) => { if (live) setFont(view); }, onError);
    return () => { live = false; };
  }, [masterId, version, edits, onError]);

  const glyphs = useMemo(() => font?.glyphs ?? [], [font]);
  const asc = font?.metrics.ascender ?? 800, desc = font?.metrics.descender ?? -200;
  const groups = useMemo(() => {
    const all = new Map<string, GlyphSummary[]>();
    for (const g of glyphs) {
      const name = groupOf(g, side);
      if (name) all.set(name, [...(all.get(name) ?? []), g]);
    }
    for (const name of drafts) if (!all.has(name)) all.set(name, []);
    return all;
  }, [glyphs, side, drafts]);
  const current = picked && groups.has(picked) ? picked : groups.keys().next().value ?? null;
  const members = current ? groups.get(current)! : [];
  // The letter the group is named after speaks for its spacing, else the first one.
  const key = members.find((g) => g.name === current) ?? members[0];
  const others = members.filter((g) => g !== key);
  const metric = side === "right" ? "rsb" : "lsb";
  const keySide = side === "right" ? "right" : "left";
  const keptSame = !!key && others.length > 0 && others.every((g) => g.metricsKeys?.[keySide] === `=${key.name}`);
  const loose = glyphs.filter((g) => !groupOf(g, side) && g.svg && (!query || g.name.includes(query) || g.character === query));
  const follow = useMemo(() => linked(glyphs), [glyphs]);

  const run = useCallback(async (task: () => Promise<DocStatus[]>) => {
    try {
      for (const status of await task()) onChanged(status);
    } catch (e) {
      onError(e);
    }
    setEdits((n) => n + 1);
  }, [onChanged, onError]);

  /** Puts glyphs in a group of this side, or with "" takes them out: one undo step. */
  const regroup = (names: string[], group: string) => run(async () => [await backend.setGlyphsGroups(names, side === "left" ? group : null, side === "right" ? group : null)]);
  const move = (name: string, group: string) => {
    const glyph = glyphs.find((g) => g.name === name);
    if (!glyph || (groupOf(glyph, side) ?? "") === group) return;
    if (group) setPicked(group);
    return regroup([name], group);
  };
  const add = (group: string, text: string) => {
    setAdding(null);
    const { names, unknown } = typed(text, glyphs);
    // All or nothing: a slip shouldn't half-fill a group.
    if (unknown.length) return setNote(t("No glyph is called {names}. Put a space between letters.", { names: unknown.join(", ") }));
    if (!names.length) return;
    setNote(null);
    setPicked(group);
    return regroup(names, group);
  };
  const newGroup = () => {
    setNote(null);
    // A picked letter without a group starts one under its own name.
    const own = glyphs.find((g) => g.name === letter && !groupOf(g, side));
    if (own && !groups.has(own.name)) {
      setPicked(own.name);
      return regroup([own.name], own.name);
    }
    let n = 1;
    while (groups.has(`group${n}`)) n++;
    setDrafts([...drafts, `group${n}`]);
    setPicked(`group${n}`);
  };
  const rename = (from: string, to: string) => {
    const name = to.replace(/^@/, "");
    if (!name || name === from) return;
    setPicked(name);
    if (!groups.get(from)?.length) return setDrafts(drafts.map((d) => (d === from ? name : d)));
    return run(async () => [await backend.renameKerningGroup(side, from, name)]);
  };
  const removeGroup = (name: string) => {
    setDrafts(drafts.filter((d) => d !== name));
    const names = (groups.get(name) ?? []).map((g) => g.name);
    if (names.length) return regroup(names, "");
  };

  /** Writes the side's space to the letter that speaks for the group; followers then update. */
  const space = (text: string) => {
    const value = Number(text.replace("−", "-"));
    if (!key || !text || !Number.isFinite(value)) return onError(t("Enter a number, such as 40 or -40."));
    return run(async () => {
      const masters = allMasters ? (await backend.fontInfo()).masters.map((m) => m.id) : [masterId];
      for (const id of masters) onChanged((await backend.setMetric(key.name, id, metric, value)).status);
      return keptSame ? [(await backend.updateMetricsFor(others.map((g) => g.name))).status] : [];
    });
  };
  /** Links every other letter's side to the key letter with a metrics key, or unlinks them. */
  const keepSame = async (on: boolean) => {
    if (!key) return;
    const own = on ? others.filter((g) => g.metricsKeys?.[keySide] && g.metricsKeys[keySide] !== `=${key.name}`) : [];
    if (own.length && !(await askUser({
      title: t("Replace metrics keys?"),
      message: t("These letters already have their own key on this side: {keys}. Replace it?", { keys: own.map((g) => `${g.name} ${g.metricsKeys![keySide]}`).join(", ") }),
      okLabel: t("Replace"),
      danger: true,
    }))) return;
    await run(async () => {
      for (const g of others) {
        if (on || g.metricsKeys?.[keySide] === `=${key.name}`) onChanged((await backend.setMetricsKey(g.name, masterId, metric, on ? `=${key.name}` : null)).status);
      }
      return [];
    });
  };
  const suggest = async () => {
    setNote(null);
    setLeftOut(new Set());
    try {
      const found = await backend.suggestGroups(side);
      setOffered(found.map((s) => ({ ...s, joins: groups.has(s.group) })));
      if (!found.length) setNote(t("No more letters look alike enough to group."));
    } catch (e) {
      onError(e);
    }
  };
  // What is still on offer: not letters grouped since, not additions to a group that has
  // been renamed or deleted, and not a new group left with one letter.
  const open = (offered ?? []).map((s) => ({
    ...s,
    names: s.names.filter((n) => glyphs.some((g) => g.name === n && !groupOf(g, side))),
  })).filter((s) => (s.joins ? s.names.length > 0 && groups.has(s.group) : s.names.length > 1));
  const kept = (s: GroupSuggestion) => ({ group: s.group, names: s.names.filter((n) => !leftOut.has(n)) });
  const refuse = (group: string) => setOffered((list) => list?.filter((s) => s.group !== group) ?? null);
  const accept = (list: GroupSuggestion[]) => {
    const taken = new Set(list.map((s) => s.group));
    setOffered((rest) => rest?.filter((s) => !taken.has(s.group)) ?? null);
    return run(async () => [await backend.acceptGroupSuggestions(side, list)]);
  };
  // A new group needs two letters; one already there takes any.
  const ready = open.map(kept).filter((s) => s.names.length >= (groups.has(s.group) ? 1 : 2));

  const updateAll = () => run(async () => {
    const result = await backend.updateMetrics();
    setNote(result.problems.join(" · ") || null);
    return [result.status];
  });

  // Dragging by pointer: the desktop window keeps HTML drag and drop for files.
  const dragged = useRef(false);
  const startDrag = (e: React.PointerEvent, name: string) => {
    if (e.button !== 0) return;
    const { clientX: x0, clientY: y0 } = e;
    dragged.current = false;
    const moved = (ev: PointerEvent) => {
      if (!dragged.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      dragged.current = true;
      setDrag({ name, x: ev.clientX, y: ev.clientY });
    };
    const stop = () => {
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", escape);
      setDrag(null);
    };
    const up = (ev: PointerEvent) => {
      stop();
      const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-drop]")?.dataset.drop;
      if (dragged.current && to !== undefined) move(name, to);
    };
    const escape = (ev: KeyboardEvent) => { if (ev.key === "Escape") stop(); };
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", escape);
  };

  const tile = (g: GlyphSummary, group: string) => (
    <button key={g.name} type="button" className={`group-tile${letter === g.name ? " is-selected" : ""}`} aria-pressed={letter === g.name} aria-label={g.name} title={g.name}
      onPointerDown={(e) => startDrag(e, g.name)} onClick={() => { setLetter(letter === g.name ? null : g.name); if (group) setPicked(group); }}
      onKeyDown={(e) => { if (group && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); move(g.name, ""); } }}>
      <Letter glyph={g} asc={asc} desc={desc} />
    </button>
  );
  const addField = (group: string) => (
    <input ref={focusField} className="metric-input group-add-field" aria-label={t("Letters or glyph names")} placeholder={t("Letters or glyph names")}
      onBlur={(e) => add(group, e.target.value)} onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { e.currentTarget.value = ""; e.currentTarget.blur(); }
      }} />
  );
  const sideName = side === "right" ? t("right side") : t("left side");
  const widest = Math.max(1, ...members.map((g) => g.width));

  return (
    <div className="kerningview groups-screen">
      <aside className="pairs-sidebar" aria-label={t("Without a group")} data-drop="">
        {modes}
        <section>
          <div className="pairs-row">
            <h3 className="k-body-strong">{t("Without a group")}</h3>
            <button type="button" className="icon-btn" aria-label={t("Find a glyph")} title={t("Find a glyph")} aria-pressed={searching} onClick={() => { setSearching(!searching); setQuery(""); }}><SearchIcon /></button>
          </div>
          {searching && <label className="search"><SearchIcon /><input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Find a glyph")} aria-label={t("Find a glyph")} /></label>}
          <div className="group-tiles">{loose.slice(0, LOOSE_SHOWN).map((g) => tile(g, ""))}</div>
          {loose.length > LOOSE_SHOWN && <p className="k-caption muted">{t("{count} more: search to find them.", { count: loose.length - LOOSE_SHOWN })}</p>}
          <button type="button" className="btn btn-primary btn-sm" onClick={suggest}>{t("Suggest groups")}</button>
          <p className="k-caption muted">{t("Based on how alike the sides look.")}</p>
        </section>
        <section>
          <h3 className="k-body-strong">{t("Linked spacing")}</h3>
          {follow.length === 0 && <p className="k-caption muted">{t("No letter follows another's spacing yet.")}</p>}
          {follow.map(([ref, { followers, waiting }]) => (
            <div key={ref} className="pairs-row">
              <bdi className="k-caption">{ref} → {followers.join(", ")}</bdi>
              <span className={`pill ${waiting ? "pill-exception" : "pill-group"}`}>{waiting ? t("Waiting") : t("In sync")}</span>
            </div>
          ))}
          {follow.length > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={updateAll}>{t("Update all")}</button>}
        </section>
      </aside>
      <div className="pairs-main groups-main">
        <header className="pairs-head">
          <div>
            <h2 className="k-title">{t("Groups")}</h2>
            <p className="k-caption muted">{t("Letters with the same side share kerning and spacing")}</p>
          </div>
          <span className="spacer" />
          <Segmented<Side> label={t("Which side")} value={side} options={[{ value: "right", label: t("Right sides") }, { value: "left", label: t("Left sides") }]}
            onChange={(to) => { setSide(to); setPicked(null); setLetter(null); setDrafts([]); setAdding(null); setOffered(null); }} />
          <button type="button" className="btn btn-primary" onClick={newGroup}><AddIcon size={14} /> {t("Group")}</button>
        </header>
        {note && <output className="notice k-caption">{note} <button type="button" className="link-btn" onClick={() => setNote(null)}>{t("Close")}</button></output>}
        {font && groups.size === 0 && !open.length && <div className="empty"><p className="k-subtitle">{t("No groups on this side yet")}</p><p className="k-caption muted">{t("Pick a letter on the left and press + Group.")}</p></div>}
        {open.length > 0 && (
          <section className="group-offers" aria-label={t("Suggested groups")}>
            <div className="pairs-row">
              <h3 className="k-subtitle">{t("Suggested groups")}</h3>
              <span className="k-caption muted">{t("Press a letter to leave it out. Letters take the kerning of the group they join.")}</span>
              <span className="spacer" />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOffered(null)}>{t("Dismiss all")}</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={!ready.length} onClick={() => accept(ready)}>{t("Accept all")}</button>
            </div>
            <div className="group-cards">
              {open.map((s) => {
                const there = groups.get(s.group);
                const mine = kept(s);
                return (
                  <section key={s.group} className="group-card is-offered" aria-label={s.group}>
                    <div>
                      <span className="k-body-strong"><bdi>{s.group}</bdi></span>
                      <span className="k-caption muted"> {there ? tn(there.length, "Adds to a group of {n}", "Adds to a group of {n}") : t("New group")}</span>
                    </div>
                    <div className="group-tiles">
                      {s.names.map((name) => {
                        const glyph = glyphs.find((g) => g.name === name)!;
                        const out = leftOut.has(name);
                        return (
                          <button key={name} type="button" className={`group-tile${out ? " is-left-out" : ""}`} aria-pressed={!out} aria-label={name} title={name}
                            onClick={() => setLeftOut((set) => { const next = new Set(set); if (!next.delete(name)) next.add(name); return next; })}>
                            <Letter glyph={glyph} asc={asc} desc={desc} />
                          </button>
                        );
                      })}
                    </div>
                    <div className="row">
                      <button type="button" className="btn btn-secondary btn-sm" aria-label={t("Accept group {name}", { name: s.group })} disabled={!ready.some((r) => r.group === s.group)} onClick={() => accept([mine])}>{t("Accept")}</button>
                      <button type="button" className="btn btn-link" aria-label={t("Dismiss group {name}", { name: s.group })} onClick={() => refuse(s.group)}>{t("Dismiss")}</button>
                    </div>
                  </section>
                );
              })}
            </div>
          </section>
        )}
        <div className="group-cards">
          {[...groups].map(([name, list]) => (
            <section key={name} className={`group-card${current === name ? " is-selected" : ""}`} aria-label={name} data-drop={name}>
              <div className="pairs-row">
                <button type="button" className="group-name" aria-pressed={current === name} onClick={() => setPicked(name)}>
                  <span className="k-body-strong"><bdi>{name}</bdi></span>
                  <span className="k-caption muted">{tn(list.length, "{n} letter", "{n} letters")}</span>
                </button>
                <button type="button" className="icon-btn" aria-label={t("More for group {name}", { name })} aria-haspopup="menu"
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPicked(name); setMenu({ x: r.left, y: r.bottom, group: name }); }}>⋯</button>
              </div>
              <div className="group-tiles">
                {list.map((g) => tile(g, name))}
                <button type="button" className="group-tile group-tile-add" aria-label={t("Add letters to {name}", { name })} onClick={() => { setPicked(name); setAdding(name); }}>+</button>
              </div>
              {adding === name && addField(name)}
            </section>
          ))}
        </div>
        {groups.size > 0 && <p className="k-caption muted">{t("Drag a letter from one group to another. It takes the new group's kerning.")}</p>}
        {menu && (
          <ContextMenu x={menu.x} y={menu.y} label={menu.group} onClose={() => setMenu(null)} items={[
            ...(letter && groupOf(glyphs.find((g) => g.name === letter) ?? glyphs[0], side) !== menu.group ? [{ label: t("Move {glyph} here", { glyph: letter }), onSelect: () => move(letter, menu.group) }] : []),
            { label: t("Delete group"), onSelect: () => removeGroup(menu.group) },
          ]} />
        )}
      </div>
      <aside className="kern-side pairs-panel" aria-label={t("Group details")}>
        {current ? (
          <>
            <div className="pairs-row"><h3 className="k-subtitle">{t("Group {group}", { group: current })}</h3><span className="k-caption muted">{sideName}</span></div>
            {key && (
              <div className="pairs-row">
                <span className="k-caption muted">{t("Changes go to")}</span>
                <Segmented label={t("Changes go to")} value={allMasters ? "all" : "one"} onChange={(v) => setAllMasters(v === "all")}
                  options={[{ value: "one", label: t("This master") }, { value: "all", label: t("All masters") }]} />
              </div>
            )}
            <section className="pairs-block">
              <h3 className="k-body-strong">{t("Letters")}</h3>
              <div className="group-chips">
                {members.map((g) => (
                  <span key={g.name} className="pill pill-static">{g.name}
                    <button type="button" className="icon-btn" aria-label={t("Remove {glyph} from the group", { glyph: g.name })} onClick={() => move(g.name, "")}><CloseIcon size={12} /></button>
                  </span>
                ))}
                <button type="button" className="link-btn" onClick={() => setAdding(current)}>+ {t("Add")}</button>
              </div>
            </section>
            {members.length > 0 && (
              <section className="pairs-block">
                <h3 className="k-body-strong">{t("Overlay")}</h3>
                <svg className="group-overlay" viewBox={`${side === "right" ? -widest : 0} ${-asc} ${widest} ${asc - desc}`} aria-hidden="true">
                  {members.map((g) => <path key={g.name} d={g.svg} transform={`translate(${side === "right" ? -g.width : 0} 0) scale(1 -1)`} />)}
                </svg>
                <p className="k-caption muted">{side === "right" ? t("Right sides laid on top of each other. They should match.") : t("Left sides laid on top of each other. They should match.")}</p>
              </section>
            )}
            {key && (
              <section className="pairs-block">
                <h3 className="k-body-strong">{t("Space on this side")}</h3>
                <label className="info-field">
                  <span className="k-caption muted">{side === "right" ? t("Right") : t("Left")}</span>
                  <Field label={t("Space on this side")} value={key[metric] === null ? "" : String(Math.round(key[metric]!))} disabled={key[metric] === null} onCommit={space} />
                </label>
                <Switch label={t("Keep all letters the same")} checked={keptSame} disabled={!others.length} onChange={keepSame} hint={t("The others follow {glyph} with a metrics key.", { glyph: key.name })} />
              </section>
            )}
            <section className="pairs-block">
              <h3 className="k-body-strong">{t("Name")}</h3>
              <Field label={t("Name")} value={current} onCommit={(to) => rename(current, to)} />
            </section>
          </>
        ) : <p className="k-caption muted">{t("Groups apply to every master.")}</p>}
      </aside>
      {drag && <div className="group-ghost" style={{ left: drag.x, top: drag.y }}><bdi>{drag.name}</bdi></div>}
    </div>
  );
}
