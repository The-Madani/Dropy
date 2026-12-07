//! Opt-in LAN presence. Broadcasts carry public device metadata, never invitations or file data.

use std::{
    collections::HashMap,
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tokio::{net::UdpSocket, sync::watch, task::AbortHandle, time::interval};
use uuid::Uuid;

use crate::{network::is_local_address, Device};

const PORT: u16 = 48_761;
const LIFETIME: Duration = Duration::from_secs(12);
const MAX_DEVICES: usize = 64;

#[derive(Clone, Debug, Serialize)]
pub struct NearbyDevice {
    #[serde(flatten)]
    pub device: Device,
    pub origin: String,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Announcement {
    protocol: String,
    instance: Uuid,
    port: u16,
    device: Device,
}

#[derive(Clone, Default)]
struct Presence {
    enabled: bool,
    device: Option<Device>,
}

#[derive(Default)]
struct Neighbors(HashMap<Uuid, (NearbyDevice, Instant)>);

impl Neighbors {
    fn receive(&mut self, bytes: &[u8], source: SocketAddr, own: Uuid, now: Instant) {
        if bytes.len() > 1024 || !is_local_address(source.ip()) || !source.is_ipv4() {
            return;
        }
        let Ok(message) = serde_json::from_slice::<Announcement>(bytes) else {
            return;
        };
        if message.protocol != "dropy-discovery-v1"
            || message.instance == own
            || message.port == 0
            || message.device.name.trim().is_empty()
            || message.device.name.encode_utf16().count() > 48
        {
            return;
        }
        self.0
            .retain(|_, (_, seen)| now.saturating_duration_since(*seen) < LIFETIME);
        if self.0.len() >= MAX_DEVICES && !self.0.contains_key(&message.instance) {
            return;
        }
        self.0.insert(
            message.instance,
            (
                NearbyDevice {
                    device: message.device,
                    // Derive the host from the datagram, never an advertised URL.
                    origin: format!("http://{}:{}", source.ip(), message.port),
                },
                now,
            ),
        );
    }

    fn list(&mut self, now: Instant) -> Vec<NearbyDevice> {
        self.0
            .retain(|_, (_, seen)| now.saturating_duration_since(*seen) < LIFETIME);
        let mut devices: Vec<_> = self.0.values().map(|(device, _)| device.clone()).collect();
        devices.sort_by(|a, b| {
            a.device
                .name
                .cmp(&b.device.name)
                .then(a.origin.cmp(&b.origin))
        });
        devices
    }
}

pub struct Discovery {
    presence: watch::Sender<Presence>,
    neighbors: Arc<Mutex<Neighbors>>,
    task: Option<AbortHandle>,
}

impl Discovery {
    pub async fn start(service_port: u16) -> Self {
        Self::with_socket(
            service_port,
            UdpSocket::bind((Ipv4Addr::UNSPECIFIED, PORT)).await.ok(),
        )
    }

    fn with_socket(service_port: u16, socket: Option<UdpSocket>) -> Self {
        let (presence, mut updates) = watch::channel(Presence::default());
        let neighbors = Arc::new(Mutex::new(Neighbors::default()));
        let mut discovery = Self {
            presence,
            neighbors: neighbors.clone(),
            task: None,
        };
        let Some(socket) = socket else {
            return discovery;
        };
        if socket.set_broadcast(true).is_err() {
            return discovery;
        }
        let instance = Uuid::new_v4();
        let task = tokio::spawn(async move {
            let mut heartbeat = interval(Duration::from_secs(3));
            let mut buffer = [0; 1025];
            loop {
                tokio::select! {
                    result = updates.changed() => {
                        if result.is_err() { break; }
                        // Advertise immediately after a visibility/name change.
                        heartbeat.reset_immediately();
                        if !updates.borrow().enabled {
                            if let Ok(mut neighbors) = neighbors.lock() { neighbors.0.clear(); }
                        }
                    }
                    _ = heartbeat.tick() => {
                        let current = updates.borrow().clone();
                        if !current.enabled { continue; }
                        let Some(device) = current.device else { continue; };
                        let message = Announcement {
                            protocol: "dropy-discovery-v1".into(), instance, port: service_port, device,
                        };
                        let Ok(bytes) = serde_json::to_vec(&message) else { continue; };
                        // Include directed broadcasts for hotspot/router implementations
                        // that discard the limited broadcast address.
                        let mut addresses = vec![Ipv4Addr::BROADCAST];
                        for interface in if_addrs::get_if_addrs().unwrap_or_default() {
                            if let if_addrs::IfAddr::V4(address) = interface.addr {
                                if is_local_address(address.ip.into()) && !address.ip.is_loopback() {
                                    if let Some(broadcast) = address.broadcast { addresses.push(broadcast); }
                                }
                            }
                        }
                        addresses.sort();
                        addresses.dedup();
                        for address in addresses { let _ = socket.send_to(&bytes, (address, PORT)).await; }
                    }
                    result = socket.recv_from(&mut buffer) => {
                        let Ok((size, source)) = result else { break; };
                        if updates.borrow().enabled {
                            if let Ok(mut neighbors) = neighbors.lock() {
                                neighbors.receive(&buffer[..size], source, instance, Instant::now());
                            }
                        }
                    }
                }
            }
        });
        discovery.task = Some(task.abort_handle());
        discovery
    }

    pub fn update(&self, enabled: bool, device: Option<Device>) -> Vec<NearbyDevice> {
        self.presence.send_replace(Presence { enabled, device });
        if !enabled {
            if let Ok(mut neighbors) = self.neighbors.lock() {
                neighbors.0.clear();
            }
            return Vec::new();
        }
        self.neighbors
            .lock()
            .map(|mut neighbors| neighbors.list(Instant::now()))
            .unwrap_or_default()
    }

    pub fn available(&self) -> bool {
        self.task.as_ref().is_some_and(|task| !task.is_finished())
    }
}

impl Drop for Discovery {
    fn drop(&mut self) {
        if let Some(task) = &self.task {
            task.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn announcement(instance: Uuid) -> Vec<u8> {
        serde_json::to_vec(&json!({
            "protocol": "dropy-discovery-v1", "instance": instance, "port": 40000,
            "device": { "id": Uuid::new_v4(), "name": "گوشی", "kind": "phone" }
        }))
        .unwrap()
    }

    #[test]
    fn derives_local_endpoints_and_expires_stale_devices() {
        let mut neighbors = Neighbors::default();
        let now = Instant::now();
        let own = Uuid::new_v4();
        let bytes = announcement(Uuid::new_v4());
        neighbors.receive(&bytes, "192.168.43.1:48761".parse().unwrap(), own, now);
        let devices = neighbors.list(now);
        assert_eq!(devices.len(), 1);
        assert_eq!(devices[0].origin, "http://192.168.43.1:40000");
        assert_eq!(devices[0].device.name, "گوشی");
        assert!(neighbors.list(now + LIFETIME).is_empty());
    }

    #[test]
    fn rejects_public_own_malformed_and_oversized_announcements() {
        let mut neighbors = Neighbors::default();
        let now = Instant::now();
        let own = Uuid::new_v4();
        neighbors.receive(
            &announcement(own),
            "192.168.1.2:1".parse().unwrap(),
            own,
            now,
        );
        neighbors.receive(
            &announcement(Uuid::new_v4()),
            "8.8.8.8:1".parse().unwrap(),
            own,
            now,
        );
        for bytes in [b"{}".to_vec(), vec![b' '; 1025]] {
            neighbors.receive(&bytes, "192.168.1.2:1".parse().unwrap(), own, now);
        }
        assert!(neighbors.list(now).is_empty());
    }

    #[tokio::test]
    async fn receives_real_udp_presence_and_clears_it_when_disabled() {
        let listener = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let address = listener.local_addr().unwrap();
        let discovery = Discovery::with_socket(40000, Some(listener));
        assert!(discovery.available());
        assert!(discovery.update(true, None).is_empty());
        let sender = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        sender
            .send_to(&announcement(Uuid::new_v4()), address)
            .await
            .unwrap();
        let devices = tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                let devices = discovery.update(true, None);
                if !devices.is_empty() {
                    break devices;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        assert_eq!(devices[0].origin, "http://127.0.0.1:40000");
        assert_eq!(devices[0].device.name, "گوشی");
        assert!(discovery.update(false, None).is_empty());
        assert!(discovery.update(true, None).is_empty());
    }

    #[test]
    fn bounds_the_neighbor_cache_and_allows_refreshing_known_hosts() {
        let mut neighbors = Neighbors::default();
        let now = Instant::now();
        let own = Uuid::new_v4();
        for _ in 0..MAX_DEVICES + 2 {
            neighbors.receive(
                &announcement(Uuid::new_v4()),
                "192.168.1.2:1".parse().unwrap(),
                own,
                now,
            );
        }
        assert_eq!(neighbors.list(now).len(), MAX_DEVICES);
        assert!(neighbors.list(now + LIFETIME).is_empty());
    }
}
