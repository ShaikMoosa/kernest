import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "./Icons";
import { backend, type SaveFormat } from "../lib/backend";
import { t, translateMessage } from "../lib/i18n";
import { useStable } from "../lib/useStable";

interface Props {
  defaultName: string;
  /** The font's Glyphs format version. */
  glyphsVersion: number;
  /** The weight a UFO would hold, and how many the font has. */
  master: { id: string; name: string };
  masterCount: number;
  /** Ctrl+S as the user has it. */
  saveShortcut: string;
  onCancel: () => void;
  /** Picks the place and saves. Resolves when the dialog may act again. */
  onSave: (format: SaveFormat, name: string, version: number) => Promise<void>;
}

/** S24 · Save As (SMO-464): the file the document is saved as from now on. */
export function SaveAsDialog({ defaultName, glyphsVersion, master, masterCount, saveShortcut, onCancel, onSave }: Props) {
  const [name, setName] = useState(defaultName);
  const [format, setFormat] = useState<SaveFormat>("kernest");
  const [chosen, setVersion] = useState(glyphsVersion);
  // A package holds version 3 or later.
  const version = format === "glyphspackage" && chosen < 3 ? 3 : chosen;
  const glyphs = format === "glyphs" || format === "glyphspackage";
  const key = `${format} ${glyphs ? version : ""}`;
  const [checked, setChecked] = useState<{ key: string; notes: string[]; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // A .kernest font holds everything.
    if (format === "kernest") return;
    let current = true;
    backend.saveAsCheck(format, version, master.id).then(
      (notes) => { if (current) setChecked({ key, notes }); },
      (e) => { if (current) setChecked({ key, notes: [String(e)], error: true }); },
    );
    return () => { current = false; };
  }, [key, format, version, master.id]);

  // Nothing is saved before what it would lose has been listed.
  const listed = checked?.key === key ? checked : null;
  const result = format === "kernest" ? { notes: [], error: false } : listed;
  const ready = result !== null;
  const notes = result?.notes.map((n) => translateMessage(n)) ?? [];
  if (ready && format === "ufo" && masterCount > 1) {
    notes.unshift(t("A UFO holds one weight: a copy of {master} is saved and this font stays as it is.", { master: master.name }));
  }

  const formats: { id: SaveFormat; label: string; extension: string; hint?: string }[] = [
    { id: "kernest", label: t("Kernest font"), extension: ".kernest" },
    { id: "glyphs", label: t("Glyphs file"), extension: ".glyphs" },
    { id: "glyphspackage", label: t("Glyphs package"), extension: ".glyphspackage", hint: t("only changed files") },
    { id: "ufo", label: t("Unified Font Object"), extension: ".ufo", hint: t("one weight") },
  ];

  const submit = async () => {
    if (busy || !result || result.error || !name.trim()) return;
    setBusy(true);
    try {
      await onSave(format, name.trim(), version);
    } finally {
      setBusy(false);
    }
  };

  // Listened to on the element: it keeps the keyboard, and isn't a control itself.
  const dialog = useRef<HTMLDialogElement>(null);
  const onKey = useStable((e: KeyboardEvent) => {
    // The app's shortcuts don't act behind the dialog.
    e.stopPropagation();
    if (e.key === "Escape" && !busy) onCancel();
    if (e.key === "Tab") {
      const els = [...(dialog.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled)") ?? [])];
      if (e.shiftKey && document.activeElement === els[0]) { e.preventDefault(); els.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === els.at(-1)) { e.preventDefault(); els[0]?.focus(); }
    }
  });
  useEffect(() => {
    const element = dialog.current;
    element?.addEventListener("keydown", onKey);
    return () => element?.removeEventListener("keydown", onKey);
  }, [onKey]);

  return (
    <div className="scrim" role="presentation">
      {/* Not showModal: messages about a failed save have to stay above it. */}
      <dialog ref={dialog} open className="dialog save-as-dialog" aria-modal="true" aria-labelledby="save-as-title" tabIndex={-1}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <header className="dialog-header">
          <h2 id="save-as-title" className="k-subtitle">{t("Save as")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} disabled={busy} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          <label className="field">
            <span className="k-caption muted">{t("Name")}</span>
            <input type="text" value={name} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
          </label>
          <fieldset className="save-formats">
            <legend className="sr-only">{t("Format")}</legend>
            {formats.map((f) => (
              <label key={f.id} className={`save-format${format === f.id ? " is-selected" : ""}`}>
                <input type="radio" name="save-format" value={f.id} checked={format === f.id} onChange={() => setFormat(f.id)} />
                <span>{f.label}</span>
                <span dir="ltr">{f.extension}</span>
                <span className="spacer" />
                {f.hint && <span className="k-caption muted">{f.hint}</span>}
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span className="k-caption muted">{t("Glyphs format version")}</span>
            <select className="select" value={version} disabled={!glyphs} onChange={(e) => setVersion(Number(e.target.value))}>
              <option value={4}>4</option>
              <option value={3}>3</option>
              <option value={2} disabled={format === "glyphspackage"}>2</option>
            </select>
          </label>
          <output className="save-status">
            {!ready && <span className="notice save-notes k-label muted">{t("Checking what the format can hold…")}</span>}
            {notes.length > 0 && (
              <span className={`notice save-notes k-label${result?.error ? " notice-danger" : ""}`}>
                {notes.map((n) => <span key={n}>⚠ {n}</span>)}
                {!result?.error && <span>{t("Nothing is dropped without asking.")}</span>}
              </span>
            )}
          </output>
          <p className="k-body muted">{t("An opened .glyphs or UFO is saved back in place with {shortcut}.", { shortcut: saveShortcut })}</p>
        </div>
        <footer className="dialog-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !result || result.error || !name.trim()}>{busy ? t("Saving…") : t("Save")}</button>
        </footer>
      </form>
      </dialog>
    </div>
  );
}
