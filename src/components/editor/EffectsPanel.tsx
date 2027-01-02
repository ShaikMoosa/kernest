// Effects in the right panel (SMO-538): a card per filter, the
// chosen filter's settings, and its result shown on the letter itself.
import { useEffect, useRef, useState } from "react";
import { backend, errorMessage, type FilterName, type FilterParams } from "../../lib/backend";
import { ORIGIN_LABELS, pathsToSvg } from "../../lib/outline";
import { filterNote, filterParams, filterProblem, filterTitle, loadFilter, type Values } from "../../lib/filters";
import { t, tn } from "../../lib/i18n";
import { ContextMenu } from "../ContextMenu";
import { Switch } from "../ui/Switch";

/** What the app gives the editor so that filters open in its right panel. */
export interface EffectsHost {
  /** The filter being tried, or null. */
  current: FilterName | null;
  /** The glyphs picked in the Glyphs screen. */
  glyphs: string[];
  plugins: { name: string; open: () => void }[];
  onPick: (name: FilterName) => void;
  onRepeat?: () => void;
  onCancel: () => void;
  onApply: (name: FilterName, params: FilterParams, glyphs: string[], allMasters: boolean) => Promise<void>;
}

const CARDS: { name: FilterName; label: () => string; hint: () => string }[] = [
  { name: "round-corners", label: () => t("Round corners"), hint: () => t("Softer ends") },
  { name: "offset-curve", label: () => t("Offset"), hint: () => t("Bolder or thinner") },
  { name: "extrude", label: () => t("Extrude"), hint: () => t("3D depth") },
  { name: "hatch-outline", label: () => t("Hatch"), hint: () => t("Lines inside") },
  { name: "roughen", label: () => t("Roughen"), hint: () => t("Rough edge") },
  { name: "rounded-font", label: () => t("Rounded font"), hint: () => t("Round every stem") },
];
const MORE: FilterName[] = ["transformations", "transform-metrics", "interpolate-background"];

export function EffectCards({ effects }: { effects: EffectsHost }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const card = (label: string, hint: string, on: boolean, run: ((e: React.MouseEvent) => void) | undefined) => (
    <button key={label} type="button" className={`effect-card${on ? " is-active" : ""}`} aria-pressed={on} disabled={!run} onClick={run}>
      <span className="k-body-strong">{label}</span>
      <span className="k-caption muted">{hint}</span>
    </button>
  );
  return (
    <div className="effect-cards">
      {CARDS.map((c) => card(c.label(), c.hint(), effects.current === c.name, () => effects.onPick(c.name)))}
      {card(t("Repeat"), t("Last effect again"), false, effects.onRepeat)}
      {card(t("More…"), t("From plug-ins"), !!effects.current && MORE.includes(effects.current), (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setMenu({ x: r.left, y: r.bottom + 4 });
      })}
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("More…")} onClose={() => setMenu(null)} items={[
        ...MORE.map((name) => ({ label: filterTitle(name), onSelect: () => effects.onPick(name) })),
        ...effects.plugins.map((p, i) => ({ label: p.name, onSelect: p.open, separatorBefore: i === 0 })),
      ]} />}
    </div>
  );
}

/** Slider limits per setting; a typed number may go beyond them. */
const RANGE: Partial<Record<keyof Values, [number, number]>> = {
  radius: [0, 100], offsetX: [-100, 100], offsetY: [-100, 100], angle: [-180, 180], distance: [0, 300], spacing: [2, 100], thickness: [1, 50],
  segment: [1, 100], jitterX: [0, 50], jitterY: [0, 50], widthPercent: [10, 200], lsb: [-100, 100], rsb: [-100, 100], percent: [0, 100],
  mx: [-500, 500], my: [-500, 500], sx: [10, 200], sy: [10, 200], rot: [-180, 180], kx: [-45, 45], ky: [-45, 45],
};

interface SettingsProps {
  effects: EffectsHost;
  name: FilterName;
  glyph: string;
  /** The layer the preview is made from. */
  masterId: string;
  version: number;
  /** The current drawing, for the box a transformation turns around. */
  baseD: string;
  /** Paths with a selected point. */
  selectedPaths: number[];
  locked: boolean;
  /** "Changes go to", as the panel's switch says. */
  allMasters: boolean;
  onPreview: (d: string | null) => void;
}

