"""Private HR-5 assessment, no execution or approval capabilities.

Inputs are operator attestations, not inferred identities. The private output is
never serialized into the web projection. HR-1 is the sole source of work scores.
"""
from collections import Counter, defaultdict
from datetime import date, timedelta
from fractions import Fraction
from statistics import mean

import aptitude
import divisions
import hr_policy
from continuity import fields
from hr_evidence import OFFICE, ROLES, INDEPENDENT, token, detail
from intake import require, digest

VERSION = "HR5-2"
WEIGHTS = {"実績": 50, "上司": 15, "同僚": 10, "他部署": 10, "逆評価": 5, "監査": 10}
MINIMUM = {"上司": 1, "同僚": 2, "他部署": 1, "部下": 3, "引継先": 1, "監査": 1}
ITEMS = {
    "上司": ("職務遂行能力", "成果物の品質", "指令遵守能力", "費用対効果", "失敗からの改善能力"),
    "同僚": ("部門間連携", "情報の正確性", "問題解決能力", "改善提案能力", "成果物の品質"),
    "他部署": ("成果物の品質", "情報の正確性", "問題解決能力", "部門間連携", "費用対効果"),
    "部下": ("指令の明確性", "意思決定の合理性", "業務配分の適切性", "部下の能力活用",
           "問題発生時の対応", "権限の適切な行使", "組織全体への貢献"),
    "引継先": ("目的", "手順", "残件", "再現", "再利用"),
    "監査": ("情報の正確性", "成果物の品質", "指令遵守能力", "法令・規則の遵守", "失敗からの改善能力"),
}
CHAIRS = ("人事", "受入", "経営戦略", "技術", "独立監査")
CORE_CHAIRS = set(CHAIRS) - {"技術"}
VOTES = ("賛成", "再試験", "反対", "判断保留")
SIGNALS = ("報復疑い", "強要疑い", "重大違反疑い", "安全申告", "監査不一致")
NEXT = dict(L1="L2", L2="L3", L3="L4", L4="L5")
RELATIONS = {"上司", "同僚", "他部署", "部下", "指導対象", "引継先", "監査"}


def exact(row, keys):
    fields(row, set(keys.split()))


def series(items, limit=500):
    require(type(items) is list and len(items) <= limit)
    return items


def flags(row, keys):
    require(all(type(row[k]) is bool for k in keys.split()))


def tenth(number):
    """Half up, once, on nonnegative exact rational inputs."""
    return (number * 10 + Fraction(1, 2)).__floor__() / 10


def scores(work, groups, manages):
    """Aggregate discrete ratings. No imputing or renormalization on omissions."""
    require(work is None or type(work) is int and 0 <= work <= 100)
    require(type(manages) is bool)
    allowed = set(MINIMUM) - ({"引継先"} if manages else {"部下"})
    require(groups.keys() <= allowed)
    values = {"実績": work}
    missing = [] if work is not None else ["実績"]
    for kind in list(WEIGHTS)[1:]:
        source = ("部下" if manages else "引継先") if kind == "逆評価" else kind
        votes = groups.get(source, [])
        complete = len(votes) >= MINIMUM[source]
        for answers in votes:
            require(type(answers) is list and len(answers) == len(ITEMS[source]))
            require(all(x is None or type(x) is int and 0 <= x <= 3 for x in answers))
            if None in answers:
                complete = False
        if not complete:
            values[kind] = None
            missing.append(source)
        else:
            values[kind] = mean(Fraction(100 * sum(row), 3 * len(row)) for row in votes)
    total = None if missing else tenth(sum(Fraction(WEIGHTS[k], 100)*v for k, v in values.items()))
    return dict(total=total, missing=missing,
                components={k: None if v is None else tenth(v) for k,v in values.items()})


def packet_basis(personnel):
    # Personnel includes the input checksum, work seals and the HR-1 policy.
    return digest([VERSION, ITEMS, WEIGHTS, personnel])


def seal_vote(case, ballot):
    """Bind the independently collected submission to a proposal and a round."""
    return digest([VERSION, {k:v for k,v in case.items() if k != "votes"},
                   {k:v for k,v in ballot.items() if k != "seal"}])


