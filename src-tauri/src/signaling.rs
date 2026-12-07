use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tauri::State;
use tokio::{
    sync::{mpsc, oneshot, Mutex as AsyncMutex},
    task::AbortHandle,
    time::timeout,
};
use tokio_tungstenite::tungstenite::Message;

struct Outgoing {
    text: String,
    written: oneshot::Sender<Result<(), String>>,
}

struct Socket {
    outgoing: mpsc::Sender<Outgoing>,
    incoming: AsyncMutex<mpsc::Receiver<String>>,
    task: AbortHandle,
}

impl Drop for Socket {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Default)]
pub struct NativeSignaling(Mutex<HashMap<String, Arc<Socket>>>);

impl NativeSignaling {
    fn get(&self, id: &str) -> Result<Arc<Socket>, String> {
        self.0
            .lock()
            .map_err(|_| "The coordinator connection registry is unavailable.")?
            .get(id)
            .cloned()
            .ok_or_else(|| "The coordinator connection is closed.".into())
    }
}

#[tauri::command]
pub async fn native_signal_connect(
    origin: String,
    fingerprint: Option<String>,
    sockets: State<'_, NativeSignaling>,
) -> Result<Value, String> {
    let (mut socket, fingerprint) =
        dropy_core::secure_signal::connect(&origin, fingerprint.as_deref()).await?;
    let mut registry = sockets
        .0
        .lock()
        .map_err(|_| "The coordinator connection registry is unavailable.")?;
    if registry.len() >= 4 {
        return Err("Close another coordinator connection before reconnecting.".into());
    }
    let (outgoing, mut writes) = mpsc::channel::<Outgoing>(32);
    let (incoming, reads) = mpsc::channel(32);
    let task = tokio::spawn(async move {
        loop {
            tokio::select! {
                frame = socket.next() => {
                    match frame {
                        Some(Ok(Message::Text(text))) => {
                            if incoming.try_send(text.to_string()).is_err() { break; }
                        }
                        Some(Ok(Message::Ping(bytes))) => {
                            if !matches!(timeout(Duration::from_secs(5), socket.send(Message::Pong(bytes))).await, Ok(Ok(()))) { break; }
                        }
                        Some(Ok(Message::Pong(_))) => {}
                        _ => break,
                    }
                }
                message = writes.recv() => {
                    let Some(Outgoing { text, written }) = message else { break; };
                    let result = timeout(Duration::from_secs(5), socket.send(Message::Text(text.into()))).await
                        .map_err(|_| "The coordinator stopped reading messages.".to_string())
                        .and_then(|result| result.map_err(|error| error.to_string()));
                    let failed = result.is_err();
                    let _ = written.send(result);
                    if failed { break; }
                }
            }
        }
        let _ = timeout(Duration::from_secs(1), socket.close(None)).await;
    });
    let id = uuid::Uuid::new_v4().to_string();
    registry.insert(
        id.clone(),
        Arc::new(Socket {
            outgoing,
            incoming: AsyncMutex::new(reads),
            task: task.abort_handle(),
        }),
    );
    Ok(json!({ "id": id, "fingerprint": fingerprint, "encrypted": true }))
}

#[tauri::command]
pub async fn native_signal_poll(
    id: String,
    sockets: State<'_, NativeSignaling>,
) -> Result<Value, String> {
    let socket = sockets.get(&id)?;
    let mut incoming = socket.incoming.lock().await;
    Ok(
        match timeout(Duration::from_secs(20), incoming.recv()).await {
            Ok(Some(text)) => json!({ "type": "Text", "data": text }),
            Ok(None) => json!({ "type": "Close" }),
            Err(_) => json!({ "type": "Idle" }),
        },
    )
}

#[tauri::command]
pub async fn native_signal_send(
    id: String,
    text: String,
    sockets: State<'_, NativeSignaling>,
) -> Result<(), String> {
    if text.len() > 65536 {
        return Err("The coordinator message is too large.".into());
    }
    let socket = sockets.get(&id)?;
    let (written, completion) = oneshot::channel();
    socket
        .outgoing
        .try_send(Outgoing { text, written })
        .map_err(|_| "The coordinator outgoing queue is full or closed.")?;
    completion
        .await
        .map_err(|_| "The coordinator connection closed while sending.".to_string())?
}

#[tauri::command]
pub fn native_signal_close(id: String, sockets: State<'_, NativeSignaling>) -> Result<(), String> {
    if let Some(socket) = sockets
        .0
        .lock()
        .map_err(|_| "The coordinator connection registry is unavailable.")?
        .remove(&id)
    {
        socket.task.abort();
    }
    Ok(())
}
