"""Policy-constrained, manual shadow operation. No production adapters."""
from datetime import date, datetime

import check
import continuity
import finance
import hr
import hr_evidence
import review5
from copy import deepcopy
import investment
from intake import JST, canonical, compare, digest, now, require, safe

ROUTES = {
    "T06": "SEO", "T07": "DATA", "T08": "DATA", "T11": "ENGINEER", "T20": "LEGAL",
    "T29": "QA", "T36": "EDITOR", "T38": "BOOK", "T41": "COST", "T43": "CTO",
    "T44": "CTO", "T45": "DEV", "T48": "PLAN", "T49": "QUANT", "T50": "RESEARCH",
    "T51": "DATA",
}
# A blocked dependency prevents a simulated execution, never erases its work order.
NEEDS = {"T08": ["T07"], "T49": ["T11"]}
LIMIT = 24
VERSION = "1.0"


def owner(job):
    key = job["id"]
    if key.startswith("AI-"):
        return "LEADER"
    if key.startswith("UBI-"):
        return "EDITOR"
    return ROUTES.get(key, "COO")


def stopped(state, *ids):
    flags = set(state["stops"])
    return "ALL" in flags or any(p["id"] in ids and (p["id"] in flags or p["dept"] in flags)
                                 for p in state["roles"])


def amounts(period):
    p = period["profit"]
    return "利益は未確認" if p is None else f"利益 {p:,}円"


def assignment(data, state, log, results):
    open_ids = {j["id"] for j in data["jobs"] if j["status"] != "完了"}
    people = {p["id"]: p for p in state["roles"]}
    slots = {r["slot"]: r for r in data["slots"]}
    queue = []
    for job in data["jobs"]:
        key = job["id"]
        who = owner(job)
        slot = people[who]["slot"]
        overdue = job["due"] not in ("指定なし", "未確認") and job["due"] < data["as_of"]
        blocking = [k for k in NEEDS.get(key, []) if k in open_ids]
        draft = dict(job, owner=who, slot=slot, dependencies=blocking, overdue=overdue,
                     criterion=people[who]["goal"], evidence=data["version"],
                     stage="台帳照合のみ" if key in open_ids else "台帳上の完了・再実行なし")
        if key in open_ids:
            if stopped(state, who) or not slots[slot]["enabled"]:
                draft["stage"] = "停止中・再計画待ち"
            elif blocking:
                draft["stage"] = "先行業務の確認待ち " + "・".join(blocking)
            else:
                draft["stage"] = "割当済み・未実行"
            log("COO", "割当", key, who, f"{job['priority']}／{draft['stage']}／{draft['criterion']}")
            if overdue:
                results["alerts"].append(key + " 期限超過。残件と期限を再設定")
        queue.append(draft)
    return sorted(queue, key=lambda j: (j["status"] == "完了", j["priority"], not j["overdue"],
                                        j["id"] != "T38", j["id"] != "T36", j["id"]))


