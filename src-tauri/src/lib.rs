use dropy_core::{LocalService, RuntimeInfo};
use tauri::Manager;

mod transport;

use transport::NativePeers;

#[cfg(all(feature = "native-probe", target_os = "linux"))]
mod native_probe;

#[tauri::command]
fn local_runtime(service: tauri::State<'_, LocalService>) -> RuntimeInfo {
    service.info().clone()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(all(feature = "native-probe", target_os = "linux"))]
    let builder = native_probe::attach(builder);

    builder
        .setup(|app| {
            let service = tauri::async_runtime::block_on(LocalService::start())?;
            app.manage(service);
            app.manage(NativePeers::new().map_err(std::io::Error::other)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            local_runtime,
            transport::native_peer_create,
            transport::native_peer_signal,
            transport::native_peer_poll,
            transport::native_peer_send,
            transport::native_peer_close
        ])
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("could not start Dropy");
}
