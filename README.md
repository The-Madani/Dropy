<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/dropy-dark.svg" />
  <img src="assets/brand/dropy.svg" alt="Dropy logo: two interlocking folded files" width="112" height="112" />
</picture>

# Dropy.

### Your files. A little closer.

Direct file sharing between nearby devices.<br />
Built for your local network, without accounts or cloud file storage.

**English** · [فارسی](README.fa.md)

[![Checks](https://github.com/The-Madani/Dropy/actions/workflows/check.yml/badge.svg)](https://github.com/The-Madani/Dropy/actions/workflows/check.yml)
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-087f6d?style=flat-square)](LICENSE)
[![Status: development preview](https://img.shields.io/badge/status-development_preview-586d62?style=flat-square)](#where-the-project-stands)

[The idea](#a-shorter-way-between-devices) · [Platforms](#one-project-several-devices) · [Development](#work-on-dropy) · [Roadmap](docs/ROADMAP.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workspace-en-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/workspace-en-light.png" />
  <img src="docs/assets/workspace-en-light.png" alt="Dropy's real transfer workspace, with a file drop area, connection panel and local history." width="1440" />
</picture>

<p align="center"><sub>Current interface in the browser development harness. Live invitations are hidden; no fictional transfers are shown. This is not a screenshot of a released native app.</sub></p>

## A shorter way between devices

Dropy is becoming an installable **desktop and Android** app for the moment a file needs to
move to another screen. Both devices use the same local network; the router does not need
an internet connection. A desktop on Ethernet and a phone on Wi-Fi can share that network.

There is no public website to host, no account to create and no cloud upload to wait for.
The interface ships inside the app. **PWA is not part of the product.**

| You choose what moves                                      | You choose who connects                       | You keep the files                                                                |
| ---------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------- |
| Files, text and links. Multiple files can travel together. | Pairing and each incoming file need approval. | File bytes go directly between devices; the coordinator only sets up connections. |

## Where the project stands

> **v0.1.0 · Development preview.** The transfer engine and browser harness work. An embedded
> Rust coordinator is wired into the Tauri host, and the Linux executable launches offline.
> A direct Rust/TLS transport now bypasses its WebKitGTK runtime's missing WebRTC APIs.
> Native receive storage, opt-in network discovery and package build workflows are implemented;
> installation and physical-device compatibility remain to be validated.
> [Native gate findings](docs/NATIVE_TRANSPORT.md) · [Readiness](docs/RELEASE_READINESS.md)

**Implemented and exercised in automated tests**

- Direct WebRTC Data Channel transfers with bounded chunks, backpressure and SHA-256 checks.
- Direct native TLS 1.3 transport, mutual certificate validation, pinned peer certificates,
  bounded queues and binary IPC. Rust tests cover real-file streaming and certificate rejection.
- Single-use QR invitations and eight-digit codes, explicit approval and matching six-digit
  certificate-fingerprint verification codes.
- Multiple files, empty files, rejection, cancellation and checkpoint resume in the same
  open session.
- Text/link approval, local metadata history, English/Persian, RTL and light/dark themes.
- A standalone Rust connection coordinator: dynamic port, LAN-only clients, bounded queues,
  origin checks and automatic shutdown. No Node.js dependency inside that service.
- An in-app connection adapter and invitations carrying a local device address. No public
  site is needed to resolve the invitation.
- Private native staging, queued save pickers and atomic desktop file replacement after verification.
- Opt-in local UDP discovery and refreshing host addresses after network changes.

**Remaining validation and limits**

- Install and exercise the desktop packages and signed universal ARM32/ARM64 Android APK.
- Full native two-device approval, cancellation and resume validation across supported platforms.
- Exercise Android's document-provider storage, permissions and offline/hotspot transfers.
- Validate certificate-pinned WSS connection setup, QR pins and manual/discovery trust on first use.

The product target is app ↔ app. The browser code remains a development/test harness; a local
guest web interface is only a possible later feature. [See the delivery plan →](docs/ROADMAP.md)

## One project, several devices

| Platform      | Intended output                          | Current status                                       |
| ------------- | ---------------------------------------- | ---------------------------------------------------- |
| Linux         | AppImage, `.deb`, `.rpm` — initially x64 | Native TLS implemented; physical-device gate pending |
| Windows       | `.exe` and `.msi` — initially x64        | CI packages built; physical validation pending       |
| macOS         | `.dmg` for Apple Silicon and Intel       | CI packages built; physical validation pending       |
| Android       | Universal ARM32/ARM64 `.apk`, API 24+    | Signing/build verification; physical retest pending  |
| iPhone / iPad | Native iOS app                           | Later; outside the first release                     |

The first release targets **desktop ↔ desktop**, **Android ↔ desktop** and
**Android ↔ Android**. Phone-to-phone use must not require a computer. These are support
goals, not a claim that every combination has passed physical testing.

[Desktop packages and reproducible builds →](docs/DESKTOP_PACKAGES.md)

GitHub Releases will be the first download channel. AUR, WinGet and Homebrew follow stable
platform packages. npm is not required for ordinary app users. Downloads and updates may
use the internet; local transfers must not depend on it.

## How connecting works

The native connection path currently being built is deliberately explicit:

1. Open Dropy on two devices on the same local network.
2. One app hosts its embedded coordinator automatically. Find its address and pairing code in **Add device → My QR code**.
3. On the other app, choose **Add device** and enter the host's address and pairing code,
   or scan its invitation inside Dropy. Optional **Find devices on this network** in Settings
   finds nearby hosts automatically.
4. Accept the connection request and
   compare the six-digit verification code on both screens.
5. Choose files. The recipient approves them before any contents are sent.

**No camera?** Use the local address and pairing code. A short code identifies an invitation
after reaching the host; it cannot discover an unknown host by itself. Discovery remains
optional and address/code pairing works when local broadcasts are filtered.

Guest-network isolation and firewalls can block direct connections. Hotspots need separate
device testing. Bluetooth, USB, Wi-Fi Direct and transfers between unrelated internet
networks are outside this first release.

## Work on Dropy

### Browser development harness

Requires **Node.js 24+** and npm. This runs the shared interface and the original local Node
coordinator for development; end users will not need this setup.

```sh
npm ci
npm run dev
```

Open `http://localhost:5173`. To serve the built harness locally:

```sh
npm run build
npm start
```

Open `http://localhost:8787`. Another device needs the host's LAN address, not `localhost`.
For browser cross-device testing use trusted HTTPS: camera and browser disk APIs require a
secure context. Never disable certificate checks.

### Native development

Install [Tauri's platform prerequisites](https://v2.tauri.app/start/prerequisites/) first.

```sh
npm run desktop:dev
```

Tauri starts the Rust coordinator inside the app; the dev command starts only Vite, not the
Node service. `npm run desktop:probe` builds and checks bundled startup on Linux, reporting
WebRTC availability separately and exercising a 2 MiB native TLS/binary-IPC file round-trip
with a socket interruption and continuation from the received offset.
Physical-device transfers and installer validation remain pending. Native apps use TLS;
the browser development harness uses WebRTC and cannot pair directly with the native adapter.
Android initialization also requires a working JDK, SDK/NDK and Rust Android targets.

Read the [native development guide](docs/NATIVE_DEVELOPMENT.md) for commands, the exact
implementation boundary and the remaining Android gates. Compatibility targets Android 7
(API 24) through the latest release with an updated WebView; Android 12 is the first
physical-phone test target.
[Android and Linux device testing →](docs/ANDROID_TESTING.md)

### Quality checks

```sh
npm run format
npm run check
npm run build
npx playwright install chromium
npm run test:e2e
```

With Rust installed:

```sh
npm run format:rust:check
npm run test:native
npm run lint:native
npm run test:e2e:native
```

The native end-to-end command runs real browser-to-browser transfers against the Rust
coordinator, including a **140 MiB** file and injected send interruption. It does not replace
native WebView or physical-device tests. Use `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to select
an existing compatible Chrome binary. [Code style and quality →](docs/CODE_STYLE.md)

## Small pieces, clear responsibilities

| Area                    | Technology / responsibility                                      |
| ----------------------- | ---------------------------------------------------------------- |
| Shared interface        | React 19, TypeScript, Vite, CSS/Tailwind, locally bundled fonts  |
| Native application host | Tauri 2 and Rust                                                 |
| Embedded coordinator    | Rust, Tokio, Axum; `packages/native-core`                        |
| Direct transfer         | Native Rust/TLS; browser WebRTC; shared protocol-v1 file framing |
| Platform boundaries     | Separate runtime, signaling and storage adapters                 |
| Original test harness   | Local Node.js/WebSocket service; `apps/signaling`                |
| Verification            | ESLint, Prettier, Vitest, Playwright, rustfmt and Clippy         |

```text
apps/web/src/             Shared UI and transfer engine
  services/              Runtime, signaling, connection and storage adapters
apps/signaling/          Original Node development coordinator
packages/protocol/       Shared validated messages and chunk framing
packages/native-core/    Embedded Rust coordinator and its standalone tests
packages/native-transport/ Direct TLS peers, bounded frames and standalone tests
src-tauri/               Native host and scoped local-window permissions
tests/                   Protocol, server and real-transfer browser tests
docs/                    Roadmap, architecture, native guide and real screenshots
```

## Privacy and practical limits

- Native connection setup and file transport use TLS 1.3; browser transfers use WebRTC/DTLS.
  QR invitations pin the coordinator certificate. Manual/discovery first contact uses trust
  on first use; compare the security codes before sending sensitive files.
- The coordinator sees device names, invitations and connection candidates, not file bytes
  or text contents. Its state is in memory and it does not log payloads.
- Keep both apps open. Resume survives some interruptions in the same live session, not
  closing/reloading the app or losing its file handle.
- Browser reception uses temporary OPFS storage when supported, otherwise **128 MiB total**
  retained memory. Saving is a separate action; dismissing removes the temporary copy.
- Desktop saves use a temporary sibling and atomic replacement. Android document providers
  receive a bounded sequential copy; a provider error can leave a partial user-owned document.
- History stores metadata locally, capped at 200 records. Text contents remain in session memory.

<details>
<summary>Local browser-harness configuration</summary>

Copy `.env.example` to `.env`. Keep credentials and TLS keys outside Git. Never put secrets
in `VITE_` variables: they are bundled into frontend code.

| Variable                | Purpose                                                     |
| ----------------------- | ----------------------------------------------------------- |
| `HOST`, `PORT`          | Development service address; defaults to `0.0.0.0:8787`     |
| `TLS_KEY`, `TLS_CERT`   | Trusted certificate/key paths for local HTTPS and WSS       |
| `APP_ORIGINS`           | Explicit extra frontend origins for the development service |
| `DROPY_DISCOVERY`       | Presence on the local service; turn off behind a proxy      |
| `VITE_SIGNALING_ORIGIN` | Override the browser harness coordinator for testing        |

The packaged native app uses its embedded runtime by default. These variables do not turn
the project into a hosted service or require a public deployment.

</details>

## Contribute

Useful contributions include reproducible local-network bugs, physical compatibility
results, Android storage work and focused fixes with relevant tests. Include OS, architecture,
browser/WebView version and network layout when reporting connection problems. Keep private
file contents and live invitation tokens out of reports.

[Report an issue](https://github.com/The-Madani/Dropy/issues) · [Security policy](SECURITY.md) · [Architecture](docs/ARCHITECTURE.md)

---

<div align="center">

**Dropy is free software.** Licensed under [GPL-3.0-only](LICENSE).<br />
Dependencies and bundled Manrope/Vazirmatn fonts keep their own licenses.

<sub>Made for the space between your devices.</sub>

</div>
