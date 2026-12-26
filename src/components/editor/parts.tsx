import { useEffect, useMemo, useState } from "react";
import { type SmartAxis } from "../../lib/backend";
import { isOn, type EditNode } from "../../lib/outline";
import { CloseIcon, SearchIcon } from "../Icons";
import { t } from "../../lib/i18n";
import { type ZoneMark } from "../../lib/zones";
import { MetricField } from "../MetricField";
import { Pt, starPath } from "./shared";

/** Picker for Glyph › Add Component, also used to list the glyphs that use this one. */
export function ComponentPicker({ names, exclude, onPick, onCancel, title, offerAllMasters }: { names: string[]; exclude: string; onPick: (name: string, allMasters: boolean) => void; onCancel: () => void; title?: string; offerAllMasters?: boolean }) {
  const [q, setQ] = useState("");
  const [allMasters, setAllMasters] = useState(false);
  const [index, setIndex] = useState(0);
  const shown = useMemo(() => {
    const raw = q.trim();
    const s = raw.toLowerCase();
    // Exact name first (case-sensitive, then not), then prefix matches, then other matches; stable within groups.
    const rank = (n: string) => (n === raw ? 0 : n.toLowerCase() === s ? 1 : n.toLowerCase().startsWith(s) ? 2 : 3);
    return names
      .filter((n) => n !== exclude && (!s || n.toLowerCase().includes(s)))
      .map((n, i) => [n, rank(n), i] as const)
      .sort((a, b) => a[1] - b[1] || a[2] - b[2])
      .map(([n]) => n)
      .slice(0, 200);
  }, [names, exclude, q]);
  useEffect(() => setIndex(0), [q]);
  return (
    <div className="scrim" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog dialog-sm" role="dialog" aria-modal="true" aria-labelledby="add-comp-title">
        <header className="dialog-header">
          <h2 id="add-comp-title" className="k-subtitle">{title ?? t("Add Component")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <label className="search">
            <SearchIcon />
            <input autoFocus placeholder={t("Glyph name")} value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { setIndex((i) => Math.min(i + 1, shown.length - 1)); e.preventDefault(); }
                else if (e.key === "ArrowUp") { setIndex((i) => Math.max(i - 1, 0)); e.preventDefault(); }
                else if (e.key === "Enter" && shown[index]) onPick(shown[index], allMasters);
                else if (e.key === "Escape") onCancel();
              }} />
          </label>
          <ul className="picker-list" role="listbox" aria-label={t("Glyphs")}>
            {shown.map((n, i) => (
              <li key={n} role="option" aria-selected={i === index}>
                <button className={`list-item${i === index ? " is-selected" : ""}`} onClick={() => onPick(n, allMasters)} onMouseEnter={() => setIndex(i)}><bdi>{n}</bdi></button>
              </li>
            ))}
            {shown.length === 0 && <li className="k-caption muted">{t("No glyph matches “{query}”.", { query: q })}</li>}
          </ul>
          {offerAllMasters && (
            <label className="check-row">
              <input type="checkbox" checked={allMasters} onChange={(e) => setAllMasters(e.target.checked)} />
              <span className="k-caption">{t("Add to all masters")}</span>
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
/** An anchor's shape says where it sits: a diamond exactly on a metric line, a square
 * in an alignment zone, a circle anywhere else. */
export function AnchorMark({ at, shape, className }: { at: { x: number; y: number }; shape: ZoneMark; className: string }) {
  if (shape === "line") return <rect x={-4.5} y={-4.5} width={9} height={9} transform={`translate(${at.x} ${at.y}) rotate(45)`} className={className} />;
  if (shape === "zone") return <rect x={at.x - 4.5} y={at.y - 4.5} width={9} height={9} className={className} />;
  return <circle cx={at.x} cy={at.y} r={5} className={className} />;
}
/** A smart component's value for one property: a checkbox for an on/off (0–1)
 * property, otherwise a number, which may pass the ends, and a slider between them. */
export function SmartProperty({ axis, value, onCommit, onInvalid }: { axis: SmartAxis; value: number; onCommit: (v: number) => void; onInvalid: (message: string) => void }) {
  const [drag, setDrag] = useState<number | null>(null);
  // A new value from the font ends the drag, during render rather than in an effect.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDrag(null);
  }
  if (axis.min === 0 && axis.max === 1) {
    return (
      <label className="check-row smart-check">
        <input type="checkbox" checked={value >= 0.5} onChange={(e) => onCommit(e.target.checked ? 1 : 0)} />
        <span className="k-caption">{axis.name}</span>
      </label>
    );
  }
  const release = () => {
    if (drag !== null && drag !== value) onCommit(drag);
  };
  return (
    <div className="smart-property">
      <MetricField decimals onInvalid={onInvalid} label={axis.name} value={drag ?? value} onCommit={onCommit} />
      <input type="range" aria-label={axis.name} min={axis.min} max={axis.max} step={(axis.max - axis.min) / 100} value={drag ?? value}
        onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={release} onKeyUp={release} onBlur={release} />
    </div>
  );
}
/** The selected guide's name, editable in place; empty clears it. */
export function GuideNameField({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const commit = (raw: string) => {
    const s = raw.trim();
    if (s !== name) onRename(s);
    else setText(name);
  };
  return (
    <label className="info-field">
      <span className="k-caption muted">{t("Name")}</span>
      <input
        className="metric-input anchor-name-input"
        value={text}
        aria-label={t("Guide name")}
        placeholder={t("Unnamed")}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(name); (e.target as HTMLInputElement).value = name; (e.target as HTMLInputElement).blur(); }
        }}
      />
    </label>
  );
}
/** A contextual anchor's context, such as "f *": where marks attach to it instead. */
export function AnchorContextField({ name, context, onCommit }: { name: string; context: string; onCommit: (c: string) => void }) {
  const [text, setText] = useState(context);
  useEffect(() => setText(context), [context]);
  return (
    <label className="info-field anchor-context" title={t("Where marks attach to {name} instead of {plain}: glyph names around *, which stands for this glyph, such as “f *”. Separate several contexts with ;", { name, plain: name.slice(1) })}>
      <span className="k-caption muted">{t("Context")}</span>
      <input className="metric-input anchor-context-input" value={text} placeholder="f *" aria-label={t("Context of {name}", { name })}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (text.trim() !== context) onCommit(text); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(context); (e.target as HTMLInputElement).blur(); }
        }} />
    </label>
  );
}
/** The selected anchor's name, editable in place. */
export function AnchorNameField({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  const commit = (raw: string) => {
    const s = raw.trim();
    if (s && s !== name) onRename(s);
    else setText(name);
  };
  return (
    <label className="info-field">
      <span className="k-caption muted">{t("Anchor")}</span>
      <input
        className="metric-input anchor-name-input"
        value={text}
        aria-label={t("Anchor name")}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(name); (e.target as HTMLInputElement).value = name; (e.target as HTMLInputElement).blur(); }
        }}
      />
    </label>
  );
}
/** The mark behind a node on a metric line (diamond), in an alignment zone (ring) or
 *  just outside one (warning triangle): shapes as well as colours tell them apart. */
