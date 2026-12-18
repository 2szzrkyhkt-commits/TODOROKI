"""Optional private evidence for existing jobs. No actions, scores or new job states."""
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from unicodedata import normalize

from history import stamp
from intake import ID, JST, digest, require, safe

RATES = ("完了", "品質適合", "初回合格", "不具合", "再発", "規則遵守", "改善採用", "事故予防")
AMOUNTS = ("短縮分", "利益寄与円", "費用削減円", "代表者短縮分")
REVIEWERS = ("AUDIT", "CHECK", "CONTROL", "AUDITOR")
TOPICS = ("開発", "収集・計算", "翻訳", "画面", "記事", "広告・規約", "収益", "指示訂正", "効率")
NOTE = {"job", "done", "remaining", "ref", "issue", "pending", "to"}
REVIEW = {"job", "by", "check", "date", "ref", "proof", "metrics", "lesson", "verified"}
LESSON = {"topic", "cause", "impact", "fix", "prevention", "test"}


def basis(data):
    return digest({k: v for k, v in data.items() if k not in ("continuity", "personnel", "five")})


def fields(obj, names):
    require(type(obj) is dict and set(obj) == names)


def note_text(value):
    require(type(value) is str and len(value) <= 180 and value == value.strip())
    safe(normalize("NFKC", value))
    require(value.isprintable())


def validate_review(r, jobs, roles, day):
    fields(r, REVIEW)
    require(r["verified"] is True)
    require(r["job"] in jobs and r["by"] in roles and r["check"] in REVIEWERS
            and r["check"] in roles and r["check"] != r["by"])
    require(r["check"] != "AUDITOR" or roles[r["by"]]["dept"] == "投資分析部")
    for key in ("ref", "proof"):
        note_text(r[key])
        require(ID.fullmatch(r[key]))
    require(r["ref"] != r["proof"])
    d = date.fromisoformat(r["date"])
    require(r["date"] == d.isoformat() and d <= day)
    m, lesson = r["metrics"], r["lesson"]
    require(type(m) is dict and (m or lesson))
    for k, value in m.items():
        if k in RATES:
            require(type(value) is bool)
        else:
            require(k in AMOUNTS and type(value) is int and abs(value) <= 10**12)
    if "初回合格" in m and m["初回合格"]:
        require(m.get("品質適合") is not False)
    if "再発" in m:
        require(m.get("不具合") is True)
    if lesson is not None:
        fields(lesson, LESSON)
        require(lesson["topic"] in TOPICS)
        for v in lesson.values():
            note_text(v)
            require(not any(word in normalize("NFKC", v) for word in
                            ("未確認", "未検証", "未実施", "推測", "仮説", "不明", "要確認", "未計測",
                             "未確定", "未判定", "検証待ち", "確認待ち", "未着手", "保留", "推定",
                             "たぶん", "おそらく", "かもしれ", "と思わ", "可能性", "かも", "?")))


def prepare(data, state):
    """Bind handovers to this source version. Only additive reviewed evidence survives."""
    raw = data["continuity"]
    fields(raw, {"basis", "observed_at", "notes", "reviews"})
    require(raw["basis"] == basis(data))
    t = stamp(raw["observed_at"])
    require(t.date().isoformat() == data["as_of"] and t <= datetime.now(JST))
    require(type(raw["notes"]) is list and len(raw["notes"]) <= len(data["jobs"]))
    require(type(raw["reviews"]) is list and len(raw["reviews"]) <= 500)
    jobs = {j["id"]: j for j in data["jobs"]}
    roles = {r["id"]: r for r in state["roles"]}
    notes = {}
    for row in raw["notes"]:
        fields(row, NOTE)
        key = row["job"]
        require(key in jobs and jobs[key]["status"] != "完了" and row["to"] in roles)
        for v in row.values():
            note_text(v)
        require(key not in notes and row["done"] != "未確認" and row["remaining"] != "未確認")
        notes[key] = row
    prior = state.get("learning", {})
    reviews = prior.get("reviews", {}).copy()
    proofs = {r["proof"] for r in reviews.values()}
    def cohort(r):
        return (r["job"], *date.fromisoformat(r["date"]).isocalendar()[:2])
    completions = {cohort(r) for r in reviews.values() if "完了" in r["metrics"]}
    for r in raw["reviews"]:
        validate_review(r, jobs, roles, t.date())
        key = r["ref"]
        if key in reviews:
            require(reviews[key] == r)
        else:
            require(r["proof"] not in proofs and key not in proofs and r["proof"] not in reviews)
            if "完了" in r["metrics"]:
                require(r["metrics"]["完了"] == (jobs[r["job"]]["status"] == "完了"))
                require(cohort(r) not in completions)
                completions.add(cohort(r))
            proofs.add(r["proof"])
            reviews[key] = r
    require(len(reviews) <= 2000)
    result = dict(observed_at=t.isoformat(), reviews=reviews,
                  signature=digest([raw["basis"], notes, reviews]))
    if prior:
        before = stamp(prior["observed_at"])
        require(t > before or (t == before and result == prior))
    return notes, result


