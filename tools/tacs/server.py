"""Single-operator loopback UI. The password is chosen in the terminal at launch."""
from collections import deque
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import secrets
import time
from urllib.parse import parse_qs

from intake import canonical, unique, require
import office

ASSETS = {
    "/": ("dashboard.html", "text/html"),
    "/ui.css": ("ui.css", "text/css"),
    "/ui.js": ("ui.js", "text/javascript"),
}
LOGIN = """<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no"><title>TACS｜認証</title>
<link href="/ui.css" rel="stylesheet"><main class="wrap"><h1>TODOROKI　TACS</h1>
<form class="panel" method="post" action="/login">
<h2>経営管理へのログイン</h2><p>この端末で起動時に設定した合言葉を入力してください。</p>
<label>合言葉 <input name="passphrase" type="password" required maxlength="128"
autocomplete="off"></label> <button>ログイン</button></form></main></html>"""
POLICY = ("default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; "
          "base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'")


class Handler(BaseHTTPRequestHandler):
    server_version = "TACS"
    sys_version = ""

    def log_message(self, *args):
        pass  # No raw paths or request contents in logs.

    def reply(self, code, content="", mime="application/json", **headers):
        if not isinstance(content, bytes):
            content = (canonical(content) if mime == "application/json" else content).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", POLICY)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(content)

    def origin_ok(self, post=False):
        origin = self.headers.get_all("Origin", [])
        return (self.headers.get_all("Host") == [self.server.host]
                and ((not post and not origin) or origin == ["http://" + self.server.host])
                and self.headers.get("Sec-Fetch-Site", "none") in ("none", "same-origin"))

    def authenticated(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            token = cookie["tacs"].value.encode() if "tacs" in cookie else b""
            return (self.server.expires > time.monotonic() and
                    secrets.compare_digest(token, self.server.session.encode()))
        except (CookieError, ValueError):
            return False

    def do_GET(self):
        if not self.origin_ok():
            return self.reply(403)
        if not self.authenticated() and self.path != "/ui.css":
            if self.path == "/":
                return self.reply(200, LOGIN, "text/html")
            return self.reply(401)
        if self.path in ASSETS:
            name, mime = ASSETS[self.path]
            return self.reply(200, Path(__file__).with_name(name).read_bytes(), mime)
        if self.path != "/state":
            return self.reply(404)
        try:
            data = office.view(self.server.ledger)
        except Exception:
            return self.reply(503)
        self.reply(200, dict(data, csrf=self.server.csrf))

    def login(self, raw):
        server = self.server
        clock = time.monotonic()
        if len(server.failures) == 5 and server.failures[0] > clock - 60:
            return self.reply(429)
        require(self.headers.get_content_type() == "application/x-www-form-urlencoded")
        values = parse_qs(raw.decode(), max_num_fields=1, strict_parsing=True)
        word = values.get("passphrase", [""])[0].encode()
        if not secrets.compare_digest(word, server.password):
            server.failures.append(clock)
            return self.reply(401, "認証できません。前の画面から再試行してください。", "text/plain")
        server.failures.clear()
        server.session, server.csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        server.expires = clock + 900
        return self.reply(303, Location="/", **{"Set-Cookie":
            "tacs=" + server.session + "; Path=/; Max-Age=900; HttpOnly; SameSite=Strict"})

    def do_POST(self):
        if not self.origin_ok(True):
            return self.reply(403)
        server = self.server
        try:
            require(not self.headers.get("Transfer-Encoding") and
                    len(self.headers.get_all("Content-Length", [])) == 1)
            size = int(self.headers["Content-Length"])
            require(0 < size <= 2048)
            raw = self.rfile.read(size)
            require(len(raw) == size)
            if self.path == "/login":
                return self.login(raw)
            if self.path != "/command" or not self.authenticated():
                return self.reply(401)
            if not secrets.compare_digest(self.headers.get("X-CSRF", "").encode(), server.csrf.encode()):
                return self.reply(403)
            require(self.headers.get_content_type() == "application/json")
            cmd = json.loads(raw, object_pairs_hook=unique)
            require(isinstance(cmd, dict) and set(cmd) == {"action", "target", "reason", "revision"}
                    and type(cmd["revision"]) is int)
            if cmd["action"] == "logout":
                server.expires = 0
                return self.reply(200, {}, **{"Set-Cookie": "tacs=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict"})
            if server.ledger.authority is not None:
                return self.reply(403, {"error":"保護台帳の更新・決裁は承認済み端末のCLIのみ"})
            if cmd["action"] == "run":
                require(cmd["target"] == "ALL" and server.data is not None)
                changed = office.run(server.ledger, server.data, cmd["revision"])
                if not changed:
                    return self.reply(409, {"error": "更新なし。入力の重複または監査による隔離を確認してください。"})
            else:
                office.control(server.ledger, cmd)
        except (TypeError, KeyError, ValueError, OverflowError, RecursionError):
            return self.reply(409, {"error": "対象・停止状態・版または入力内容を確認してください。"})
        except Exception:
            return self.reply(503)
        self.reply(200, {"ok": True})


class Local(HTTPServer):
    def __init__(self, ledger, data, password, port=0):
        require(16 <= len(password.strip()) <= 128)
        super().__init__(("127.0.0.1", port), Handler)
        self.host = "127.0.0.1:" + str(self.server_port)
        self.password = password.encode()
        self.ledger, self.data = ledger, data
        self.failures, self.expires = deque(maxlen=5), 0

    def get_request(self):
        sock, addr = super().get_request()
        sock.settimeout(4)
        return sock, addr

    def handle_error(self, request, client_address):
        pass
