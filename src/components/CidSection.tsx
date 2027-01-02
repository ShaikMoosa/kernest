import { useState } from "react";
import { backend, type FontInfo } from "../lib/backend";
import { pickCidMapping } from "../lib/desktop";
import { t, tn } from "../lib/i18n";
import { Switch } from "./ui/Switch";

/** Splits `Adobe-Japan1-7` into its parts (the ordering may hold hyphens). */
export function splitRos(s: string): { registry: string; ordering: string; supplement: number } | null {
  const m = s.trim().match(/^([^-]+)-(.+)-(\d+)$/);
  return m ? { registry: m[1], ordering: m[2], supplement: Number(m[3]) } : null;
}

/** A text field that commits on blur or Enter and reverts on Escape. */
function RosField({ label, value, width, onCommit }: { label: string; value: string; width: number; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="info-field">
      <span className="k-caption muted">{label}</span>
      <input className="text-input" style={{ width }} aria-label={label} value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null && draft.trim() !== value) onCommit(draft.trim()); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setDraft(null); e.currentTarget.blur(); } }} />
    </label>
  );
}

/**
 * Font Info › CID-keyed font (SMO-59, Handbook 5.4.6): the character collection
 * (Registry-Ordering-Supplement) and the glyph-to-CID mapping used by OTF exports.
 */
export function CidSection({ info, apply, group, searching }: { info: FontInfo; apply: (task: () => Promise<FontInfo>) => Promise<boolean>; group: string; searching: boolean }) {
  const cid = info.cid;
  const set = (registry: string, ordering: string, supplement: number) =>
    apply(() => backend.setCid({ registry, ordering, supplement }));
  const current = cid ? `${cid.registry}-${cid.ordering}-${cid.supplement}` : "";
  const preset = info.cidPresets.includes(current) ? current : "custom";
  const importMapping = async () => {
    const path = await pickCidMapping();
    if (path) await apply(() => backend.importCidMapping(path));
  };
  return (
    <section className="fi-section ft-card" data-group={group} aria-labelledby="fi-cid" data-find={t("CID-keyed font")}>
      <div className="ft-card-head"><h3 id="fi-cid" className="k-subtitle">{t("Large character sets (CID)")}</h3></div>
      <Switch label={t("Export as a CID-keyed font")} checked={cid !== null}
        onChange={(on) => apply(() => backend.setCid(on ? { registry: "Adobe", ordering: "Identity", supplement: 0 } : null))} />
      <details className="ft-more" open={searching || !!cid || undefined}>
        <summary className="k-caption muted">{t("Collection, registry, ordering, supplement, mapping")}</summary>
        <div className="fd-expert-body">
      <p className="k-caption muted">{t("For large CJK character sets: OTF exports get a CID-keyed CFF table for a character collection such as Adobe-Japan1. Each glyph's CID comes from the imported mapping, else from a cid01234 glyph name, else (Identity collections) from its place in the glyph order.")}</p>
      {cid && (
        <>
          <div className="fi-row">
            <label className="info-field">
              <span className="k-caption muted">{t("Collection")}</span>
              <select className="select" value={preset} aria-label={t("Collection")}
                onChange={(e) => { const r = splitRos(e.target.value); if (r) set(r.registry, r.ordering, r.supplement); }}>
                {info.cidPresets.map((p) => <option key={p} value={p}>{p}</option>)}
                {preset === "custom" && <option value="custom">{t("Custom")}</option>}
              </select>
            </label>
            <RosField label={t("Registry")} value={cid.registry} width={110} onCommit={(v) => set(v, cid.ordering, cid.supplement)} />
            <RosField label={t("Ordering")} value={cid.ordering} width={110} onCommit={(v) => set(cid.registry, v, cid.supplement)} />
            <RosField label={t("Supplement")} value={String(cid.supplement)} width={72} onCommit={(v) => {
              const n = Number(v);
              if (v !== "" && Number.isInteger(n) && n >= 0 && n <= 9999) set(cid.registry, cid.ordering, n);
              else apply(() => Promise.reject(t("The supplement is a whole number from 0 to 9999.")));
            }} />
          </div>
          <div className="row cid-mapping">
            <span className="k-body">
              {cid.mapped > 0
                ? tn(cid.mapped, "Mapping: {n} glyph", "Mapping: {n} glyphs")
                : cid.identity ? t("No mapping needed: glyphs are numbered in glyph order.") : t("No mapping imported: unmapped glyphs are numbered after the highest CID, and the export lists them.")}
            </span>
            <span className="spacer" />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => importMapping().catch(() => {})}
              title={t("A text file with one CID and glyph name per line, such as an AFDKO mergefonts map")}>{t("Import Mapping…")}</button>
            {cid.mapped > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => apply(() => backend.clearCidMapping())}>{t("Clear Mapping")}</button>}
          </div>
        </>
      )}
        </div>
      </details>
    </section>
  );
}
