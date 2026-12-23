import { useEffect, useState } from "react";
import { errorMessage, type SmartAxis } from "../lib/backend";
import { AddIcon, CloseIcon } from "./Icons";
import { t } from "../lib/i18n";
import { poleName } from "../lib/poleName";

/** A pole layer of the shown master: its key, name and position. */
export interface SmartPole { key: string; label: string; pole: Record<string, number> }

export type SmartDialogMode =
  | { kind: "axes"; axes: SmartAxis[]; poles: SmartPole[] }
  | { kind: "pole"; axes: SmartAxis[] };

export interface SmartSettings {
  axes?: SmartAxis[];
  /** Old property name → new name. */
  renames?: Record<string, string>;
  /** Pole layers moved in the Layers tab, by key. */
  poles?: Record<string, Record<string, number>>;
  pole?: Record<string, number>;
}

/** Where a pole sits on one property: an end of its range, or a number between. */
type End = "min" | "max" | number;

interface Props {
  glyph: string;
  mode: SmartDialogMode;
  onCancel: () => void;
  /** Resolves when saved; rejects with a message to show. */
  onSave: (value: SmartSettings) => Promise<void>;
}

/**
 * Smart glyph settings: the properties (axes, such as Width 0–100) and where each
 * pole layer sits on them, or a new pole layer's position.
 */
