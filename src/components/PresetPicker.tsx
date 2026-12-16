import { useSyncExternalStore } from "react";
import { PRESETS, keyText, loadPreset, presetToolKey, savePreset, subscribePreset } from "../lib/preset";
import { t } from "../lib/i18n";

/** Figma, Glyphs or Kernest tool keys (SMO-509), with the keys the choice gives. */
export function PresetPicker() {
  const preset = useSyncExternalStore(subscribePreset, loadPreset);
  return (
    <div className="preset-picker">
      <span className="k-label">{t("Keyboard shortcuts like")}</span>
      <div className="segmented" role="radiogroup" aria-label={t("Keyboard shortcuts like")}>
        {PRESETS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={preset === p.id}
            className={`segment${preset === p.id ? " is-selected" : ""}`} onClick={() => savePreset(p.id)}>{p.name}</button>
        ))}
      </div>
      <span className="k-caption muted">
        {t("Rectangle {rect} · Ellipse {ellipse}", { rect: keyText(presetToolKey("rect", preset)!), ellipse: keyText(presetToolKey("ellipse", preset)!) })}
      </span>
    </div>
  );
}
