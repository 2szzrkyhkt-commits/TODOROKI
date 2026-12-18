"""Protected workflow tests; keys, socket and journals are synthetic.

No OS accounts are provisioned. Separate UID ownership/trusted paths are tested
as validation logic and peer credentials, with a simulated operator/auditor
boundary for the positive workflow. Actual Ed25519 and SQLite CAS are used.
"""
import base64
from contextlib import closing
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import json
import os
import sqlite3
import subprocess
import socket
import time

from authority import Authority, Checkpoints, VERSION, OPENSSL, peer_uid
from intake import canonical
from ledger import Ledger
from tacs import restore, example
import office
import sample_review5 as sim
import review5_memo


class Harness:
    """Real ephemeral crypto + independent SQLite, simulated account separation."""
    def __init__(self, testcase):
        self.tmp=TemporaryDirectory()
        testcase.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.homes=self.root/"homes"; self.homes.mkdir(mode=0o700)
        self.audit=self.root/"audit"; self.audit.mkdir(mode=0o711)
        self.keys=[]
        for name in ("ceo","audit","wrong"):
            private=self.root/(name+".key"); public=self.root/(name+".pub")
            subprocess.run([OPENSSL,"genpkey","-algorithm","ED25519","-out",str(private)],check=True,capture_output=True)
            subprocess.run([OPENSSL,"pkey","-in",str(private),"-pubout","-out",str(public)],check=True,capture_output=True)
            self.keys.append(private)
        require_uid=os.getuid()
        assert require_uid>0, "Run synthetic tests as a non-root user"
        d=dict(version=VERSION,ledger_id="SYNTHETIC-LEDGER-ONLY",operator_uid=require_uid,
               auditor_uid=require_uid+1,ai_uid=require_uid+2,home_root=str(self.homes),audit_dir=str(self.audit),
               ceo_key=str(self.root/"ceo.pub"),audit_key=str(self.root/"audit.pub"))
        cfg=self.root/"authority.json"; cfg.write_text(canonical(d))
        self.config=cfg
        # CI has one mapped OS account. Substitute only trusted provisioning
        # and RPC transport; keep real config checks, signature, journal, CAS.
        trust=patch("authority.trusted",side_effect=lambda path,*a,**k:Path(path))
        trust.start(); testcase.addCleanup(trust.stop)
        self.auth=Authority(cfg)
        self.active=self.homes/"active"
        self.auth.auditor_uid=require_uid
        self.store=Checkpoints(self.auth,self.auth.marker(self.active,0,""))
        self.auth.auditor_uid=require_uid+1
        testcase.addCleanup(self.store.close)
        rpc=patch.object(self.auth,"exchange",side_effect=self.store.handle)
        self.transport=rpc.start(); testcase.addCleanup(rpc.stop)
        self.db=Ledger(self.active,self.auth)
        testcase.addCleanup(self.db.close)

    def permit(self,command,db=None,dual=False,wrong=False,mutator=None):
        db=db or self.db
        _,_,seq,tag=db.read()
        payload=self.auth.request(db.marker(seq,tag),command)
        if mutator: mutator(payload)
        msg=self.root/"message"; msg.write_bytes(canonical(payload).encode())
        result={"payload":payload}
        for name,key in (("ceo",self.keys[2] if wrong else self.keys[0]),("audit",self.keys[1])):
            if name=="audit" and not dual: continue
            sig=self.root/"sig"
            subprocess.run([OPENSSL,"pkeyutl","-sign","-inkey",str(key),"-rawin","-in",str(msg),"-out",str(sig)],
                           check=True,capture_output=True)
            result[name]=base64.b64encode(sig.read_bytes()).decode()
        return result

    def command(self,action,target="CAPTION",db=None):
        db=db or self.db
        return dict(action=action,target=target,reason="架空検査",revision=db.read()[2])

    def control(self,action,target="CAPTION",db=None,dual=False):
        db=db or self.db
        command=self.command(action,target,db)
        office.control(db,command,self.permit(command,db,dual))


