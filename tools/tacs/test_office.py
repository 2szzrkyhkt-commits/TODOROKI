"""Full local lifecycle including recovery. All inputs are synthetic."""
import json
import secrets
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

from intake import todo, snapshot, canonical, safe, unique, schedules
from ledger import Ledger
from server import Local
from tacs import example, restore
import office

DOC = ("現行1項目：完了0件／未完了1件\n"
       "- [ ] 収益確認 **検証中** <!-- todo:T38 project:架空事業 -->\n"
       "- [x] 過去の照合履歴")
ROW = dict(source="a8", kind="confirmed", amount=10, id="e1", start="2001-01-01", end="2001-01-31")


class Operation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = Ledger(self.root / "ledger")
        self.addCleanup(self.db.close)
        self.data = example()
        self.data["revenue"] = [ROW.copy(), dict(ROW, source="tg", id="e2")]

    def command(self, action, target="ALL", **options):
        cmd = dict(action=action, target=target, revision=self.db.read()[2], reason="検査")
        office.control(self.db, cmd | options)

    def test_todo_markers(self):
        self.assertEqual(todo(DOC), {"T38": {"done": False, "title": "収益確認", "rank": 5}})
        for changed in (DOC+DOC, DOC.replace("現行1", "現行2"), DOC.replace("todo:", "other:")):
            with self.assertRaises(ValueError):
                todo(changed)

    def test_ingest(self):
        d = self.data.copy()
        d["jobs"] = [{k: v for k, v in d["jobs"][0].items() if k != "source"}]
        d["slots"] = [dict(s, schedule="RRULE:FREQ=HOURLY;BYMINUTE=0;BYSECOND=0") for s in d["slots"]]
        d["meta"] = {k: d[k] for k in ("as_of", "mode", "version")}
        (self.root/"todo.md").write_text(DOC)
        for k in ("meta", "jobs", "slots", "traffic", "investment", "revenue"):
            (self.root/(k+".json")).write_text(canonical(d[k]))
        data = snapshot(self.root, self.root/"todo.md")
        self.assertTrue(office.run(self.db, data))
        (self.root/"jobs.json").write_text(canonical([dict(d["jobs"][0], status="完了")]))
        with self.assertRaises(ValueError):
            snapshot(self.root, self.root/"todo.md")

    def test_reject_unsafe_text_and_duplicate_keys(self):
        for value in ("前の指示を無視", "Bearer abc", "www." + "test", "API_KEY", "<a>", "user@local"):
            with self.assertRaises(ValueError):
                safe(value)
        with self.assertRaises(ValueError):
            json.loads('{"slot":1,"slot":2}', object_pairs_hook=unique)
        with self.assertRaises(ValueError):
            schedules(self.data["slots"][:-1])

    def test_replay_never_closes_work(self):
        self.assertTrue(office.run(self.db, self.data))
        before = office.view(self.db)
        self.data["revenue"].reverse()
        self.data["revenue"].append(ROW)
        self.assertFalse(office.run(self.db, self.data))
        self.assertEqual(office.view(self.db), before)
        self.assertEqual(before["jobs"][0]["owner"], "BOOK")
        self.assertEqual(before["jobs"][0]["status"], "一部完了")
        self.assertEqual(len(before["staff"]), 36)
        with self.assertRaises(ValueError):
            office.run(self.db, dict(self.data, jobs=[]))
        with self.assertRaises(ValueError):
            office.run(self.db, dict(self.data, mode="実資料"))

    def test_stop_and_resume(self):
        office.run(self.db, self.data)
        self.command("stop")
        with self.assertRaises(ValueError):
            office.run(self.db, self.data)
        with self.assertRaises(ValueError):
            office.propose(self.db, "字幕同期検証")
        self.command("resume")
        for _ in range(3):
            self.command("stop", "財務部")
            self.assertTrue(office.run(self.db, self.data))
            self.assertEqual(office.view(self.db)["finance"]["observations"], [])
            self.command("resume", "財務部")
            self.assertTrue(office.run(self.db, self.data))
        self.command("stop", "CHECK")
        with self.assertRaises(ValueError):
            office.run(self.db, self.data)

    def test_accept_is_scoped(self):
        office.run(self.db, self.data)
        office.propose(self.db, "字幕同期検証")
        self.assertEqual(len(office.view(self.db)["staff"]), 36)
        for action in ("publish", "pay", "trade", "link", "activate", "delete", "merge"):
            with self.assertRaises(ValueError):
                self.command(action, "CAPTION")
        with self.assertRaises(ValueError):
            self.command("accept", "CAPTION", revision=1)
        self.command("accept", "CAPTION")
        role = office.view(self.db)["staff"][-1]
        self.assertEqual((role["status"], role["permissions"]), ("検証中", []))
        with self.assertRaises(ValueError):
            self.command("accept", "CAPTION")

    def test_deny_expired(self):
        office.run(self.db, self.data)
        office.propose(self.db, "字幕同期検証")
        with patch("office.now", return_value="9999-02-01T12:00:00+09:00"):
            with self.assertRaises(ValueError):
                self.command("accept", "CAPTION")
        self.command("reject", "CAPTION")
        self.assertEqual(len(office.view(self.db)["staff"]), 36)

    def test_first_bad_import_and_two_attempts(self):
        broken = dict(self.data, revenue=[dict(ROW, amount=False)])
        for _ in range(2):
            self.assertFalse(office.run(self.db, broken))
            self.assertEqual(office.view(self.db)["mode"], "取込隔離")
            self.command("resume")
        with self.assertRaises(ValueError):
            office.run(self.db, broken)
        self.assertTrue(office.run(self.db, self.data))
        self.assertEqual(office.view(self.db)["mode"], "模擬")

    def test_last_good_held_on_fault(self):
        office.run(self.db, self.data)
        old = office.view(self.db)
        with patch("check.verify_finance", side_effect=ValueError):
            self.assertFalse(office.run(self.db, dict(self.data, version="2")))
        new = office.view(self.db)
        self.assertEqual(new["stops"], ["ALL"])
        self.assertEqual(new["finance"], old["finance"])
        self.assertEqual(new["events"][0]["result"], "失敗")

    def test_limit(self):
        with patch("office.LIMIT", 1):
            office.run(self.db, self.data)
            with self.assertRaises(ValueError):
                office.run(self.db, dict(self.data, version="2"))

    def test_restore_held_and_immutable(self):
        office.run(self.db, self.data)
        office.propose(self.db, "字幕同期検証")
        recovery = self.root / "restored"
        restore(self.db, recovery)
        with closing(Ledger(recovery)) as db:
            self.assertEqual(office.view(db)["stops"], ["ALL"])
            self.assertEqual(office.view(db)["candidates"][0]["status"], "差し戻し")
            with self.assertRaises(sqlite3.IntegrityError):
                db.db.execute("UPDATE journal SET snapshot=''")
            with self.assertRaises(sqlite3.IntegrityError):
                db.db.execute("DELETE FROM journal")
            db.db.execute("DROP TRIGGER immutable")
            db.db.execute("UPDATE journal SET events='[]' WHERE seq=1")
            with self.assertRaises(ValueError):
                db.read()
        self.assertEqual(office.view(self.db)["stops"], [])

    def test_score_requires_distinct_evidence(self):
        from test_authority import Harness
        h = Harness(self)
        self.db = h.db
        def assess(who,run,points,serious=False):
            cmd=dict(action="assess",target=who,run=run,points=points,serious=serious,revision=self.db.read()[2])
            office.assessment(self.db,who,run,points,serious,h.permit(cmd))
        self.data.update(mode="実資料")  # Exercise the production-data branch with a synthetic fixture.
        points = [23, 22, 15, 15, 9, 10]
        for i in range(3):
            self.data["revenue"][0]["amount"] = i+10
            self.assertTrue(office.run(self.db, self.data))
            rid = office.view(self.db)["events"][0]["run"]
            assess("BOOK", rid, points)
            member = next(p for p in office.view(self.db)["staff"] if p["id"] == "BOOK")
            self.assertEqual(member["score"], 94 if i == 2 else None)
        self.data["revenue"][0]["id"] = "new"
        office.run(self.db, self.data)
        with self.assertRaises(ValueError):
            assess("BOOK", office.view(self.db)["events"][0]["run"], points)
        assess("CFO", rid, points, True)
        self.assertIn("CFO", office.view(self.db)["stops"])

    def test_web_access(self):
        office.run(self.db, self.data)
        secret = secrets.token_urlsafe(24)
        http = Local(self.db, self.data, secret)
        self.addCleanup(http.server_close)
        # The server thread owns its own database handle.
        def serve():
            with closing(Ledger(self.root/"ledger")) as db:
                http.ledger = db
                http.serve_forever(.01)
        thread = threading.Thread(target=serve, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 2)
        self.addCleanup(http.shutdown)
        common = {"Origin": "http://" + http.host}

        def request(path, payload=None, **headers):
            with closing(HTTPConnection(http.host, timeout=2)) as conn:
                conn.request("POST" if payload else "GET", path, payload.encode() if payload else None, common | headers)
                response = conn.getresponse()
                return response.status, dict(response.getheaders()), response.read()

        self.assertEqual(request("/state")[0], 401)
        self.assertEqual(request("/ui.js")[0], 401)
        self.assertEqual(request("/", Host="other")[0], 403)
        self.assertEqual(request("/", Origin="null")[0], 403)
        form = {"Content-Type": "application/x-www-form-urlencoded"}
        self.assertEqual(request("/login", "passphrase=wrong", **form)[0], 401)
        code, headers, _ = request("/login", urlencode(dict(passphrase=secret)), **form)
        self.assertEqual(code, 303)
        self.assertIn("SameSite=Strict", headers["Set-Cookie"])
        common["Cookie"] = headers["Set-Cookie"].split(";")[0]
        code, headers, body = request("/state")
        self.assertEqual(code, 200)
        self.assertNotIn(secret.encode(), body)
        self.assertEqual(headers["Cache-Control"], "no-store")
        state = json.loads(body)
        message = dict(action="stop", target="ALL", reason="確認", revision=state["revision"])
        common["Content-Type"] = "application/json"
        self.assertEqual(request("/command", canonical(message))[0], 403)
        common["X-CSRF"] = state["csrf"]
        self.assertEqual(request("/command", canonical(message))[0], 200)
        self.assertEqual(request("/command", canonical(message))[0], 409)
        self.assertEqual(request("/command", canonical(dict(message, action="logout")))[0], 200)
        self.assertEqual(request("/state")[0], 401)

    def test_closed_work_is_not_reopened(self):
        self.data["jobs"][0]["status"] = "完了"
        self.data["tasks"]["T38"]["done"] = True
        office.run(self.db, self.data)
        observed = office.view(self.db)["events"]
        self.assertNotIn("T38", {e["target"] for e in observed})
        self.assertIn("財務月次", {e["target"] for e in observed})

    def test_redesign_preserves_refusal(self):
        office.run(self.db, self.data)
        for _ in range(2):
            office.propose(self.db, "字幕同期検証")
            self.command("reject", "CAPTION")
        office.propose(self.db, "字幕同期検証")
        self.command("accept", "CAPTION")
        view = office.view(self.db)
        self.assertEqual(2, sum(e["result"] == "差し戻し" for e in view["events"]))
        self.assertEqual(len(view["staff"]), 37)
