import { useEffect, useState } from "react";
import { PanelSection } from "../ui/PanelSection";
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
  onError: (e: unknown) => void;
}

/** The right panel for one selected part (SMO-538). */
export function ComponentSection({ glyph, version, component, onSwap, onEdit, onSeparate, onAnchor, onStretch, onBuilt, onError }: Props) {
  const [found, setFound] = useState<PartSuggestion[]>([]);
  useEffect(() => {
    let live = true;
    backend.partSuggestions(glyph, component.base).then((list) => { if (live) setFound(list); }, () => { if (live) setFound([]); });
    return () => { live = false; };
  }, [glyph, component.base, version]);
  const anchors = [...new Set([...(component.anchorChoices ?? []), ...(component.anchor ? [component.anchor] : [])])];
  return (
    <>
      <PanelSection title={t("Part")}>
        <button type="button" className="btn btn-secondary btn-sm part-swap" disabled={component.locked} title={t("Change the base glyph")} onClick={onSwap}><bdi>{component.base}</bdi> ▾</button>
        {anchors.length > 0 && (
          <label className="colour-row" title={t("The anchor this component attaches to: its plain one, or an alternate such as top_viet for stacked Vietnamese marks. Applies in every master.")}>
            <span className="k-caption muted">{t("Sits on")}</span>
            <select className="select component-anchor" value={component.anchor ?? ""} disabled={component.locked} onChange={(e) => onAnchor(e.target.value || null)}>
              <option value="">{t("Default")}</option>
              {anchors.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <div className="colour-row">
          {onEdit && <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit}>{t("Edit part")}</button>}
          <button type="button" className="btn btn-secondary btn-sm" disabled={component.locked} onClick={onSeparate}>{t("Make separate")}</button>
        </div>
      </PanelSection>
      {!!component.smartAxes?.length && (
        <PanelSection title={t("Stretch")}>
          {component.smartAxes.map((a) => (
            <SmartProperty key={a.name} axis={a} value={component.smart?.[a.name] ?? a.min} onInvalid={onError}
              onCommit={(v) => onStretch({ ...component.smart, [a.name]: v })} />
          ))}
        </PanelSection>
      )}
      {found.length > 0 && (
        <PanelSection title={t("Build more from this")}>
          <ul className="part-suggestions">
            {found.map((s) => <li key={s.name} title={s.name}><bdi>{s.character}</bdi></li>)}
          </ul>
          <button type="button" className="btn btn-primary btn-sm"
            onClick={() => backend.createComposites(found.map((s) => s.name)).then((r) => onBuilt(r.status, r.built.length), onError)}>
            {tn(found.length, "Make this {n}", "Make these {n}")}
          </button>
        </PanelSection>
      )}
    </>
  );
}
