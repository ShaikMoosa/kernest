// The Export screen's quick check (SMO-540): outlines, spacing, empty glyphs and the
// designer's name, read from the source. Nothing here stops an export.
import { useEffect, useState, type ReactNode } from "react";
import { backend, errorMessage, type QuickCheck } from "../lib/backend";
import { t, tn, translateMessage } from "../lib/i18n";

interface Props {
  version: number;
  /** False while the Export tab is behind another. */
  visible: boolean;
  leaveEmpty: boolean;
  disabled: boolean;
  /** The export takes every open font, not just the one checked here. */
  everyFont: boolean;
  onLeaveEmpty: (leave: boolean) => void;
  onGlyph: (name: string) => void;
  onUpdateSpacing: () => void;
  onAddDesigner: () => void;
  onFullCheck: () => void;
}

function Row({ ok, text, action }: { ok: boolean; text: string; action?: ReactNode }) {
  return (
    <li className="exs-check">
      <span className={`exs-mark${ok ? " is-ok" : ""}`} aria-hidden="true">{ok ? "✓" : "!"}</span>
      <span className="k-body">{text}</span>
      {action}
    </li>
  );
}

export function QuickCheckCard({ version, visible, leaveEmpty, disabled, everyFont, onLeaveEmpty, onGlyph, onUpdateSpacing, onAddDesigner, onFullCheck }: Props) {
  const [check, setCheck] = useState<QuickCheck | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!visible) return;
    let live = true;
    backend.quickCheck().then((c) => { if (live) { setCheck(c); setError(""); } }, (e) => { if (live) setError(errorMessage(e)); });
    return () => { live = false; };
  }, [visible, version]);

  const button = (label: string, onClick: () => void, name?: string) => (
    <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} aria-label={name} onClick={onClick}>{label}</button>
  );
  const show = (names: string[], about: string) => button(t("Show"), () => onGlyph(names[0]), t("Show: {what}", { what: about }));

  let rows: ReactNode = null;
  if (check) {
    const { wrongDirection, openPaths, outOfSync, empty, total, hasDesigner } = check;
    const wrong = tn(wrongDirection.length, "{n} glyph has a path that runs the wrong way", "{n} glyphs have paths that run the wrong way");
    const open = tn(openPaths.length, "{n} glyph has an open path", "{n} glyphs have open paths");
    rows = (
      <ul>
        {!wrongDirection.length && !openPaths.length && <Row ok text={t("Outlines are clean")} />}
        {wrongDirection.length > 0 && <Row ok={false} text={wrong} action={show(wrongDirection, wrong)} />}
        {openPaths.length > 0 && <Row ok={false} text={open} action={show(openPaths, open)} />}
        {outOfSync.length
          ? <Row ok={false} text={tn(outOfSync.length, "{n} glyph has linked spacing to update", "{n} glyphs have linked spacing to update")} action={button(t("Update spacing"), onUpdateSpacing)} />
          : <Row ok text={t("Spacing is up to date")} />}
        {!empty.length
          ? <Row ok text={t("No empty glyphs")} />
          : leaveEmpty
            ? <Row ok text={tn(empty.length, "{n} empty glyph will be left out", "{n} empty glyphs will be left out")} action={button(t("Keep them"), () => onLeaveEmpty(false))} />
            : <Row ok={false} text={t("{empty} of {total} glyphs are empty", { empty: empty.length, total })} action={button(t("Leave them out"), () => onLeaveEmpty(true))} />}
        {hasDesigner
          ? <Row ok text={t("Designer name is set")} />
          : <Row ok={false} text={t("No designer name")} action={button(t("Add"), onAddDesigner, t("Add a designer name"))} />}
      </ul>
    );
  }

  return (
    <section className="exs-card" aria-labelledby="exs-check">
      <div className="exs-card-head">
        <h3 id="exs-check" className="k-body-strong">{t("Quick check")}</h3>
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={onFullCheck}>{t("Full check")}</button>
      </div>
      {error && <p className="k-caption muted">{translateMessage(error)}</p>}
      {rows}
      {everyFont && leaveEmpty && <p className="k-caption muted">{t("Empty glyphs are left out of every open font. The count above is for this one.")}</p>}
    </section>
  );
}