def reserved(facts, reviews):
    ids = set(facts["prior_proofs"]) | set(reviews)
    ids.update(r["proof"] for r in reviews.values())
    for key in ("work", "training", "exams", "status", "trials"):
        entries = facts.get(key, [])
        for r in entries.values() if isinstance(entries, dict) else entries:
            ids.update(r[k] for k in ("run", "proof", "output", "ref") if k in r)
    return ids


class Panel:
    """One immutable, complete snapshot per date. IDs share a single-use namespace."""
    def __init__(self, packet, facts, organization, reviews, stops, enabled, old):
        exact(packet, "version basis mode day identity cases committees alerts previous")
        require(packet["version"] == VERSION and packet["mode"] == facts["mode"]
                and packet["day"] == facts["day"] and organization["current"])
        require(packet["previous"] == old.get("fingerprint"))
        self.data = packet
        self.facts = facts
        self.org = organization
        self.people = {p["seat"]: p for p in organization["people"]}
        self.day = facts["day"]
        self.stops, self.enabled = set(stops), set(enabled)
        self.ident = packet["identity"]
        require(type(self.ident) is dict and self.ident.keys() <= self.people.keys())
        for k, value in self.ident.items():
            token(value)
        self.works = {w["ref"]:w for w in facts["work"]}
        self.blocked = reserved(facts, reviews)
        self.used = set(old.get("proofs", []))
        require(not self.used & self.blocked)
        self.alerts = defaultdict(set)
        self.subjects = {}
        # Submitted recommendation pairs are retained across packet dates, keyed by
        # the attested actor rather than seat/role. Never erase a reciprocal concern.
        self.nominations = {tuple(pair) for pair in old.get("nomination_pairs", [])}
        current_nominations = set()
        self.queue = []
        self.holds = set(old.get("holds", []))
        self.hold_actors = set(old.get("hold_actors", []))
        self.actors = dict(old.get("actors",{}))
        self.rounds = set(old.get("rounds",[]))
        for seat,actor in self.ident.items():
            uid = self.people[seat]["uid"]
            require(self.actors.setdefault(uid,actor)==actor)
        for a in series(packet["alerts"]):
            exact(a, "seat signal proof")
            self.claim(a["proof"])
            require(a["signal"] in SIGNALS)
            self.person(a["seat"])
            self.alerts[a["seat"]].add(a["signal"])
            self.holds.add(self.person(a["seat"])["uid"])
            self.hold_actors.add(self.ident[a["seat"]])
        for s,p in self.people.items():
            if p["uid"] in self.holds or self.ident.get(s) in self.hold_actors:
                self.holds.add(p["uid"])
                self.alerts[s].add("独立監査・保護案件の確認待ち")
        for c in series(packet["cases"]):
            exact(c, "case seat manager period ratings nominations scouts final conflict review")
            s = c["seat"]
            require(s not in self.subjects)
            self.person(s)
            self.subjects[s] = c
            self.claim(c["case"])
            for r in series(c["nominations"]):
                self.person(r["by"])
                pair = (self.ident[r["by"]],self.ident[s])
                if pair[0] != pair[1]:
                    current_nominations.add(pair)
        self.nominations.update(current_nominations)
        require(len(self.nominations) <= 20000)
        reciprocal = {actor for a,b in current_nominations if (b,a) in self.nominations for actor in (a,b)}
        self.hold_actors.update(reciprocal)
        self.holds.update(uid for uid,actor in self.actors.items() if actor in reciprocal)
        for seat,actor in self.ident.items():
            if actor in reciprocal:
                self.alerts[seat].add("相互推薦を再検査")

    def person(self, seat):
        require(seat in self.ident)
        return self.people[seat]

    def claim(self, key):
        token(key)
        require(key not in self.blocked and key not in self.used)
        self.used.add(key)
        return key

    def clear(self, p):
        role = ROLES[p["role"]]
        return (p["uid"] not in self.holds and not (self.stops & {"ALL", p["role"],role["dept"]})
                and role["slot"] in self.enabled and "停止審査" not in p["support"])

    def distinct(self, keys):
        return len({self.ident[k] for k in keys}) == len(keys)

    def witness(self, c, item, panel):
        subject, reviewer = self.person(c["seat"]), self.person(item["by"])
        linked = self.works[item["ref"]]
        require(linked["seat"] == c["seat"] and linked["run"] == item["run"]
                and linked["output"] == item["output"] and linked["job"] == item["job"]
                and reviewer["since"] <= linked["date"] and linked["date"] <= self.day)
        role = item["relation"]
        require(role in RELATIONS)
        if panel:
            require(c["period"][0] <= linked["date"] <= c["period"][1])
        same = reviewer["division"] == subject["division"]
        if reviewer["uid"] == subject["uid"]:
            return False
        if role == "上司":
            require(reviewer["role"] == ROLES[subject["role"]]["boss"])
        elif role == "部下":
            require(ROLES[reviewer["role"]]["boss"] == subject["role"])
        elif role == "他部署":
            require(not same and reviewer["division"] not in subject["joint"]
                    and subject["division"] not in reviewer["joint"]
                    and not set(reviewer["joint"]) & set(subject["joint"]))
        elif role == "同僚":
            require(same and reviewer["role"] != ROLES[subject["role"]]["boss"]
                    and ROLES[reviewer["role"]]["boss"] != subject["role"])
        elif role == "監査":
            require(reviewer["role"] in OFFICE and linked["auditor"] == reviewer["seat"])
        self.claim(item["proof"])
        flags(item, "verified conflict")
        return (item["verified"] and not item["conflict"] and self.clear(reviewer)
                and self.distinct([c["seat"],item["by"]]))

    def feedback(self, c, p, issues):
        groups = defaultdict(list)
        participants, origins, repeats, weak, answers = set(), set(), Counter(), Counter(), Counter()
        selected = series(c["ratings"])
        for r in selected:
            exact(r, "by relation ref run output job verified proof conflict origin answers instruction")
            kind, actor = r["relation"], self.ident[r["by"]]
            require(kind in MINIMUM)
            if kind in ("部下","引継先"):
                require((kind == "部下") == c["manager"])
            ok = self.witness(c,r,True)
            origin = token(r["origin"])
            if not ok or actor in participants or origin in origins or actor == self.ident[c["final"]]:
                issues.add("自己・重複・関係者照合")
                continue
            participants.add(actor)
            origins.add(origin)
            row = r["answers"]
            require(type(row) is list and len(row) == len(ITEMS[kind])
                    and all(x is None or type(x) is int and 0 <= x <= 3 for x in row))
            groups[kind].append(row)
            answers[(self.person(r["by"])["model"],digest(row))] += 1
            if None not in row and sum(row) <= 3:
                weak[digest(row)] += 1
            if r["instruction"] is not None:
                require(kind == "部下")
                repeats[token(r["instruction"])] += 1
        if any(n >= 2 for n in answers.values()):
            issues.add("同一モデルの同一回答・別経路で再検査")
        if any(n >= 2 for n in weak.values()):
            issues.add("低評価の集中・要再検査")
        if any(n >= 2 for n in repeats.values()):
            self.queue.append(dict(seat=p["seat"], owner="TRAIN", issue="指示と手戻りを照合・翌期再検査",
                                   due=(date.fromisoformat(c["period"][1])+timedelta(days=28)).isoformat()))
        result = scores(p["latest"]["score"],groups,c["manager"])
        if issues:
            result["total"] = None
        result["kind"] = "部下" if c["manager"] else "引継先"
        return result

    def promotion(self, c, p, issues):
        endorsements = []
        nominated_by = set()
        for item in c["nominations"]:
            exact(item, "by relation ref run output job verified proof conflict behavior effect target concern reuse")
            require(item["relation"] in {"上司","同僚","他部署"} and NEXT.get(p["level"])
                    and item["target"] == NEXT[p["level"]])
            for key in ("behavior","effect","concern"):
                detail(item[key])
            if not self.witness(c,item,False):
                issues.add("推薦の独立性を再検査")
                continue
            who, owner = self.ident[item["by"]], self.ident[p["seat"]]
            if who in {self.ident[c["final"]], self.ident.get((p["audit"] or {}).get("auditor")),
                        self.ident.get(self.works[item["ref"]]["auditor"])}:
                issues.add("推薦者と監査の兼務")
                continue
            if who in nominated_by:
                issues.add("同一推薦者の重複")
                continue
            nominated_by.add(who)
            if (owner,who) in self.nominations:
                issues.add("相互推薦を再検査")
            if item["relation"] == "他部署" and p["track"] == "専門":
                if not item["reuse"]:
                    issues.add("推薦元での再利用が未確認")
                    continue
                self.claim(item["reuse"])
            else:
                require(item["reuse"] is None)
            endorsements.append({k:item[k] for k in ("job","behavior","effect","target","concern")})
        return endorsements

    def scout(self, request, p, final):
        exact(request, "target task kind requester replacement cost skills capacity hours end priority release "
              "verify objection alternative conflict proof papers")
        for name in ("skills","priority","release","verify","objection","alternative"):
            detail(request[name])
        self.claim(request["proof"])
        target = request["target"]
        require(target in divisions.DIVISIONS and target != p["division"])
        require(request["kind"] in ("異動","兼務","期限付き検証"))
        require(type(request["hours"]) is int and request["hours"] > 0)
        require(date.fromisoformat(request["end"]).isoformat() == request["end"])
        require(request["cost"] is None or type(request["cost"]) is int and 0 <= request["cost"] <= 10**12)
        flags(request,"conflict capacity")
        owner = self.person(request["requester"])
        require(owner["division"] == target)
        match = [x for x in p["moves"] if x["target"] == target and x["task"] == request["task"]
                 and x["kind"] == request["kind"]]
        reasons = []
        if not match or len(match) != 1 or p["role"] in INDEPENDENT or p["division"] == "HQ":
            reasons.append("需要・同職務・適性・引継条件を確認")
        if (request["conflict"] or not request["capacity"] or request["end"] <= self.day
                or not self.clear(owner) or owner["role"] in INDEPENDENT):
            reasons.append("余力・期限・利害関係を確認")
        replacement = request["replacement"]
        if not replacement:
            reasons.append("後任未確認")
        else:
            other = self.person(replacement)
            if (other["division"] != p["division"] or other["role"] != p["role"] or not self.clear(other)
                    or not self.distinct([owner["seat"],replacement,p["seat"],final])):
                reasons.append("後任・担当者の独立性を確認")
        tests = [e for e in self.facts["exams"] if e["seat"] == p["seat"]][-2:]
        papers = series(request["papers"],2)
        pairs = []
        if len(tests) != 2 or len(papers) != 2:
            reasons.append("別問題で再確認")
        else:
            for exam, form in zip(tests,papers):
                exact(form,"proof paper conditions")
                require(form["proof"] == exam["proof"])
                token(form["paper"])
                token(form["conditions"])
                if p["division"] != "HQ":
                    a,b = [aptitude.assess(exam["results"][d]) for d in (p["division"],target)]
                    pairs.append([a["score"],b["score"]])
                    if not b["passed"] or b["score"] < 85 or b["score"]-a["score"] < 5:
                        reasons.append("適性差を再現できない")
            if papers[0]["paper"] == papers[1]["paper"] or papers[0]["conditions"] != papers[1]["conditions"]:
                reasons.append("同一問題または条件相違")
        effect = match[0] if len(match)==1 else {}
        terms = [effect.get("gain"), effect.get("saving"),request["cost"]]
        net = None if None in terms else terms[0]+terms[1]-terms[2]
        return dict(target=target, kind=request["kind"], tests=pairs, reasons=sorted(set(reasons)),
                    net=net, effect=effect, plan={k:request[k] for k in ("skills","hours","cost","priority",
                    "end","release","verify","objection","alternative","replacement")})

    def assess_case(self,c):
        p = self.person(c["seat"])
        flags(c,"manager conflict")
        require(type(c["review"]) is str and c["review"] in ("通常","反証あり","訂正審査"))
        last_block = p["blocks"][-1] if p["blocks"] else {}
        require(c["period"] == [last_block.get(k) for k in ("start","end")])
        if not p["blocks"]:
            require(not c["ratings"])
        if c["ratings"]:
            stamp = digest([self.ident[p["seat"]], c["period"]])
            require(stamp not in self.rounds)
            self.rounds.add(stamp)
        # No switching a thin group of direct reports to the recipient pool.
        if p["track"] == "管理" or any(ROLES[m["role"]]["boss"] == p["role"] for m in self.people.values()):
            require(c["manager"])
        issues = set(self.alerts[c["seat"]])
        final = self.person(c["final"])
        if (final["role"] not in OFFICE or not self.clear(final) or c["conflict"]
                or not self.distinct([c["seat"],c["final"]]) or c["review"] != "通常"):
            issues.add("独立監査・反証を確認")
        # Verify each contributing record, including observations with different reviewers.
        exams = [e for e in self.facts["exams"] if e["seat"] == p["seat"]]
        records = [x for x in p["work"] if x["seat"] == p["seat"]]
        if p["audit"]:
            records.append(p["audit"])
        records += exams[-2:] if c["scouts"] else exams[-1:] if p["level"] == "L1" else []
        for row in records:
            observers = [row["evaluator"], row["auditor"]]
            if (not all(k in self.ident and self.clear(self.person(k)) for k in observers)
                    or not self.distinct([p["seat"], c["final"], *observers])):
                issues.add("根拠確認者と最終監査の独立性")
                break
        if p["support"] or not p["audit"] or not p["audit"]["clear"] or not self.clear(p):
            issues.add("既存の停止・監査・教育条件を確認")
        feedback = self.feedback(c,p,issues)
        if feedback["missing"] and "部下" in feedback["missing"]:
            self.queue.append(dict(seat=p["seat"],owner="REVIEW",issue="観測期間を延長・別期間で再検査"))
        endorsements = self.promotion(c,p,issues)
        if issues:
            feedback["total"] = None
        targets = set()
        options = []
        for req in series(c["scouts"],36):
            move = self.scout(req,p,c["final"])
            key = (move["target"],move["kind"],req["task"])
            require(key not in targets)
            targets.add(key)
            move["candidate"] = not issues and not move["reasons"]
            options.append(move)
        if issues:
            self.queue.append(dict(seat=p["seat"],owner="AUDIT",issue=sorted(issues)))
        if len([x for x in options if x["candidate"]]) > 1:
            self.queue.append(dict(seat=p["seat"], owner="COO",issue="複数受入先の純効果・代替策・品質を比較"))
        window = p["blocks"][-hr_policy.PROMOTION.get(p["level"], (1,))[-1]:]
        rows = [x for x in p["work"] if window and x["seat"] == p["seat"]
                and window[0]["start"] <= x["date"] <= window[-1]["end"]]
        basis = dict(count=len(rows), periods=len(window), score=hr_policy.score(rows)["score"])
        return dict(basis=basis,case=c["case"],subject=p["seat"],uid=p["uid"],role=p["role"],level=p["level"],
                    division=p["division"],period=c["period"],work=p["latest"],review=feedback,
                    endorsements=endorsements, promotion=None if issues else p["promotion"],
                    eligibility=p["gate"],issues=sorted(issues),scouts=options,
                    next="独立再検査" if issues else "CHRO審査・COO調整・独立監査・CEO決裁")

    def committee(self,c):
        exact(c, "case role run hash trial target author sponsors final alternatives need duplicate unresolved "
              "conflict votes proof cost onboarding technical_required")
        self.claim(c["case"])
        self.claim(c["proof"])
        flags(c,"need duplicate unresolved conflict technical_required")
        require(c["target"] in divisions.DIVISIONS)
        require(c["cost"] is None or type(c["cost"]) is int and 0 <= c["cost"] <= 10**12)
        exact(c["onboarding"],"scope mentor first pass_rule exit_rule")
        for text in c["onboarding"].values():
            detail(text)
        role = c["role"]
        trial = self.facts["trials"][role]
        require(c["run"] == self.facts["proposals"][role] and trial["hash"] == c["hash"]
                and trial["proof"] == c["trial"])
        request = next(x for x in self.org["trials"] if x["role"] == role)
        exclusions = [c["author"],*series(c["sponsors"]),c["final"]]
        final = self.person(c["final"])
        flags(c["alternatives"],"transfer joint education improve")
        exact(c["alternatives"],"transfer joint education improve")
        reasons, votes, voters = [], {}, set()
        if (c["unresolved"] or c["conflict"] or not trial["clear"] or final["role"] not in OFFICE
                or not self.clear(final) or not self.distinct(exclusions) or trial["uid"] in self.ident.values()):
            reasons.append("重大指摘・利害関係・最終監査を確認")
        for seat in exclusions:
            self.person(seat)
        if (not self.distinct([c["final"],trial["auditor"],trial["evaluator"]])
                or not all(self.clear(self.person(s)) for s in (trial["auditor"],trial["evaluator"]))
                or any(not self.clear(self.person(s)) for s in exclusions)):
            reasons.append("最終監査の分離")
        if {self.ident[k] for k in exclusions[:-1]} & {self.ident[trial["auditor"]],self.ident[trial["evaluator"]]}:
            reasons.append("審査の利害関係")
        for v in series(c["votes"],5):
            exact(v,"chair by proof reason choice sealed conflict critical seal")
            flags(v,"sealed conflict critical")
            self.claim(v["proof"])
            require(seal_vote(c,v) == v["seal"] and v["choice"] in VOTES)
            chair = v["chair"]
            require(chair in CHAIRS and chair not in votes)
            voter = self.person(v["by"])
            vr = voter["role"]
            suitable = {
                "人事":vr in ("CHRO","REVIEW","TRAIN"),
                "受入":voter["division"]==c["target"],
                "経営戦略":vr in ("CSO","PLAN","RESEARCH"),
                "技術":vr in ("QA","CTO","DATA","DEV","ENGINEER"),
                "独立監査":vr in OFFICE,
            }
            if (not suitable[chair] or not self.clear(voter) or not v["sealed"] or v["conflict"]
                    or v["critical"] or self.ident[v["by"]] in voters
                    or self.ident[v["by"]] in {self.ident[k] for k in
                                               [*exclusions,trial["auditor"],trial["evaluator"]]}):
                reasons.append("委員の独立性・適格性・重大指摘")
            voters.add(self.ident[v["by"]])
            if v["reason"] is None:
                reasons.append("投票根拠不足")
            else:
                detail(v["reason"])
            votes[chair]=v
        required = set(CHAIRS) if c["technical_required"] else CORE_CHAIRS
        if not required <= votes.keys():
            reasons.append("必須委員の欠席")
        if c["cost"] is None:
            reasons.append("維持管理費用未確認")
        if any(v["choice"]=="判断保留" for v in votes.values()):
            reasons.append("委員判断保留")
        if not all(c["alternatives"].values()):
            reasons.append("代替策の検討未完了")
        yes = {k for k,v in votes.items() if v["choice"]=="賛成"}
        target = c["target"]
        if reasons:
            decision = "保留"
        elif c["duplicate"] or not c["need"]:
            decision = "見送り"
        elif not request["tests"][target]["passed"] or any(v["choice"]=="再試験" for v in votes.values()):
            decision = "再試験"
        elif target not in request["targets"] or len(yes)<4 or not {"受入","独立監査"}<=yes:
            decision = "保留"
            reasons.append("得票・必須賛成・現行需要・期限を確認")
        else:
            decision = "採用候補・承認待ち"
        return dict(case=c["case"],uid=trial["uid"],role=role,target=target,run=c["run"],
                    hash=c["hash"],yes=len(yes),attendees=len(votes),decision=decision,issues=sorted(set(reasons)),
                    dissent=[v["reason"] for v in votes.values() if v["choice"]!="賛成"],
                    cost=c["cost"],gap=trial["gap"],exam=request["tests"][target],onboarding=c["onboarding"])

    def assess(self):
        reports = [self.assess_case(c) for c in self.subjects.values()]
        panels = series(self.data["committees"],2)
        require(len({c["run"] for c in panels})==len(panels))
        hires = [self.committee(c) for c in panels]
        for s,signals in self.alerts.items():
            if s not in self.subjects:
                self.queue.append(dict(seat=s,owner="AUDIT",issue=sorted(signals)))
        return dict(version=VERSION,day=self.day,mode=self.data["mode"],cases=reports,
                    committees=hires,queue=self.queue)


