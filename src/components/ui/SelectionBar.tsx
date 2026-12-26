import { Fragment, useState, type KeyboardEvent } from "react";

export interface BarAction {
  id: string;
  label: string;
  /** Said instead of a label that is only a symbol, such as "⋯". */
  name?: string;
  onSelect: (button: HTMLElement) => void;
  /** Opens a menu. */
  menu?: boolean;
  /** For a choice that is on or off. */
  pressed?: boolean;
  disabled?: boolean;
  /** Draws a divider before this action. */
  separatorBefore?: boolean;
}

/** The actions for what is selected, floating next to it. */
export function SelectionBar({ label, actions }: { label: string; actions: BarAction[] }) {
  // The bar is one stop in the Tab order: the button last used, else the first.
  const [last, setLast] = useState<string>();
  const usable = actions.filter((a) => !a.disabled);
  const stop = usable.some((a) => a.id === last) ? last : usable[0]?.id;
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
          <button type="button" tabIndex={a.id === stop ? 0 : -1} onFocus={() => setLast(a.id)} disabled={a.disabled} title={a.name} aria-label={a.name} aria-haspopup={a.menu ? "menu" : undefined} aria-pressed={a.pressed} onClick={(e) => a.onSelect(e.currentTarget)}>{a.label}</button>
        </Fragment>
      ))}
    </div>
  );
}
