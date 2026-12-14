use std::ffi::c_void;
use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HANDLE, HWND};
use windows_sys::Win32::Graphics::Dwm::{
    DwmEnableBlurBehindWindow, DwmExtendFrameIntoClientArea, DwmSetWindowAttribute, DWM_BB_BLURREGION,
    DWM_BB_ENABLE, DWM_BLURBEHIND,
};
use windows_sys::Win32::Graphics::Gdi::{
    CreateRectRgn, DeleteObject, GetStockObject, InvalidateRect, BLACK_BRUSH,
};
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};
use windows_sys::Win32::System::Threading::CreateMutexW;
use windows_sys::Win32::UI::Controls::MARGINS;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    SendMessageW, SetClassLongPtrW, SetWindowPos, GCLP_HBRBACKGROUND, HTCAPTION, SWP_FRAMECHANGED,
    SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WM_NCLBUTTONDOWN,
};

const WCA_ACCENT_POLICY: i32 = 19;

#[repr(i32)]
#[allow(dead_code)]
enum AccentState {
    Disabled = 0,
    BlurBehind = 3,
    AcrylicBlurBehind = 4,
}

#[repr(C)]
struct AccentPolicy {
    accent_state: i32,
    accent_flags: i32,
    gradient_color: u32,
    animation_id: i32,
}

#[repr(C)]
struct WindowCompositionAttributeData {
    attribute: i32,
    data: *mut c_void,
    size_of_data: usize,
}

type SetWindowCompositionAttributeFn =
    unsafe extern "system" fn(HWND, *mut WindowCompositionAttributeData) -> i32;

fn apply_accent_policy(hwnd: isize, mut policy: AccentPolicy) {
    unsafe {
        let user32 = GetModuleHandleA(b"user32.dll\0".as_ptr());
        if user32.is_null() {
            return;
        }
        let proc = GetProcAddress(user32, b"SetWindowCompositionAttribute\0".as_ptr());
        if let Some(f) = proc {
            let func: SetWindowCompositionAttributeFn = std::mem::transmute(f);
            let mut data = WindowCompositionAttributeData {
                attribute: WCA_ACCENT_POLICY,
                data: &mut policy as *mut AccentPolicy as *mut c_void,
                size_of_data: std::mem::size_of::<AccentPolicy>(),
            };
            let _ = func(hwnd as HWND, &mut data);
        }
    }
}

pub fn extend_glass_frame(hwnd: isize) {
    unsafe {
        // Critical for Win32 DWM transparency: replace tao's default white COLOR_WINDOW brush
        // with BLACK_BRUSH (0x00000000), which DWM treats as 100% transparent glass!
        let black_brush = GetStockObject(BLACK_BRUSH);
        if !black_brush.is_null() {
            SetClassLongPtrW(hwnd as HWND, GCLP_HBRBACKGROUND, black_brush as isize);
        }
    }
    let margins = MARGINS {
        cxLeftWidth: -1,
        cxRightWidth: -1,
        cyTopHeight: -1,
        cyBottomHeight: -1,
    };
    unsafe {
        let _ = DwmExtendFrameIntoClientArea(hwnd as HWND, &margins);
        let _ = SetWindowPos(
            hwnd as HWND,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED,
        );
        let _ = InvalidateRect(hwnd as HWND, std::ptr::null(), 1);
    }
}

