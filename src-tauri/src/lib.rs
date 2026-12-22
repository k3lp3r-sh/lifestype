use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;

mod backup;
#[cfg(windows)]
mod desktop;

// Bring the dashboard window to the front (it starts hidden and is summoned
// from the tray, from a manual launch, or from a second launch attempt).
fn show_dashboard(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("dashboard") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

// Write an export (CSV) into the Downloads folder and return its path.
#[tauri::command]
fn save_export(app: tauri::AppHandle, name: String, contents: String) -> Result<String, String> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
        return Err("bad file name".into());
    }
    let path = app.path().download_dir().map_err(|e| e.to_string())?.join(name);
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

// Show a file in Explorer.
#[tauri::command]
fn reveal(path: String) {
    let _ = std::process::Command::new("explorer").arg(format!("/select,{path}")).spawn();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Single instance must be the first plugin. A second launch (e.g. the
        // installed Start-menu / taskbar shortcut) forwards here and we just
        // surface the dashboard instead of starting another copy.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            show_dashboard(app);
        }))
        // The tables are created by the frontend: see getDb in src/shared/db.ts.
        .plugin(tauri_plugin_sql::Builder::default().build())
        // At Windows login the app is launched with "--autostart" so we can
        // start silently (widget only); a manual launch opens the dashboard.
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![backup::backup_now, backup::backups_info, save_export, reveal])
        .setup(|app| {
            // Daily snapshot first, before any window opens the database.
            if let Err(e) = backup::daily(app.handle()) {
                eprintln!("daily backup failed: {e}");
            }

            let open = MenuItem::with_id(app, "open", "Open Dashboard", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Lifestype", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Lifestype")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_dashboard(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            // Register login-autostart only for real (release) builds. A debug
            // build's binary loads the UI from the Vite dev server, so
            // autostarting it would fail with "localhost refused to connect".
            if !cfg!(debug_assertions) {
                use tauri_plugin_autostart::ManagerExt;
                let _ = app.handle().autolaunch().enable();
            }

            // The insights panel lives in the desktop layer, always on.
            #[cfg(windows)]
            // show() first: it rewrites the window style, which would undo pin().
            if let Some(panel) = app.get_webview_window("panel") {
                let _ = panel.show();
                if let Ok(hwnd) = panel.hwnd() {
                    desktop::pin(hwnd);
                }
            }

            // Manual launch (not the login autostart) → show the dashboard.
            if !std::env::args().any(|a| a == "--autostart") {
                show_dashboard(app.handle());
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
