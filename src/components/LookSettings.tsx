import { useState } from "react";
import { errorMessage, type Appearance, type CanvasElement, type Onboarding } from "../lib/backend";
import { defaultCanvasColor } from "../lib/appearance";
import { LANGUAGES, t, translateMessage, type Lang } from "../lib/i18n";
import { setNewLayout, setSimpleMode, useNewLayout, useSimpleMode } from "../lib/mode";
import { loadGroups } from "../lib/samples";
import type { ThemePref } from "../lib/theme";
import { applyUiScale, loadUiScale, UI_SCALES } from "../lib/uiScale";
import { directionTitle, NumberSetting, snapTitle } from "./AppearanceSettings";

interface Props {
  appearance: Appearance;
  theme: ThemePref;
  language: Lang;
  onChange: (next: Appearance) => Promise<void>;
  onboarding: Onboarding;
  onOnboarding: (next: Onboarding) => Promise<void>;
  onOpenPage: (page: "editor" | "samples") => void;
}

/** The "Hn" on the three theme pictures. */
function Sample({ colour }: { colour: string }) {
  return (
    <svg width="100" height="70" viewBox="0 0 100 70" aria-hidden="true" fill={colour}>
      <path d="M21.6 60h6.3V11h-6.3zM51.7 60H58V11h-6.3zM21.6 38.4H58v-5.7H21.6zM69.2 60h6.3V25h-6.3zM89.5 60h6.3V38.3c0-8.8-5.2-14-12.6-14-4.2 0-5.6 2.1-7.7 6.3v7c.8-5.3 3.2-7.6 6.3-7.6 4.3 0 7.7 2.3 7.7 8.3z" />
    </svg>
  );
}

const swatches = (): { id: CanvasElement; label: string }[] => [
  { id: "cornerNode", label: t("Corner") },
  { id: "smoothNode", label: t("Smooth") },
  { id: "stroke", label: t("Outline") },
  { id: "background", label: t("Behind") },
  { id: "zones", label: t("Hints") },
  { id: "otherLayers", label: t("Parts") },
];

