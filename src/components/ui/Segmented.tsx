interface Props<T extends string> {
  /** Names the group for screen readers. */
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

/** One choice out of a few, side by side. */
export function Segmented<T extends string>({ label, options, value, onChange, disabled }: Props<T>) {
  return (
    <div className="segmented ui-segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={`segment${o.value === value ? " is-selected" : ""}`} aria-pressed={o.value === value}
          disabled={disabled} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
