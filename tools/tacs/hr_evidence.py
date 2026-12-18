"""Optional append-only attestations. Project facts, never assign, mark or stop."""
from collections import defaultdict
from datetime import date

import aptitude
import continuity
import divisions
import hr
import hr_policy
import rubrics
from continuity import fields, note_text
from intake import ID, digest, now, require

ROLES = {r["id"]: r for r in hr.roster()}
INDEPENDENT = set(continuity.REVIEWERS)
OFFICE = {"AUDIT", "CHECK", "CONTROL"}
HISTORY = ("seats", "work", "training", "exams")
CONTEXT = ("difficulty", "scale", "window", "scope", "external")
KEYS = {"basis", "mode", "policy", "plans", "allocation", "status", *HISTORY}


def token(value):
    note_text(value)
    require(ID.fullmatch(value) and value not in {"UNKNOWN", "NONE", "TBD"})
    return value


def calendar(value, cutoff):
    require(date.fromisoformat(value).isoformat() == value and value <= cutoff)
    return value


def detail(value):
    note_text(value)
    require(value not in ("未確認", "未計測", "不明", "保留", "なし", "未定"))


def index_seats(seats, day, previous, cutoff):
    index, timelines = {}, defaultdict(list)
    require(0 < len(seats) <= 500)
    for i, p in enumerate(seats):
        fields(p, {"seat", "uid", "role", "since", "division", "joint", "level", "track",
                   "model", "environment", "prompt", "skills"})
        key, uid, role = token(p["seat"]), token(p["uid"]), p["role"]
        require(key not in index and uid not in ROLES and uid != "CEO" and role in ROLES)
        start = calendar(p["since"], day)
        if i >= previous and cutoff:
            require(start > cutoff)
        require(not timelines[uid] or timelines[uid][-1]["since"] < start)
        for k in ("model", "environment", "prompt"):
            token(p[k])
        detail(p["skills"])
        require(p["level"] in hr_policy.LEVELS and p["track"] in ("管理", "専門"))
        require(p["division"] in (*divisions.DIVISIONS, divisions.HQ))
        joint = p["joint"]
        require(type(joint) is list and len(set(joint)) == len(joint)
                and set(joint) <= divisions.DIVISIONS.keys() and p["division"] not in joint)
        if role in INDEPENDENT:
            require(p["division"] == divisions.HQ and not joint)
        index[key] = p
        timelines[uid].append(p)
    return index, timelines


