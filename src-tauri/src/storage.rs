use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};

use tauri::{Manager, State};
use tauri_plugin_fs::FsExt;

#[derive(Default)]
pub struct NativeExports(Mutex<HashMap<String, Arc<AtomicBool>>>);

#[tauri::command]
pub async fn native_export_receive(
    app: tauri::AppHandle,
    id: String,
    destination: String,
    exports: State<'_, NativeExports>,
) -> Result<(), String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|_| "Invalid temporary file identifier.")?;
    let destination = std::path::PathBuf::from(destination);
    if !destination.is_absolute() || !app.fs_scope().is_allowed(&destination) {
        return Err("Choose a destination with the save dialog first.".into());
    }
    let source = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("dropy-receive")
        .join(format!("{uuid}.part"));
    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut active = exports
            .0
            .lock()
            .map_err(|_| "The export registry is unavailable.")?;
        if active.contains_key(&id) || active.len() >= 100 {
            return Err("This file is already being saved or the export queue is full.".into());
        }
        active.insert(id.clone(), cancelled.clone());
    }
    let result = tauri::async_runtime::spawn_blocking(move || {
        export_file(&source, &destination, &cancelled)
    })
    .await
    .map_err(|error| error.to_string())
    .and_then(|result| result);
    if let Ok(mut active) = exports.0.lock() {
        active.remove(&id);
    }
    result
}

#[tauri::command]
pub fn native_export_cancel(id: String, exports: State<'_, NativeExports>) {
    if let Ok(active) = exports.0.lock() {
        if let Some(cancelled) = active.get(&id) {
            cancelled.store(true, Ordering::Release);
        }
    }
}

fn export_file(source: &Path, destination: &Path, cancelled: &AtomicBool) -> Result<(), String> {
    let parent = destination
        .parent()
        .ok_or("The destination has no parent directory.")?;
    let temporary = parent.join(format!(".dropy-{}.part", uuid::Uuid::new_v4()));
    let result = (|| -> std::io::Result<()> {
        let mut input = File::open(source)?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        let mut buffer = [0; 64 * 1024];
        loop {
            if cancelled.load(Ordering::Acquire) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Interrupted,
                    "Save cancelled.",
                ));
            }
            let count = input.read(&mut buffer)?;
            if count == 0 {
                break;
            }
            output.write_all(&buffer[..count])?;
        }
        output.sync_all()?;
        drop(output);
        if cancelled.load(Ordering::Acquire) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "Save cancelled.",
            ));
        }
        // Keep the old destination intact until the complete new file is on disk.
        // A sibling temporary file keeps rename on the same filesystem.
        fs::rename(&temporary, destination)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_only_after_copy_and_preserves_existing_files_on_failure_or_cancel() {
        let directory = std::env::temp_dir().join(format!("dropy-export-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&directory).unwrap();
        let source = directory.join("source");
        let destination = directory.join("destination");
        fs::write(&source, vec![42; 150_000]).unwrap();
        fs::write(&destination, "original").unwrap();
        assert!(export_file(&source, &destination, &AtomicBool::new(true)).is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"original");
        assert!(export_file(
            &directory.join("missing"),
            &destination,
            &AtomicBool::new(false)
        )
        .is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"original");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 2);
        export_file(&source, &destination, &AtomicBool::new(false)).unwrap();
        assert_eq!(fs::read(&destination).unwrap(), vec![42; 150_000]);
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 2);
        fs::remove_file(source).unwrap();
        fs::remove_file(destination).unwrap();
        fs::remove_dir(directory).unwrap();
    }
}
