# Android and Linux device testing

This checklist is for the development preview. An Android build passing compilation does
not establish that file providers, permissions or transfers work on a physical phone.
The latest source has the revised workspace and exit confirmation described in the
[UX review](UX_REVIEW.md). The owner has authorized rebuilding all packages after
the initial review. Match the source revision in each verification report before
testing; the older `bf15feb` packages predate these corrections.
The compatibility target is Android 7 (API 24) through the latest Android release, with no
maximum SDK restriction. Android 12 (API 31/32) is the first physical-phone test target.
The installation floor is not a claim that every version has been validated. A newer
build/target SDK does not raise that minimum. Update Android System WebView to the latest
version available for the phone (Chromium 119 or newer); Android 7's final WebView branch
is 119. Its version is independent of the Android OS version. Transpiling JavaScript for
Chromium 95 does not make the stylesheet compatible with every older WebView.

| Android versions      | Compatibility handling                                         | Device validation |
| --------------------- | -------------------------------------------------------------- | ----------------- |
| 7–9 (API 24–28)       | ARMv7/ARM64 builds, updated WebView, system document picker    | Pending           |
| 10–11 (API 29–30)     | Private staging and document URIs; no broad storage permission | Pending           |
| 12 (API 31/32)        | Same file and LAN paths; first owner-device test               | Pending           |
| 13–16 (API 33–36)     | Document picker avoids media-library permissions               | Pending           |
| 17 (API 37) and newer | Request local-network permission at runtime                    | Pending           |

## Prepare the devices

- Use an Android phone and the Linux native app built from the same source revision. The
  browser development app uses a different transport and cannot pair with the native app.
- Connect both devices to the same trusted local network. Both devices connected to the
  same router/modem must work. A phone hotspot is also a local network: one device turns on
  the hotspot and the other joins it; internet access is not required. Keep both apps open
  and the phone screen awake during the transfer. Guest Wi-Fi/client isolation can block
  direct connections. Test both topologies and record which one was used.
- Start with copies of test files and a new destination. Native receives first use private
  temporary app storage. The save picker opens after the size and SHA-256 checks pass.
  Cancelling before export removes the temporary file. A provider failure or cancellation
  during Android export can leave a partial document; the app never deletes a user-selected
  document. Desktop paths use a sibling temporary file and atomic replacement. Allow space for the temporary
  file and the final copy; keep the app open while the save picker is shown.
- Record the phone model, Android version, Android System WebView version, Linux distribution
  and the source revision. Do not include live invitation tokens or private file contents in
  a public report.

## Download the ready Android preview

The local universal ARM32/ARM64 artifacts are staged in `.cache/android-preview/`.
`verification.json` and `release-verification.json` record the exact source revision, frontend
digest, APK size/SHA-256, certificate and binary checks. `SHA256SUMS` is authoritative for the
current files; historical APK hashes in the progress log describe earlier builds.
The local download server uses `http://192.168.1.2:8787/`. Use the signed Release APK for a
clean installation, or the debug preview to update an existing debug install. See
[release signing](ANDROID_RELEASE.md) before switching signatures.

The minimum Android version is 7 (API 24). Successful assembly does not establish physical
device compatibility; Android 12 transfers on this rebuilt preview still need retesting.
The debug APK is a development artifact and is not the signed public release.

The owner installed and launched the earlier Android 12 preview, then reported
`Native file frames must use binary IPC.` during transfer. The native adapter now accepts
Tauri's Android JSON byte-array encoding as well as desktop raw IPC. A physical transfer
retest on the rebuilt APK is still required. Release signing and Play Protect review are
described in [Android release signing](ANDROID_RELEASE.md).

## Build an Android preview from source

Install Java, the Android SDK/NDK and the Rust Android target described in
[native development](NATIVE_DEVELOPMENT.md). From this repository:

```sh
npm ci
python3 scripts/build-android.py --kind debug
```

The script builds both ARM32 and ARM64, aligns and signs the APK, checks the signature,
minimum SDK, debugging flag and ELF/ZIP alignment, and writes `artifacts/android/` with
verification reports and checksums. Install both Rust Android targets first.
The Android project is already checked in; run `android:init` only when deliberately
regenerating it, preserving the permission and activity changes.
A debug APK is a development artifact and is not the signed public release. Transfer the
APK to the phone and install it using Android's package installer. If Android asks to allow
installation from that file manager/browser, allow that source for the installation.

## Pair without a camera

1. Open the Linux app. Open **Add device → My QR code** and copy its LAN address (for example
   `http://192.168.1.20:41234`) and its eight-digit pairing code. Use the address actually
   shown by the app; its port can change after a restart. Do not use `127.0.0.1` or a
   container interface address on the phone.
2. Open Dropy on Android and tap **Add device → Enter a code**. In the connection
   dialog, enter the Linux address and code, or paste the invitation link. A short code
   alone cannot discover another app. Grant local network access if Android requests it.
3. Accept the device request on Linux and compare the six-digit security codes on both
   screens. Repeat once with both devices on the same router and once with the phone
   joining the other device's hotspot.
4. Once Linux hosting works, also test the reverse: let Android host by leaving its address
   setting empty, then enter its displayed LAN address on Linux and pair again. This checks
   that the phone's embedded service can accept connections too.

## Check file handling and recovery

1. Send a small text file from Linux to Android. Accept it on the phone; after verification,
   select a new document in the system file picker. Open it with another Android app.
2. Send that saved file back to Linux with a new name. Compare its SHA-256 with the source:

   ```sh
   sha256sum original.txt returned.txt
   ```

   The hashes must match. This round trip also checks Android selection and read access.

3. Repeat with a photo, a file with a Persian name, an empty file and multiple files.
4. Decline one offered file. Both screens should show it as cancelled and no file contents
   should be transferred. Cancel another file while it is transferring and check both screens.
5. Transfer a larger test file. Temporarily disconnect the phone's Wi-Fi, reconnect it to the
   same network and use **Resume** if needed. Keep both app sessions open. A completed file
   must still pass the round-trip checksum check.
6. Disconnect the router's internet uplink while keeping its Wi-Fi/LAN running. Relaunch and
   pair the apps, then repeat a small transfer. Turning off the router or its Wi-Fi is a
   different test and removes the network itself.
7. Enable **Find devices on this network** in both apps' Settings. A nearby host should
   appear without entering an address. Connect and approve; compare verification codes.
   Disable discovery and check that the app stops appearing within 12 seconds. Broadcasts
   may be filtered by the router/hotspot; address/code pairing remains available.
8. Accept multiple files while leaving the first save picker open. The other files should
   continue receiving; completed files should prompt one at a time. Cancel a transfer from
   the sender during the picker and confirm it is not subsequently marked completed.
9. Switch between router Wi-Fi and a hotspot before pairing. The displayed host address
   should refresh within five seconds. Existing transfers require returning to a reachable
   network; cross-network migration is not promised.
10. Scan a fresh QR to check its coordinator certificate pin, then repeat with manual address
    and code. Signaling must use WSS in both cases; release apps reject plaintext signaling.
    After restarting a host, use a fresh invitation if a certificate-change error appears.

Record which direction worked, file sizes, elapsed time, any error text and the checksum
result. Phone ↔ phone testing is a separate gate and requires a second Android device.
