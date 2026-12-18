"""Exercise UI rendering on a synthetic server projection without a browser."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from ledger import Ledger
from tacs import example
import office


class UIProjection(unittest.TestCase):
    def setUp(self):
        self.node = shutil.which("node")
        if not self.node:
            self.skipTest("Node.js unavailable for UI projection regression")
        with tempfile.TemporaryDirectory() as folder:
            db = Ledger(Path(folder) / "ledger")
            try:
                office.run(db, example())
                self.fixture = office.view(db)
            finally:
                db.close()

    def run_mode(self, mode):
        result = subprocess.run(
            [self.node, str(Path(__file__).with_name("test_ui.cjs")), mode],
            input=json.dumps(self.fixture, ensure_ascii=False),
            capture_output=True, text=True, timeout=15,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_protected_read_only_views(self):
        self.run_mode("protected")

    def test_demo_views(self):
        self.run_mode("demo")


if __name__ == "__main__":
    unittest.main()
