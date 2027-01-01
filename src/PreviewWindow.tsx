import { useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PreviewScreen } from "./components/PreviewScreen";
import { t } from "./lib/i18n";
import { PREVIEW_EVENTS, type PreviewSource } from "./lib/previewEvents";

/**
 * SMO-36 · The separate preview window (Window › Preview Window). It mirrors the
 * main window's current tab: the text of a text tab, or the preview text of a
 * glyph tab. Other tabs, and a closed font, leave it empty.
 */
export function PreviewWindow() {
  const [src, setSrc] = useState<PreviewSource | null>(null);
  const [pinned, setPinned] = useState(false);
  // A glyph window (SMO-511) stays on its glyph; only the font behind it moves on.
  const glyph = new URLSearchParams(window.location.search).get("glyph");

  useEffect(() => {
    let off: (() => void) | undefined;
    let live = true;
    listen<PreviewSource | null>(PREVIEW_EVENTS.source, (e) => setSrc((old) => e.payload ?? old)).then((u) => {
      if (live) { off = u; emit(PREVIEW_EVENTS.ready); } else u();
    });
    return () => { live = false; off?.(); };
  }, [glyph]);

  useEffect(() => { document.title = glyph ?? (src?.title ? `${t("Preview")} · ${src.title}` : t("Preview")); }, [src, glyph]);

  const togglePin = () => {
    const next = !pinned;
    getCurrentWindow().setAlwaysOnTop(next).then(() => setPinned(next), () => {});
  };

  const pin = (
    <button type="button" className={`btn btn-secondary btn-sm${pinned ? " is-on" : ""}`} aria-pressed={pinned} onClick={togglePin}
      title={t("Keep this window in front of the main window")}>{t("Keep on Top")}</button>
  );
  return (
    <div className="preview-window">
      <PreviewScreen source={src} masterId={src?.masterId ?? ""} version={src?.version ?? 0} glyph={glyph} startText={glyph ? `/${glyph} ` : undefined}
        onOpenGlyph={(name) => emit(PREVIEW_EVENTS.openGlyph, name)} extra={pin} />
    </div>
  );
}
