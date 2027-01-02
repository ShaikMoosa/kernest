// The glyph's own properties in the editor's inspector (SMO-507): name, Unicode,
// kerning groups and export, with the category overrides tucked under them.
import { useState } from "react";
import type { GlyphProperty, GlyphSummary } from "../lib/backend";
import { GlyphPropertiesFields } from "./GlyphPropertiesFields";
import { t } from "../lib/i18n";

interface Props {
  glyph: GlyphSummary;
  onRename: (name: string) => void;
  onSetUnicodes: (text: string) => Promise<void>;
  onSetGroups: (left: string | null, right: string | null) => void;
  onSetExport: (on: boolean) => void;
  onSetProperty: (names: string[], property: GlyphProperty, value: string) => Promise<void>;
}

/** A field that applies on Enter or when left; Esc puts the old value back. */
function Field({ label, value, onCommit, code, placeholder }: { label: string; value: string; onCommit: (v: string) => void; code?: boolean; placeholder?: string }) {
  return (
    <label className="field info-field">
      <span className="k-caption muted">{label}</span>
      <input key={value} className={`text-input${code ? " k-code" : ""}`} defaultValue={value} placeholder={placeholder}
        onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== value) onCommit(v); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { e.currentTarget.value = value; e.currentTarget.blur(); }
        }} />
    </label>
  );
}

export function GlyphInspector({ glyph, onRename, onSetUnicodes, onSetGroups, onSetExport, onSetProperty }: Props) {
  // A refused Unicode value leaves the typed text; this remounts the field.
  const [round, setRound] = useState(0);
  const unicodes = glyph.unicodes.join(", ");
  return (
    <section className="inspector-section glyph-inspector" aria-label={t("Glyph")}>
      <h3 className="inspector-title">{t("Glyph")}</h3>
      <div className="row">
        <Field label={t("Name")} value={glyph.name} onCommit={(v) => { if (v) onRename(v); }} />
        <Field key={`u${round}`} code label={t("Unicode")} value={unicodes} placeholder={t("unencoded")}
          onCommit={(v) => { onSetUnicodes(v).catch(() => setRound((n) => n + 1)); }} />
      </div>
      <div className="row">
        <Field label={t("Left group")} value={glyph.leftGroup ?? ""} onCommit={(v) => onSetGroups(v || null, glyph.rightGroup)} />
        <Field label={t("Right group")} value={glyph.rightGroup ?? ""} onCommit={(v) => onSetGroups(glyph.leftGroup, v || null)} />
      </div>
      <label className="switch-row">
        <span className="k-body">{t("Export this glyph")}</span>
        <input type="checkbox" role="switch" aria-checked={glyph.export} className="switch" checked={glyph.export} onChange={(e) => onSetExport(e.target.checked)} />
      </label>
      <details className="inspector-more">
        <summary className="k-caption muted">{t("Category and script")}</summary>
        <GlyphPropertiesFields glyphs={[glyph]} onSet={onSetProperty} />
      </details>
    </section>
  );
}
