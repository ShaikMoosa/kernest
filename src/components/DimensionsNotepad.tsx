import { useState } from "react";
import { t } from "../lib/i18n";
import type { Dimensions } from "../lib/backend";
import { dimensionFields, ownFields } from "../lib/fitTension";

const SCRIPT_NAMES: Record<string, string> = { latin: "Latin", greek: "Greek", cyrillic: "Cyrillic", arabic: "Arabic", hebrew: "Hebrew" };

/**
 * The Dimensions notepad (SMO-482): named values for one master and script. A note
 * is saved when its field loses focus or on Enter. They never change the font.
 */
export function DimensionsNotepad({ dimensions, masterId, masterName, script, onSet }: {
  dimensions: Dimensions;
  masterId: string;
  masterName: string;
  script: string;
  /** `value` null removes the field; a null master removes it from every master. */
  onSet: (masterId: string | null, name: string, value: string | null) => void;
}) {
  const [adding, setAdding] = useState("");
  const notes = dimensions[masterId]?.[script] ?? {};
  const builtIn = dimensionFields(script);
  const own = ownFields(dimensions, script);
  const scriptName = SCRIPT_NAMES[script] ? t(SCRIPT_NAMES[script]) : script.charAt(0).toUpperCase() + script.slice(1);
  const add = () => {
    const name = adding.trim();
    if (name && !builtIn.includes(name) && !own.includes(name)) onSet(masterId, name, "");
    setAdding("");
  };
  const field = (name: string, label: string, removable: boolean) => {
    const value = notes[name] ?? "";
    const save = (input: HTMLInputElement) => {
      const next = input.value.trim();
      // An emptied field of the designer's own stays; a built-in one needs no entry.
      if (next !== value) onSet(masterId, name, next === "" && !removable ? null : next);
    };
    return (
      <div key={`${masterId}/${script}/${name}/${value}`} className="dimension-field">
        <span className="k-caption muted" title={label}>{label}</span>
        <input className="metric-input" defaultValue={value} maxLength={255} aria-label={label}
          onBlur={(e) => save(e.currentTarget)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        {removable && (
          <button type="button" className="icon-btn" aria-label={t("Remove field {name}", { name })} title={t("Remove field {name}", { name })}
            onClick={() => onSet(null, name, null)}>×</button>
        )}
      </div>
    );
  };
  return (
    <>
      <p className="k-caption">{scriptName} · {masterName}</p>
      <div className="dimension-fields">
        {builtIn.map((n) => field(n, t(n), false))}
        {own.map((n) => field(n, n, true))}
      </div>
      <div className="dimension-add">
        <input className="metric-input" value={adding} maxLength={63} placeholder={t("New field name")} aria-label={t("New field name")}
          onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        <button type="button" className="btn btn-secondary btn-sm" disabled={!adding.trim()} onClick={add}>{t("Add")}</button>
      </div>
      <p className="k-caption muted">{t("Your own notes per master and script. They don't change the font.")}</p>
    </>
  );
}
