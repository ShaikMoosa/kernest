// Simple mode (SMO-515): expert controls stay out of the way until they're asked for,
// or until the font already uses them.
// New layout (SMO-532): the redesigned screens, on unless switched off (docs/redesign-plan.md).

import { useSyncExternalStore } from "react";

const KEY = "kernest.simpleMode";
const LAYOUT_KEY = "kernest.newLayout";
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

export function newLayout(): boolean {
  try { return localStorage.getItem(LAYOUT_KEY) !== "0"; } catch { return true; }
}

export function setNewLayout(on: boolean): void {
  try { localStorage.setItem(LAYOUT_KEY, on ? "1" : "0"); } catch { /* a preference only */ }
  listeners.forEach((l) => l());
}

export function useNewLayout(): boolean {
  return useSyncExternalStore(subscribe, newLayout);
}
