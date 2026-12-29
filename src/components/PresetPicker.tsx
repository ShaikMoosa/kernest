import { useSyncExternalStore } from "react";
import { PRESETS, keyText, loadPreset, presetToolKey, savePreset, subscribePreset } from "../lib/preset";
import { t } from "../lib/i18n";

/** Figma, Glyphs or Kernest tool keys (SMO-509), with the keys the choice gives. */
export function PresetPicker({ label = t("Keyboard shortcuts like") }: { label?: string }) {
  const preset = useSyncExternalStore(subscribePreset, loadPreset);
  return (
    <div className="preset-picker">
      <span className="k-label">{label}</span>
      <fieldset className="segmented" aria-label={label}>
        {PRESETS.map((p) => (
          <button key={p.id} type="button" aria-pressed={preset === p.id}
            className={`segment${preset === p.id ? " is-selected" : ""}`} onClick={() => savePreset(p.id)}>{p.name}</button>
        ))}
      </fieldset>
      <span className="k-caption muted">
        {t("Rectangle {rect} · Ellipse {ellipse}", { rect: keyText(presetToolKey("rect", preset)!), ellipse: keyText(presetToolKey("ellipse", preset)!) })}
      </span>
    </div>
  );
}
