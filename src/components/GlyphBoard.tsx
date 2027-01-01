// Glyphs › Board (SMO-541): the glyphs large, with their lines, grouped by kind.
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FontView, GlyphSummary } from "../lib/backend";
import { boardRows, visibleRows } from "../lib/board";
import { labelCss } from "../lib/colorLabels";
import { t } from "../lib/i18n";
import { CellImage } from "./CellImage";
import { ColorGlyph } from "./ColorGlyph";
import type { DragHandlers } from "./GlyphListView";

/** A card at 100%, its name line, a heading row and the space between cards, in pixels. */
const CARD_W = 136;
const CARD_H = 150;
const NAME_H = 20;
const HEADING_H = 48;
const GAP = 14;

export type Ghost = { master: string; svg: string };

interface Props {
  groups: [string, GlyphSummary[]][];
  font: FontView;
  /** Percent. */
  zoom: number;
  selection: ReadonlySet<string>;
  showImage: boolean;
  imageDropTarget?: string | null;
  /** Other masters' shapes to show faintly behind each glyph, by name. */
  ghosts: ReadonlyMap<string, Ghost[]>;
  dragProps: (name: string) => DragHandlers;
  dragName: string | null;
  dropName: string | null;
  onSelect: (glyph: GlyphSummary, e: React.MouseEvent) => void;
  onOpen: (name: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
}

export function GlyphBoard({ groups, font, zoom, selection, showImage, imageDropTarget, ghosts, dragProps, dragName, dropName, onSelect, onOpen, onKeyDown }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800, width: 800 });
  const measure = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const style = getComputedStyle(el);
    setView({ top: el.scrollTop, height: el.clientHeight, width: el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) });
  }, []);
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const cardW = Math.round((CARD_W * zoom) / 100);
  const cardH = Math.round((CARD_H * zoom) / 100);
  const columns = Math.max(1, Math.floor((view.width + GAP) / (cardW + GAP)));
  const rows = boardRows(groups, columns);
  const width = columns * cardW + (columns - 1) * GAP;
  const picked = new Set(groups.filter(([, list]) => list.some((x) => selection.has(x.name))).map(([name]) => name));
  const { first, last, above, below } = visibleRows(rows.map((r) => (r.kind === "heading" ? HEADING_H : NAME_H + cardH + GAP)), view.top, view.height);

  return (
    <div ref={box} className="glyph-board" onScroll={measure} onKeyDown={onKeyDown}>
      <div style={{ height: above }} aria-hidden="true" />
      {rows.slice(first, last).map((row, i) => {
        if (row.kind === "heading") {
          // "6 of 26 drawn" under Lowercase counts the rest of the small letters too.
          const more = row.group === "Lowercase" ? groups.find(([name]) => name === "More lowercase")?.[1] ?? [] : [];
          const all = [...row.glyphs, ...more];
          const selected = row.glyphs.filter((g) => selection.has(g.name)).length;
          const drawn = all.filter((g) => g.svg).length;
          return (
            <div key={`h:${row.group}`} className="board-heading" style={{ height: HEADING_H, width }}>
              <h3 className="k-body-strong">{t(row.group)}</h3>
              <span className="k-caption muted">{selected ? t("{n} selected", { n: selected }) : row.group === "More lowercase" ? "" : t("{drawn} of {total} drawn", { drawn, total: all.length })}</span>
            </div>
          );
        }
        // A dashed frame goes round the group that holds the selection.
        const at = first + i;
        const frame = picked.has(row.group) ? ` is-framed${rows[at - 1]?.kind === "heading" ? " is-top" : ""}${rows[at + 1]?.kind !== "cards" ? " is-bottom" : ""}` : "";
        return (
          <div key={row.glyphs[0].name} className={`board-row${frame}`} style={{ gap: GAP, height: NAME_H + cardH + GAP, width }}>
            {row.glyphs.map((g) => (
              <BoardCard key={g.name} glyph={g} font={font} width={cardW} height={cardH} selected={selection.has(g.name)} showImage={showImage} ghosts={ghosts.get(g.name)}
                drag={dragProps(g.name)} dragging={dragName === g.name} drop={(dropName === g.name && dragName !== g.name) || imageDropTarget === g.name}
                onSelect={(e) => onSelect(g, e)} onOpen={() => onOpen(g.name)} />
            ))}
          </div>
        );
      })}
      <div style={{ height: below }} aria-hidden="true" />
    </div>
  );
}

