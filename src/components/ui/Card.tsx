import { useId, type ReactNode } from "react";

interface Props {
  title?: string;
  /** A line under the title. */
  hint?: string;
  /** Buttons on the title's line. */
  actions?: ReactNode;
  children: ReactNode;
}

/** A bordered block on a page. */
export function Card({ title, hint, actions, children }: Props) {
  const id = useId();
  return (
    <section className="ui-card" aria-labelledby={title ? id : undefined}>
      {(title || actions) && (
        <header className="ui-card-head">
          {title && <h3 id={id}>{title}</h3>}
          {actions}
        </header>
      )}
      {hint && <p className="k-caption muted">{hint}</p>}
      {children}
    </section>
  );
}
