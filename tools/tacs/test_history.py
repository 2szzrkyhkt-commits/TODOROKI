"""Reservation evidence is advisory and must never close a business task."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import history
import office
from intake import SCHEDULES, snapshot
from ledger import Ledger
from tacs import example


def row(i=1, when="2024-03-31T23:00:00Z", status="completed"):
    return dict(slot=i, scheduled_for=when, started_at=when, recorded_status=status,
                completed_at=None if status == "in_progress" else when)


class History(TestCase):
    def setUp(self):
        self.slots = example()["slots"]
        self.day = "2024-04-01"
        self.src = dict(since="2024-04-01T08:00:00+09:00",
                        observed_at="2024-04-01T09:01:00+09:00", runs=[])

    def report(self):
        return history.reconcile(self.src, self.slots, self.day)

    def observe(self, record):
        self.src["runs"].append(record)
        self.slots[record["slot"]-1].update(last=record["scheduled_for"],
                                          status=record["recorded_status"])

    def test_monday_boundary(self):
        counts = self.report()["counts"]
        self.assertEqual([c["expected"] for c in counts], [2, 1, 1, 2, 1])
        self.assertEqual(sum(c["missing"] for c in counts), 7)
        self.assertEqual(sum(c["failed"] for c in counts), 0)
        self.src["since"] = "2024-04-01T08:00:00.000001+09:00"
        self.assertEqual([c["expected"] for c in self.report()["counts"]], [1, 0, 1, 1, 1])

    def test_thirty_days(self):
        self.src.update(since="2024-03-02T00:00:00+09:00", observed_at="2024-04-01T00:00:00+09:00")
        self.assertEqual([c["expected"] for c in self.report()["counts"]], [721, 30, 30, 721, 4])
        self.assertEqual(len(self.report()["counts"][0]["recent"]), 5)
        self.src["since"] = "2024-02-29T00:00:00+09:00"
        with self.assertRaises(ValueError):
            self.report()

    def test_premigration_last_is_not_credited(self):
        self.slots[1].update(last="2024-03-31T08:00:00+09:00", status="completed")
        self.assertEqual(self.report()["counts"][1]["missing"], 1)
        self.src["since"] = "2024-04-01T08:01:00+09:00"
        self.assertEqual(self.report()["counts"][1]["expected"], 0)

    def test_each_outcome_and_early_start(self):
        self.observe(dict(row(), started_at="2024-03-31T22:56:00Z"))
        self.observe(row(2, status="no_update"))
        self.observe(row(4, status="in_progress"))
        self.observe(row(1, "2024-04-01T00:00:00Z", "failed"))
        a, b, c, d, _ = self.report()["counts"]
        self.assertEqual((a["completed"], a["failed"], b["no_update"], c["missing"],
                          d["in_progress"]), (1, 1, 1, 1, 1))
        self.assertEqual(a["recent"][0]["status"], "failed")

    def test_early_records_are_not_successes(self):
        self.observe(dict(row(), started_at="2001-01-01T00:00:00Z"))
        self.observe(dict(row(2), started_at="2024-03-31T22:45:00Z"))
        self.observe(dict(row(4, status="failed"), started_at="2001-01-01T00:00:00Z"))
        a, b, _, d, _ = self.report()["counts"]
        self.assertEqual((a["early"], a["unknown"], a["missing"], a["completed"]), (1, 2, 1, 0))
        self.assertEqual((b["early"], b["completed"], d["early"], d["failed"]), (0, 1, 1, 1))

    def test_identical_and_conflicting_records(self):
        self.observe(row())
        self.observe(row(4))
        first = self.report()
        self.src["runs"].reverse()
        self.src["runs"].append(dict(row(), scheduled_for=self.src["since"]))
        self.assertEqual(first, self.report())
        self.src["runs"].append(row(status="failed"))
        with self.assertRaises(ValueError):
            self.report()

    def test_bad_record_and_unsafe_fields(self):
        for change in ({"scheduled_for": "2024-03-31T22:00:00Z"}, {"slot": True},
                       {"recorded_status": "unknown"}, {"prompt": "hidden"},
                       {"completed_at": None}, {"recorded_status": "in_progress"},
                       {"started_at": "2024-03-31T23:00:01Z"},
                       {"completed_at": "2024-04-01T00:01:00.001Z"},
                       {"completed_at": "2024-04-01T09:00:00"},
                       {"started_at": "2024-03-31T22:56:00+01:00"}):
            self.src["runs"] = [row() | change]
            self.slots[0].update(last=row()["scheduled_for"], status="completed")
            with self.subTest(fields=list(change)), self.assertRaises(ValueError):
                self.report()

    def test_last_status_and_calendar_must_match(self):
        self.observe(row())
        self.slots[0]["status"] = "failed"
        with self.assertRaises(ValueError):
            self.report()
        self.slots[0]["status"] = "completed"
        self.slots[0]["schedule"] = self.slots[1]["schedule"]
        with self.assertRaises(ValueError):
            self.report()

    def test_cutoff_and_input_schema(self):
        for override in ({"observed_at": "2024-03-31T00:00:00Z"},
                         {"observed_at": "2024-04-01T15:00:00Z"},
                         {"observed_at": "2024-03-31T22:00:00Z"},
                         {"runs": {}}, {"runs": [row()]*3201}, {"command": "hidden"}):
            with self.subTest(fields=list(override)), self.assertRaises(ValueError):
                history.reconcile(self.src | override, self.slots, self.day)

    def test_snapshot_replay_and_monotonic_cutoff(self):
        self.observe(row(1, status="failed"))
        with TemporaryDirectory() as root:
            folder = Path(root)
            doc = folder / "todo.md"
            doc.write_text("- [ ] 集計 **確認中** <!-- todo:T38 project:資料 -->")
            raw = [s | {"schedule": list(SCHEDULES)[k]}
                   for s, k in zip(self.slots, (0, 1, 2, 0, 3))]
            for key, value in dict(meta=dict(version="sample", mode="模擬", as_of=self.day),
                                   jobs=[], revenue=[], traffic={}, investment={}, slots=raw,
                                   history=self.src).items():
                (folder / (key+".json")).write_text(json.dumps(value))
            db = Ledger(folder / "db")
            try:
                data = snapshot(folder, doc)
                self.assertTrue(office.run(db, data))
                report = office.view(db)
                self.assertEqual(report["todo"]["done"], 0)
                self.assertIn("失敗 1件", " ".join(report["alerts"]))
                self.assertFalse(office.run(db, data))
                self.assertEqual(office.view(db), report)
                path = folder / "history.json"
                self.src["runs"][0]["started_at"] = "2024-03-31T22:59:00Z"
                path.write_text(json.dumps(self.src))
                with self.assertRaises(ValueError):
                    office.run(db, snapshot(folder, doc))
                self.assertEqual(office.view(db), report)
                path.unlink()
                self.assertTrue(office.run(db, snapshot(folder, doc)))
                self.assertNotIn("history", office.view(db))
                self.src.update(observed_at="2024-04-01T09:00:00+09:00")
                path.write_text(json.dumps(self.src))
                with self.assertRaises(ValueError):
                    office.run(db, snapshot(folder, doc))
                path.unlink()
                path.symlink_to(folder / "missing")
                with self.assertRaises(ValueError):
                    snapshot(folder, doc)
            finally:
                db.close()