def points(checks, metrics, attributable):
    """One independent pass count and denominator for each predeclared axis."""
    require(type(checks) is list and len(checks) == len(hr.WEIGHTS))
    values = []
    for sample, weight in zip(checks, hr.WEIGHTS):
        if sample is None:
            values.append(None)
            continue
        require(type(sample) is list and len(sample) == 2)
        hits, total = sample
        require(type(hits) is type(total) is int and 0 <= hits <= total <= 10000 and total > 0)
        values.append(hits * weight // total)
    if None in values or not attributable or not {"品質適合", "規則遵守"} <= metrics.keys():
        return None
    if any(metrics.get(k) is False and values[i] == hr.WEIGHTS[i]
           for k, i in (("品質適合", 1), ("完了", 2), ("規則遵守", 5))):
        return None
    return values


def binding(row, seat, review):
    """Checksum of the original work manifest. It does not authenticate the operator."""
    return digest([seat, review, {k: v for k, v in row.items() if k != "seal"}])


def proposal_runs(events):
    return {e["target"]: e["run"] for e in events if e["action"] == "課題分析・設計"}


def prepare(data, state, reviews, events):
    raw = data["personnel"]
    fields(raw, KEYS | ({"trials"} if "trials" in raw else set()))
    require(raw["mode"] == data["mode"] in ("模擬", "実資料") and raw["policy"] == rubrics.VERSION)
    require(raw["basis"] == continuity.basis(data))
    day = data["as_of"]
    old = state.get("personnel", {})
    for key in HISTORY:
        before, after = old.get(key, []), raw[key]
        require(type(after) is list and len(after) <= 2000 and digest(after[:len(before)]) == digest(before))
    index, lines = index_seats(raw["seats"], day, len(old.get("seats", [])), old.get("day"))
    pending = {c["role"]["id"]: c for c in state["candidates"] if c["status"] == "承認待ち"}
    reserved = {r["id"] for r in state["roles"]} | set(pending) | {"CEO"}
    require(reserved.isdisjoint(lines) and reserved.isdisjoint(index) and set(lines).isdisjoint(index))
    divisions.validate(raw["plans"], set(ROLES) | set(pending), INDEPENDENT)
    require(type(raw["allocation"]) is dict)
    require(raw["allocation"].keys() <= {r["id"] for r in data["revenue"] if r.get("scope", "all") == "all"})
    require(all(k in divisions.UNITS for k in raw["allocation"].values()))

    def active(seat, when):
        p = index[seat]
        require(p["since"] <= when and next(x for x in reversed(lines[p["uid"]])
                if x["since"] <= when)["seat"] == seat)
        return p

    def witnesses(item, subject, when):
        auditor = active(item["auditor"], when)
        evaluator = active(item["evaluator"], when)
        investment = ROLES.get(subject["role"], {}).get("dept") == "投資分析部"
        require(auditor["role"] in OFFICE or (investment and auditor["role"] == "AUDITOR"))
        require(evaluator["role"] in OFFICE | {"REVIEW", "CHRO"})
        for k in ("uid", "role"):
            require(len({subject[k], auditor[k], evaluator[k]}) == 3)
        return auditor["role"]

    # Previously unbound reviews cannot be reassigned after their outcomes are known.
    previous_reviews = state.get("learning", {}).get("reviews", {})
    baseline = set(old.get("baseline", previous_reviews))
    # Freeze the pre-enrolment boundary. Missing supplements may not cherry-pick later failures.
    by_ref = {r["ref"]: r for r in raw["work"]}
    require(len(by_ref) == len(raw["work"]) and by_ref.keys() == reviews.keys() - baseline)
    seen = set(reviews) | {r["proof"] for r in reviews.values()}
    seen.update(m["run"] for m in state["marks"])

    prior_proofs = set(old.get("prior_proofs", []))
    if old and old["day"] != day:
        prior_proofs.update(s["proof"] for s in old["status"].values())
        prior_proofs.update(s["proof"] for s in old.get("trials", {}).values())
    require(seen.isdisjoint(prior_proofs))
    seen.update(prior_proofs)

    def claim(value):
        require(token(value) not in seen)
        seen.add(value)

    population, outcomes = defaultdict(set), set()
    for i, r in enumerate(raw["work"]):
        fields(r, {"seat", "job", "ref", "proof", "run", "output", "version", "policy", "mode",
                   "date", "division", "auditor", "evaluator", "context", "checks", "attributable",
                   "serious", "fault", "seal"})
        review = reviews[r["ref"]]
        p = active(r["seat"], r["date"])
        require(all(r[k] == review[k] for k in ("job", "date", "proof")) and p["role"] == review["by"])
        require(review["verified"] is True and witnesses(r, p, r["date"]) == review["check"])
        require(r["mode"] == data["mode"] and r["policy"] == raw["policy"])
        require(r["division"] in [p["division"], *p["joint"]])
        if i >= len(old.get("work", [])):
            require(r["version"] == data["version"] and (not old or r["date"] > old["day"]))
        require(r["seal"] == binding(r, p, review))
        claim(r["run"])
        claim(r["output"])
        outcome = (r["job"], r["version"], r["date"], p["role"])
        require(outcome not in outcomes)
        outcomes.add(outcome)
        population[r["seat"]].add(r["run"])
        fields(r["context"], set(CONTEXT))
        for value in r["context"].values():
            if value is not None:
                detail(value)
        require(type(r["attributable"]) is type(r["serious"]) is bool)
        if r["fault"] is not None:
            token(r["fault"])
            require(review["metrics"].get("不具合") is True and review["lesson"])
        points(r["checks"], review["metrics"], r["attributable"])

    for i, t in enumerate(raw["training"]):
        fields(t, {"seat", "date", "ref", "proof", "auditor", "evaluator", "before", "after",
                   "condition", "effective"})
        p = active(t["seat"], calendar(t["date"], day))
        if old and i >= len(old["training"]):
            require(t["date"] > old["day"])
        witnesses(t, p, t["date"])
        claim(t["proof"])
        source = by_ref[t["ref"]]
        require(source["date"] < t["date"] and reviews[t["ref"]]["lesson"] and type(t["effective"]) is bool)
        for key in ("before", "after", "condition"):
            detail(t[key])

    latest = {}
    for i, e in enumerate(raw["exams"]):
        fields(e, {"seat", "date", "auditor", "evaluator", "version", "mode", "proof", "results"})
        p = active(e["seat"], calendar(e["date"], day))
        if old and i >= len(old["exams"]):
            require(e["date"] > old["day"])
        witnesses(e, p, e["date"])
        claim(e["proof"])
        require(e["mode"] == "模擬" and e["version"] == aptitude.VERSION)
        require(e["date"] > latest.get(e["seat"], ""))
        latest[e["seat"]] = e["date"]
        fields(e["results"], set(divisions.DIVISIONS))
        for marks in e["results"].values():
            aptitude.assess(marks)

    require(type(raw["status"]) is dict)
    for key, status in raw["status"].items():
        fields(status, {"auditor", "evaluator", "clear", "advanced", "handover", "proof", "runs"})
        require(type(status["runs"]) is list and len(status["runs"]) == len(population[key])
                and set(status["runs"]) == population[key])
        p = active(key, day)
        witnesses(status, p, day)
        claim(status["proof"])
        require(all(type(status[k]) is bool for k in ("clear", "advanced", "handover")))
    # Inspect existing proposals only. No additional design or approval endpoint.
    trials = raw.get("trials", {})
    require(type(trials) is dict and trials.keys() <= pending.keys())
    runs = proposal_runs(events)
    for role, trial in trials.items():
        fields(trial, {"uid", "hash", "mode", "version", "results", "auditor", "evaluator",
                       "proof", "clear", "gap", "checked_roles"})
        require(token(trial["uid"]) not in reserved | set(lines) | set(index))
        require(role in runs)
        require(trial["mode"] == "模擬" and trial["version"] == aptitude.VERSION)
        require(trial["hash"] == pending[role]["hash"] == digest(pending[role]["role"]))
        require(type(trial["clear"]) is bool)
        detail(trial["gap"])
        require(type(trial["checked_roles"]) is list and set(trial["checked_roles"]) ==
                {p["id"] for p in state["roles"]})
        witnesses(trial, dict(uid=trial["uid"], role=role), day)
        claim(trial["proof"])
        fields(trial["results"], set(divisions.DIVISIONS))
        for marks in trial["results"].values():
            aptitude.assess(marks)
    require(len({t["uid"] for t in trials.values()}) == len(trials))
    # Freeze daily attestations, including negative findings, across repeated imports.
    frozen = dict(raw, day=day, baseline=sorted(baseline), prior_proofs=sorted(prior_proofs))
    # Preserve the last independently checked population for every retired configuration.
    frozen["archive"] = dict(old.get("archive", {}))
    for key, status in raw["status"].items():
        frozen["archive"][key] = dict(day=day, proof=status["proof"], runs=status["runs"])
    frozen["proposals"] = {role: runs[role] for role in trials}
    if old and old["day"] == day:
        require(digest(old) == digest(frozen))
    return frozen


def trial_options(state, facts, needs, enabled, events):
    runs = proposal_runs(events)
    proposals = []
    for c in state["candidates"]:
        role = c["role"]["id"]
        trial = facts.get("trials", {}).get(role)
        if (not trial or c["status"] != "承認待ち" or trial["hash"] != c["hash"]
                or facts["proposals"][role] != runs.get(role)):
            continue
        tests = {k: aptitude.assess(v) for k, v in trial["results"].items()}
        blocked = {"ALL", "CHRO", "TRAIN", "EDITOR", "COO", "REVIEW", *OFFICE,
                   "AI人事部", "メディア・出版部", "経営統括部", "独立AI監査室"} & set(state["stops"])
        ready = (trial["clear"] and not blocked and {1, 2, 3, 5} <= enabled and
                 date.fromisoformat(now()[:10]).toordinal() <= c["expires"] and
                 not c["role"]["simulation"]["failures"])
        matches = [k for k, t in tests.items() if ready and t["passed"]
                   and any(d["role"] == role for d in needs.get(k, []))]
        best = max((tests[k]["score"] for k in matches), default=None)
        proposals.append(dict(role=role, uid=trial["uid"], gap=trial["gap"], proof=trial["proof"],
                              tests=tests, targets=[k for k in matches if tests[k]["score"] == best]))
    return proposals


def project(state, summary, events):
    facts = state.get("personnel", {})
    current = state.get("personnel_current", False)
    plans = facts.get("plans", {}) if current else {}
    allocation = facts.get("allocation", {}) if current and summary["finance"]["observations"] else {}
    reviews = state.get("learning", {}).get("reviews", {})
    seats = {p["seat"]: p for p in facts.get("seats", [])}
    histories, work, training = defaultdict(list), defaultdict(list), defaultdict(list)
    for p in seats.values():
        histories[p["uid"]].append(p)
    rows, critical, learned = [], set(), []
    for r in facts.get("work", []):
        m = reviews[r["ref"]]["metrics"]
        p = seats[r["seat"]]
        if r["serious"]:
            critical.add(p["uid"])
        if histories[p["uid"]][-1]["seat"] == r["seat"]:
            audited = current and r["seat"] in facts["status"]
        else:
            archived = facts["archive"].get(r["seat"], {})
            audited = r["run"] in archived.get("runs", [])
        valid = audited and all(r["context"].values())
        pts = points(r["checks"], m, r["attributable"]) if valid else None
        row = dict(r, metrics=m, points=pts, lesson=reviews[r["ref"]]["lesson"])
        work[p["uid"]].append(row)
        rows.append(row)
    for t in facts.get("training", []):
        training[seats[t["seat"]]["uid"]].append(t)
        if t["effective"]:
            learned.append(dict(t, lesson=reviews[t["ref"]]["lesson"]))
    exams = {e["seat"]: e for e in facts.get("exams", [])}
    needs = {k: p["needs"] for k, p in plans.items()}
    enabled = {s["slot"] for s in summary["slots"] if s["enabled"]}
    by_ref = {r["ref"]: r for r in rows}
    open_jobs = [j for j in summary["jobs"] if j["status"] != "完了"]
    people = []
    for uid, history in histories.items():
        p = history[-1]
        key = p["seat"]
        records = [r for r in work[uid] if r["seat"] == key]
        exam = exams.get(key, {})
        tests = {k: aptitude.assess(v) for k, v in exam.get("results", {}).items()}
        audit = facts["status"].get(key) if current else None
        stopped = set(state["stops"])
        relevant = {p["role"], "CHRO", "REVIEW", "COO", *OFFICE}
        if audit:
            relevant.add(seats[audit["auditor"]]["role"])
        blocked = not current or bool(stopped & {"ALL", *relevant, *(ROLES[r]["dept"] for r in relevant)})
        blocked = blocked or any(ROLES[r]["slot"] not in enabled for r in relevant)
        repeat = any(r["fault"] and r["attributable"] and r["metrics"].get("再発")
                     and any(t["date"] < r["date"] and by_ref[t["ref"]]["fault"] == r["fault"]
                             and seats[by_ref[t["ref"]]["seat"]]["uid"] == uid for t in training[uid])
                     for r in work[uid])
        assigned = {r["job"] for r in records}
        pending = [j["id"] for j in open_jobs if (j["id"] in assigned or j["owner"] == p["role"])
                   and j["gate"] != "確認用・実行許可なし"]
        if pending and audit:
            audit = dict(audit, handover=False)
        decision = hr_policy.decide(p, summary["as_of"], records, tests, needs, audit, blocked,
                                    uid in critical, repeat)
        eligible = bool(audit and audit["clear"] and not blocked and not decision["support"]
                        and decision["latest"]["score"] is not None)
        versions = []
        for prev in history:
            past = facts["archive"].get(prev["seat"]) if prev["seat"] != key else None
            prior = [r for r in work[uid] if r["seat"] == prev["seat"]]
            scores = hr_policy.periods(prev["since"], past["day"], prior) if past else []
            versions.append(dict(prev, archived=scores, previous_audit=past and past["proof"]))
        people.append(dict(p, pending=pending, history=versions, work=work[uid], training=training[uid], audit=audit,
                           eligible=eligible, tests=tests, exam_date=exam.get("date"), **decision))
    cards, other = divisions.project(summary, plans, allocation, people, rows)
    proposals = trial_options(state, facts, needs, enabled, events) if current else []
    return dict(current=current, trials=proposals, day=facts.get("day"), people=people, cards=cards, other=other,
                lessons=learned, rubric=rubrics.table(), policy=rubrics.VERSION, axes=rubrics.AXES, weights=hr.WEIGHTS,
                levels=hr_policy.LEVELS, tasks=aptitude.TASKS, types=aptitude.TYPES)
