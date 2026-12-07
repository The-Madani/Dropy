# Native transport validation

## Initial Linux finding — December 6, 2026

The Linux Tauri executable now builds and launches with the bundled interface. An actual
WebKitGTK 2.54.4 window was tested with external networking disabled in a separate Linux
network namespace. The local coordinator, native IPC, native WebSocket plugin and local font
assets all worked without Node.js or an internet connection. This was an executable startup
test, not an installer or a two-device file transfer.

The same WebView exposes neither `RTCPeerConnection` nor `RTCDataChannel`, even in its secure
application context. Consequently the existing WebRTC transport cannot transfer files in
this Linux runtime. Installing media codecs does not establish that these APIs are present.
The WebKitGTK team's [2.54 release notes](https://webkitgtk.org/2026/09/16/webkitgtk-2.54-highlights.html)
confirm that WebRTC is disabled in that series while its backend is being replaced. A future
WebView implementation is not a dependency we can assume for the first Dropy release.

## Native transport implementation

`apps/web/src/services/transport.ts` defines the direct-peer interface: ordered text/binary
messages, connection state, verification code, signaling, backpressure, reconnect and close.
The transfer engine owns file approval, checksums, chunk offsets, resume, cancellation and
storage independently.

- `webrtc.ts` remains the browser development adapter. Unsupported browsers show an
  English/Persian explanation before pairing instead of calling a missing WebRTC constructor.
- `native-transport.ts` sends bounded byte frames through native Tauri commands. Desktop uses
  raw IPC; Android's postMessage bridge serializes each frame as a JSON byte array. The host
  accepts both encodings and validates lengths and byte values. Native windows no longer
  require `RTCPeerConnection` or `RTCDataChannel`.
- `packages/native-transport` implements direct TCP/TLS 1.3 connections with Rustls and
  ephemeral rcgen certificates, independently of Tauri and the connection coordinator.
- `src-tauri/src/transport.rs` owns at most eight native peers and exposes only the required
  create, signal, poll, send and close commands to the local application window.

Certificate fingerprints must be present and valid before a WebRTC connection receives its
six-digit verification code. Native peers validate each other's TLS certificates and
signatures, pin the exact leaf certificates and derive matching six-digit codes from both
certificate fingerprints. The native application preserves its identity for its lifetime;
reconnections retain the peer certificate pin. A changed peer certificate requires pairing
again instead of silently resuming an approved transfer.

The initiator retries interrupted connections automatically, up to four attempts. Either
device can use Resume to retry, including after automatic attempts have ended. When new
connection details arrive from the other device, the adapter cancels any older retry timer
so it cannot tear down the replacement connection while it is still connecting.

The native adapter sends one bounded IPC frame at a time and polls for the next received
frame only after the transfer engine has processed the previous one. Wire payloads are at
most 64 KiB, ordinary file chunks remain 16 KiB, and each Rust queue holds at most eight
messages. The frontend also caps pending sends at 128 frames / 2 MiB. Frames are binary;
entire files are not base64-encoded or buffered by this transport.

## Transport choice and remaining gates

The Rust WebRTC API/dependency surface was reviewed first. It could preserve browser
interoperability, but would add the WebRTC/ICE/SCTP stack to the native application. This
prototype uses a smaller direct TLS stream integration and keeps the existing ordered
transfer protocol. The outer coordinator protocol remains v1; its opaque signal payload
identifies `dropy-tls-v1`. Native apps currently pair with other native apps; a browser
development peer is not interoperable with this TLS adapter and receives a compatibility
error. An Android build/runtime comparison has not been completed.

TLS uses standard certificate/handshake verification, TLS 1.3 only, mutual certificates and
the `dropy-v1` ALPN identifier. There is no public STUN/TURN, certificate hosting or file
relay. Only private/link-local/loopback IPv4 endpoints are accepted. Users must compare the
verification codes: native signaling uses pinned WSS, but manual/discovery certificate
bootstrap is trust on first use. A QR from the other device carries an explicit coordinator
pin. Neither an unverified device name nor an unverified first contact establishes the
remote person's identity. The ring
crypto backend currently provides conventional TLS 1.3, without post-quantum key exchange.

