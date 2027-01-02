// The frame of the Font pages: a heading above the cards, and a panel docked beside them.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Where a page's panel goes, and which page shows. No slot while searching or
 * in a narrow window: the panel then sits under the page's cards. */
export const FontFrame = createContext<{ slot: HTMLElement | null; page: string }>({ slot: null, page: "" });

/** True while the window matches a media query. */
export function useMatches(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const follow = () => setMatches(media.matches);
    follow();
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [query]);
  return matches;
}

export function FontHead({ id, title, subtitle, group, className, children }: {
  id: string;
  title: string;
  subtitle?: string;
  /** For a heading that is not inside an element of its page already. */
  group?: string;
  className?: string;
  /** The page's buttons, at the far end. */
  children?: ReactNode;
}) {
  return (
    <div className={`fp-head${className ? ` ${className}` : ""}`} data-group={group}>
      <div>
        <h2 id={id} className="k-title">{title}</h2>
        {subtitle && <p className="k-caption muted">{subtitle}</p>}
      </div>
      <span className="spacer" />
      {children}
    </div>
  );
}

export function Docked({ group, label, className, children }: { group: string; label: string; className: string; children: ReactNode }) {
  const { slot, page } = useContext(FontFrame);
  // Hidden rather than removed on other pages, so what was typed in it stays.
  const panel = <aside className={`fp-aside ${className}`} aria-label={label} data-group={slot ? undefined : group} hidden={slot ? page !== group : undefined}>{children}</aside>;
  return slot ? createPortal(panel, slot) : panel;
}
