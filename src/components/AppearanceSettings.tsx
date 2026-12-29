import { useEffect, useState } from "react";
import { setNewLayout, setSimpleMode, useNewLayout, useSimpleMode } from "../lib/mode";
import { applyUiScale, loadUiScale, UI_SCALES } from "../lib/uiScale";
import { errorMessage, type Appearance } from "../lib/backend";
import { COLOR_FIELDS, defaultCanvasColor } from "../lib/appearance";
import { LANGUAGES, t, type Lang } from "../lib/i18n";
import type { ThemePref } from "../lib/theme";

/** A whole number saved on Enter or on leaving the field; anything out of range says why. */
export function NumberSetting({ label, caption = label, title, value, min, max, step = 1, invalid, onSave, onError }:
  { label: string; caption?: string; title?: string; value: number; min: number; max: number; step?: number; invalid: string; onSave: (n: number) => void; onError: (message: string) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const save = () => {
    const n = Number(text);
    if (!Number.isInteger(n) || n < min || n > max) { onError(invalid); return; }
    if (n !== value) onSave(n);
  };
  return <label className="field" title={title}><span className="k-caption muted">{caption}</span><input type="number" min={min} max={max} step={step} aria-label={label} value={text} onChange={e => setText(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); save(); } }} /></label>;
}

/** The fields both the Settings dialog and the new Settings page change the look with. */
export const snapTitle = () => t("How close a dragged node has to come to another node, a metric line or a guide to snap to it. 0 turns snapping off; holding Ctrl while dragging turns it off for that drag.");
export const directionTitle = () => t("Switch a text tab to right to left when its text starts with Arabic or Hebrew letters, and back to left to right for other letters");

/** `editorOnly` is the new layout's Glyph editor page: what its Look page doesn't hold. */
export function AppearanceSettings({ appearance, theme, language, onChange, editorOnly = false }: { appearance: Appearance; theme: ThemePref; language: Lang; onChange: (next: Appearance) => Promise<void>; editorOnly?: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [scale, setScale] = useState(loadUiScale);
  const simple = useSimpleMode();
  const layout = useNewLayout();
  const save = async (next: Appearance) => {
    try { await onChange(next); setError(null); }
    catch (e) { setError(errorMessage(e)); }
  };
  return <section className="appearance-settings" aria-labelledby="appearance-title">
    <h3 id="appearance-title" className="k-title">{t("Appearance")}</h3>
    <div className="appearance-top">
      {!editorOnly && <label className="field"><span className="k-label">{t("Theme")}</span><select aria-label={t("Theme")} value={theme} onChange={e => save({ ...appearance, theme: e.target.value as ThemePref })}><option value="system">{t("System")}</option><option value="light">{t("Light")}</option><option value="dark">{t("Dark")}</option></select></label>}
      {!editorOnly && <label className="field"><span className="k-label">{t("Language")}</span><select aria-label={t("Language")} value={language} onChange={e => save({ ...appearance, language: e.target.value as Lang })}>{LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
      <NumberSetting label={t("Text line width (1/1000 em)")} value={appearance.textWidth} min={1000} max={100000} step={1000} invalid={t("Text line width must be between 1000 and 100000.")} onSave={n => save({ ...appearance, textWidth: n })} onError={setError} />
      <NumberSetting label={t("Snap distance (px)")} title={snapTitle()} value={appearance.snapDistance ?? 6} min={0} max={30} invalid={t("Snap distance must be between 0 and 30 pixels.")} onSave={n => save({ ...appearance, snapDistance: n })} onError={setError} />
      <div className="field"><span className="k-caption muted">{t("Handle size")}</span><div className="segmented" role="group" aria-label={t("Handle size")}>{(["small", "medium", "large"] as const).map((size, i) => <button key={size} type="button" aria-pressed={appearance.handleSize === size} className={`segment${appearance.handleSize === size ? " is-selected" : ""}`} onClick={() => save({ ...appearance, handleSize: size })}>{t(["Small", "Medium", "Large"][i])}</button>)}</div></div>
      {!editorOnly && <label className="field"><span className="k-caption muted">{t("Interface size")}</span><select aria-label={t("Interface size")} value={scale} onChange={e => { const n = Number(e.target.value); setScale(n); applyUiScale(n); }}>{UI_SCALES.map(n => <option key={n} value={n}>{n}%</option>)}</select></label>}
    </div>
    {!editorOnly && <label className="check-row"><input type="checkbox" checked={simple} onChange={e => setSimpleMode(e.target.checked)} /><span className="k-body">{t("Simple mode (hide advanced tools)")}</span></label>}
    {!editorOnly && <label className="check-row" title={t("The new screens arrive in steps. So far: the top bar, search, dark colours and small windows.")}><input type="checkbox" checked={layout} onChange={e => setNewLayout(e.target.checked)} /><span className="k-body">{t("New layout (preview)")}</span></label>}
    <label className="check-row" title={directionTitle()}><input type="checkbox" checked={appearance.autoDirection} onChange={e => save({ ...appearance, autoDirection: e.target.checked })} /><span className="k-body">{t("Text tabs follow the writing direction of their text")}</span></label>
    <h4 className="k-label">{t("Views")}</h4>
    {!editorOnly && <label className="check-row"><input type="checkbox" checked={appearance.cellUnicode !== false} onChange={e => save({ ...appearance, cellUnicode: e.target.checked })} /><span className="k-body">{t("Show Unicode values in glyph cells")}</span></label>}
    <label className="check-row" title={t("Applies while the app is dark")}><input type="checkbox" checked={!!appearance.lightEditor} onChange={e => save({ ...appearance, lightEditor: e.target.checked })} /><span className="k-body">{t("Keep the glyph editor light in the dark theme")}</span></label>
    <label className="check-row" title={t("Applies while the app is dark")}><input type="checkbox" checked={!!appearance.lightText} onChange={e => save({ ...appearance, lightText: e.target.checked })} /><span className="k-body">{t("Keep text tabs light in the dark theme")}</span></label>
    <h4 className="k-label">{t("Canvas colours")}</h4>
    <table className="appearance-colors"><thead><tr><th scope="col">{t("Element")}</th><th scope="col">{t("Light")}</th><th scope="col">{t("Dark")}</th></tr></thead><tbody>{COLOR_FIELDS.map(field => <tr key={field.id}><th scope="row">{t(field.label)}</th>{(["light", "dark"] as const).map(mode => <td key={mode}><input type="color" aria-label={t("{element} — {theme}", { element: t(field.label), theme: t(mode === "light" ? "Light" : "Dark") })} value={appearance.colors[mode][field.id] ?? defaultCanvasColor(mode, field.id)} onChange={e => save({ ...appearance, colors: { ...appearance.colors, [mode]: { ...appearance.colors[mode], [field.id]: e.target.value } } })} /></td>)}</tr>)}</tbody></table>
    <div><button type="button" className="btn btn-secondary" onClick={() => save({ ...appearance, handleSize: "medium", textWidth: 16000, autoDirection: true, snapDistance: 6, colors: { light: {}, dark: {} }, cellUnicode: true, lightEditor: false, lightText: false })}>{t("Restore standard appearance")}</button></div>
    <p className="k-caption muted">{t("Changes apply immediately. Light and dark colours are stored separately.")}</p>
    {error && <p role="alert" className="notice notice-danger">{error}</p>}
  </section>;
}
