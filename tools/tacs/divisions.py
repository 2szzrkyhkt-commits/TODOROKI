"""A second, business view of the existing functional departments."""
from datetime import date, timedelta

import finance
from continuity import fields, note_text
from intake import require

DIVISIONS = {
    "D1": ("企業・経済情報", "企業分析と投資教育の再現性を高める", "指標検算・経済統計・教材", "原資料一致率"),
    "D2": ("税法・会計・公的支援", "制度を時点別に確認できるようにする", "改正差分・旧版再現・制度検索", "適用日照合率"),
    "D3": ("TODOROKI LIFE", "暮らしの選択を総費用で支援する", "商品比較・維持費検証・記事改善", "比較条件充足率"),
    "D4": ("SENKU（先駆）", "衣類の選択に必要な情報を揃える", "素材・寸法・提携条件の確認", "商品仕様一致率"),
    "D5": ("出版・デジタル商品", "再利用できる教材と商品を整える", "制作・入稿検証・販売照合", "入稿適合率"),
    "D6": ("SLOT", "確認済みの媒体・企画を区別する", "T50 取材・イベント媒体辞典。追加範囲はCEO確認", "企画根拠確認率"),
}
HQ = "HQ"
UNASSIGNED = "未配賦"
UNITS = (*DIVISIONS, HQ, UNASSIGNED)


def ratios(values):
    return round(100 * sum(values) / len(values), 2) if values else None


def validate(plans, roles, independent):
    require(type(plans) is dict and plans.keys() <= DIVISIONS.keys())
    for p in plans.values():
        fields(p, {"issue", "plan", "progress", "needs", "quality"})
        for k in ("issue", "plan", "progress"):
            if p[k] is not None:
                note_text(p[k])
        if p["quality"] is not None:
            ok, total = p["quality"]
            require(type(p["quality"]) is list and type(ok) is type(total) is int and 0 <= ok <= total
                    and 0 < total <= 10**8)
        require(type(p["needs"]) is list and len(p["needs"]) <= 36)
        for d in p["needs"]:
            fields(d, {"role", "task", "gain", "quality", "saving", "impact", "kind"})
            require(d["role"] in roles and d["role"] not in independent)
            for k in ("task", "quality", "impact"):
                note_text(d[k])
                require(d[k] not in ("なし", "未確認", "不明", "未定", "保留"))
            require(d["kind"] in ("異動", "兼務", "期限付き検証"))
            for k in ("gain", "saving"):
                require(d[k] is None or type(d[k]) is int and abs(d[k]) <= 10**12)


def finances(book, allocation, as_of):
    """Whole observation IDs only. Never split, re-add or infer partial figures."""
    rows = [r for r in book["observations"] if r.get("scope", "all") == "all"]
    require(type(allocation) is dict and allocation.keys() <= {r["id"] for r in rows})
    require(all(k in UNITS for k in allocation.values()))
    day = date.fromisoformat(as_of)
    sunday = day - timedelta(days=day.isoweekday())
    month_end = day.replace(day=1) - finance.DAY
    periods = {"week": (sunday - 6*finance.DAY, sunday),
               "prior_week": (sunday - 13*finance.DAY, sunday - 7*finance.DAY),
               "month": (month_end.replace(day=1), month_end),
               "prior_month": ((month_end.replace(day=1)-finance.DAY).replace(day=1),
                               month_end.replace(day=1)-finance.DAY)}
    spans, _ = finance._index(rows, day)
    result = {k: {} for k in UNITS}
    for name, (start, end) in periods.items():
        whole = finance._period(spans, start, end)
        subset = [r for r in rows if whole["start"] <= r["start"] and r["end"] <= whole["end"]]
        for unit in UNITS:
            totals = dict(start=whole["start"], end=whole["end"])
            for kind in ("sales", "confirmed", "pending", "cost"):
                amounts = [(allocation.get(r["id"], UNASSIGNED), r["amount"])
                           for r in subset if r["kind"] == kind]
                available = whole[kind] is not None and (unit == UNASSIGNED or
                            not any(k == UNASSIGNED and n for k, n in amounts))
                totals[kind] = sum(n for k, n in amounts if k == unit) if available else None
            income, cost = totals["confirmed"], totals["cost"]
            profit = None if income is None or cost is None else income - cost
            totals.update(profit=profit, margin=finance._percent(profit, income))
            result[unit][name] = totals
    for out in result.values():
        for period in ("week", "month"):
            finance._compare(out[period], out.pop("prior_" + period))
    return result


def project(summary, plans, allocation, people, rows):
    money = finances(summary["finance"], allocation, summary["as_of"])
    cards = []
    for k, (name, purpose, duty, kpi) in DIVISIONS.items():
        plan = plans.get(k, {})
        members = [p for p in people if k == p["division"] or k in p["joint"]]
        work = [r["metrics"] for r in rows if r["division"] == k]
        cards.append(dict(id=k, name=name, purpose=purpose, duty=duty, kpi=kpi,
                          plan=plan, finance=money[k],
                          members=[p["uid"] for p in members],
                          leaders=[p["uid"] for p in members if p["level"] == "L5"
                                   and p["track"] == "管理" and p["eligible"]],
                          completion=ratios([m["完了"] for m in work if "完了" in m]),
                          improved=sum(m.get("改善採用", False) for m in work)
                          if any("改善採用" in m for m in work) else None))
    return cards, {k: money[k] for k in (HQ, UNASSIGNED)}