def execute(data, state, log):
    """Explicitly selected read-only activities. No calls chosen by input text."""
    staff = state["roles"]
    check.verify_staff(staff)
    require(not stopped(state, "COO", "AUDIT", "CONTROL", "CHECK"))
    slots = {s["slot"]: s for s in data["slots"]}
    alerts = []
    summary = dict(mode=data["mode"], as_of=data["as_of"], slots=data["slots"], alerts=alerts,
                   todo=dict(total=len(data["tasks"]), done=sum(r["done"] for r in data["tasks"].values())))
    log("COO", "正本確認", "TODO", "照合", data["doc"])
    require(slots[1]["enabled"] and slots[3]["enabled"])
    queue = assignment(data, state, log, summary)
    summary["jobs"] = queue
    for s in data["slots"]:
        if not s["enabled"] or s["status"] in ("failed", "unknown") or s["schedule"] == "時刻要確認":
            alerts.append(f"枠{s['slot']} 設定・履歴を確認")
    log("CONTROL", "監査", "実行枠", "確認", f"有効 {sum(s['enabled'] for s in slots.values())}／5。実行成功と業務完了は別判定")
    if "history" in data:
        history = summary["history"] = data["history"]
        for c in history["counts"]:
            if c["unknown"] or c["failed"]:
                alerts.append(f"枠{c['slot']} 予約履歴の未確認 {c['unknown']}件・失敗 {c['failed']}件・早発 {c['early']}件")
        expected = sum(c["expected"] for c in history["counts"])
        missing = sum(c["missing"] for c in history["counts"])
        failed = sum(c["failed"] for c in history["counts"])
        unknown = sum(c["unknown"] for c in history["counts"])
        log("CONTROL", "監査", "予約履歴", "要確認" if unknown or failed else "照合",
            f"予約 {expected}件・記録 {expected-missing}件・未確認 {unknown}件・失敗 {failed}件／" + history["evidence"])
    active = {j["id"] for j in queue if j["stage"] == "割当済み・未実行"}
    books_id = "T38" if "T38" in active else "財務月次"
    search_id = "T06" if "T06" in active else "集客週次"
    outputs = {}
    # Never run stopped roles or replace unknown amounts with zeroes.
    accounting = slots[2]["enabled"] and not stopped(state, "CFO", "BOOK", "COST")
    rows = data["revenue"] if accounting else []
    for row in rows:
        safe(row["id"], 80)
    book = finance.report(rows, data["as_of"])
    if accounting:
        basis = sorted((r["source"], r["kind"], r.get("scope", "all"), r["start"],
                        r["end"], r["amount"]) for r in book["observations"])
        log("BOOK", "実行", books_id, "照合" if basis else "資料不足",
            f"証拠 {len(basis)}件／" + digest(basis))
        log("CFO", "集計", books_id, "確認", amounts(book["month"]))
        check.verify_finance(rows, data["as_of"], book)
        log("CHECK", "監査", books_id, "一致", "別実装で明細・期間・目標比を検算 " + digest(book))
        outputs["T38"] = f"財務照合・独立検算一致。{amounts(book['month'])}。検索と成果の対応は未確認"
    else:
        alerts.append("財務処理停止中。金額は保留")
    summary["finance"] = book
    if book["month"]["missing"]:
        alerts.append("月次未確定。確定額・経費を媒体別に確認")
    if slots[2]["enabled"] and not stopped(state, "SEO"):
        outputs["T06"] = compare(data["traffic"], data["as_of"])
        log("SEO", "集客照合", search_id, "確認", outputs["T06"])
    if slots[2]["enabled"] and not stopped(state, "EDITOR"):
        for j in queue:
            if j["id"] == "T36" and j["status"] != "完了":
                outputs["T36"] = "公開記録とSNSを別管理。投稿・広告変更なし"
                log("EDITOR", "工程確認", "T36", "確認", outputs["T36"])
    if slots[4]["enabled"] and not stopped(state, "LEADER", "AUDITOR", "ENGINEER", "RISK"):
        if data["investment"]:
            result = investment.validate(data["investment"])
            require(datetime.fromisoformat(data["investment"]["asOf"]).astimezone(JST).date().isoformat() <= data["as_of"])
            log("ENGINEER", "投資検証", "投資分析", "照合", result)
            outputs["AI"] = result
            alerts.append(result)
        else:
            alerts.append("投資検証用資料なし。仮想運用・売買は停止")
    for j in queue:
        k = "AI" if j["id"].startswith("AI-") else j["id"]
        if k in outputs and j["stage"] == "割当済み・未実行":
            j.update(stage="部分照合・元の状態を維持", evidence=outputs[k])
    top = [j["id"] + " " + j["next"] for j in queue if j["status"] != "完了"][:3]
    if slots[5]["enabled"] and not stopped(state, "CSO"):
        log("CSO", "週次資料", "優先業務", "集約", f"優先 {len(top)}件／予測利益は未算定")
    summary["meetings"] = {
        "day": [amounts(book["day"]), *top],
        "week": [amounts(book["week"]), outputs.get("T06", "集客未確認"),
                 f"正本の未完了 {summary['todo']['total']-summary['todo']['done']}件。競合と採算は別途確認"],
        "month": [amounts(book["month"]), "目標は月50万円以上を3か月連続",
                  "次月は収益の欠損と費用を照合。改善効果と要員判断は実績確認後"],
    }
    log("AUDIT", "監査", "組織", "一致", f"職務 {len(staff)}件・本番権限なし／" + digest(staff))
    return summary


