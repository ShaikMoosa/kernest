// The Draw panel's sections that are one line until used, as drawn.
import { useEffect, useState, type ReactNode } from "react";
import { backend, type ShapedView } from "../../lib/backend";
import { wordWith } from "../../lib/drawWords";
import { t } from "../../lib/i18n";
import { MetricField } from "../MetricField";
import { AddIcon } from "../Icons";

/** A title, what is there, and a "+". */
export function LineSection({ title, summary, onSummary, addLabel, onAdd, disabled, expanded, children }: {
  title: string; summary?: string; onSummary?: () => void; addLabel?: string; onAdd?: () => void; disabled?: boolean; expanded?: boolean; children?: ReactNode;
}) {
  return (
    <section className="inspector-section line-section" aria-label={title}>
      <div className="line-head">
        <h3 className="inspector-title">{title}</h3>
        <span className="spacer" />
        {summary && (onSummary
          ? <button type="button" className="link-btn k-caption" onClick={onSummary}>{summary}</button>
          : <span className="k-caption muted">{summary}</span>)}
        {onAdd && <button type="button" className="icon-btn" aria-label={addLabel} title={addLabel} aria-expanded={expanded} disabled={disabled} onClick={onAdd}><AddIcon size={14} /></button>}
      </div>
      {children}
    </section>
  );
}

export function FillSection({ layers, filled, locked, onToggleFill, onAdd, onOpen }: {
  layers: number; filled: boolean; locked: boolean; onToggleFill: () => void; onAdd: () => void; onOpen: () => void;
}) {
  return (
    <LineSection title={t("Fill")} addLabel={t("Add a colour layer")} onAdd={onAdd} disabled={locked}
      summary={layers ? t("colour layers: {n}", { n: layers }) : undefined} onSummary={onOpen}>
      <div className="line-row">
        <span className="fill-swatch" aria-hidden="true" />
        <span className="k-body">{t("Text colour")}</span>
        <span className="spacer" />
        <span className="k-caption muted" dir="ltr">100%</span>
        <button type="button" className="icon-btn" aria-label={t("Show the fill")} title={t("Show the fill")} aria-pressed={filled} onClick={onToggleFill}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{!filled && <path d="M4 20L20 4" />}
          </svg>
        </button>
      </div>
    </LineSection>
  );
}

export function CornersSection({ part, parts, disabled, onRound, onPart, onInvalid, children }: {
  /** The corner part on the picked shapes, or "". */
  part: string; parts: string[]; disabled: boolean;
  onRound?: (radius: number) => void; onPart: (name: string | null) => void; onInvalid: (message: string) => void; children?: ReactNode;
}) {
  return (
    <section className="inspector-section line-section" aria-label={t("Corners")}>
      <h3 className="inspector-title">{t("Corners")}</h3>
      <div className="corner-row inspector-fields is-shape">
        <MetricField label={t("Round")} value={0} decimals disabled={disabled || !onRound} onInvalid={onInvalid} onCommit={(v) => { if (v > 0) onRound?.(v); }} />
        <select className="select" aria-label={t("Corner part")} title={t("Corner parts go on every master, so the masters keep matching.")} value={part} disabled={disabled} onChange={(e) => onPart(e.target.value || null)}>
          <option value="">{t("No part")}</option>
          {parts.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>
      <p className="k-caption muted">{t("Round them, or put a drawn part on each corner.")}</p>
      {children}
    </section>
  );
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** The letter in a word made of letters that are drawn. */
export function InAWord({ letter, masterId, version, onError }: { letter: string; masterId: string; version: number; onError: (e: unknown) => void }) {
  const [shaped, setShaped] = useState<ShapedView | null>(null);
  useEffect(() => {
    let live = true;
    // Shaping a big font is slow: wait for a run of edits to pause.
    const later = setTimeout(() => {
      const text = ALPHABET.includes(letter) ? ALPHABET : ALPHABET + letter;
      backend.shapeText(text, masterId).then(async (all) => {
        // One glyph a letter: the cluster is where in the text it came from.
        const bytes = new TextEncoder();
        let at = 0;
        const drawn = new Set<string>();
        for (const c of text) {
          if (all.lines[0]?.some((g) => g.cluster === at && g.svg)) drawn.add(c);
          at += bytes.encode(c).length;
        }
        const word = await backend.shapeText(wordWith(letter, drawn), masterId);
        if (live) setShaped(word);
      }).catch(onError);
    }, 400);
    return () => { live = false; clearTimeout(later); };
  }, [letter, masterId, version, onError]);
  const glyphs = shaped?.lines[0] ?? [];
  const ascender = shaped?.metrics.ascender ?? 800, descender = shaped?.metrics.descender ?? -200;
  const placed = glyphs.map((g, i) => ({ ...g, x: glyphs.slice(0, i).reduce((sum, before) => sum + before.advance, 0) + g.xOffset }));
  const width = glyphs.reduce((sum, g) => sum + g.advance, 0) || 1;
  return (
    <section className="inspector-section line-section" aria-label={t("In a word")}>
      <h3 className="inspector-title">{t("In a word")}</h3>
      <div className="in-a-word" dir="ltr">
        <svg viewBox={`0 ${-ascender} ${width} ${ascender - descender}`} aria-hidden="true">
          {placed.map((g, i) => <path key={i} d={g.svg} transform={`translate(${g.x} ${-g.yOffset}) scale(1,-1)`} />)}
        </svg>
      </div>
    </section>
  );
}
