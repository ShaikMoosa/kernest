// Find and replace in the preview's long text (SMO-485).
import { useMemo, useState } from "react";
import { findAll, findNext, replaceAll, replaceAt } from "../lib/findReplace";
import { t, tn } from "../lib/i18n";

/** Puts the keyboard in the field as it opens (a stable ref, so only then). */
const focusField = (el: HTMLInputElement | null) => el?.focus();

export function FindBar({ text, onText, area }: { text: string; onText: (text: string) => void; area: React.RefObject<HTMLTextAreaElement | null> }) {
  const [query, setQuery] = useState("");
  const [by, setBy] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [regex, setRegex] = useState(false);
  const options = useMemo(() => ({ matchCase, regex }), [matchCase, regex]);
  const matches = useMemo(() => findAll(text, query, options).length, [text, query, options]);
  const select = (from: number) => {
    const hit = findNext(text, query, options, from);
    const el = area.current;
    if (!hit || !el) return;
    // Focusing after the selection is set scrolls it into view.
    el.blur();
    el.setSelectionRange(hit[0], hit[1]);
    el.focus();
  };
  const replaceOne = () => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: from, selectionEnd: to } = el;
    const hit = findNext(text, query, options, from);
    if (!hit || hit[0] !== from || hit[1] !== to) return select(from);
    onText(replaceAt(text, query, by, options, from));
  };
  const toggle = (on: boolean, label: string, flip: () => void, title?: string) => (
    <button type="button" className={`btn btn-secondary btn-sm${on ? " is-on" : ""}`} aria-pressed={on} onClick={flip} title={title}>{label}</button>
  );
  return (
    <div className="toolbar">
      <input ref={focusField} className="text-input" value={query} aria-label={t("Find")} placeholder={t("Find")} spellCheck={false}
        onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") select(area.current?.selectionEnd ?? 0); }} />
      <input className="text-input" value={by} aria-label={t("Replace with")} placeholder={t("Replace with")} spellCheck={false} onChange={(e) => setBy(e.target.value)} />
      <button type="button" className="btn btn-secondary btn-sm" disabled={!matches} onClick={() => select(area.current?.selectionEnd ?? 0)}>{t("Next")}</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!matches} onClick={replaceOne}>{t("Replace")}</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!matches} onClick={() => onText(replaceAll(text, query, by, options))}>{t("Replace All")}</button>
      {toggle(matchCase, t("Match case"), () => setMatchCase(!matchCase))}
      {toggle(regex, t("Pattern"), () => setRegex(!regex), t("Search by regular expression, such as \\s for spaces or \\d for digits"))}
      <output className="k-caption muted">{query ? tn(matches, "{n} match", "{n} matches") : ""}</output>
    </div>
  );
}
