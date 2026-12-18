"""Opt-in Linux authority boundary. Local Unix socket only; never provisioned by TACS.

Trusted administrator installs code/config and separates operator, independent audit,
AI and offline signing custody. The audit service advances its durable checkpoint
BEFORE the operator commits SQLite; interrupted commits fail closed.
"""
import argparse
import base64
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import socketserver
import sqlite3
import stat
import struct
import subprocess
import tempfile
import time

from intake import canonical, require, unique

VERSION = "TACS-AUTH-1"
OPENSSL = "/usr/bin/openssl"
CRYPTO_ENV = {"PATH":"/usr/bin:/bin","LANG":"C"}
HEX = re.compile(r"[0-9a-f]{64}")
ID = re.compile(r"[A-Za-z0-9_-]{16,80}")
MAX_MESSAGE = 16384


def trusted(path, owner, directory=False, final_mode=None):
    """No symlinks or writable ancestors; final component has explicit owner."""
    p = Path(path)
    require(p.is_absolute() and p == Path(os.path.abspath(p)))
    require(p == p.resolve(strict=True))
    for parent in p.parents:
        st = parent.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022)
    st = p.lstat()
    require((stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode))
            and st.st_uid == owner and not st.st_mode & 0o022)
    if final_mode is not None:
        require(stat.S_IMODE(st.st_mode) == final_mode)
    return p


def parse(raw):
    require(len(raw) <= MAX_MESSAGE)
    return json.loads(raw, object_pairs_hook=unique)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def peer_uid(sock):
    return struct.unpack("3i", sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))[1]


def line(stream):
    data = stream.readline(MAX_MESSAGE + 1)
    require(data.endswith(b"\n") and len(data) <= MAX_MESSAGE)
    return parse(data)


def send(stream, obj):
    data = canonical(obj).encode() + b"\n"
    require(len(data) <= MAX_MESSAGE)
    stream.write(data)
    stream.flush()


