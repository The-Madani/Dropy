# Dropy delivery plan

[English README](../README.md) · [راهنمای فارسی](../README.fa.md)

## Product decisions

- Installable desktop applications and a standalone Android APK are the first-release targets.
- All runtime assets ship locally. No internet, public host, account or external Node.js
  installation is required for the intended app-to-app transfer flow.
- PWA is excluded. iOS and a local guest browser interface are later possibilities.
- Desktop ↔ desktop, Android ↔ desktop and Android ↔ Android are required. A computer must
  not be necessary for two phones to connect.
- Both devices initially stay foregrounded. Background transfers, restart-persistent resume,
  internet relay, Bluetooth, USB and Wi-Fi Direct are outside this first release.
- English is the primary documentation and app language; Persian/RTL remains supported.
- Readable source inside files and clear module responsibilities are product requirements.
- GitHub Releases is the initial distribution channel. AUR, WinGet and Homebrew follow
  validated platform packages. npm is optional future tooling, not an end-user requirement.

## Checkpoint 0 — Code quality foundation

**Implemented:** ESLint, Prettier, EditorConfig, format/check scripts, CI checks, readable
multi-line source and [code conventions](CODE_STYLE.md). Large modules still need gradual,
behavior-preserving separation as their responsibilities evolve.

## Checkpoint 1 — Embedded native connection service

**Implemented:** a standalone Rust coordinator, Tauri startup/runtime command, a native
WebSocket adapter, LAN address validation, local invitation parsing and manual connection
instructions. The native dev command no longer starts the Node coordinator.

**Verified locally:** Rust tests and Clippy; protocol/server/address tests; browser transfer
tests against both the original Node service and the Rust coordinator, including a 140 MiB
file. This does not validate a native window, Android IPC or a physical network.

**Native runtime gate:** the Linux executable builds and launches its bundled interface,
fonts and embedded coordinator offline. Its WebKitGTK 2.54.4 runtime lacks WebRTC Data
Channel APIs. A separate Rust TLS 1.3 implementation and binary-IPC adapter now bypass that
dependency. Standalone tests cover real-file streaming, certificate rejection, close and
verification-code continuity across reconnects. The native probe exercises a small file
round-trip with a deliberate TLS socket interruption and continuation from a known offset;
it does not replace two physical devices. See [the gate report](NATIVE_TRANSPORT.md)
and [development progress](PROGRESS.md).

**Remaining gate:** validate native two-device approval/cancellation/resume, Android WebView,
document-provider storage, permissions and phone ↔ phone operation. The Android build
environment and signed universal packages are prepared. Desktop package workflows target
Linux, Windows and macOS; runtime validation remains. Windows validation will
use the owner's real Windows machine when a package is ready; do not install Wine/emulators.

**Brand assets:** the approved logo has a clean SVG redraw, light/dark variants and generated
desktop/Android icon assets. The shared interface bundles Manrope for Latin text and Vazirmatn
for Persian text locally. Both themes and languages were checked at desktop and mobile widths.

## Checkpoint 2 — Connection that feels local

- Implemented opt-in UDP broadcast discovery with bounded, expiring entries; validate on real networks.
- Keep manual local addresses and pairing codes as a camera-free fallback.
- Implemented pinned WSS/TLS 1.3 setup, QR certificate fingerprints and manual/discovery TOFU without public certificate hosting; validate pin changes and code comparison.
- Implemented periodic address refresh, manual discovery fallback, bounded connection retries and dynamic coordinator ports.
- Verify local sharing when the router has no internet; test supported hotspot layouts.

## Checkpoint 3 — Complete native file handling

- Implemented Android system file selection and bounded sequential export to document-provider URIs; physical validation remains.
- Implemented private staging and checksum verification before saving, plus atomic desktop replacement. Android providers can leave partial documents on export failure.
- Preserve rejection, cancellation, integrity checks and bounded memory for large files.
- Document exactly which temporary interruptions can resume within an open session.
- Keep text/link approval, local history, keyboard access, Persian/RTL and themes working.

## Checkpoint 4 — Builds and distribution

- Validate Linux x64, Windows x64, macOS Apple Silicon/Intel and Android ARM64 first.
- Implemented native package jobs on Linux, Windows and macOS runners, with checksums and diagnostic artifacts.
- Validate platform icons in installed builds; finalize stable versioning, package metadata,
  checksums and signing.
- Preserve the Android signing key securely so future APKs can update existing installs.
- Test clean installation and offline launch, including OS WebView/runtime prerequisites.
- Publish only outputs whose actual compatibility and remaining limits are documented.

Progress is tracked by these acceptance gates. Earlier percentage estimates were for a
different scope and should not be treated as measured completion of the native offline app.
