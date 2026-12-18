"""Entirely fictitious individuals. This fixture is never loaded by the application."""
from contextlib import closing
from copy import deepcopy
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import aptitude
import continuity
import divisions
import finance
import hr
import hr_evidence as evidence
import hr_policy as policy
import office
import rubrics
from intake import canonical, snapshot, SCHEDULES
from ledger import Ledger
from tacs import example, restore

DAY = "2024-03-25"
START = date(2024, 1, 1)


def marks(misses=()):
    grid = [[True] * 5 for _ in range(5)]
    for row, col in misses:
        grid[row][col] = False
    return grid


def seat(uid="AI-01", role="DEV", division="D1", **kw):
    return dict(uid=uid, seat=uid+"-V1", role=role, division=division, joint=[], level="L2",
                track="専門", model="MOD-A", environment="ENV-A", prompt="PR-A",
                skills="検証用の架空技能", since=START.isoformat()) | kw


def breakdown(n):
    result = []
    for limit in reversed(hr.WEIGHTS):
        result.insert(0, [min(n, limit), limit])
        n -= result[0][0]
    return result


def rows(score=85, count=10, groups=1):
    return [dict(date=(START + timedelta(days=28*i + j%28)).isoformat(),
                 points=[p for p, _ in breakdown(score)], serious=False)
            for i in range(groups) for j in range(count)]


def fixture(n=10, score=85, day="2024-01-29"):
    data = dict(example(), as_of=day, investment={}, jobs=[], tasks={})
    witnesses = dict(auditor="AI-02-V1", evaluator="AI-03-V1")
    results = dict(D1=marks([(0,0),(1,0),(1,2),(3,3)]),
                   D2=marks([(1,0),(2,3)]), D3=marks([(0,1),(0,3)]), D4=marks([(0,0),(1,1)]),
                   D5=marks([(1,1)]), D6=marks([(1,4)]))
    demand = dict(role="DEV", task="旧版再現の回帰試験", gain=None, saving=120,
                  quality="版の取り違えを防止", impact="現職の代行が必要", kind="期限付き検証")
    hrdata = dict(mode="模擬", policy=rubrics.VERSION, allocation={},
                  seats=[seat(), seat("AI-02", "CHECK", "HQ"), seat("AI-03", "REVIEW", "HQ")],
                  exams=[dict(seat="AI-01-V1", date=day, mode="模擬", version=aptitude.VERSION,
                              proof="EX-1", results=results, **witnesses)],
                  status={"AI-01-V1":dict(**witnesses, clear=True, advanced=False, handover=True,
                                         proof="ST-1", runs=[f"RUN-{i}" for i in range(n)])},
                  plans={"D2":dict(issue="旧版の確認", plan="検証用標本を増やす", progress="試作",
                                   quality=[8, 10], needs=[demand])}, work=[], training=[])
    reviews = []
    for i in range(n):
        key = f"JOB-{i}"
        data["jobs"].append(dict(example()["jobs"][0], id=key, title="模擬試験"))
        when = (START + timedelta(days=i%28)).isoformat()
        r = dict(job=key, by="DEV", check="CHECK", date=when, ref=f"ITEM-{i}", proof=f"TEST-{i}",
                 verified=True, metrics={"品質適合":True, "規則遵守":True, "初回合格":True,
                     "改善採用":True, "事故予防":False, "短縮分":5, "代表者短縮分":1,
                     "利益寄与円":0, "費用削減円":0}, lesson=None)
        reviews.append(r)
        w = dict(seat="AI-01-V1", job=key, ref=r["ref"], proof=r["proof"], date=when,
                 version=data["version"], policy=rubrics.VERSION, run=f"RUN-{i}", output=f"OUT-{i}",
                 mode=data["mode"], division="D1", checks=breakdown(score), attributable=True,
                 context=dict(zip(evidence.CONTEXT, ("標準","小規模","一工程","実装","影響なし"))),
                 serious=False, fault=None, **witnesses)
        hrdata["work"].append(w)
    data["personnel"] = hrdata
    notes = [dict(job=j["id"], done="試験完了", remaining="次工程", ref="NOTE-"+j["id"],
                  issue="検証", pending="なし", to="QA") for j in data["jobs"]]
    data["continuity"] = dict(observed_at=day+"T08:00:00+09:00", notes=notes, reviews=reviews)
    reseal(data)
    return data


