use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::SinkExt;
use serde::Serialize;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, watch, Mutex, Semaphore};
use tokio::time::{interval, timeout};

use crate::hub::{Hub, Output};
use crate::network::{interface_addresses, is_local_address, origin_allowed};
use crate::protocol::{ClientMessage, ServerMessage, MAX_MESSAGE_BYTES, PROTOCOL_VERSION};
use crate::tls::{ClientAddress, TlsListener};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub origin: String,
    pub network_urls: Vec<String>,
    pub protocol_version: u8,
    pub tls_port: u16,
    pub certificate: Vec<u8>,
}

pub struct LocalService {
    info: RuntimeInfo,
    shutdown: watch::Sender<bool>,
}

impl LocalService {
    pub async fn start() -> io::Result<Self> {
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).await?;
        let secure_listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).await?;
        let tls_port = secure_listener.local_addr()?.port();
        let identity = dropy_transport::Identity::new().map_err(io::Error::other)?;
        let secure_listener = TlsListener::new(
            secure_listener,
            identity
                .coordinator_server_config()
                .map_err(io::Error::other)?,
        );
        let port = listener.local_addr()?.port();
        let addresses = interface_addresses();
        let info = RuntimeInfo {
            origin: format!("http://127.0.0.1:{port}"),
            network_urls: addresses
                .iter()
                .map(|ip| format!("http://{ip}:{port}"))
                .collect(),
            protocol_version: PROTOCOL_VERSION,
            tls_port,
            certificate: identity.certificate_der().to_vec(),
        };
        let (shutdown, shutdown_rx) = watch::channel(false);
        let state = Arc::new(ServiceState {
            hub: Mutex::new(Hub::default()),
            info: info.clone(),
            slots: Arc::new(Semaphore::new(64)),
            shutdown: shutdown_rx.clone(),
        });
        let public = Router::new()
            .route(
                "/api/health",
                get(|| async {
                    Json(serde_json::json!({"name":"Dropy","version":PROTOCOL_VERSION}))
                }),
            )
            .route("/api/config", get(config))
            .route("/pair", get(pair_page));
        let app = public
            .clone()
            .route("/signal", get(plaintext_upgrade))
            .with_state(state.clone());
        let secure_app = public
            .route("/signal", get(upgrade))
            .with_state(state.clone());

        tokio::spawn(async move {
            let mut shutdown = shutdown_rx;
            let mut cleanup = interval(Duration::from_secs(15));
            loop {
                tokio::select! {
                    _ = shutdown.changed() => break,
                    _ = cleanup.tick() => state.hub.lock().await.cleanup(Instant::now()),
                }
            }
        });
        let mut server_shutdown = shutdown.subscribe();
        tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                app.into_make_service_with_connect_info::<ClientAddress>(),
            )
            .with_graceful_shutdown(async move {
                let _ = server_shutdown.changed().await;
            })
            .await;
        });

        let mut secure_shutdown = shutdown.subscribe();
        tokio::spawn(async move {
            let _ = axum::serve(
                secure_listener,
                secure_app.into_make_service_with_connect_info::<ClientAddress>(),
            )
            .with_graceful_shutdown(async move {
                let _ = secure_shutdown.changed().await;
            })
            .await;
        });

        Ok(Self { info, shutdown })
    }

    pub fn info(&self) -> &RuntimeInfo {
        &self.info
    }

    pub fn current_info(&self) -> RuntimeInfo {
        runtime_info(&self.info)
    }
}

fn runtime_info(info: &RuntimeInfo) -> RuntimeInfo {
    let port = info
        .origin
        .rsplit(':')
        .next()
        .expect("local origin has a port");
    RuntimeInfo {
        origin: info.origin.clone(),
        network_urls: interface_addresses()
            .iter()
            .map(|ip| format!("http://{ip}:{port}"))
            .collect(),
        protocol_version: PROTOCOL_VERSION,
        tls_port: info.tls_port,
        certificate: info.certificate.clone(),
    }
}

impl Drop for LocalService {
    fn drop(&mut self) {
        let _ = self.shutdown.send(true);
    }
}

struct ServiceState {
    hub: Mutex<Hub>,
    info: RuntimeInfo,
    slots: Arc<Semaphore>,
    shutdown: watch::Receiver<bool>,
}

fn request_allowed(_state: &ServiceState, address: SocketAddr, headers: &HeaderMap) -> bool {
    let host = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.split(':').next());
    is_local_address(address.ip())
        && host.is_some_and(|host| {
            matches!(host, "localhost" | "127.0.0.1")
                || host
                    .parse()
                    .ok()
                    .is_some_and(|ip| interface_addresses().contains(&ip))
        })
        && !headers.contains_key("forwarded")
        && !headers.contains_key("x-forwarded-for")
}