def run(ledger, data, revision=None):
    """Atomic snapshots. Bad inputs never replace the last known good report."""
    # Duplicate serializations and line order must not generate new work or marks.
    require(data["mode"] in ("模擬","実資料") and (data["mode"]!="実資料" or ledger.authority is not None))
    normalized = sorted(set(map(canonical, data["revenue"])))
    key = digest([VERSION, dict(data, revenue=normalized)])
    with ledger.change(revision,operation="run") as (state, history, log):
        if not state:
            state.update(roles=hr.roster(), stops=[], candidates=[], marks=[], attempts={})
        require(not stopped(state, "COO", "AUDIT", "CHECK", "CONTROL"))
        if "continuity" in data:
            notes, memory = continuity.prepare(data, state)
            key = digest([VERSION, dict(data, revenue=normalized, continuity=memory)])
        if "personnel" in data:
            learning = memory if "continuity" in data else state.get("learning", {})
            personnel = hr_evidence.prepare(data, state, learning.get("reviews", {}), history)
        prior = state.get("report")
        if prior:
            require(data["mode"] == prior["mode"] and data["as_of"] >= prior["as_of"])
            require({j["id"] for j in prior["jobs"]} <= {j["id"] for j in data["jobs"]})
            require(set(state["live_ids"]) <= set(data["tasks"]))
        if "history" in data and "last_observed" in state:
            require(datetime.fromisoformat(data["history"]["observed_at"]) >=
                    datetime.fromisoformat(state["last_observed"]))
            if data["history"]["observed_at"] == state["last_observed"]:
                require(digest(data["history"]) == state["last_observed_digest"])
        token = digest([key, state["stops"], state["roles"]])
        if token == state.get("successful"):
            return False
        require(state["attempts"].get(token, 0) < 2)
        require(sum(e["action"] == "受付" and e["time"][:10] == now()[:10]
                    for e in history) < LIMIT)
        state["attempts"][token] = state["attempts"].get(token, 0) + 1
        log("COO", "受付", data["version"], "開始", ("HR5:" if "five" in data else "") + key)
        try:
            summary = execute(data, state, log)
        except (ValueError, KeyError, TypeError, IndexError, OverflowError, AttributeError) as exc:
            state["stops"] = sorted(set(state["stops"]) | {"ALL"})
            log("CONTROL", "監査", "ALL", "失敗", f"隔離／{type(exc).__name__}。入力と監査差を修正後、CEOが再開")
            return False
        if "continuity" in data:
            for job in summary["jobs"]:
                if job["id"] in notes:
                    job["handover"] = notes[job["id"]]
            state["learning"] = memory
            log("COO", "引継照合", data["version"], "記録",
                f"補足 {len(notes)}件・検証記録累計 {len(memory['reviews'])}件／" + memory["signature"])
        if "personnel" in data:
            state["personnel"] = personnel
            log("CHRO", "人事資料照合", data["version"], "参照のみ", digest(personnel))
        if "personnel" in state:
            state["personnel_current"] = "personnel" in data
        state["attempts"].pop(token, None)
        if "history" in data:
            state["last_observed"] = data["history"]["observed_at"]
            state["last_observed_digest"] = digest(data["history"])
        state.update(report=summary, updated=now(), successful=token, live_ids=list(data["tasks"]))
        if "five" in data or "five" in state:
            preview = deepcopy(summary)
            continuity.project(state, preview)
            organization = hr_evidence.project(state, preview, history)
            review5.attach(state, data, organization)
        log("COO", "報告", data["version"], "照合済", digest(summary))
        return True


def propose(ledger, gap):
    with ledger.change(operation="propose") as (s, history, log):
        require(s.get("report") and not stopped(s, "CHRO", "TRAIN", "AUDIT", "EDITOR"))
        require(sum(c["status"] != "差し戻し" for c in s["candidates"]) < 2)
        require(sum(e["action"] == "課題分析・設計" and e["time"][:10] == now()[:10]
                    for e in history) < 4)
        prior = s["roles"] + [c["role"] for c in s["candidates"] if c["status"] == "承認待ち"]
        role = hr.design(gap, prior)
        rid = role["id"]
        s["candidates"] = [c for c in s["candidates"] if c["role"]["id"] != rid]
        log("CHRO", "課題分析・設計", rid, "検証中", role["duty"])
        hr.validate_candidate(role, prior)
        sim = role["simulation"]
        log("TRAIN", "模擬業務", rid, "合格", f"{sim['before']}→{sim['after']}／{sim['total']}　{sim['cause']}")
        check.verify_staff(prior, role)
        log("AUDIT", "監査", rid, "承認待ち", digest(role))
        s["candidates"].append({"role": role, "status": "承認待ち", "hash": digest(role),
                                "expires": date.fromisoformat(now()[:10]).toordinal()+7})