def attach(state, data, organization):
    """Called once inside the original transaction; raw votes never enter the ledger."""
    packet = data.get("five")
    if "five" not in data:
        if "five" in state:
            state["five"]["current"] = False
        return
    require("personnel" in data and type(packet) is dict and packet["basis"]==packet_basis(data["personnel"]))
    prior = state.get("five",{})
    fingerprint = digest(packet)
    if prior and fingerprint == prior["fingerprint"]:
        require(packet["day"]==data["as_of"] and prior["proposals"]==state["personnel"]["proposals"])
        prior["current"]=True
        return
    require(not prior or data["as_of"] > prior["day"])
    enabled = [s["slot"] for s in data["slots"] if s["enabled"]]
    panel = Panel(packet,state["personnel"],organization,state.get("learning",{}).get("reviews",{}),
                  state["stops"],enabled,prior)
    report = panel.assess()
    # Missing supplementary evidence never clears an unresolved case. A fresh,
    # independently reviewed case is required. Safety holds cannot be cleared here.
    pending = set(prior.get("pending", []))
    for case in report["cases"]:
        if case["issues"]:
            pending.add(case["uid"])
        else:
            pending.discard(case["uid"])
    state["five"]=dict(report=report,pending=sorted(pending),proofs=sorted(panel.used),fingerprint=fingerprint,
                       holds=sorted(panel.holds),hold_actors=sorted(panel.hold_actors),
                       actors=panel.actors,rounds=sorted(panel.rounds),
                       nomination_pairs=[list(pair) for pair in sorted(panel.nominations)],
                       day=data["as_of"],proposals=state["personnel"]["proposals"],current=True)


