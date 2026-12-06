use std::{
    net::Ipv4Addr,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Duration,
};

use rustls::pki_types::ServerName;
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{mpsc, oneshot, Mutex},
    task::AbortHandle,
    time::timeout,
};
use tokio_rustls::{TlsAcceptor, TlsConnector, TlsStream};

use crate::{identity::Identity, signal, Result, Signal};

pub const MAX_FRAME_SIZE: usize = 65_536;
pub const QUEUE_CAPACITY: usize = 8;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(25);

#[derive(Debug, PartialEq)]
pub enum Message {
    Text(String),
    Binary(Vec<u8>),
}

impl Message {
    pub fn from_packet(packet: &[u8]) -> Result<Self> {
        if packet.len() > MAX_FRAME_SIZE + 1 || packet.is_empty() {
            return Err("The native message exceeds the frame limit.".into());
        }
        match packet[0] {
            0 => String::from_utf8(packet[1..].to_vec())
                .map(Self::Text)
                .map_err(|_| "The native text frame is not UTF-8.".into()),
            1 => Ok(Self::Binary(packet[1..].to_vec())),
            _ => Err("The native frame has an unknown message type.".into()),
        }
    }

    pub fn into_packet(self) -> Vec<u8> {
        let (kind, bytes) = match self {
            Self::Text(text) => (0, text.into_bytes()),
            Self::Binary(bytes) => (1, bytes),
        };
        let mut packet = Vec::with_capacity(bytes.len() + 1);
        packet.push(kind);
        packet.extend(bytes);
        packet
    }
}

#[derive(Debug)]
pub enum Event {
    Signal(Signal),
    Open(String),
    Message(Message),
    Error(String),
}

impl Event {
    pub fn into_packet(self) -> Result<Vec<u8>> {
        let (kind, bytes) = match self {
            Self::Signal(signal) => (
                2,
                serde_json::to_vec(&signal).map_err(|error| error.to_string())?,
            ),
            Self::Open(code) => (3, code.into_bytes()),
            Self::Message(message) => return Ok(message.into_packet()),
            Self::Error(error) => (4, error.into_bytes()),
        };
        let mut packet = vec![kind];
        packet.extend(bytes);
        Ok(packet)
    }
}

struct Outgoing {
    message: Message,
    written: oneshot::Sender<Result<()>>,
}

pub struct Peer {
    signals: mpsc::Sender<Signal>,
    outgoing: mpsc::Sender<Outgoing>,
    events: Mutex<mpsc::Receiver<Event>>,
    connected: Arc<AtomicBool>,
    signal_received: AtomicBool,
    task: AbortHandle,
}

impl Peer {
    pub async fn start(initiator: bool) -> Result<Self> {
        Self::start_with_identity(initiator, Arc::new(Identity::new()?)).await
    }

    pub async fn start_with_identity(initiator: bool, identity: Arc<Identity>) -> Result<Self> {
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0))
            .await
            .map_err(|error| error.to_string())?;
        let signal = Signal {
            transport: "dropy-tls-v1".into(),
            session: uuid::Uuid::new_v4().to_string(),
            addresses: signal::addresses(
                listener
                    .local_addr()
                    .map_err(|error| error.to_string())?
                    .port(),
            )?,
            certificate: identity.certificate.as_ref().to_vec(),
        };
        let (events_tx, events_rx) = mpsc::channel(QUEUE_CAPACITY);
        events_tx
            .send(Event::Signal(signal))
            .await
            .map_err(|_| "The native event receiver closed.")?;
        let (signals_tx, mut signals_rx) = mpsc::channel::<Signal>(1);
        let (outgoing_tx, outgoing_rx) = mpsc::channel(QUEUE_CAPACITY);
        let connected = Arc::new(AtomicBool::new(false));
        let task_connected = connected.clone();
        let task = tokio::spawn(async move {
            let result = async {
                let remote = timeout(CONNECT_TIMEOUT, signals_rx.recv())
                    .await
                    .map_err(|_| "The native peer did not exchange connection details in time.")?
                    .ok_or("The native peer closed before connecting.")?;
                let stream = timeout(
                    CONNECT_TIMEOUT,
                    connect(initiator, listener, &identity, &remote),
                )
                .await
                .map_err(|_| {
                    "Could not connect directly. Check the local network and firewall."
                })??;
                // Rustls validates both chains and signatures. Additionally pin the exact
                // leaf certificate, rather than trusting any child of the supplied anchor.
                let (_, connection) = stream.get_ref();
                if connection
                    .peer_certificates()
                    .and_then(|certs| certs.first())
                    .map(|cert| cert.as_ref())
                    != Some(remote.certificate.as_slice())
                    || connection.alpn_protocol() != Some(b"dropy-v1".as_slice())
                {
                    return Err("The native peer certificate or protocol did not match.".into());
                }
                task_connected.store(true, Ordering::Release);
                events_tx
                    .send(Event::Open(identity.verification(&remote.certificate)))
                    .await
                    .map_err(|_| "The native event receiver closed.")?;
                let (reader, writer) = tokio::io::split(stream);
                tokio::select! {
                    result = read_messages(reader, &events_tx) => result,
                    result = write_messages(writer, outgoing_rx) => result,
                }
            }
            .await;
            task_connected.store(false, Ordering::Release);
            if let Err(error) = result {
                let _ = events_tx.send(Event::Error(error)).await;
            }
        });
        Ok(Self {
            signals: signals_tx,
            outgoing: outgoing_tx,
            events: Mutex::new(events_rx),
            connected,
            signal_received: AtomicBool::new(false),
            task: task.abort_handle(),
        })
    }

    pub fn handle_signal(&self, signal: Signal) -> Result<()> {
        signal.validate()?;
        if self.signal_received.swap(true, Ordering::AcqRel) {
            return Err("The native connection already received its peer details.".into());
        }
        self.signals
            .try_send(signal)
            .map_err(|_| "The native connection already received its peer details.".into())
    }

    pub async fn next_event(&self) -> Option<Event> {
        self.events.lock().await.recv().await
    }

    pub async fn send(&self, message: Message) -> Result<()> {
        if !self.connected.load(Ordering::Acquire) {
            return Err("The native connection is not open.".into());
        }
        let packet = message.into_packet();
        let message = Message::from_packet(&packet)?;
        let (written, completion) = oneshot::channel();
        self.outgoing
            .try_send(Outgoing { message, written })
            .map_err(|_| "The native outgoing queue is full or closed.")?;
        completion
            .await
            .map_err(|_| "The native connection closed while writing.".to_string())?
    }

    pub fn close(&self) {
        self.connected.store(false, Ordering::Release);
        self.task.abort();
    }
}

