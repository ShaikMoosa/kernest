// SMO-465: the dialogs about the other open fonts.
import { useEffect, useRef, useState } from "react";
import type { FamilyReport, OpenFont } from "../lib/backend";
import { setFontSourceHost } from "../lib/fontSources";
import { CloseIcon } from "./Icons";
import { t } from "../lib/i18n";

/** Asks which open font to read, or a file instead. */
export function FontSourceHost() {
  const [asked, setAsked] = useState<{ fonts: OpenFont[]; answer: (picked: string | null) => void } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    setFontSourceHost((fonts) => new Promise((answer) => setAsked((old) => { old?.answer(null); return { fonts, answer }; })));
    return () => setFontSourceHost(null);
  }, []);
  useEffect(() => {
    if (asked && !dialog.current?.open) dialog.current?.showModal();
  }, [asked]);
  if (!asked) return null;
  const done = (picked: string | null) => { asked.answer(picked); setAsked(null); };
  return (
    <dialog ref={dialog} className="dialog confirm-dialog" aria-labelledby="font-source-title"
      onCancel={(e) => { e.preventDefault(); done(null); }} onKeyDown={(e) => e.stopPropagation()}>
      <h2 id="font-source-title" className="k-subtitle">{t("Which font?")}</h2>
      <p className="k-body">{t("Open in other windows:")}</p>
      {asked.fonts.map((f) => (
        <button key={f.path} type="button" className="btn btn-secondary" onClick={() => done(f.path)}>
          {f.fileName ? `${f.familyName} — ${f.fileName}` : f.familyName}
        </button>
      ))}
      <div className="confirm-actions">
        <button type="button" className="btn btn-secondary" onClick={() => done(null)}>{t("Cancel")}</button>
        <button type="button" className="btn btn-primary" onClick={() => done("file")}>{t("Choose a file…")}</button>
      </div>
    </dialog>
  );
}

const familyLabel = (key: string): string => {
  const labels: Record<string, string> = {
    familyName: t("Family name"),
    unitsPerEm: t("Units per em"),
    version: t("Version"),
    designer: t("Designer"),
    manufacturer: t("Manufacturer"),
    copyright: t("Copyright"),
    license: t("License"),
    vendorId: t("Vendor ID"),
    ascender: t("Ascender"),
    capHeight: t("Cap height"),
    xHeight: t("x-height"),
    descender: t("Descender"),
    typoAscender: "typoAscender",
    typoDescender: "typoDescender",
    typoLineGap: "typoLineGap",
    winAscent: "usWinAscent",
    winDescent: "usWinDescent",
    missingGlyphs: t("Missing glyphs"),
  };
  return labels[key] ?? key;
};

/** File › Compare Family: the settings in which the open fonts differ. */
export function FamilyDialog({ report, onClose }: { report: FamilyReport; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="dialog compare-dialog family-dialog" aria-labelledby="family-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => e.stopPropagation()}>
      <header className="dialog-header">
        <h2 id="family-title" className="k-subtitle">{t("Compare Family")}</h2>
        <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onClose}><CloseIcon /></button>
      </header>
      <div className="dialog-body">
        {report.rows.length ? (
          <table className="fi-table cmp-table">
            <thead>
              <tr><th>{t("Field")}</th>{report.fonts.map((name, i) => <th key={i}>{name}</th>)}</tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.key}>
                  <td className="k-label">{familyLabel(row.key)}</td>
                  {row.values.map((v, i) => <td key={i}>{v || "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="k-caption muted cmp-empty">{t("No differences.")}</p>}
      </div>
    </dialog>
  );
}
