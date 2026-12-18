"""CEO-only decision sheets for offline inspection. Never import from the server."""
from datetime import date
from intake import require
from divisions import DIVISIONS
import office
from review5 import NEXT, WEIGHTS


def unit(code):
    return DIVISIONS[code][0] if code in DIVISIONS else code


def amount(n):
    return "未確認" if n is None else f"{n:,}円"


def join(words, fallback="該当なし"):
    return " ／ ".join(str(w) for w in words if w) or fallback


def point(n):
    return "保留" if n is None else f"{n:.1f}点"


def sheets(ledger):
    """One self-contained mapping per decision. Never writes or calls control()."""
    state, _, revision, _ = ledger.read()
    stored = state.get("five")
    if not stored or not stored["current"]:
        return []
    view = office.view(ledger)
    require(view["revision"] == revision)
    org = view["organization"]
    if "five" not in org:
        return []
    report = stored["report"]
    people = {p["seat"]:p for p in org["people"]}
    boards = {t["role"]:t for t in org["five"]["committees"]}
    result = []

    def issue(c, title, rows):
        result.append(dict(案件=c["case"],審査=title,区分=report["mode"],基準日=report["day"],
                           台帳版=revision,候補者=c["uid"]+" ／ "+c["role"],**rows,
                           効果確認="承認後の最初の完了期に再検査。1期28日。自動発令なし"))

    for c in report["cases"]:
        person = people[c["subject"]]
        feedback, basis = c["review"], c["basis"]
        missing = [*c["issues"], *feedback["missing"]]
        if state["stops"]:
            missing.append("停止範囲を独立確認")
        common = dict(現職=f'{unit(c["division"])} ／ {c["level"]} ／ {c["subject"]}',
                      業務評価=point(c["work"]["score"])+"（直近完了期）",
                      審査根拠=f'{basis["periods"]}期・{basis["count"]}件 ／ '+point(basis["score"]),
                      参考点=point(feedback["total"])+" ／ "+feedback["kind"]+"を5点枠に使用",
                      内訳=join(k+" "+point(feedback["components"][k]) for k in WEIGHTS),
                      不足と再確認=join(missing))
        target = NEXT.get(c["level"])
        if target:
            support = c["endorsements"]
            ready = person["promotion"] == target and not state["stops"]
            issue(c, "昇進", dict(common,希望先=target,
                理由=join((e["job"]+" "+e["behavior"]+"・"+e["effect"] for e in support),"通常審査"),
                懸念=join(e["concern"] for e in support),適性差="同一職系。業務と職位条件で審査",
                費用と品質="追加費用は未確認。上位職務の再現性を確認",
                後任と復帰="現所属を維持。問題発生時は元の職務範囲へ戻す案を再審査",
                必要な判断="CEOが昇進を個別審査" if ready else "保留。独立確認と職位条件を再点検"))
        valid = {(m["target"],m["kind"],m["task"]) for m in person["moves"]}
        for m in c["scouts"]:
            e, plan = m["effect"],m["plan"]
            ready = m["candidate"] and (m["target"],m["kind"],e.get("task")) in valid
            issue(c, m["kind"], dict(common,希望先=unit(m["target"]),
                理由=join([e.get("task"),plan["skills"],e.get("impact")]),
                適性差=join((f"{a}→{b}（{b-a:+}点）" for a,b in m["tests"]),"未計測"),
                費用と純効果=amount(plan["cost"])+" ／ 見込み "+amount(m["net"])+"（実績外）",
                品質と確認=join([e.get("quality"),plan["verify"]]),
                条件=f'上限{plan["hours"]}時間 ／ {plan["end"]}まで ／ '+plan["priority"],
                懸念と代替案=join([plan["objection"],plan["alternative"],*m["reasons"]]),
                後任と復帰=join([plan["replacement"] or "後任未定",plan["release"]]),
                必要な判断="COO比較後、CEOが個別審査" if ready else "保留。条件を再確認"))
    for c in report["committees"]:
        board = boards.get(c["role"])
        if not board:  # Rejection, re-proposal or change of role version.
            continue
        proposal = next(x for x in state["candidates"] if x["role"]["id"] == c["role"])
        start = c["onboarding"]
        issue(c,"採用",dict(現職="新規職務",希望先=unit(c["target"]),理由=c["gap"],
            提案と版=c["run"]+" ／ "+c["hash"][:12],業務評価と参考点="実績なし。多面評価は対象外",
            審査根拠=f'標準5課題 {c["exam"]["score"]}点 ／ {c["attendees"]}席中{c["yes"]}席賛成',
            反対意見=join(c["dissent"]),不足と再確認=join(c["issues"]),
            費用と品質=amount(c["cost"])+" ／ "+start["pass_rule"],
            範囲と指導役=join([start["scope"],start["mentor"]]),
            初回確認と終了条件=join([start["first"],start["exit_rule"]]),
            期限=date.fromordinal(proposal["expires"]).isoformat(),
            必要な判断=board["decision"]+" ／ "+("CEOが検証配属を審査" if board["targets"] else "発令不可")))
    return result
