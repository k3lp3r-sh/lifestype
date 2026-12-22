// Pin the panel window INTO the Windows desktop, Rainmeter-style: it becomes a
// child of the window that hosts the desktop icons (Progman on Win11 24H2+,
// a WorkerW on older builds). Child windows draw as part of the desktop, so
// the panel sits under every application, can't be raised over them, and
// survives "Show desktop" (Win+D).
use windows::core::{w, BOOL, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::MapWindowPoints;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, FindWindowW, GetWindowLongPtrW, SetParent, SetWindowLongPtrW,
    SetWindowPos, SystemParametersInfoW, GWL_STYLE, HWND_TOP, SPI_GETWORKAREA, SWP_NOACTIVATE,
    SWP_SHOWWINDOW, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, WS_CHILD, WS_POPUP,
};

const PANEL_FRACTION: f64 = 0.4; // right 40% of the primary work area

unsafe extern "system" fn find_icon_host(hwnd: HWND, out: LPARAM) -> BOOL {
    if FindWindowExW(Some(hwnd), None, w!("SHELLDLL_DefView"), PCWSTR::null()).is_ok() {
        *(out.0 as *mut HWND) = hwnd;
        return false.into(); // stop enumerating
    }
    true.into()
}

pub fn pin(panel: HWND) {
    unsafe {
        let mut host = HWND::default();
        let _ = EnumWindows(Some(find_icon_host), LPARAM(&mut host as *mut HWND as isize));
        if host.is_invalid() {
            match FindWindowW(w!("Progman"), PCWSTR::null()) {
                Ok(p) => host = p,
                Err(_) => return,
            }
        }

        let style = GetWindowLongPtrW(panel, GWL_STYLE);
        SetWindowLongPtrW(panel, GWL_STYLE, (style & !(WS_POPUP.0 as isize)) | WS_CHILD.0 as isize);
        let _ = SetParent(panel, Some(host));

        // Work area (screen px, excludes the taskbar) -> host client coords.
        let mut wa = RECT::default();
        let _ = SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some(&mut wa as *mut RECT as *mut _),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        );
        let width = ((wa.right - wa.left) as f64 * PANEL_FRACTION).round() as i32;
        let mut origin = [POINT { x: wa.right - width, y: wa.top }];
        MapWindowPoints(None, Some(host), &mut origin);
        let _ = SetWindowPos(
            panel,
            Some(HWND_TOP), // top among the desktop's children, i.e. above the icons
            origin[0].x,
            origin[0].y,
            width,
            wa.bottom - wa.top,
            SWP_SHOWWINDOW | SWP_NOACTIVATE,
        );
    }
}
