// Simple mode (SMO-515): expert controls stay out of the way until they're asked for,
// or until the font already uses them.

import { useSyncExternalStore } from "react";

const KEY = "kernest.simpleMode";
const listeners = new Set<() => void>();

export function simpleMode(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function setSimpleMode(on: boolean): void {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* a preference only */ }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useSimpleMode(): boolean {
  return useSyncExternalStore(subscribe, simpleMode);
}
