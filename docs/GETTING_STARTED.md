# Install Dropy and send your first file

Choose the package for your device from **[the latest Dropy release](https://github.com/The-Madani/Dropy/releases/latest)**. The [Persian guide](GETTING_STARTED.fa.md) is also available.

## Before you start

- Install Dropy on both devices and keep both apps open.
- Connect the devices to the same reachable Wi-Fi or wired local network. Internet access is not needed for a local transfer.
- Pair the devices, compare the security code, then approve each incoming file.

## 1. Download and install

### Linux x64

Choose one package from the release. Installer names include `Linux`, `Windows`, `macOS`, or `Android` so you can identify the operating system before downloading.

- **AppImage:** make the downloaded file executable, then open it:

  ```sh
  chmod +x Dropy_1.0.0_Linux_amd64.AppImage
  ./Dropy_1.0.0_Linux_amd64.AppImage
  ```

- **Debian or Ubuntu:** install the `.deb` with your package installer, or run:

  ```sh
  sudo apt install ./Dropy_1.0.0_Linux_amd64.deb
  ```

- **Fedora or another RPM distribution:** install the `.rpm` with your package manager, or run:

  ```sh
  sudo dnf install ./Dropy_1.0.0_Linux_x86_64.rpm
  ```

Linux packages use the system WebKitGTK 4.1 runtime. Your distribution may need to install that dependency.

### Windows x64

Download `Dropy_1.0.0_Windows_x64-setup.exe` or `Dropy_1.0.0_Windows_x64_en-US.msi` and follow its prompts. Choose EXE for a normal installation; both install the same app. The installer includes the offline WebView2 runtime. Windows may show a SmartScreen warning because the package is not signed with a store-verified publisher certificate; do not turn off Windows protection to install it.

### macOS

Choose `Dropy_1.0.0_macOS_aarch64.dmg` for Apple Silicon or `Dropy_1.0.0_macOS_x64.dmg` for Intel. Open the disk image and move Dropy to Applications. These images are not signed with an Apple Developer ID or notarized. If macOS blocks the app, do not disable Gatekeeper; use a signed build when one is available.

### Android 7 and newer

Download and install **`Dropy_1.0.0_Android_7plus_arm32-arm64.apk`**. It supports ARM32 and ARM64 and is signed with Dropy's release key. Android can ask you to allow the file manager or browser to install this APK, and Play Protect may show an unknown-publisher review. Do not install the debug preview as an update to the release app, and do not disable Play Protect.

## 2. Verify the download

The release includes `SHA256SUMS`. Save it beside your downloaded installer. On Linux, this checks the files you downloaded and skips the other platforms:

```sh
sha256sum --ignore-missing -c SHA256SUMS
```

On Windows, calculate a file's hash with PowerShell and compare it with the matching line in `SHA256SUMS`:

```powershell
Get-FileHash .\Dropy_1.0.0_Windows_x64-setup.exe -Algorithm SHA256
```

If the hash differs, delete that download and fetch it again from GitHub Releases.

## 3. Pair your devices

1. Open Dropy on both devices and connect them to the same local network.
2. On the device that will host the connection, open **Add device → My QR code**.
3. On the other device, scan the invitation inside Dropy. If scanning is unavailable, enter the host's local address and pairing code instead. Optional network discovery can help find nearby devices.
4. Accept the connection request on the host.
5. Compare the six-digit security code on both screens. If they do not match, disconnect and pair again.

## 4. Send and receive

On the sender, select **Send files** and choose one or more files. The other device displays an incoming-file request; the receiver must approve it before file contents transfer. Keep both apps open until the transfer completes. Received files are checked before you choose where to save them.

For text or a link, choose **Text or link**. The receiving device reviews and accepts the message separately.

## If devices cannot connect

- Confirm both devices are on the same LAN, not an isolated guest Wi-Fi network.
- Check VPN settings and the local firewall. Allow Dropy on your trusted/private network if prompted.
- Use the host address and pairing code if network discovery or QR scanning is unavailable.
- Keep both apps in the foreground during pairing and transfer.
- Large-file speed depends on Wi-Fi quality, interference, device performance, and storage. Ethernet or a less congested Wi-Fi network may help.

## Limits to know

Dropy transfers files directly on a reachable local network; it has no cloud relay. Resume is limited to the same live app session. Transfers do not continue after closing or restarting an app. Android document providers may leave a partial destination document if saving fails. Packages and automated checks do not certify every operating-system/device combination; the macOS packages are not notarized, and Windows packages are not signed with a store-verified publisher identity.