def reseal(d):
    h, c = d["personnel"], d["continuity"]
    h["basis"] = c["basis"] = continuity.basis(d)
    for row, review in zip(h["work"], c["reviews"]):
        row["seal"] = evidence.binding(row, h["seats"][0], review)


class Boundaries(TestCase):
    def test_rubric_contract_and_weights(self):
        self.assertEqual(set(rubrics.CRITERIA), {r["id"] for r in hr.roster()})
        self.assertEqual(36, len(set(rubrics.CRITERIA.values())))
        self.assertEqual(hr.WEIGHTS, (25, 25, 15, 15, 10, 10))
        for r in rubrics.table():
            self.assertTrue(r["product"] and r["acceptance"] and r["kpi"])
            self.assertEqual(6, len(set(r["checks"].values())))
        self.assertEqual(100, sum(aptitude.WEIGHTS))
        self.assertEqual(set(aptitude.TASKS), set(divisions.DIVISIONS))
        self.assertEqual(30, sum(map(len, aptitude.TASKS.values())))

    def test_all_scores(self):
        for n in range(101):
            out = policy.score(rows(n, 3))
            self.assertEqual(n, out["score"])
            self.assertEqual("D" if n < 60 else "C" if n < 70 else "B" if n < 80 else
                             "A" if n < 90 else "S", out["grade"])
        self.assertIsNone(policy.score(rows(100, 2))["score"])

    def test_evidence_limits(self):
        for bad in ([[-1,5]], [[True,3]], [[1,0]], [[3,2]], [[3.0,3]], [[1,10001]]):
            with self.assertRaises(ValueError):
                evidence.points(bad*6, {}, True)
        self.assertIsNone(evidence.points(breakdown(100), {}, True))
        m = {"品質適合":True, "規則遵守":False}
        self.assertIsNone(evidence.points(breakdown(100), m, True))

    def test_promotion_edges(self):
        for level, target, n, weeks, threshold in (("L2","L3",10,4,85), ("L3","L4",20,8,90),
                                                   ("L4","L5",30,12,92)):
            def evaluate(score=threshold, minus=0, days=0, advanced=True):
                end = START + timedelta(days=weeks*7-days)
                r = rows(score, 10, weeks//4)[:n-minus]
                b = policy.periods(START.isoformat(), end.isoformat(), r)
                return policy.promotion(level, b, r, True, advanced)
            self.assertEqual(target, evaluate())
            self.assertIsNone(evaluate(threshold-1))
            self.assertIsNone(evaluate(minus=1))
            self.assertIsNone(evaluate(days=1))
            if level == "L4":
                self.assertIsNone(evaluate(advanced=False))
        self.assertIsNone(policy.promotion("L1", [], [], False, True))
        self.assertEqual("L2", policy.promotion("L1", [], [], True, False))
        self.assertIsNone(policy.promotion("L5", [], [], True, True))

    def test_nonoverlap_no_missing_penalty(self):
        for n, expected in ((59,2), (60,1), (69,1), (70,0)):
            r = rows(n, 3, 3)
            b = policy.periods("2024-01-01", DAY, r)
            self.assertEqual(expected, len(policy.support(b)))
            self.assertEqual("2024-01-29", b[1]["start"])
            self.assertEqual("2024-02-25", b[1]["end"])
            for missing in (3, 6):
                q = r.copy()
                q.pop(missing)
                self.assertEqual([], policy.support(policy.periods("2024-01-01", DAY, q)))
            self.assertEqual([], policy.support(b[:1]))

    def test_exam_edges(self):
        self.assertEqual(100, aptitude.assess(marks())["score"])
        self.assertFalse(aptitude.assess(marks([(3,4)]))["passed"])
        self.assertFalse(aptitude.assess(marks([(2,2)]))["passed"])
        for bad in ([], [[1]*5]*5, [[True]*4]*5):
            with self.assertRaises(ValueError):
                aptitude.assess(bad)

    def test_move_edges(self):
        for current, new, demand, passed, transfer, expected in (
                (80,85,True,True,True,1), (79,84,True,True,True,0), (81,85,True,True,True,0),
                (80,85,False,True,True,0), (80,85,True,False,True,0), (80,85,True,True,False,0)):
            exams = {"D1":dict(score=current), "D2":dict(score=new, passed=passed)}
            result = policy.options(seat(), exams, {"D2":[dict(role="DEV")]*int(demand)}, transfer)
            self.assertEqual(expected, len(result))


class Shadow(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = Ledger(self.root / "journal")
        self.addCleanup(self.db.close)
        self.d = fixture()
        self.h = self.d["personnel"]

    def card(self):
        return office.view(self.db)["organization"]["people"][0]

    def invalid(self, d):
        before = self.db.read()
        with self.assertRaises((ValueError, KeyError, TypeError)):
            office.run(self.db, d)
        self.assertEqual(before, self.db.read())

    def test_projection_and_replay(self):
        self.assertTrue(office.run(self.db, self.d))
        state = self.db.read()
        p = self.card()
        self.assertEqual([81,91,92,89,95,98], [t["score"] for t in p["tests"].values()])
        self.assertEqual(85,p["latest"]["score"])
        self.assertEqual("L3", p["promotion"])
        self.assertEqual(["D2"], [x["target"] for x in p["moves"]])
        self.assertEqual(([],[],hr.roster()), (state[0]["marks"], state[0]["stops"],state[0]["roles"]))
        self.assertFalse(office.run(self.db, self.d))
        self.assertEqual(state, self.db.read())

    def test_all_role_paths(self):
        for role in hr.roster():
            d = fixture(3)
            h = d["personnel"]
            h["seats"][0]["role"] = role["id"]
            if role["id"] in evidence.INDEPENDENT:
                h["seats"][0]["division"] = "HQ"
            if role["id"] == "CHECK":
                h["seats"][1]["role"] = "AUDIT"
            if role["id"] == "REVIEW":
                h["seats"][2]["role"] = "CHRO"
            for r, w in zip(d["continuity"]["reviews"], h["work"]):
                r.update(by=role["id"], check=h["seats"][1]["role"])
                w.update(division=h["seats"][0]["division"])
            reseal(d)
            with closing(Ledger(self.root / role["id"])) as db:
                office.run(db, d)
                self.assertEqual(85, office.view(db)["organization"]["people"][0]["latest"]["score"])

    def test_unconfirmed_not_zero(self):
        for bad in ("attributable","checks","context"):
            d = fixture(3)
            r = d["personnel"]["work"][0]
            if bad == "context":
                r["context"]["external"] = None
            elif bad == "checks":
                r["checks"][3] = None
            else:
                r["attributable"] = False
            reseal(d)
            with closing(Ledger(self.root / bad)) as db:
                office.run(db, d)
                p = office.view(db)["organization"]["people"][0]
                self.assertIsNone(p["latest"]["score"])
                self.assertEqual([],p["support"])

    def test_self_audit_collisions_and_versions(self):
        for change in (dict(auditor="AI-01-V1"), dict(evaluator="AI-01-V1"), dict(proof="TEST-1"),
                       dict(evaluator="AI-02-V1"), dict(output="OUT-1"), dict(run="RUN-1"),
                       dict(run="ITEM-1"), dict(mode="実資料"), dict(job="JOB-1"), dict(division="D6"),
                       dict(policy="HR-2"), dict(version="changed"), dict(date="2024-01-11")):
            d = deepcopy(self.d)
            d["personnel"]["work"][0].update(change)
            reseal(d)
            self.invalid(d)
        self.h["work"].pop()
        self.invalid(self.d)

    def test_no_success_selection(self):
        self.h["status"]["AI-01-V1"]["runs"].append("MISSING")
        self.invalid(self.d)
        self.h["status"]["AI-01-V1"]["runs"].pop()
        self.d["continuity"]["reviews"][1]["metrics"]["初回合格"] = False
        self.invalid(self.d)

    def test_serious_precedence_no_auto_stop(self):
        self.h["work"][0]["serious"] = True
        reseal(self.d)
        office.run(self.db, self.d)
        self.assertEqual(["停止審査"], self.card()["support"])
        self.assertIsNone(self.card()["promotion"])
        self.assertEqual([], self.card()["moves"])
        self.assertEqual([], self.db.read()[0]["stops"])

    def test_no_transfer_without_audit(self):
        self.h["status"]["AI-01-V1"]["clear"] = False
        office.run(self.db, self.d)
        self.assertEqual([], self.card()["moves"])
        self.assertIsNone(self.card()["promotion"])

    def test_legacy_and_restored(self):
        office.run(self.db, example() | {"as_of":"2024-01-01","jobs":[],"investment":{},"tasks":{}})
        self.assertEqual([],office.view(self.db)["organization"]["people"])
        office.run(self.db, self.d)
        restore(self.db,self.root/"backup")
        with closing(Ledger(self.root/"backup")) as db:
            view = office.view(db)
            self.assertEqual(["ALL"],view["stops"])
            self.assertEqual([],view["organization"]["people"][0]["moves"])
            self.assertIsNone(view["organization"]["people"][0]["promotion"])

    def test_history_is_separate(self):
        office.run(self.db, self.d)
        self.d["as_of"] = "2024-02-01"
        self.d["continuity"]["observed_at"] = "2024-02-01T09:00:00+09:00"
        self.h["seats"].append(seat(seat="AI-01-V2", division="D2", model="MOD-B",
                                    since="2024-01-30", joint=["D3"]))
        self.h["status"] = {}
        reseal(self.d)
        office.run(self.db, self.d)
        p = self.card()
        self.assertIsNone(p["latest"]["score"])
        self.assertEqual(["D1","D2"],[a["division"] for a in p["history"]])
        self.assertEqual(85, p["history"][0]["archived"][0]["score"])
        self.assertEqual("ST-1", p["history"][0]["previous_audit"])
        self.assertTrue(all(r["division"] == "D1" for r in p["work"]))
        self.assertEqual({}, p["tests"])
        self.h["seats"][0]["prompt"] = "PR-B"
        reseal(self.d)
        self.invalid(self.d)

    def test_status_gap_does_not_erase_last_closed_history(self):
        office.run(self.db, self.d)
        self.h["status"] = {}
        for day in ("2024-01-30", "2024-02-01"):
            if day == "2024-02-01":
                self.h["seats"].append(seat(seat="AI-01-V2", model="MOD-B", since="2024-01-31"))
            self.d["as_of"] = day
            self.d["continuity"]["observed_at"] = day + "T09:00:00+09:00"
            reseal(self.d)
            office.run(self.db, self.d)
            self.assertIsNone(self.card()["latest"]["score"])
            self.assertIsNone(self.card()["promotion"])
        self.assertEqual(85, self.card()["history"][0]["archived"][0]["score"])

    def test_missing_supplement_suppresses_old_candidates(self):
        office.run(self.db, self.d)
        self.d.pop("personnel")
        self.d.pop("continuity")
        office.run(self.db, self.d)
        self.assertIsNone(self.card()["promotion"])
        self.assertFalse(office.view(self.db)["organization"]["current"])

    def test_training_and_repeat(self):
        for i in (0, 3):
            r = self.d["continuity"]["reviews"][i]
            r["metrics"].update(不具合=True, 再発=i == 3)
            r["lesson"] = dict(topic="開発", cause="順序", impact="誤差", fix="整列", prevention="試験", test="再現")
            self.h["work"][i]["fault"] = "ORDER"
        self.h["training"] = [dict(seat="AI-01-V1", ref="ITEM-0", auditor="AI-02-V1", evaluator="AI-03-V1",
                                   date="2024-01-02", proof="ED-1", before="失敗", after="合格",
                                   condition="単体試験", effective=False)]
        reseal(self.d)
        office.run(self.db,self.d)
        self.assertIn("休止",self.card()["support"][0])
        self.assertEqual([], office.view(self.db)["organization"]["lessons"])

    def test_calendar_input(self):
        p = self.root
        d = deepcopy(self.d)
        (p/"todo").write_text("- [x] 検証 <!-- todo:T38 project:架空 -->")
        slots = [dict(r,schedule=list(SCHEDULES)[i]) for r,i in zip(d["slots"], (0,1,2,0,3))]
        for j in d["jobs"]:
            j.pop("source")
        for k,v in dict(meta={k:d[k] for k in ("mode","as_of","version")}, jobs=d["jobs"],
                        slots=slots, revenue=[], traffic={}, investment={}).items():
            (p/(k+".json")).write_text(canonical(v))
        base = continuity.basis(snapshot(p,p/"todo"))
        for k in ("personnel","continuity"):
            d[k]["basis"] = base
            (p/(k+".json")).write_text(canonical(d[k]))
        data = snapshot(p,p/"todo")
        self.assertEqual(base, continuity.basis(data))
        office.run(self.db,data)
        self.assertEqual("L3", self.card()["promotion"])

    def test_no_rescore_without_population(self):
        self.h["status"].clear()
        office.run(self.db,self.d)
        self.assertIsNone(self.card()["latest"]["score"])
        self.assertEqual([],self.card()["support"])

    def test_no_unchecked_trailing_input(self):
        self.h["work"][0]["checks"] = [None]*5 + [{"bad":1}]
        reseal(self.d)
        self.invalid(self.d)

    def test_same_outcome_under_new_ids(self):
        self.h["work"][1].update(job="JOB-0",date="2024-01-01")
        self.d["continuity"]["reviews"][1].update(job="JOB-0",date="2024-01-01")
        reseal(self.d)
        self.invalid(self.d)

    def test_unresolved_handover(self):
        self.d["continuity"]["notes"][0]["pending"] = "承認待ち"
        office.run(self.db,self.d)
        self.assertEqual(["JOB-0"],self.card()["pending"])
        self.assertFalse(self.card()["moves"])

    def test_status_proof_cannot_return_as_exam(self):
        office.run(self.db,self.d)
        self.d["as_of"] = "2024-01-30"
        self.d["continuity"]["observed_at"] = "2024-01-30T09:00:00+09:00"
        self.h["exams"].append(dict(self.h["exams"][0], date="2024-01-30", proof="ST-1"))
        self.h["status"]["AI-01-V1"]["proof"]="ST-2"
        reseal(self.d)
        self.invalid(self.d)

    def test_scoped_proposal_expires_on_rejection(self):
        base = {k:v for k,v in self.d.items() if k not in ("continuity","personnel")}
        office.run(self.db,base)
        office.propose(self.db,"字幕同期検証")
        old = self.db.read()[0]
        self.h["trials"] = {"CAPTION":dict(uid="TEMP-1", hash=old["candidates"][0]["hash"],
            mode="模擬", version=aptitude.VERSION, results=self.h["exams"][0]["results"],
            auditor="AI-02-V1", evaluator="AI-03-V1", proof="TRIAL-1", clear=True,
            gap="字幕同期の不足", checked_roles=[r["id"] for r in old["roles"]])}
        self.h["plans"]["D2"]["needs"][0].update(role="CAPTION",task="教材の同期検査")
        office.run(self.db,self.d)
        view = office.view(self.db)
        self.assertEqual(["D2"], view["organization"]["trials"][0]["targets"])
        self.assertEqual(old["candidates"], self.db.read()[0]["candidates"])
        office.control(self.db,dict(action="reject", target="CAPTION", reason="模擬差戻", revision=view["revision"]))
        office.propose(self.db,"字幕同期検証")
        self.assertFalse(office.view(self.db)["organization"]["trials"])

    def test_stopped_finance_still_renders(self):
        self.d["slots"][1]["enabled"] = False
        self.d["revenue"] = [dict(source="a8",id="ROW",kind="confirmed",amount=1,
                                  start="2024-01-01",end="2024-01-01")]
        self.h["allocation"] = {"ROW":"D2"}
        reseal(self.d)
        office.run(self.db,self.d)
        self.assertIsNone(office.view(self.db)["organization"]["cards"][1]["finance"]["month"]["profit"])

    def test_demote_after_two_full_windows_only(self):
        d = fixture(6,59,"2024-02-26")
        for i in (3,4,5):
            when = (START + timedelta(days=28+i)).isoformat()
            d["personnel"]["work"][i]["date"] = when
            d["continuity"]["reviews"][i]["date"] = when
        reseal(d)
        office.run(self.db,d)
        self.assertEqual(["教育・適性再検査","降格・配置転換"], self.card()["support"])
        self.assertEqual("L2", self.card()["level"])
        self.assertEqual([], self.card()["moves"])

    def test_actual_mode_never_consumes_mock_work(self):
        from test_authority import Harness
        self.db = Harness(self).db
        self.d.update(mode="実資料")
        self.h.update(mode="実資料")
        reseal(self.d)
        self.invalid(self.d)
        for w in self.h["work"]:
            w.update(mode="実資料")
        reseal(self.d)
        office.run(self.db,self.d)
        self.assertEqual(85, self.card()["latest"]["score"])
        self.assertEqual([],self.db.read()[0]["marks"])
        self.assertTrue(all(p["score"] is None for p in office.view(self.db)["staff"]))

    def test_reject_attached_audit_role(self):
        self.h["seats"][1]["joint"] = ["D3"]
        self.invalid(self.d)

    def test_no_links_or_action_channels(self):
        root = Path(__file__).parent
        js = (root/"ui.js").read_text().split("function organizationHeader")[1].split("function org()")[0]
        for term in ("fetch(", "innerHTML", "href", "send(", "ask(", "control(", "http:", "https:"):
            self.assertNotIn(term,js)
        for source in ("divisions","aptitude","hr_evidence","hr_policy","rubrics"):
            text = (root/(source+".py")).read_text()
            for term in ("http:", "https:", "ledger.change(", "subprocess", "requests.", "socket."):
                self.assertNotIn(term,text)


class Books(TestCase):
    def test_shared_and_missing_do_not_duplicate(self):
        data = [dict(id=k,source=k,kind="confirmed" if k in finance.REVENUE else "cost",
                     start="2024-01-01",end="2024-01-31",amount=100 if k in finance.REVENUE else 10)
                for k in finance.REVENUE + finance.COST]
        data.append(dict(data[0],id="site",scope="life",amount=500))
        book = finance.report(data+[data[0]],"2024-02-01")
        mapping = {k:"D1" for k in finance.REVENUE} | {k:"HQ" for k in finance.COST}
        result = divisions.finances(book,mapping,"2024-02-01")
        self.assertEqual(860,sum(x["month"]["profit"] for x in result.values()))
        self.assertEqual(-40,result["HQ"]["month"]["profit"])
        self.assertIsNone(result["D1"]["month"]["delta"])
        self.assertIsNone(result["D1"]["week"]["profit"])
        with self.assertRaises(ValueError):
            divisions.finances(book,mapping | {"site":"D3"},"2024-02-01")
        del mapping["api"]
        result = divisions.finances(book,mapping,"2024-02-01")
        self.assertEqual(10,result["未配賦"]["month"]["cost"])
        self.assertIsNone(result["D1"]["month"]["profit"])

    def test_last_closed_week(self):
        data = [dict(id=k+str(i),source=k,kind="confirmed" if k in finance.REVENUE else "cost",
                     start="2024-01-"+start,end="2024-01-"+end,amount=i)
                for k in finance.REVENUE + finance.COST for i,(start,end) in enumerate([("01","07"),("08","14")])]
        result = divisions.finances(finance.report(data,"2024-01-15"), {r["id"]:"D1" for r in data},"2024-01-15")
        self.assertEqual(5,result["D1"]["week"]["delta"])
        self.assertEqual(55.56,result["D1"]["week"]["margin"])
