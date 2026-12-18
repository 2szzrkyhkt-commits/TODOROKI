"""Reproducible synthetic inputs. Never imported by runtime paths."""
from contextlib import closing
from copy import deepcopy
from datetime import date, timedelta
from tempfile import TemporaryDirectory
from pathlib import Path

from intake import canonical
from ledger import Ledger
from test_hr_policy import fixture, marks, reseal, seat, START
import hr_evidence
import office
import review5 as r


def employee(manager=False,n=10,score=90,level="L2"):
    two = level=="L3"
    d=fixture(n,score,"2024-02-26" if two else "2024-01-29")
    h=d["personnel"]
    role="EDITOR" if manager else "WRITER"
    h["seats"][0].update(division="D3", role=role,level=level,track="管理" if manager else "専門")
    h["seats"][1]["model"]="MOD-Q"
    def add(key,role,div="D3"):
        h["seats"].append(seat(key,role,div,model="MOD-"+key))
        return key+"-V1"
    add("BOSS","CMO" if manager else "EDITOR")
    add("PAIR-A","SEO")
    add("PAIR-B","ADS")
    add("CLIENT","GROWTH","D4")
    add("FOLLOW","LANG")
    if manager:
        add("CHILD","WRITER")
        add("TRAINEE","PUBLISH")
    add("BACKUP",role)
    add("FINAL","CONTROL","HQ")
    add("OUTSIDE","PLAN","D5")
    add("QUALITY","QA","D1")
    add("HR-SEAT","TRAIN","HQ")
    add("VETO","AUDIT","HQ")
    add("AUTHOR","CHRO","HQ")
    for i,(w,rev) in enumerate(zip(h["work"],d["continuity"]["reviews"])):
        w["division"]="D3"
        rev["by"]=role
        if two and i>=n//2:
            rev["date"]=w["date"]=(START+timedelta(days=28+i-n//2)).isoformat()
    need=h["plans"].pop("D2")
    need.update(issue="服の比較",plan="着用条件を統一する")
    need["needs"][0].update(role=role,kind="兼務",task="寸法の比較",gain=200,
                            quality="採寸の誤りを防止")
    h["plans"]={"D4":need}
    e=h["exams"][0]
    e["results"]["D3"]=marks([(i,1) for i in range(4)])
    e["results"]["D4"]=marks([(i,1) for i in range(2)])
    h["exams"].insert(0,dict(deepcopy(e),proof="EX-0",
                             date=(date.fromisoformat(d["as_of"])-timedelta(days=1)).isoformat()))
    start=START+timedelta(days=28 if two else 0)
    c=dict(case="CASE-01",seat="AI-01-V1",manager=manager,review="通常",conflict=False,
           period=[start.isoformat(),(start+timedelta(days=27)).isoformat()],final="FINAL-V1",
           ratings=[],nominations=[],scouts=[])
    w=h["work"][-1]
    work={key:w[key] for key in ("ref","run","output","job")}
    def rate(actor,kind,value=12):
        row=[3,3,3,3,value-12] if kind != "部下" else [3,3,3,3,2,2,1]
        c["ratings"].append(dict(by=actor+"-V1",relation=kind,verified=True,conflict=False,**work,
                               proof="RATE-"+actor,origin="PROC-"+actor,answers=row,instruction=None))
    rate("BOSS","上司")
    rate("PAIR-A","同僚")
    rate("PAIR-B","同僚",15)
    rate("CLIENT","他部署",15)
    rate("AI-02","監査",15)
    rate("FOLLOW","部下" if manager else "引継先")
    if manager:
        rate("CHILD","部下")
        rate("TRAINEE","部下")
    c["nominations"].append(dict(by="CLIENT-V1",relation="他部署",verified=True,conflict=False,
        **work,proof="REC-01",behavior="手順書を作成",effect="他媒体で再利用",target=r.NEXT[level],
        concern="対応範囲を点検",reuse=None if manager else "REUSE-01"))
    c["scouts"].append(dict(target="D4",kind="兼務",requester="CLIENT-V1",replacement="BACKUP-V1",
        task="寸法の比較",cost=80,skills="表記校正",hours=4,capacity=True,end="2024-03-24",
        priority="元担当を優先", release="欠員で解除・元担当に戻す",verify="再検査の一致率",
        objection="繁忙期を除外",alternative="別担当で再試験",conflict=False,proof="MOVE-01",
        papers=[dict(proof="EX-"+str(i),paper="PAPER-"+str(i),conditions="BATCH-A") for i in range(2)]))
    d["five"]=dict(version=r.VERSION,day=d["as_of"],mode="模擬",previous=None,
                   identity={p["seat"]:"ROOT-"+p["uid"] for p in h["seats"]},
                   cases=[c],committees=[],alerts=[])
    refresh(d)
    return d


def refresh(d):
    reseal(d)
    d["five"]["basis"]=r.packet_basis(d["personnel"])


def committee(db, critical=False):
    """Initialize only an empty, temporary simulation ledger."""
    assert not db.read()[0]
    d=employee()
    h=d["personnel"]
    office.run(db,{k:v for k,v in d.items() if k not in ("continuity","personnel","five")})
    office.propose(db,"字幕同期検証")
    state,events,*_=db.read()
    trial=dict(uid="TEMP-1",hash=state["candidates"][0]["hash"],mode="模擬",version="APT-1",
               results=deepcopy(h["exams"][0]["results"]),auditor="AI-02-V1",evaluator="AI-03-V1",
               proof="TRIAL-1",clear=True,gap="教材の同期確認",checked_roles=[p["id"] for p in state["roles"]])
    h["trials"]={"CAPTION":trial}
    h["plans"]["D4"]["needs"].append(dict(h["plans"]["D4"]["needs"][0],role="CAPTION",task="字幕同期検証"))
    c=dict(case="CASE-02",role="CAPTION",hash=trial["hash"],trial="TRIAL-1",target="D4",
           run=hr_evidence.proposal_runs(events)["CAPTION"],author="AUTHOR-V1",sponsors=["BOSS-V1"],
           final="FINAL-V1",alternatives=dict(transfer=True,joint=True,education=True,improve=True),
           need=True,duplicate=False,conflict=False,unresolved=False,proof="RECRUIT-1",cost=0,technical_required=True,
           onboarding=dict(scope="模擬字幕",mentor="編集担当",first="配属翌日",pass_rule="時間一致",exit_rule="不一致で終了"),
           votes=[])
    for chair,key in zip(r.CHAIRS,("HR-SEAT","CLIENT","OUTSIDE","QUALITY","VETO")):
        stop=critical and chair=="独立監査"
        b=dict(chair=chair,by=key+"-V1",sealed=True,conflict=False,critical=stop,
               proof="VOTE-"+key,reason="重大指摘が未解決" if stop else "基準に適合",choice="反対" if stop else "賛成")
        b["seal"]=r.seal_vote(c,b)
        c["votes"].append(b)
    d["five"]["committees"]=[c]
    refresh(d)
    return d


def demo(which):
    with TemporaryDirectory() as tmp, closing(Ledger(Path(tmp)/"db")) as db:
        cases={"manager":lambda:employee(True),"transfer":employee,
               "nineteen":lambda:employee(n=19,score=95,level="L3"),
               "veto":lambda:committee(db,True),"hire":lambda:committee(db)}
        d=cases[which]()
        office.run(db,d)
        return db.read()[0]["five"]["report"],office.view(db)["organization"]["five"]


if __name__=="__main__":
    for name in ("manager","transfer","nineteen","veto","hire"):
        print(name,canonical(demo(name)))
