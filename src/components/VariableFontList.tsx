import { useState } from "react";
import type { VariableAxisSubset, VariableFontSetting } from "../lib/backend";
import type { ProjectAxis } from "../lib/project";
import { CloseIcon } from "./Icons";
import { t } from "../lib/i18n";

interface Props {
  fonts: VariableFontSetting[];
  axes: ProjectAxis[];
  family: string;
  busy: boolean;
  onChange: (fonts: VariableFontSetting[]) => void;
}

/** The project's variable font settings (SMO-503): name, file name and axis ranges. */
export function VariableFontList({ fonts, axes, family, busy, onChange }: Props) {
  const [draft, setDraft] = useState(fonts);
  // A new list from the project replaces what was being typed.
  const [from, setFrom] = useState(fonts);
  if (from !== fonts) {
    setFrom(fonts);
    setDraft(fonts);
  }

  const commit = (next = draft) => {
    if (JSON.stringify(next) !== JSON.stringify(fonts)) onChange(next);
  };
  const edit = (index: number, patch: Partial<VariableFontSetting>) => setDraft(draft.map((f, i) => (i === index ? { ...f, ...patch } : f)));

  /** One end of an axis range; an empty field means the axis's own end. */
  const setBound = (index: number, tag: string, end: "min" | "max", text: string) => {
    const value = text.trim() === "" ? null : Number(text);
    if (value !== null && !Number.isFinite(value)) return;
    const list: VariableAxisSubset[] = draft[index].axes ?? [];
    const next = { ...(list.find((a) => a.tag === tag) ?? { tag }), [end]: value };
    const others = list.filter((a) => a.tag !== tag);
    edit(index, { axes: next.min == null && next.max == null ? others : [...others, next] });
  };

  const add = () => {
    let n = draft.length + 1;
    const fileName = () => `${family.replace(/[^A-Za-z0-9-]/g, "")}-VF${n > 1 ? n : ""}`;
    while (draft.some((f) => f.fileName === fileName())) n++;
    commit([...draft, { name: `${family} VF`, fileName: fileName() }]);
  };

  return (
    <fieldset className="field project-variable">
      <legend className="k-label">{t("Variable fonts")}</legend>
      {draft.length === 0 && <p className="k-caption muted">{t("None set: one variable font with the full axis ranges is exported.")}</p>}
      {draft.map((f, i) => (
        <div key={i} className="project-variable-item">
          <span className="row">
            <input className="text-input" value={f.name} disabled={busy} aria-label={t("Name")} onChange={(e) => edit(i, { name: e.target.value })} onBlur={() => commit()} />
            <input className="text-input" value={f.fileName} disabled={busy} aria-label={t("File name")} onChange={(e) => edit(i, { fileName: e.target.value })} onBlur={() => commit()} />
            <button type="button" className="icon-btn" aria-label={t("Remove {name}", { name: f.name })} disabled={busy} onClick={() => commit(draft.filter((_, at) => at !== i))}><CloseIcon size={14} /></button>
          </span>
          {axes.map((a) => {
            const range = f.axes?.find((x) => x.tag === a.tag);
            return (
              <span key={a.tag} className="row">
                <span className="k-caption muted">{a.name}</span>
                <input className="text-input" type="number" step="any" value={range?.min ?? ""} placeholder={String(a.min)} disabled={busy}
                  aria-label={t("Smallest {axis}", { axis: a.name })} onChange={(e) => setBound(i, a.tag, "min", e.target.value)} onBlur={() => commit()} />
                <input className="text-input" type="number" step="any" value={range?.max ?? ""} placeholder={String(a.max)} disabled={busy}
                  aria-label={t("Largest {axis}", { axis: a.name })} onChange={(e) => setBound(i, a.tag, "max", e.target.value)} onBlur={() => commit()} />
              </span>
            );
          })}
        </div>
      ))}
      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={add}>{t("Add variable font")}</button>
    </fieldset>
  );
}
