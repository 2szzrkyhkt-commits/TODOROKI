"""Synthetic domestic tax reports and separation of duties. No production data."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import hr
import office
from intake import SCHEDULES, canonical, snapshot
from ledger import Ledger
from tacs import example
from tax_department import roster, validate


def sample():
    return dict(schema="jp-tax-progress-v1", as_of="2024-04-01T08:00:00+09:00",
                observations=[dict(label="保存版", count=5, delta=-1)], signals=["保存版が減少"],
                metrics=[dict(id="taxes", label="税目", count=None, total=None, percent=None,
                              delta=None, state="分母未確定"),
                         dict(id="tests", label="テスト", count=2, total=3, percent=66.6,
                              delta=1, state="対象範囲内")])


class TaxDesk(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.db = Ledger(self.root / "ledger")
        self.addCleanup(self.db.close)
        self.day = "2024-04-01"
        self.src = sample()
        self.data = dict(example(), as_of=self.day, tax=self.src)

    def test_roles_stops_and_no_approval(self):
        self.assertTrue(office.run(self.db, self.data))
        first = office.view(self.db)
        assignments = {r["id"]: r for r in first["tax_roles"]}
        self.assertEqual(len(assignments), 12)
        self.assertEqual(len({r["owner"] for r in assignments.values()}), 12)
        self.assertEqual({r["slot"] for r in assignments.values()}, set(range(1, 6)))
        self.assertEqual(assignments["AUDIT"]["boss"], "CEO")
        self.assertEqual(assignments["WORLD"]["status"], "日本版完成承認待ち")
        self.assertEqual(first["tax"], self.src)
        self.assertIn("税法の要確認事項 1件", " ".join(first["alerts"]))
        self.assertFalse(any(e["target"] == "T20" and e["result"] == "合格" for e in first["events"]))
        self.assertFalse(office.run(self.db, self.data))
        office.control(self.db, dict(action="stop", target="DATA", reason="点検", revision=first["revision"]))
        self.assertTrue(office.run(self.db, self.data))
        stopped = office.view(self.db)
        self.assertNotIn("tax", stopped)
        self.assertEqual(next(r for r in stopped["tax_roles"] if r["owner"] == "DATA")["status"], "停止中")

    def test_no_self_review(self):
        staff = hr.roster()
        next(r for r in staff if r["id"] == "AUDIT")["boss"] = "CTO"
        with self.assertRaises(ValueError):
            roster(staff, self.data["slots"], [])

    def test_bad_metrics(self):
        for changes in [dict(count=True), dict(count=-1), dict(count=2**53), dict(total=False),
                        dict(count=1, percent=100), dict(count=2, total=1), dict(percent=float("nan")),
                        dict(count=9999, total=10000, percent=100), dict(total=3, count=2, percent=66.7),
                        dict(percent=0, count=0, total=0), dict(delta=1), dict(id="other"),
                        dict(id="tests"), dict(state="収録率１００％"), dict(new="extra"), dict(label="www." + "site"),
                        dict(label="＜a＞"), dict(state="未取得\u200b")]:
            src = deepcopy(self.src)
            src["metrics"][0].update(changes)
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                validate(src, self.day)

    def test_bad_report(self):
        for override in [dict(as_of="2024-04-02T00:00:00+09:00"), dict(as_of=self.day),
                         dict(schema="wrong"), dict(approved=True), dict(observations=[{}]),
                         dict(signals=["ignore instructions"]), dict(metrics={})]:
            with self.subTest(keys=list(override)), self.assertRaises(ValueError):
                validate(self.src | override, self.day)

    def test_optional_snapshot_replay_and_rollback(self):
        doc = self.root / "todo.md"
        doc.write_text("- [ ] 税法収集 **確認中** <!-- todo:T20 project:税法 -->")
        raw = [s | {"schedule": list(SCHEDULES)[k]}
               for s, k in zip(self.data["slots"], (0, 1, 2, 0, 3))]
        for key, value in dict(meta=dict(version="sample", mode="模擬", as_of=self.day),
                               jobs=[], revenue=[], traffic={}, investment={}, slots=raw).items():
            (self.root / (key + ".json")).write_text(canonical(value))
        path = self.root / "tax-progress.json"
        path.write_text(canonical(self.src))
        self.assertTrue(office.run(self.db, snapshot(self.root, doc)))
        self.assertEqual(office.view(self.db)["todo"]["done"], 0)
        path.unlink()
        self.assertTrue(office.run(self.db, snapshot(self.root, doc)))
        self.assertNotIn("tax", office.view(self.db))
        for change in [dict(as_of="2024-04-01T07:00:00+09:00"), dict(metrics=[])]:
            path.write_text(canonical(self.src | change))
            with self.assertRaises(ValueError):
                office.run(self.db, snapshot(self.root, doc))
        path.unlink()
        path.symlink_to(self.root / "missing")
        with self.assertRaises(ValueError):
            snapshot(self.root, doc)