def weekly(reviews, staff, as_of):
    """Reviewed samples only. Match the job/role mix exactly for each comparison."""
    day = date.fromisoformat(as_of)
    end = day - timedelta(days=day.weekday())
    dept = {p["id"]: p["dept"] for p in staff}
    groups = defaultdict(lambda: [[], []])
    for r in reviews:
        age = (end - date.fromisoformat(r["date"])).days
        if 1 <= age <= 14:
            who = r["by"]
            for group in (who, dept[who]):
                for metric, value in r["metrics"].items():
                    groups[group, metric][int(age <= 7)].append(((r["job"], who), value))
    rows = []
    for (group, metric), (old, new) in sorted(groups.items()):
        def value(items):
            if not items:
                return None
            total = sum(v for _, v in items)
            return round(total * 100 / len(items), 2) if metric in RATES else total
        a, b = value(old), value(new)
        match = bool(old) and Counter(k for k, _ in old) == Counter(k for k, _ in new)
        delta = None
        if match:
            difference = sum(v for _, v in new) - sum(v for _, v in old)
            delta = round(difference * 100 / len(old), 2) if metric in RATES else difference
        rows.append(dict(group=group, metric=metric, unit="%" if metric in RATES else "",
                         before=a, after=b, counts=[len(old), len(new)],
                         delta=delta))
    return dict(start=(end-timedelta(days=7)).isoformat(), end=(end-timedelta(days=1)).isoformat(),
                metrics=rows, unmeasured=[m for m in RATES+AMOUNTS
                                         if not any(r["metric"] == m and r["after"] is not None for r in rows)])


def project(state, summary):
    """Never infer approval, reassignment, completion or a successful audit from notes."""
    people = {r["id"]: r for r in state["roles"]}
    enabled = {s["slot"] for s in summary["slots"] if s["enabled"]}
    missing = []
    for job in summary["jobs"]:
        if job["status"] == "完了":
            continue
        n = job.get("handover")
        who = n["to"] if n else job["owner"]
        p = people[who]
        if not n:
            missing.append(job["id"])
        paused = (set(state["stops"]) & {"ALL", who, p["dept"], job["owner"], people[job["owner"]]["dept"]}
                  or p["slot"] not in enabled or job["slot"] not in enabled or job["dependencies"]
                  or job["status"] == "保留" or job["stage"].startswith("停止"))
        job["recipient"] = who
        job["gate"] = ("停止・保留・先行条件を確認" if paused else
                       "引き継ぎ詳細未確認" if not n else "承認範囲の照合待ち" if n["pending"] != "なし"
                       else "確認用・実行許可なし")
    memory = state.get("learning", {})
    records = list(memory.get("reviews", {}).values())
    return dict(missing=missing, reviewed=len(records), observed=memory.get("observed_at"),
                lessons=sorted([r for r in records if r["lesson"]], key=lambda r: r["date"], reverse=True),
                week=weekly(records, state["roles"], summary["as_of"]))