def committee_ready(state, events, organization=None):
    """Return CEO-reviewable test allocations, never an approval or execution.
    Legacy isolated mock ledgers may still demonstrate the pre-HR5 lifecycle.
    Actual records or a ledger that has enrolled in HR5 require committee clearance.
    """
    report = state.get("report", {})
    if state["stops"] or state.get("recovery",{}).get("pending") or report.get("mode") not in ("模擬", "実資料"):
        return set()
    pending = {c["role"]["id"] for c in state["candidates"] if c["status"] == "承認待ち"
               and c["expires"] >= date.fromisoformat(now()[:10]).toordinal()}
    if report["mode"] == "模擬" and "five" not in state:
        return pending
    if report["mode"] == "実資料" and report["as_of"] != now()[:10]:
        return set()
    if organization is None:
        summary = deepcopy(report)
        continuity.project(state, summary)
        organization = hr_evidence.project(state, summary, events)
        review5.project(state, organization)
    panel = organization.get("five", {})
    if panel.get("version") != review5.VERSION:
        return set()
    return pending & {row["role"] for row in panel["committees"]
                      if row["decision"] == "採用候補・承認待ち" and row["targets"]}


def recovery_ready(state):
    """A date change alone or a replay of old evidence cannot clear recovery."""
    r = state.get("recovery",{})
    report = state.get("report",{})
    if not r.get("pending") or state["stops"] or report.get("as_of","")<=r["day"]:
        return False
    if r["personnel"] and not state.get("personnel_current"):
        return False
    if r["five"] and (not state.get("five",{}).get("current") or state["five"]["day"]<=r["day"]
                      or state["five"]["fingerprint"]==r["five"] or not state["five"]["report"]["cases"]):
        return False
    # A separately verified, genuinely later work review must be present.
    rows = state.get("learning",{}).get("reviews",{})
    fresh = {k for k,v in rows.items() if k not in r["reviews"] and v["date"]>r["day"] and v["verified"] is True}
    facts = state.get("personnel",{})
    # Every currently attested employee must have a later independently reviewed
    # observation linked to that employee (not an unrelated review).
    linked = {w["seat"] for w in facts.get("work",[]) if w["ref"] in fresh}
    subjects = set(facts.get("status",{})) if r["personnel"] else set()
    return bool(fresh) and subjects <= linked


def control(ledger, command, permit=None):
    require(set(command) == {"action", "target", "reason", "revision"})
    action, target = command["action"], command["target"]
    reason = safe(command["reason"], 80)
    require(type(command["revision"]) is int)
    with ledger.change(command["revision"],command=command,permit=permit) as (s, events, log):
        # read() already checked the independent current marker under SQLite lock.
        # Extract the same current tag for signed decision verification.
        _, _, n, tag = ledger.read()
        signed = ledger.permit(command,permit,n,tag,audit=action=="recovery-release")
        if signed:
            log("CEO", "署名照合", target, "一致", signed)
        if action == "recovery-release":
            require(target=="ALL" and recovery_ready(s))
            # In protected mode this additionally requires an independent audit signature.
            s["recovery"]["pending"]=False
            log("CEO","復旧再審査","ALL","照合済",reason)
        elif action in ("stop", "resume"):
            require(target in {"ALL", *[p[k] for p in s["roles"] for k in ("id", "dept")]})
            require((action == "resume") == (target in s["stops"]))
            if action == "stop":
                s["stops"].append(target)
            else:
                s["stops"].remove(target)
            log("CEO", "停止" if action == "stop" else "再開", target, "記録", reason)
        else:
            require(action in ("accept", "reject") and not stopped(s, "CHRO", "AUDIT", "EDITOR"))
            match = [c for c in s["candidates"] if c["role"]["id"] == target]
            require(len(match) == 1 and match[0]["status"] == "承認待ち")
            c = match[0]
            if action == "accept":
                require(target in committee_ready(s, events))
                require(c["expires"] >= date.fromisoformat(now()[:10]).toordinal())
                require(digest(c["role"]) == c["hash"])
                hr.validate_candidate(c["role"], s["roles"])
                check.verify_staff(s["roles"], c["role"])
                s["roles"].append(c["role"])
                c["status"] = "検証中"
            else:
                c["status"] = "差し戻し"
            log("CEO", "検証配属", target, c["status"], reason + "／" + c["hash"])


