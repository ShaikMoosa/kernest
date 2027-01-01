import { useEffect, useState } from "react";
import { errorMessage, type ClipGlyph, type PasteMode, type PasteParts } from "../lib/backend";
import { readGlyphClipboard } from "../lib/glyphClipboard";
import { CloseIcon } from "./Icons";
import { t, tn } from "../lib/i18n";

interface Props {
  /** The glyphs a selection or components paste lands in. */
  targets: string[];
  onCancel: () => void;
  onPaste: (mode: PasteMode, glyphs: ClipGlyph[], bases: ClipGlyph[], parts?: PasteParts) => Promise<void>;
  /** The master shown, for "this master only". */
  masterId: string;
}

const MODES: { id: PasteMode; label: string; hint: string }[] = [
  { id: "same-name", label: "Same-named glyphs", hint: "Replaces the layers of glyphs with the same names. Names not in this font are ignored." },
  { id: "selection", label: "Into the selection", hint: "Pastes the copied glyphs into the selected glyphs, in order. Names and unicodes stay as they are." },
  { id: "components", label: "As components", hint: "Adds the copied glyphs as components in each selected glyph. Glyphs missing from this font are added first." },
  { id: "parts", label: "Only some of the data", hint: "Pastes what you tick into the selected glyphs, or into glyphs with the same names when none is selected." },
];

/** Edit › Paste Special… — paste copied glyphs by name, into the selection, or as components. */
const PARTS: [keyof Omit<PasteParts, "masterId">, string][] = [
  ["outlines", "Outlines"], ["anchors", "Anchors"], ["width", "Width"], ["lsb", "LSB"], ["rsb", "RSB"], ["metricsKeys", "Metrics keys"], ["groups", "Kerning groups"],
];

export function PasteSpecialDialog({ targets, onCancel, onPaste, masterId }: Props) {
  const [parts, setParts] = useState<PasteParts>({ masterId: null, outlines: false, anchors: false, groups: false, metricsKeys: false, lsb: false, rsb: false, width: true });
  const [clip, setClip] = useState<ClipGlyph[] | null>(null);
  const [bases, setBases] = useState<ClipGlyph[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<PasteMode>("same-name");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    readGlyphClipboard().then((g) => { setClip(g?.glyphs ?? null); setBases(g?.bases ?? []); setLoaded(true); });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const needsTargets = mode !== "same-name" && mode !== "parts";
  const canPaste = !!clip && !busy && (!needsTargets || targets.length > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!clip || !canPaste) return;
    setBusy(true);
    try {
      await onPaste(mode, clip, bases, mode === "parts" ? parts : undefined);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="scrim" role="presentation">
      <form className="dialog dialog-sm" role="dialog" aria-modal="true" aria-labelledby="paste-special-title" onSubmit={submit}>
        <header className="dialog-header">
          <h2 id="paste-special-title" className="k-subtitle">{t("Paste Special")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          {loaded && (clip ? (
            <>
              <p className="k-label">{tn(clip.length, "{n} glyph on the clipboard", "{n} glyphs on the clipboard")}</p>
              <p className="k-caption muted paste-clip-names">{clip.map((g) => g.name).join(" ")}</p>
              <div className="paste-modes" role="radiogroup" aria-label={t("Paste Special")}>
                {MODES.map((m) => (
                  <label key={m.id} className="check-row">
                    <input type="radio" name="paste-mode" checked={mode === m.id}
                      disabled={m.id !== "same-name" && m.id !== "parts" && targets.length === 0}
                      onChange={() => { setMode(m.id); setError(null); }} />
                    <span className="k-label">
                      {t(m.label)}
                      <span className="muted k-caption">{t(m.hint)}</span>
                    </span>
                  </label>
                ))}
              </div>
              {mode === "parts" && (
                <fieldset className="field">
                  <legend className="k-overline muted">{t("Data to paste")}</legend>
                  {PARTS.map(([key, label]) => (
                    <label key={key} className="check-row">
                      <input type="checkbox" checked={parts[key]} onChange={(e) => setParts({ ...parts, [key]: e.target.checked })} />
                      <span className="k-body">{t(label)}</span>
                    </label>
                  ))}
                  <label className="check-row">
                    <input type="checkbox" checked={parts.masterId !== null} onChange={(e) => setParts({ ...parts, masterId: e.target.checked ? masterId : null })} />
                    <span className="k-body">{t("Active master only")}</span>
                  </label>
                </fieldset>
              )}
              {needsTargets && targets.length === 0 && <p className="k-caption muted">{t("Select glyphs in the Glyphs tab first.")}</p>}
            </>
          ) : (
            <p className="notice k-label">{t("The clipboard has no copied glyphs. Use Edit › Copy Glyphs first.")}</p>
          ))}
          {error && <p className="notice notice-danger k-label">{error}</p>}
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={!canPaste}>{t("Paste")}</button>
        </footer>
      </form>
    </div>
  );
}