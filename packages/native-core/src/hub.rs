use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rand::{rngs::OsRng, Rng, RngCore};
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

use crate::protocol::{ClientMessage, Device, ServerMessage};

const INVITATION_LIFETIME: Duration = Duration::from_secs(120);
const REQUEST_LIFETIME: Duration = Duration::from_secs(60);
const RESUME_LIFETIME: Duration = Duration::from_secs(120);
const MAX_CLIENTS: usize = 64;
const MAX_PENDING: usize = 128;

#[derive(Clone, Copy)]
pub struct ClientKey {
    pub id: Uuid,
    generation: Uuid,
}

pub struct Output {
    pub messages: mpsc::Sender<ServerMessage>,
    pub stop: watch::Sender<bool>,
}

struct Client {
    device: Device,
    generation: Uuid,
    resume: String,
    output: Output,
    discoverable: bool,
    disconnected: Option<Instant>,
    peers: HashSet<Uuid>,
}

struct Invitation {
    owner: Uuid,
    code: String,
    expires: Instant,
}

struct Request {
    from: Uuid,
    to: Uuid,
    expires: Instant,
}

#[derive(Default)]
pub struct Hub {
    clients: HashMap<Uuid, Client>,
    invitations: HashMap<String, Invitation>,
    pending: HashMap<Uuid, Request>,
    attempts: HashMap<IpAddr, (u8, Instant)>,
}

impl Hub {
    pub fn register(
        &mut self,
        hello: ClientMessage,
        output: Output,
    ) -> Result<ClientKey, &'static str> {
        let ClientMessage::Hello {
            name,
            kind,
            resume,
            discoverable,
            ..
        } = hello
        else {
            return Err("Identify this device before connecting.");
        };
        let now = Instant::now();
        self.cleanup(now);

        let previous = resume.and_then(|token| {
            self.clients
                .iter()
                .find_map(|(id, client)| (client.resume == token).then_some(*id))
        });
        let generation = Uuid::new_v4();

        let id = if let Some(id) = previous {
            let client = self.clients.get_mut(&id).expect("session was found above");
            let _ = client.output.stop.send(true);
            client.output = output;
            client.generation = generation;
            client.disconnected = None;
            client.device.name = name;
            client.device.kind = kind;
            client.discoverable = discoverable;
            id
        } else {
            if self.clients.len() >= MAX_CLIENTS {
                return Err("This local connection service is full. Try again shortly.");
            }
            let id = Uuid::new_v4();
            self.clients.insert(
                id,
                Client {
                    device: Device { id, name, kind },
                    generation,
                    resume: random_token(),
                    output,
                    discoverable,
                    disconnected: None,
                    peers: HashSet::new(),
                },
            );
            id
        };

