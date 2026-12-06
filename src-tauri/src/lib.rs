use dropy_core::{LocalService, RuntimeInfo};
use tauri::Manager;

#[tauri::command]
fn local_runtime(service: tauri::State<'_, LocalService>) -> RuntimeInfo {
    service.info().clone()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let service = tauri::async_runtime::block_on(LocalService::start())?;
            app.manage(service);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![local_runtime])
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_websocket::init())
        .run(tauri::generate_context!())
        .expect("could not start Dropy");
}
