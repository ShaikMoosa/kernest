// SMO-67 · List edits in the Project window (no app calls, so Node tests can load it).

import type { CustomParameter, Instance } from "./backend";

/** The part of an axis a new instance needs. */
export interface AxisDefault {
  tag: string;
  default: number;
}

/** A copy of an instance under a name not yet used in the list. */
export function duplicateInstance(list: Instance[], i: Instance): Instance {
  const names = new Set(list.map((x) => `${x.familyName ?? ""}\u0000${x.name}`));
  let n = 2;
  const base = i.name.replace(/ \d+$/, "");
  while (names.has(`${i.familyName ?? ""}\u0000${base} ${n}`)) n++;
  return { ...structuredClone(i), name: `${base} ${n}` };
}

/** A new instance at the default location, named so it doesn't clash. */
export function newInstance(list: Instance[], axes: AxisDefault[]): Instance {
  const location: Record<string, number> = {};
  for (const a of axes) location[a.tag] = a.default;
  const names = new Set(list.filter((x) => !x.familyName).map((x) => x.name));
  let name = "Regular";
  for (let n = 2; names.has(name); n++) name = `Regular ${n}`;
  return { name, location };
}

/** The list with one item moved by `by` places (clamped). */
/** The instance's "Export Folder" custom parameter. */
export function exportFolderOf(parameters: CustomParameter[] | undefined): string {
  return parameters?.find((p) => p.name === "Export Folder" && !p.disabled)?.value ?? "";
}

/** The custom parameters with "Export Folder" set to `folder`; empty removes it. */
export function withExportFolder(parameters: CustomParameter[] | undefined, folder: string): CustomParameter[] {
  const rest = (parameters ?? []).filter((p) => p.name !== "Export Folder");
  return folder.trim() ? [...rest, { name: "Export Folder", value: folder }] : rest;
}

export function moveItem<T>(list: T[], index: number, by: number): T[] {
  const to = Math.max(0, Math.min(list.length - 1, index + by));
  if (to === index) return list;
  const out = list.slice();
  const [item] = out.splice(index, 1);
  out.splice(to, 0, item);
  return out;
}
