import { useEffect, useRef, useState } from "react";
import { backend, errorMessage, type FilterRule, type FilterRuleGroup, type GlyphFilter } from "../lib/backend";
import { CloseIcon } from "./Icons";
import { t, tn } from "../lib/i18n";
import { Segmented } from "./ui/Segmented";

interface Props {
  /** The filter being edited, or null for a new smart filter. */
  initial: GlyphFilter | null;
  /** Built beside the list, not in a dialog over it (the new layout, SMO-535). */
  beside?: boolean;
  /** Folder names already in the sidebar, offered as suggestions (SMO-56). */
  folders: string[];
  onCancel: () => void;
  onSave: (filter: GlyphFilter) => Promise<void>;
}

type RuleType = FilterRule["type"];

const RULE_LABELS: Record<RuleType, string> = {
  category: "Category",
  subcategory: "Subcategory",
  case: "Case",
  script: "Script",
  hasComponents: "Components",
  hasAnchors: "Anchors",
  hasUnicode: "Unicode",
  compatible: "Compatibility",
  interpolationWarnings: "Interpolation",
  export: "Export",
  metricsKeysOutOfSync: "Metrics keys",
  colorGlyph: "Colour",
  smartGlyph: "Smart glyph",
  nameContains: "Name contains",
  nameStarts: "Name starts with",
  nameEnds: "Name ends with",
  tagsContain: "Tag contains",
  pathCount: "Number of paths",
  componentCount: "Number of components",
  containsComponent: "Contains component",
  hasHints: "Hints",
  hasCorners: "Corner components",
  hasAnnotations: "Annotations",
  hasSpecialLayers: "Special layers",
  hasMetricsKeys: "Has metrics keys",
  hasKerningGroups: "Kerning groups",
  autoAligned: "Automatic alignment",
  colorLabel: "Colour label number",
  predicate: "Predicate",
};

const CHOICES: Partial<Record<RuleType, string[]>> = {
  category: ["Uppercase", "Lowercase", "Letter", "Number", "Punctuation", "Symbol", "Separator", "Mark", "Other"],
  subcategory: ["Ligature", "Combining", "Decimal", "Fraction", "Superscript", "Subscript", "Dash", "Quote", "Parenthesis", "Bracket", "Space", "Currency", "Math", "Arrow", "Other", ""],
  case: ["Uppercase", "Lowercase"],
  script: ["Latin", "Greek", "Cyrillic", "Arabic", "Hebrew", "Common", "Other"],
};

const BOOL_LABELS: Partial<Record<RuleType, [string, string]>> = {
  hasComponents: ["Has components", "Has no components"],
  hasAnchors: ["Has anchors", "Has no anchors"],
  hasUnicode: ["Has Unicode", "Has no Unicode"],
  compatible: ["Masters compatible", "Masters incompatible"],
  interpolationWarnings: ["Interpolation warnings", "No interpolation warnings"],
  export: ["Exported", "Not exported"],
  metricsKeysOutOfSync: ["Metrics keys out of sync", "Metrics keys in sync"],
  colorGlyph: ["Colour glyph", "Not a colour glyph"],
  smartGlyph: ["Smart glyph", "Not a smart glyph"],
  hasHints: ["Has hints", "Has no hints"],
  hasCorners: ["Has corner components", "Has no corner components"],
  hasAnnotations: ["Has annotations", "Has no annotations"],
  hasSpecialLayers: ["Has special layers", "Has no special layers"],
  hasMetricsKeys: ["Has metrics keys", "Has no metrics keys"],
  hasKerningGroups: ["In a kerning group", "In no kerning group"],
  autoAligned: ["Aligned automatically", "Not aligned automatically"],
};

const RULE_TYPES = Object.keys(RULE_LABELS) as RuleType[];

function defaultRule(type: RuleType): FilterRule {
  const choices = CHOICES[type];
  if (choices) return { type, value: choices[0] } as FilterRule;
  if (BOOL_LABELS[type]) return { type, value: true } as FilterRule;
  return { type, value: "" } as FilterRule;
}

const emptyGroup = (): FilterRuleGroup => ({ all: true, rules: [defaultRule("category")], groups: [] });

/** A saved group comes back without its empty lists (the Rust side leaves them out). */
const filled = (g: FilterRuleGroup): FilterRuleGroup => ({ ...g, rules: g.rules ?? [], groups: (g.groups ?? []).map(filled) });

