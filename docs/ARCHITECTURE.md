# Dropy architecture

## Product boundary

Installable desktop and Android clients are the first-release target, with a shared English-first React interface and optional Persian/RTL. No account service, public host, file upload backend or content relay is required. PWA is excluded. Tauri starts an embedded Rust coordinator from `packages/native-core`; the Node service remains the browser development/test harness. `services/transport.ts` separates direct channels from file approval, storage and resume. Native applications use `services/native-transport.ts`, binary IPC and `packages/native-transport` for direct TLS 1.3 streams, bypassing WebKitGTK's missing WebRTC APIs. `services/webrtc.ts` remains the browser implementation; browser/native interoperability is not implemented. Android storage, physical-device native transfers and installers remain unverified. See [the roadmap](ROADMAP.md), [native development](NATIVE_DEVELOPMENT.md), [the transport gate](NATIVE_TRANSPORT.md) and [progress log](PROGRESS.md).

## Modules and staged delivery

Each stage owns a bounded module and an acceptance gate:

| Stage             | Structure                                                      | Acceptance gate                                                                                          |
| ----------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1 — Interface     | `App`, components, CSS tokens, storage-independent views       | Responsive views, keyboard dialogs, real empty/error states, English default, Persian and themes         |
| 2 — Pairing       | `apps/signaling`, shared schemas, peer engine signaling        | Single-use invitations, explicit approval, authorized signaling, origin/rate checks                      |
| 3 — Files         | Protocol binary framing, engine send/receive, storage adapters | Concurrent files, zero-byte file, byte-for-byte equality and SHA-256 check                               |
| 4 — Metrics       | Receiver ACKs, sampled byte deltas, transfer state             | Percent from acknowledged bytes; sampled speed, bytes and finalizing state                               |
| 5 — Recovery      | Receiver checkpoints, ICE restart, cancellation and limits     | In-session recovery from an injected send interruption; cancellation, quota and malformed-input handling |
| 6 — Compatibility | Unit/integration suite, browser screenshots, CI                | Chromium automation first; physical browser/OS matrix explicitly pending                                 |

## Connection lifecycle

The protocol-v1 lifecycle below is supported by the original Node coordinator and the new Rust coordinator. The Rust service binds an available IPv4 port, accepts direct local/private or link-local clients, and has no static website or upload route. Its Tauri adapter uses native WebSocket IPC, while the browser harness uses browser sockets. Joining another native host currently requires its local address before a pairing code; automatic network discovery is not implemented.

1. A WebSocket client identifies a session, a device name/type and discovery preference.
2. The server assigns a random device id and a secret resumable socket-session token (kept in sessionStorage).
3. A 256-bit invitation token and an 8-digit human code share one short-lived, single-use invitation. The token travels in a URL fragment, not a URL query sent in HTTP logs.
4. A join or discovery request requires approval by its target. Only then does the server authorize signaling between the pair.
5. Native devices exchange `dropy-tls-v1` metadata (local addresses and public certificates) through the approved signaling connection, then establish a direct, mutually verified TLS 1.3 stream with exact certificate pins. The browser harness instead exchanges WebRTC descriptions/ICE candidates and creates an ordered Data Channel without public STUN/TURN.
6. Each side derives a human comparison code from both certificate fingerprints. Users compare it on their two screens. Native signaling uses pinned WSS/TLS 1.3. QR invitation fragments carry the coordinator certificate fingerprint; manual/discovery first contact uses TOFU and requires comparing the direct peers' codes. Reconnection retains the coordinator pin, and a changed pin requires explicit pairing again. Public HTTP bootstrap exposes only the certificate and TLS port; credentials travel over WSS. Release builds refuse plaintext signaling, with a debug-only loopback path for the browser harness.

Discovery is explicit service presence, not arbitrary network enumeration. It is allowed only for visible clients connecting directly from private/loopback addresses to a LAN-configured service, and excluded for forwarded requests. Turn it off behind public proxies. Do not infer local membership from public IP/NAT.

