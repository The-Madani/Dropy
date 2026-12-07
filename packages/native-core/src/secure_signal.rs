//! Encrypted coordinator bootstrap with invitation/session certificate pins.
//!
//! The public HTTP endpoint exposes only a TLS port and public certificate. QR links
//! pin that certificate; manual first contact uses TOFU and still requires comparing
//! the direct peers' security codes. No credentials are sent before TLS is established.

use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::Arc,
    time::Duration,
};

use dropy_transport::Identity;
use rustls::pki_types::ServerName;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    time::timeout,
};
use tokio_rustls::{client::TlsStream, TlsConnector};
use tokio_tungstenite::{
    client_async_with_config,
    tungstenite::{client::IntoClientRequest, http::HeaderValue, protocol::WebSocketConfig},
    WebSocketStream,
};

pub type SignalSocket = WebSocketStream<TlsStream<TcpStream>>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    tls_port: u16,
    certificate: Vec<u8>,
}

pub fn fingerprint(certificate: &[u8]) -> String {
    Sha256::digest(certificate)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn endpoint(origin: &str) -> Result<(String, SocketAddr), String> {
    let uri: tokio_tungstenite::tungstenite::http::Uri = origin
        .parse()
        .map_err(|_| "Invalid local coordinator address.")?;
    let host = uri.host().ok_or("The local coordinator has no host.")?;
    if uri
        .authority()
        .is_some_and(|authority| authority.as_str().contains('@'))
    {
        return Err("Do not include a password in a local device address.".into());
    }
    let ip: IpAddr = if host == "localhost" {
        Ipv4Addr::LOCALHOST.into()
    } else {
        host.trim_matches(['[', ']'])
            .parse()
            .map_err(|_| "Use a numeric local network address.")?
    };
    if uri.scheme_str() != Some("http")
        || !crate::network::is_local_address(ip)
        || uri
            .path_and_query()
            .is_some_and(|path| path.as_str() != "/")
    {
        return Err("Use a local HTTP address without a path, query or password.".into());
    }
    let address = SocketAddr::new(ip, uri.port_u16().unwrap_or(80));
    Ok((
        uri.authority().ok_or("Missing local host.")?.to_string(),
        address,
    ))
}

pub async fn connect(
    origin: &str,
    expected: Option<&str>,
) -> Result<(SignalSocket, String), String> {
    timeout(Duration::from_secs(12), connect_inner(origin, expected))
        .await
        .map_err(|_| {
            "Could not reach the local device. Check its address, network and firewall.".to_string()
        })?
}

async fn connect_inner(
    origin: &str,
    expected: Option<&str>,
) -> Result<(SignalSocket, String), String> {
    let (host, address) = endpoint(origin)?;
    let mut bootstrap = TcpStream::connect(address)
        .await
        .map_err(|error| error.to_string())?;
    bootstrap
        .write_all(
            format!("GET /api/config HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
                .as_bytes(),
        )
        .await
        .map_err(|error| error.to_string())?;
    let mut response = Vec::new();
    bootstrap
        .take(24 * 1024 + 1)
        .read_to_end(&mut response)
        .await
        .map_err(|error| error.to_string())?;
    if response.len() > 24 * 1024 || !response.starts_with(b"HTTP/1.1 200 ") {
        return Err("The other app did not provide encrypted connection details. Update Dropy on both devices.".into());
    }
    let body = response
        .windows(4)
        .position(|bytes| bytes == b"\r\n\r\n")
        .ok_or("Invalid coordinator response.")?
        + 4;
    let config: Bootstrap = serde_json::from_slice(&response[body..])
        .map_err(|_| "The other app uses an incompatible connection service.")?;
    if config.tls_port == 0 || config.certificate.is_empty() || config.certificate.len() > 4096 {
        return Err("Invalid encrypted coordinator configuration.".into());
    }
    let actual = fingerprint(&config.certificate);
    if expected.is_some_and(|pin| pin != actual) {
        return Err(
            "The coordinator certificate changed. Verify the other device and pair again.".into(),
        );
    }
    let socket = TcpStream::connect(SocketAddr::new(address.ip(), config.tls_port))
        .await
        .map_err(|error| error.to_string())?;
    socket
        .set_nodelay(true)
        .map_err(|error| error.to_string())?;
    let connector = TlsConnector::from(Arc::new(Identity::coordinator_client_config(
        &config.certificate,
    )?));
    let tls = connector
        .connect(
            ServerName::try_from("dropy.local").expect("valid hostname"),
            socket,
        )
        .await
        .map_err(|error| error.to_string())?;
    if tls
        .get_ref()
        .1
        .peer_certificates()
        .and_then(|certificates| certificates.first())
        .map(|cert| cert.as_ref())
        != Some(config.certificate.as_slice())
    {
        return Err("The encrypted coordinator certificate did not match its pin.".into());
    }
    let mut request = format!(
        "wss://{}/signal",
        SocketAddr::new(address.ip(), config.tls_port)
    )
    .into_client_request()
    .map_err(|error| error.to_string())?;
    request
        .headers_mut()
        .insert("Origin", HeaderValue::from_static("tauri://localhost"));
    let limits = WebSocketConfig::default()
        .max_message_size(Some(65536))
        .max_frame_size(Some(65536))
        .write_buffer_size(0)
        .max_write_buffer_size(128 * 1024);
    let (stream, _) = client_async_with_config(request, tls, Some(limits))
        .await
        .map_err(|error| error.to_string())?;
    Ok((stream, actual))
}

#[cfg(test)]
mod tests {
    use super::*;
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::tungstenite::Message;

    #[tokio::test]
    async fn exchanges_signaling_over_tls_and_rejects_a_changed_pin() {
        let service = crate::LocalService::start().await.unwrap();
        let pin = fingerprint(&service.info().certificate);
        let (mut socket, actual) = connect(&service.info().origin, Some(&pin)).await.unwrap();
        assert_eq!(pin, actual);
        assert_eq!(
            socket.get_ref().get_ref().1.protocol_version(),
            Some(rustls::ProtocolVersion::TLSv1_3)
        );
        socket
            .send(Message::Text(
                r#"{"type":"hello","version":1,"name":"گوشی","kind":"phone","discoverable":true}"#
                    .into(),
            ))
            .await
            .unwrap();
        loop {
            if let Message::Text(message) = socket.next().await.unwrap().unwrap() {
                let value: serde_json::Value = serde_json::from_str(&message).unwrap();
                if value["type"] == "welcome" {
                    assert_eq!(value["device"]["name"], "گوشی");
                    break;
                }
            }
        }
        assert!(connect(&service.info().origin, Some(&"0".repeat(64)))
            .await
            .err()
            .unwrap()
            .contains("certificate changed"));
        assert!(connect("http://8.8.8.8", None).await.is_err());
        assert!(connect("http://192.168.1.2/other", None).await.is_err());
    }
}
