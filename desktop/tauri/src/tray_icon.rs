//! Tray icon drawn at runtime: a bold monochrome W that follows the taskbar theme.

use std::ffi::c_void;
use std::ptr::null_mut;

use tauri::image::Image;
use tauri::AppHandle;
use windows::core::PCWSTR;
use windows::Win32::Foundation::COLORREF;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject, GdiFlush,
    SelectObject, SetBkMode, SetTextColor, TextOutW, ANTIALIASED_QUALITY, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DEFAULT_PITCH, DIB_RGB_COLORS,
    FW_BOLD, HGDIOBJ, OUT_TT_PRECIS, TRANSPARENT,
};
use windows::Win32::UI::HiDpi::{GetDpiForSystem, GetSystemMetricsForDpi};
use windows::Win32::UI::WindowsAndMessaging::SM_CXSMICON;
use winreg::enums::HKEY_CURRENT_USER;
use winreg::RegKey;

const PERSONALIZE_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
/// Cap height of the letter as a fraction of the icon size: large and bold, so it reads as well
/// as the system's own tray glyphs.
const LETTER_HEIGHT: f32 = 0.8;
/// Cap height of Segoe UI Bold as a fraction of the em size.
const CAP_HEIGHT_PER_EM: f32 = 0.7;
const FALLBACK_SIZE: u32 = 16;

/// True when the taskbar uses the light theme, so the glyph must be dark.
pub fn taskbar_is_light() -> bool {
    RegKey::predef(HKEY_CURRENT_USER)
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

/// Renders `letter` in Segoe UI Bold: anti-aliased coverage (0-255), size*size, centred on its ink.
pub fn render_letter(letter: char, size: u32) -> Vec<u8> {
    let size = size as i32;
    let em = (size as f32 * LETTER_HEIGHT / CAP_HEIGHT_PER_EM).round() as i32;
    // Draw on a canvas twice the icon size so no stroke is clipped, then crop to the ink.
    let canvas = size * 2;
    let pixels = draw_on_canvas(letter, em, size, canvas);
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
fn draw_on_canvas(letter: char, em: i32, size: i32, canvas: i32) -> Vec<u8> {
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
            -em,
            0,
            0,
            0,
            FW_BOLD.0 as i32,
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
            assert!((0.7..=0.9).contains(&height), "@{size} height {height}");
        }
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
