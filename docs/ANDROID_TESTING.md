# Android and Linux device testing

This checklist is for the development preview. An Android build passing compilation does
not establish that file providers, permissions or transfers work on a physical phone.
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
  during export can leave a partial destination; the app never deletes a user-selected
  document. Export is a bounded copy, not an atomic replacement. Allow space for the temporary
  file and the final copy; keep the app open while the save picker is shown.
- Record the phone model, Android version, Android System WebView version, Linux distribution
  and the source revision. Do not include live invitation tokens or private file contents in
  a public report.

## Download the ready Android preview

The current universal ARM32/ARM64 debug APK is served from the development machine at
`http://192.168.1.2:8787/dropy-android7plus-preview.apk`. It is built from the current
working tree, not from the older GitHub artifact. The APK is 42,641,467 bytes (about 41 MB)
with SHA-256:

```text
0a391390f91092d6c2e40490944580198ada064a4f51ee3f87fd25eeb3d99254
```

The minimum Android version is 7 (API 24). Successful assembly does not establish physical
device compatibility; Android 12 installation and transfers are still pending.
The debug APK is a development artifact and is not the signed public release.

## Build an Android preview from source

Install Java, the Android SDK/NDK and the Rust Android target described in
[native development](NATIVE_DEVELOPMENT.md). From this repository:

```sh
npm ci
npm run android:build -- --ci --debug --target aarch64
```

The target above is for ARM64 phones. For a universal APK covering older 32-bit ARM phones,
install both Rust Android targets and use `--target aarch64 armv7`. Use the APK path printed by a successful build.
The Android project is already checked in; run `android:init` only when deliberately
regenerating it, preserving the permission and activity changes.
A debug APK is a development artifact and is not the signed public release. Transfer the
APK to the phone and install it using Android's package installer. If Android asks to allow
installation from that file manager/browser, allow that source for the installation.

## Pair without a camera

1. Open the Linux app. Open **Connection guide** and copy its LAN address (for example
   `http://192.168.1.20:41234`) and its eight-digit pairing code. Use the address actually
   shown by the app; its port can change after a restart. Do not use `127.0.0.1` or a
   container interface address on the phone.
2. Open Dropy on Android and tap **Add device** or **Receive files**. In the connection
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

Record which direction worked, file sizes, elapsed time, any error text and the checksum
result. Phone ↔ phone testing is a separate gate and requires a second Android device.
