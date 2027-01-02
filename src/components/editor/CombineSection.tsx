import { type LayerView } from "../../lib/backend";
import { type EditPath } from "../../lib/outline";
import { t } from "../../lib/i18n";
import { BOOLEAN_BUTTONS, EditCommand } from "../editor/shared";

interface Props {
  layer: LayerView;
  paths: EditPath[];
  runCommand: (name: EditCommand) => Promise<void>;
  /** The effect view's three plain buttons, as drawn. */
  plain?: boolean;
}

export function CombineSection({ layer, paths, runCommand, plain }: Props) {
  return (
    <section className="inspector-section" aria-label={t("Combine")}>
      <h3 className="inspector-title">{t("Combine")}</h3>
      <div className={`inspector-combine${plain ? " is-plain" : ""}`}>
        {BOOLEAN_BUTTONS.map(([op, label, icon]) => (
          <button key={op} type="button" className="btn btn-secondary combine-btn" title={t(label)}
            disabled={!!layer.glyphLocked || paths.filter((p) => p.closed && !p.locked).length < (op === "union" ? 1 : 2)}
            onClick={() => runCommand(op)}>
            {!plain && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{icon}</svg>}
            <span>{op === "union" ? (plain ? t("Join") : t("Join shapes")) : op === "subtract" ? t("Cut out") : t("Overlap")}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
