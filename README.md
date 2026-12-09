<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/dropy-dark.svg" />
  <img src="assets/brand/dropy.svg" alt="Dropy — direct sharing between nearby devices" width="112" height="112" />
</picture>

# Dropy

### Your files. A little closer.

**Send files directly between your own nearby devices.**<br />
No account. No cloud upload. No public server needed for a local transfer.

[English](README.md) · [فارسی](README.fa.md)

[![Checks](https://github.com/The-Madani/Dropy/actions/workflows/check.yml/badge.svg)](https://github.com/The-Madani/Dropy/actions/workflows/check.yml)
[![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-087f6d?style=flat-square)](https://github.com/The-Madani/Dropy/releases/latest)
[![GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-087f6d?style=flat-square)](LICENSE)

[Install & get started](docs/GETTING_STARTED.md) · [How it works](#how-it-works) · [Security and privacy](#security-and-privacy) · [Development](#development)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workspace-en-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/workspace-en-light.png" />
  <img src="docs/assets/workspace-en-light.png" alt="The current Dropy transfer workspace in English, with an empty transfer list and no connected devices." width="1440" />
</picture>

<p align="center"><sub>Fresh screenshot of the current browser development interface, not the native release app. No sample transfers or live invitations are shown.</sub></p>

## The short version

Dropy moves files, text, and links between devices on the same reachable local network. Ethernet
and Wi-Fi can work together through the same router; the router does not need internet access.
The devices connect directly for the transfer, while a small coordinator built into the app
helps them find and pair with each other.

There is no Dropy account, hosted file storage, or subscription. Internet may be needed to
download an installer; local pairing and transfers are designed to stay on your network.

## Download

Get the current build from **[GitHub Releases](https://github.com/The-Madani/Dropy/releases/latest)**.
Choose the installer for your system:

| Device              | Release asset                   | Notes                                                                                           |
| ------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------- |
| Linux x64           | `.AppImage`, `.deb`, or `.rpm`  | The package formats have the same app; distribution WebKitGTK 4.1 dependencies may be required. |
| Windows x64         | `.exe` or `.msi`                | The installer includes the offline WebView2 runtime.                                            |
| macOS Apple Silicon | `Dropy_1.0.0_macOS_aarch64.dmg` | For arm64 Macs.                                                                                 |
| macOS Intel         | `Dropy_1.0.0_macOS_x64.dmg`     | For Intel Macs.                                                                                 |
| Android 7+          | Universal `.apk`                | Supports ARM32 and ARM64. Install only the release-signed APK for normal use.                   |

Every installer filename includes its operating system: `Linux`, `Windows`, `macOS`, or `Android`. Download one matching file for your device.

Release assets include SHA-256 checksums. See the **[installation and first-transfer guide](docs/GETTING_STARTED.md)** for setup steps and verification instructions.

**Platform warnings:** Android may show an unknown-source or Play Protect review. Windows or
macOS may warn because these packages are not signed with a store-verified publisher identity;
the macOS image is not notarized. Do not disable system protection to install a build. The
Android release APK retains its release signing identity; the debug preview uses a different
certificate and cannot update it.

## What you can do

- Send one or multiple files, including large files, plus text and links.
- Pair with a QR invitation or a local address and pairing code.
- Approve a peer before connecting and approve each incoming file before its contents transfer.
- Resume some interrupted transfers while both apps and the same live session remain open.
- Use the interface in English or Persian, with RTL layout and light, dark, or system themes.
- Transfer directly over your local network. The coordinator does not relay file contents.

Large-file throughput depends on both devices, Wi-Fi or Ethernet quality, interference, and
storage speed. Recent builds reduce per-chunk overhead; no single transfer speed is guaranteed.

## How it works

1. Install Dropy on both devices and connect them to the same reachable local network.
2. On one device, open **Add device → My QR code**.
3. On the other, scan the invitation or enter the host's local address and pairing code.
   Network discovery is optional; address-and-code pairing remains available.
4. Accept the connection request and compare the six-digit verification code shown on both
   devices.
5. Select files on the sender. The recipient approves each incoming transfer.

Guest Wi-Fi isolation, firewalls, VPNs, and some hotspots can block direct peer connections.
If pairing by QR is inconvenient, try the host's local address and code.

## Security and privacy

- Native-app traffic uses direct TLS 1.3 transport; browser development transfers use WebRTC/DTLS.
- Compare the six-digit peer verification code before sending sensitive files.
- File bytes travel directly between the two devices. The coordinator handles pairing and
  connection setup, not file contents. It can see device names, invitations, and connection
  metadata; local discovery information is visible on the network.
- Incoming files require approval. Received files are staged privately and checked before saving.
- Transfer history is local and stores metadata, not file contents. Text remains in session memory.

QR invitations pin the coordinator certificate. Manual pairing and discovery trust the first
coordinator connection; compare the six-digit peer code, especially the first time. Android
document providers do not promise atomic writes, so a failed save can leave a partial document.

The first release is for devices on the same reachable network. It does not provide an internet
relay, cloud backup, background transfer after closing the app, or recovery after restarting an
app. Resume is limited to a live session. Bluetooth, USB, Wi-Fi Direct, iOS, and browser-to-native
pairing are not supported.

## Troubleshooting

- Keep both apps open while pairing and transferring.
- Check that both devices are on the same LAN and not on an isolated guest network.
- Allow Dropy through the local firewall when prompted.
- Compare the six-digit code on both screens before sending.
- If the transfer is slow, check Wi-Fi signal, router congestion, power saving, and destination
  storage; moving to a less congested Wi-Fi band or Ethernet can help.
- On Android, choose a destination with enough free space. Document providers may have their own
  write limits.

## Development

### Browser harness

The browser harness is for development and automated testing; it is not the native product.
Requires Node.js 24+ and npm:

```sh
npm ci
npm run dev
```

### Native app

Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform,
then run:

```sh
npm ci
npm run desktop:dev
```

Android builds additionally need a JDK, Android SDK/NDK, and Rust Android targets. See the
[native development guide](docs/NATIVE_DEVELOPMENT.md), [Android testing notes](docs/ANDROID_TESTING.md),
and [desktop package guide](docs/DESKTOP_PACKAGES.md).

### Checks

```sh
npm run check
npm run build
npm run test:e2e
```

With Rust installed:

```sh
npm run test:native
npm run lint:native
npm run test:e2e:native
```

The automated suite includes real browser-to-browser file transfers, a 140 MiB file, and
resume after an injected interruption. Automated tests do not replace device-specific testing.

## Project

- **Version:** 1.0.0 initial public release
- **Download targets:** Linux x64, Windows x64, macOS Intel/Apple Silicon, Android 7+ ARM32/ARM64
- **Not supported:** iOS, cloud relay, transfers between unrelated networks
- **License:** [GPL-3.0-only](LICENSE)

Packages and automated checks do not certify every device or operating-system combination.
Android also requires an up-to-date WebView.

See the [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md), [security policy](SECURITY.md),
or [report an issue](https://github.com/The-Madani/Dropy/issues).

<div align="center">

**Dropy is free software.** Dependencies and bundled Manrope/Vazirmatn fonts retain their own licenses.

<sub>Made for the space between your devices.</sub>

</div>
