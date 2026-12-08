//! Tray icon drawn at runtime: a thin monochrome W that follows the taskbar theme.

use std::ffi::c_void;
use std::ptr::null_mut;

use tauri::image::Image;
use tauri::AppHandle;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, COLORREF, WAIT_OBJECT_0};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject, GdiFlush,
    SelectObject, SetBkMode, SetTextColor, TextOutW, ANTIALIASED_QUALITY, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DEFAULT_PITCH, DIB_RGB_COLORS,
    FW_NORMAL, HGDIOBJ, OUT_TT_PRECIS, TRANSPARENT,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegNotifyChangeKeyValue, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_NOTIFY,
    REG_NOTIFY_CHANGE_LAST_SET,
};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject, INFINITE};
use windows::Win32::UI::HiDpi::{GetDpiForSystem, GetSystemMetricsForDpi};
use windows::Win32::UI::WindowsAndMessaging::SM_CXSMICON;
use winreg::enums::HKEY_CURRENT_USER as WINREG_HKCU;
use winreg::RegKey;

const PERSONALIZE_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
const FALLBACK_SIZE: u32 = 16;

/// True when the taskbar uses the light theme, so the glyph must be dark.
pub fn taskbar_is_light() -> bool {
    RegKey::predef(WINREG_HKCU)
        .open_subkey(PERSONALIZE_KEY)
        .and_then(|key| key.get_value::<u32, _>("SystemUsesLightTheme"))
        .is_ok_and(|value| value == 1)
}

/// Small-icon size in pixels for the current system DPI (16 at 100%, 24 at 150%).
pub fn tray_icon_size() -> u32 {
    // SAFETY: both calls only read system metrics.
    let size = unsafe { GetSystemMetricsForDpi(SM_CXSMICON, GetDpiForSystem()) };
    u32::try_from(size)
        .ok()
        .filter(|&size| size != 0)
        .unwrap_or(FALLBACK_SIZE)
}

/// Renders `letter` in Segoe UI Regular with the font height equal to the icon size, like the
/// system tray glyphs: anti-aliased coverage (0-255), size*size, centred on its ink.
pub fn render_letter(letter: char, size: u32) -> Vec<u8> {
    let size = size as i32;
    // Draw on a canvas twice the icon size so no stroke is clipped, then crop to the ink.
    let canvas = size * 2;
    let pixels = draw_on_canvas(letter, size, canvas);
    // White on black: every colour channel is the coverage; BGRA, so take blue.
    let coverage_at = |x: i32, y: i32| pixels[((y * canvas + x) * 4) as usize];
    let ink: Vec<(i32, i32)> = (0..canvas)
        .flat_map(|y| (0..canvas).map(move |x| (x, y)))
        .filter(|&(x, y)| coverage_at(x, y) > 0)
        .collect();
    let mut out = vec![0u8; (size * size) as usize];
    let (Some(left), Some(right)) = (ink.iter().map(|p| p.0).min(), ink.iter().map(|p| p.0).max())
    else {
        return out;
    };
    let top = ink.iter().map(|p| p.1).min().unwrap_or(0);
    let bottom = ink.iter().map(|p| p.1).max().unwrap_or(0);
    let dx = (size - (right - left + 1)) / 2 - left;
    let dy = (size - (bottom - top + 1)) / 2 - top;
    for &(x, y) in &ink {
        let (tx, ty) = (x + dx, y + dy);
        if (0..size).contains(&tx) && (0..size).contains(&ty) {
            out[(ty * size + tx) as usize] = coverage_at(x, y);
        }
    }
    out
}

