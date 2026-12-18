"""Directive acceptance checks using separate, temporary synthetic journals."""
from copy import deepcopy
from test_review5 import Fixtures, split_data, nominate
from tacs import example
import office
import review5 as r
import sample_review5 as sim


def reseal_board(board):
    for vote in board["votes"]:
        vote["seal"] = r.seal_vote(board, vote)


class Directive(Fixtures):
    def board(self, change):
        db = self.fresh()
        data = sim.committee(db)
        board = data["five"]["committees"][0]
        change(board, data)
        reseal_board(board)
        report, org = split_data(db, data)
        return db, data, report["committees"][0], org

    def accept(self, db):
        office.control(db, dict(action="accept", target="CAPTION", reason="架空の代表者決裁",
                                revision=db.read()[2]))

    def blocked(self, db):
        before = db.read()
        self.assertFalse(office.view(db)["candidates"][0]["accept_ready"])
        with self.assertRaises(ValueError):
            self.accept(db)
        self.assertEqual(db.read(), before)
        self.assertEqual(len(before[0]["roles"]), 36)

    def test_explicit_ten_and_seven_dimensions(self):
        required = {"職務遂行能力", "成果物の品質", "情報の正確性", "指令遵守能力", "問題解決能力",
                    "部門間連携", "改善提案能力", "費用対効果", "法令・規則の遵守", "失敗からの改善能力"}
        self.assertEqual(set().union(*(set(r.ITEMS[k]) for k in ("上司", "同僚", "他部署", "監査"))), required)
        self.assertEqual(set(r.ITEMS["部下"]), {"指令の明確性", "意思決定の合理性", "業務配分の適切性",
                         "部下の能力活用", "問題発生時の対応", "権限の適切な行使", "組織全体への貢献"})
        d = sim.employee(True)
        self.assertIsNotNone(self.case(d)["review"]["total"])
        nominate(d)["ratings"][-1]["answers"][-1] = None
        self.assertIsNone(self.case(d)["review"]["total"])

    def test_optional_technical_seat(self):
        def change(c,d):
            c["technical_required"] = False
            c["votes"] = [v for v in c["votes"] if v["chair"] != "技術"]
        db, _, result, _ = self.board(change)
        self.assertEqual((result["attendees"],result["yes"],result["decision"]), (4,4,"採用候補・承認待ち"))
        self.assertTrue(office.view(db)["candidates"][0]["accept_ready"])
        self.assertEqual(len(db.read()[0]["roles"]),36)
        self.accept(db)
        self.assertEqual(db.read()[0]["roles"][-1]["permissions"],[])
        self.assertEqual(db.read()[0]["roles"][-1]["status"],"検証中")

    def test_missing_required_technical_seat(self):
        db, _, result, _ = self.board(lambda c,d: c["votes"].pop(3))
        self.assertEqual(result["decision"],"保留")
        self.blocked(db)

    def test_strategy_seat_cannot_be_arbitrary_other_division(self):
        db, _, result, _ = self.board(lambda c,d: c["votes"][2].update(by="QUALITY-V1"))
        self.assertEqual(result["decision"],"保留")
        self.blocked(db)

    def test_trial_witness_may_not_vote(self):
        db, _, result, _ = self.board(lambda c,d: c["votes"][-1].update(by="AI-02-V1"))
        self.assertEqual(result["decision"],"保留")
        self.blocked(db)

    def test_missing_hiring_cost_is_not_a_zero_cost(self):
        db, _, result, _ = self.board(lambda c,d: c.update(cost=None))
        self.assertEqual(result["decision"],"保留")
        self.blocked(db)

    def test_committee_veto_blocks_direct_accept(self):
        db = self.fresh()
        simdata = sim.committee(db, critical=True)
        office.run(db, simdata)
        self.blocked(db)

    def test_no_committee_after_enrolment_blocks_direct_accept(self):
        db = self.fresh()
        data = sim.committee(db)
        data["five"]["committees"] = []
        office.run(db,data)
        self.blocked(db)

    def test_real_mode_legacy_accept_is_not_permitted(self):
        from test_authority import Harness
        db = Harness(self).db
        # Synthetic data exercising real-mode control path; no real evidence or data loaded.
        d = example()
        d["mode"] = "実資料"
        office.run(db, d)
        office.propose(db,"字幕同期検証")
        self.blocked(db)

    def test_packet_omission_and_stop_hold_candidate(self):
        db, d, _, _ = self.board(lambda c,d: None)
        self.assertTrue(office.view(db)["candidates"][0]["accept_ready"])
        cmd = dict(action="stop",target="CHECK",reason="架空停止",revision=db.read()[2])
        office.control(db,cmd)
        self.blocked(db)
        office.control(db,dict(cmd,action="resume",revision=db.read()[2]))
        d.pop("five")
        office.run(db,d)
        self.blocked(db)

    def test_new_proposal_cannot_reuse_old_clearance(self):
        db, _, _, _ = self.board(lambda c,d: None)
        office.control(db,dict(action="reject",target="CAPTION",reason="架空差戻し",revision=db.read()[2]))
        office.propose(db,"字幕同期検証")
        self.blocked(db)

    def test_legacy_5_question_reverse_is_rejected(self):
        d = sim.employee(True)
        nominate(d)["ratings"][-1]["answers"] = [3]*5
        self.reject(d)

    def test_same_actor_duplicate_nomination_cannot_be_used(self):
        d = sim.employee()
        c = nominate(d)
        c["nominations"].append(dict(deepcopy(c["nominations"][0]), proof="REC-02", reuse="REUSE-02"))
        case = self.case(d)
        self.assertIsNone(case["promotion"])
        self.assertIn("同一推薦者の重複",case["issues"])

    def test_legacy_display_version_is_not_clearance(self):
        db, _, _, _ = self.board(lambda c,d: None)
        state, events, *_ = db.read()
        state["five"]["report"]["version"] = "HR5-1"
        self.assertFalse(office.committee_ready(state,events))