impl Drop for Peer {
    fn drop(&mut self) {
        self.close();
    }
}

async fn connect(
    initiator: bool,
    listener: TcpListener,
    identity: &Identity,
    remote: &Signal,
) -> Result<TlsStream<TcpStream>> {
    if initiator {
        let connector = TlsConnector::from(Arc::new(identity.client_config(&remote.certificate)?));
        for address in &remote.addresses {
            let attempt = async {
                let socket = TcpStream::connect(address)
                    .await
                    .map_err(|error| error.to_string())?;
                socket
                    .set_nodelay(true)
                    .map_err(|error| error.to_string())?;
                connector
                    .connect(
                        ServerName::try_from("dropy.local").expect("a valid DNS name"),
                        socket,
                    )
                    .await
                    .map(TlsStream::Client)
                    .map_err(|error| error.to_string())
            };
            if let Ok(Ok(stream)) = timeout(Duration::from_secs(3), attempt).await {
                return Ok(stream);
            }
        }
        Err("Could not establish an authenticated native connection to the local peer.".into())
    } else {
        let acceptor = TlsAcceptor::from(Arc::new(identity.server_config(&remote.certificate)?));
        // Unrelated LAN clients cannot hold an unbounded number of TLS handshakes open.
        for _ in 0..8 {
            let (socket, address) = listener.accept().await.map_err(|error| error.to_string())?;
            if !signal::local_ip(address.ip()) {
                continue;
            }
            socket
                .set_nodelay(true)
                .map_err(|error| error.to_string())?;
            if let Ok(Ok(stream)) = timeout(Duration::from_secs(3), acceptor.accept(socket)).await {
                return Ok(TlsStream::Server(stream));
            }
        }
        Err("The native peer could not authenticate within the connection limit.".into())
    }
}

async fn read_messages(
    mut reader: impl AsyncRead + Unpin,
    events: &mpsc::Sender<Event>,
) -> Result<()> {
    loop {
        let size = reader
            .read_u32()
            .await
            .map_err(|_| "The direct connection was interrupted.")? as usize;
        if size == 0 || size > MAX_FRAME_SIZE + 1 {
            return Err("The native peer sent an oversized or empty frame.".into());
        }
        let mut packet = vec![0; size];
        reader
            .read_exact(&mut packet)
            .await
            .map_err(|_| "The direct connection was interrupted.")?;
        let message = Message::from_packet(&packet)?;
        events
            .send(Event::Message(message))
            .await
            .map_err(|_| "The native event receiver closed.")?;
    }
}

async fn write_messages(
    mut writer: impl AsyncWrite + Unpin,
    mut outgoing: mpsc::Receiver<Outgoing>,
) -> Result<()> {
    while let Some(outgoing) = outgoing.recv().await {
        let packet = outgoing.message.into_packet();
        let result = timeout(Duration::from_secs(15), async {
            writer.write_u32(packet.len() as u32).await?;
            writer.write_all(&packet).await?;
            writer.flush().await
        })
        .await
        .map_err(|_| "The native peer stopped reading file data.".to_string())
        .and_then(|result| {
            result.map_err(|_| "The direct connection was interrupted while sending.".to_string())
        });
        let failed = result.is_err();
        let _ = outgoing.written.send(result);
        if failed {
            return Err("The direct connection was interrupted while sending.".into());
        }
    }
    Ok(())
}
