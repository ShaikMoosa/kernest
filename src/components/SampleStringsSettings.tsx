import { useState } from "react";
import { DEFAULT_GROUPS, loadGroups, saveGroups, type SampleGroup } from "../lib/samples";
import { AddIcon, CloseIcon } from "./Icons";
import { t } from "../lib/i18n";

/** Settings › Sample strings (Handbook 16.4): groups on the left, one string per line. */
export function SampleStringsSettings() {
  const [groups, setGroups] = useState<SampleGroup[]>(loadGroups);
  const [at, setAt] = useState(0);
  const group = groups[at] ?? groups[0];
  const update = (next: SampleGroup[]) => { setGroups(next); saveGroups(next); };
  const change = (g: Partial<SampleGroup>) => setGroups(groups.map((old) => (old === group ? { ...old, ...g } : old)));
  return (
    <>
      <div className="settings-row">
        <span className="k-caption muted">{t("One string per line. Type /glyphname for glyphs without a character, /Placeholder for the glyph being edited and \\n for a new line.")}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={() => { setAt(0); update(DEFAULT_GROUPS); }}>{t("Reset All")}</button>
      </div>
      <div className="sample-groups">
        <div className="sample-group-list">
          <ul className="settings-list">
            {groups.map((g, i) => (
              <li key={i}>
                <button type="button" className={`sample-group${g === group ? " is-selected" : ""}`} aria-pressed={g === group} onClick={() => setAt(i)}>{g.name}</button>
              </li>
            ))}
          </ul>
          <div className="settings-row">
            <button type="button" className="icon-btn" aria-label={t("Add group")} title={t("Add group")}
              onClick={() => { setAt(groups.length); update([...groups, { name: t("New group"), strings: [] }]); }}><AddIcon size={14} /></button>
            <button type="button" className="icon-btn" aria-label={t("Delete group")} title={t("Delete group")} disabled={groups.length < 2}
              onClick={() => { setAt(0); update(groups.filter((g) => g !== group)); }}><CloseIcon size={14} /></button>
          </div>
        </div>
        <div className="sample-group-edit">
          <input className="text-input" value={group.name} aria-label={t("Group name")} onChange={(e) => change({ name: e.target.value })} onBlur={() => saveGroups(groups)} />
          <textarea className="text-input sample-lines" value={group.strings.join("\n")} aria-label={t("Sample strings")} spellCheck={false} dir="auto"
            onChange={(e) => change({ strings: e.target.value.split("\n") })} onBlur={() => saveGroups(groups)} />
        </div>
      </div>
    </>
  );
}
