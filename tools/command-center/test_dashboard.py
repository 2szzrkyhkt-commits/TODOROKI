import pathlib
import sys
import unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import dashboard
import snapshot


class DashboardTests(unittest.TestCase):
    def test_unverified_is_not_approval(self):
        ledger = '- [ ] <script>test()</script> <!-- todo:T01 project:Test -->'
        report = dashboard.render(snapshot.build(ledger))
        self.assertNotIn('<script>test()', report)
        self.assertIn('&lt;script&gt;test()', report)
        self.assertIn('P7・要確認', report)
        self.assertEqual(report.count('<td>未確認</td>'), 4)
        self.assertIn("default-src 'none'", report)
        for text in ['fetch(', 'localStorage', 'innerHTML', 'https://']:
            self.assertNotIn(text, report)

    def test_malformed_marker_on_own_line(self):
        with self.assertRaises(ValueError):
            snapshot.build('- [ ] A <!-- todo:T01 project:B -->\n- [ ] C <!-- todo:T02 -->')
