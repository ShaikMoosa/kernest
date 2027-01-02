// "Make a variable font": one choice, shown on the Styles page and on Export.
import { useSyncExternalStore } from "react";

const KEY = "kernest.exportVariable";
const listeners = new Set<() => void>();

function read() {
  try {
    return localStorage.getItem(KEY) !== "false";
  } catch {
    return true;
  }
}

function set(on: boolean) {
  try {
    localStorage.setItem(KEY, String(on));
  } catch {
    // A convenience only.
  }
  listeners.forEach((l) => l());
}

export function useVariableChoice(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, read);
  return [on, set];
}