/** S35 · Smart filter rule builder with a live match count, and list-filter renaming. */
export function SmartFilterDialog({ initial, beside = false, folders, onCancel, onSave }: Props) {
  const isList = initial?.kind === "list";
  const [name, setName] = useState(initial?.name ?? "");
  const [folder, setFolder] = useState(initial?.folder ?? "");
  const [group, setGroup] = useState<FilterRuleGroup>(() => (initial?.rules ? filled(initial.rules) : emptyGroup()));
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    // Beside the list, Esc elsewhere on the screen is not this panel's to take.
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && (!beside || box.current?.contains(e.target as Node))) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [beside, onCancel]);

  // Live match count, a moment after the rules stop changing.
  useEffect(() => {
    if (isList) return;
    const id = setTimeout(() => {
      backend
        .evaluateFilter({ name: name.trim() || "Preview", kind: "smart", rules: group })
        .then((names) => { setCount(names.length); setError(null); })
        .catch((e) => { setCount(null); setError(errorMessage(e)); });
    }, 250);
    return () => clearTimeout(id);
  }, [group, name, isList]);

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!name.trim()) return setError(t("Every filter needs a name."));
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        kind: isList ? "list" : "smart",
        ...(isList ? { glyphs: initial?.glyphs ?? [] } : { rules: group }),
        ...(folder.trim() ? { folder: folder.trim() } : {}),
      });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const nameField = (
    <label className="field">
      <span className="k-label">{t("Filter name")}</span>
      <input ref={ref} className="text-input" value={name} onChange={(e) => { setName(e.target.value); setError(null); }} />
    </label>
  );
  const folderField = (
    <label className="field">
      <span className="k-label">{t("Folder")}</span>
      <input className="text-input" value={folder} list="filter-folders" placeholder={t("No folder")} onChange={(e) => setFolder(e.target.value)} />
      <datalist id="filter-folders">{folders.map((f) => <option key={f} value={f}>{f}</option>)}</datalist>
    </label>
  );
  const body = (
    <>
      {isList
        ? <p className="k-body muted">{tn(initial?.glyphs?.length ?? 0, "{n} glyph in this list", "{n} glyphs in this list")}</p>
        : <GroupEditor group={group} onChange={setGroup} depth={0} beside={beside} />}
      {error && <p className="notice notice-danger k-label">{error}</p>}
    </>
  );
  const title = isList ? t("List Filter") : initial ? t("Edit Filter") : t("New Filter");

  if (beside) {
    return (
      <dialog open className="filter-beside" aria-labelledby="smart-filter-title">
        <form ref={box} onSubmit={submit}>
          <header className="filter-beside-head">
            <h2 id="smart-filter-title" className="k-body-strong">{title}</h2>
            <output className="k-caption muted">{!isList && count !== null ? tn(count, "{n} glyph matches", "{n} glyphs match") : ""}</output>
          </header>
          {body}
          <div className="filter-beside-names">{nameField}{folderField}</div>
          <footer>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>{t("Cancel")}</button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>{t("Save filter")}</button>
          </footer>
        </form>
      </dialog>
    );
  }

  return (
    <div className="scrim" role="presentation">
      <form className="dialog smart-filter-dialog" role="dialog" aria-modal="true" aria-labelledby="smart-filter-title" onSubmit={submit}>
        <header className="dialog-header">
          <h2 id="smart-filter-title" className="k-subtitle">{isList ? t("List Filter") : initial ? t("Edit Filter") : t("New Filter")}</h2>
          <button type="button" className="icon-btn" aria-label={t("Close")} onClick={onCancel}><CloseIcon /></button>
        </header>
        <div className="dialog-body">
          {nameField}
          {folderField}
          {body}
        </div>
        <footer className="dialog-footer">
          {!isList && count !== null && <span className="k-caption muted">{tn(count, "Matches {n} glyph", "Matches {n} glyphs")}</span>}
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>{t("Save")}</button>
        </footer>
      </form>
    </div>
  );
}