def apply_assessment(s,events,who,run_id,points,serious=False):
    """Pure shared assessment transition for office and the journal gate."""
    require(s["report"]["mode"] == "実資料" and not stopped(s, "REVIEW", "AUDIT")
            and not s.get("recovery",{}).get("pending") and type(serious) is bool)
    cohort = [e for e in events if e["run"] == run_id]
    require(any(e["actor"] == who and e["action"] in ("実行", "集計") and e["target"] == "T38"
                for e in cohort) and any(e["actor"] == "CHECK" and e["result"] == "一致" for e in cohort)
            and any(e["action"] == "報告" for e in cohort))
    require(any(e["action"] == "実行" and e["result"] == "照合" for e in cohort))
    evidence = next(e["detail"].split("／")[-1] for e in cohort if e["action"] == "実行")
    require(not any(r["employee"] == who and r["evidence"] == evidence for r in s["marks"]))
    require(type(points) is list and len(points) == 6 and all(type(p) is int and 0 <= p <= w for p, w in zip(points, hr.WEIGHTS)))
    s["marks"].append(dict(employee=who, run=run_id, evidence=evidence, verified_by="CHECK",
                           points=points, serious=serious, mode="actual"))
    grade = hr.evaluate(who, [m for m in s["marks"] if m["employee"] == who], "CEO")
    if grade["stop"] and who not in s["stops"]:
        s["stops"].append(who)
    return grade


def assessment(ledger, who, run_id, points, serious=False, permit=None):
    """Signed local CEO attestation, referencing independently checked evidence."""
    _,_,n,tag=ledger.read()
    command=dict(action="assess",target=who,run=run_id,points=points,serious=serious,revision=n)
    with ledger.change(n,command=command,permit=permit) as (s,events,log):
        signed=ledger.permit(command,permit,n,tag)
        if signed:
            log("CEO","署名照合",who,"一致",signed)
        grade=apply_assessment(s,events,who,run_id,points,serious)
        log("CEO","評価",who,grade["grade"],grade["reason"]+"／"+run_id)


def view(ledger):
    s, events, revision, _ = ledger.read()
    if not s.get("report"):
        require(s.get("roles"))
        s["report"] = dict(mode="取込隔離", as_of=now()[:10], jobs=[], slots=[],
                           alerts=["初回取込を隔離。原因を確認し、入力を修正してから再開"],
                           meetings={k: ["未実施"] for k in ("day", "week", "month")},
                           todo={"total": None, "done": None}, finance=finance.report([], now()[:10]))
        s["updated"] = events[-1]["time"]
    check.verify_staff(s["roles"])
    staff = []
    for role in s["roles"]:
        rid = role["id"]
        result = hr.evaluate(rid, [m for m in s["marks"] if m["employee"] == rid], "CEO")
        if result["stop"] and not stopped(s, rid):
            result["reason"] = "重大違反歴あり。再開後の評価は保留"
        staff.append(dict(role, **hr.contract(role), score=result["score"], grade=result["grade"], reason=result["reason"], runs=len({
            e["run"] for e in events if e["actor"] == rid}), cost=0,
            failures=sum(e["actor"] == rid and e["result"] == "失敗" for e in events),
            status="停止中" if stopped(s, rid) else role["status"]))
    candidates = [dict(id=c["role"]["id"], name=c["role"]["name"], duty=c["role"]["duty"],
                       version=c["role"]["version"], training=c["role"]["simulation"], status=c["status"])
                  for c in s["candidates"]]
    summary = s["report"]
    summary["continuity"] = continuity.project(s, summary)
    summary["organization"] = hr_evidence.project(s, summary, events)
    review5.project(s, summary["organization"])
    if s.get("recovery",{}).get("pending"):
        org = summary["organization"]
        for person in org["people"]:
            person.update(promotion=None,moves=[],eligible=False,gate="復旧再照合待ち")
        for box in org["cards"]:
            box["leaders"]=[]
        for trial in org["trials"]:
            trial["targets"]=[]
        for card in org.get("five",{}).get("cards",[]):
            card.update(promotion=None,moves=[],hold=True,recommended=False)
        for board in org.get("five",{}).get("committees",[]):
            board.update(targets=[],decision="保留")
        summary["alerts"].insert(0,"復元後の候補は保留。新資料・独立照合・代表者確認が必要")
    ready = committee_ready(s, events, summary["organization"])
    for c in candidates:
        c["accept_ready"] = c["id"] in ready
    if s["stops"]:
        summary["alerts"].insert(0, "停止中 " + "・".join(s["stops"]) + "。表示は直近の照合結果")
    if summary["as_of"] < now()[:10]:
        summary["alerts"].insert(0, "過去の資料です。最新状況は未確認")
    # A digest of one small set of ballots can itself disclose a vote by comparison.
    for event in events:
        if event["action"] == "受付" and ("five" in s or event["detail"].startswith("HR5:")):
            event["detail"] = "受付記録・非公開"
    return dict(summary, staff=staff, stops=s["stops"], events=events[::-1],
                revision=revision, updated=s["updated"], candidates=candidates,
                protected=ledger.authority is not None, recovery_pending=bool(s.get("recovery",{}).get("pending")),
                recovery_ready=recovery_ready(s))
