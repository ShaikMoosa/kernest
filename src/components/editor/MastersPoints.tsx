import { useEffect, useState } from "react";
import { backend, type LayerView } from "../../lib/backend";
import { t, tn } from "../../lib/i18n";
import { isOn, parseKey, type EditPath } from "../../lib/outline";
import type { ColumnMaster } from "./MasterPanes";
import { Segmented } from "../ui/Segmented";

/** One number, saved on Enter or on leaving the field. A save that is refused
 *  (the promise rejects) puts the old number back. */
export function NumberField({ label, name, value, disabled, onSave }: { label: string; name: string; value: number | undefined; disabled: boolean; onSave: (v: number) => void | Promise<unknown> }) {
  const save = (field: HTMLInputElement) => {
    const next = Number(field.value.replace(",", "."));
    const old = value === undefined ? "" : String(value);
    if (field.value.trim() === "" || !Number.isFinite(next)) field.value = old;
    else if (next !== value) onSave(next)?.catch(() => { field.value = old; });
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
export function MastersPoints({ glyph, masters, masterId, edited, paths, selection, locked, onMove, together, onTogether, onError }: {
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
  /** Whether edits on the canvas reach every master: the panel's "Changes go to". */
  together: boolean;
  onTogether: (on: boolean) => void;
  onError: (e: unknown) => void;
}) {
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

  // Points as the rest of the editor counts them: handles only when nothing else is picked.
  const count = [...selection].filter((k) => { const [pi, ni] = parseKey(k); const n = paths[pi]?.nodes[ni]; return !!n && isOn(n); }).length || selection.size;
  const title = selection.size
    ? tn(count, "{n} point in {masters} masters", "{n} points in {masters} masters", { masters: masters.length })
    : t("Points in every master");
  return (
    <>
    <section className="inspector-section masters-section">
      <h2 className="k-title">{title}</h2>
      <div className="row points-move">
        <span className="muted">{t("Move")}</span>
        <Segmented label={t("Move masters")} value={together ? "all" : "one"} onChange={(v) => onTogether(v === "all")}
          options={[{ value: "all", label: t("Together") }, { value: "one", label: t("One at a time") }]} />
      </div>
    </section>
    {one && <section className="inspector-section masters-section">
      <h3 className="inspector-title">{t("Position")}</h3>
      {masters.map((m) => {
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
    </section>}
    </>
  );
}
