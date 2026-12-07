"""Build, align, sign and verify universal Android packages with the installed Tauri toolchain."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent


def run(*args, capture=False):
    try:
        return subprocess.run(
            [str(arg) for arg in args], cwd=ROOT, check=True, text=True, capture_output=capture
        ).stdout
    except subprocess.CalledProcessError as error:
        if capture:
            for output in (error.stdout, error.stderr):
                if output:
                    print(output, file=sys.stderr, end="" if output.endswith("\n") else "\n")
        raise


def ensure_debug_keystore(path):
    # Gradle can put its generated key in a different Android user directory.
    # Own the key used for post-alignment signing, preserving an existing key.
    if not path.is_file():
        path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        run(
            "keytool", "-genkeypair", "-noprompt", "-keystore", path,
            "-storetype", "JKS", "-alias", "androiddebugkey",
            "-storepass", "android", "-keypass", "android",
            "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
            "-dname", "CN=Android Debug,O=Android,C=US", capture=True,
        )
        if os.name != "nt":
            path.chmod(0o600)
    return path


def elf_load_alignments(data):
    if data[:4] != b"\x7fELF" or data[4] != 2 or data[5] != 1:
        raise RuntimeError("Expected a little-endian ELF64 ARM library")
    offset = struct.unpack_from("<Q", data, 32)[0]
    entry_size, count = struct.unpack_from("<HH", data, 54)
    return [
        struct.unpack_from("<Q", data, offset + i * entry_size + 48)[0]
        for i in range(count)
        if struct.unpack_from("<I", data, offset + i * entry_size)[0] == 1
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", choices=["debug", "release", "both"], default="debug")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/android")
    args = parser.parse_args()
    sdk = Path(os.environ["ANDROID_HOME"])
    tools = sdk / "build-tools/37.0.0"
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    kinds = ["debug", "release"] if args.kind == "both" else [args.kind]
    if "release" in kinds:
        for variable in [
            "DROPY_ANDROID_KEYSTORE", "DROPY_ANDROID_KEY_ALIAS",
            "DROPY_ANDROID_STORE_PASSWORD", "DROPY_ANDROID_KEY_PASSWORD",
        ]:
            if not os.environ.get(variable):
                raise RuntimeError(f"Set {variable} before building a distributable release")
    debug_key = (
        ensure_debug_keystore(Path.home() / ".android/debug.keystore")
        if "debug" in kinds else None
    )

    npm = "npm.cmd" if os.name == "nt" else "npm"
    run(npm, "run", "build", "--", "--outDir", ROOT / ".cache/android-web")
    config = json.dumps({"build": {"frontendDist": "../.cache/android-web", "beforeBuildCommand": ""}})
    revision = run("git", "rev-parse", "HEAD", capture=True).strip()
    dirty = bool(run("git", "status", "--porcelain", capture=True).strip())
    frontend_hash = hashlib.sha256()
    for asset in sorted((ROOT / ".cache/android-web").rglob("*")):
        if asset.is_file():
            frontend_hash.update(str(asset.relative_to(ROOT / ".cache/android-web")).encode())
            frontend_hash.update(asset.read_bytes())

    for kind in kinds:
        command = [npm, "run", "android:build", "--", "--ci", "--target", "aarch64", "armv7", "--config", config]
        if kind == "debug":
            command.append("--debug")
        run(*command)
        apk_dir = ROOT / f"src-tauri/gen/android/app/build/outputs/apk/universal/{kind}"
        apks = list(apk_dir.glob("*.apk"))
        if len(apks) != 1:
            raise RuntimeError(f"Expected one universal {kind} APK in {apk_dir}")
        aligned = ROOT / f".cache/android-{kind}-aligned.apk"
        artifact = ROOT / f".cache/android-{kind}-signed.apk"
        run(tools / "zipalign", "-f", "-P", "16", "4", apks[0], aligned)
        signing = [tools / "apksigner", "sign", "--out", artifact]
        if kind == "debug":
            signing += [
                "--ks", debug_key, "--ks-key-alias", "androiddebugkey",
                "--ks-pass", "pass:android", "--key-pass", "pass:android",
            ]
        else:
            signing += [
                "--ks", os.environ["DROPY_ANDROID_KEYSTORE"],
                "--ks-key-alias", os.environ["DROPY_ANDROID_KEY_ALIAS"],
                "--ks-pass", "env:DROPY_ANDROID_STORE_PASSWORD",
                "--key-pass", "env:DROPY_ANDROID_KEY_PASSWORD",
            ]
        run(*signing, aligned)
        signature = run(tools / "apksigner", "verify", "--verbose", "--print-certs", artifact, capture=True)
        if "Verified using v2 scheme (APK Signature Scheme v2): true" not in signature:
            raise RuntimeError("APK signature verification failed")
        run(tools / "zipalign", "-c", "-P", "16", "4", artifact)
        manifest = run(tools / "aapt2", "dump", "badging", artifact, capture=True)
        if (
            "minSdkVersion:'24'" not in manifest
            or "targetSdkVersion:'37'" not in manifest
            or "maxSdkVersion:" in manifest
        ):
            raise RuntimeError("Unexpected Android SDK range")
        debuggable = "application-debuggable" in manifest
        if debuggable != (kind == "debug"):
            raise RuntimeError("Unexpected APK debugging flag")
        with zipfile.ZipFile(artifact) as archive:
            abis = sorted({name.split("/")[1] for name in archive.namelist() if name.startswith("lib/") and name.endswith(".so")})
            if abis != ["arm64-v8a", "armeabi-v7a"]:
                raise RuntimeError(f"Unexpected native architectures: {abis}")
            alignments = elf_load_alignments(archive.read("lib/arm64-v8a/libdropy_lib.so"))
        if not alignments or any(value < 16384 for value in alignments):
            raise RuntimeError("ARM64 ELF segments require 16 KiB alignment")
        name = f'dropy-android7plus-{"preview" if kind == "debug" else "release"}.apk'
        temporary = output / f"{name}.new"
        shutil.copyfile(artifact, temporary)
        temporary.replace(output / name)
        with artifact.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        certificate = next(line.rsplit(": ", 1)[1] for line in signature.splitlines() if "certificate SHA-256 digest:" in line)
        record = {
            "sourceRevision": revision, "workingTreeModified": dirty,
            "frontendSha256": frontend_hash.hexdigest(), "workflow": f"universal {kind} build",
            "apk": name, "apkSha256": digest, "apkBytes": artifact.stat().st_size,
            "minSdk": 24, "targetSdk": 37, "abis": abis, "debuggable": debuggable,
            "signatureVerified": True, "certificateSha256": certificate,
            "zipAlignment16KiB": True, "arm64LoadAlignments": alignments,
            "physicalAndroidTesting": "pending final real-device validation",
            "playProtectReview": "not submitted; unknown-publisher warning may remain",
        }
        record_name = "verification.json" if kind == "debug" else "release-verification.json"
        (output / record_name).write_text(json.dumps(record, indent=2) + "\n")
        (output / f"{kind}-signature.txt").write_text(signature)
        (output / f"{kind}-manifest.txt").write_text(manifest)
        print(json.dumps(record, indent=2), flush=True)

    sums = []
    for apk in sorted(output.glob("dropy-android7plus-*.apk")):
        with apk.open("rb") as stream:
            sums.append(f'{hashlib.file_digest(stream, "sha256").hexdigest()}  {apk.name}\n')
    (output / "SHA256SUMS").write_text("".join(sums))


if __name__ == "__main__":
    main()
