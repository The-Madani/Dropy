use std::collections::BTreeSet;
use std::net::{IpAddr, Ipv4Addr};

pub fn is_local_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        IpAddr::V6(ip) => {
            if let Some(ip) = ip.to_ipv4_mapped() {
                return is_local_address(IpAddr::V4(ip));
            }
            let first = ip.segments()[0];
            ip.is_loopback() || first & 0xfe00 == 0xfc00 || first & 0xffc0 == 0xfe80
        }
    }
}

pub fn interface_addresses() -> BTreeSet<Ipv4Addr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|interface| match interface.ip() {
            IpAddr::V4(ip) if is_local_address(IpAddr::V4(ip)) && !ip.is_loopback() => Some(ip),
            _ => None,
        })
        .collect()
}

pub fn origin_allowed(origin: &str) -> bool {
    matches!(
        origin,
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) || (cfg!(debug_assertions)
        && (matches!(origin, "http://localhost:5173" | "http://127.0.0.1:5173")
            || std::env::var("DROPY_DEV_ORIGIN").is_ok_and(|allowed| allowed == origin)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_local_interfaces_but_not_public_or_unspecified_addresses() {
        for address in [
            "127.0.0.1",
            "192.168.1.10",
            "10.0.0.2",
            "172.16.0.2",
            "169.254.1.2",
            "::1",
            "fd00::1",
            "fe80::1",
            "::ffff:192.168.1.10",
        ] {
            assert!(is_local_address(address.parse().unwrap()), "{address}");
        }
        for address in [
            "0.0.0.0",
            "8.8.8.8",
            "172.32.0.1",
            "::",
            "2001:4860:4860::8888",
        ] {
            assert!(!is_local_address(address.parse().unwrap()), "{address}");
        }
    }

    #[test]
    fn permits_only_the_packaged_app_and_explicit_development_origins() {
        assert!(origin_allowed("tauri://localhost"));
        assert!(!origin_allowed("https://untrusted.example"));
        assert!(!origin_allowed("null"));
        assert!(!origin_allowed("http://localhost.untrusted.example:5173"));
    }
}
