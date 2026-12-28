import { useEffect, useState } from "react";
import { backend, type LayerView } from "../../lib/backend";
import { t, tn } from "../../lib/i18n";
import { isOn, parseKey, type EditPath } from "../../lib/outline";
import { Fold } from "./Fold";
import type { ColumnMaster } from "./MasterPanes";
import { dropMouseFocus } from "./shared";

const SAVED = "kernest.moveTogether";

/** One number, saved on Enter or on leaving the field. A save that is refused
 *  (the promise rejects) puts the old number back. */
export function NumberField({ label, name, value, disabled, onSave }: { label: string; name: string; value: number; disabled: boolean; onSave: (v: number) => void | Promise<unknown> }) {
  const save = (field: HTMLInputElement) => {
    const next = Number(field.value.replace(",", "."));
    if (field.value.trim() === "" || !Number.isFinite(next)) field.value = String(value);
    else if (next !== value) onSave(next)?.catch(() => { field.value = String(value); });
  };
  return (
    <label className="points-field">
      <span className="k-caption muted" aria-hidden="true">{label}</span>
      <input key={value} className="metric-input" inputMode="numeric" aria-label={name} defaultValue={value} disabled={disabled}
        onBlur={(e) => save(e.currentTarget)} onKeyDown={(e) => { if (e.key === "Enter") save(e.currentTarget); }} />
    </label>
  );
}

/**
 * Masters › the selected points across the masters: whether moving them in one moves
 * them in all, and for one point its place in each.
 */
export function MastersPoints({ glyph, masters, masterId, edited, paths, selection, locked, onMove, onTogether, onError }: {
  glyph: string;
  masters: ColumnMaster[];
  /** The master on the canvas. */
  masterId: string;
  /** The layer on the canvas as saved: each change to it may have moved the others. */
  edited: LayerView;
  /** The canvas's outlines, which follow a drag. */
  paths: EditPath[];
  selection: ReadonlySet<string>;
  locked: boolean;
  onMove: (master: string, path: number, node: number, x: number, y: number) => void;
  /** Told whether edits on the canvas reach every master; false once this is gone. */
  onTogether: (on: boolean) => void;
  onError: (e: unknown) => void;
}) {
  const [together, setTogether] = useState(() => localStorage.getItem(SAVED) !== "0");
  useEffect(() => {
    onTogether(together);
    return () => onTogether(false);
  }, [together, onTogether]);

  const one = selection.size === 1 ? parseKey([...selection][0]) : null;
  const [others, setOthers] = useState<Record<string, EditPath[]>>({});
  const ids = one ? masters.filter((m) => m.id !== masterId).map((m) => m.id).join("\n") : "";
  useEffect(() => {
    if (!ids) return;
    let live = true;
    Promise.all(ids.split("\n").map((id) => backend.glyphLayer(glyph, id).then((l) => [id, l.paths] as const)))
      .then((pairs) => { if (live) setOthers(Object.fromEntries(pairs)); }, onError);
    return () => { live = false; };
  }, [glyph, ids, edited, onError]);

  const pick = (on: boolean) => {
    setTogether(on);
    localStorage.setItem(SAVED, on ? "1" : "0");
  };
  // Points as the rest of the editor counts them: handles only when nothing else is picked.
  const count = [...selection].filter((k) => { const [pi, ni] = parseKey(k); const n = paths[pi]?.nodes[ni]; return !!n && isOn(n); }).length || selection.size;
  const title = selection.size
    ? tn(count, "{n} point in {masters} masters", "{n} points in {masters} masters", { masters: masters.length })
    : t("Points in every master");
  return (
    <Fold id="masters-points" title={title}>
      <div className="row points-move">
        <span className="muted">{t("Move")}</span>
        <div className="segmented" role="group" aria-label={t("Move masters")}>
          {([[true, t("Together")], [false, t("One at a time")]] as const).map(([on, label]) => (
            <button key={label} type="button" aria-pressed={together === on} className={`btn btn-sm ${together === on ? "btn-primary" : "btn-secondary"}`} onClick={(e) => { dropMouseFocus(e); pick(on); }}>{label}</button>
          ))}
        </div>
      </div>
      {one && masters.map((m) => {
        const [pi, ni] = one;
        const path = (m.id === masterId ? paths : others[m.id])?.[pi];
        const node = path?.nodes[ni];
        return (
          <div key={m.id} className={`row points-master${m.id === masterId ? " is-current" : ""}`}>
            <bdi className="points-name">{m.name}</bdi>
            {node
              ? (["X", "Y"] as const).map((axis) => (
                <NumberField key={axis} label={axis} name={`${m.name} ${axis}`} value={Math.round((axis === "X" ? node.x : node.y) * 100) / 100} disabled={locked || !!path.locked}
                  onSave={(v) => onMove(m.id, pi, ni, axis === "X" ? v : node.x, axis === "Y" ? v : node.y)} />
              ))
              : <span className="k-caption muted">{t("No matching point")}</span>}
          </div>
        );
      })}
    </Fold>
  );
}
