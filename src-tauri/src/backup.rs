// Database snapshots. The daily one runs at startup, before any window has
// opened the database, so copying the db + its WAL is a consistent snapshot.
// "Back up now" runs while the app is open; the dashboard checkpoints the WAL
// into the main file first. Only automatic snapshots are ever pruned.
use std::path::{Path, PathBuf};
use tauri::Manager;

const DB_FILE: &str = "lifestype.db";
const KEEP_AUTO: usize = 30;

fn dirs(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let backups = data.join("backups");
    std::fs::create_dir_all(&backups).map_err(|e| e.to_string())?;
    Ok((data, backups))
}

// Local timestamp "YYYY-MM-DD" and "HHMMSS" (std has no local time).
fn local_now() -> (String, String) {
    #[cfg(windows)]
    {
        let t = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
        (
            format!("{:04}-{:02}-{:02}", t.wYear, t.wMonth, t.wDay),
            format!("{:02}{:02}{:02}", t.wHour, t.wMinute, t.wSecond),
        )
    }
    #[cfg(not(windows))]
    {
        ("unknown".into(), "000000".into())
    }
}

fn copy_db(data: &Path, dest: &Path) -> Result<(), String> {
    std::fs::copy(data.join(DB_FILE), dest).map_err(|e| e.to_string())?;
    let wal = data.join(format!("{DB_FILE}-wal"));
    if wal.exists() {
        let mut d = dest.as_os_str().to_owned();
        d.push("-wal");
        std::fs::copy(wal, PathBuf::from(d)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn is_auto(name: &str) -> bool {
    name.len() == "lifestype-2026-01-01.db".len() && name.starts_with("lifestype-20") && name.ends_with(".db")
}

// Once a day, at startup. Then prune automatic snapshots beyond KEEP_AUTO.
pub fn daily(app: &tauri::AppHandle) -> Result<(), String> {
    let (data, backups) = dirs(app)?;
    if !data.join(DB_FILE).exists() {
        return Ok(()); // first run: nothing to back up yet
    }
    let dest = backups.join(format!("lifestype-{}.db", local_now().0));
    if !dest.exists() {
        copy_db(&data, &dest)?;
    }
    let mut autos: Vec<String> = std::fs::read_dir(&backups)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| is_auto(n))
        .collect();
    autos.sort();
    if autos.len() > KEEP_AUTO {
        for old in &autos[..autos.len() - KEEP_AUTO] {
            let _ = std::fs::remove_file(backups.join(old));
            let _ = std::fs::remove_file(backups.join(format!("{old}-wal")));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn backup_now(app: tauri::AppHandle) -> Result<String, String> {
    let (data, backups) = dirs(&app)?;
    let (day, time) = local_now();
    let dest = backups.join(format!("manual-{day}-{time}.db"));
    copy_db(&data, &dest)?;
    Ok(dest.to_string_lossy().into_owned())
}

// Backups folder and the newest automatic snapshot's file name (if any).
#[tauri::command]
pub fn backups_info(app: tauri::AppHandle) -> Result<(String, Option<String>), String> {
    let (_, backups) = dirs(&app)?;
    let last = std::fs::read_dir(&backups)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| is_auto(n))
        .max();
    Ok((backups.to_string_lossy().into_owned(), last))
}
