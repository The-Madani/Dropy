use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use serde::{Deserialize, Serialize};

use crate::Result;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Signal {
    pub transport: String,
    pub session: String,
    pub addresses: Vec<SocketAddr>,
    pub certificate: Vec<u8>,
}

impl Signal {
    pub fn validate(&self) -> Result<()> {
        if self.transport != "dropy-tls-v1" || uuid::Uuid::parse_str(&self.session).is_err() {
            return Err("The other device does not support Dropy's native TLS transport.".into());
        }
        if self.addresses.is_empty()
            || self.addresses.len() > 8
            || self
                .addresses
                .iter()
                .any(|address| address.port() == 0 || !local_ip(address.ip()))
        {
            return Err(
                "The native peer must advertise at most eight local IPv4 addresses.".into(),
            );
        }
        if self.certificate.is_empty() || self.certificate.len() > 4096 {
            return Err("The native peer certificate has an invalid size.".into());
        }
        Ok(())
    }
}

pub(crate) fn local_ip(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(ip) if ip.is_loopback() || ip.is_private() || ip.is_link_local())
}

pub(crate) fn addresses(port: u16) -> Result<Vec<SocketAddr>> {
    let mut addresses: Vec<_> = if_addrs::get_if_addrs()
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|interface| interface.ip())
        .filter(|ip| local_ip(*ip) && !ip.is_loopback())
        .map(|ip| SocketAddr::new(ip, port))
        .collect();
    addresses.sort();
    addresses.dedup();
    addresses.truncate(8);
    if addresses.is_empty() {
        addresses.push(SocketAddr::new(Ipv4Addr::LOCALHOST.into(), port));
    }
    Ok(addresses)
}