def project(state, org):
    """Only permitted workflow fields for the single-account UI. No totals, ballots or feedback."""
    stored = state.get("five")
    if not stored:
        return
    protected = set(stored["holds"]) | set(stored.get("pending", []))
    for p in org["people"]:
        if p["uid"] in protected:
            p.update(promotion=None,moves=[],gate="要再確認・候補保留",eligible=False)
    for box in org["cards"]:
        box["leaders"] = [u for u in box["leaders"] if u not in protected]
    if not stored["current"] or not org["current"] or stored["report"]["version"] != VERSION:
        for t in org["trials"]:
            t["targets"]=[]
        for p in org["people"]:
            if p["moves"]:
                p.update(moves=[],gate="追加資料の再照合待ち")
        return
    report = stored["report"]
    cards, decisions = [], []
    review = {c["subject"]:c for c in report["cases"]}
    # Deliberately do not expose rating availability, identities or advice derived from a small group.
    for p in org["people"]:
        case = review.get(p["seat"])
        if case is None:
            if p["moves"]:
                p.update(moves=[],gate="スカウトの再照合待ち")
            continue
        ok = not state["stops"] and not case["issues"]
        if not ok:
            p.update(promotion=None,moves=[],gate="要再確認・候補保留",eligible=False)
            for box in org["cards"]:
                box["leaders"] = [u for u in box["leaders"] if u != p["uid"]]
        options = []
        for m in case["scouts"]:
            if ok and m["candidate"]:
                options.append((m["target"],m["kind"],m["effect"]["task"]))
        p["moves"] = [m for m in p["moves"] if (m["target"],m["kind"],m["task"]) in options]
        cards.append(dict(uid=p["uid"],role=p["role"],division=p["division"],work=p["latest"]["score"],
                          promotion=p["promotion"],moves=[m["target"] for m in p["moves"]],
                          recommended=bool(case["endorsements"]),hold=not ok))
    for t in org["trials"]:
        c=next((c for c in report["committees"] if c["role"]==t["role"]),None)
        if not c or state["stops"] or c["target"] not in t["targets"] or c["decision"]!="採用候補・承認待ち":
            t["targets"]=[]
        decision = (c["decision"] if c and not state["stops"] else "保留")
        if not t["targets"] and decision=="採用候補・承認待ち":
            decision="保留"
        if t["targets"]:
            t["targets"]=[c["target"]]
        decisions.append(dict(role=t["role"],decision=decision,targets=t["targets"]))
    org["five"]=dict(version=VERSION,day=stored["day"],weights=WEIGHTS,cards=cards,committees=decisions,
                     privacy="個票・逆評価・総合点は非表示。詳細は非公開資料で確認")
