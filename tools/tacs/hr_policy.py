"""Advisory decisions over authenticated snapshots. No ledger or runtime control."""
from collections import Counter
from datetime import date, timedelta

import hr

LEVELS = {"L1": "研修社員", "L2": "一般社員", "L3": "主任・上級社員",
          "L4": "管理職・上級専門職", "L5": "事業部長・最高位専門職"}
# Next grade, minimum score, observations and consecutive four-week blocks.
PROMOTION = {"L2": ("L3", 85, 10, 1), "L3": ("L4", 90, 20, 2), "L4": ("L5", 92, 30, 3)}
HOLD = dict(score=None, grade="保留")
BLOCK = timedelta(weeks=4)


def score(rows):
    if len(rows) < 3 or any(r["points"] is None or r["serious"] for r in rows):
        return dict(HOLD, count=len(rows), reason="独立確認済み3件未満・未計測・責任範囲を再確認")
    sums = Counter()
    for r in rows:
        sums.update(dict(enumerate(r["points"])))
    return hr.aggregate(sums, len(rows))


def periods(start, day, rows):
    """Only completed, consecutive blocks. Never skip a quiet or disputed interval."""
    anchor = date.fromisoformat(start)
    count = (date.fromisoformat(day) - anchor).days // 28
    result = []
    for i in range(max(0, count - 3), count):
        first = anchor + i * BLOCK
        last = first + BLOCK - timedelta(days=1)
        group = [r for r in rows if first.isoformat() <= r["date"] <= last.isoformat()]
        result.append(dict(start=first.isoformat(), end=last.isoformat(), **score(group)))
    return result


def promotion(level, blocks, rows, exam, advanced):
    if level == "L1":
        return "L2" if exam else None
    if level not in PROMOTION:
        return None
    target, minimum, needed, n = PROMOTION[level]
    window = blocks[-n:]
    if len(window) != n or any(b["score"] is None for b in window):
        return None
    included = [r for r in rows if window[0]["start"] <= r["date"] <= window[-1]["end"]]
    if len(included) >= needed and score(included)["score"] >= minimum and (level != "L4" or advanced):
        return target
    return None


def support(blocks):
    if len(blocks) < 2 or any(b["score"] is None for b in blocks[-2:]):
        return []
    peak = max(b["score"] for b in blocks[-2:])
    return (["教育・適性再検査", "降格・配置転換"] if peak < 60 else
            ["教育・適性再検査"] if peak < 70 else [])


def options(person, tests, needs, released):
    current = tests.get(person["division"])
    if not current or not released:
        return []
    return [dict(target=k, difference=t["score"] - current["score"], **d)
            for k, t in tests.items() if k != person["division"] and t["passed"]
            and t["score"] >= 85 and t["score"] >= current["score"] + 5
            for d in needs.get(k, []) if d["role"] == person["role"]]


def decide(person, day, rows, tests, needs, status, blocked, critical, recurrence):
    blocks = periods(person["since"], day, rows)
    out = dict(blocks=blocks, latest=blocks[-1] if blocks else dict(HOLD),
               promotion=None, moves=[], support=[], gate="確認待ち")
    if critical:
        out.update(gate="重大違反・停止審査を優先", support=["停止審査"], latest=dict(HOLD))
        return out
    if recurrence:
        out["support"] = ["教育後に同一原因の重大不具合・職務変更または休止審査"]
    else:
        out["support"] = support(blocks)
    if blocked or not status or not status["clear"] or out["support"]:
        out["gate"] = "停止範囲を確認" if blocked else "独立監査・教育状況を確認"
        return out
    exam = tests.get(person["division"], {}).get("passed", False)
    out["promotion"] = promotion(person["level"], blocks, rows, exam, status["advanced"])
    out["moves"] = options(person, tests, needs, status["handover"])
    out["gate"] = "CHRO審査 → COO調整 → 独立監査 → CEO決裁" if out["moves"] else (
        "CEO決裁が必要" if out["promotion"] else "候補条件未達・資料不足")
    return out
