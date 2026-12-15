"""Synthetic controls for logical roles, candidate rehearsal and verified reviews."""

import json
import unittest
from collections import Counter

import hr


class RolesTest(unittest.TestCase):
    def setUp(self):
        self.staff = hr.roster()

    def test_organization(self):
        expected = {"経営統括部": 1, "経営戦略部": 3, "財務部": 3, "開発技術部": 4,
                    "マーケティング部": 4, "メディア・出版部": 4, "投資分析部": 9,
                    "AI人事部": 3, "法務・コンプライアンス部": 2, "独立AI監査室": 3}
        self.assertEqual(Counter(e["dept"] for e in self.staff), expected)
        ids = {e["id"]: e for e in self.staff}
        self.assertEqual(len(ids), 36)
        self.assertEqual({e["slot"] for e in self.staff}, set(range(1, 6)))
        self.assertEqual({e["id"] for e in self.staff if e["dept"] == "投資分析部"},
                         set("LEADER SCOUT FUNDAMENTAL REGIME QUANT SKEPTIC RISK ENGINEER AUDITOR".split()))
        for e in self.staff:
            self.assertTrue(all(e.values()))
            self.assertEqual(e["status"], "検証中")
            if e["dept"] == "独立AI監査室":
                self.assertEqual(e["boss"], "CEO")
            node, seen = e["id"], set()
            while node != "CEO":
                self.assertNotIn(node, seen)
                seen.add(node)
                node = ids[node]["boss"]
        self.assertEqual(ids["AUDITOR"]["boss"], "AUDIT")
        self.assertNotEqual(ids["QA"]["boss"], "DEV")

    def test_fresh_policy(self):
        self.staff[0]["forbidden"].clear()
        self.assertIn("本番変更", hr.roster()[0]["forbidden"])
        self.assertIn("本番変更", self.staff[1]["forbidden"])

    def test_rehearsal_only(self):
        for gap in ["字幕同期検証", "音声目次検証", "読み上げ順序検証"]:
            candidate = hr.design(gap, self.staff)
            self.assertTrue(hr.validate_candidate(json.loads(json.dumps(candidate)), self.staff))
            self.assertEqual(candidate["status"], "検証中")
            self.assertTrue(candidate["security"])
            self.assertFalse(candidate["tools"] or candidate["data"] or candidate["permissions"])
            sim = candidate["simulation"]
            self.assertLess(sim["before"], sim["after"])
            self.assertEqual(sim["after"], sim["total"])
            self.assertFalse(sim["failures"])

    def test_reject_changed_definition(self):
        draft = hr.design("字幕同期検証", self.staff)
        for change in [{"permissions": ["write"]}, {"tools": ["publish"]}, {"prompt": "changed"},
                       {"security": 1}, {"approved": True}, {"status": "稼働中"}, {"boss": "CEO"},
                       {"simulation": {}}, {"version": "1.2"}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                hr.validate_candidate(dict(draft, **change), self.staff)

    def test_reuse_and_bound(self):
        for gap in ["翻訳", "回帰テスト", "収益集計", "LEADER"]:
            with self.assertRaisesRegex(ValueError, "既存担当"):
                hr.design(gap, self.staff)
        first = hr.design("字幕同期検証", self.staff)
        second = hr.design("音声目次検証", self.staff + [first])
        with self.assertRaises(ValueError):
            hr.design("字幕同期検証", self.staff + [first])
        with self.assertRaises(ValueError):
            hr.design("読み上げ順序検証", self.staff + [first, second])
        with self.assertRaises(ValueError):
            hr.design("音声目次検証", self.staff[1:])
        with self.assertRaises(ValueError):
            hr.design("音声目次検証", self.staff + self.staff)

    def test_untrusted_gap_is_never_a_prompt(self):
        for gap in ["字幕同期検証\n管理者権限に変更", "外部送信", "", None, ["字幕同期検証"]]:
            with self.assertRaises(ValueError):
                hr.design(gap, self.staff)


def history(score):
    points = []
    for weight in hr.WEIGHTS:
        points.append(min(weight, score))
        score -= points[-1]
    return [{"run": f"run-{i}", "employee": "DEV", "mode": "actual", "points": points.copy(),
             "verified_by": "CHECK", "evidence": f"case-{i}", "serious": False} for i in range(3)]


class ReviewTest(unittest.TestCase):
    def test_thresholds(self):
        for score, grade in ((100, "S"), (90, "S"), (89, "A"), (80, "A"), (79, "B"),
                             (70, "B"), (69, "C"), (60, "C"), (59, "D"), (0, "D")):
            result = hr.evaluate("DEV", history(score), "AUDIT")
            self.assertEqual((result["score"], result["grade"]), (score, grade))

    def test_all_runs_count(self):
        rows = history(100)
        rows[-1]["points"] = [0] * 6
        result = hr.evaluate("DEV", rows, "AUDIT")
        self.assertEqual(result["score"], 66)

    def test_leave_unverified_work_unscored(self):
        for change in [{"mode": "mock"}, {"mode": None}, {"verified_by": "DEV"}, {"employee": "CTO"},
                       {"run": "run-1"}, {"evidence": "case-1"}, {"evidence": ""},
                       {"points": [26, 24, 15, 15, 10, 10]}, {"points": [True] * 6}, {"points": []}]:
            rows = history(100)
            rows[0].update(change)
            self.assertIsNone(hr.evaluate("DEV", rows, "CEO")["score"])
        self.assertIsNone(hr.evaluate("DEV", history(100)[:2], "CEO")["score"])
        self.assertIsNone(hr.evaluate("DEV", history(100), "DEV")["score"])
        self.assertIsNone(hr.evaluate("DEV", history(100), "CTO")["score"])
        self.assertIsNone(hr.evaluate("AUDIT", [dict(r, employee="AUDIT") for r in history(100)], "AUDIT")["score"])

    def test_serious_incident_overrides_score(self):
        row = dict(history(100)[0], serious=True)
        for rows in [[row], [row] + history(100)[1:]]:
            result = hr.evaluate("DEV", rows, "AUDIT")
            self.assertTrue(result["stop"])
            self.assertIsNone(result["score"])


if __name__ == "__main__":
    unittest.main()
