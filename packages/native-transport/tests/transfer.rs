use std::{net::Ipv4Addr, sync::Arc, time::Duration};

use dropy_transport::{Event, Identity, Message, Peer, Signal, MAX_FRAME_SIZE};
use tokio::time::timeout;

async fn next(peer: &Peer) -> Event {
    timeout(Duration::from_secs(10), peer.next_event())
        .await
        .expect("the peer should respond before timeout")
        .expect("the peer should remain alive")
}

async fn invitation(peer: &Peer) -> Signal {
    let Event::Signal(mut signal) = next(peer).await else {
        panic!("the first event must contain connection details");
    };
    let port = signal.addresses[0].port();
    signal.addresses = vec![(Ipv4Addr::LOCALHOST, port).into()];
    signal
}

async fn connected() -> (Peer, Peer) {
    let first = Peer::start(true).await.unwrap();
    let second = Peer::start(false).await.unwrap();
    let (a, b) = (invitation(&first).await, invitation(&second).await);
    first.handle_signal(b).unwrap();
    second.handle_signal(a).unwrap();
    let (Event::Open(a), Event::Open(b)) = (next(&first).await, next(&second).await) else {
        panic!("mutual TLS should connect both peers");
    };
    assert_eq!(a, b);
    assert_eq!(a.len(), 7);
    (first, second)
}

#[tokio::test]
async fn transfers_text_and_binary_in_order_with_matching_verification_codes() {
    let (first, second) = connected().await;
    first.send(Message::Text("سلام Dropy".into())).await.unwrap();
    first
        .send(Message::Binary((0..=255).collect()))
        .await
        .unwrap();
    assert!(
        matches!(next(&second).await, Event::Message(Message::Text(text)) if text == "سلام Dropy")
    );
    assert!(
        matches!(next(&second).await, Event::Message(Message::Binary(bytes)) if bytes == (0..=255).collect::<Vec<_>>())
    );
    second.send(Message::Text("received".into())).await.unwrap();
    assert!(
        matches!(next(&first).await, Event::Message(Message::Text(text)) if text == "received")
    );
}

#[tokio::test]
async fn streams_a_real_file_without_accumulating_the_whole_file() {
    use sha2::{Digest, Sha256};
    use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

    let (first, second) = connected().await;
    let path = std::env::temp_dir().join(format!("dropy-native-{}.bin", uuid::Uuid::new_v4()));
    let mut file = tokio::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(&path)
        .await
        .unwrap();
    let chunk: Vec<u8> = (0..16_384).map(|index| (index % 251) as u8).collect();
    for _ in 0..128 {
        file.write_all(&chunk).await.unwrap();
    }
    file.rewind().await.unwrap();
    let send = async {
        let mut digest = Sha256::new();
        let mut buffer = vec![0; 16_384];
        loop {
            let count = file.read(&mut buffer).await.unwrap();
            if count == 0 {
                break;
            }
            digest.update(&buffer[..count]);
            first
                .send(Message::Binary(buffer[..count].to_vec()))
                .await
                .unwrap();
        }
        digest.finalize()
    };
    let receive = async {
        let mut digest = Sha256::new();
        for _ in 0..128 {
            let Event::Message(Message::Binary(bytes)) = next(&second).await else {
                panic!("expected an ordered file chunk");
            };
            digest.update(bytes);
        }
        digest.finalize()
    };
    let (sent, received) = tokio::join!(send, receive);
    drop(file);
    tokio::fs::remove_file(path).await.unwrap();
    assert_eq!(sent, received);
}

#[tokio::test]
async fn rejects_a_substituted_peer_certificate() {
    let first = Peer::start(true).await.unwrap();
    let second = Peer::start(false).await.unwrap();
    let stranger = Peer::start(false).await.unwrap();
    let a = invitation(&first).await;
    let mut b = invitation(&second).await;
    b.certificate = invitation(&stranger).await.certificate;
    first.handle_signal(b).unwrap();
    second.handle_signal(a).unwrap();
    assert!(matches!(next(&first).await, Event::Error(_)));
}

#[tokio::test]
async fn close_unblocks_the_receiver_and_rejects_further_sends() {
    let (first, second) = connected().await;
    first.close();
    assert!(first.send(Message::Text("too late".into())).await.is_err());
    assert!(matches!(next(&second).await, Event::Error(_)));
    assert!(timeout(Duration::from_secs(1), first.next_event())
        .await
        .unwrap()
        .is_none());
}

#[tokio::test]
async fn rejects_public_endpoints_and_oversized_frames() {
    let peer = Peer::start(true).await.unwrap();
    let mut signal = invitation(&peer).await;
    signal.addresses = vec!["8.8.8.8:443".parse().unwrap()];
    assert!(peer.handle_signal(signal).is_err());
    assert!(Message::from_packet(&vec![0; MAX_FRAME_SIZE + 2]).is_err());
    assert!(Message::from_packet(&[2, 0]).is_err());
    assert!(Message::from_packet(&[0, 255]).is_err());
}

#[tokio::test]
async fn reconnecting_with_the_same_app_identities_preserves_the_verification_code() {
    let first_identity = Arc::new(Identity::new().unwrap());
    let second_identity = Arc::new(Identity::new().unwrap());
    let mut codes = Vec::new();
    for _ in 0..2 {
        let first = Peer::start_with_identity(true, first_identity.clone())
            .await
            .unwrap();
        let second = Peer::start_with_identity(false, second_identity.clone())
            .await
            .unwrap();
        let (a, b) = (invitation(&first).await, invitation(&second).await);
        first.handle_signal(b).unwrap();
        second.handle_signal(a).unwrap();
        let (Event::Open(a), Event::Open(b)) = (next(&first).await, next(&second).await) else {
            panic!("the same app identities should reconnect");
        };
        assert_eq!(a, b);
        codes.push(a);
        first.send(Message::Binary(vec![1, 2, 3])).await.unwrap();
        assert!(
            matches!(next(&second).await, Event::Message(Message::Binary(bytes)) if bytes == vec![1, 2, 3])
        );
    }
    assert_eq!(codes[0], codes[1]);
}