def reseal_reciprocal(d):
    import continuity
    import hr_evidence
    h,c = d["personnel"],d["continuity"]
    h["basis"] = c["basis"] = continuity.basis(d)
    seats = {x["seat"]:x for x in h["seats"]}
    reviews = {x["ref"]:x for x in c["reviews"]}
    for row in h["work"]:
        row["seal"] = hr_evidence.binding(row,seats[row["seat"]],reviews[row["ref"]])
    d["five"]["basis"] = r.packet_basis(h)


def reciprocal_fixture():
    """Two different individuals with independently verified synthetic work."""
    d = sim.employee()
    h = d["personnel"]
    for k in range(10):
        job = dict(deepcopy(d["jobs"][k]), id=f"CLIENT-JOB-{k}")
        d["jobs"].append(job)
        d["continuity"]["notes"].append(dict(deepcopy(d["continuity"]["notes"][k]),
                                             job=job["id"], ref=f"CLIENT-NOTE-{k}"))
        review = dict(deepcopy(d["continuity"]["reviews"][k]), job=job["id"], by="GROWTH",
                      ref=f"CLIENT-ITEM-{k}", proof=f"CLIENT-TEST-{k}")
        d["continuity"]["reviews"].append(review)
        h["work"].append(dict(deepcopy(h["work"][k]), seat="CLIENT-V1", job=job["id"], division="D4",
                              ref=review["ref"], proof=review["proof"], run=f"CLIENT-RUN-{k}",
                              output=f"CLIENT-OUT-{k}"))
    h["status"]["CLIENT-V1"] = dict(deepcopy(h["status"]["AI-01-V1"]), proof="CLIENT-ST-1",
                                    runs=[f"CLIENT-RUN-{k}" for k in range(10)])
    first = d["five"]["cases"][0]
    first["scouts"] = []
    work = h["work"][-1]
    second = dict(deepcopy(first), case="CASE-CLIENT", seat="CLIENT-V1", ratings=[], scouts=[],
                  nominations=[dict(by="AI-01-V1", relation="他部署", verified=True, conflict=False,
                                    **{k:work[k] for k in ("ref","run","output","job")},
                                    proof="REC-CLIENT", behavior="架空作業を実施", effect="架空部門で再利用",
                                    target="L3", concern="影響の再照合", reuse="REUSE-CLIENT")])
    d["five"]["cases"].append(second)
    reseal_reciprocal(d)
    return d


class ReciprocalHistory(Fixtures):
    def assert_both_held(self):
        state = self.db.read()[0]
        view = office.view(self.db)
        people = [p for p in view["organization"]["people"] if p["uid"] in ("AI-01","CLIENT")]
        self.assertEqual(len(people),2)
        self.assertTrue(all(p["promotion"] is None and not p["eligible"] for p in people))
        self.assertEqual(len(state["roles"]),36)
        self.assertEqual(state["marks"],[])
        self.assertEqual(len(state["five"]["nomination_pairs"]),2)
        from intake import canonical
        self.assertNotIn("ROOT-CLIENT", canonical(view))
        self.assertNotIn("nomination_pairs", canonical(view))

    def test_reciprocal_same_day(self):
        d = reciprocal_fixture()
        office.run(self.db,d)
        self.assert_both_held()

    def test_reciprocal_across_days_and_omission(self):
        d = reciprocal_fixture()
        second = d["five"]["cases"].pop()
        office.run(self.db,d)
        self.assertEqual(self.db.read()[0]["five"]["report"]["cases"][0]["promotion"],"L3")
        old = self.db.read()[0]["five"]
        d["as_of"] = "2024-01-30"
        d["continuity"]["observed_at"] = "2024-01-30T08:00:00+09:00"
        d["five"].update(day=d["as_of"],previous=old["fingerprint"],cases=[second])
        for status in d["personnel"]["status"].values():
            status["proof"] += "DAY2"
        reseal_reciprocal(d)
        office.run(self.db,d)
        self.assert_both_held()
        self.assertIn("相互推薦を再検査",self.db.read()[0]["five"]["report"]["cases"][0]["issues"])
        d.pop("five")
        office.run(self.db,d)
        self.assert_both_held()
