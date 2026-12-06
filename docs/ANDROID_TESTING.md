# Android and Linux device testing

This checklist is for the development preview. An Android build passing compilation does
not establish that file providers, permissions or transfers work on a physical phone.
Android 12 (API 31/32) is the first physical-phone test target. The package minimum stays at
Android 7 (API 24); this is an installation floor, not a claim that every version has been
validated. A newer build/target SDK does not raise that minimum. Keep Android System WebView
updated on the phone; its version is independent of the Android OS version.

## Prepare the devices

- Use an Android phone and the Linux native app built from the same source revision. The
  browser development app uses a different transport and cannot pair with the native app.
- Connect both devices to the same trusted local network. Keep both apps open and the phone
  screen awake during the transfer. Guest Wi-Fi/client isolation can block direct connections.
- Start with copies of test files and a new destination. Cancelling a native receive can
  leave a partial file. The current desktop adapter opens the selected destination before
  verification, so do not choose an existing file for replacement.
- Record the phone model, Android version, Android System WebView version, Linux distribution
  and the source revision. Do not include live invitation tokens or private file contents in
  a public report.

## Build an Android preview

Install Java, the Android SDK/NDK and the Rust Android target described in
[native development](NATIVE_DEVELOPMENT.md). From this repository:

```sh
npm ci
npm run android:init -- --ci
npm run android:build -- --debug --target aarch64
```

The target above is for ARM64 phones. Use the APK path printed by a successful build.
A debug APK is a development artifact and is not the signed public release. Transfer the
APK to the phone and install it using Android's package installer. If Android asks to allow
installation from that file manager/browser, allow that source for the installation.

## Pair without a camera

1. Open the Linux app. Leave **Settings → Local connection → Other device address** empty
   and save. Open **Connection guide** and find its LAN address, for example
   `http://192.168.1.20:41234`. Use the address actually shown by the app; its port can change
   after a restart. Do not use `127.0.0.1` or a container interface address on the phone.
2. Open Dropy on Android. In **Settings → Local connection**, enter the Linux address and
   save. Grant local network access if Android requests it.
3. Enter the Linux app's eight-digit pairing code on Android. Accept the device request on
   Linux and compare the six-digit security codes on both screens.
4. Once Linux hosting works, also test the reverse: let Android host by leaving its address
   setting empty, then enter its displayed LAN address on Linux and pair again. This checks
   that the phone's embedded service can accept connections too.

## Check file handling and recovery

1. Send a small text file from Linux to Android. Accept it on the phone and select a new
   document in the system file picker. Open the saved file with another Android app.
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
