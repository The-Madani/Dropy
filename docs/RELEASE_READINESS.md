# Version 0.1.0 readiness

The final gate is physical installation and app-to-app validation. Passing automated tests
or creating an installer does not establish operating-system compatibility.

## Implemented for the device-test candidate

- Native TLS 1.3 file/text transport, mutual certificates, stable in-session pins and comparison codes.
- Encrypted coordinator WSS with exact certificate pins, QR fingerprints, bounded IPC and
  TOFU for manual/discovery first contact. Release builds reject plaintext signaling.
- Address/code, QR and deep-link pairing, including Persian digits, single-use invitations and approval.
- Android raw/JSON IPC compatibility; bounded chunks, queues, streaming hashes and in-session resume.
- Multiple files, zero-byte files, rejection, cancellation, text approval and local metadata history.
- Private receive staging and verification before prompting for a destination.
- Save dialogs queue without blocking other transfers or peer cancellation. Duplicate completion
  messages do not save twice. Failed/cancelled desktop copies preserve an existing destination.
- Android document-provider export uses bounded sequential writes without broad storage permissions.
- Optional LAN discovery defaults off, advertises no invitation secret, expires stale hosts and
  keeps manual pairing available. Host addresses refresh after network changes.
- Static Persian fonts, RTL, themes, named keyboard dialogs, bounded Unicode filenames,
  recoverable saved settings and reconnecting text delivery.
- Android 7+ ARM32/ARM64 build, alignment, signing and verification tooling; stable local release key.
- Desktop package workflow for Linux x64, Windows x64 and macOS ARM64/x64, with checksums.
  Windows installers carry the offline WebView2 installer.

See [desktop packages](DESKTOP_PACKAGES.md), [progress](PROGRESS.md) for completed checks and [device testing](ANDROID_TESTING.md)
for the final test matrix. Exact APK provenance and binary checks travel with each artifact.

## Product limits

Both apps stay open, on the same reachable local network. Resume is for the same live
sessions; background execution, recovery after app restart, internet relays, Bluetooth,
USB, Wi-Fi Direct and iOS are outside this version. Browser/native transport interoperability
is not implemented. Android needs an updated WebView.

Discovery names and public bootstrap metadata are visible on the local network. Native
signaling, invitations, file and text contents use TLS. QR pins authenticate the expected
coordinator certificate; manual/discovery initial contact uses TOFU. Comparing the six-digit
direct-peer codes remains required, especially on that first contact. An HTTP invitation
handoff page depends on the local network's integrity; scan the QR directly for its pin.

Android providers do not promise atomic output; failures can leave a partial user-owned
document. The app cannot grant its publisher a Google/Apple/Microsoft reputation. Play
Protect review, store accounts, notarization and platform signing certificates require the
owner's external accounts; a signed local APK does not prove those approvals.

## Final physical checks

- Android 12 ↔ Linux in both directions, host roles reversed, matching SHA-256.
- Same router without internet, plus each supported hotspot arrangement.
- Multiple/empty/Persian-named/large files; decline, mid-transfer cancel, picker cancel and reconnect.
- Camera permission, deep links, inset/keyboard behavior and document-provider output.
- Discovery enabled/disabled and switching networks before pairing.
- Android ↔ Android without a computer; Windows/macOS installation and offline launch on real hosts.
- Clean install versus debug-to-release signature changes, and actual Play Protect behavior.
