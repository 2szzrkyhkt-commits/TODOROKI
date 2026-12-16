"""Domestic tax desk. Specialist assignments on existing posts, no new permissions."""
from datetime import datetime
import unicodedata

from history import stamp
from intake import JST, require, safe

# The tax desk has no release operation. Its auditor reports directly to the CEO.
DUTIES = (
    ("LEAD", "税法部門統括AI", "COO", "正本T20と日本版の未達条件を確認"),
    ("COLLECT", "法令収集AI", "DATA", "公的資料の版と欠損を記録"),
    ("DB", "データベース管理AI", "CTO", "原本、条文、履歴の対応を維持"),
    ("ANALYZE", "税法分析AI", "LEADER", "投資税制の適用要件と影響を整理"),
    ("CALC", "計算エンジン開発AI", "DEV", "計算過程と境界値テストを整備"),
    ("CHANGE", "税制改正監視AI", "REGIME", "政策案、成立、公布、施行、適用を区別"),
    ("WORLD", "国際税務調査AI", "CSO", "日本版完成承認まで海外調査・実装を保留"),
    ("UX", "UI・UX開発AI", "QA", "スマートフォンとPCの操作性を検証"),
    ("LANG", "翻訳・多言語管理AI", "LANG", "日本法の用語、条件、数値を照合"),
    ("LEGAL", "法令遵守・リスク管理AI", "LEGAL", "専門家確認、利用条件、公開範囲を確認"),
    ("AUDIT", "独立品質監査AI", "AUDIT", "開発と別に根拠、計算、回帰結果を照合"),
    ("PLAN", "収益化戦略AI", "GROWTH", "無料機能を維持し教材案の採算を比較"),
)


def roster(staff, slots, stops):
    """Read current stop flags, including the controls of the underlying posts."""
    by_id = {s["id"]: s for s in staff}
    enabled = {s["slot"] for s in slots if s["enabled"]}
    require(len({r[2] for r in DUTIES}) == len(DUTIES) == 12)
    roles = []
    for key, title, owner, duty in DUTIES:
        post = by_id[owner]
        if key == "AUDIT":
            require(owner == "AUDIT" and post["boss"] == "CEO" and post["dept"] == "独立AI監査室")
        else:
            require(post["dept"] != "独立AI監査室")
        if key == "WORLD":
            status = "日本版完成承認待ち"
        elif {"ALL", owner, post["dept"]}.intersection(stops):
            status = "停止中"
        elif post["slot"] not in enabled:
            status = "連携枠保留"
        else:
            status = post["status"]
        roles.append(dict(id=key, title=title, owner=owner, duty=duty,
                          slot=post["slot"], status=status, boss=post["boss"]))
    return roles


def _text(value, size=180):
    require(safe(value, size) == value and len(value) <= size)
    normalized = safe(unicodedata.normalize("NFKC", value), size)
    require("%" not in normalized)  # Rates only come from the checked numeric fields.
    require(not any(unicodedata.category(c).startswith("C") for c in value))


def _integer(value, signed=False):
    if value is not None:
        require(type(value) is int and abs(value) < 2**53 and (signed or value >= 0))


METRICS = {"taxes", "laws", "articles", "circulars", "ordinances", "past_laws",
           "calculations", "reliefs", "tests", "audits", "defects", "missing"}


def validate(src, day):
    """Accept an aggregate only. Absence of a denominator cannot produce a percentage."""
    require(type(src) is dict and set(src) == {"schema", "as_of", "observations", "metrics", "signals"})
    require(src["schema"] == "jp-tax-progress-v1")
    when = stamp(src["as_of"])
    require(when <= datetime.now(JST) and when.date().isoformat() <= day)
    for name in ("observations", "metrics", "signals"):
        rows = src[name]
        require(type(rows) is list and len(rows) <= 256)
    for message in src["signals"]:
        _text(message)
    ids = set()
    for category in ("metrics", "observations"):
        labels = set()
        metric = category == "metrics"
        expected = {"label", "count", "delta"}
        if metric:
            expected.update(("id", "total", "percent", "state"))
        for row in src[category]:
            require(type(row) is dict and set(row) == expected)
            _text(row["label"], 80)
            require(row["label"] not in labels)
            labels.add(row["label"])
            count, delta = row["count"], row["delta"]
            _integer(count)
            _integer(delta, signed=True)
            require(delta is None or (count is not None and 0 <= count - delta < 2**53))
            if not metric:
                continue
            key = row["id"]
            require(type(key) is str and key in METRICS and key not in ids)
            ids.add(key)
            _text(row["state"])
            total, percent = row["total"], row["percent"]
            _integer(total)
            require(count is None or total is None or count <= total)
            if key in ("defects", "missing"):
                require(total is None and percent is None)
            elif percent is not None:
                require(count is not None and total and type(percent) in (int, float)
                        and percent == (count * 1000 // total) / 10)
    return src
