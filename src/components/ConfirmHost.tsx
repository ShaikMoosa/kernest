import { useEffect, useRef, useState } from "react";
import { setConfirmHost, type Question } from "../lib/confirm";
import { t } from "../lib/i18n";

/** Shows the questions asked with `askUser`, one at a time. Escape and Cancel say no. */
export function ConfirmHost() {
  const [asked, setAsked] = useState<{ question: Question; answer: (ok: boolean) => void } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    setConfirmHost((question, answer) => setAsked((old) => { old?.answer(false); return { question, answer }; }));
    return () => setConfirmHost(null);
  }, []);
  useEffect(() => {
    // showModal keeps the keyboard inside the dialog and puts it above other dialogs.
    if (asked && !dialog.current?.open) dialog.current?.showModal();
  }, [asked]);
  if (!asked) return null;
  const done = (ok: boolean) => { asked.answer(ok); setAsked(null); };
  const { title, message, okLabel, danger } = asked.question;
  return (
    <dialog ref={dialog} className="dialog confirm-dialog" aria-labelledby="confirm-title"
      onCancel={(e) => { e.preventDefault(); done(false); }} onKeyDown={(e) => e.stopPropagation()}>
      <h2 id="confirm-title" className="k-subtitle">{title}</h2>
      <p className="k-body">{message}</p>
      <div className="confirm-actions">
        <button type="button" className="btn btn-secondary" onClick={() => done(false)}>{t("Cancel")}</button>
        <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={() => done(true)}>{okLabel}</button>
      </div>
    </dialog>
  );
}
