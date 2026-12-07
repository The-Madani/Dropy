# Desktop packages

The first candidate includes Linux x64, Windows x64, and separate macOS Apple Silicon
and Intel packages. All use the same native Rust/TLS transport as Android. The browser
development harness is not an installable desktop package.

## Outputs

The [Desktop packages workflow](https://github.com/The-Madani/Dropy/actions/workflows/desktop.yml)
builds these artifacts from the selected source revision:

| Workflow artifact   | Installable files           | Architecture        |
| ------------------- | --------------------------- | ------------------- |
| `dropy-linux-x64`   | `.AppImage`, `.deb`, `.rpm` | Linux x64           |
| `dropy-windows-x64` | `.exe`, `.msi`              | Windows x64         |
| `dropy-macos-arm64` | `.dmg`                      | macOS Apple Silicon |
| `dropy-macos-x64`   | `.dmg`                      | macOS Intel         |

Each artifact includes `SHA256SUMS` and `packages.json`, recording the package filenames,
sizes and SHA-256 values. Match the workflow's source revision to the Android candidate
before beginning the final device-test phase. A successful workflow establishes package
creation, not installation or physical-device compatibility.

Windows packages include Microsoft's offline WebView2 installer. This increases download
size but avoids requiring an internet download for that prerequisite during installation.
Linux needs its distribution's WebKitGTK 4.1 runtime; the `.deb` and `.rpm` declare their
runtime dependencies. A fresh Linux system may need internet or a local package source to
install missing dependencies. The installed application and local transfers work without
an internet service.

## Reproduce a package

Install Node.js 24+, Rust and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/)
on the corresponding build host, then run:

```sh
npm ci
npm run desktop:build -- --ci
node scripts/package-checksums.mjs src-tauri/target/release/bundle
```

For a specific architecture, install its Rust target and pass `--target` to the build.
The output directory then includes that target:

```sh
rustup target add aarch64-apple-darwin
npm run desktop:build -- --ci --target aarch64-apple-darwin
node scripts/package-checksums.mjs src-tauri/target/aarch64-apple-darwin/release/bundle
```

The workflow uses native build hosts for each platform. Windows is not built or tested
through Wine, and the two macOS architectures are packaged separately.

## Candidate status

Code, automated tests, package creation and artifact verification are completed before
asking the owner to start manual testing. The final physical phase covers installation,
offline launch, pairing, file selection and export, cancellation and resume on the actual
operating systems. Keep both apps open during transfers, and compare their security codes.

Desktop publisher certificates and macOS notarization require the owner's external signing
accounts. These candidate workflows do not claim either approval. Android release signing
is covered separately in [Android release signing](ANDROID_RELEASE.md).
