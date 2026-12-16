// One tooltip style for the whole app (SMO-519): an element's `title` is shown in the
// app's own dark tag instead of the system one. The title is put back on leave, so
// the element keeps its name for screen readers.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const DELAY = 450;

interface Tip { text: string; x: number; top: number; bottom: number }

export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let host: HTMLElement | null = null;
    let text = "";
    let timer = 0;
    let named = false;
    const drop = () => {
      window.clearTimeout(timer);
      // Put the title back unless the app has given the element a new one meanwhile.
      if (host && !host.getAttribute("title")) host.setAttribute("title", text);
      // The name lent while the title was away goes too, so it can't fall out of date.
      if (named) host?.removeAttribute("aria-label");
      named = false;
      host = null;
      setTip(null);
    };
    const show = (el: HTMLElement | null) => {
      if (el === host) return;
      drop();
      text = el?.getAttribute("title") ?? "";
      if (!el || !text) return;
      host = el;
      // An empty title, not a removed one: the system tooltip stays away.
      el.setAttribute("title", "");
      named = !el.getAttribute("aria-label") && !el.textContent?.trim();
      if (named) el.setAttribute("aria-label", text);
      timer = window.setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        setTip({ text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom });
      }, DELAY);
    };
    const over = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (host && target && host.contains(target)) return;
      // SVG <title> children are left to the system.
      show(target?.closest<HTMLElement>("[title]:not(iframe)") ?? null);
    };
    const focus = (e: FocusEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el?.matches(":focus-visible")) show(el.closest<HTMLElement>("[title]"));
    };
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", drop);
    window.addEventListener("pointerdown", drop, true);
    window.addEventListener("keydown", drop, true);
    window.addEventListener("scroll", drop, true);
    return () => {
      drop();
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", drop);
      window.removeEventListener("pointerdown", drop, true);
      window.removeEventListener("keydown", drop, true);
      window.removeEventListener("scroll", drop, true);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!tip || !el) return;
    const { width, height } = el.getBoundingClientRect();
    const below = tip.bottom + 6 + height < window.innerHeight;
    setAt({ left: Math.max(8, Math.min(tip.x - width / 2, window.innerWidth - width - 8)), top: below ? tip.bottom + 6 : tip.top - height - 6 });
  }, [tip]);

  return tip ? <div ref={box} className="tooltip" role="tooltip" style={at}>{tip.text}</div> : null;
}