Remaining acceptance gates include native two-device file approval/cancellation/resume,
Android document-provider behavior, phone ↔ phone operation, network
changes and validated installers. Compilation, streaming implementation and safe desktop
replacement are implemented; physical acceptance is pending. Windows and macOS runtime
compatibility remains unverified. Standalone Rust tests or a loopback WebView probe do not
prove physical-device compatibility.

Primary implementation references:

- [Rust WebRTC manifest/API surface](https://github.com/webrtc-rs/webrtc/blob/master/Cargo.toml)
- [Rustls client-certificate verification](https://docs.rs/rustls/latest/rustls/server/struct.WebPkiClientVerifier.html)
- [rcgen certificate generation](https://docs.rs/rcgen/latest/rcgen/fn.generate_simple_self_signed.html)

## Repeat the startup probe

On Linux with the normal Tauri build prerequisites and an available graphical session:

```sh
npm ci
npm run desktop:probe
```

The command builds an opt-in instrumented UI and probe-enabled application, starts the real
native window, waits for coordinator connectivity, then transfers a 2 MiB File in 16 KiB
protocol chunks through IPC → native TLS → IPC and back. It runs once with raw IPC and again
with custom-protocol requests deliberately rejected to exercise Tauri's actual JSON
postMessage fallback, as used on Android. The second run must confirm that fallback was
triggered. After receiving
1 MiB, it closes the responder's actual TLS socket, replaces that peer and continues from
the received offset through a fresh connection. It compares the final SHA-256 and checks
that both verification codes match before and after reconnection, closes the two loopback
peers and exits. It writes
`test-results/native-probe/linux.json` and `test-results/native-probe/linux-json-ipc.json`.
The `native-probe` Cargo feature is opt-in and is
excluded from normal application builds; the native runner also requires the `--native-probe`
flag to start the frontend probe. Normal UI builds omit the probe module. No special
file-writing command or file permission is added for the probe. Each run uses a temporary
XDG profile so local app settings/history cannot affect the result or be changed by the probe.
Completed failure reports are saved too, so CI artifacts include the runtime error.

`startupPassed` covers bundled assets, secure context, native IPC, native coordinator
connectivity, fonts and viewport fit. `nativeTransferPassed` and `webview.nativeTransfer`
report the TLS/IPC file round-trip separately. `binaryIpc` and `jsonIpcFallback` identify the
IPC path. The `peerConnection` and `dataChannel`
fields continue to report WebView API availability; native TLS does not require them. The
Linux CI job uses Xvfb and uploads this report. The probe alone does not prove disconnected
network operation; the earlier isolated startup report remains separate evidence.
The transfer result also records `reconnected`, `reconnectOffset` and
`privateStorageVerified`. Received chunks now pass through the production private-cache sink
and are read back through the filesystem plugin to verify their size and SHA-256. Cancellation
then removes the staging file. This checks actual filesystem permissions and native transport
recovery at a known offset; it does not exercise the save dialog, Android document providers,
the engine's approval UI or automatic checkpoint negotiation between two devices.

The updated probe also calls the production atomic-export command from the real WebView,
with the save picker stubbed to a scoped app-cache destination. It reads the output back,
checks SHA-256 and removes it. `atomicExportVerified` records that check; `savePicker`
explicitly identifies the stub so it cannot be mistaken for a manual OS-picker test.

For reproducibility the Tauri application now commits its own `Cargo.lock`; the standalone
native core retains its independent lockfile. Generated Tauri schema files stay untracked.

## Windows testing

The project owner has a real Windows machine available for testing. Do not install Wine or
a Windows emulator. When a Windows build is ready, supply the native package and a focused
checklist for installation, offline launch, pairing and byte-identical transfers. Record the
Windows version, architecture and WebView2 version with the result. Compilation or a test
under another operating system does not validate Windows support.
