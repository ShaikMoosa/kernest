import { Fragment, type KeyboardEvent } from "react";

export interface BarAction {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Draws a divider before this action. */
  separatorBefore?: boolean;
}

/** The actions for what is selected, floating next to it. */
export function SelectionBar({ label, actions }: { label: string; actions: BarAction[] }) {
  // Left and right move between the buttons, following the reading direction.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const step = (e.key === "ArrowRight") === rtl ? -1 : 1;
    buttons[(at + step + buttons.length) % buttons.length].focus();
  };
  return (
    <div className="ui-selection-bar" role="toolbar" aria-label={label} tabIndex={-1} onKeyDown={onKey}>
      {actions.map((a) => (
        <Fragment key={a.id}>
          {a.separatorBefore && <span className="ui-selection-sep" aria-hidden="true" />}
          <button type="button" disabled={a.disabled} onClick={a.onSelect}>{a.label}</button>
        </Fragment>
      ))}
    </div>
  );
}
