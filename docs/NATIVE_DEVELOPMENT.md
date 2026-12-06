# Native development

Dropy is moving from its browser development harness to self-contained desktop and Android
applications. This is a staged migration, not an announcement of working installers.

## What this checkpoint implements

`packages/native-core` is a Rust library with no Tauri, Node.js or browser dependency. It
starts an embedded LAN-only WebSocket coordinator on an available IPv4 port, advertises its
local addresses to the UI and stops with its owner. It validates protocol-v1 messages,
requires pairing approval and limits clients, pending requests, invitation attempts,
message sizes and outgoing queues. There is no upload route or static website in this
service. It does not scan the network or send file bytes.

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
platform icons under `src-tauri/icons`. Recreate them with `npm run icons:generate`. No
successful full desktop app build is claimed at this checkpoint; CI checks the Linux host
with the actual logo assets, not a placeholder icon.

## Android prerequisites and next gate

Install the versions of JDK, Android SDK/NDK and Rust Android targets required by the pinned
Tauri CLI. Follow its [prerequisite guide](https://v2.tauri.app/start/prerequisites/#android).

```sh
npm run android:init
npm run android:dev
npm run android:build -- --target aarch64
```

These are development entry points, not proof that Android is complete. Initialization needs
a working Java/SDK environment and generates `src-tauri/gen/android`; it has not been run
successfully in this environment. No APK has been produced or validated.

Before claiming Android support, validate:

- A packaged launch with no internet, and the embedded service on the phone itself.
- WebRTC Data Channel support in the actual Android and Linux WebViews. If incompatible,
  decide on the native transport before extending the app further.
- File selection, `content://` input/output, streaming writes, saving and cancellation with
  Android's document providers. The existing desktop save adapter is **not** a completed
  Android storage implementation.
- Local network permissions for the selected target SDK, lifecycle and network changes.
- Android ↔ desktop **and** Android ↔ Android, with no computer acting as a hidden dependency.
- APK signing and preserving the signing key for future updates.

## Security and current limits

- The coordinator accepts local/private and link-local clients only, rejects forwarded
  requests and foreign browser origins, and has bounded queues. Private IPs and origin
  headers do not authenticate a peer.
- Local signaling currently uses plain WebSocket. WebRTC file transport is encrypted with
  DTLS, but peer authentication still requires comparing the verification codes. Use only a
  trusted network for this preview. Authenticated/encrypted native setup is a separate gate.
- IPv4 interface addresses are captured at startup. Automatic refresh after a network change
  and reachable-address selection are not complete; restart the app after switching networks.
- Presence lists include devices using the same coordinator, not every Dropy instance on
  Wi-Fi. Each app starts independently; manually joining one host is the current path.
- Keeping both apps foregrounded is the initial target. No background or restart-persistent
  transfer guarantee is made.
