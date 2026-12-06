# Native development

Dropy is moving from its browser development harness to self-contained desktop and Android
applications. This is a staged migration, not an announcement of working installers.

**Linux gate:** the executable builds with bundled assets and native coordinator IPC. The
earlier isolated startup test confirmed offline launch. WebKitGTK 2.54.4 has no WebRTC Data
Channel APIs; native apps now have a direct Rust/TLS transport and binary-IPC adapter instead.
Standalone tests cover file streaming and peer certificates; physical-device validation is
still required. The browser harness retains WebRTC and cannot pair with the native adapter.
See [the native transport findings](NATIVE_TRANSPORT.md) for evidence and the next gate.

## What this checkpoint implements

`packages/native-core` is a Rust library with no Tauri, Node.js or browser dependency. It
starts an embedded LAN-only WebSocket coordinator on an available IPv4 port, advertises its
local addresses to the UI and stops with its owner. It validates protocol-v1 messages,
requires pairing approval and limits clients, pending requests, invitation attempts,
message sizes and outgoing queues. There is no upload route or static website in this
service. It does not scan the network or send file bytes.

`packages/native-transport` separately owns direct TLS 1.3 peer sockets. Rustls verifies both
certificates; exact leaf pins and matching comparison codes protect the established app
identities. The app retains its identity while open and refuses a changed peer certificate
during resume. Each queue/frame is bounded, and binary IPC is pulled one frame at a time
after the transfer engine's asynchronous receive finishes. No file content is sent through
the coordinator. See the [transport implementation and remaining gates](NATIVE_TRANSPORT.md).

The Tauri host starts this service automatically. The local window reads its address through
the `local_runtime` command. A separate TypeScript adapter uses Tauri's native WebSocket
plugin, so local socket traffic does not depend on WebView mixed-content exceptions or
Android's cleartext browser policy. The existing browser harness keeps using browser
WebSockets.

## Connect without a camera

In the native app, leave **Settings → Local connection → Other device address** empty to host
inside that app. Open **Connection guide** to find its LAN address. Enter that address on
the second app, save settings, and enter the first device's pairing code. Accept the request
and compare the six-digit verification code on both screens.

Native QR payloads use `dropy://pair?origin=…#pair=…` and include the reachable local endpoint,
not an imaginary public site. The in-app scanner/parser understands this payload; opening
Dropy through an OS deep link is not implemented. Short pairing codes cannot locate an
unknown device by themselves. Automatic mDNS discovery is still pending.

## Run and test the core independently

Install Rust with rustfmt and Clippy. The standalone core does not need GTK, a WebView, Java
or an Android SDK.

```sh
npm run test:native
npm run test:transport
npm run lint:native
cargo run --manifest-path packages/native-core/Cargo.toml --locked --example signaling
```

The example prints its runtime addresses as JSON, starts no Node server, and exits on Ctrl+C.

```sh
npm ci
npx playwright install chromium
npm run test:e2e:native
```

This command runs the existing real-file Chromium suite against the Rust coordinator rather
than the Node service. It verifies pairing, file equality, the large-file path, rejection,
cancellation and in-session resume. It does **not** exercise Tauri IPC, native WebViews,
Android document providers or two physical devices.

## Desktop prerequisites

Install the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/), including
Rust, a C/C++ toolchain and the platform's WebView development packages. The desktop dev
command now starts Vite only; the Rust host owns connection setup.

```sh
npm run desktop:dev
```

**Packaging is not ready yet.** The owner-approved logo has a clean SVG redraw and generated
platform icons under `src-tauri/icons`. Recreate them with `npm run icons:generate`. A Linux
debug executable has been built and its bundled interface launched without external
networking. This does not validate an installer or physical-device file transfer. CI checks
the host and runs `npm run desktop:probe` under Xvfb; the probe reports startup, a 2 MiB native
TLS/binary-IPC file round-trip with a deliberate socket interruption, continuation from a
known offset and WebRTC API availability separately. Windows testing will use the project owner's real Windows machine,
without Wine or an emulator, when a native package is ready.

## Android prerequisites and next gate

Install the versions of JDK, Android SDK/NDK and Rust Android targets required by the pinned
Tauri CLI. Follow its [prerequisite guide](https://v2.tauri.app/start/prerequisites/#android).

```sh
npm run android:init
npm run android:dev
npm run android:build -- --target aarch64
```

The initialized Android project is checked in under `src-tauri/gen/android`; run init only
when creating or deliberately regenerating it, preserving the manifest and activity changes.
The compatibility target is Android 7 (API 24) through the latest Android release. A newer
build/target SDK does not raise the minimum. Keep the phone's WebView updated (Chromium 119+).
Install SDK platforms and build tools for both 36 and 37: the app compiles against 37 while
the pinned Tauri Android libraries compile against 36. This does not change the API 24 minimum.
For older 32-bit ARM phones, install `armv7-linux-androideabi` as well as
`aarch64-linux-android`, then build with `--target aarch64 armv7`.
The universal ARM32/ARM64 debug APK is now available from the successful Android preview
workflow. The first physical-phone test target is Android 12; installation and transfers
on a real device are still unvalidated. See the [download and testing checklist](ANDROID_TESTING.md).

Before claiming Android support, validate:

- A packaged launch with no internet, and the embedded service on the phone itself.
- The native TLS transport compiling for Android and operating through its actual Tauri IPC.
  Linux native transfer no longer depends on WebRTC availability in the WebView.
- File selection, `content://` input/output, streaming writes, saving and cancellation with
  Android's document providers. The native sink now stages receives in private app cache,
  checks integrity in the engine, then streams to a save-dialog destination without seeking
  that document. This implementation still needs physical provider validation.
- Local network permissions for the selected target SDK, lifecycle and network changes.
- Android ↔ desktop **and** Android ↔ Android, with no computer acting as a hidden dependency.
- APK signing and preserving the signing key for future updates.

## Security and current limits

- The coordinator accepts local/private and link-local clients only, rejects forwarded
  requests and foreign browser origins, and has bounded queues. Private IPs and origin
  headers do not authenticate a peer.
- Local signaling currently uses plain WebSocket. Native file transport uses TLS 1.3 and
  browser transport uses WebRTC/DTLS; authentication still requires comparing the codes. Use only a
  trusted network for this preview. Authenticated/encrypted native setup is a separate gate.
- IPv4 interface addresses are captured at startup. Automatic refresh after a network change
  and reachable-address selection are not complete; restart the app after switching networks.
- Presence lists include devices using the same coordinator, not every Dropy instance on
  Wi-Fi. Each app starts independently; manually joining one host is the current path.
- Keeping both apps foregrounded is the initial target. No background or restart-persistent
  transfer guarantee is made.
