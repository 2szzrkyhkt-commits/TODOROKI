"""Read-only bridge to the private investment engine's stopped replay.

Usage: python investment.py BASELINE.json [GAPS.json] < REPLAY.json > investment.json
Use only an authenticated, separately reviewed checkout for the source replay.
The bridge checks consistency, not the authenticity of caller-supplied files.
It never opens the investment journal, changes limits, or starts a simulation.
An optional separate coverage check counts issuers with negative annual PER
(negative), issuers whose S display starts with × while screening is pending
(gaps), their intersection (overlap), issuers with 44 columns (complete) and
all issuers scanned (total), plus the baseline asOf and digest.
"""
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from intake import load, unique

# Existing model columns, including N / S (two margins), DX / DY / DZ.
COLUMNS = frozenset(
    "D G H I J AE EC L M N O Q R S T U V W X Y Z AA AB DA AC AD AF AG AH "
    "AU AV AW BJ BK BX CL CY DV DW DX DY DZ EA EB".split())
ROLES = "ENGINEER AUDITOR REGIME SCOUT FUNDAMENTAL QUANT SKEPTIC RISK LEADER".split()
COUNT_KEYS = "total joined discrepancy reconciled residual dcf owner missingCompanies scout".split()
STATES = ("known", "review", "missing", "outside")
LIMITS = {"trade": .01, "day": .02, "week": .05, "drawdown": .10}
JST = timezone(timedelta(hours=9))


def _check(ok):
    if not ok:
        raise ValueError("投資の固定資料を再照合してください。仮想取引は停止")


def _counts(values, total):
    _check(all(type(v) is int and 0 <= v <= total for v in values))


def _verify(s):
    _check(type(s) is dict and set(s) - {"gap"} == {
        "asOf", "digest", "replay", "stats", "riskDraft", "roles",
        "candidates", "stopCount", "rate", "fields"})
    stamp = s["asOf"]
    _check(re.fullmatch(r"[0-9-]{10}T[0-9:]{8}(?:\.[0-9]{1,6})?Z", stamp))
    at = datetime.fromisoformat(stamp)
    _check(at <= datetime.now(timezone.utc))
    _check(re.fullmatch("[0-9a-f]{64}", s["digest"]))
    _check(s["roles"] == ROLES and s["riskDraft"] == LIMITS)
    _check(type(s["stopCount"]) is int and s["stopCount"] > 0 and s["candidates"] == [])
    _check(s["rate"] in ("stale", "current", "unavailable"))
    stats = s["stats"]
    _check(type(stats) is dict and set(stats) == set(COUNT_KEYS))
    total = stats["total"]
    _check(type(total) is int and 0 < total <= 10_000_000)
    _counts(stats.values(), total)
    _check(stats["joined"] + stats["discrepancy"] == total)
    _check(stats["reconciled"] + stats["residual"] == stats["discrepancy"])
    _check(type(s["fields"]) is dict and set(s["fields"]) == COLUMNS)
    for row in s["fields"].values():
        _check(type(row) is list and len(row) == len(STATES))
        _counts(row, total)
        _check(sum(row) == total)
    expected = dict(asOf=stamp, companies=total, digest=s["digest"], compared=True)
    _check(json.dumps(s["replay"], sort_keys=True) == json.dumps(expected, sort_keys=True))
    if "gap" in s:
        gap = s["gap"]
        counts = {"negative", "gaps", "overlap", "complete", "total"}
        _check(type(gap) is dict and set(gap) == counts | {"asOf", "digest"})
        _check(gap["asOf"] == stamp and gap["digest"] == s["digest"])
        _counts([gap[k] for k in counts], total)
        _check(gap["total"] == gap["complete"] == total)
        _check(gap["overlap"] <= min(gap["negative"], gap["gaps"]))
        _check(gap["negative"] + gap["gaps"] - gap["overlap"] <= total)
    return at.astimezone(JST).date(), stats


def validate(snapshot: dict) -> str:
    """Report historical coverage, never a live price or a buy signal."""
    try:
        day, stats = _verify(snapshot)
    except (KeyError, ValueError, TypeError, OverflowError):
        raise ValueError("投資資料の照合不一致。仮想取引は停止") from None
    rate = {"stale": "遅延", "unavailable": "未取得", "current": "当時の取得値"}
    gap = f"{snapshot['gap']['gaps']:,}社" if "gap" in snapshot else "未確認"
    return (f"{day}固定・{stats['total']:,}社×44項目・9役。"
            f"DCF {stats['dcf']:,}社、オーナー利益 {stats['owner']:,}社。"
            f"保存・配信間の未照合 {stats['residual']:,}社、安全域2の詳細×・一覧保留 {gap}。"
            f"金利{rate[snapshot['rate']]}。候補なし・仮想取引停止")


def from_replay(baseline: dict, replay: dict, gap=None) -> dict:
    """Project the baseline and successful replay.mjs output, excluding raw text."""
    try:
        stats = baseline["stats"]
        _check(type(baseline["stop"]) is list and type(stats["fields"]) is dict)
        _check(baseline["inputs"]["asOf"] == baseline["asOf"])
        result = {
            "asOf": baseline["asOf"], "digest": baseline["digest"], "replay": replay,
            "stats": {k: stats[k] for k in COUNT_KEYS},
            "fields": {k: [row[state] for state in STATES]
                       for k, row in stats["fields"].items()},
            "riskDraft": baseline["riskDraft"], "roles": list(ROLES),
            "candidates": baseline["candidates"], "stopCount": len(baseline["stop"]),
            "rate": baseline["inputs"]["rate"]["status"],
        }
    except (KeyError, TypeError, ValueError):
        raise ValueError("固定資料の入力形式を確認してください") from None
    if gap is not None:
        result["gap"] = gap
    validate(result)
    return result


def example():
    """Synthetic, stopped fixture. Use only in the demo dataset."""
    stamp, digest = "2000-01-01T00:00:00Z", "a" * 64
    return {
        "asOf": stamp, "digest": digest, "rate": "unavailable",
        "roles": list(ROLES), "riskDraft": dict(LIMITS), "candidates": [], "stopCount": 1,
        "replay": dict(asOf=stamp, companies=1, digest=digest, compared=True),
        "stats": dict.fromkeys(COUNT_KEYS, 0) | dict(total=1, joined=1, missingCompanies=1),
        "fields": {k: [0, 0, 1, 0] for k in sorted(COLUMNS)},
    }


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit("固定集計ファイルを指定し、再計算結果を標準入力で渡してください")
    try:
        raw = sys.stdin.buffer.read(4097)
        _check(len(raw) <= 4096)
        gap = load(Path(sys.argv[2])) if len(sys.argv) == 3 else None
        print(json.dumps(from_replay(load(Path(sys.argv[1])),
                                     json.loads(raw, object_pairs_hook=unique), gap), sort_keys=True))
    except (ValueError, OSError, RecursionError):
        sys.exit("入力を拒否しました。仮想取引は停止のままです")
