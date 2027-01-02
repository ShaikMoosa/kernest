// One of the guide's shape sliders, with its number beside it (which can also be typed).
import { useRef, useState } from "react";

interface Props {
  label: string;
  /** Null while there is nothing to set. */
  value: number | null;
  min: number;
  max: number;
  /** Resolves false when the change was refused, so the old value shows again. */
  onCommit: (value: number) => Promise<boolean>;
}

// The keys that move a slider; letting go of any other, as Ctrl+Z does, sends nothing.
const MOVES = /^(Arrow|Page|Home|End)/;

export function GuideSlider({ label, value, min, max, onCommit }: Props) {
  const shown = value === null ? null : Math.round(value);
  // What is dragged or typed, until it is committed; forgotten when the font's value changes.
  const [draft, setDraft] = useState<{ from: number | null; text: string } | null>(null);
  // Dropped, not just set aside: an undo brings the old value back, and the draft must not.
  if (draft && draft.from !== shown) setDraft(null);
  const text = draft && draft.from === shown ? draft.text : shown === null ? "" : String(shown);
  const set = (next: string) => setDraft({ from: shown, text: next });
  const number = Number(text.trim().replace(",", "."));
  const usable = text.trim() !== "" && Number.isFinite(number);
  // Letting go and leaving the slider both commit; one value is sent once.
  const sent = useRef<number | null>(null);
  const commit = () => {
    if (!usable || number === shown) { setDraft(null); return; }
    if (number === sent.current) return;
    sent.current = number;
    onCommit(number).then((ok) => {
      if (sent.current === number) sent.current = null;
      if (!ok) setDraft(null);
    });
  };
  const at = usable ? number : shown ?? min;
  return (
    <div className="guide-slider">
      <span>{label}</span>
      <input className="guide-slider-number" inputMode="decimal" aria-label={label} placeholder="—" disabled={shown === null} value={text}
        onChange={(e) => set(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setDraft(null); }} />
      {/* A value outside the usual range widens it, so the knob is always true. */}
      <input type="range" aria-label={label} disabled={shown === null} min={Math.round(Math.min(min, shown ?? min))} max={Math.round(Math.max(max, shown ?? max))} value={at}
        onChange={(e) => set(e.target.value)} onPointerUp={commit} onKeyUp={(e) => { if (MOVES.test(e.key)) commit(); }} onBlur={commit} />
    </div>
  );
}
