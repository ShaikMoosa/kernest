import { useEffect, useState, type ReactNode } from "react";
import { backend, type DocStatus, type PartSuggestion } from "../../lib/backend";
import type { Comp } from "./shared";
import { SmartProperty } from "./parts";
import { t, tn } from "../../lib/i18n";

interface Props {
  glyph: string;
  version: number;
  component: Comp;
  onSwap: () => void;
  onEdit?: () => void;
  onSeparate: () => void;
  onAnchor: (anchor: string | null) => void;
  onStretch: (values: Record<string, number>) => void;
  onBuilt: (status: DocStatus, built: number) => void;
  /** Position and size, which the drawing puts before "Build more". */
  position: ReactNode;
  onError: (e: unknown) => void;
}

/** The right panel for one selected part (SMO-538). */
export function ComponentSection({ glyph, version, component, onSwap, onEdit, onSeparate, onAnchor, onStretch, onBuilt, position, onError }: Props) {
  const [found, setFound] = useState<PartSuggestion[]>([]);
  useEffect(() => {
    let live = true;
    backend.partSuggestions(glyph, component.base).then((list) => { if (live) setFound(list); }, () => { if (live) setFound([]); });
    return () => { live = false; };
  }, [glyph, component.base, version]);
  const anchors = [...new Set([...(component.anchorChoices ?? []), ...(component.anchor ? [component.anchor] : [])])];
  const sits = component.sitsOn?.[0];
  return (
    <>
      <section className="inspector-section part-section" aria-label={t("Part")}>
        <h3 className="inspector-title">{t("Part")}</h3>
        <button type="button" className="btn btn-secondary btn-sm part-swap" disabled={component.locked} title={t("Change the base glyph")} onClick={onSwap}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z" /></svg>
          <bdi>{component.base}</bdi><span aria-hidden="true">▾</span>
        </button>
        {(sits || anchors.length > 0) && (
          <label className="part-sits" title={t("The anchor this component attaches to: its plain one, or an alternate such as top_viet for stacked Vietnamese marks. Applies in every master.")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.6-5.7l-1.7 1.7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.6 5.7l1.7-1.7" /></svg>
            <span className="k-caption muted">{t("Sits on")}</span>
            <select className="select component-anchor" aria-label={t("Sits on")} value={component.anchor ?? ""} disabled={component.locked} onChange={(e) => onAnchor(e.target.value || null)}>
              <option value="">{sits && !component.anchor ? t("{name} anchor", { name: sits }) : t("Default")}</option>
              {anchors.map((n) => <option key={n} value={n}>{t("{name} anchor", { name: n })}</option>)}
            </select>
          </label>
        )}
        <div className="part-actions">
          {onEdit && <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>{t("Edit part")}</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={component.locked} onClick={onSeparate}>{t("Make separate")}</button>
        </div>
      </section>
      {!!component.smartAxes?.length && (
        <section className="inspector-section" aria-label={t("Stretch")}>
          <h3 className="inspector-title">{t("Stretch")}</h3>
          {component.smartAxes.map((a) => (
            <SmartProperty key={a.name} axis={a} value={component.smart?.[a.name] ?? a.min} onInvalid={onError}
              onCommit={(v) => onStretch({ ...component.smart, [a.name]: v })} />
          ))}
          <p className="k-caption muted part-note">{t("Sliders appear for parts set up to stretch.")}</p>
        </section>
      )}
      {position}
      {found.length > 0 && (
        <section className="inspector-section" aria-label={t("Build more from this")}>
          <h3 className="inspector-title">{t("Build more from this")}</h3>
          <ul className="part-suggestions">
            {found.map((s) => <li key={s.name} title={s.name}><bdi>{s.character}</bdi></li>)}
          </ul>
          <button type="button" className="btn btn-primary btn-sm"
            onClick={() => backend.createComposites(found.map((s) => s.name)).then((r) => onBuilt(r.status, r.built.length), onError)}>
            {tn(found.length, "Make this {n}", "Make these {n}")}
          </button>
        </section>
      )}
    </>
  );
}
