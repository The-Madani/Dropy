# Dropy architecture

## Product boundary

Installable desktop and Android clients are the first-release target, with a shared English-first React interface and optional Persian/RTL. No account service, public host, file upload backend or content relay is required. PWA is excluded. Tauri now starts an embedded Rust coordinator from `packages/native-core`; the Node service remains the browser development/test harness. Complete native builds and Android storage are still pending validation. See [the roadmap](ROADMAP.md) and [native development](NATIVE_DEVELOPMENT.md).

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
5. The initiating device creates an ordered WebRTC channel. No public STUN/TURN is configured. ICE candidates and descriptions pass through the service.
6. Each side derives a human comparison code from the sorted SHA-256 DTLS fingerprints. Users compare it over their two screens; it is not a substitute for a trusted HTTPS origin.

Discovery is explicit service presence, not arbitrary network enumeration. It is allowed only for visible clients connecting directly from private/loopback addresses to a LAN-configured service, and excluded for forwarded requests. Turn it off behind public proxies. Do not infer local membership from public IP/NAT.

## Transfer lifecycle

`offer → explicit accept → sending/receiving → verifying → completed`

`cancelled` terminates a transfer. Temporary transport failures enter `paused`; resumption reoffers the same id and returns the receiver's last written offset. A file offer never triggers an automatic file write or download.

Frames have a 24-byte header: a 16-byte UUID and an 8-byte big-endian byte offset, followed by up to 16 KiB of data. One reliable ordered channel multiplexes multiple transfer ids. Asynchronous receive operations are serialized, protecting disk write and checksum order.

Each received chunk is acknowledged after its storage write completes. The sender keeps a maximum 256 KiB in-flight window per transfer and bounds channel buffering. UI progress is sampled from acknowledgments, not `send()` calls. Incremental SHA-256 avoids reading a whole file for hashing. Following resume the sender recomputes the prefix hash from bounded file slices; the receiver retains its incremental hash and checkpoint.

Completion is sent only after the byte count and digest agree and the sink finalizes. In the web app this means received into local temporary storage; a separate user action saves the file. Native storage closes the chosen file first. A checksum protects integrity and is not an independent authentication mechanism.

## Data and permissions

- Settings: localStorage. Secret socket resume token: sessionStorage. History metadata: IndexedDB (200 latest entries).
- Outgoing File objects, text contents, active transfer checkpoints and hashes: live session memory.
- Incoming web files: OPFS with quota checks, else bounded memory; Blob URLs point to local content. Temporary copies are removed on dismissal, cancellation or later age-based cleanup.
- Native: Tauri dialog-granted file scope, restricted to the main local window. No remote-origin IPC permission. Save prompts precede writes. No automatic deletion of user-selected partial files.
- Server: in-memory devices/invitations/authorizations only; websocket hello deadline, payload limit, heartbeat, bounded clients and pairing-attempt limits. No file payload persistence.

## Failure boundaries

Signaling reconnect alone does not stop an established direct transfer. A direct-channel interruption pauses transfers; the initiating peer attempts bounded ICE restarts. A permanently closed Data Channel may require disconnecting and pairing again. Restart-persistent file recovery, background mobile execution, native installers, network-isolation bypass and internet relay are not claimed in this version.

Automatic direct discovery can use platform APIs without changing the transfer protocol. The first-release mobile target is a standalone Android APK, with file-provider integration and physical compatibility still to be implemented and validated. iOS is deferred. The responsive browser interface is a development harness, not the intended installed mobile product.
