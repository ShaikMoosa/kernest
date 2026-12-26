/** A menu command as the menu search sees it. */
export interface Searchable {
  /** The menus it is in, such as "File › Export". */
  path: string;
  label: string;
  /** Names it had before, so a renamed command is still found by them. */
  oldNames?: string[];
}

/** The commands that contain every word of the query. */
export function matching<T extends Searchable>(entries: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    const text = [e.path, e.label, ...(e.oldNames ?? [])].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
