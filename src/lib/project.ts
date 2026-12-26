// SMO-67 · Glyphs projects (.glyphsproject): the Project window's calls to the app.

import { invoke } from "@tauri-apps/api/core";
import { isTauri, type ExportReport, type Instance, type VariableFontSetting } from "./backend";

export interface ProjectAxis {
  tag: string;
  name: string;
  min: number;
  default: number;
  max: number;
}

export interface ProjectView {
  /** Where the project is saved; unset until it is. */
  path?: string;
  /** The linked font. */
  source: string;
  exportFolder?: string;
  familyName: string;
  axes: ProjectAxis[];
  instances: Instance[];
  variableFonts: VariableFontSetting[];
  dirty: boolean;
  notes: string[];
}

export interface ProjectFormats {
  ttf: boolean;
  otf: boolean;
  woff2: boolean;
  variable: boolean;
}

const call = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> =>
  isTauri ? invoke<T>(cmd, args) : Promise.reject(new Error("Projects need the desktop app."));

export const project = {
  create: (source: string) => call<ProjectView>("project_new", { source }),
  open: (path: string) => call<ProjectView>("project_open", { path }),
  setSource: (source: string) => call<ProjectView>("project_set_source", { source }),
  revert: () => call<ProjectView>("project_revert"),
  setInstances: (instances: Instance[]) => call<ProjectView>("project_set_instances", { instances }),
  setVariableFonts: (fonts: VariableFontSetting[]) => call<ProjectView>("project_set_variable_fonts", { fonts }),
  setExportFolder: (folder: string | null) => call<ProjectView>("project_set_export_folder", { folder }),
  save: (path?: string) => call<ProjectView>("project_save", { path: path ?? null }),
  close: () => call<void>("project_close"),
  export: (f: ProjectFormats) => call<ExportReport>("project_export", { ...f }),
};

/** A path is a Glyphs project file. */
export function isProjectPath(path: string): boolean {
  return /\.glyphsproject$/i.test(path.trim());
}
