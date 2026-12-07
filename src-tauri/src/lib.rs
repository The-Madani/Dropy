use dropy_core::{Device, Discovery, LocalService};
use tauri::Manager;

mod signaling;
mod storage;
mod transport;

use transport::NativePeers;

#[cfg(all(feature = "native-probe", target_os = "linux"))]
mod native_probe;

#[tauri::command]
fn local_runtime(
    discoverable: Option<bool>,
    device: Option<Device>,
    service: tauri::State<'_, LocalService>,
    discovery: tauri::State<'_, Discovery>,
) -> serde_json::Value {
    let runtime = service.current_info();
    let mut value = serde_json::to_value(runtime).expect("runtime is serializable");
    value["nearby"] = serde_json::to_value(discovery.update(discoverable.unwrap_or(false), device))
        .expect("nearby devices are serializable");
    value["discoveryAvailable"] = discovery.available().into();
    value
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(all(feature = "native-probe", target_os = "linux"))]
    let builder = native_probe::attach(builder);

    builder
        .setup(|app| {
            let service = tauri::async_runtime::block_on(LocalService::start())?;
            let port = service.info().origin.rsplit(':').next().unwrap().parse()?;
            app.manage(tauri::async_runtime::block_on(Discovery::start(port)));
            app.manage(service);
            app.manage(NativePeers::new().map_err(std::io::Error::other)?);
            app.manage(storage::NativeExports::default());
            app.manage(signaling::NativeSignaling::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            local_runtime,
            transport::native_peer_create,
            transport::native_peer_signal,
            transport::native_peer_poll,
            transport::native_peer_send,
            transport::native_peer_close,
            storage::native_export_receive,
            storage::native_export_cancel,
            signaling::native_signal_connect,
            signaling::native_signal_poll,
            signaling::native_signal_send,
            signaling::native_signal_close
        ])
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("could not start Dropy");
}
