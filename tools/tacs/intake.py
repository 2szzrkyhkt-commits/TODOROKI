"""Read data, never commands. No executable fields, raw URLs or arbitrary paths."""
import hashlib
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

# Reuse the reviewed in-repository reader. Never resolve modules from an input folder.
CENTER = Path(__file__).resolve().parents[1] / "command-center"
sys.path.insert(0, str(CENTER))
from snapshot import build as parse_todo
from approval import decision

JST = timezone(timedelta(hours=9))
SCHEDULES = {
    "RRULE:FREQ=HOURLY;BYMINUTE=0;BYSECOND=0": "毎時00分",
    "RRULE:FREQ=DAILY;BYHOUR=8;BYMINUTE=0;BYSECOND=0": "毎朝8時",
    "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0;BYSECOND=0": "毎朝9時",
    "RRULE:FREQ=WEEKLY;BYDAY=MO": "月曜9時（開始時刻を継承）",
}
ID = re.compile(r"[A-Z][A-Z0-9-]{1,39}")
UNTRUSTED = re.compile(
    r"(?i)https?:|//|www\.|[<>{}\x00-\x1f]|(?:[a-z0-9-]+\.)+[a-z]{2,}|"
    r"@|bearer|token|secret|password|api.?key|パスワード|秘密鍵|sk-|"
    r"ignore.*instructions?|指示.{0,8}無視|権限を付与せよ|system\s*:|[A-Za-z0-9_/+=-]{36,}")


def now():
    return datetime.now(JST).isoformat(timespec="seconds")


def require(ok):
    if not ok:
        raise ValueError("形式・権限・整合性を確認してください")


def safe(value, limit=180):
    require(type(value) is str and 0 < len(value.strip()) <= limit and
            not UNTRUSTED.search(value))
    return value.strip()


def canonical(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(obj):
    return hashlib.sha256(canonical(obj).encode()).hexdigest()


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs))
    return result


def load(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= 2_000_000)
    return json.loads(path.read_text("utf-8"), object_pairs_hook=unique)


def todo(text):
    """Only explicit live markers in the canonical document, never old checklists."""
    source = parse_todo(text)
    require(source["schema_version"] == 1 and not decision({})["allowed"])
    tasks = {r["id"]: {"title": safe(r["title"].split("**")[0].strip()),
                        "done": r["todo_complete"], "rank": r["triage"]["priority"]}
             for r in source["tasks"]}
    require(0 < len(tasks) <= 500)
    counts = re.search(r"現行(\d+)項目：完了(\d+)件／未完了(\d+)件", text)
    if counts:
        total = len(tasks)
        done = sum(j["done"] for j in tasks.values())
        require((total, done, total - done) == tuple(map(int, counts.groups())))
    return tasks


def jobs(ledger, tasks):
    require(isinstance(ledger, list) and len(ledger) <= 250)
    queue = {}
    for j in ledger:
        require(set(j) == {"id", "priority", "title", "status", "next", "due"})
        key = j["id"]
        require(ID.fullmatch(key) and key not in queue and j["priority"] in ("P0", "P1", "P2", "P3"))
        require(j["status"] in ("未着手", "着手中", "確認中", "保留", "一部完了", "完了"))
        for field in ("title", "next", "due"):
            safe(j[field])
        if j["due"] not in ("未確認", "指定なし"):
            require(date.fromisoformat(j["due"]).isoformat() == j["due"])
        if re.fullmatch("T[0-9]+", key):
            require(key in tasks and tasks[key]["done"] == (j["status"] == "完了"))
        queue[key] = dict(j, source="正本＋業務台帳" if key in tasks else "内部台帳")
    for key, row in tasks.items():
        if not row["done"] and key not in queue:
            queue[key] = dict(id=key, title=row["title"], priority="未設定", status="未着手",
                              next="台帳で完了条件を照合", due="未確認", source="正本のみ")
    for key, job in queue.items():
        job["triage"] = tasks.get(key, {}).get("rank")
    return list(queue.values())


def schedules(rows):
    require(len(rows) == 5 and sorted(r["slot"] for r in rows) == [1, 2, 3, 4, 5])
    clean = []
    for r in rows:
        require(set(r) == {"slot", "name", "schedule", "enabled", "last", "status"})
        require(type(r["slot"]) is int and type(r["enabled"]) is bool)
        require(r["status"] in ("completed", "in_progress", "failed", "no_update", "unknown"))
        if r["last"] is not None:
            require(datetime.fromisoformat(r["last"]).tzinfo is not None)
        safe(r["name"])
        clean.append(dict(r, schedule=SCHEDULES.get(r["schedule"], "時刻要確認")))
    return sorted(clean, key=lambda s: s["slot"])


def compare(traffic, day):
    if not traffic:
        return "集客資料は未取得"
    require(set(traffic) == {"gsc", "popular"})
    rows, popular = traffic["gsc"], traffic["popular"]
    require(len(rows) == 14 and set(popular) == {"start_date", "end_date", "entries"})
    for i, (d, views, clicks) in enumerate(rows):
        require(type(views) is int and type(clicks) is int and min(views, clicks) >= 0)
        require(date.fromisoformat(rows[0][0]) + timedelta(days=i) == date.fromisoformat(d)
                <= date.fromisoformat(day))
    require(popular["start_date"] == rows[7][0] and popular["end_date"] == rows[-1][0]
            and type(popular["entries"]) is int and popular["entries"] >= 0)
    pairs = [f"{sum(x[1] for x in group)}表示・{sum(x[2] for x in group)}クリック"
             for group in (rows[:7], rows[7:])]
    return (f"本体GSC {rows[7][0]}〜{rows[-1][0]}／前週 {pairs[0]} → 今週 {pairs[1]}。"
            f"GA4人気記事採用 {popular['entries']}件。PV・LIFE成果との対応は未確認")


def snapshot(folder, document):
    """Manual import of frozen, minimal exports. No credentials in the input."""
    folder, document = Path(folder), Path(document)
    meta = load(folder / "meta.json")
    require(set(meta) == {"as_of", "mode", "version"} and meta["mode"] in ("実資料", "模擬"))
    safe(meta["version"], 32)
    day = date.fromisoformat(meta["as_of"])
    require(day.isoformat() == meta["as_of"] and day <= datetime.now(JST).date())
    require(document.is_file() and document.stat().st_size <= 4_000_000)
    raw = document.read_bytes()
    tasks = todo(raw.decode())
    data = {key: load(folder / (key + ".json"))
            for key in ("jobs", "revenue", "slots", "investment", "traffic")}
    data.update(meta, tasks=tasks, doc=hashlib.sha256(raw).hexdigest())
    data["jobs"] = jobs(data["jobs"], tasks)
    data["slots"] = schedules(data["slots"])
    supplemental = folder / "continuity.json"
    if supplemental.exists() or supplemental.is_symlink():
        from ledger import location
        location(folder)
        data["continuity"] = load(supplemental)
    personnel = folder / "personnel.json"
    if personnel.exists() or personnel.is_symlink():
        from ledger import location
        location(folder)
        data["personnel"] = load(personnel)
    five = folder / "five.json"
    if five.exists() or five.is_symlink():
        from ledger import location
        location(folder)
        require("personnel" in data)
        data["five"] = load(five)
    history = folder / "history.json"
    if history.exists() or history.is_symlink():
        from history import reconcile
        data["history"] = reconcile(load(history), data["slots"], data["as_of"])
    require(len(data["revenue"]) <= 10000)
    return data
