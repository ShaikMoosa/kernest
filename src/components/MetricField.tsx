// A number field of the editor's panels, with arithmetic and metrics keys.
import { useState } from "react";
import { t } from "../lib/i18n";
import { evalField, stepValue } from "../lib/infoMeasure";

export function MetricField({ label, value, disabled, onCommit, metricKey, onKey, onInvalid, decimals, autoFrom, title, stale, onSync, suffix = "", short }: { /** The short word shown for `label`, which stays its name. */ short?: string; suffix?: string; stale?: boolean; onSync?: () => void; label: string; value: number | null; disabled?: boolean; onCommit: (v: number) => void; metricKey?: string; onKey?: (key: string | null) => void; onInvalid?: (message: string) => void; decimals?: boolean; autoFrom?: string; title?: string }) {
  const shown = value === null ? "" : `${decimals ? Math.round(value * 10) / 10 : Math.round(value)}${suffix}`;
  const [text, setText] = useState(shown);
  // A new value from outside replaces what's in the field, during render.
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    setText(shown);
  }
  const commit = (raw: string) => {
    const s = (suffix ? raw.replace(suffix, "") : raw).trim();
    // A metrics key such as "=n" or "=|H+10" makes this value follow another glyph.
    if (onKey && s.startsWith("=")) {
      if (s !== metricKey) onKey(s);
      return setText(shown);
    }
    if (s === "" || raw === shown) return setText(shown);
    // Arithmetic (SMO-44): 300+20, or +10 / *2 on the current value.
    const v = evalField(s, value ?? 0) ?? NaN;
    if (!Number.isFinite(v)) {
      setText(shown);
      return onInvalid?.(onKey ? t("{name}: enter a number, or a metrics key such as =n.", { name: label }) : t("{name}: enter a number or a sum such as +10 or *2.", { name: label }));
    }
    onCommit(v);
    // A field whose value reads the same afterwards (a transform amount) goes back to it;
    // otherwise the new value replaces this as it arrives (above).
    setText(shown);
  };
  return (
    <label className="info-field" title={autoFrom ? t("Taken from “{name}”, the first component. A number you type is kept as an offset such as =+10.", { name: autoFrom }) : onKey ? t("Type a number, or a metrics key such as =n, =|H or =o+10") : title}>
      <span className="k-caption muted">
        {short ?? label}
        {autoFrom && <span className="metric-auto">{" "}{t("auto")}</span>}
        {metricKey && (
          <span className={`metric-key${stale ? " is-stale" : ""}`} title={stale ? t("Out of sync: the glyph it follows has changed") : undefined}>
            {" "}{metricKey}
            {stale && onSync && <button type="button" className="metric-key-sync" aria-label={t("Update {name} from its metrics key", { name: label })} title={t("Update from the metrics key")} onClick={(e) => { e.preventDefault(); onSync(); }}>↻</button>}
            <button type="button" className="metric-key-clear" aria-label={t("Remove the {name} metrics key", { name: label })} onClick={(e) => { e.preventDefault(); onKey?.(null); }}>×</button>
          </span>
        )}
      </span>
      <input
        className="metric-input"
        aria-label={short ? label : undefined}
        value={text}
        disabled={disabled}
        placeholder="—"
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setText(shown); (e.target as HTMLInputElement).blur(); }
          // Up/Down step the value by 1, with Shift by 10 (SMO-92).
          const typed = Number(text.trim().replace("−", "-"));
          const stepped = value === null || disabled ? null : stepValue(Number.isFinite(typed) && text.trim() !== "" ? typed : value, e.key, e.shiftKey);
          if (stepped !== null) { e.preventDefault(); onCommit(stepped); setText(shown); }
        }}
      />
    </label>
  );
}