async fn pair_page(
    State(state): State<Arc<ServiceState>>,
    ConnectInfo(ClientAddress(address)): ConnectInfo<ClientAddress>,
    headers: HeaderMap,
) -> Response {
    if !request_allowed(&state, address, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    (
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CONTENT_SECURITY_POLICY, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"),
        ],
        Html(include_str!("pair.html")),
    )
        .into_response()
}

async fn config(
    State(state): State<Arc<ServiceState>>,
    ConnectInfo(ClientAddress(address)): ConnectInfo<ClientAddress>,
    headers: HeaderMap,
) -> Response {
    if !request_allowed(&state, address, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = Json(
        serde_json::json!({"discovery":true,"urls":runtime_info(&state.info).network_urls,"tlsPort":state.info.tls_port,"certificate":state.info.certificate}),
    )
    .into_response();
    if let Some(origin) = headers
        .get(header::ORIGIN)
        .filter(|origin| origin.to_str().is_ok_and(origin_allowed))
    {
        response
            .headers_mut()
            .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin.clone());
        response
            .headers_mut()
            .insert(header::VARY, header::HeaderValue::from_static("Origin"));
    }
    response
}

async fn upgrade(
    State(state): State<Arc<ServiceState>>,
    ConnectInfo(ClientAddress(address)): ConnectInfo<ClientAddress>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let valid_origin = headers
        .get(header::ORIGIN)
        .and_then(|origin| origin.to_str().ok())
        .is_some_and(origin_allowed);
    if !request_allowed(&state, address, &headers) || !valid_origin {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(slot) = state.slots.clone().try_acquire_owned() else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    ws.max_message_size(MAX_MESSAGE_BYTES)
        .max_frame_size(MAX_MESSAGE_BYTES)
        .on_upgrade(move |socket| async move {
            let _slot = slot;
            session(socket, state, address).await;
        })
}

async fn plaintext_upgrade(
    state: State<Arc<ServiceState>>,
    address: ConnectInfo<ClientAddress>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    // The browser development harness is the only unencrypted signaling client.
    if !cfg!(debug_assertions) || !address.0 .0.ip().is_loopback() {
        return StatusCode::FORBIDDEN.into_response();
    }
    upgrade(state, address, headers, ws).await
}

async fn session(mut socket: WebSocket, state: Arc<ServiceState>, address: SocketAddr) {
    let Ok(Some(Ok(Message::Text(text)))) = timeout(Duration::from_secs(5), socket.recv()).await
    else {
        return;
    };
    let Ok(hello @ ClientMessage::Hello { .. }) = ClientMessage::parse(&text) else {
        return;
    };
    let (messages, mut outgoing) = mpsc::channel::<ServerMessage>(32);
    let (stop, mut stopped) = watch::channel(false);
    let Ok(key) = state
        .hub
        .lock()
        .await
        .register(hello, Output { messages, stop })
    else {
        return;
    };
    let mut shutdown = state.shutdown.clone();
    let mut heartbeat = interval(Duration::from_secs(15));
    let mut alive = true;
    let mut count = 0;
    let mut window = Instant::now();

    loop {
        tokio::select! {
            _ = shutdown.changed() => break,
            _ = stopped.changed() => break,
            _ = heartbeat.tick() => {
                if !alive { break; }
                alive = false;
                if !matches!(timeout(Duration::from_secs(5), socket.send(Message::Ping(Vec::new().into()))).await, Ok(Ok(()))) { break; }
            }
            message = outgoing.recv() => {
                let Some(message) = message else { break; };
                let Ok(text) = serde_json::to_string(&message) else { break; };
                if !matches!(timeout(Duration::from_secs(5), socket.send(Message::Text(text.into()))).await, Ok(Ok(()))) { break; }
            }
            message = socket.recv() => {
                match message {
                    Some(Ok(Message::Text(text))) => {
                        if window.elapsed() >= Duration::from_secs(10) {
                            window = Instant::now();
                            count = 0;
                        }
                        count += 1;
                        if count > 150 { break; }
                        let result = match ClientMessage::parse(&text) {
                            Ok(message) => state.hub.lock().await.handle(key, address.ip(), message),
                            Err(error) => Err(error),
                        };
                        if let Err(error) = result { state.hub.lock().await.error(key.id, error); }
                    }
                    Some(Ok(Message::Pong(_))) => alive = true,
                    Some(Ok(Message::Ping(_))) => {},
                    _ => break,
                }
            }
        }
    }
    state.hub.lock().await.close(key);
    let _ = timeout(Duration::from_secs(1), socket.close()).await;
}
