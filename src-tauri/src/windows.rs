//! The separate preview window (SMO-36): Window › Preview Window opens a second
//! window that mirrors the main window's current tab, for example on another
//! display. The main window sends it the text to draw as events.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

use crate::docs::{is_font_window, Documents};

pub const PREVIEW_LABEL: &str = "preview";
pub const TEXT_PREVIEW_LABEL: &str = "text-preview";

/// Opens the preview window, or brings it forward when it is already open.
/// Async on purpose: building a window from a synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn open_preview_window(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(PREVIEW_LABEL) {
        let _ = w.unminimize();
        w.show().map_err(|e| e.to_string())?;
        w.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    WebviewWindowBuilder::new(
        &app,
        PREVIEW_LABEL,
        WebviewUrl::App("index.html?window=preview".into()),
    )
    .title("Kernest Preview")
    .inner_size(960.0, 280.0)
    .min_inner_size(360.0, 140.0)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Window › Text Preview (SMO-485): long passages set in the font.
#[tauri::command]
pub async fn open_text_preview_window(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(TEXT_PREVIEW_LABEL) {
        let _ = w.unminimize();
        w.show().map_err(|e| e.to_string())?;
        return w.set_focus().map_err(|e| e.to_string());
    }
    WebviewWindowBuilder::new(
        &app,
        TEXT_PREVIEW_LABEL,
        WebviewUrl::App("index.html?window=text".into()),
    )
    .title("Kernest Text Preview")
    .inner_size(760.0, 620.0)
    .min_inner_size(420.0, 260.0)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// One window per glyph (SMO-511): the preview, held on that glyph while you
/// work on others. The label spells the name in hex, as labels allow few characters.
#[tauri::command]
pub async fn open_glyph_window(app: AppHandle, glyph: String) -> Result<(), String> {
    let hex: String = glyph.bytes().map(|b| format!("{b:02x}")).collect();
    let label = format!("glyph-{hex}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        w.show().map_err(|e| e.to_string())?;
        return w.set_focus().map_err(|e| e.to_string());
    }
    // Glyph names are ASCII letters, digits, dots, hyphens and underscores.
    let query: String = glyph
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    WebviewWindowBuilder::new(
        &app,
        label,
        WebviewUrl::App(format!("index.html?window=preview&glyph={query}").into()),
    )
    .title(format!("Kernest · {glyph}"))
    .inner_size(420.0, 480.0)
    .min_inner_size(240.0, 240.0)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Closing the last font window closes the preview windows too, so Kernest quits.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        WindowEvent::Focused(true) if is_font_window(window.label()) => {
            crate::docs::focused(app, window.label());
        }
        WindowEvent::Destroyed if is_font_window(window.label()) => {
            let open: Vec<(String, _)> = app.webview_windows().into_iter().collect();
            let fonts: Vec<String> = open
                .iter()
                .map(|(label, _)| label.clone())
                .filter(|l| is_font_window(l) && l != window.label())
                .collect();
            // The previews move on to the window that takes over.
            if let Some(next) = app.state::<Documents>().remove(window.label(), &fonts) {
                crate::docs::activated(app, &next, true);
            }
            if fonts.is_empty() {
                for (label, w) in open {
                    if label == PREVIEW_LABEL
                        || label == TEXT_PREVIEW_LABEL
                        || label.starts_with("glyph-")
                    {
                        let _ = w.close();
                    }
                }
            }
        }
        _ => {}
    }
}
