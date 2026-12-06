# Development progress

## December 6, 2026 — Native transport work

The current work addresses the Linux WebView's missing WebRTC APIs. The existing browser
transport remains available for development; native applications are gaining a separate
direct TLS 1.3 transport implemented in Rust.

### Implementation in this working tree

- A standalone `packages/native-transport` crate, independent of Tauri and the coordinator.
- Ephemeral certificates, mutual TLS, exact peer-certificate pinning and matching six-digit
  verification codes. Users must still compare these codes because signaling is not yet
  authenticated/encrypted.
- Private/link-local/loopback IPv4 endpoints only, bounded connection attempts, message sizes
  and queues. File contents never pass through the signaling coordinator.
- A binary IPC adapter which waits for each received chunk's processing before polling for
  another. Files are not encoded as one base64 string or collected whole by the transport.
- Native-window command permissions and a release profile which strips symbols and enables
  thin LTO. Final installer size has not yet been measured.

### Validation status

- `npm run check`: passed, including 26 TypeScript tests, ESLint, type checking and Prettier.
- `npm run test:native`: passed, including eight coordinator tests and six native TLS tests.
  These cover real-file streaming, certificate substitution rejection, ordered messages,
  connection close, input limits and verification-code continuity with the same app identities.
- `npm run lint:native` and `npm run format:rust:check`: passed.
- `npm run desktop:probe`: passed in the real Linux WebKitGTK 2.54.4 window. The probe
  transferred 2 MiB in 128 binary protocol chunks, closed the actual TLS socket after 1 MiB,
  reconnected and continued from that offset. Both verification codes stayed unchanged and
  the final SHA-256 matched. Startup, bundled fonts/assets and coordinator connectivity passed
  too. The detailed report is in `test-results/native-probe/linux.json`.

Three recovery problems are fixed and covered by regression tests: the responding device can
explicitly retry a broken connection, manual retry works after the initiator's four automatic
attempts end, and a peer-triggered restart cancels the older retry timer.

These checks do not establish native two-device approval/cancellation/resume, Android
compatibility or installer readiness. The loopback probe checks the transport at a known
offset; it does not run the engine's approval or receiver-storage workflow.

The cached compiler is under `/tmp/opencode/dropy-toolchain`; it is not on the ordinary PATH.
Local Rust checks reused `/tmp/opencode/dropy-cargo` in offline mode and selected GCC with
`-C linker=gcc -C link-arg=-fuse-ld=bfd`, because this machine lacks the compiler's default LLD
linker. No toolchain reinstallation was needed. The earlier mirror failure happened before
compilation and is superseded by the successful offline runs above.

This machine uses an extracted WebKit package. Its helper programs need to be visible at
`/usr/lib/webkit2gtk-4.1`; the runtime probe used a temporary Bubblewrap overlay to expose them,
without installing system packages. The exact local invocation was:

```sh
bwrap --bind / / --dev-bind /dev /dev \
  --overlay-src /usr/lib --tmp-overlay /usr/lib \
  --ro-bind /tmp/opencode/dropy-toolchain/root/usr/lib/webkit2gtk-4.1 /usr/lib/webkit2gtk-4.1 \
  -- env PATH="/tmp/opencode/dropy-toolchain/root/usr/bin:$PATH" \
  LD_LIBRARY_PATH=/tmp/opencode/dropy-toolchain/root/usr/lib \
  CARGO_HOME=/tmp/opencode/dropy-cargo CARGO_NET_OFFLINE=true \
  RUSTFLAGS="-C linker=gcc -C link-arg=-fuse-ld=bfd" \
  PKG_CONFIG_PATH=/tmp/opencode/dropy-toolchain/root/usr/lib/pkgconfig \
  TMPDIR=/tmp/opencode npm run desktop:probe
```

### Android preview preparation

- Added an [Android/Linux device-testing checklist](ANDROID_TESTING.md) covering pairing from
  both sides, document-provider saving, rejection/cancellation, checksums, reconnection and
  router-without-internet setup, plus the phone details to record.
- Set the package minimum explicitly to Android 7 (API 24). Android 12 is the intended first
  physical test; a newer target/build SDK is not a minimum-phone requirement.
- The web bundle now targets Chromium 95/Safari 15 so Android 12's original WebView can parse
  it. An updated Android System WebView is still expected.
- Local build tools are staged under `/tmp/opencode/dropy-android` (JDK 21, cmdline-tools,
  Rust `aarch64-linux-android` standard library). The SDK/NDK download and `tauri android init`
  were started; no APK has been built or validated. Android run-time permissions and the
  networking behavior on API 31/32 remain to be tested on the phone.
- Unfinished Android work in the source tree: the storage adapter still uses the desktop save
  dialog for mobile document output; separate staging and safe finalization have not been
  implemented. The NDK host compiler/linker variables and Gradle dependencies for an offline
  build are not yet prepared.

### Build-directory size

The approximately 6 GiB `src-tauri/target` directory is a development build cache, not a
distribution package. Its contents include intermediate/static libraries, debug information
and incremental compilation state. Native-core builds have a separate approximately 523 MiB
cache. Preserve any executable needed for review before removing a target directory. Do not
publish target directories or describe their total size as the download size of the app.