pub fn round_corners(hwnd: isize) {
    let preference: i32 = 2; // DWMWCP_ROUND
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd as HWND,
            33,
            &preference as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

pub fn use_immersive_dark_mode(hwnd: isize, dark: bool) {
    let enabled: i32 = if dark { 1 } else { 0 };
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd as HWND,
            20,
            &enabled as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

pub fn set_backdrop(hwnd: isize, backdrop: i32) -> i32 {
    unsafe {
        DwmSetWindowAttribute(
            hwnd as HWND,
            38,
            &backdrop as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        )
    }
}

pub fn enable_acrylic(hwnd: isize, alpha: u8, r: u8, g: u8, b: u8) {
    let safe_alpha = if alpha == 0 { 1 } else { alpha } as u32;
    let color = (safe_alpha << 24) | ((b as u32) << 16) | ((g as u32) << 8) | (r as u32);
    apply_accent_policy(
        hwnd,
        AccentPolicy {
            accent_state: AccentState::AcrylicBlurBehind as i32,
            accent_flags: 0,
            gradient_color: color,
            animation_id: 0,
        },
    );
}

pub fn set_dwm_empty_blur_behind(hwnd: isize, enable: bool) {
    unsafe {
        if enable {
            let region = CreateRectRgn(0, 0, -1, -1);
            let bb = DWM_BLURBEHIND {
                dwFlags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
                fEnable: 1,
                hRgnBlur: region,
                fTransitionOnMaximized: 0,
            };
            let _ = DwmEnableBlurBehindWindow(hwnd as HWND, &bb);
            if !region.is_null() {
                let _ = DeleteObject(region);
            }
        } else {
            let bb = DWM_BLURBEHIND {
                dwFlags: DWM_BB_ENABLE,
                fEnable: 0,
                hRgnBlur: std::ptr::null_mut(),
                fTransitionOnMaximized: 0,
            };
            let _ = DwmEnableBlurBehindWindow(hwnd as HWND, &bb);
        }
    }
}

pub fn enable_blur_behind(hwnd: isize, alpha: u8, r: u8, g: u8, b: u8) {
    let color = ((alpha as u32) << 24) | ((b as u32) << 16) | ((g as u32) << 8) | (r as u32);
    apply_accent_policy(
        hwnd,
        AccentPolicy {
            accent_state: AccentState::BlurBehind as i32,
            accent_flags: 0,
            gradient_color: color,
            animation_id: 0,
        },
    );
}

pub fn disable_acrylic(hwnd: isize) {
    apply_accent_policy(
        hwnd,
        AccentPolicy {
            accent_state: AccentState::Disabled as i32,
            accent_flags: 0,
            gradient_color: 0,
            animation_id: 0,
        },
    );
}

pub fn apply_appearance(
    hwnd: isize,
    opacity: f64,
    blur_strength: f64,
    blur_mode: &str,
    tint_color: &str,
    theme: &str,
) {
    if hwnd == 0 {
        return;
    }
    let clamped = opacity.clamp(0.20, 1.0);
    let blur_px = blur_strength.clamp(0.0, 60.0);
    let theme_l = theme.trim().to_lowercase();
    let blur_l = blur_mode.trim().to_lowercase();
    let is_light = matches!(theme_l.as_str(), "light" | "frost" | "paper");
    use_immersive_dark_mode(hwnd, !is_light);

    let (r, g, b) = if is_light {
        (0xF5u8, 0xF5u8, 0xF7u8)
    } else {
        parse_hex(tint_color, (0x0A, 0x0A, 0x0C))
    };

    // Map 0.20..1.00 opacity to Acrylic alpha 1..205:
    // at 20% -> alpha=1 (maximum see-through of wallpaper & windows behind),
    // at 50% -> alpha~30 (balanced glass),
    // at 100% -> alpha=205 (dense tinted glass).
    let t = ((clamped - 0.20) / 0.80).clamp(0.0, 1.0);
    let alpha = (1.0 + t * t * 204.0).round().clamp(1.0, 205.0) as u8;

    match blur_l.as_str() {
        "off" => {
            set_dwm_empty_blur_behind(hwnd, false);
            disable_acrylic(hwnd);
            let _ = set_backdrop(hwnd, 1); // DWMSBT_NONE
        }
        "mica" => {
            // Mica requires clearing tao's empty-region DwmEnableBlurBehindWindow first!
            set_dwm_empty_blur_behind(hwnd, false);
            disable_acrylic(hwnd);
            extend_glass_frame(hwnd);
            let _ = set_backdrop(hwnd, 2); // DWMSBT_MAINWINDOW (Mica)
        }
        "blur" => {
            let _ = set_backdrop(hwnd, 0);
            if blur_px < 1.0 {
                // 0px blur -> crystal-clear transparent window (no blur at all)
                disable_acrylic(hwnd);
                set_dwm_empty_blur_behind(hwnd, true);
            } else {
                set_dwm_empty_blur_behind(hwnd, true);
                enable_blur_behind(hwnd, alpha, r, g, b);
            }
        }
        _ => {
            // Acrylic mode: 0px -> clear glass (no blur), 1..22px -> softer BlurBehind,
            // 23..60px -> deep frosted AcrylicBlurBehind with live alpha!
            let _ = set_backdrop(hwnd, 0);
            if blur_px < 1.0 {
                disable_acrylic(hwnd);
                set_dwm_empty_blur_behind(hwnd, true);
            } else if blur_px < 23.0 {
                set_dwm_empty_blur_behind(hwnd, true);
                enable_blur_behind(hwnd, alpha, r, g, b);
            } else {
                set_dwm_empty_blur_behind(hwnd, true);
                enable_acrylic(hwnd, alpha, r, g, b);
            }
        }
    }
}

fn parse_hex(hex: &str, fallback: (u8, u8, u8)) -> (u8, u8, u8) {
    let v = hex.trim().trim_start_matches('#');
    if v.len() != 6 {
        return fallback;
    }
    let r = u8::from_str_radix(&v[0..2], 16).ok();
    let g = u8::from_str_radix(&v[2..4], 16).ok();
    let b = u8::from_str_radix(&v[4..6], 16).ok();
    match (r, g, b) {
        (Some(r), Some(g), Some(b)) => (r, g, b),
        _ => fallback,
    }
}

pub fn start_window_drag(hwnd: isize) {
    unsafe {
        let _ = ReleaseCapture();
        let _ = SendMessageW(hwnd as HWND, WM_NCLBUTTONDOWN, HTCAPTION as usize, 0);
    }
}

/// Acquires a named Windows mutex to prevent multiple simultaneous instances.
/// Returns `Some(HANDLE)` if this is the first instance, or `None` if already running.
pub fn acquire_single_instance(name: &str) -> Option<HANDLE> {
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let handle = CreateMutexW(std::ptr::null(), 1, wide.as_ptr());
        if handle.is_null() {
            return None;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            return None;
        }
        Some(handle)
    }
}