function GroupEditor({ group, onChange, onRemove, depth, beside }: { group: FilterRuleGroup; onChange: (g: FilterRuleGroup) => void; onRemove?: () => void; depth: number; beside: boolean }) {
  const patchRule = (i: number, r: FilterRule) => onChange({ ...group, rules: group.rules.map((old, j) => (j === i ? r : old)) });
  const match = group.none ? "none" : group.all ? "all" : "any";
  const setMatch = (m: string) => onChange({ ...group, all: m !== "any", none: m === "none" || undefined });
  return (
    <div className="filter-group">
      <div className="row">
        {beside ? (
          <>
            <span className="k-caption muted">{t("Match")}</span>
            <Segmented label={t("Match")} value={match} onChange={setMatch}
              options={[{ value: "all", label: t("All rules") }, { value: "any", label: t("Any rule") }, { value: "none", label: t("None") }]} />
          </>
        ) : (
          <select className="select" value={match} aria-label={t("Match")} onChange={(e) => setMatch(e.target.value)}>
            <option value="all">{t("All of the following")}</option>
            <option value="any">{t("Any of the following")}</option>
            <option value="none">{t("None of the following")}</option>
          </select>
        )}
        <span className="spacer" />
        {onRemove && <button type="button" className="btn btn-secondary btn-sm" onClick={onRemove}>{t("Remove Group")}</button>}
      </div>
      {group.rules.map((r, i) => (
        <RuleRow key={i} beside={beside} rule={r} onChange={(next) => patchRule(i, next)} onRemove={() => onChange({ ...group, rules: group.rules.filter((_, j) => j !== i) })} />
      ))}
      {group.groups.map((sub, i) => (
        <GroupEditor
          key={i}
          group={sub}
          depth={depth + 1}
          beside={beside}
          onChange={(next) => onChange({ ...group, groups: group.groups.map((old, j) => (j === i ? next : old)) })}
          onRemove={() => onChange({ ...group, groups: group.groups.filter((_, j) => j !== i) })}
        />
      ))}
      <div className="row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange({ ...group, rules: [...group.rules, defaultRule("category")] })}>{beside ? t("+ Rule") : t("Add Rule")}</button>
        {depth < 3 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange({ ...group, groups: [...group.groups, emptyGroup()] })}>{beside ? t("+ Group of rules") : t("Add Group")}</button>
        )}
      </div>
    </div>
  );
}

/** The three name rules read as one field with a choice of how to compare. */
const NAME_TESTS: [RuleType, string][] = [["nameContains", "contains"], ["nameStarts", "starts with"], ["nameEnds", "ends with"]];

function RuleRow({ rule, onChange, onRemove, beside }: { rule: FilterRule; onChange: (r: FilterRule) => void; onRemove: () => void; beside: boolean }) {
  const isName = beside && NAME_TESTS.some(([type]) => type === rule.type);
  const types = beside ? RULE_TYPES.filter((rt) => rt !== "nameStarts" && rt !== "nameEnds") : RULE_TYPES;
  const label = (rt: RuleType) => (beside && rt === "nameContains" ? t("Name") : beside && rt === "tagsContain" ? t("Tag") : t(RULE_LABELS[rt]));
  const choices = CHOICES[rule.type];
  const bools = BOOL_LABELS[rule.type];
  return (
    <div className="filter-rule-row">
      <select className="select" value={isName ? "nameContains" : rule.type} aria-label={t("Rule")} onChange={(e) => onChange(defaultRule(e.target.value as RuleType))}>
        {types.map((rt) => <option key={rt} value={rt}>{label(rt)}</option>)}
      </select>
      {beside && (isName ? (
        <select className="select" value={rule.type} aria-label={t("Comparison")} onChange={(e) => onChange({ type: e.target.value, value: rule.value } as FilterRule)}>
          {NAME_TESTS.map(([type, text]) => <option key={type} value={type}>{t(text)}</option>)}
        </select>
      ) : <span className="k-caption muted filter-rule-test">{rule.type === "tagsContain" || rule.type === "containsComponent" ? t("contains") : t("is")}</span>)}
      {choices ? (
        <select className="select" value={rule.value as string} aria-label={t("Value")} onChange={(e) => onChange({ ...rule, value: e.target.value } as FilterRule)}>
          {choices.map((v) => <option key={v} value={v}>{v === "" ? t("None") : t(v)}</option>)}
        </select>
      ) : bools ? (
        <select className="select" value={String(rule.value)} aria-label={t("Value")} onChange={(e) => onChange({ ...rule, value: e.target.value === "true" } as FilterRule)}>
          <option value="true">{t(bools[0])}</option>
          <option value="false">{t(bools[1])}</option>
        </select>
      ) : (
        <input className="text-input" value={rule.value as string} aria-label={t("Value")} placeholder={rule.type === "predicate" ? "name == \"A\"" : rule.type === "colorLabel" ? "0–11" : undefined} onChange={(e) => onChange({ ...rule, value: e.target.value } as FilterRule)} />
      )}
      <button type="button" className="icon-btn" aria-label={t("Remove rule")} onClick={onRemove}><CloseIcon /></button>
    </div>
  );
}