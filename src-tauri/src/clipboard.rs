//! The Windows clipboard formats a web view can't reach: outlines go out as SVG text
//! and PDF together, and PDF outlines (Illustrator's default) can be pasted. Text is
//! read here too: a web view asks the designer's permission before it reads it.

/// The registered format Illustrator, Affinity and Acrobat use for PDF.
#[cfg(windows)]
const PDF_FORMAT: &str = "Portable Document Format";

#[cfg(windows)]
mod win {
    use std::ptr;

    use windows_sys::Win32::Foundation::{GlobalFree, HWND};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, RegisterClipboardFormatW,
        SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE,
    };

    const CF_UNICODETEXT: u32 = 13;

    /// The clipboard, open for as long as this lives.
    struct Open;

    impl Open {
        fn new(owner: HWND) -> Result<Self, String> {
            // Another program may hold it for a moment.
            for _ in 0..20 {
                if unsafe { OpenClipboard(owner) } != 0 {
                    return Ok(Open);
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
            Err("another program is using the clipboard.".into())
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }

    fn pdf_format() -> u32 {
        let name: Vec<u16> = super::PDF_FORMAT.encode_utf16().chain([0]).collect();
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    fn put(format: u32, bytes: &[u8]) -> Result<(), String> {
        let failed = || "the clipboard couldn't be written.".to_string();
        unsafe {
            let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len());
            if memory.is_null() {
                return Err(failed());
            }
            let to = GlobalLock(memory);
            if to.is_null() {
                GlobalFree(memory);
                return Err(failed());
            }
            ptr::copy_nonoverlapping(bytes.as_ptr(), to.cast::<u8>(), bytes.len());
            GlobalUnlock(memory);
            // The clipboard owns the memory once it takes it.
            if SetClipboardData(format, memory).is_null() {
                GlobalFree(memory);
                return Err(failed());
            }
        }
        Ok(())
    }

    /// Replaces the clipboard with `text` and `pdf`.
    pub fn write(owner: HWND, text: &str, pdf: &[u8]) -> Result<(), String> {
        let wide: Vec<u8> = text
            .encode_utf16()
            .chain([0])
            .flat_map(u16::to_le_bytes)
            .collect();
        let _open = Open::new(owner)?;
        if unsafe { EmptyClipboard() } == 0 {
            return Err("the clipboard couldn't be written.".into());
        }
        put(CF_UNICODETEXT, &wide)?;
        put(pdf_format(), pdf)
    }

    /// The PDF on the clipboard, if there is one.
    pub fn read_pdf(owner: HWND) -> Option<Vec<u8>> {
        read(owner, pdf_format())
    }

    /// The text on the clipboard, if there is any.
    pub fn read_text(owner: HWND) -> Option<String> {
        let bytes = read(owner, CF_UNICODETEXT)?;
        let wide: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| u16::from_le_bytes([b[0], b[1]]))
            .take_while(|&c| c != 0)
            .collect();
        Some(String::from_utf16_lossy(&wide))
    }

    fn read(owner: HWND, format: u32) -> Option<Vec<u8>> {
        let _open = Open::new(owner).ok()?;
        unsafe {
            let memory = GetClipboardData(format);
            if memory.is_null() {
                return None;
            }
            let from = GlobalLock(memory);
            if from.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(from.cast::<u8>(), GlobalSize(memory)).to_vec();
            GlobalUnlock(memory);
            Some(bytes)
        }
    }
}

#[cfg(windows)]
pub fn write(window: &tauri::Window, text: &str, pdf: &[u8]) -> Result<(), String> {
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    win::write(owner.0 as _, text, pdf)
}

#[cfg(windows)]
pub fn read_pdf(window: &tauri::Window) -> Option<Vec<u8>> {
    win::read_pdf(window.hwnd().ok()?.0 as _)
}

#[cfg(windows)]
pub fn read_text(window: &tauri::Window) -> Option<String> {
    win::read_text(window.hwnd().ok()?.0 as _)
}

#[cfg(not(windows))]
pub fn write(_: &tauri::Window, _: &str, _: &[u8]) -> Result<(), String> {
    Err("copying outlines is only available on Windows.".into())
}

#[cfg(not(windows))]
pub fn read_pdf(_: &tauri::Window) -> Option<Vec<u8>> {
    None
}

#[cfg(not(windows))]
pub fn read_text(_: &tauri::Window) -> Option<String> {
    None
}