export function SmartDialog({ glyph, mode, onCancel, onSave }: Props) {
  // `id` stays with a row through renames; `was` is its name in the font.
  const [rows, setRows] = useState(() =>
    mode.axes.length
      ? mode.axes.map((a, id) => ({ id, was: a.name as string | null, name: a.name, min: String(a.min), max: String(a.max) }))
      : [{ id: 0, was: null as string | null, name: t("Width"), min: "0", max: "100" }]
  );
  const [tab, setTab] = useState<"properties" | "layers">("properties");
  // Positions changed in the Layers tab, by pole and row.
  const [moved, setMoved] = useState<Record<string, Record<number, End>>>({});
  const poles = mode.kind === "axes" ? mode.poles : [];
  const endOf = (key: string, pole: Record<string, number>, row: { id: number; was: string | null }): End => {
    const chosen = moved[key]?.[row.id];
    if (chosen !== undefined) return chosen;
    const axis = mode.axes.find((a) => a.name === row.was);
    const v = axis && pole[axis.name];
    if (!axis || v === undefined || v === axis.min) return "min";
    return v === axis.max ? "max" : v;
  };
  const [pole, setPole] = useState<Record<string, string>>(() =>
    Object.fromEntries(mode.axes.map((a) => [a.name, String(a.max)]))
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let value: SmartSettings;
    if (mode.kind === "axes") {
      const axes: SmartAxis[] = [];
      const renames: Record<string, string> = {};
      for (const r of rows) {
        const min = Number(r.min), max = Number(r.max);
        if (!r.name.trim()) return setError(t("Every property needs a name."));
        if (!Number.isFinite(min) || !Number.isFinite(max)) return setError(t("{name}: enter numbers.", { name: r.name }));
        axes.push({ name: r.name.trim(), min, max });
        if (r.was && r.was !== r.name.trim()) renames[r.was] = r.name.trim();
      }
      const changed: Record<string, Record<string, number>> = {};
      for (const p of poles) {
        if (!moved[p.key]) continue;
        changed[p.key] = Object.fromEntries(rows.map((r, i) => {
          const end = endOf(p.key, p.pole, r);
          return [axes[i].name, end === "min" ? axes[i].min : end === "max" ? axes[i].max : end];
        }));
      }
      value = { axes, renames, poles: changed };
    } else {
      const out: Record<string, number> = {};
      for (const a of mode.axes) {
        const v = Number(pole[a.name]);
        if (!Number.isFinite(v)) return setError(t("{name}: enter a number.", { name: a.name }));
        out[a.name] = v;
      }
      value = { pole: out };
    }
    setBusy(true);
    try {
      await onSave(value);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const axesMode = mode.kind === "axes";
  return (
    <div className="scrim" role="presentation">
      <form className="dialog layer-dialog" role="dialog" aria-modal="true" aria-labelledby="smart-title" onSubmit={submit}>
        <header className="dialog-header">
          <h2 id="smart-title" className="k-subtitle">{axesMode ? t("Smart glyph settings") : t("Add smart pole")} · <bdi>{glyph}</bdi></h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          {axesMode && (
            <fieldset className="segmented smart-tabs" aria-label={t("Smart glyph settings")}>
              {(["properties", "layers"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={tab === id} className={`segment${tab === id ? " is-selected" : ""}`} onClick={() => setTab(id)}>{id === "properties" ? t("Properties") : t("Layers")}</button>
              ))}
            </fieldset>
          )}
          <p className="k-caption muted">
            {!axesMode
              ? t("A pole is the glyph's shape at this position on its smart axes. It starts as a copy of the master layer; edit it to the other extreme, point for point.")
              : tab === "properties"
                ? t("Components of a smart glyph set their own value for each property. The master layer is the shape at every property's minimum; add poles for the other ends. Remove every property to make it an ordinary glyph again.")
                : t("Where each layer of this master sits on the properties.")}
          </p>
          {!axesMode ? (
            mode.axes.map((a) => (
              <label key={a.name} className="field layer-axis">
                <span className="k-label">{a.name} <span className="muted">({a.min}–{a.max})</span></span>
                <input className="text-input" inputMode="decimal" value={pole[a.name]} aria-label={t("{name} pole", { name: a.name })} onChange={(e) => setPole({ ...pole, [a.name]: e.target.value })} />
              </label>
            ))
          ) : tab === "properties" ? (
            <>
              {rows.map((r, i) => {
                const change = (patch: Partial<typeof r>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <div key={r.id} className="field layer-axis">
                    <span className="row">
                      <input className="text-input" value={r.name} aria-label={t("Property name")} placeholder={t("Name")} onChange={(e) => change({ name: e.target.value })} />
                      <input className="text-input" inputMode="decimal" value={r.min} aria-label={t("{name} minimum", { name: r.name })} onChange={(e) => change({ min: e.target.value })} />
                      <span className="muted">{t("to")}</span>
                      <input className="text-input" inputMode="decimal" value={r.max} aria-label={t("{name} maximum", { name: r.name })} onChange={(e) => change({ max: e.target.value })} />
                      <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: r.name })} onClick={() => setRows(rows.filter((_, j) => j !== i))}><CloseIcon size={14} /></button>
                    </span>
                    <label className="check-row">
                      <input type="checkbox" checked={Number(r.min) === 0 && Number(r.max) === 1} onChange={(e) => change(e.target.checked ? { min: "0", max: "1" } : { min: "0", max: "100" })} />
                      <span className="k-caption">{t("On / off (0–1)")}</span>
                    </label>
                  </div>
                );
              })}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRows([...rows, { id: Math.max(-1, ...rows.map((r) => r.id)) + 1, was: null, name: rows.length ? t("Height") : t("Width"), min: "0", max: "100" }])}>
                <AddIcon size={14} /> {t("Add property")}
              </button>
            </>
          ) : (
            <>
              <table className="smart-layers">
                <thead>
                  <tr><th scope="col">{t("Layer")}</th>{rows.map((r) => <th key={r.id} scope="col">{r.name}</th>)}</tr>
                </thead>
                <tbody>
                  <tr><th scope="row">{t("Master")}</th>{rows.map((r) => <td key={r.id}>{t("min")}</td>)}</tr>
                  {poles.map((p) => (
                    <tr key={p.key}>
                      <th scope="row">{poleName(p.label)}</th>
                      {rows.map((r) => {
                        const end = endOf(p.key, p.pole, r);
                        return (
                          <td key={r.id}>
                            <select className="text-input" aria-label={t("{layer}: {name}", { layer: poleName(p.label), name: r.name })} value={String(end)}
                              onChange={(e) => setMoved({ ...moved, [p.key]: { ...moved[p.key], [r.id]: e.target.value === "min" || e.target.value === "max" ? e.target.value : Number(e.target.value) } })}>
                              <option value="min">{t("min")}</option>
                              <option value="max">{t("max")}</option>
                              {typeof end === "number" && <option value={String(end)}>{end}</option>}
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="k-caption muted">{poles.length === 0 ? t("No poles yet. Save, then add one with + Pole.") : rows.length > 1 ? t("Corners without a layer are worked out for you.") : ""}</p>
            </>
          )}
          {error && <p className="notice notice-danger k-label">{error}</p>}
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{axesMode ? t("Save") : t("Add pole")}</button>
        </footer>
      </form>
    </div>
  );
}
