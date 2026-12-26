import { type Annotation } from "../../lib/backend";
import { CloseIcon } from "../Icons";
import { t, tn } from "../../lib/i18n";
import { removeAnnotations } from "../../lib/annotations";
import { MetricField } from "../MetricField";
import { AnnotSub } from "../editor/shared";

interface Props {
  tools: [AnnotSub, string, string][];
  annSub: AnnotSub;
  setAnnSub: React.Dispatch<React.SetStateAction<AnnotSub>>;
  annSel: number[];
  sel: Annotation;
  one: number;
  put: (patch: Partial<Annotation>) => void;
  onError: (e: unknown) => void;
  saveAnnotations: (list: Annotation[]) => void;
  list: Annotation[];
  setAnnSel: (ids: number[]) => void;
}

export function AnnotateBar({
  tools,
  annSub,
  setAnnSub,
  annSel,
  sel,
  one,
  put,
  onError,
  saveAnnotations,
  list,
  setAnnSel,
}: Props) {
  return (
    <div className="annot-palette" role="toolbar" aria-label={t("Annotate")}>
      <span className="k-caption muted">{t("Annotate")}</span>
      {tools.map(([id, glyphChar, label]) => (
        <button key={id} type="button" className={`icon-btn${annSub === id ? " is-active" : ""}`} aria-pressed={annSub === id} title={label} aria-label={label} onClick={() => setAnnSub(id)}>{glyphChar}</button>
      ))}
      {annSel.length > 0 && <>
        <span className="toolbar-sep" />
        {annSel.length > 1 && <span className="k-caption muted">{tn(annSel.length, "{n} selected", "{n} selected")}</span>}
        {sel?.kind === "text" && (
          <textarea className="metric-input annot-text-input" rows={2} defaultValue={sel.text ?? ""} key={`${one}:${sel.text}`} aria-label={t("Note")} placeholder={t("Note")}
            onBlur={(e) => { const v = e.currentTarget.value; if (v !== (sel.text ?? "")) put({ text: v }); }} />
        )}
        {sel?.kind === "arrow" && <MetricField onInvalid={onError} label={t("Angle °")} value={sel.angle ?? 0} onCommit={(v) => put({ angle: v })} />}
        {(sel?.kind === "circle" || sel?.kind === "text") && <MetricField onInvalid={onError} label={sel.kind === "circle" ? t("Diameter") : t("Width")} value={sel.size || (sel.kind === "circle" ? 120 : 200)} onCommit={(v) => put({ size: Math.max(1, v) })} />}
        <button type="button" className="icon-btn" aria-label={t("Delete annotation")} title={t("Delete annotation")}
          onClick={() => { saveAnnotations(removeAnnotations(list, annSel)); setAnnSel([]); }}><CloseIcon size={14} /></button>
      </>}
    </div>
  );
}
