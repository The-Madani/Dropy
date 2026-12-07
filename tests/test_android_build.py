"""Exercise preview signing with a real JDK, independently of the Android SDK."""

import importlib.util
import os
from pathlib import Path
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("android_build", ROOT / "scripts/build-android.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


@unittest.skipUnless(shutil.which("keytool"), "A JDK is required for the signing regression test")
class PreviewSigningTest(unittest.TestCase):
    def test_creates_a_usable_debug_key_and_preserves_it_on_repeated_builds(self):
        with tempfile.TemporaryDirectory(prefix="dropy-signing-") as directory:
            key = Path(directory) / ".android/debug.keystore"
            self.assertEqual(build.ensure_debug_keystore(key), key)
            original = key.read_bytes()
            certificate = build.run(
                "keytool", "-exportcert", "-rfc", "-keystore", key,
                "-storepass", "android", "-alias", "androiddebugkey", capture=True,
            )
            self.assertIn("-----BEGIN CERTIFICATE-----", certificate)
            if os.name != "nt":
                self.assertEqual(key.stat().st_mode & 0o777, 0o600)
            self.assertEqual(build.ensure_debug_keystore(key), key)
            self.assertEqual(key.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