/// White text on a black canvas x canvas BGRA bitmap; returns its pixels.
fn draw_on_canvas(letter: char, size: i32, canvas: i32) -> Vec<u8> {
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: canvas,
            biHeight: -canvas,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut c_void = null_mut();
    let mut text = [0u16; 2];
    let text = letter.encode_utf16(&mut text);
    let face: Vec<u16> = "Segoe UI\0".encode_utf16().collect();
    // SAFETY: GDI objects are created, selected, used and released in this block only; `bits`
    // points at canvas*canvas*4 bytes owned by the DIB section until it is deleted.
    unsafe {
        let Ok(bitmap) = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
            return vec![0; (canvas * canvas * 4) as usize];
        };
        let dc = CreateCompatibleDC(None);
        let font = CreateFontW(
            -size,
            0,
            0,
            0,
            FW_NORMAL.0 as i32,
            0,
            0,
            0,
            DEFAULT_CHARSET,
            OUT_TT_PRECIS,
            CLIP_DEFAULT_PRECIS,
            ANTIALIASED_QUALITY,
            DEFAULT_PITCH.0 as u32,
            PCWSTR(face.as_ptr()),
        );
        let old_bitmap = SelectObject(dc, HGDIOBJ(bitmap.0));
        let old_font = SelectObject(dc, HGDIOBJ(font.0));
        SetBkMode(dc, TRANSPARENT);
        SetTextColor(dc, COLORREF(0x00FF_FFFF));
        let _ = TextOutW(dc, size / 2, size / 4, text);
        let _ = GdiFlush();
        let pixels =
            std::slice::from_raw_parts(bits.cast::<u8>(), (canvas * canvas * 4) as usize).to_vec();
        SelectObject(dc, old_font);
        SelectObject(dc, old_bitmap);
        let _ = DeleteObject(HGDIOBJ(font.0));
        let _ = DeleteObject(HGDIOBJ(bitmap.0));
        let _ = DeleteDC(dc);
        pixels
    }
}

/// RGBA pixels of the W: black on a light taskbar, white on a dark one; alpha is the coverage.
pub fn tray_icon_rgba(is_light_taskbar: bool, size: u32) -> Vec<u8> {
    let shade: u8 = if is_light_taskbar { 0 } else { 255 };
    render_letter('W', size)
        .into_iter()
        .flat_map(|alpha| [shade, shade, shade, alpha])
        .collect()
}

/// The tray icon for the current taskbar theme and DPI.
pub fn current_tray_icon() -> Image<'static> {
    let size = tray_icon_size();
    Image::new_owned(tray_icon_rgba(taskbar_is_light(), size), size, size)
}

/// Redraws the tray icon, e.g. after the Windows theme changed.
pub fn refresh(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(crate::tray::TRAY_ID) {
        let _ = tray.set_icon(Some(current_tray_icon()));
    }
}

