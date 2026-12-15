"""Calendar accounting for approved business channels, in whole JPY.

A row certifies a source/kind total over an inclusive date range. Every day
must be accounted for, including known zeroes. Observations restricted to
one site (life) or a partial day (partial) never close a period. Corrections
are supplied in a new snapshot, not stacked on top of the old version.
"""

from bisect import bisect_left
from calendar import monthrange
from collections import defaultdict
from datetime import date, timedelta
import re

GOAL = 500_000
REVENUE = ("adsense", "a8", "tg", "amazon", "ofuse", "kindle", "booth", "digital", "other")
COST = ("infra", "api", "ai", "expense")
FIELDS = ("sales", "confirmed", "pending", "deposit", "cost")
REQUIRED = {"id", "source", "start", "end", "kind", "amount"}
DAY = timedelta(days=1)


def _date(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("ISO calendar date required")
    return date.fromisoformat(value)


def _index(rows, cutoff):
    if not isinstance(rows, list):
        raise ValueError("finance rows must be a list")
    distinct, spans = {}, defaultdict(list)
    for row in rows:
        if not isinstance(row, dict) or set(row) - {"scope"} != REQUIRED:
            raise ValueError("invalid finance fields")
        key = row["id"]
        if not isinstance(key, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", key):
            raise ValueError("invalid evidence ID")
        source, kind, amount = row["source"], row["kind"], row["amount"]
        scope = row.get("scope", "all")
        if (scope not in ("all", "partial", "life")
                or source not in REVENUE + COST or kind not in FIELDS
                or (source in COST) != (kind == "cost") or type(amount) is not int):
            raise ValueError("invalid channel, measure, scope or JPY amount")
        first, last = _date(row["start"]), _date(row["end"])
        if not first <= last <= cutoff:
            raise ValueError("inverted or future period")
        if key in distinct:
            if distinct[key] != row:
                raise ValueError("conflicting evidence ID")
            continue
        distinct[key] = dict(row)
        spans[source, kind, scope].append((first, last, amount))

    # Keep currency exact even in a JavaScript client.
    if sum(abs(r["amount"]) for r in distinct.values()) > 2**53 - 1:
        raise ValueError("amount exceeds exact display range")
    for series in spans.values():
        series.sort()
        for a, b in zip(series, series[1:]):
            if a[1] >= b[0]:
                raise ValueError("overlapping evidence")
    return spans, [distinct[k] for k in sorted(distinct)]


def _covered(series, start, end):
    # No interpolation: monthly evidence is insufficient for a daily total.
    total = 0
    for i in range(bisect_left(series, (start,)), len(series)):
        first, last, amount = series[i]
        if first != start or last > end:
            break
        total += amount
        if last == end:
            return total
        start = last + DAY
    return None


def _percent(numerator, denominator, precision=2):
    if numerator is None or not denominator:
        return None
    return round(100 * numerator / denominator, precision)


def _period(spans, start, end, monthly=False):
    sources, missing = [], []
    for source in REVENUE + COST:
        row = {"source": source}
        for kind in FIELDS:
            row[kind] = _covered(spans.get((source, kind, "all"), []), start, end)
        if row["cost" if source in COST else "confirmed"] is None:
            missing.append(source)
        sources.append(row)

    summary = {"start": start.isoformat(), "end": end.isoformat(),
               "sources": sources, "missing": missing}
    for kind in FIELDS:
        channels = COST if kind == "cost" else REVENUE
        values = [r[kind] for r in sources if r["source"] in channels]
        summary[kind] = sum(values) if None not in values else None

    income = summary["confirmed"]
    profit = None if missing else income - summary["cost"]
    for row in sources:
        row["share"] = _percent(row["confirmed"], income)
    summary.update(profit=profit, margin=_percent(profit, income),
                   progress=_percent(profit, GOAL, 4) if monthly else None)
    return summary


def _month(spans, on):
    last = on.replace(day=monthrange(on.year, on.month)[1])
    return _period(spans, on.replace(day=1), last, monthly=True)


def _compare(current, previous):
    now, then = current["profit"], previous["profit"]
    current["previous_profit"] = then
    current["delta"] = None if now is None or then is None else now - then
    return current


def report(rows: list[dict], as_of: str) -> dict:
    """Report the JST calendar day, Monday–Sunday week and month of as_of.

    as_of is inclusive. A streak counts consecutive proven successes ending
    at the last elapsed month, and is unknown if that month is unverified.
    Only confirmed revenue less costs enters profit. The other measures
    (including deposits) each have their own independent completeness test.
    """
    day = _date(as_of)
    if day.year < 2 or day.year == 9999:
        raise ValueError("insufficient calendar range")
    spans, observations = _index(rows, day)
    monday = day - DAY * day.weekday()
    month = _month(spans, day)
    prior = _month(spans, day.replace(day=1) - DAY)
    result = {
        "day": _compare(_period(spans, day, day), _period(spans, day - DAY, day - DAY)),
        "week": _compare(_period(spans, monday, monday + 6 * DAY),
                         _period(spans, monday - 7 * DAY, monday - DAY)),
        "month": _compare(month, prior),
        "observations": observations,
    }

    history, cursor = [], day
    for _ in range(12):
        period = _month(spans, cursor)
        history.append({k: period[k] for k in ("start", "end", "profit", "progress")})
        cursor = cursor.replace(day=1) - DAY
    result["history"] = history[::-1]

    latest = month if month["end"] == as_of else prior
    count = None if latest["profit"] is None else 0
    while latest["profit"] is not None and latest["profit"] >= GOAL:
        count += 1
        start = _date(latest["start"])
        if start == date.min:
            break
        latest = _month(spans, start - DAY)
    result["streak"] = count
    return result
