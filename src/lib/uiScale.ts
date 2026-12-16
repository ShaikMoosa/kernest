// Interface size (SMO-518): the whole window is zoomed by the webview, so pointer
// positions on the canvases stay exact.

import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isTauri } from "./backend";

const KEY = "kernest.uiScale";
export const UI_SCALES = [90, 100, 110, 125, 150];

export function loadUiScale(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return UI_SCALES.includes(n) ? n : 100;
  } catch {
    return 100;
  }
}

export function applyUiScale(percent: number): void {
  try { localStorage.setItem(KEY, String(percent)); } catch { /* a preference only */ }
  if (isTauri) getCurrentWebview().setZoom(percent / 100).catch(() => {});
}