        let client = &self.clients[&id];
        self.send(
            id,
            ServerMessage::Welcome {
                device: client.device.clone(),
                resume: client.resume.clone(),
                discovery: true,
            },
        );
        self.broadcast();
        Ok(ClientKey { id, generation })
    }

    pub fn handle(
        &mut self,
        key: ClientKey,
        ip: IpAddr,
        message: ClientMessage,
    ) -> Result<(), &'static str> {
        if !self.is_current(key) {
            return Err("This connection session has ended.");
        }
        let now = Instant::now();
        self.cleanup(now);

        match message {
            ClientMessage::Hello { .. } => {}
            ClientMessage::Update { name, discoverable } => {
                let client = self.clients.get_mut(&key.id).expect("current session");
                client.device.name = name;
                client.discoverable = discoverable;
                self.broadcast();
            }
            ClientMessage::Invite => {
                self.invitations
                    .retain(|_, invitation| invitation.owner != key.id);
                let code = loop {
                    let code = rand::thread_rng()
                        .gen_range(10_000_000..100_000_000)
                        .to_string();
                    if self
                        .invitations
                        .values()
                        .all(|invitation| invitation.code != code)
                    {
                        break code;
                    }
                };
                let token = random_token();
                self.invitations.insert(
                    token.clone(),
                    Invitation {
                        owner: key.id,
                        code: code.clone(),
                        expires: now + INVITATION_LIFETIME,
                    },
                );
                let expires = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64
                    + INVITATION_LIFETIME.as_millis() as u64;
                self.send(
                    key.id,
                    ServerMessage::Invite {
                        token,
                        code,
                        expires,
                    },
                );
            }
            ClientMessage::Join { credential } => {
                let attempt = self
                    .attempts
                    .entry(ip)
                    .or_insert((0, now + Duration::from_secs(60)));
                if attempt.1 <= now {
                    *attempt = (0, now + Duration::from_secs(60));
                }
                attempt.0 = attempt.0.saturating_add(1);
                if attempt.0 > 5 {
                    return Err("Too many attempts. Please wait one minute.");
                }
                let invitation = self.invitations.iter().find_map(|(token, invitation)| {
                    ((token == &credential || invitation.code == credential)
                        && invitation.owner != key.id
                        && invitation.expires > now)
                        .then_some((token.clone(), invitation.owner))
                });
                let Some((token, owner)) = invitation else {
                    return Err("This code is invalid or expired.");
                };
                self.invitations.remove(&token);
                self.request_pair(key.id, owner, now)?;
            }
            ClientMessage::Request { target } => {
                if !self.clients[&key.id].discoverable
                    || !self
                        .clients
                        .get(&target)
                        .is_some_and(|client| client.discoverable)
                {
                    return Err("Use a pairing code to connect.");
                }
                self.request_pair(key.id, target, now)?;
            }
            ClientMessage::Answer { request_id, accept } => {
                let Some(request) = self.pending.get(&request_id) else {
                    return Err("This request expired.");
                };
                if request.to != key.id || request.expires <= now {
                    return Err("This request expired.");
                }
                let from = request.from;
                self.pending.remove(&request_id);
                let Some(source) = self
                    .clients
                    .get(&from)
                    .filter(|client| client.disconnected.is_none())
                else {
                    return Err("The other device went offline.");
                };
                if !accept {
                    self.error(from, "The other device declined the connection.");
                    return Ok(());
                }
                let source_device = source.device.clone();
                let target_device = self.clients[&key.id].device.clone();
                self.clients
                    .get_mut(&from)
                    .expect("source exists")
                    .peers
                    .insert(key.id);
                self.clients
                    .get_mut(&key.id)
                    .expect("target exists")
                    .peers
                    .insert(from);
                self.send(
                    from,
                    ServerMessage::Paired {
                        device: target_device,
                        initiator: true,
                    },
                );
                self.send(
                    key.id,
                    ServerMessage::Paired {
                        device: source_device,
                        initiator: false,
                    },
                );
            }
            ClientMessage::Signal { target, data } => {
                if !self.clients[&key.id].peers.contains(&target) {
                    return Err("Pair with this device first.");
                }
                self.send(target, ServerMessage::Signal { from: key.id, data });
            }
            ClientMessage::Disconnect { target } => {
                self.clients
                    .get_mut(&key.id)
                    .expect("current session")
                    .peers
                    .remove(&target);
                if let Some(target_client) = self.clients.get_mut(&target) {
                    target_client.peers.remove(&key.id);
                }
                self.send(target, ServerMessage::Disconnected { id: key.id });
            }
        }
        Ok(())
    }

    fn request_pair(&mut self, from: Uuid, to: Uuid, now: Instant) -> Result<(), &'static str> {
        let Some(target) = self
            .clients
            .get(&to)
            .filter(|client| client.disconnected.is_none())
        else {
            return Err("This device is not available.");
        };
        if from == to || self.clients[&from].peers.contains(&to) {
            return Err("This device is already paired.");
        }
        if self.pending.len() >= MAX_PENDING {
            return Err("Too many connection requests. Try again shortly.");
        }
        if self
            .pending
            .values()
            .any(|request| request.from == from && request.to == to)
        {
            return Err("A connection request is already waiting.");
        }
        let target_device = target.device.clone();
        let source_device = self.clients[&from].device.clone();
        let request_id = Uuid::new_v4();
        self.pending.insert(
            request_id,
            Request {
                from,
                to,
                expires: now + REQUEST_LIFETIME,
            },
        );
        self.send(
            to,
            ServerMessage::Request {
                request_id,
                device: source_device,
            },
        );
        self.send(
            from,
            ServerMessage::Requested {
                device: target_device,
            },
        );
        Ok(())
    }

    pub fn error(&self, id: Uuid, message: &str) {
        self.send(
            id,
            ServerMessage::Error {
                message: message.to_owned(),
            },
        );
    }

    fn send(&self, id: Uuid, message: ServerMessage) {
        if let Some(client) = self
            .clients
            .get(&id)
            .filter(|client| client.disconnected.is_none())
        {
            if client.output.messages.try_send(message).is_err() {
                // A slow peer must not create an unbounded signaling queue.
                let _ = client.output.stop.send(true);
            }
        }
    }

    fn broadcast(&self) {
        for (id, client) in &self.clients {
            if client.disconnected.is_some() {
                continue;
            }
            let devices = if client.discoverable {
                self.clients
                    .values()
                    .filter(|other| {
                        other.device.id != *id && other.discoverable && other.disconnected.is_none()
                    })
                    .map(|other| other.device.clone())
                    .collect()
            } else {
                Vec::new()
            };
            self.send(*id, ServerMessage::Devices { devices });
        }
    }

    pub fn close(&mut self, key: ClientKey) {
        if self.is_current(key) {
            self.clients
                .get_mut(&key.id)
                .expect("current session")
                .disconnected = Some(Instant::now());
            self.broadcast();
        }
    }

    fn is_current(&self, key: ClientKey) -> bool {
        self.clients.get(&key.id).is_some_and(|client| {
            client.generation == key.generation && client.disconnected.is_none()
        })
    }

    pub fn cleanup(&mut self, now: Instant) {
        self.invitations
            .retain(|_, invitation| invitation.expires > now);
        self.attempts.retain(|_, (_, deadline)| *deadline > now);
        self.pending.retain(|_, request| request.expires > now);

        let expired: Vec<_> = self
            .clients
            .iter()
            .filter_map(|(id, client)| {
                client
                    .disconnected
                    .filter(|time| now.saturating_duration_since(*time) >= RESUME_LIFETIME)
                    .map(|_| *id)
            })
            .collect();
        for id in expired {
            if let Some(client) = self.clients.remove(&id) {
                for peer in client.peers {
                    if let Some(other) = self.clients.get_mut(&peer) {
                        other.peers.remove(&id);
                    }
                    self.send(peer, ServerMessage::Disconnected { id });
                }
            }
            self.invitations
                .retain(|_, invitation| invitation.owner != id);
            self.pending
                .retain(|_, request| request.from != id && request.to != id);
        }
    }
}

fn random_token() -> String {
    let mut bytes = [0_u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
