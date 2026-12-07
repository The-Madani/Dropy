use std::{
    borrow::Cow,
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use dropy_transport::{Identity, Message, Peer, Signal, MAX_FRAME_SIZE};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    State,
};

const MAX_PEERS: usize = 8;

pub struct NativePeers {
    registry: Mutex<HashMap<String, Arc<Peer>>>,
    identity: Arc<Identity>,
}

impl NativePeers {
    pub fn new() -> Result<Self, String> {
        Ok(Self {
            registry: Mutex::new(HashMap::new()),
            identity: Arc::new(Identity::new()?),
        })
    }

    fn get(&self, id: &str) -> Result<Arc<Peer>, String> {
        self.registry
            .lock()
            .map_err(|_| "The native peer registry is unavailable.")?
            .get(id)
            .cloned()
            .ok_or_else(|| "The native peer is closed.".into())
    }
}

#[tauri::command]
pub async fn native_peer_create(
    initiator: bool,
    peers: State<'_, NativePeers>,
) -> Result<String, String> {
    let peer = Arc::new(Peer::start_with_identity(initiator, peers.identity.clone()).await?);
    let mut registry = peers
        .registry
        .lock()
        .map_err(|_| "The native peer registry is unavailable.")?;
    if registry.len() >= MAX_PEERS {
        return Err("Disconnect a device before opening more native connections.".into());
    }
    let id = uuid::Uuid::new_v4().to_string();
    registry.insert(id.clone(), peer);
    Ok(id)
}

#[tauri::command]
pub fn native_peer_signal(
    id: String,
    signal: Signal,
    peers: State<'_, NativePeers>,
) -> Result<(), String> {
    peers.get(&id)?.handle_signal(signal)
}

#[tauri::command]
pub async fn native_peer_poll(
    id: String,
    peers: State<'_, NativePeers>,
) -> Result<Response, String> {
    let peer = peers.get(&id)?;
    let packet = match tokio::time::timeout(Duration::from_secs(20), peer.next_event()).await {
        Ok(Some(event)) => event.into_packet()?,
        Ok(None) => vec![5],
        Err(_) => vec![6], // Idle heartbeat; no queued frontend callbacks accumulate.
    };
    Ok(Response::new(packet))
}

#[tauri::command]
pub async fn native_peer_send(
    request: Request<'_>,
    peers: State<'_, NativePeers>,
) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-dropy-peer")
        .and_then(|value| value.to_str().ok())
        .ok_or("The native peer header is missing.")?;
    let peer = peers.get(id)?;
    let packet = ipc_packet(request.body())?;
    peer.send(Message::from_packet(&packet)?).await
}

fn ipc_packet(body: &InvokeBody) -> Result<Cow<'_, [u8]>, String> {
    let size = match body {
        InvokeBody::Raw(bytes) => bytes.len(),
        InvokeBody::Json(serde_json::Value::Array(bytes)) => bytes.len(),
        _ => return Err("The native IPC frame must contain bytes.".into()),
    };
    if size == 0 || size > MAX_FRAME_SIZE + 1 {
        return Err("The native message exceeds the frame limit.".into());
    }
    match body {
        InvokeBody::Raw(bytes) => Ok(Cow::Borrowed(bytes)),
        // Android's Tauri postMessage bridge serializes Uint8Array as a JSON array.
        // Desktop also uses this path when custom-protocol IPC is unavailable.
        InvokeBody::Json(serde_json::Value::Array(bytes)) => bytes
            .iter()
            .map(|byte| {
                byte.as_u64()
                    .and_then(|value| u8::try_from(value).ok())
                    .ok_or_else(|| "The native IPC frame contains an invalid byte.".into())
            })
            .collect::<Result<Vec<u8>, String>>()
            .map(Cow::Owned),
        _ => unreachable!(),
    }
}

#[tauri::command]
pub fn native_peer_close(id: String, peers: State<'_, NativePeers>) -> Result<(), String> {
    if let Some(peer) = peers
        .registry
        .lock()
        .map_err(|_| "The native peer registry is unavailable.")?
        .remove(&id)
    {
        peer.close();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn raw_and_android_json_ipc_decode_the_same_file_bytes() {
        let bytes = vec![1, 0, 127, 128, 255];
        for body in [
            InvokeBody::Raw(bytes.clone()),
            InvokeBody::Json(json!(bytes)),
        ] {
            assert_eq!(
                Message::from_packet(&ipc_packet(&body).unwrap()).unwrap(),
                Message::Binary(vec![0, 127, 128, 255])
            );
        }
    }

    #[test]
    fn android_json_ipc_preserves_persian_control_messages() {
        let text = "ارسال فایل فارسی";
        let body = InvokeBody::Json(json!(Message::Text(text.into()).into_packet()));
        assert_eq!(
            Message::from_packet(&ipc_packet(&body).unwrap()).unwrap(),
            Message::Text(text.into())
        );
    }

    #[test]
    fn ipc_rejects_invalid_bytes_and_body_shapes() {
        for value in [
            json!([1, -1]),
            json!([1, 256]),
            json!([1, 1.5]),
            json!([1, "2"]),
            json!([1, null]),
            json!({"0": 1}),
            json!(null),
        ] {
            assert!(ipc_packet(&InvokeBody::Json(value)).is_err());
        }
    }

    #[test]
    fn ipc_enforces_frame_limits_in_both_encodings() {
        for size in [0, MAX_FRAME_SIZE + 1, MAX_FRAME_SIZE + 2] {
            let bytes = vec![1; size];
            for body in [
                InvokeBody::Raw(bytes.clone()),
                InvokeBody::Json(json!(bytes)),
            ] {
                assert_eq!(ipc_packet(&body).is_ok(), size == MAX_FRAME_SIZE + 1);
            }
        }
    }
}
