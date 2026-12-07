# Android release signing and Play Protect

Use a stable private release key for distributed APKs. Debug signatures identify a
development build; a correctly signed APK does not establish that Google knows or trusts
its publisher. A new release signature can still trigger Play Protect scanning or an
unknown-app warning. Do not disable Play Protect to test a build.

The Android project reads these environment variables when signing a release:

| Variable                       | Value                                 |
| ------------------------------ | ------------------------------------- |
| `DROPY_ANDROID_KEYSTORE`       | Absolute path to the private keystore |
| `DROPY_ANDROID_STORE_PASSWORD` | Keystore password                     |
| `DROPY_ANDROID_KEY_ALIAS`      | Signing key alias                     |
| `DROPY_ANDROID_KEY_PASSWORD`   | Private key password                  |

Keep keys and passwords outside the repository, with restricted permissions and a secure
backup. Retain the same key for future updates. Without signing variables, Gradle can
assemble an unsigned release for inspection; it must be signed before installation.

With those variables set and the Android build tools installed:

```sh
python3 scripts/build-android.py --kind release
```

Release builds disable Java and JNI debugging and use the optimized Rust release profile.
The build script reads passwords through environment variables, keeps them out of command
arguments and requires all signing variables for a distributable release. It writes the
APK, checksum, certificate and SDK/alignment verification report to `artifacts/android/`.
Preview builds create `~/.android/debug.keystore` with the JDK's `keytool` if it is absent,
then reuse that key for post-alignment signing. An existing key is preserved. CI checks
fresh key creation and repeated-build reuse before assembling the universal preview.
Verify the resulting APK with `apksigner verify --verbose --print-certs`, inspect the
manifest's minimum SDK and debuggable flag, and run `zipalign -c -P 16 4`. Align an APK
before signing it; changing its ZIP layout after signing invalidates the signature.

A release key differs from the preview's debug key. Android will reject installing the
release APK over that debug installation. Keep the debug preview available for in-place
testing. Export any needed files before uninstalling a debug installation: uninstalling
removes its private app storage. Do not uninstall automatically as part of a build.

For an unknown app, use the scan/review option offered by Play Protect, if available.
If Google classifies a release as harmful incorrectly, the developer must submit the exact
signed artifact through Google's official Play Protect appeal/review process. Play Store
distribution also requires the owner's developer account and review. These actions are
external to this repository; a local build cannot claim Google's approval.