class Authority:
    def __init__(self, config):
        # Commissioning requires root-managed installed code, not an AI-writable checkout.
        installed = trusted(Path(__file__).absolute().parent,0,True)
        for code in installed.iterdir():
            if code.suffix in (".py",".js",".html",".css"):
                trusted(code,0)
        self.config = trusted(config, 0)
        self.data = parse(self.config.read_bytes())
        require(set(self.data) == {"version", "ledger_id", "operator_uid", "auditor_uid",
                "ai_uid", "home_root", "audit_dir", "ceo_key", "audit_key"})
        d = self.data
        require(d["version"] == VERSION and ID.fullmatch(d["ledger_id"]) is not None)
        users = [d[k] for k in ("operator_uid", "auditor_uid", "ai_uid")]
        require(all(type(u) is int and 0 < u < 2**31 for u in users) and len(set(users)) == 3)
        self.operator_uid, self.auditor_uid, self.ai_uid = users
        self.root = trusted(d["home_root"], self.operator_uid, True, 0o700)
        self.audit_dir = trusted(d["audit_dir"], self.auditor_uid, True, 0o711)
        self.socket = self.audit_dir / "checkpoint.sock"
        self.ceo_key = trusted(d["ceo_key"], 0)
        self.audit_key = trusted(d["audit_key"], 0)
        # Pin distinct Ed25519 key material. Root-managed binary and clean subprocess env.
        trusted(OPENSSL,0)
        self.key_hashes = [hashlib.sha256(k.read_bytes()).hexdigest() for k in (self.ceo_key,self.audit_key)]
        key_der=[]
        for k in (self.ceo_key,self.audit_key):
            require(k.stat().st_size<=4096 and k.read_bytes().startswith(b"-----BEGIN PUBLIC KEY-----"))
            result=subprocess.run([OPENSSL,"pkey","-pubin","-in",str(k),"-outform","DER"],
                                  capture_output=True,timeout=5,check=False,env=CRYPTO_ENV)
            require(result.returncode==0 and len(result.stdout)==44
                    and result.stdout.startswith(bytes.fromhex("302a300506032b6570032100")))
            key_der.append(result.stdout)
        require(key_der[0]!=key_der[1])
        self.identity = digest([d,self.key_hashes])

    def operator(self):
        require(os.getuid() == os.geteuid() == self.operator_uid)

    def auditor(self):
        require(os.getuid() == os.geteuid() == self.auditor_uid)

    def home(self, folder):
        self.operator()
        p = Path(folder)
        require(p.is_absolute() and p == Path(os.path.abspath(p)) and p.parent == self.root
                and p.name not in ("", ".", "..") and not p.is_symlink())
        trusted(self.root, self.operator_uid, True, 0o700)
        if p.exists():
            st = p.lstat()
            require(stat.S_ISDIR(st.st_mode) and st.st_uid == self.operator_uid
                    and stat.S_IMODE(st.st_mode) == 0o700)
        return p

    def marker(self, home, seq, tag):
        return dict(policy=self.identity, ledger=self.data["ledger_id"], home=str(home), seq=seq, tag=tag)

    def exchange(self, req):
        self.operator()
        trusted(self.audit_dir,self.auditor_uid,True,0o711)
        st = self.socket.lstat()
        require(stat.S_ISSOCK(st.st_mode) and st.st_uid == self.auditor_uid)
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as sock:
            sock.settimeout(5)
            sock.connect(str(self.socket))
            require(peer_uid(sock) == self.auditor_uid)
            with sock.makefile("rwb") as stream:
                send(stream,req)
                response = line(stream)
        require(response == {"ok": True})

    def check(self, marker):
        self.exchange(dict(op="check",old=marker))

    def advance(self, old, new):
        self.exchange(dict(op="advance",old=old,new=new))

    def request(self, marker, command, lifetime=300):
        require(type(lifetime) is int and 1 <= lifetime <= 300)
        issued = int(time.time())
        return dict(version=VERSION, marker=marker, command=command, issued=issued, expires=issued+lifetime)

    def verify(self, marker, command, permit, audit=False):
        """Verify the exact command and latest checkpoint; offline keys never loaded here."""
        self.operator()
        require(type(permit) is dict and set(permit) == ({"payload","ceo","audit"} if audit else {"payload","ceo"}))
        p = permit["payload"]
        require(type(p) is dict and set(p) == {"version","marker","command","issued","expires"}
                and p["version"] == VERSION and canonical(p["marker"]) == canonical(marker)
                and canonical(p["command"]) == canonical(command))
        clock = int(time.time())
        require(type(p["issued"]) is int and type(p["expires"]) is int
                and 0 < p["expires"]-p["issued"] <= 300 and p["issued"] <= clock < p["expires"])
        for field,key,key_hash in zip(("ceo","audit"),(self.ceo_key,self.audit_key),self.key_hashes):
            if field not in permit:
                continue
            require(hashlib.sha256(trusted(key,0).read_bytes()).hexdigest() == key_hash)
            raw = base64.b64decode(permit[field],validate=True)
            require(len(raw)==64)
            with tempfile.TemporaryDirectory() as td:
                msg, sig = Path(td)/"msg", Path(td)/"sig"
                msg.write_bytes(canonical(p).encode()); sig.write_bytes(raw)
                result = subprocess.run([OPENSSL,"pkeyutl","-verify","-pubin","-inkey",str(key),
                                         "-rawin","-in",str(msg),"-sigfile",str(sig)],
                                        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=5,check=False,env=CRYPTO_ENV)
                require(result.returncode == 0)
        return digest(p)


