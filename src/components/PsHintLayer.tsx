// SMO-497: the manual PostScript hints on the canvas: a badge with each hint's origin
// and size, and on a selected hint the ● and ▲ markers that are dragged onto nodes.
import { useEffect, useState } from "react";
import type { Hint, NodeRef } from "../lib/backend";
import { isOn, type EditPath } from "../lib/outline";
import { moveHintEdge } from "../lib/psHints";
import { t } from "../lib/i18n";

interface Pt { x: number; y: number }

interface Props {
  hints: Hint[];
  paths: EditPath[];
  selected: number[];
  onSelect: (next: number[]) => void;
  onChange: (next: Hint[]) => void;
  toScreen: (x: number, y: number) => Pt;
  toWorld: (x: number, y: number) => Pt;
  /** The advance's sides on screen. */
  left: number;
  right: number;
  disabled: boolean;
  active: boolean;
}

const SNAP = 10; // px: how close a dropped marker must be to a node to link to it

const fmt = (v: number) => String(Math.round(v * 10) / 10);

export function PsHintLayer({ hints, paths, selected, onSelect, onChange, toScreen, toWorld, left, right, disabled, active }: Props) {
  const [drag, setDrag] = useState<{ index: number; end: "origin" | "size"; at: Pt } | null>(null);

  // Tab / Shift+Tab steps through the hints, Delete removes, Escape lets go.
  useEffect(() => {
    if (!active || !selected.length) return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      // Only from the canvas: on a panel or a dialog, Tab and Delete keep their meaning.
      if (el && el !== document.body && !el.closest("svg.canvas")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Tab") onSelect([(selected[selected.length - 1] + (e.shiftKey ? hints.length - 1 : 1)) % hints.length]);
      else if (e.key === "Escape") onSelect([]);
      else if ((e.key === "Delete" || e.key === "Backspace") && !disabled) {
        onChange(hints.filter((_, i) => !selected.includes(i)));
        onSelect([]);
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [active, disabled, hints, selected, onSelect, onChange]);

  const local = (e: React.PointerEvent<SVGElement>): Pt => {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const nodeAt = (p: Pt): NodeRef | null => {
    let found: NodeRef | null = null, best = SNAP;
    paths.forEach((path, pi) => path.nodes.forEach((n, ni) => {
      if (!isOn(n)) return;
      const s = toScreen(n.x, n.y), d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d <= best) { best = d; found = [pi, ni]; }
    }));
    return found;
  };

  /** `h` as the drag in progress would leave it. */
  const dragged = (h: Hint, end: "origin" | "size", p: Pt): Hint => {
    const node = nodeAt(p);
    const n = node ? paths[node[0]].nodes[node[1]] : null;
    const w = toWorld(p.x, p.y);
    const value = h.horizontal ? (n ? n.y : Math.round(w.y)) : n ? n.x : Math.round(w.x);
    return moveHintEdge(paths, h, end, value, node);
  };

  const marker = (index: number, end: "origin" | "size", p: Pt) => {
    const common = {
      className: "pshint-marker",
      onPointerDown: (e: React.PointerEvent<SVGElement>) => {
        if (e.button !== 0 || disabled) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ index, end, at: local(e) });
      },
      onPointerMove: (e: React.PointerEvent<SVGElement>) => {
        if (!drag) return;
        e.stopPropagation();
        setDrag({ ...drag, at: local(e) });
      },
      onPointerUp: (e: React.PointerEvent<SVGElement>) => {
        if (!drag) return;
        e.stopPropagation();
        const h = hints[drag.index];
        if (h) onChange(hints.map((x, i) => (i === drag.index ? dragged(h, drag.end, local(e)) : x)));
        setDrag(null);
      },
      onPointerCancel: () => setDrag(null),
    };
    return end === "origin"
      ? <circle {...common} data-end="origin" cx={p.x} cy={p.y} r={5}><title>{t("Origin: drag onto a node to link it")}</title></circle>
      : <path {...common} data-end="size" d={`M${p.x} ${p.y - 6}L${p.x + 6} ${p.y + 5}L${p.x - 6} ${p.y + 5}Z`}><title>{t("Size: drag onto a node to link it")}</title></path>;
  };

  const zero = toScreen(0, 0).y;
  // Badges of hints that would overlap are stepped apart.
  const used: Pt[] = [];
  const free = (p: Pt, width: number, step: Pt): Pt => {
    let out = p;
    while (used.some((u) => Math.abs(u.x - out.x) < width && Math.abs(u.y - out.y) < 24)) out = { x: out.x + step.x, y: out.y + step.y };
    used.push(out);
    return out;
  };

  return (
    <g className="pshints">
      {hints.map((hint, index) => {
        const h = drag?.index === index ? dragged(hint, drag.end, drag.at) : hint;
        const ghost = h.width === 0;
        const text = ghost ? `${h.horizontal ? (h.ghostTop ? "↑" : "↓") : h.ghostTop ? "→" : "←"} ${t("ghost")} ${fmt(h.position)}` : `${fmt(h.position)} · ${fmt(h.width)}`;
        const width = Math.max(56, text.length * 7 + 16);
        const middle = h.position + h.width / 2;
        const at = h.horizontal
          ? free({ x: right + 12 + width / 2, y: toScreen(0, middle).y }, width, { x: 0, y: 24 })
          : free({ x: toScreen(middle, 0).x, y: ghost ? zero - 24 : zero + 22 }, width, { x: 0, y: 24 });
        const on = selected.includes(index);
        const edge = (v: number) => (h.horizontal ? { x: left - 12, y: toScreen(0, v).y } : { x: toScreen(v, 0).x, y: zero + 44 });
        return (
          <g key={index} className={`pshint${on ? " is-selected" : ""}${h.origin ? " is-linked" : ""}`}>
            <g className="pshint-badge" role="button" aria-pressed={on} aria-label={`${h.horizontal ? t("Horizontal") : t("Vertical")} ${text}`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.preventDefault();
                (document.activeElement as HTMLElement | null)?.blur();
                onSelect(e.shiftKey ? (on ? selected.filter((i) => i !== index) : [...selected, index]) : [index]);
              }}>
              <rect x={at.x - width / 2} y={at.y - 11} width={width} height={22} rx={11} />
              <text x={at.x} y={at.y + 4} textAnchor="middle">{text}</text>
            </g>
            {on && marker(index, "origin", edge(h.position))}
            {on && !ghost && marker(index, "size", edge(h.position + h.width))}
          </g>
        );
      })}
    </g>
  );
}
