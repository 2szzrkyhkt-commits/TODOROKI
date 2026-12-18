"""HR-5 acceptance, isolation and regression. All inputs are synthetic."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from itertools import product
from fractions import Fraction

from intake import canonical, snapshot, SCHEDULES
from ledger import Ledger
import office
import review5 as r
import sample_review5 as sim
from tacs import restore


def split_data(db, data):
    office.run(db,data)
    state = db.read()[0]
    return state["five"]["report"],office.view(db)["organization"]


def nominate(d):
    return d["five"]["cases"][0]


class Fixtures(TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.db = self.fresh()

    def fresh(self):
        location = TemporaryDirectory()
        self.addCleanup(location.cleanup)
        db = Ledger(Path(location.name)/"journal")
        self.addCleanup(db.close)
        return db

    def reject(self,d):
        before = self.db.read()
        with self.assertRaises((ValueError,TypeError,KeyError)):
            office.run(self.db,d)
        self.assertEqual(before,self.db.read())

    def case(self,d):
        return split_data(self.fresh(),d)[0]["cases"][0]


class Feedback(Fixtures):
    def test_A1_exact_score_and_no_formal_change(self):
        d=sim.employee(True)
        private,org=split_data(self.db,d)
        score=private["cases"][0]["review"]
        self.assertEqual(90,score["total"])
        self.assertEqual([90,80,90,100,81,100],[score["components"][k] for k in r.WEIGHTS])
        self.assertEqual(org["people"][0]["latest"]["score"],90)
        self.assertEqual(self.db.read()[0]["marks"],[])
        self.assertEqual(len(self.db.read()[0]["roles"]),36)

    def test_A2_two_reports_one_peer_and_no_imputation(self):
        d=sim.employee(True)
        ratings=nominate(d)["ratings"]
        del ratings[-1], ratings[1]
        out=self.case(d)
        self.assertEqual(out["review"]["missing"],["同僚","部下"])
        self.assertIsNone(out["review"]["total"])
        self.assertIsNone(out["review"]["components"]["逆評価"])
        self.assertEqual(out["work"]["score"],90)

    def test_A3_nonmanager_substitute_and_alias(self):
        d=sim.employee()
        self.assertEqual(self.case(d)["review"]["total"],90)
        d["five"]["identity"]["FOLLOW-V1"]="ROOT-PAIR-A"
        self.assertIsNone(self.case(d)["review"]["total"])
        self.assertFalse(self.case(d)["promotion"])

    def test_manager_must_not_substitute(self):
        d=sim.employee(True)
        nominate(d)["ratings"][-1]["relation"]="引継先"
        self.reject(d)
        nominate(d)["manager"]=False
        self.reject(d)

    def test_equal_weight_by_person_and_round_once(self):
        g={"上司":[[1,1,0,0,0]],"同僚":[[0]*5,[1]*5,[2]*5],
           "部下":[[1]*7,[2]*7,[3]*7],"監査":[[2,1,2,1,1]],"他部署":[[3]*5]}
        self.assertEqual(r.scores(85,g,True)["total"],65.8)
        self.assertEqual(r.tenth(Fraction(1235,100)),12.4)
        g["部下"][0][2]=None
        self.assertIsNone(r.scores(85,g,True)["total"])

    def test_no_unvalidated_marks(self):
        for x in (True, -1,4,0.5,"3"):
            d=sim.employee()
            nominate(d)["ratings"][0]["answers"][0]=x
            self.reject(d)

    def test_missing_is_not_zero(self):
        d=sim.employee()
        nominate(d)["ratings"][2]["answers"][2]=None
        score=self.case(d)["review"]
        self.assertIsNone(score["total"])
        self.assertEqual(score["missing"],["同僚"])

    def test_same_instruction_development_queue(self):
        d=sim.employee(True)
        for item in nominate(d)["ratings"][-2:]:
            item["instruction"]="CMD-100"
        private,_=split_data(self.db,d)
        self.assertEqual(private["queue"][0]["owner"],"TRAIN")
        self.assertEqual(private["queue"][0]["due"],"2024-02-25")

    def test_identical_model_and_coordinated_marks(self):
        d=sim.employee(True)
        for entry in d["personnel"]["seats"]:
            if entry["role"] in ("LANG","PUBLISH"):
                entry["model"]="SHARED"
        sim.refresh(d)
        self.assertIn("同一モデル",str(self.case(d)["issues"]))
        for item in nominate(d)["ratings"][-2:]:
            item["answers"]=[0]*len(r.ITEMS[item["relation"]])
        self.assertIn("低評価",str(self.case(d)["issues"]))

    def test_A7_recusal_repeat_origin_stale_work(self):
        d=sim.employee()
        rows=nominate(d)["ratings"]
        rows[1]["proof"]=rows[0]["proof"]
        self.reject(d)
        rows[1]["proof"]="EX-1"
        self.reject(d)
        rows[1]["proof"]="NEW"
        rows[1]["origin"]=rows[0]["origin"]
        self.assertIsNone(self.case(d)["review"]["total"])
        rows[1]["run"]="RUN-88"
        self.reject(d)
        d=sim.employee()
        nominate(d)["ratings"][1]["by"]="AI-01-V1"
        self.assertIsNone(self.case(d)["review"]["total"])

    def test_no_details_in_browser_data(self):
        d=sim.employee(True)
        nominate(d)["nominations"][0]["concern"]="限定の原票"
        private,_=split_data(self.db,d)
        self.assertIn("限定の原票",canonical(private))
        web=canonical(office.view(self.db))
        for term in ("限定の原票","RATE-","PROC-","ROOT-","REC-01","components","instruction",
                     "報復疑い","answers","TRAINへ","RATER","VOTE-"):
            self.assertNotIn(term,web)
        public=office.view(self.db)["organization"]["five"]
        self.assertNotIn("total",canonical(public))
        self.assertNotIn("components",canonical(public))
        self.assertNotIn("queue",public)


class Mobility(Fixtures):
    def test_A4_verified_cross_unit(self):
        d=sim.employee()
        result,org=split_data(self.db,d)
        c=result["cases"][0]["scouts"][0]
        self.assertTrue(c["candidate"])
        self.assertEqual(c["tests"],[[80,90]]*2)
        self.assertEqual(c["net"],240)
        self.assertEqual(org["five"]["cards"][0]["moves"],["D4"])
        self.assertEqual(org["people"][0]["division"],"D3")
        self.assertEqual(self.db.read()[0]["personnel"]["seats"][0]["joint"],[])

    def test_limits_handover_capacity_papers(self):
        for k,v in (("capacity",False),("replacement",None),("conflict",True),("end","2024-01-01")):
            d=sim.employee()
            nominate(d)["scouts"][0][k]=v
            self.assertFalse(self.case(d)["scouts"][0]["candidate"])
        d=sim.employee()
        d["personnel"]["status"]["AI-01-V1"]["handover"]=False
        sim.refresh(d)
        self.assertFalse(self.case(d)["scouts"][0]["candidate"])
        d=sim.employee()
        nominate(d)["scouts"][0]["papers"][1]["paper"]="PAPER-0"
        self.assertFalse(self.case(d)["scouts"][0]["candidate"])

    def test_aptitude_recheck_and_no_need(self):
        d=sim.employee()
        d["personnel"]["exams"][0]["results"]["D4"][1][4]=False
        sim.refresh(d)
        self.assertFalse(self.case(d)["scouts"][0]["candidate"])
        d=sim.employee()
        d["personnel"]["plans"]={}
        sim.refresh(d)
        self.assertFalse(self.case(d)["scouts"][0]["candidate"])

    def test_A5_nineteen_twenty_and_no_recommendation(self):
        for n,expected in ((19,None),(20,"L4")):
            d=sim.employee(n=n,score=95,level="L3")
            out=self.case(d)
            self.assertEqual(len(out["endorsements"]),1)
            self.assertEqual(out["promotion"],expected)
            nominate(d)["nominations"]=[]
            self.assertEqual(self.case(d)["promotion"],expected)

    def test_specialist_reuse_needs_proof(self):
        d=sim.employee()
        nominate(d)["nominations"][0]["reuse"]=None
        self.assertFalse(self.case(d)["endorsements"])

    def test_nomination_cannot_serve_as_final_audit(self):
        d=sim.employee()
        d["five"]["identity"]["CLIENT-V1"]="ROOT-FINAL"
        out=self.case(d)
        self.assertFalse(out["promotion"])
        self.assertFalse(out["endorsements"])

    def test_alerts_are_private_and_work_without_votes_or_case(self):
        for sig in r.SIGNALS:
            d=sim.employee()
            d["five"].update(alerts=[dict(seat="AI-01-V1",signal=sig,proof="SAFE-88")],cases=[])
            db=self.fresh()
            report,org=split_data(db,d)
            self.assertEqual(report["queue"][0]["owner"],"AUDIT")
            self.assertIsNone(org["people"][0]["promotion"])
            self.assertFalse(org["people"][0]["moves"])
            self.assertNotIn(sig,canonical(org))
            self.assertFalse(db.read()[0]["stops"])
            del d["five"]
            office.run(db,d)
            self.assertIsNone(office.view(db)["organization"]["people"][0]["promotion"])

    def test_critical_ignores_scores_and_stops_remain_manual(self):
        d=sim.employee()
        d["personnel"]["work"][0]["serious"]=True
        sim.refresh(d)
        _,org=split_data(self.db,d)
        self.assertEqual(org["people"][0]["support"],["停止審査"])
        self.assertIsNone(org["people"][0]["promotion"])
        self.assertFalse(self.db.read()[0]["stops"])


class Committee(Fixtures):
    def test_A6_audit_overrides_four_votes(self):
        d=sim.committee(self.db,True)
        before=self.db.read()[0]
        private,org=split_data(self.db,d)
        vote=private["committees"][0]
        self.assertEqual((vote["yes"],vote["decision"]),(4,"保留"))
        self.assertEqual(org["trials"][0]["targets"],[])
        self.assertEqual(before["candidates"],self.db.read()[0]["candidates"])
        self.assertNotIn("重大指摘が未解決",canonical(org))

    def test_all_vote_combinations(self):
        for votes in product((False,True),repeat=5):
            db=self.fresh()
            d=sim.committee(db)
            c=d["five"]["committees"][0]
            for v,yes in zip(c["votes"],votes):
                v["choice"]="賛成" if yes else "反対"
                v["seal"]=r.seal_vote(c,v)
            _,org=split_data(db,d)
            expected=sum(votes)>=4 and votes[1] and votes[4]
            self.assertEqual(bool(org["trials"][0]["targets"]),expected,votes)

    def test_attendance_conflicts_and_dissent(self):
        for changes in (dict(by="AUTHOR-V1"),dict(critical=True),dict(conflict=True),
                        dict(sealed=False),dict(reason=None),dict(choice="判断保留"),None):
            db=self.fresh()
            d=sim.committee(db)
            c=d["five"]["committees"][0]
            if changes:
                b=c["votes"][0]
                b.update(changes)
                b["seal"]=r.seal_vote(c,b)
            else:
                c["votes"].pop(0)
            self.assertEqual(split_data(db,d)[0]["committees"][0]["decision"],"保留")

    def test_no_vote_replacement_or_different_round(self):
        d=sim.committee(self.db)
        c=d["five"]["committees"][0]
        c["votes"][0]["choice"]="反対"
        self.reject(d)
        c["run"]="OLD"
        self.reject(d)

    def test_A8_expired_after_new_proposal(self):
        d=sim.committee(self.db)
        _,org=split_data(self.db,d)
        self.assertEqual(org["trials"][0]["targets"],["D4"])
        office.control(self.db,dict(action="reject",target="CAPTION",reason="模擬検査",
                                    revision=self.db.read()[2]))
        office.propose(self.db,"字幕同期検証")
        self.assertFalse(office.view(self.db)["organization"]["five"]["committees"])


class Persistence(Fixtures):
    def test_A8_old_input_no_new_fields(self):
        d=sim.employee()
        del d["five"]
        office.run(self.db,d)
        self.assertNotIn("five",self.db.read()[0])
        self.assertNotIn("five",office.view(self.db)["organization"])

    def test_A8_idempotence_and_replacement(self):
        d=sim.employee()
        self.assertTrue(office.run(self.db,d))
        before=self.db.read()
        self.assertFalse(office.run(self.db,d))
        self.assertEqual(self.db.read(),before)
        nominate(d)["ratings"][0]["answers"]=[2]*5
        self.reject(d)

    def test_actual_mock_mismatch_and_basis(self):
        d=sim.employee()
        d["five"]["mode"]="実資料"
        self.reject(d)
        d=sim.employee()
        d["five"]["basis"]="stale"
        self.reject(d)
        d=sim.employee()
        del d["personnel"]
        self.reject(d)

    def test_stop_and_restore_recheck(self):
        d=sim.employee()
        office.run(self.db,d)
        restore(self.db,self.root/"restored")
        db=Ledger(self.root/"restored")
        self.addCleanup(db.close)
        view=office.view(db)
        self.assertIn("ALL",view["stops"])
        self.assertTrue(view["organization"]["five"]["cards"][0]["hold"])
        self.assertFalse(view["organization"]["people"][0]["promotion"])

    def test_file_intake_and_protected_symlink(self):
        d=sim.employee()
        p=self.root
        (p/"todo").write_text("- [ ] 確認 **確認** <!-- todo:T38 project:架空 -->")
        data=dict(meta={k:d[k] for k in ("as_of","mode","version")},
                  slots=[dict(s,schedule=list(SCHEDULES)[ix]) for s,ix in zip(d["slots"],(0,1,2,0,3))],
                  jobs=[{k:j[k] for k in ("id","title","priority","due","status","next")} for j in d["jobs"]],
                  traffic=d["traffic"],investment={},revenue=d["revenue"])
        for key,value in data.items():
            (p/(key+".json")).write_text(canonical(value))
        d.update(snapshot(p,p/"todo"))
        sim.refresh(d)
        for key in ("personnel","continuity","five"):
            (p/(key+".json")).write_text(canonical(d[key]))
        saved=snapshot(p,p/"todo")
        self.assertEqual(split_data(self.db,saved)[0]["cases"][0]["review"]["total"],90)
        (p/"five.json").rename(p/"five")
        (p/"five.json").symlink_to(p/"five")
        with self.assertRaises(ValueError):
            snapshot(p,p/"todo")


class DecisionSheets(Fixtures):
    def test_private_sheets_and_veto(self):
        from review5_memo import sheets
        d=sim.committee(self.db,True)
        office.run(self.db,d)
        before=self.db.read()
        docs=sheets(self.db)
        self.assertEqual([x["審査"] for x in docs],["昇進","兼務","採用"])
        self.assertIn("240円",docs[1]["費用と純効果"])
        self.assertIn("発令不可",docs[2]["必要な判断"])
        self.assertNotIn("重大指摘が未解決",canonical(office.view(self.db)))
        self.assertEqual(before,self.db.read())

    def test_no_laundering_of_hold(self):
        from review5_memo import sheets
        d=sim.employee()
        d["five"]["alerts"]=[dict(seat="FINAL-V1",signal="監査不一致",proof="ISSUE-Z")]
        office.run(self.db,d)
        del d["five"]
        office.run(self.db,d)
        self.assertFalse(office.view(self.db)["organization"]["people"][0]["promotion"])
        self.assertEqual(sheets(self.db),[])

    def test_exam_and_row_auditor_separation(self):
        for key in ("work","exams"):
            d=sim.employee()
            for row in d["personnel"][key]:
                row["evaluator" if key=="work" else "auditor"]="FINAL-V1"
            sim.refresh(d)
            self.assertFalse(self.case(d)["scouts"][0]["candidate"])

    def test_receipt_fingerprint_private(self):
        office.run(self.db,sim.employee())
        raw=next(e for e in self.db.read()[1] if e["action"]=="受付")
        self.assertTrue(raw["detail"].startswith("HR5:"))
        self.assertNotIn(raw["detail"][4:],canonical(office.view(self.db)))

    def test_private_19_and_missing(self):
        from review5_memo import sheets
        d=sim.employee(True,n=19,score=95,level="L3")
        nominate(d)["ratings"].pop()
        office.run(self.db,d)
        first=sheets(self.db)[0]
        self.assertIn("19件",first["審査根拠"])
        self.assertIn("保留",first["必要な判断"])
        self.assertIn("逆評価 保留",first["内訳"])

    def test_no_sheet_after_rejection(self):
        from review5_memo import sheets
        office.run(self.db,sim.committee(self.db))
        self.assertIn("検証配属",sheets(self.db)[-1]["必要な判断"])
        office.control(self.db,dict(action="reject",target="CAPTION",reason="再検査",revision=self.db.read()[2]))
        self.assertNotIn("採用",[s["審査"] for s in sheets(self.db)])