export function EffectSettings({ effects, name, glyph, masterId, version, baseD, selectedPaths, locked, allMasters, onPreview }: SettingsProps) {
  const [v, setV] = useState<Values>(() => loadFilter(name).values);
  const others = effects.glyphs.length > 1 || (effects.glyphs.length === 1 && effects.glyphs[0] !== glyph);
  const canSelect = selectedPaths.length > 0 && (name === "round-corners" || name === "offset-curve");
  /** The effects, which can be fitted back into the letter's old box. */
  const canKeep = CARDS.some((c) => c.name === name);
  const [chosen, setScope] = useState<"selection" | "glyph" | "glyphs">("glyph");
  const scope = (chosen === "selection" && !canSelect) || (chosen === "glyphs" && !others) ? "glyph" : chosen;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const cancel = useRef(effects.onCancel);
  useEffect(() => { cancel.current = effects.onCancel; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A search, menu or dialog that is open takes Esc first.
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]:not(.tour-panel)')) return;
      e.stopPropagation();
      cancel.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const base = filterParams(name, v, baseD);
  const p = base && { ...base, ...(scope === "selection" ? { paths: selectedPaths } : {}), ...(canKeep ? { keepBox: v.keepBox } : {}) };
  const key = p ? JSON.stringify(p) : null;
  const why = filterProblem(name, v, base);

  useEffect(() => {
    const id = ++seq.current;
    if (!key) return onPreview(null);
    const timer = setTimeout(() => {
      backend.filterPreview(glyph, masterId, name, JSON.parse(key)).then((l) => {
        if (id === seq.current) onPreview(pathsToSvg(l.paths) + l.componentSvg);
      }, () => {});
    }, 120);
    return () => clearTimeout(timer);
  }, [key, glyph, masterId, name, version, onPreview]);
  useEffect(() => () => { seq.current++; onPreview(null); }, [onPreview]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!p) return;
    setError(null);
    setBusy(true);
    try {
      try {
        localStorage.setItem(`kernest.filter.${name}`, JSON.stringify({ values: v, allMasters }));
      } catch {
        // The filter still runs with these values.
      }
      await effects.onApply(name, p, scope === "glyphs" ? effects.glyphs : [], allMasters);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const field = (label: string, k: keyof Values, suffix?: string) => {
    const [min, max] = RANGE[k] ?? [0, 100];
    const set = (value: string) => setV((now) => ({ ...now, [k]: value }));
    return (
      <div key={k} className="effect-field">
        <span className="k-body">{label}{suffix ? <span className="muted"> ({suffix})</span> : null}</span>
        <input className="effect-number" inputMode="decimal" aria-label={label} value={v[k] as string} onChange={(e) => set(e.target.value)} />
        <input type="range" aria-label={label} min={min} max={max} step={1} value={Number(v[k]) || 0} onChange={(e) => set(e.target.value)} />
      </div>
    );
  };
  const check = (label: string, k: "keepOriginal" | "makeStroke") => (
    <label className="check-row">
      <input type="checkbox" checked={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} />
      <span className="k-body">{label}</span>
    </label>
  );
  return (
    <form className="effect-settings inspector-section" aria-label={filterTitle(name)} onSubmit={submit}>
      <h3 className="inspector-title" title={filterNote(name)}>{CARDS.find((c) => c.name === name)?.label() ?? filterTitle(name)}</h3>
      {name === "round-corners" && field(t("Radius"), "radius")}
      {name === "offset-curve" && <>{field(t("Horizontal offset"), "offsetX")}{field(t("Vertical offset"), "offsetY")}{check(t("Make stroke"), "makeStroke")}</>}
      {name === "extrude" && <>{field(t("Angle"), "angle", "°")}{field(t("Distance"), "distance")}{check(t("Don't subtract the original"), "keepOriginal")}</>}
      {name === "hatch-outline" && <>{field(t("Spacing"), "spacing")}{field(t("Thickness"), "thickness")}{field(t("Angle"), "angle", "°")}</>}
      {name === "roughen" && <>{field(t("Segment length"), "segment")}{field(t("Horizontal"), "jitterX")}{field(t("Vertical"), "jitterY")}</>}
      {name === "rounded-font" && field(t("Radius"), "radius")}
      {name === "transform-metrics" && <>{field(t("Width"), "widthPercent", "%")}{field(t("Add to LSB"), "lsb")}{field(t("Add to RSB"), "rsb")}</>}
      {name === "interpolate-background" && field(t("Towards the background"), "percent", "%")}
      {name === "transformations" && <>
        {field(t("Move X"), "mx")}{field(t("Move Y"), "my")}{field(t("Scale X"), "sx", "%")}{field(t("Scale Y"), "sy", "%")}
        {field(t("Rotate"), "rot", "°")}{field(t("Skew X"), "kx", "°")}{field(t("Skew Y"), "ky", "°")}
        <fieldset className="origin-picker" aria-label={t("Transform origin")}>
          {ORIGIN_LABELS.map((label, i) => (
            <button key={label} type="button" aria-pressed={v.origin === i} className={`origin-dot${v.origin === i ? " is-active" : ""}`}
              title={t(label)} aria-label={t(label)} onClick={() => setV({ ...v, origin: i })} />
          ))}
        </fieldset>
      </>}
      <div className="effect-row">
        <span className="k-body muted">{t("Apply to")}</span>
        <fieldset className="segmented" aria-label={t("Apply to")}>
          {([
            ["selection", t("Selection"), !canSelect, undefined],
            ["glyph", t("Glyph"), false, undefined],
            ["glyphs", tn(effects.glyphs.length, "{n} glyph", "{n} glyphs"), !others, t("Pick glyphs on the Glyphs screen first.")],
          ] as const).map(([option, text, off, why]) => (
            <button key={option} type="button" className={`segment${scope === option ? " is-selected" : ""}`} aria-pressed={scope === option} disabled={off} title={off ? why : undefined} onClick={() => setScope(option)}>{text}</button>
          ))}
        </fieldset>
      </div>
      {canKeep && <Switch label={t("Keep size and spacing")} checked={v.keepBox} disabled={name === "offset-curve" && v.makeStroke} onChange={(keepBox) => setV({ ...v, keepBox })} />}
      {why && <output className="notice notice-warning k-label">{why}</output>}
      {locked && <p className="notice notice-warning k-label">{t("This glyph is locked. Unlock it to edit.")}</p>}
      {error && <p className="notice notice-danger k-label">{error}</p>}
      <div className="effect-actions">
        <button type="button" className="btn btn-secondary" onClick={effects.onCancel}>{t("Cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy || locked || !p}>{t("Apply")}</button>
      </div>
    </form>
  );
}