/** The new layout's Settings › Look: themes as pictures, then cards (SMO-542). */
export function LookSettings({ appearance, theme, language, onChange, onboarding, onOnboarding, onOpenPage }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [scale, setScale] = useState(loadUiScale);
  const simple = useSimpleMode();
  const layout = useNewLayout();
  const run = async (action: () => Promise<void>) => {
    try { await action(); setError(null); }
    catch (e) { setError(translateMessage(errorMessage(e))); }
  };
  const save = (next: Appearance) => run(() => onChange(next));
  const mode = theme === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
  const toggle = (label: string, checked: boolean, set: (on: boolean) => void, title?: string) => (
    <label className="check-row" title={title}><input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} /><span className="k-body">{label}</span></label>
  );

  return (
    <div className="look">
      <div className="look-themes" role="group" aria-label={t("Theme")}>
        {([["system", t("Follow Windows")], ["light", t("Light")], ["dark", t("Dark")]] as const).map(([id, label]) => (
          <button key={id} type="button" className={`look-theme is-${id}`} aria-pressed={theme === id} onClick={() => save({ ...appearance, theme: id })}>
            <span className="look-theme-picture"><Sample colour={id === "system" ? "#594fee" : id === "light" ? "#020617" : "#fff"} /></span>
            <span className="k-label">{label}</span>
          </button>
        ))}
      </div>
      <div className="look-cards">
        <section className="look-card">
          <h4>{t("Size and language")}</h4>
          <div className="look-row">
            <span className="muted">{t("Interface size")}</span>
            <div className="segmented" role="group" aria-label={t("Interface size")}>
              {UI_SCALES.map((n) => <button key={n} type="button" aria-pressed={scale === n} className={`segment${scale === n ? " is-selected" : ""}`} onClick={() => { setScale(n); applyUiScale(n); }}>{n}%</button>)}
            </div>
          </div>
          <div className="look-row">
            <span className="muted">{t("Points")}</span>
            <div className="segmented" role="group" aria-label={t("Points")}>
              {(["small", "medium", "large"] as const).map((size, i) => <button key={size} type="button" aria-pressed={appearance.handleSize === size} className={`segment${appearance.handleSize === size ? " is-selected" : ""}`} onClick={() => save({ ...appearance, handleSize: size })}>{t(["Small", "Medium", "Large"][i])}</button>)}
            </div>
          </div>
          <label className="look-row">
            <span className="muted">{t("Language")}</span>
            <select className="select" aria-label={t("Language")} value={language} onChange={(e) => save({ ...appearance, language: e.target.value as Lang })}>{LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          </label>
          <p className="k-caption muted">{t("English, Español, العربية, 简体中文. Arabic mirrors the whole layout.")}</p>
        </section>
        <section className="look-card">
          <h4>{t("How much to show")}</h4>
          <div className="segmented look-mode" role="group" aria-label={t("Simple mode")}>
            {([[true, t("Simple")], [false, t("Everything")]] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={simple === value} className={`segment${simple === value ? " is-selected" : ""}`} onClick={() => setSimpleMode(value)}>{label}</button>)}
          </div>
          <p className="k-caption muted">{t("Simple hides expert tools until a font uses them. Search still finds them.")}</p>
          {toggle(t("Show Unicode under letters"), appearance.cellUnicode !== false, (on) => save({ ...appearance, cellUnicode: on }))}
          {toggle(t("Show tips while I work"), onboarding.tourEnabled, (on) => run(() => onOnboarding({ ...onboarding, tourEnabled: on })))}
          {toggle(t("New layout (preview)"), layout, setNewLayout, t("The new screens arrive in steps. So far: the top bar, search, dark colours and small windows."))}
        </section>
        <section className="look-card">
          <h4>{t("Canvas colours")}</h4>
          <div className="look-swatches">
            {swatches().map((s) => (
              <label key={s.id}>
                <input type="color" value={appearance.colors[mode][s.id] ?? defaultCanvasColor(mode, s.id)} onChange={(e) => save({ ...appearance, colors: { ...appearance.colors, [mode]: { ...appearance.colors[mode], [s.id]: e.target.value } } })} />
                <span className="k-caption muted">{s.label}</span>
              </label>
            ))}
          </div>
          <div className="settings-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenPage("editor")}>{t("Edit all")}</button>
            <button type="button" className="link-btn" onClick={() => save({ ...appearance, colors: { light: {}, dark: {} } })}>{t("Reset")}</button>
          </div>
        </section>
        <section className="look-card">
          <h4>{t("In dark mode")}</h4>
          {toggle(t("Keep the glyph editor light"), !!appearance.lightEditor, (on) => save({ ...appearance, lightEditor: on }), t("Applies while the app is dark"))}
          {toggle(t("Keep text light"), !!appearance.lightText, (on) => save({ ...appearance, lightText: on }), t("Applies while the app is dark"))}
        </section>
        <section className="look-card">
          <h4>{t("Sample texts")}</h4>
          <p className="k-caption muted">{t("Words offered in Space and Preview, in groups.")}</p>
          <div className="look-chips">
            {loadGroups().map((g, i) => <span key={i} className="k-caption"><bdi>{g.name}</bdi></span>)}
            <button type="button" className="link-btn" onClick={() => onOpenPage("samples")}>{t("Edit|action")}</button>
          </div>
        </section>
        <section className="look-card">
          <h4>{t("Editor feel")}</h4>
          <div className="look-numbers">
            <NumberSetting label={t("Snap distance (px)")} caption={t("Snap")} title={snapTitle()} value={appearance.snapDistance ?? 6} min={0} max={30} invalid={t("Snap distance must be between 0 and 30 pixels.")} onSave={(n) => save({ ...appearance, snapDistance: n })} onError={setError} />
            <NumberSetting label={t("Text line width (1/1000 em)")} caption={t("Text width")} value={appearance.textWidth} min={1000} max={100000} step={1000} invalid={t("Text line width must be between 1000 and 100000.")} onSave={(n) => save({ ...appearance, textWidth: n })} onError={setError} />
          </div>
          {toggle(t("Text direction follows the language"), appearance.autoDirection, (on) => save({ ...appearance, autoDirection: on }), directionTitle())}
        </section>
      </div>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </div>
  );
}
