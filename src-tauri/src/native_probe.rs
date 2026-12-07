use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

use javascriptcore::ValueExt;
use serde_json::{json, Value};
use tauri::{webview::PageLoadEvent, Manager};
use tauri_plugin_fs::FsExt;
use webkit2gtk::{glib, WebViewExt};

const PROBE: &str = r#"(() => {
  if (!window.__DROPY_NATIVE_PROBE_STARTED__ && window.__DROPY_RUN_NATIVE_PROBE__) {
    window.__DROPY_NATIVE_PROBE_STARTED__ = true;
    window.__DROPY_RUN_NATIVE_PROBE__(__JSON_IPC__).then(
      result => { window.__DROPY_NATIVE_PROBE_RESULT__ = result; },
      error => { window.__DROPY_NATIVE_PROBE_RESULT__ = { passed: false, error: String(error) }; }
    );
  }
  return {
  ready: document.readyState === 'complete' && !!document.querySelector('h1'),
  title: document.title,
  userAgent: navigator.userAgent,
  secureContext: isSecureContext,
  bundledAssets: location.protocol === 'tauri:',
  peerConnection: typeof RTCPeerConnection === 'function',
  dataChannel: typeof RTCDataChannel === 'function',
  nativeIpc: typeof window.__TAURI_INTERNALS__?.invoke === 'function',
  coordinatorConnected: !!document.querySelector('.connection-dot.online'),
  transferStatus: document.querySelector('.server-status')?.textContent?.trim(),
  compatibilityNotice: document.querySelector('[role="alert"]')?.textContent?.trim() ?? '',
  fontsReady: document.fonts.status === 'loaded',
  horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
  nativeTransfer: window.__DROPY_NATIVE_PROBE_RESULT__ ?? null
}; })()"#;

pub fn attach(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    if !std::env::args().any(|argument| argument == "--native-probe") {
        return builder;
    }

    let completed = Arc::new(AtomicBool::new(false));
    let json_ipc = std::env::args().any(|argument| argument == "--json-ipc");
    builder.on_page_load(move |webview, payload| {
        if !matches!(payload.event(), PageLoadEvent::Finished) {
            return;
        }
        let app = webview.app_handle().clone();
        // The save dialog normally grants this dynamic scope. The opt-in probe
        // grants only its own output file in the isolated app-cache profile.
        if let Err(error) = app.path().app_cache_dir().and_then(|cache| {
            app.fs_scope()
                .allow_file(cache.join("dropy-receive/native-probe.exported"))
        }) {
            eprintln!("Could not grant the probe export destination: {error}");
            app.exit(1);
            return;
        }
        let completed = completed.clone();
        if let Err(error) = webview.with_webview(move |platform| {
            let view = platform.inner();
            let started = Instant::now();
            glib::timeout_add_local(Duration::from_millis(250), move || {
                if completed.load(Ordering::Relaxed) {
                    return glib::ControlFlow::Break;
                }
                let app = app.clone();
                let completed = completed.clone();
                let expired = started.elapsed() > Duration::from_secs(60);
                view.evaluate_javascript(
                    &PROBE.replace("__JSON_IPC__", if json_ipc { "true" } else { "false" }),
                    None,
                    None,
                    None::<&webkit2gtk::gio::Cancellable>,
                    move |result| {
                        let report = result
                            .ok()
                            .and_then(|value| value.to_json(0))
                            .and_then(|value| serde_json::from_str::<Value>(&value).ok());
                        let ready = report.as_ref().is_some_and(|report| {
                            report["ready"] == true
                                && report["nativeIpc"] == true
                                && report["coordinatorConnected"] == true
                                && report["fontsReady"] == true
                                && report["secureContext"] == true
                                && report["bundledAssets"] == true
                                && report["horizontalOverflow"] == false
                        });
                        let transfer_done = report
                            .as_ref()
                            .is_some_and(|report| !report["nativeTransfer"].is_null());
                        let transfer_passed = report
                            .as_ref()
                            .is_some_and(|report| report["nativeTransfer"]["passed"] == true);
                        if ((ready && transfer_done) || expired)
                            && !completed.swap(true, Ordering::Relaxed)
                        {
                            println!(
                                "{}",
                                json!({
                                     "startupPassed": ready,
                                     "nativeTransferPassed": transfer_passed,
                                    "runtime": app.state::<dropy_core::LocalService>().info(),
                                    "webview": report,
                                })
                            );
                            app.exit(if ready && transfer_passed { 0 } else { 1 });
                        }
                    },
                );
                glib::ControlFlow::Continue
            });
        }) {
            eprintln!("Could not inspect the native WebView: {error}");
            webview.app_handle().exit(1);
        }
    })
}
