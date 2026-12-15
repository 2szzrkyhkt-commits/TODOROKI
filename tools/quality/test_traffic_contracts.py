"""Run the first-party consent and compound-calculator Node contracts in CI."""
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[2]


class TrafficContracts(unittest.TestCase):
    def test_traffic_consent_and_calculator_contracts(self):
        result = subprocess.run(
            ["node", "--test", "tools/quality/ad-placement.test.mjs", "tools/quality/consent-only-articles.test.mjs", "tools/quality/traffic-consent.test.mjs", "tools/quality/compound-interest.test.mjs", "tools/quality/traffic-comparison.test.mjs"],
            cwd=ROOT, text=True, capture_output=True, check=False, timeout=60,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
