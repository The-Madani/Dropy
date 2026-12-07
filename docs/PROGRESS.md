# Development progress

## December 7, 2026 — Packaging the reviewed UX corrections

After the initial no-build review, the owner authorized all packages and recording
the changes in Git. Desktop and Android candidates must identify the same committed
source revision and retain the existing Android debug and release signing identities.
The candidate's verification reports record completed checks and package hashes.
No Android phone is attached through ADB; physical Android validation remains open.

The production browser review found that Vite inlined a small Manrope subset into
CSS, where `font-src 'self'` rejected its data URL. Font assets now remain local
files without relaxing the content security policy. The multilingual startup
scenario also rejects CSP console errors after font loading.

## December 7, 2026 — Android interaction and desktop UX correction

The owner reported Android zoom/accidental exit, hard-to-find approvals and sent
files, and repeated controls. The first structural correction replaces the large
send hero and duplicate history lists with a compact toolbar and one transfer
activity list. Incoming requests lead on every view; accepting a file or message
opens its destination. Devices sit beside desktop activity, while pairing details
are shown in one dialog. Existing branding, Persian typography and transfer behavior
remain. See [the UX review](UX_REVIEW.md) for decisions and acceptance boundaries.

Android WebView zoom is disabled in source. Android Back closes overlays and returns
to Transfers before asking to exit; desktop window close also asks. The confirmation
defaults to staying in the app and warns about temporary received files and active
transfers. Automated adapter/browser checks do not establish physical Android behavior.
No new build or package was produced, following the owner's explicit instruction.

All 65 web unit tests and 11 Chromium scenarios pass against the development server,
including the 140 MiB checksum transfer, interruption/resume, decline, cancellation,
approval from mobile Settings, metadata deduplication and simulated native back/exit.
The standalone Tauri adapter tests verify Android listener ownership and desktop
close prevention; the browser simulation does not establish Android runtime behavior.
Responsive checks cover English/Persian, both themes and widths 320/360/390/768/1440,
with no horizontal overflow or browser runtime errors. The visual inspector reports
zero failures; the development-server warning is expected while builds are prohibited.

## December 7, 2026 — Persian dots in the actual Linux WebView

The owner's device-test screenshot exposed incorrect Persian dots in the `bf15feb`
Linux candidate. The Estedad faces were loaded and the RTL/letter-spacing rules were
active, so the previous font-loading checks did not detect the visible shaping failure.
Native WebKit screenshots reproduced it. Estedad substitutes separate bodies and marks;
in this renderer the body itself moved and dots overlapped it. Turning off `ccmp`, `mark`,
or kerning did not provide a correct rendering.

The shared Persian face is now static Vazirmatn (400/500/600/700), bundled locally with its
OFL notice. Manrope, text, layout and transfer behavior are unchanged. A live comparison
in the same native window showed correctly placed Persian dots with Vazirmatn, also
confirmed by the owner. The native probe now rasterizes dotless/above-dot/below-dot forms
at weights 400 and 600, checks that adding dots preserves the body, and requires visible
dots. The negative control rejected Estedad (0.244 body overlap); Vazirmatn passed with
1.0 overlap at both weights. A loaded font alone is no longer considered sufficient.

The old candidate remains an immutable historical artifact. Updated package provenance
and physical-device results must refer to the revision containing this correction.

## December 7, 2026 — Native export probe and build diagnostics

The atomic-export probe now supplies its save picker through the receive-storage adapter,
instead of attempting to overwrite Tauri's read-only IPC function. The opt-in Linux probe
grants exactly one output file inside its isolated cache profile, matching the dynamic
grant normally made by the system save dialog. It also checks that the native export
command rejects a destination without that grant. Ordinary builds keep the system picker.

