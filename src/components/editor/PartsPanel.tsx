import { useEffect, useState } from "react";
import { ContextMenu } from "../ContextMenu";
import type { MenuItem } from "../TitleBar";
import { backend, type DocStatus, type PartGroup, type PartView } from "../../lib/backend";
import { focusOnMount } from "../../lib/focusOnMount";
import { t } from "../../lib/i18n";
import { AddIcon, SearchIcon } from "../Icons";

/** What a dragged part is called on the drag. */
export const PART_DRAG = "application/x-kernest-part";

/** Corners, caps, segments and brushes go on a path, not into the glyph as a component. */
export const goesOnPath = (p: PartView) => p.group === "ends" || p.group === "brushes";

const GROUPS: [PartGroup, () => string, string][] = [
  ["accents", () => t("Accents"), ""],
  ["blocks", () => t("Building blocks"), "_part."],
  ["ends", () => t("Corners and ends"), "_corner."],
  ["brushes", () => t("Brushes"), "_brush."],
];

/** A tile has room for the part's own name, not the prefix that makes it one. */
const shortName = (name: string) => name.replace(/^_(part|corner|cap|segment|brush)\./, "") || name;

export function PartPicture({ part }: { part: PartView }) {
  if (!part.bounds) return <svg className="part-picture" aria-hidden="true" />;
  const [minX, minY, maxX, maxY] = part.bounds;
  const pad = Math.max(maxX - minX, maxY - minY, 1) * 0.08;
  return (
    <svg className="part-picture" aria-hidden="true" viewBox={`${minX - pad} ${-maxY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`}>
      <path transform="scale(1,-1)" d={part.svg} fill="currentColor" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface Props {
  masterId: string;
  version: number;
  current: string;
  /** The parts selected on the canvas, whose tiles are marked. */
  picked: ReadonlySet<string>;
  locked: boolean;
  onOpen?: (name: string) => void;
  /** Puts the part on the glyph, at a place on the screen when it was dragged there. */
  onPlace: (part: PartView, at?: { x: number; y: number }) => void;
  onShowUses?: (name: string) => void;
  onCreated: (status: DocStatus, name: string) => void;
  onError: (e: unknown) => void;
}

/** The left panel's Parts tab: the font's reusable pieces as pictures (SMO-538). */
export function PartsPanel({ masterId, version, current, picked, locked, onOpen, onPlace, onShowUses, onCreated, onError }: Props) {
  const [parts, setParts] = useState<PartView[]>();
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; part: PartView } | null>(null);
  const [adding, setAdding] = useState<{ group: PartGroup; name: string } | null>(null);
  useEffect(() => {
    let live = true;
    backend.partPreviews(masterId).then((list) => { if (live) setParts(list); }, onError);
    return () => { live = false; };
  }, [masterId, version, onError]);
  if (!parts) return null;

  const needle = query.trim().toLowerCase();
  const items = (part: PartView): MenuItem[] => [
    ...(part.name !== current ? [{ label: goesOnPath(part) ? t("Put on the selected point") : t("Add to this glyph"), onSelect: () => onPlace(part) }] : []),
    ...(onOpen ? [{ label: t("Edit part"), onSelect: () => onOpen(part.name) }] : []),
    ...(onShowUses ? [{ label: t("Show uses"), onSelect: () => onShowUses(part.name) }] : []),
  ];
  const create = () => {
    const name = adding?.name.trim();
    if (!name) return;
    backend.addGlyphs(name, []).then((r) => {
      setAdding(null);
      onCreated(r.status, name);
    }, onError);
  };

  return (
    <div className="parts-panel-list">
      <label className="search">
        <SearchIcon />
        <input type="search" value={query} placeholder={t("Find a part")} aria-label={t("Find a part")} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {!parts.length && <p className="k-caption muted parts-empty">{t("No parts yet. Select shapes and choose Make part.")}</p>}
      {GROUPS.map(([group, title, prefix]) => {
        const shown = parts.filter((p) => p.group === group && p.name.toLowerCase().includes(needle));
        if (needle && !shown.length) return null;
        return (
          <section key={group} className="parts-group" aria-label={title()}>
            <header className="parts-group-head">
              <h3 className="k-body-strong">{title()}</h3>
              <button type="button" className="icon-btn" aria-label={t("New part in {group}", { group: title() })} title={t("New part in {group}", { group: title() })}
                onClick={() => setAdding({ group, name: prefix })}><AddIcon size={14} /></button>
            </header>
            {adding?.group === group && (
              <form className="parts-new" onSubmit={(e) => { e.preventDefault(); create(); }}>
                {/* The field appears because its button was pressed, so it takes the focus. */}
                <input className="text-input" ref={focusOnMount} value={adding.name} aria-label={t("Name of the new part")}
                  onChange={(e) => setAdding({ group, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setAdding(null); }} />
                <button type="submit" className="btn btn-secondary btn-sm">{t("Create")}</button>
              </form>
            )}
            {shown.length > 0 && (
              <ul className="parts-grid">
                {shown.map((p) => (
                  <li key={p.name}>
                    <button type="button" className={`part-card${p.name === current || picked.has(p.name) ? " is-selected" : ""}`} aria-haspopup="menu" title={p.name}
                      draggable={!locked && p.name !== current}
                      onDragStart={(e) => e.dataTransfer.setData(PART_DRAG, JSON.stringify(p))}
                      onDoubleClick={() => { setMenu(null); onOpen?.(p.name); }}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu({ x: r.left, y: r.bottom + 4, part: p });
                      }}>
                      <PartPicture part={p} />
                      <bdi className="k-caption">{shortName(p.name)}</bdi>
                      {p.stretches && <span className="k-caption muted">{t("stretches")}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menu.part.name} items={items(menu.part).map((i) => (locked && i.label !== t("Edit part") && i.label !== t("Show uses") ? { label: i.label } : i))} onClose={() => setMenu(null)} />}
    </div>
  );
}
