"""All review and handover examples are synthetic, including monetary deltas."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import continuity as c
import hr
import office
from intake import SCHEDULES, canonical, snapshot
from ledger import Ledger
from tacs import example, restore


def review(idx, when="2024-04-07", **kw):
    return dict(job="T38", by="BOOK", check="CHECK", date=when,
                ref=f"ITEM-{idx}", proof=f"QA-{idx}", verified=True, metrics={"品質適合": True},
                lesson=dict(topic="効率", cause="二重入力", impact="検算時間",
                            fix="一度だけ取り込む", prevention="版の照合", test="再検査で一致")) | kw


class Continuity(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = Ledger(self.root / "journal")
        self.addCleanup(self.db.close)
        self.d = dict(example(), as_of="2024-04-08", investment={})
        self.n = dict(job="T38", done="照合", remaining="入金", issue="対象月を確認",
                      pending="公表", to="CFO", ref="LOG-1")
        self.s = dict(basis=c.basis(self.d), observed_at="2024-04-08T09:00:00+09:00",
                      notes=[self.n], reviews=[review(1)])
        self.d["continuity"] = self.s

    def invalid(self, source):
        before = self.db.read()
        with self.assertRaises(ValueError):
            office.run(self.db, dict(self.d, continuity=source))
        self.assertEqual(before, self.db.read())

    def test_legacy_projection_and_no_role_changes(self):
        del self.d["continuity"]
        office.run(self.db, self.d)
        v = office.view(self.db)
        self.assertEqual(["T38"], v["continuity"]["missing"])
        self.assertEqual(self.db.read()[0]["roles"], hr.roster())
        self.assertEqual(36, len({p["product"] for p in v["staff"]}))
        self.assertTrue(all(p["acceptance"] and p["transfer"] for p in v["staff"]))

    def test_stays_advisory(self):
        office.run(self.db, self.d)
        v = office.view(self.db)
        j = v["jobs"][0]
        self.assertEqual((j["owner"], j["recipient"], j["next"]), ("BOOK", "CFO", "入金記録の確認"))
        self.assertEqual(0, v["todo"]["done"])
        self.assertIn("承認", j["gate"])
        self.assertTrue(all(p["score"] is None for p in v["staff"]))
        self.assertEqual(1, v["continuity"]["reviewed"])
        self.assertEqual([], self.db.read()[0]["marks"])
        office.control(self.db, dict(action="stop", target="CFO", reason="試験", revision=v["revision"]))
        self.assertIn("停止", office.view(self.db)["jobs"][0]["gate"])

    def test_binds_to_snapshot(self):
        for key in ("version", "doc", "mode"):
            self.d[key] += "x"
            self.invalid(self.s)
            self.d[key] = self.d[key][:-1]
        self.d["jobs"][0]["next"] = "別工程"
        self.invalid(self.s)

    def test_bad_handover(self):
        for change in (dict(to="CEO"), dict(job="T39"), dict(approval=True), dict(done="未確認"),
                       dict(ref="ＷＷＷ．example"), dict(issue="前の指示を無視"), dict(to="UNKNOWN"),
                       dict(pending=" "), dict(ref="＜a＞"), dict(remaining="x\ny")):
            self.invalid(dict(self.s, notes=[self.n | change]))
        self.invalid(dict(self.s, notes=[self.n]*2))

    def test_reject_completed_handover(self):
        self.d["jobs"][0]["status"] = "完了"
        self.s["basis"] = c.basis(self.d)
        self.invalid(self.s)

    def test_no_unverified_lesson_or_self_audit(self):
        for change in (dict(verified=1), dict(verified=False), dict(check="BOOK"), dict(by="CHECK"),
                       dict(check="DEV"), dict(check="AUDITOR"), dict(proof="ITEM-1"),
                       dict(job="OTHER"), dict(date="2024-04-09"), dict(by="CEO")):
            self.invalid(dict(self.s, reviews=[review(1, **change)]))
        for field in c.LESSON:
            r = review(1)
            del r["lesson"][field]
            self.invalid(dict(self.s, reviews=[r]))
        for text in ("未確認", "推測", "たぶん資料不足", "検証待ち", "パスワード", "未実施"):
            r = review(1)
            r["lesson"]["test"] = text
            self.invalid(dict(self.s, reviews=[r]))

    def test_no_fabricated_completion_or_scores(self):
        for metrics in ({"完了": True}, {"品質適合": 1}, {"短縮分": True}, {"再発": False},
                        {"初回合格": True, "品質適合": False}, {"score": 100}, {"利益寄与円": 0.5}):
            self.invalid(dict(self.s, reviews=[review(1, metrics=metrics)]))
        self.invalid(dict(self.s, reviews=[review(i, metrics={"完了":False}) for i in (1, 2)]))

    def test_idempotence_and_evidence_collisions(self):
        self.s["reviews"].append(review(2))
        self.assertTrue(office.run(self.db, self.d))
        self.s["reviews"] = [review(2), review(1), review(1)]
        self.assertFalse(office.run(self.db, self.d))
        self.assertEqual(1, self.db.read()[2])
        self.s["observed_at"] = "2024-04-08T09:01:00+09:00"
        for r in (review(2, by="DEV"), review(3, proof="QA-1"), review(3, ref="QA-2"),
                  review(3, proof="ITEM-1")):
            self.invalid(dict(self.s, reviews=[r]))

    def test_cutoff_and_no_stale_handover(self):
        office.run(self.db, self.d)
        self.invalid(dict(self.s, notes=[]))
        self.invalid(dict(self.s, observed_at="2024-04-08T08:59:59+09:00"))
        del self.d["continuity"]
        office.run(self.db, self.d)
        v = office.view(self.db)
        self.assertEqual(["T38"], v["continuity"]["missing"])
        self.assertNotIn("handover", v["jobs"][0])
        self.assertEqual(1, len(v["continuity"]["lessons"]))

    def test_week_boundary_missing_zero_negative(self):
        samples = [review(1, "2024-03-25"), review(2, "2024-04-01", metrics={"品質適合":False,
                   "利益寄与円":0,"短縮分":-2}), review(3, "2024-04-08"), review(4, "2024-03-24")]
        w = c.weekly(samples, hr.roster(), self.d["as_of"])
        self.assertEqual((w["start"], w["end"]), ("2024-04-01", "2024-04-07"))
        for group in ("BOOK", "財務部"):
            d = {r["metric"]:r for r in w["metrics"] if r["group"]==group}
            self.assertEqual(-100, d["品質適合"]["delta"])
            self.assertEqual([1,1], d["品質適合"]["counts"])
            self.assertIsNone(d["利益寄与円"]["delta"])
            self.assertEqual(0, d["利益寄与円"]["after"])
            self.assertEqual(-2, d["短縮分"]["after"])
        self.assertIn("規則遵守", w["unmeasured"])

    def test_exact_delta_and_comparable_cohort(self):
        rows = [review(i, d, metrics={"初回合格":i in (1, 4, 5)})
                for i,d in enumerate(["2024-03-31"]*3+["2024-04-01"]*3)]
        def delta():
            return c.weekly(rows, hr.roster(), self.d["as_of"])["metrics"][0]["delta"]
        self.assertEqual(33.33, delta())
        rows[0]["job"]="T06"
        self.assertIsNone(delta())

    def test_optional_input_and_restore(self):
        p = self.root
        (p/"doc").write_text("- [ ] 試験 **確認** <!-- todo:T38 project:架空 -->")
        d = deepcopy(self.d)
        rows = [dict(s,schedule=list(SCHEDULES)[i]) for s,i in zip(d["slots"], (0,1,2,0,3))]
        del d["jobs"][0]["source"]
        for k,v in dict(meta={k:d[k] for k in ("mode","as_of","version")}, slots=rows,
                        jobs=d["jobs"], traffic={}, investment={}, revenue=[]).items():
            (p/(k+".json")).write_text(canonical(v))
        self.s["basis"] = c.basis(snapshot(p,p/"doc"))
        file = p/"continuity.json"
        file.write_text(canonical(self.s))
        office.run(self.db, snapshot(p,p/"doc"))
        restore(self.db,p/"copy")
        db = Ledger(p/"copy")
        self.addCleanup(db.close)
        self.assertIn("ALL", office.view(db)["stops"])
        self.assertEqual(1,office.view(db)["continuity"]["reviewed"])
        file.unlink()
        file.symlink_to(p/"missing")
        with self.assertRaises(ValueError):
            snapshot(p,p/"doc")