Both nine-scenario Chromium transfer suites passed again against the Node and Rust
coordinators, including the 140 MiB transfer, SHA-256 verification, interruption/resume,
rejection and cancellation. All 58 web unit tests, native-core/transport tests and Clippy
pass. The real Linux WebView probe passes both raw and Android-compatible JSON IPC,
including reconnection, private staging, atomic export and rejection of unselected paths.
The [hosted checks](https://github.com/The-Madani/Dropy/actions/runs/47806081935) and
[desktop packages](https://github.com/The-Madani/Dropy/actions/runs/47806081942) also pass
for `ccaed48`, including Windows and both macOS architectures.

Android CI now retains the complete build log and adds its final diagnostic lines to a
failure annotation. The build script prints captured SDK/signing-tool output on failure,
so an exception cannot hide the underlying tool error. This identified the remaining
Android failure: APK assembly succeeded, but the post-alignment signer assumed that Gradle
had created `~/.android/debug.keystore`. The script now creates that key before a preview
build if absent and preserves an existing key. A real-JDK regression test exercises fresh
key creation, certificate export and repeated-build key preservation. Release keys remain
outside the repository. Local formatting excludes Gradle's generated cache.

The [desktop package guide](DESKTOP_PACKAGES.md) lists every platform artifact, checksums,
offline runtime prerequisites and reproduction commands. Final Android and artifact results
are recorded after completion; physical-device testing remains pending until development
and automated package verification finish for every first-release platform.

## December 7, 2026 — Preparation before final physical testing

The owner requested completing version-one development before asking for another phone
test. This pass adds opt-in LAN discovery, five-second address refresh and certificate-pinned
WSS/TLS 1.3 for native signaling. Public HTTP bootstrap carries only a certificate and TLS
port; QR fragments include its fingerprint. Manual/discovery first contact uses TOFU;
reconnections retain the pin and an explicit new pairing can reset it. The user's comparison
of the direct peers' codes remains essential. Release builds reject plaintext signaling;
debug loopback remains for the browser harness. The old native WebSocket plugin is removed.

Native file finalization no longer blocks the incoming peer queue. Save pickers are queued,
duplicate finish/reoffer messages cannot save twice, and cancellation during a picker cannot
mark the file completed afterward. Desktop export copies through a bounded buffer to a
sibling temporary file, syncs and atomically replaces the destination. Failure/cancellation
preserves an existing file. Android providers retain sequential bounded output and can leave
a partial user-owned document when export fails.

Static Estedad weights replace the WebKit-problematic variable font. The interface pass
checks English/Persian, both themes and widths 360/390/768/1440; closed mobile navigation is
hidden from keyboard focus. Font licenses are bundled and readable offline. Other fixes
cover invalid/blocked saved settings, unsafe/overlong Unicode filenames without removing
Persian ZWNJ, long escaped text, duplicate text acknowledgements and pending-message retry.

Universal Android builds now use `scripts/build-android.py` to align, sign and verify both
ABIs, SDK range, debugging state and 16 KiB ELF/ZIP alignment, with per-artifact provenance,
certificate, size and SHA-256 reports. Release signing uses the stable key outside Git and
environment password input. The first signed release built successfully at 15,106,316 bytes
before the final WSS rebuild; current artifact reports supersede that intermediate build.
Desktop package CI targets Linux x64, Windows x64 and macOS ARM64/x64 with checksums and
an offline Windows WebView2 installer. Builds are candidates, not physical compatibility claims.

Completed checks so far: 58 web tests, full Chromium transfer suites against Node and Rust
coordinators (including 140 MiB, checksum, interruption/resume, decline and cancellation),
Rust TLS/coordinator/storage tests and Clippy. LAN discovery also passes a real UDP socket
test. The real Linux WebView probe passes raw and JSON IPC round trips with reconnection and
private staging; the final pass additionally exercises native atomic export with the save
picker stubbed to a permitted cache destination. Final artifact and probe results are recorded
below when complete. Physical-device testing remains the last acceptance gate; Play Protect,
store review and OS signing reputation cannot be approved by local builds.

## December 7, 2026 — Android IPC failure from the physical preview

The owner installed and launched the Android 12 preview and reported
`Native file frames must use binary IPC.` during transfer. Tauri 2 always represents Android
request bodies as JSON; its postMessage serializer converts the outgoing `Uint8Array` to a
number array. The native adapter now accepts that array as well as desktop raw IPC, checks
the frame length before allocation and rejects non-byte values. The TLS wire format is
unchanged. Four Rust regression tests pass, including Persian control text and byte/size
validation. The 37 web tests and Tauri Clippy checks also pass.

The real Linux WebKitGTK probe passed with both raw IPC and Tauri's actual JSON fallback.
Each run transferred 2 MiB in 128 chunks, interrupted the TLS connection at 1 MiB, resumed,
verified the SHA-256 and comparison codes, read back private disk staging and removed it.
The JSON report confirms `jsonIpcFallback: true`; its SHA-256 matches the raw run:
`1e075c8d478ad21844e33e830a695ef03a4d2488b69ee275bd8947618bb1be1e`.
Both reports are collected by CI; the Rust IPC unit tests are also part of the desktop job.

The desktop window previously reopened an executable older than the Persian fixes.
The local launcher now rejects a stale binary. Browser inspection confirms the bundled
Estedad font, RTL direction and normal heading letter spacing in Persian.

Release signing can use a stable key supplied through environment variables. Debug and JNI
debugging are explicitly disabled for release builds. See [release signing](ANDROID_RELEASE.md)
for key handling, signature changes and the external Play Protect review requirement.
Physical transfers and Play Protect behavior on the rebuilt APKs still need retesting.

## December 7, 2026 — Pairing and Android preview fixes

- Pairing now requires a reachable device address together with the short code; Persian and
  Eastern-Arabic digits are normalized. A pending join survives connection setup, and the
  desktop app accepts `dropy://pair?origin=…#pair=…` links. The coordinator serves a local-only
  `/pair` handoff page for browsers without the app.
- Android adds the camera permission and a non-required camera feature, requests the
  environment-facing camera, insets the WebView itself, and uses an RTL-first font stack.
  Received HTTP links are clickable without allowing executable or local-file URLs.
- The debug APK no longer keeps native debug symbols in the installable package. The universal
  ARM32/ARM64 debug build is 42,641,467 bytes (about 41 MB), down from 547,607,120 bytes
  before stripping. It is served from the development machine for the owner's physical
  Android 12 test.
- `npm run check` passes with 37 tests. Native-core passes four unit tests and five coordinator
  tests, including the local-only `/pair` page. Physical Android installation and transfers
  remain unverified.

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
- Compatibility targets Android 7 (API 24) through the latest release, with no maximum SDK.
  Android 12 is the first physical test. The initialized project under `src-tauri/gen/android`
  keeps compile/target SDK 37 and minimum SDK 24. API 37+ requests `ACCESS_LOCAL_NETWORK` at
  runtime; earlier versions use `INTERNET`. These paths still need device validation.
- ARM64 and ARMv7 are the phone build targets. The Android CI workflow builds their universal
  debug APK and uploads it as a development artifact, without claiming runtime validation.
- The web bundle targets Chromium 95/Safari 15 syntax. The stylesheet still needs an updated
  WebView (Chromium 119+); Android 7's final WebView branch is 119. A JavaScript target alone
  does not establish compatibility of the whole interface with the original Android WebView.
- Native receives now stage in private `$APPCACHE/dropy-receive` files, preserving byte offsets
  across in-session reconnects. Only after size/SHA-256 verification does the save picker open.
  A bounded 64 KiB copy writes the chosen document sequentially, without requiring seek support
  or broad Android storage permissions. Successful exports and cancellations clean up staging.
  Export is not atomic: provider failure can leave a partial user-owned destination.
- `npm run check` passed with 33 tests, including provider write failure, partial writes,
  cancellation while choosing a destination, resumed offsets and empty files. The real Linux
  probe passed again: 2 MiB/128 chunks, socket interruption at 1 MiB, matching SHA-256 and
  verification codes, plus private staging readback and deletion (`privateStorageVerified`).
  Android provider output remains unverified.
- The Android resource tree now uses the approved Dropy launcher artwork; `icons:generate`
  also synchronizes initialized Android resources. `npm run tauri` supports Gradle's callback.
- Local tools live in ignored `.cache/android`, with `/tmp/opencode/dropy-android` preserved as
  a symlink after the temporary filesystem filled. JDK 21, SDKs 36/37, NDK 30 and matching official
  Rust 1.100.1 host/ARM64/ARMv7 components are installed. The earlier Arch compiler cannot use
  the official target libraries despite reporting the same version. Android builds use the
  official `rust/bin`, a GCC/BFD host-linker wrapper, `.cache/android-target` and the cached
  Cargo registry under `/tmp/opencode/dropy-cargo`.
- No physical phone is connected through ADB yet. The owner's Android 12 installation,
  two-way transfer, cancellation, local-network permission and offline launch remain pending.
- Both ARM64 and ARMv7 native libraries compiled successfully with the official toolchain.
  Their ELF Android notes record API 24, and ARM64 load segments use 16 KiB alignment for
  newer devices. These binary checks do not replace launch/transfer tests on Android.
- Gradle 9.9.2 is downloaded and verified against its official SHA-256, also pinned in the
  wrapper properties. Google Maven returns 404 from this network even for known published
  artifacts. An ignored local Gradle init script redirects only Google Maven to a reachable
  mirror; the source retains Google's canonical repository. The missing SDK 36 platform and
  build tools are now installed locally after checking their official repository SHA-1 values.
  The workflow explicitly installs SDK 36 too, because the pinned Tauri libraries require it.
- All four [hosted check jobs](https://github.com/The-Madani/Dropy/actions/runs/47684451589)
  passed for `08cd1d1`. The corrected [Android preview workflow](https://github.com/The-Madani/Dropy/actions/runs/47684451611)
  also passed and uploaded `dropy-android-preview`, a universal ARM32/ARM64 debug APK.
  Download and installation instructions are in the [device-testing checklist](ANDROID_TESTING.md).
  APK assembly is complete; installation and transfers on the owner's Android 12 phone
  remain the next gate.
- The downloaded artifact matches GitHub's published SHA-256. The extracted APK's manifest
  confirms minimum API 24, target API 37, no maximum SDK and both ARM ABIs. `apksigner` verifies
  its v2 signature at API 24; `zipalign -c -P 16 4` passes and all ARM64 load segments use
  16 KiB alignment. The debug APK is 336,706,194 bytes; the outer artifact ZIP is 91,650,615
  bytes. These are development artifacts with retained debug symbols, not optimized release
  size measurements. The local verification report is `.cache/android-preview/verification.json`.
- Rebuilt the ordinary Linux preview with bundled production web assets and `custom-protocol`,
  then launched it. Its embedded health and LAN configuration endpoints both return HTTP 200.
  Prepared a Persian-named text file, an empty file and a deterministic 16 MiB resume fixture
  with SHA-256 values in ignored `.cache/device-test` for the owner's physical test.
- Local universal ARM32/ARM64 APK assembly now also passes after installing the missing SDK
  36 packages. Its manifest confirms minimum API 24 and target API 37; its v2 signature and
  16 KiB ZIP alignment checks pass. The local output is
  `src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`.
  The APK served for the owner's test remains the verified GitHub artifact above.

### Build-directory size

The approximately 6 GiB `src-tauri/target` directory is a development build cache, not a
distribution package. Its contents include intermediate/static libraries, debug information
and incremental compilation state. Native-core builds have a separate approximately 523 MiB
cache. Preserve any executable needed for review before removing a target directory. Do not
publish target directories or describe their total size as the download size of the app.
