import { useId, useState, type ReactNode } from "react";

interface Props {
  title: string;
  /** Said on the title's line while the section is folded, such as "75 · 600 · 75". */
  summary?: string;
  /** A button on the title's line, such as "+". */
  action?: ReactNode;
  defaultOpen?: boolean;
  /** Remembers whether it was folded, under this key. */
  storageKey?: string;
  children: ReactNode;
}

/** A side-panel section that folds to one line. */
export function PanelSection({ title, summary, action, defaultOpen = true, storageKey, children }: Props) {
  const [open, setOpen] = useState(() => {
    if (!storageKey) return defaultOpen;
    try { const kept = localStorage.getItem(storageKey); return kept === null ? defaultOpen : kept === "1"; } catch { return defaultOpen; }
  });
  const toggle = () => {
    setOpen(!open);
    if (storageKey) try { localStorage.setItem(storageKey, open ? "0" : "1"); } catch { /* a convenience only */ }
  };
  const id = useId();
  return (
    <section className="ui-section" aria-labelledby={`${id}-title`}>
      <header className="ui-section-head">
        <h3 className="ui-section-title">
          <button type="button" id={`${id}-title`} aria-expanded={open} aria-controls={`${id}-body`} onClick={toggle}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
            {title}
          </button>
        </h3>
        {!open && summary && <span className="ui-section-summary">{summary}</span>}
        {action}
      </header>
      <div className="ui-section-body" id={`${id}-body`} hidden={!open}>{children}</div>
    </section>
  );
}
