use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use dropy_transport::{Identity, Message, Peer, Signal};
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
    let packet = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err("Native file frames must use binary IPC.".into()),
    };
    peer.send(Message::from_packet(&packet)?).await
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