class Protected(TestCase):
    def setUp(self):
        self.h=Harness(self); self.db=self.h.db

    def committee(self):
        d=sim.committee(self.db)
        self.assertTrue(office.run(self.db,d))
        self.assertTrue(office.view(self.db)["candidates"][0]["accept_ready"])
        return d

    def denied(self,db,cmd,permit=None):
        before=db.read()
        with self.assertRaises((ValueError,TypeError)):
            office.control(db,cmd,permit)
        self.assertEqual(db.read(),before)

    def test_unprotected_real_input_and_direct_change_denied(self):
        with closing(Ledger(self.h.root/"legacy")) as db:
            d=example(); d["mode"]="実資料"
            with self.assertRaises(ValueError): office.run(db,d)
            with self.assertRaises(ValueError):
                with db.change() as (s,_,log):
                    s["report"]={"mode":"実資料"}; log("CEO","架空","ALL","記録","試験")
            self.assertEqual(db.read()[2],0)

    def test_real_mode_protected_and_legacy_copy_denied(self):
        d=example(); d["mode"]="実資料"
        self.assertTrue(office.run(self.db,d))
        archive=self.h.homes/"archive"; self.db.backup(archive)
        with self.assertRaises(ValueError): Ledger(archive)
        with self.assertRaises(ValueError): Ledger(archive,self.h.auth)
        self.assertEqual(office.view(self.db)["mode"],"実資料")
        self.assertTrue(office.view(self.db)["protected"])

    def test_rollback_copy_and_truncation_detected(self):
        self.committee()
        archive=self.h.homes/"old"; self.db.backup(archive)
        self.h.control("reject")
        self.assertFalse(office.view(self.db)["candidates"][0]["accept_ready"])
        with self.assertRaises(ValueError): Ledger(archive,self.h.auth)
        # Actually replace active DB/key with the old archive in the synthetic folder.
        import shutil
        self.db.close()
        for name in ("tacs.sqlite","seal.key"):
            shutil.copyfile(archive/name,self.h.active/name)
        with self.assertRaises(ValueError): Ledger(self.h.active,self.h.auth)

    def test_tail_truncation_detected(self):
        self.committee(); self.h.control("reject")
        self.db.db.execute("DROP TRIGGER keep_history")
        self.db.db.execute("DELETE FROM journal WHERE seq=(SELECT max(seq) FROM journal)")
        with self.assertRaises(ValueError): self.db.read()

    def test_interruption_after_anchor_advance_locks(self):
        self.committee()
        cmd=self.h.command("reject"); permit=self.h.permit(cmd)
        def lost_reply(req):
            self.h.store.handle(req)
            if req["op"]=="advance": raise OSError("simulated lost response")
        with patch.object(self.h.auth,"exchange",side_effect=lost_reply):
            with self.assertRaises(OSError): office.control(self.db,cmd,permit)
        with self.assertRaises(ValueError): self.db.read()
        with self.assertRaises(ValueError): Ledger(self.h.active,self.h.auth)

    def test_signature_missing_wrong_key_tamper_and_replay(self):
        self.committee()
        cmd=self.h.command("accept")
        self.denied(self.db,cmd)
        self.denied(self.db,cmd,self.h.permit(cmd,wrong=True))
        good=self.h.permit(cmd)
        for field,value in (("action","reject"),("target","ALL"),("reason","別理由"),("revision",cmd["revision"]+1)):
            self.denied(self.db,dict(cmd,**{field:value}),good)
        for mutator in (lambda p:p.update(issued=0,expires=1),
                        lambda p:p.update(issued=int(time.time())+60,expires=int(time.time())+90),
                        lambda p:p["marker"].update(tag="0"*64),
                        lambda p:p["marker"].update(ledger="OTHER-LEDGER-ID"),
                        lambda p:p["marker"].update(home=str(self.h.homes/"other"))):
            self.denied(self.db,cmd,self.h.permit(cmd,mutator=mutator))
        office.control(self.db,cmd,good)
        self.assertEqual(self.db.read()[0]["roles"][-1]["permissions"],[])
        self.assertEqual(len(self.db.read()[0]["roles"]),37)
        self.denied(self.db,cmd,good)
        self.denied(self.db,self.h.command("accept"),good)

    def test_low_level_guard_requires_signed_exact_transition(self):
        self.committee()
        before=self.db.read()
        def modify(s,log):
            c=s["candidates"][0]
            s["roles"].append(c["role"])
            c["status"]="検証中"
            log("CEO","検証配属","CAPTION","検証中","架空の不適格操作")
        for kw in ({},{"operation":"run"},{"operation":"propose"},{"operation":"failure"}):
            with self.assertRaises(ValueError):
                with self.db.change(**kw) as (s,_,log): modify(s,log)
            self.assertEqual(before,self.db.read())
        cmd=self.h.command("reject")
        with self.assertRaises(ValueError):
            with self.db.change(command=cmd,permit=self.h.permit(cmd)) as (s,_,log):
                modify(s,log)
        self.assertEqual(before,self.db.read())
        self.assertEqual(self.h.store.latest()["seq"],before[2])

    def test_protected_http_refuses_all_mutations(self):
        from http.client import HTTPConnection
        from urllib.parse import urlencode
        from server import Local
        import threading
        self.committee()
        before=self.db.read()
        # HTTPServer handles each request in the main thread; client in another thread.
        with Local(self.db,None,"synthetic-test-password") as srv:
            srv.timeout=3
            def request(path,body=None,headers=None):
                with closing(HTTPConnection(srv.host,timeout=4)) as conn:
                    conn.request("POST" if body is not None else "GET",path,body,
                                 {"Origin":"http://"+srv.host}|(headers or {}))
                    res=conn.getresponse()
                    return res.status,dict(res.getheaders()),res.read()
            results=[]
            def client():
                code,head,_=request("/login",urlencode({"passphrase":"synthetic-test-password"}),
                                     {"Content-Type":"application/x-www-form-urlencoded"})
                results.append(code)
                cookie=head["Set-Cookie"].split(";")[0]
                code,_,raw=request("/state",headers={"Cookie":cookie})
                results.append(code)
                token=json.loads(raw)["csrf"]
                for action in ("accept","reject","stop","resume","run","recovery-release"):
                    command=dict(action=action,target="ALL" if action!="accept" else "CAPTION",
                                 reason="架空",revision=before[2])
                    code,_,_=request("/command",canonical(command).encode(),
                                    {"Cookie":cookie,"X-CSRF":token,"Content-Type":"application/json"})
                    results.append(code)
            t=threading.Thread(target=client)
            t.start()
            for _ in range(8): srv.handle_request()
            t.join(timeout=5)
            self.assertFalse(t.is_alive())
            self.assertEqual(results,[303,200]+[403]*6)
        self.assertEqual(before,self.db.read())

    def test_veto_cannot_be_overridden_even_with_valid_signature(self):
        office.run(self.db,sim.committee(self.db,critical=True))
        cmd=self.h.command("accept")
        self.denied(self.db,cmd,self.h.permit(cmd))
        self.assertEqual(len(self.db.read()[0]["roles"]),36)

    def test_restore_relocates_and_requires_dual_approval(self):
        self.committee()
        old=self.db.read()
        dest=self.h.homes/"new"
        command=dict(action="restore",target=str(dest),revision=old[2])
        with self.assertRaises(ValueError): restore(self.db,dest)
        with self.assertRaises(ValueError): restore(self.db,dest,self.h.permit(command))
        self.assertFalse(dest.exists())
        restore(self.db,dest,self.h.permit(command,dual=True))
        with self.assertRaises(ValueError): self.db.read()
        with closing(Ledger(dest,self.h.auth)) as db:
            v=office.view(db)
            self.assertTrue(v["recovery_pending"])
            self.assertIn("ALL",v["stops"])
            self.assertFalse(v["candidates"][0]["accept_ready"])
            self.h.control("resume","ALL",db)
            v=office.view(db)
            self.assertTrue(v["recovery_pending"])
            self.assertTrue(v["organization"]["five"]["cards"][0]["hold"])
            self.assertFalse(v["organization"]["people"][0]["promotion"])
            self.assertFalse(v["organization"]["people"][0]["moves"])
            self.assertFalse(v["candidates"][0]["accept_ready"])
            cmd=self.h.command("recovery-release","ALL",db)
            self.denied(db,cmd,self.h.permit(cmd,db,True))
            self.assertTrue(all("個別審査" not in x["必要な判断"] for x in review5_memo.sheets(db)))
            self.assertEqual(len(db.read()[0]["roles"]),36)

    def test_no_guarded_home_symlink(self):
        alias=self.h.homes/"alias"; alias.symlink_to(self.h.active)
        with self.assertRaises(ValueError): Ledger(alias,self.h.auth)

    def test_cas_rejects_stale_and_equal_sequence_fork(self):
        self.committee()
        latest=self.h.store.latest()
        forged=dict(latest,tag="f"*64)
        for req in (dict(op="check",old=forged),dict(op="advance",old=latest,new=forged),
                    dict(op="advance",old=forged,new=dict(latest,seq=latest["seq"]+1))):
            with self.assertRaises(ValueError): self.h.store.handle(req)
        self.assertEqual(latest,self.h.store.latest())

    def test_missing_anchor_and_distinct_uid(self):
        self.committee()
        with patch.object(self.h.auth,"exchange",side_effect=OSError("no custodian")):
            with self.assertRaises(OSError): self.db.read()
        config=json.loads(self.h.config.read_text())
        config["ai_uid"]=config["operator_uid"]; self.h.config.write_text(canonical(config))
        with self.assertRaises(ValueError): Authority(self.h.config)
        with patch("authority.os.getuid",return_value=self.h.auth.ai_uid):
            with self.assertRaises(ValueError): self.h.auth.operator()

    def test_actual_socketpair_protocol_and_peer_check(self):
        from authority import Handler, send, line
        from types import SimpleNamespace
        import threading
        self.committee()
        auth=self.h.auth; current=os.getuid(); marker=self.h.store.latest()
        answers=[]
        for expected in (current,current+2):
            a,b=socket.socketpair()
            with a,b:
                def client():
                    b.settimeout(4)
                    with b.makefile("rwb") as stream:
                        send(stream,dict(op="check",old=marker))
                        answers.append(line(stream))
                t=threading.Thread(target=client); t.start()
                with patch.object(auth,"operator_uid",expected):
                    Handler(a,None,SimpleNamespace(auth=auth,store=self.h.store))
                t.join(timeout=4)
        self.assertEqual(answers,[{"ok":True},{"ok":False}])
        self.assertEqual(marker,self.h.store.latest())

    def test_path_socket_endpoint_when_supported(self):
        from authority import Custodian, send, line
        import threading
        self.committee()
        auth=self.h.auth; current=os.getuid(); marker=self.h.store.latest()
        with patch.object(auth,"auditor_uid",current):
            try:
                server=Custodian(auth,self.h.store)
            except PermissionError:
                self.skipTest("AF_UNIX path socket creation blocked by execution environment")
            with server:
                server.timeout=3
                answers=[]
                def client():
                    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as sock:
                        sock.settimeout(4); sock.connect(str(auth.socket))
                        with sock.makefile("rwb") as stream:
                            send(stream,dict(op="check",old=marker)); answers.append(line(stream))
                t=threading.Thread(target=client); t.start()
                server.handle_request(); t.join(timeout=4)
                self.assertEqual(answers,[{"ok":True}])

    def test_actual_peer_uid(self):
        a,b=socket.socketpair()
        with a,b:
            # AF_UNIX kernel credentials are not a caller-supplied text field.
            self.assertEqual(peer_uid(a),os.getuid())