function BoardCard({ glyph, font, width, height, selected, showImage, ghosts, drag, dragging, drop, onSelect, onOpen }: { glyph: GlyphSummary; font: FontView; width: number; height: number; selected: boolean; showImage: boolean; ghosts?: Ghost[]; drag: DragHandlers; dragging: boolean; drop: boolean; onSelect: (e: React.MouseEvent) => void; onOpen: () => void }) {
  const { ascender, descender, xHeight, capHeight } = font.metrics;
  const empty = !glyph.svg;
  // One scale for every card; only a very wide glyph shrinks to fit.
  const tall = (ascender - descender) * 1.08;
  const wide = Math.max((tall * width) / height, glyph.width * 1.08);
  const x0 = glyph.width / 2 - wide / 2;
  const y0 = -ascender - (ascender - descender) * 0.04;
  const tint = glyph.colorLabel !== undefined ? labelCss(glyph.colorLabel, 0.28) : glyph.layerColorLabel !== undefined ? labelCss(glyph.layerColorLabel, 0.28) : null;
  return (
    <button data-glyph={glyph.name} className={`board-card${selected ? " is-selected" : ""}${empty ? " is-empty" : ""}${dragging ? " is-dragging" : ""}${drop ? " is-drop" : ""}`}
      style={{ width }} {...drag} aria-pressed={selected} onClick={onSelect} onDoubleClick={onOpen} title={t("{name} — double-click to edit", { name: glyph.name })}>
      <span className="board-name" style={{ height: NAME_H }}>
        <bdi>{glyph.name}</bdi>
        {glyph.locked && <span title={t("This glyph is locked. Unlock it to edit.")} aria-label={t("Locked")}>🔒</span>}
        {!glyph.compatible && <span className="board-flag is-bad" title={t("Masters can't be interpolated (open the glyph to see why)")} aria-label={t("Incompatible masters")} />}
        {glyph.compatible && glyph.interpolationWarnings && <span className="board-flag is-warn" title={t("Masters may not interpolate cleanly (open the glyph to see why)")} aria-label={t("Interpolation warnings")} />}
      </span>
      <span className="board-art" style={{ height, background: tint ?? undefined }}>
        {empty && !glyph.image && !ghosts?.length ? (
          <span className="glyph-placeholder" style={{ fontSize: height * 0.5 }}>{glyph.character?.trim() ? glyph.character : ""}</span>
        ) : (
          <svg viewBox={`${x0} ${y0} ${wide} ${tall}`} aria-hidden="true">
            {[0, xHeight, capHeight].map((y, i) => <line key={i} className="board-line" x1={x0} x2={x0 + wide} y1={-y} y2={-y} />)}
            {[0, glyph.width].map((x, i) => <line key={i} className="board-line is-side" x1={x} x2={x} y1={y0} y2={y0 + tall} />)}
            {glyph.image && (empty || showImage) && <CellImage glyph={glyph.name} masterId={font.masterId} fontPath={font.path ?? font.familyName} image={glyph.image} faint={!empty} />}
            {ghosts?.map((x) => <path key={x.master} className="board-ghost" d={x.svg} transform="scale(1,-1)" />)}
            {glyph.color?.length
              ? <ColorGlyph layers={glyph.color} palette={font.palette ?? []} />
              : <path className="board-outline" d={glyph.svg} transform="scale(1,-1)" />}
          </svg>
        )}
      </span>
    </button>
  );
}
