import { useId } from "react";

interface Props {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** A second line under the label. */
  hint?: string;
  disabled?: boolean;
}

/** An on/off setting on its own row. */
export function Switch({ label, checked, onChange, hint, disabled }: Props) {
  const id = useId();
  return (
    <label className="switch-row ui-switch">
      <span>
        <span id={`${id}-label`}>{label}</span>
        {hint && <small id={`${id}-hint`} className="k-caption muted">{hint}</small>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} aria-checked={checked} disabled={disabled}
        aria-labelledby={`${id}-label`} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