class Checkpoints:
    """Independent append-only latest marker. Only audit UID may access it."""
    def __init__(self, auth, initial=None):
        auth.auditor()
        self.auth = auth
        self.path = auth.audit_dir / "checkpoints.sqlite"
        require(not self.path.is_symlink())
        if initial is not None:
            require(not self.path.exists())
            self.valid(initial)
            require(initial["seq"] == 0 and initial["tag"] == "")
            fd = os.open(self.path, os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600)
            os.close(fd)
        st = self.path.lstat()
        require(stat.S_ISREG(st.st_mode) and st.st_uid == auth.auditor_uid and stat.S_IMODE(st.st_mode)==0o600)
        self.db = sqlite3.connect(self.path,isolation_level=None)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA trusted_schema=OFF")
        if initial is not None:
            self.db.executescript("""CREATE TABLE anchors(seq INTEGER PRIMARY KEY, marker TEXT NOT NULL);
                CREATE TRIGGER keep_anchor BEFORE DELETE ON anchors BEGIN SELECT RAISE(ABORT,'append only'); END;
                CREATE TRIGGER immutable_anchor BEFORE UPDATE ON anchors BEGIN SELECT RAISE(ABORT,'append only'); END;""")
            self.db.execute("INSERT INTO anchors VALUES(?,?)",(0,canonical(initial)))
            fd = os.open(auth.audit_dir,os.O_RDONLY|os.O_DIRECTORY)
            try: os.fsync(fd)
            finally: os.close(fd)
        self.latest()

    def close(self):
        self.db.close()

    def valid(self,m):
        require(type(m) is dict and set(m)=={"policy","ledger","home","seq","tag"}
                and m["policy"]==self.auth.identity and m["ledger"]==self.auth.data["ledger_id"]
                and type(m["seq"]) is int and m["seq"]>=0
                and isinstance(m["tag"],str) and (m["tag"]=="" if m["seq"]==0 else HEX.fullmatch(m["tag"]) is not None))
        p = Path(m["home"])
        require(p.is_absolute() and p==Path(os.path.abspath(p)) and p.parent==self.auth.root and str(p)==m["home"])

    def latest(self):
        rows = self.db.execute("SELECT seq,marker FROM anchors ORDER BY seq").fetchall()
        require(bool(rows))
        for i,(seq,raw) in enumerate(rows):
            require(seq==i)
            m = parse(raw.encode()); self.valid(m); require(m["seq"]==seq)
        return m

    def handle(self,req):
        require(type(req) is dict and req.get("op") in ("check","advance"))
        require(set(req)==({"op","old","new"} if req["op"]=="advance" else {"op","old"}))
        self.valid(req["old"])
        self.db.execute("BEGIN IMMEDIATE")
        try:
            require(self.latest()==req["old"])
            if req["op"]=="advance":
                new = req["new"]; self.valid(new)
                require(new["seq"]==req["old"]["seq"]+1)
                self.db.execute("INSERT INTO anchors VALUES(?,?)",(new["seq"],canonical(new)))
            self.db.commit()
        except BaseException:
            self.db.rollback()
            raise


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(5)
        try:
            require(peer_uid(self.connection)==self.server.auth.operator_uid)
            self.server.store.handle(line(self.rfile))
            send(self.wfile,{"ok":True})
        except (ValueError,TypeError,KeyError,AttributeError,OSError,sqlite3.Error):
            try: send(self.wfile,{"ok":False})
            except OSError: pass


class Custodian(socketserver.UnixStreamServer):
    def __init__(self,auth,store):
        auth.auditor()
        self.auth,self.store=auth,store
        # Never overwrite an existing socket or reset a checkpoint on restart.
        require(not auth.socket.exists() and not auth.socket.is_symlink())
        super().__init__(str(auth.socket),Handler)
        os.chmod(auth.socket,0o666)  # kernel peer UID is the authorization, not socket path knowledge
    def server_close(self):
        super().server_close()
        self.auth.socket.unlink(missing_ok=True)


def main():
    p=argparse.ArgumentParser(description="独立監査担当のローカル証跡保管（起動は別途承認）")
    p.add_argument("--config",required=True,type=Path)
    sub=p.add_subparsers(dest="action",required=True)
    i=sub.add_parser("init"); i.add_argument("home",type=Path)
    sub.add_parser("serve"); sub.add_parser("status")
    args=p.parse_args()
    os.umask(0o077)
    auth=Authority(args.config)
    if args.action=="init":
        initial=auth.marker(args.home,0,"")
        with closing(Checkpoints(auth,initial)) as db:
            print(canonical(db.latest()))
    else:
        with closing(Checkpoints(auth)) as db:
            if args.action=="status":
                print(canonical(db.latest()))
            else:
                with Custodian(auth,db) as srv:
                    srv.serve_forever()


if __name__=="__main__":
    main()
