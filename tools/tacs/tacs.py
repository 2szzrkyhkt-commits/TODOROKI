"""TACS operator CLI. No external requests. All state belongs outside the repo."""
import argparse
from contextlib import closing
from getpass import getpass
from pathlib import Path
import os
import sqlite3
import sys

from intake import SCHEDULES, canonical, now, require, snapshot, schedules
from ledger import Ledger
from server import Local
import investment
import office


def example():
    rows = [dict(slot=i, name=name, schedule=list(SCHEDULES)[order], enabled=True,
                 status="unknown", last=None)
            for i, (name, order) in enumerate(zip(("開発", "メディア", "監査", "投資", "戦略"),
                                                  (0, 1, 2, 0, 3)), 1)]
    job = dict(id="T38", title="収益を照合する", priority="P0", status="一部完了",
               due="未確認", next="入金記録の確認", source="模擬台帳")
    return dict(mode="模擬", as_of=now()[:10], version="sample-1", tasks={"T38": {"done": False}},
                slots=schedules(rows), jobs=[job], doc="模擬", revenue=[],
                investment=investment.example(), traffic={})


def restore(ledger, dest):
    ledger.backup(dest)
    with closing(Ledger(dest)) as saved:
        with saved.change() as (s, _, log):
            require(s.get("report"))
            s["stops"] = ["ALL", *[x for x in s["stops"] if x != "ALL"]]
            # Pending decisions must not silently survive a restore.
            for c in s["candidates"]:
                if c["status"] == "承認待ち":
                    c["status"] = "差し戻し"
            log("CONTROL", "復元", "ALL", "停止中", "退避時点と現行版の差分を確認しCEOが再開")


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description="TACS ローカル検証環境")
    parser.add_argument("--home", type=Path, required=True, help="専用台帳の保管先")
    sub = parser.add_subparsers(dest="action", required=True)
    for action in ("run", "serve", "basis", "demo", "status", "backup", "restore", "propose", "assess"):
        p = sub.add_parser(action)
        if action in ("run", "serve", "basis"):
            p.add_argument("--input", type=Path, required=action != "serve")
            p.add_argument("--todo", type=Path, default=Path(__file__).resolve().parents[2] /
                           "docs" / "TODOROKI-TODO.md")
        if action in ("backup", "restore"):
            p.add_argument("dest", type=Path)
        if action == "propose":
            p.add_argument("gap")
        if action == "assess":
            p.add_argument("employee")
            p.add_argument("run")
            p.add_argument("points", type=int, nargs=6)
            p.add_argument("--serious", action="store_true")
    args = parser.parse_args()
    if args.action == "basis":
        from continuity import basis
        print(basis(snapshot(args.input, args.todo)))
        return
    if args.action not in ("demo", "run"):
        require((args.home / "tacs.sqlite").is_file())
    with closing(Ledger(args.home)) as db:
        if args.action in ("restore", "backup"):
            (restore if args.action == "restore" else Ledger.backup)(db, args.dest)
            return
        if args.action in ("run", "demo"):
            try:
                data = example() if args.action == "demo" else snapshot(args.input, args.todo)
                changed = office.run(db, data)
            except (ValueError, OSError, TypeError, KeyError, RecursionError) as exc:
                with db.change() as (_, _history, log):
                    log("CONTROL", "取込", "資料", "失敗", type(exc).__name__ + "／原本と入力版を確認")
                raise
            print("新規照合" if changed else "更新なし")
            require("ALL" not in db.read()[0]["stops"])
        if args.action == "assess":
            office.assessment(db, args.employee, args.run, args.points, args.serious)
        if args.action == "propose":
            office.propose(db, args.gap)
        if args.action == "serve":
            data = snapshot(args.input, args.todo) if args.input else None
            require(sys.stdin.isatty())
            word = getpass("この起動用の合言葉を設定（16〜128文字、他サービスからの転用不可）: ")
            with Local(db, data, word) as http:
                print("ローカル経営管理", http.host, "／終了 Ctrl+C", flush=True)
                http.serve_forever()
            return
        view = office.view(db)
        print(canonical(dict(mode=view["mode"], as_of=view["as_of"], version=view["revision"],
                             tasks=len(view["jobs"]), todo=view["todo"], roles=len(view["staff"]),
                             stops=view["stops"], events=len(view["events"]),
                             profit=view["finance"]["month"]["profit"], updated=view["updated"])))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, TypeError, KeyError, RecursionError, sqlite3.Error):
        sys.exit("処理を保留。入力版・台帳の整合性・停止状態・実行上限を確認してください。")
