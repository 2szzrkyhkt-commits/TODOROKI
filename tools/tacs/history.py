"""Reconcile scheduled times in a frozen, minimal export. No scheduler access."""
from datetime import datetime, timedelta
import re

from intake import JST, digest, require

HOUR = timedelta(hours=1)
EARLY = timedelta(minutes=15)  # provisional review threshold, never changes a schedule
STATUS = ("completed", "in_progress", "failed", "no_update")
# Validate the approved calendar, never evaluate supplied rules or guess a changed one.
CALENDAR = {1: "毎時00分", 2: "毎朝8時", 3: "毎朝9時", 4: "毎時00分",
            5: "月曜9時（開始時刻を継承）"}


def stamp(value):
    require(type(value) is str and re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,6})?(?:Z|[+]09:00|[+]00:00)", value))
    try:
        t = datetime.fromisoformat(value)
        require(t.tzinfo is not None)
        return t.astimezone(JST)
    except OverflowError as exc:
        raise ValueError("予約日時を確認してください") from exc


def expected(slot, t):
    return slot in (1, 4) or (slot == 2 and t.hour == 8) or (
        t.hour == 9 and (slot == 3 or (slot == 5 and t.weekday() == 0)))


def reconcile(source, slots, day):
    """Inclusive endpoints. Repeated identical rows collapse, conflicts reject the import."""
    require(type(source) is dict and set(source) == {"since", "observed_at", "runs"})
    begin, end = stamp(source["since"]), stamp(source["observed_at"])
    require(end <= datetime.now(JST) and end.date().isoformat() == day)
    require(timedelta(0) <= end - begin <= 31 * 24 * HOUR)
    require(type(source["runs"]) is list and len(source["runs"]) <= 3200)
    require(len(slots) == 5 and all(s["slot"] == i and s["schedule"] == CALENDAR[i]
                                   for i, s in enumerate(slots, 1)))
    t = begin.replace(minute=0, second=0, microsecond=0)
    if t < begin:
        t += HOUR
    due = {i: {} for i in CALENDAR}
    while t <= end:
        for i in CALENDAR:
            if expected(i, t):
                due[i][t] = None
        t += HOUR
    for row in source["runs"]:
        require(type(row) is dict and set(row) == {
            "slot", "scheduled_for", "started_at", "completed_at", "recorded_status"})
        i, status = row["slot"], row["recorded_status"]
        require(type(i) is int and i in due and status in STATUS)
        when, start = stamp(row["scheduled_for"]), stamp(row["started_at"])
        require(when in due[i] and start <= end)
        # Some exact schedules start early. Only the reserved instant identifies a run.
        finish = None
        if status == "in_progress":
            require(row["completed_at"] is None)
        else:
            finish = stamp(row["completed_at"])
            require(start <= finish <= end)
        record = dict(status=status, early=when - start > EARLY, start=start.isoformat(),
                      finish=finish.isoformat() if finish else None)
        previous = due[i][when]
        require(previous is None or previous == record)
        due[i][when] = record

    results = []
    for s in slots:
        i = s["slot"]
        bookings = due[i]
        seen = [k for k, v in bookings.items() if v]
        last = stamp(s["last"]) if s["last"] is not None else None
        if seen:
            require(last == seen[-1] and bookings[last]["status"] == s["status"])
        else:
            require((last is None and s["status"] == "unknown") or
                    (last is not None and last < begin))
        # An implausibly early start cannot prove completion. Keep recorded failures visible.
        outcomes = {k: "unknown" if not v or (v["early"] and v["status"] != "failed")
                    else v["status"] for k, v in bookings.items()}
        counts = {st: list(outcomes.values()).count(st) for st in (*STATUS, "unknown")}
        early = sum(bookings[k]["early"] for k in seen)
        issues = [{"time": k.isoformat(), "status": outcome}
                  for k, outcome in outcomes.items() if outcome not in ("completed", "no_update")]
        results.append(dict(slot=i, expected=len(bookings), missing=len(bookings)-len(seen),
                            early=early, **counts, last=last.isoformat() if seen else None,
                            recent=issues[-5:][::-1]))
    evidence = [[i, t.isoformat(), v] for i, bookings in due.items() for t, v in bookings.items()]
    return dict(since=begin.isoformat(), observed_at=end.isoformat(), counts=results,
                evidence=digest(evidence))
