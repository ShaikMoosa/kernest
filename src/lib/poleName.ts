import { language, t } from "./i18n";

/** A smart pole layer's name, `Pole Height 100` from the engine, in the interface language. */
export function poleName(label: string): string {
  const values = label.replace(/^Pole /, "");
  return t("Pole {values}", { values: language() === "ar" ? `\u2068${values}\u2069` : values });
}