## Transfer lifecycle

`offer → explicit accept → sending/receiving → verifying → completed`

`cancelled` terminates a transfer. Temporary transport failures enter `paused`; resumption reoffers the same id and returns the receiver's last written offset. A file offer never triggers an automatic file write or download.

Frames have a 24-byte header: a 16-byte UUID and an 8-byte big-endian byte offset, followed by up to 16 KiB of data. One reliable ordered channel multiplexes multiple transfer ids. Asynchronous receive operations are serialized, protecting disk write and checksum order.

Each received chunk is acknowledged after its storage write completes. The sender keeps a maximum 256 KiB in-flight window per transfer and bounds channel buffering. UI progress is sampled from acknowledgments, not `send()` calls. Incremental SHA-256 avoids reading a whole file for hashing. Following resume the sender recomputes the prefix hash from bounded file slices; the receiver retains its incremental hash and checkpoint.

Native TLS uses length-prefixed text/binary frames with a 64 KiB payload limit, eight-message Rust queues and bounded connection/handshake attempts. The frontend has a 128-frame / 2 MiB send cap and polls for another received frame only after the engine has processed the previous one. Binary IPC carries individual protocol frames; whole-file base64 and unbounded callbacks are avoided. At most eight native peers are registered in the local window.

Completion is sent only after the byte count and digest agree and the sink finalizes. In the web app this means received into local temporary storage; a separate user action saves the file. Native receives stage in private app cache; after verification, a save dialog selects the destination and a bounded 64 KiB copy writes it sequentially. The output closes before completion. A checksum protects integrity and is not an independent authentication mechanism.

## Data and permissions

- Settings: localStorage. Secret socket resume token: sessionStorage. History metadata: IndexedDB (200 latest entries).
- Outgoing File objects, text contents, active transfer checkpoints and hashes: live session memory.
- Incoming web files: OPFS with quota checks, else bounded memory; Blob URLs point to local content. Temporary copies are removed on dismissal, cancellation or later age-based cleanup.
- Native: Tauri dialog-granted destination scope and a private `$APPCACHE/dropy-receive` staging scope, restricted to the main local window. No remote-origin IPC permission. Staging files are removed after export, cancellation or age-based cleanup. Save prompts follow verification and are queued independently of incoming frames. Desktop exports copy to a sibling temporary file, sync and atomically replace the selected destination; failed or cancelled copies preserve the old file. Android providers use bounded sequential output; failure may leave a partial user-owned document, which is never deleted automatically. Android uses the system document picker without broad storage permission. API 37+ requests local-network access; API 24–36 uses `INTERNET` for LAN sockets.
- Server: in-memory devices/invitations/authorizations only; websocket hello deadline, payload limit, heartbeat, bounded clients and pairing-attempt limits. No file payload persistence.

## Failure boundaries

Signaling reconnect alone does not stop an established direct transfer. A direct-channel interruption pauses transfers; the initiating peer attempts bounded native TLS reconnections or browser ICE restarts. Native reconnections retain certificate pins and the same verification code for the two open app identities; a changed identity requires pairing again. A permanently closed browser Data Channel may require disconnecting and pairing again. Restart-persistent file recovery, background mobile execution, native installers, network-isolation bypass and internet relay are not claimed in this version. Full native two-device resume/cancellation still needs physical validation.

Opt-in UDP discovery broadcasts public device metadata on port 48761 every three seconds, derives endpoints from the packet source, caps the cache at 64 devices and expires entries after 12 seconds. It sends no invitation credentials, certificate secrets or file contents. Host-address lists refresh every five seconds; blocked broadcasts fall back to address/code pairing. Each discovered connection still requires explicit approval and code comparison. The standalone Android APK includes document-provider integration; physical compatibility remains to be validated. iOS is deferred. The responsive browser interface is a development harness.
