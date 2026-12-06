use std::time::Duration;

use dropy_core::{LocalService, RuntimeInfo};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::{client::IntoClientRequest, http::HeaderValue, Message};
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn next(socket: &mut Socket, kind: &str) -> Value {
    timeout(Duration::from_secs(3), async {
        loop {
            let message = socket
                .next()
                .await
                .expect("connection open")
                .expect("valid frame");
            if let Message::Text(text) = message {
                let value: Value = serde_json::from_str(&text).expect("valid JSON");
                if value["type"] == kind {
                    return value;
                }
            }
        }
    })
    .await
    .expect("expected response before timeout")
}

async fn send(socket: &mut Socket, message: Value) {
    socket
        .send(Message::Text(message.to_string().into()))
        .await
        .expect("send message");
}

async fn connect(info: &RuntimeInfo, name: &str) -> (Socket, Value) {
    let url = format!("{}/signal", info.origin.replace("http://", "ws://"));
    let mut request = url.into_client_request().unwrap();
    request
        .headers_mut()
        .insert("Origin", HeaderValue::from_static("tauri://localhost"));
    let (mut socket, _) = connect_async(request)
        .await
        .expect("connect to embedded service");
    send(
        &mut socket,
        json!({"type":"hello","version":1,"name":name,"kind":"phone","discoverable":true}),
    )
    .await;
    let welcome = next(&mut socket, "welcome").await;
    (socket, welcome)
}

#[tokio::test]
async fn connects_without_node_or_a_fixed_port_and_requires_approval() {
    let service = LocalService::start().await.unwrap();
    assert!(service.info().origin.starts_with("http://127.0.0.1:"));
    let (mut a, first) = connect(service.info(), "Computer").await;
    let (mut b, second) = connect(service.info(), "Phone").await;
    let (mut c, _) = connect(service.info(), "Other phone").await;

    send(&mut a, json!({"type":"signal","target":second["device"]["id"],"data":{"description":"not authorized"}})).await;
    assert!(next(&mut a, "error").await["message"]
        .as_str()
        .unwrap()
        .contains("Pair"));

    send(&mut a, json!({"type":"invite"})).await;
    let invite = next(&mut a, "invite").await;
    assert_eq!(invite["token"].as_str().unwrap().len(), 64);
    assert_eq!(invite["code"].as_str().unwrap().len(), 8);
    send(&mut b, json!({"type":"join","credential":invite["code"]})).await;
    let request = next(&mut a, "request").await;
    assert_eq!(request["device"]["id"], second["device"]["id"]);

    send(
        &mut c,
        json!({"type":"answer","requestId":request["requestId"],"accept":true}),
    )
    .await;
    assert!(next(&mut c, "error").await["message"]
        .as_str()
        .unwrap()
        .contains("expired"));
    send(
        &mut a,
        json!({"type":"answer","requestId":request["requestId"],"accept":true}),
    )
    .await;
    assert_eq!(next(&mut b, "paired").await["initiator"], true);
    assert_eq!(next(&mut a, "paired").await["initiator"], false);

    send(
        &mut b,
        json!({"type":"signal","target":first["device"]["id"],"data":{"description":"authorized"}}),
    )
    .await;
    assert_eq!(
        next(&mut a, "signal").await["data"]["description"],
        "authorized"
    );
    send(&mut c, json!({"type":"join","credential":invite["token"]})).await;
    assert!(next(&mut c, "error").await["message"]
        .as_str()
        .unwrap()
        .contains("invalid or expired"));

    send(
        &mut b,
        json!({"type":"disconnect","target":first["device"]["id"]}),
    )
    .await;
    next(&mut a, "disconnected").await;
    send(
        &mut b,
        json!({"type":"signal","target":first["device"]["id"],"data":{}}),
    )
    .await;
    next(&mut b, "error").await;
}

#[tokio::test]
async fn refuses_foreign_browser_origins() {
    let service = LocalService::start().await.unwrap();
    let url = format!(
        "{}/signal",
        service.info().origin.replace("http://", "ws://")
    );
    let mut request = url.into_client_request().unwrap();
    request.headers_mut().insert(
        "Origin",
        HeaderValue::from_static("https://untrusted.example"),
    );
    let error = connect_async(request)
        .await
        .expect_err("foreign origin must be refused");
    assert!(error.to_string().contains("403"));
}

#[tokio::test]
async fn dropping_the_service_stops_its_connections() {
    let service = LocalService::start().await.unwrap();
    let (mut socket, _) = connect(service.info(), "Phone").await;
    drop(service);
    timeout(Duration::from_secs(3), async {
        loop {
            match socket.next().await {
                None | Some(Err(_)) | Some(Ok(Message::Close(_))) => break,
                _ => {}
            }
        }
    })
    .await
    .expect("service must shut down its sockets");
}

#[tokio::test]
async fn limits_pairing_guesses_and_rejects_forwarded_connections() {
    let service = LocalService::start().await.unwrap();
    let (mut socket, _) = connect(service.info(), "Phone").await;
    for _ in 0..5 {
        send(&mut socket, json!({"type":"join","credential":"12345678"})).await;
        assert!(next(&mut socket, "error").await["message"]
            .as_str()
            .unwrap()
            .contains("invalid or expired"));
    }
    send(&mut socket, json!({"type":"join","credential":"12345678"})).await;
    assert!(next(&mut socket, "error").await["message"]
        .as_str()
        .unwrap()
        .contains("Too many"));

    let url = format!(
        "{}/signal",
        service.info().origin.replace("http://", "ws://")
    );
    let mut request = url.into_client_request().unwrap();
    request
        .headers_mut()
        .insert("Origin", HeaderValue::from_static("tauri://localhost"));
    request
        .headers_mut()
        .insert("X-Forwarded-For", HeaderValue::from_static("192.168.1.2"));
    let error = connect_async(request)
        .await
        .expect_err("proxy cannot establish LAN membership");
    assert!(error.to_string().contains("403"));
}

#[tokio::test]
async fn serves_an_offline_invitation_handoff_only_for_local_hosts() {
    let service = LocalService::start().await.unwrap();
    let address = service.info().origin.trim_start_matches("http://");
    for (host, expected) in [(address, "200 OK"), ("untrusted.example", "403 Forbidden")] {
        let mut stream = TcpStream::connect(address).await.unwrap();
        stream
            .write_all(
                format!("GET /pair HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
                    .as_bytes(),
            )
            .await
            .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        assert!(response.contains(expected));
        if host == address {
            assert!(response.contains("dropy://pair"));
            assert!(response.contains("location.hash"));
            assert!(response.contains("no-store"));
            assert!(response.contains("no-referrer"));
            assert!(response.contains("default-src 'none'"));
        }
    }
}
