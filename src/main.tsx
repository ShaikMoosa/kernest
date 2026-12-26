import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { PreviewWindow } from "./PreviewWindow";
import { TextPreviewWindow } from "./TextPreviewWindow";
import { isPreviewWindow, isTextPreviewWindow } from "./lib/previewEvents";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/ui.css";
import { applyTheme, loadTheme } from "./lib/theme";
import { applyLanguage, loadLanguage } from "./lib/i18n";
import { applyUiScale, loadUiScale } from "./lib/uiScale";
import { installPointerDrag } from "./lib/pointerDrag";

installPointerDrag();
// Before the first paint, so a dark window doesn't flash light.
applyTheme(loadTheme());
applyLanguage(loadLanguage());
applyUiScale(loadUiScale());

const search = window.location.search;
const Root = isTextPreviewWindow(search) ? TextPreviewWindow : isPreviewWindow(search) ? PreviewWindow : App;

// The same page serves the separate preview window (SMO-36), opened with ?window=preview.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
