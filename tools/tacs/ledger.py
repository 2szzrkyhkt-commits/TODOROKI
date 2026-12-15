"""Local, append-only SQLite journal. Trust boundary: the OS account."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
from contextlib import contextmanager

from intake import canonical, digest, now, require


def location(home):
    p = Path(home).resolve()
    # Inputs, keys and restores must never land in a git tree or static assets.
    require(not any((parent / ".git").exists() or (parent / "wrangler.jsonc").exists()
                    for parent in [p, *p.parents]))
    return p


def secure(folder):
    folder.mkdir(mode=0o700, exist_ok=True, parents=True)
    require(folder.stat().st_uid == os.getuid() and not folder.stat().st_mode & 0o077)


class Ledger:
    def __init__(self, folder):
        folder = location(folder)
        secure(folder)
        self.path = folder / "tacs.sqlite"
        key = folder / "seal.key"
        require(not self.path.is_symlink() and not key.is_symlink())
        if not key.exists():
            require(not self.path.exists())
            with key.open("xb") as out:
                os.fchmod(out.fileno(), 0o600)
                out.write(secrets.token_bytes(32))
        self.secret = key.read_bytes()
        require(len(self.secret) == 32)
        self.db = sqlite3.connect(self.path, isolation_level=None)
        self.db.execute("PRAGMA trusted_schema=OFF")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS journal(
            seq INTEGER PRIMARY KEY, previous TEXT NOT NULL, tag TEXT NOT NULL,
            events TEXT NOT NULL, snapshot TEXT NOT NULL);
          CREATE TRIGGER IF NOT EXISTS immutable BEFORE UPDATE ON journal
            BEGIN SELECT RAISE(ABORT, 'append only'); END;
          CREATE TRIGGER IF NOT EXISTS keep_history BEFORE DELETE ON journal
            BEGIN SELECT RAISE(ABORT, 'append only'); END;
        """)
        os.chmod(self.path, 0o600)
        self.read()

    def close(self):
        self.db.close()

    def _mac(self, seq, previous, events, state):
        body = canonical([seq, previous, events, state]).encode()
        return hmac.new(self.secret, body, hashlib.sha256).hexdigest()

    def read(self):
        items, last, revision, state = [], "", 0, {}
        for n, prev, tag, ev, data in self.db.execute("SELECT * FROM journal ORDER BY seq"):
            require(n == revision + 1 and prev == last and
                    hmac.compare_digest(self._mac(n, prev, ev, data), tag))
            items.extend(json.loads(ev))
            last, revision = tag, n
            if data:
                state = data
        record = json.loads(state) if state else {}
        return record, items, revision, last

    @contextmanager
    def change(self, revision=None):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            state, history, n, prev = self.read()
            require(revision is None or (type(revision) is int and revision == n))
            before = digest(state)
            events = []
            run = secrets.token_hex(10)

            def log(actor, action, target, result, detail):
                events.append(dict(time=now(), run=run, actor=actor, action=action,
                                   target=target, result=result, detail=detail))

            yield state, history, log
            updated = digest(state) != before
            require(not updated or events)
            if events:
                ev, data = canonical(events), canonical(state) if updated else ""
                mac = self._mac(n + 1, prev, ev, data)
                self.db.execute("INSERT INTO journal VALUES(?,?,?,?,?)", (n+1, prev, mac, ev, data))
            self.db.commit()
        except BaseException:
            self.db.rollback()
            raise

    def backup(self, dest):
        """Fresh destination only. Preserve the current database and halt on restore."""
        target = location(dest)
        require(not target.exists())
        self.read()
        secure(target)
        with (target / "seal.key").open("xb") as key:
            os.fchmod(key.fileno(), 0o600)
            key.write(self.secret)
        copy = Ledger(target)
        try:
            self.db.backup(copy.db)
            require(copy.db.execute("PRAGMA integrity_check").fetchone()[0] == "ok")
            copy.read()
        finally:
            copy.close()
