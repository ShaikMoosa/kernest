// A right-click menu at the pointer (SMO-511): the title bar's menu rows, kept inside
// the window, moved through with the arrow keys and closed by Esc or a click elsewhere.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MenuItems, type MenuItem } from "./TitleBar";

export function ContextMenu({ x, y, label, items, onClose }: { x: number; y: number; label: string; items: MenuItem[] | (() => MenuItem[]); onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x, y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setAt({ x: Math.max(8, Math.min(x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - height - 8)) });
    el.focus();
  }, [x, y]);

  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      // The menu owns the keyboard while it is open: nothing reaches the canvas or grid.
      e.stopPropagation();
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); onClose(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const rows = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
      const i = rows.indexOf(document.activeElement as HTMLButtonElement);
      rows[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + rows.length) % rows.length]?.focus();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className="menu context-menu" role="menu" tabIndex={-1} aria-label={label} style={{ left: at.x, top: at.y }}>
      <MenuItems items={typeof items === "function" ? items() : items} onPick={onClose} />
    </div>,
    document.body,
  );
}
