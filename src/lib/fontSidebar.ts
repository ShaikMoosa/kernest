/**
 * SMO-56 (Handbook 5.6.2, 5.6.6): what the Font View sidebar lists — the category
 * tree with its subcategories, and the saved filters grouped into folders. Kept apart
 * from the component so the Node test runner can load it (type-only imports).
 */
import type { GlyphFilter } from "./backend";

export interface SubcategoryNode {
  name: string;
  count: number;
}

export interface CategoryNode {
  category: string;
  count: number;
  /** Alphabetical; empty when the category has none. */
  subcategories: SubcategoryNode[];
}

/**
 * The categories the font uses, each with its subcategories: those in `order` first,
 * then any others (custom categories from glyph data, SMO-57) alphabetically.
 */
export function categoryTree(glyphs: { category: string; subcategory: string }[], order: string[]): CategoryNode[] {
  const counts = new Map<string, number>();
  const subs = new Map<string, Map<string, number>>();
  for (const g of glyphs) {
    counts.set(g.category, (counts.get(g.category) ?? 0) + 1);
    if (!g.subcategory) continue;
    const byName = subs.get(g.category) ?? new Map<string, number>();
    byName.set(g.subcategory, (byName.get(g.subcategory) ?? 0) + 1);
    subs.set(g.category, byName);
  }
  const known = new Set(order);
  const custom = [...counts.keys()].filter((c) => !known.has(c)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return [...order.filter((c) => counts.has(c)), ...custom]
    .map((category) => ({
      category,
      count: counts.get(category)!,
      subcategories: [...(subs.get(category) ?? new Map<string, number>())]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    }));
}

export interface FilterFolder {
  name: string;
  filters: GlyphFilter[];
}

/** The saved filters: those in no folder, then each folder with its filters in font order. */
export function groupFilters(filters: GlyphFilter[]): { loose: GlyphFilter[]; folders: FilterFolder[] } {
  const loose: GlyphFilter[] = [];
  const byFolder = new Map<string, GlyphFilter[]>();
  for (const f of filters) {
    const folder = f.folder?.trim();
    if (!folder) { loose.push(f); continue; }
    const list = byFolder.get(folder);
    if (list) list.push(f);
    else byFolder.set(folder, [f]);
  }
  const folders = [...byFolder]
    .map(([name, list]) => ({ name, filters: list }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { loose, folders };
}