export function ZoneHighlight({ mark, at, scale }: { mark: Exclude<ZoneMark, null>; at: Pt; scale: number }) {
  const r = 8 * scale;
  const label = mark === "line" ? t("On a metric line") : mark === "zone" ? t("In an alignment zone") : t("Just outside an alignment zone or metric line");
  return (
    <g className={`zone-mark zone-${mark}`} pointerEvents="none">
      <title>{label}</title>
      {mark === "line" && <path d={`M${at.x} ${at.y - r}L${at.x + r} ${at.y}L${at.x} ${at.y + r}L${at.x - r} ${at.y}Z`} />}
      {mark === "zone" && <circle cx={at.x} cy={at.y} r={r} />}
      {mark === "near" && <>
        <path d={`M${at.x + r} ${at.y - r * 2.2}L${at.x + r * 2} ${at.y - r * 0.6}L${at.x} ${at.y - r * 0.6}Z`} />
        <path d={`M${at.x + r} ${at.y - r * 1.75}V${at.y - r * 1.15}`} className="zone-bang" />
      </>}
    </g>
  );
}
export function NodeMark({ n, at, scale, selected, first, dir, duplicate, dim }: { n: EditNode; at: Pt; scale: number; selected: boolean; first: boolean; dir?: number; duplicate?: boolean; dim?: boolean }) {
  const cls = selected ? " is-selected" : "";
  const mark = !isOn(n) ? <circle cx={at.x} cy={at.y} r={3 * scale} className={`node-off${cls}`} />
    : n.g2 ? <path d={starPath(at, 6.5 * scale, 2.9 * scale)} className={`node-smooth node-g2${cls}${first ? " is-first" : ""}`} />
    : n.smooth ? <circle cx={at.x} cy={at.y} r={4.5 * scale} className={`node-smooth${cls}${first ? " is-first" : ""}`} />
    : <rect x={at.x - 4 * scale} y={at.y - 4 * scale} width={8 * scale} height={8 * scale} className={`node-corner${cls}${first ? " is-first" : ""}`} />;
  return (
    <g opacity={dim ? 0.3 : undefined}>
      {mark}
      {dir !== undefined && (
        <path d="M0 -3.2L7 0L0 3.2Z" className="node-start-arrow"
          transform={`translate(${at.x + Math.cos(dir) * 11 * scale} ${at.y + Math.sin(dir) * 11 * scale}) rotate(${(dir * 180) / Math.PI})`} />
      )}
      {duplicate && <circle cx={at.x} cy={at.y} r={7.5 * scale} className="node-duplicate" />}
    </g>
  );
}
