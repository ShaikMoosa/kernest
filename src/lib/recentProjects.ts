// The projects you have had open, for the Files page (SMO-542).

export interface RecentProject {
  path: string;
  styles: number;
}

const KEY = "kernest.recentProjects";
const same = (path: string) => path.replace(/\//g, "\\").toLowerCase();

export function loadProjects(): RecentProject[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p) => typeof p?.path === "string") : [];
  } catch {
    return [];
  }
}

/** The list with this project first, at most eight long. */
export function withProject(list: RecentProject[], project: RecentProject): RecentProject[] {
  return [project, ...list.filter((p) => same(p.path) !== same(project.path))].slice(0, 8);
}

export function rememberProject(project: RecentProject): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(withProject(loadProjects(), project)));
  } catch {
    // The list is a convenience only.
  }
}

export function forgetProject(path: string): RecentProject[] {
  const next = loadProjects().filter((p) => same(p.path) !== same(path));
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // The list is a convenience only.
  }
  return next;
}
