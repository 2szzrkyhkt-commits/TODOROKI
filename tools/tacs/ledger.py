"""Append-only SQLite journal; actual mode additionally requires independent authority."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
import stat
from contextlib import contextmanager, closing
from copy import deepcopy

from intake import canonical, digest, now, require
from authority import Authority


def location(home):
    p = Path(home).resolve()
    require(not any((parent / ".git").exists() or (parent / "wrangler.jsonc").exists()
                    for parent in [p, *p.parents]))
    return p


def secure(folder):
    folder.mkdir(mode=0o700, exist_ok=True, parents=True)
    require(folder.stat().st_uid == os.getuid() and not folder.stat().st_mode & 0o077)


def read_chain(db, secret):
    items, last, revision, state = [], "", 0, {}
    for n, prev, tag, ev, data in db.execute("SELECT * FROM journal ORDER BY seq"):
        body = canonical([n,prev,ev,data]).encode()
        require(n == revision + 1 and prev == last and
                hmac.compare_digest(hmac.new(secret,body,hashlib.sha256).hexdigest(),tag))
        items.extend(json.loads(ev))
        last, revision = tag, n
        if data:
            state = data
    return json.loads(state) if state else {}, items, revision, last


def protected_transition(before, after, events, history, operation, command):
    """Second gate at the journal boundary, in addition to office policy.

    The trusted service account is not a shell/AI account. The low-level
    journal API must nevertheless not accept an unsigned personnel transition.
    """
    import hr
    import check
    import office
    from datetime import date
    if not command:
        require(operation in ("run","propose","failure"))
        require(all(e["actor"]!="CEO" for e in events))
        if not before:
            require(operation=="run" and after.get("roles")==hr.roster()
                    and after.get("marks")==[] and after.get("candidates")==[]
                    and not after.get("recovery") and set(after.get("stops",[]))<={"ALL"})
            return
        for k in ("roles","marks","recovery"):
            require(before.get(k)==after.get(k))
        if operation=="propose":
            require({k for k in before.keys()|after.keys() if before.get(k)!=after.get(k)}
                    <= {"candidates","authority"})
            old,new=before["candidates"],after["candidates"]
            added=[c for c in new if c not in old]; removed=[c for c in old if c not in new]
            require(len(added)==1 and len(removed)<=1)
            candidate=added[0]
            require(candidate["status"]=="承認待ち" and digest(candidate["role"])==candidate["hash"]
                    and (not removed or (removed[0]["status"]=="差し戻し"
                                         and removed[0]["role"]["id"]==candidate["role"]["id"])))
            prior=before["roles"]+[c["role"] for c in old if c["status"]=="承認待ち"]
            hr.validate_candidate(candidate["role"],prior)
            check.verify_staff(prior,candidate["role"])
        else:
            require(before.get("candidates")==after.get("candidates"))
            require(before.get("report",{}).get("mode") in (None,after.get("report",{}).get("mode")))
            if before.get("stops")!=after.get("stops"):
                require(operation=="run" and set(after["stops"])==set(before["stops"])|{"ALL"}
                        and any(e["actor"]=="CONTROL" and e["result"]=="失敗" for e in events))
            if operation=="failure":
                require(before==after)
        return

    expected=deepcopy(before)
    action,target=command["action"],command["target"]
    if action in ("accept","reject"):
        matches=[c for c in expected["candidates"] if c["role"]["id"]==target and c["status"]=="承認待ち"]
        require(len(matches)==1 and not office.stopped(before,"CHRO","AUDIT","EDITOR"))
        c=matches[0]
        if action=="accept":
            require(target in office.committee_ready(before,history) and digest(c["role"])==c["hash"]
                    and c["expires"]>=date.fromisoformat(now()[:10]).toordinal())
            hr.validate_candidate(c["role"],expected["roles"])
            check.verify_staff(expected["roles"],c["role"])
            expected["roles"].append(c["role"]); c["status"]="検証中"
        else:
            c["status"]="差し戻し"
    elif action in ("stop","resume"):
        require(target in {"ALL",*[p[k] for p in before["roles"] for k in ("id","dept")]})
        require((action=="resume")== (target in before["stops"]))
        if action=="stop": expected["stops"].append(target)
        else: expected["stops"].remove(target)
    elif action=="recovery-release":
        require(target=="ALL" and office.recovery_ready(before))
        expected["recovery"]["pending"]=False
    elif action=="restore":
        expected["stops"]=["ALL",*[x for x in before["stops"] if x!="ALL"]]
        for c in expected["candidates"]:
            if c["status"]=="承認待ち": c["status"]="差し戻し"
        r=before.get("recovery",{})
        expected["recovery"]=dict(pending=True,day=max(before["report"]["as_of"],r.get("day","")),
                                  personnel=bool(before.get("personnel")),
                                  five=before.get("five",{}).get("fingerprint"),
                                  reviews=sorted(before.get("learning",{}).get("reviews",{})))
    elif action=="assess":
        office.apply_assessment(expected,history,target,command["run"],command["points"],command["serious"])
    else:
        require(False)
    require(expected==after)


class Ledger:
    def __init__(self, folder, authority=None, *, _restore_from=None):
        require(authority is None or type(authority) is Authority)
        self.authority = authority
        self._restore_from = None
        if authority:
            folder = authority.home(folder)
            if _restore_from is not None:
                self._restore_from = authority.home(_restore_from)
                require(self._restore_from != folder)
        else:
            require(_restore_from is None)
        folder = location(folder)
        self.folder = folder
        secure(folder)
        self.path = folder / "tacs.sqlite"
        key = folder / "seal.key"
        require(not self.path.is_symlink() and not key.is_symlink())
        existed = self.path.exists()
        if self._restore_from:
            require(existed)
        if not key.exists():
            require(not existed)
            with key.open("xb") as out:
                os.fchmod(out.fileno(), 0o600)
                out.write(secrets.token_bytes(32))
        for p in (key,self.path):
            if p.exists():
                s=p.lstat()
                require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid()
                        and s.st_nlink==1 and not s.st_mode & 0o077)
        self.secret = key.read_bytes()
        require(len(self.secret) == 32)
        # Before creating the initial journal, independently confirm its active location.
        if authority and not existed:
            authority.check(authority.marker(folder,0,""))
        if not existed:
            fd = os.open(self.path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
            os.close(fd)
        self.db = sqlite3.connect(self.path, isolation_level=None)
        try:
            self.db.execute("PRAGMA trusted_schema=OFF")
            self.db.execute("PRAGMA synchronous=FULL")
            if not existed:
                self.db.executescript("""
                  CREATE TABLE journal(
                    seq INTEGER PRIMARY KEY, previous TEXT NOT NULL, tag TEXT NOT NULL,
                    events TEXT NOT NULL, snapshot TEXT NOT NULL);
                  CREATE TRIGGER immutable BEFORE UPDATE ON journal
                    BEGIN SELECT RAISE(ABORT, 'append only'); END;
                  CREATE TRIGGER keep_history BEFORE DELETE ON journal
                    BEGIN SELECT RAISE(ABORT, 'append only'); END;
                """)
                os.chmod(self.path, 0o600)
            self.read()
        except BaseException:
            self.db.close()
            raise

    def close(self):
        self.db.close()

    def _mac(self, seq, previous, events, state):
        body = canonical([seq, previous, events, state]).encode()
        return hmac.new(self.secret, body, hashlib.sha256).hexdigest()

    def _gate(self, record):
        state, _, revision, last = record
        if not self.authority:
            require("authority" not in state and state.get("report",{}).get("mode") != "実資料")
        else:
            require((revision == 0 and not state) or state.get("authority")==self.authority.identity)
            self.authority.check(self.marker(revision,last))
        return record

    def marker(self, revision, tag):
        require(self.authority is not None)
        return self.authority.marker(self._restore_from or self.folder,revision,tag)

    def read(self):
        return self._gate(read_chain(self.db,self.secret))

    def permit(self, command, permit, revision, tag, audit=False):
        """Called inside the locked transaction; unsigned simulation is legacy-only."""
        if not self.authority:
            require(permit is None)
            return None
        return self.authority.verify(self.marker(revision,tag),command,permit,audit)

    @contextmanager
    def change(self, revision=None, *, operation=None, command=None, permit=None):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            state, history, n, prev = self.read()
            require(revision is None or (type(revision) is int and revision == n))
            baseline = deepcopy(state)
            before = digest(state)
            if self.authority:
                if command is not None:
                    require(operation is None and type(command) is dict and command.get("revision")==n)
                    action=command.get("action")
                    require(action in ("accept","reject","stop","resume","recovery-release","assess","restore"))
                    require((action=="restore")==bool(self._restore_from))
                    if action=="restore":
                        require(command["target"]==str(self.folder))
                    self.permit(command,permit,n,prev,audit=action in ("restore","recovery-release"))
                else:
                    require(permit is None and operation in ("run","propose","failure") and not self._restore_from)
            original_roster = digest([state.get("roles"),state.get("marks")])
            events = []
            run = secrets.token_hex(10)

            def log(actor, action, target, result, detail):
                events.append(dict(time=now(), run=run, actor=actor, action=action,
                                   target=target, result=result, detail=detail))

            yield state, history, log
            if self.authority:
                protected_transition(baseline,state,events,history,operation,command)
                if events:
                    state["authority"] = self.authority.identity
            require(self.authority is not None or ("authority" not in state and state.get("report",{}).get("mode")!="実資料"))
            updated = digest(state) != before
            require(not updated or events)
            if events:
                if self._restore_from:
                    require("ALL" in state["stops"] and state.get("recovery",{}).get("pending")
                            and not any(c["status"]=="承認待ち" for c in state["candidates"])
                            and original_roster==digest([state.get("roles"),state.get("marks")])
                            and len(events)==1 and events[0]["action"]=="復元")
                ev, data = canonical(events), canonical(state) if updated else ""
                mac = self._mac(n + 1, prev, ev, data)
                self.db.execute("INSERT INTO journal VALUES(?,?,?,?,?)", (n+1, prev, mac, ev, data))
                if self.authority:
                    # Advance the OTHER account's durable checkpoint first. A crash
                    # or lost reply then blocks stale SQLite, instead of silently
                    # accepting a prefix. No automatic reconcile/reset/retry path.
                    self.authority.advance(self.marker(n,prev), self.authority.marker(self.folder,n+1,mac))
            self.db.commit()
            self._restore_from = None
        except BaseException:
            self.db.rollback()
            raise

    def backup(self, dest):
        """Fresh archive, not a new active protected ledger."""
        if self.authority:
            dest = self.authority.home(dest)
        target = location(dest)
        require(not target.exists())
        source = self.read()
        secure(target)
        with (target / "seal.key").open("xb") as key:
            os.fchmod(key.fileno(), 0o600)
            key.write(self.secret)
        path = target / "tacs.sqlite"
        fd = os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        os.close(fd)
        with closing(sqlite3.connect(path)) as copy:
            os.chmod(path,0o600)
            self.db.backup(copy)
            require(copy.execute("PRAGMA integrity_check").fetchone()[0] == "ok")
            require(read_chain(copy,self.secret)==source)
        if self.authority:
            self.authority.check(self.marker(source[2],source[3]))
