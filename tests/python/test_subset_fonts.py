"""Path handling of subset-fonts.py, run against a stub fontTools."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "space/tools/subset-fonts.py"
LICENSES = ["OFL-iansui.txt", "OFL-notosanstc.txt", "OFL-cascadiacode.txt"]
ENCODED = ["Iansui-Regular.ttf", "NotoSansTC%5Bwght%5D.ttf", "CascadiaCode%5Bwght%5D.ttf"]
DECODED = ["Iansui-Regular.ttf", "NotoSansTC[wght].ttf", "CascadiaCode[wght].ttf"]

STUB = {
    "fontTools/__init__.py": "",
    "fontTools/subset.py": """
class Options:
    def __init__(self, **kwargs):
        pass


class Subsetter:
    def __init__(self, options):
        pass

    def populate(self, unicodes):
        pass

    def subset(self, font):
        pass
""",
    "fontTools/ttLib/__init__.py": """
class TTFont:
    def __init__(self, path):
        open(path, "rb").close()

    def getBestCmap(self):
        return {cp: "g" for cp in range(0x20, 0x7F)}

    def __contains__(self, tag):
        return False

    def save(self, path):
        with open(path, "wb") as fh:
            fh.write(b"stub")

    def close(self):
        pass
""",
    "fontTools/varLib/__init__.py": "",
    "fontTools/varLib/instancer.py": "def instantiateVariableFont(*args, **kwargs):\n    pass\n",
}


class SubsetFontsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.space = root / "space"
        self.out = self.space / "client/src/assets/fonts"
        self.out.mkdir(parents=True)
        (self.space / "tools").mkdir()
        shutil.copy(SCRIPT, self.space / "tools" / SCRIPT.name)
        (self.space / "client/index.html").write_text("<p>hi</p>", encoding="utf-8")
        (self.out / "old.woff2").write_bytes(b"old")
        self.stub = root / "stub"
        for name, code in STUB.items():
            path = self.stub / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(code, encoding="utf-8")
        self.src = root / "fontsrc"
        self.src.mkdir()

    def run_script(self):
        return subprocess.run(
            [sys.executable, str(self.space / "tools" / SCRIPT.name), str(self.src)],
            env={**os.environ, "PYTHONPATH": str(self.stub)},
            capture_output=True, text=True, timeout=60)

    def add_licenses(self):
        for name in LICENSES:
            (self.out / name).write_text("committed", encoding="utf-8")

    def test_missing_sources_fail_before_anything_is_deleted(self):
        self.add_licenses()
        result = self.run_script()
        self.assertEqual(result.returncode, 1, result.stderr)
        for name in DECODED:
            self.assertIn(name, result.stderr)
        self.assertIn("https://github.com/google/fonts/", result.stderr)
        self.assertEqual((self.out / "old.woff2").read_bytes(), b"old")

    def test_missing_licenses_are_reported(self):
        for name in DECODED:
            (self.src / name).write_bytes(b"font")
        result = self.run_script()
        self.assertEqual(result.returncode, 1, result.stderr)
        for name in LICENSES:
            self.assertIn(name, result.stderr)
        self.assertTrue((self.out / "old.woff2").exists())

    def test_late_compression_error_preserves_the_previous_build(self):
        self.add_licenses()
        for name in DECODED:
            (self.src / name).write_bytes(b"font")
        module = self.space / "client/src/fontData.ts"
        module.write_bytes(b"previous module")
        chunk = self.out / "iansui-400.woff2"
        chunk.write_bytes(b"previous chunk")
        stub = self.stub / "fontTools/ttLib/__init__.py"
        with stub.open("a", encoding="utf-8") as fh:
            fh.write("""
    def save(self, path):
        if "noto-sans" in path:
            raise ImportError("missing Brotli")
        with open(path, "wb") as output:
            output.write(b"replacement")
""")
        result = self.run_script()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("missing Brotli", result.stderr)
        self.assertEqual(chunk.read_bytes(), b"previous chunk")
        self.assertEqual(module.read_bytes(), b"previous module")
        self.assertTrue((self.out / "old.woff2").exists())

    def test_either_file_name_form_works_without_source_licenses(self):
        self.add_licenses()
        for names in (ENCODED, DECODED):
            with self.subTest(names=names):
                for old in self.src.iterdir():
                    old.unlink()
                for name in names:
                    (self.src / name).write_bytes(b"font")
                result = self.run_script()
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue((self.space / "client/src/fontData.ts").is_file())
                self.assertFalse((self.out / "old.woff2").exists())
                self.assertEqual((self.out / LICENSES[0]).read_text(encoding="utf-8"), "committed")

    def test_a_license_in_the_source_directory_is_copied(self):
        for name in DECODED:
            (self.src / name).write_bytes(b"font")
        for name in LICENSES:
            (self.src / name).write_text("fresh", encoding="utf-8")
        result = self.run_script()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.out / LICENSES[0]).read_text(encoding="utf-8"), "fresh")


if __name__ == "__main__":
    unittest.main()