/// Starts a thread that redraws the tray icon whenever the Personalize key changes, the
/// equivalent of WM_SETTINGCHANGE for SystemUsesLightTheme. Ends quietly if the key cannot be watched.
pub fn watch_taskbar_theme(app: AppHandle) {
    std::thread::spawn(move || {
        let key_path: Vec<u16> = PERSONALIZE_KEY.encode_utf16().chain([0]).collect();
        let mut key = HKEY::default();
        // SAFETY: `key_path` is NUL-terminated and outlives the call; `key` is closed below.
        let opened = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(key_path.as_ptr()),
                None,
                KEY_NOTIFY,
                &mut key,
            )
        };
        if opened.is_err() {
            return;
        }
        // SAFETY: a fresh auto-reset event, closed before the thread ends.
        if let Ok(event) = unsafe { CreateEventW(None, false, false, PCWSTR::null()) } {
            loop {
                // SAFETY: `key` and `event` stay valid for the whole loop.
                let registered = unsafe {
                    RegNotifyChangeKeyValue(
                        key,
                        false,
                        REG_NOTIFY_CHANGE_LAST_SET,
                        Some(event),
                        true,
                    )
                };
                if registered.is_err()
                    || unsafe { WaitForSingleObject(event, INFINITE) } != WAIT_OBJECT_0
                {
                    break;
                }
                let handle = app.clone();
                if app.run_on_main_thread(move || refresh(&handle)).is_err() {
                    break;
                }
            }
            // SAFETY: the event is owned by this thread.
            let _ = unsafe { CloseHandle(event) };
        }
        // SAFETY: `key` was opened above.
        let _ = unsafe { RegCloseKey(key) };
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ink_bounds(coverage: &[u8], size: usize) -> (usize, usize, usize, usize) {
        let ink: Vec<(usize, usize)> = (0..size)
            .flat_map(|y| (0..size).map(move |x| (x, y)))
            .filter(|&(x, y)| coverage[y * size + x] > 0)
            .collect();
        let xs = ink.iter().map(|p| p.0);
        let ys = ink.iter().map(|p| p.1);
        (
            xs.clone().min().unwrap(),
            xs.max().unwrap(),
            ys.clone().min().unwrap(),
            ys.max().unwrap(),
        )
    }

    #[test]
    fn letter_w_is_drawn_and_centred() {
        for size in [16usize, 20, 24, 32] {
            let coverage = render_letter('W', size as u32);
            let (left, right, top, bottom) = ink_bounds(&coverage, size);
            let margins = [left, size - 1 - right, top, size - 1 - bottom];
            assert!(margins[0].abs_diff(margins[1]) <= 1, "@{size}: {margins:?}");
            assert!(margins[2].abs_diff(margins[3]) <= 1, "@{size}: {margins:?}");
            let height = (bottom - top + 1) as f32 / size as f32;
            assert!((0.5..=0.8).contains(&height), "@{size} height {height}");
        }
    }

    /// Writes 8x previews of the icon on dark and light taskbars to target/tray-preview.bmp.
    #[test]
    #[ignore = "writes a preview file for a visual check"]
    fn write_previews() {
        let scale = 8usize;
        let sizes = [16usize, 24];
        let cell = 24 * scale;
        let (width, height) = (cell * sizes.len() * 2, cell);
        let mut rgb = vec![0u8; width * height * 3];
        for (b, (background, is_light)) in [(0x20u8, false), (0xF3u8, true)].into_iter().enumerate()
        {
            let shade = if is_light { 0u32 } else { 255 };
            for (s, &size) in sizes.iter().enumerate() {
                let coverage = render_letter('W', size as u32);
                let origin = (b * sizes.len() + s) * cell;
                let inset = (cell - size * scale) / 2;
                for y in 0..cell {
                    for x in 0..cell {
                        let value = match (x.checked_sub(inset), y.checked_sub(inset)) {
                            (Some(px), Some(py)) if px < size * scale && py < size * scale => {
                                let a = u32::from(coverage[(py / scale) * size + px / scale]);
                                ((shade * a + u32::from(background) * (255 - a)) / 255) as u8
                            }
                            _ => background,
                        };
                        let i = (y * width + origin + x) * 3;
                        rgb[i..i + 3].fill(value);
                    }
                }
            }
        }
        write_bmp(&preview_path(), width, height, &rgb);
    }

    fn preview_path() -> std::path::PathBuf {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/tray-preview.bmp")
    }

    /// 24-bit bottom-up BMP; the width is a multiple of 4, so rows need no padding.
    fn write_bmp(path: &std::path::Path, width: usize, height: usize, rgb_top_down: &[u8]) {
        let data_len = (width * height * 3) as u32;
        let mut file = Vec::new();
        file.extend_from_slice(b"BM");
        file.extend_from_slice(&(54 + data_len).to_le_bytes());
        file.extend_from_slice(&[0; 4]);
        file.extend_from_slice(&54u32.to_le_bytes());
        file.extend_from_slice(&40u32.to_le_bytes());
        file.extend_from_slice(&(width as i32).to_le_bytes());
        file.extend_from_slice(&(height as i32).to_le_bytes());
        file.extend_from_slice(&1u16.to_le_bytes());
        file.extend_from_slice(&24u16.to_le_bytes());
        file.extend_from_slice(&[0; 24]);
        for y in (0..height).rev() {
            let start = y * width * 3;
            file.extend_from_slice(&rgb_top_down[start..start + width * 3]);
        }
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, file).unwrap();
    }

    #[test]
    fn tray_icon_is_black_on_a_light_taskbar_and_white_on_a_dark_one() {
        for (is_light, shade) in [(true, 0u8), (false, 255u8)] {
            let rgba = tray_icon_rgba(is_light, 16);
            assert_eq!(rgba.len(), 16 * 16 * 4);
            let inked: Vec<&[u8; 4]> = rgba
                .as_chunks::<4>()
                .0
                .iter()
                .filter(|p| p[3] > 0)
                .collect();
            assert!(!inked.is_empty());
            for pixel in inked {
                assert_eq!(&pixel[..3], &[shade; 3]);
            }
        }
    }
}