class TrustConfiguration(TestCase):
    def test_untrusted_path_is_rejected(self):
        from authority import trusted
        with TemporaryDirectory() as td:
            root=Path(td)
            f=root/"mutable.json"; f.write_text("{}"); f.chmod(0o666)
            with self.assertRaises(ValueError):
                trusted(f,0)
            alias=root/"alias"; alias.symlink_to(f)
            with self.assertRaises(ValueError):
                trusted(alias,0)


class Recovery(TestCase):
    def test_fresh_review_required_and_release_is_separate(self):
        h=Harness(self); db=h.db
        d=sim.employee()
        office.run(db,d)
        dest=h.homes/"recovery"
        command=dict(action="restore",target=str(dest),revision=db.read()[2])
        restore(db,dest,h.permit(command,dual=True))
        with closing(Ledger(dest,h.auth)) as recovered:
            h.control("resume","ALL",recovered)
            self.assertTrue(office.view(recovered)["recovery_pending"])
            office.run(recovered,d)
            cmd=h.command("recovery-release","ALL",recovered)
            with self.assertRaises(ValueError): office.control(recovered,cmd,h.permit(cmd,recovered,True))
            # New packet day, unique proofs, and a genuinely later independently reviewed work row.
            state=recovered.read()[0]
            from datetime import date,timedelta
            d["as_of"]="2024-02-26"; d["version"]="NEW-ROUND"
            d["continuity"]["observed_at"]="2024-02-26T08:00:00+09:00"
            c=d["five"]["cases"][0]
            d["five"].update(day=d["as_of"],previous=state["five"]["fingerprint"])
            c["case"]+="X"
            c["period"]=["2024-01-29","2024-02-25"]
            c["scouts"]=[]
            for row in d["personnel"]["status"].values(): row["proof"]+="X"
            for i in range(10):
                w=deepcopy(d["personnel"]["work"][i]); r=deepcopy(d["continuity"]["reviews"][i])
                when=(date(2024,1,30)+timedelta(days=i)).isoformat()
                r.update(date=when,ref=f"NEW-REF-{i}",proof=f"NEW-PROOF-{i}")
                w.update(date=when,version=d["version"],ref=r["ref"],proof=r["proof"],run=f"NEW-RUN-{i}",output=f"NEW-OUT-{i}")
                d["personnel"]["work"].append(w); d["continuity"]["reviews"].append(r)
                d["personnel"]["status"][w["seat"]]["runs"].append(w["run"])
            for row in c["ratings"]+c["nominations"]:
                row["proof"]+="X"
                row.update({k:w[k] for k in ("ref","run","output","job")})
                if "origin" in row: row["origin"]+="X"
                if row.get("reuse"): row["reuse"]+="X"
            sim.refresh(d)
            self.assertTrue(office.run(recovered,d))
            self.assertTrue(office.recovery_ready(recovered.read()[0]))
            self.assertTrue(office.view(recovered)["recovery_pending"])
            self.assertFalse(office.view(recovered)["organization"]["people"][0]["promotion"])
            cmd=h.command("recovery-release","ALL",recovered)
            with self.assertRaises(ValueError): office.control(recovered,cmd,h.permit(cmd,recovered,False))
            office.control(recovered,cmd,h.permit(cmd,recovered,True))
            self.assertFalse(office.view(recovered)["recovery_pending"])
            self.assertEqual(len(recovered.read()[0]["roles"]),36)
