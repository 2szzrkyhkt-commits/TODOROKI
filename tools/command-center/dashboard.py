#!/usr/bin/env python3
"""Build a private offline dashboard from the read-only snapshot."""
import html
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "command-center-results"


def render(data):
    rows = []
    for task in data["tasks"]:
        done = task["todo_complete"]
        rank = task["triage"]["priority"]
        state = "done" if done else "open"
        values = [task["id"], task["project"], task["title"],
                  "記録上完了" if done else f"P{rank}・要確認"]
        values.extend("未確認" if task[k] == "unverified" else task[k]
                      for k in ("implementation", "tests", "production", "public_page"))
        cells = "".join("<td>" + html.escape(str(x)) + "</td>" for x in values)
        rows.append(f'<tr data-state="{state}">{cells}</tr>')
    counts = data["counts"]
    summary = "未完了 {open}件　記録上完了 {completed}件　全{total}件".format(**counts)
    # Only generated table markup enters the template. Titles are escaped above.
    return """<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>TODOROKI 開発司令塔（非公開）</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:86rem;padding:clamp(.8rem,3vw,3rem);
font:1rem/1.6 system-ui;background:#0b0c0e;color:#f6f3ec;font-variant-numeric:tabular-nums}
header{border-top:3px solid #efd080;padding-top:1rem}h1,h2,p{margin:.5rem 0}
h1{font-size:clamp(1.5rem,3vw,2rem)}h2{font-size:1.15rem}b,summary{color:#efd080}
small,label,p{color:#cccac5}summary{cursor:pointer;padding:.75rem 0}
details,section{margin-top:1.5rem;border-top:1px solid #4b4d50}
.grid{display:flex;align-items:end;flex-wrap:wrap;gap:.75rem;margin:1rem 0}
label{display:block;max-width:100%}input,select{display:block;max-width:100%;font:inherit;padding:.5rem;
color:inherit;background:#15171a;border:1px solid #817761;border-radius:5px;min-height:44px}
input[type=search]{width:23rem}input[type=file]{width:100%}:focus-visible{outline:3px solid #fff2bb;outline-offset:2px}
.scroll{overflow:auto;max-height:65vh}table{width:100%;min-width:64rem;border-spacing:0;font-size:.9375rem}
td,th{padding:.75rem;border-bottom:1px solid #393b40;text-align:left;vertical-align:top}
th{position:sticky;top:0;background:#26231b;color:#efd080;z-index:1}
th:first-child,td:first-child{position:sticky;left:0;background:#17181b}th:first-child{z-index:2}
tr[data-state=open] td:nth-child(4){color:#efd080}td:nth-child(3){min-width:18rem;overflow-wrap:anywhere}
td:nth-child(n+4){white-space:nowrap}tbody tr:hover{background:#212327}
#review{overflow-wrap:anywhere;white-space:pre-line}#review[data-alert=yes]{color:#ffb4a5}
@media(max-width:32rem){.grid label{width:100%}select{width:100%}td:nth-child(3){min-width:12rem}}
</style>
<header><b>TODOROKI　/　非公開</b><h1>開発司令塔</h1>
<strong>""" + html.escape(summary) + """</strong>
<p>優先度は題名からの分類です。承認状況・稼働・障害は証拠との照合前です。</p></header>
<details open><summary>週次デザイン監査</summary>
<label>管理画面で保存した監査記録をこの端末で確認
<input id="file" type="file" accept=".json,application/json"></label>
<p role="status" id="review">記録未選択。読み取り専用で、ファイルは送信されません。</p>
<small>審査対象は表示・計算・言語・速度・収益。監査結果は実装や公開の承認には使われません。</small></details>
<section><h2>対応状況</h2>
<div class="grid"><label>課題ID・プロジェクト・内容<input id="filter" type="search"></label>
<label>記録の状態<select id="status"><option value="">すべて</option><option value="open">未完了</option>
<option value="done">記録上完了</option></select></label><output id="visible"></output></div>
<div class="scroll" role="region" aria-label="対応状況の一覧" tabindex="0"><table><thead><tr>
<th>ID</th><th>事業</th><th>課題</th><th>優先度・状態</th><th>実装</th><th>テスト</th><th>本番</th><th>公開確認</th>
</tr></thead><tbody>""" + "\n".join(rows) + """</tbody></table></div></section>
<script>
const byId=id=>document.getElementById(id);
function filterRows(){
  const value=byId('filter').value.trim().toLowerCase(), status=byId('status').value;
  let count=0;
  for (const row of document.querySelectorAll('tbody tr')) {
    row.hidden=Boolean(status && row.dataset.state!==status) || !row.textContent.toLowerCase().includes(value);
    if (!row.hidden) count++;
  }
  byId('visible').textContent=count+'件を表示';
}
byId('filter').addEventListener('input',filterRows);
byId('status').addEventListener('change',filterRows);
filterRows();
const names=['企業分析・計算','言語と導線','閲覧と操作','表示性能','収益と公開'];
const keys=['views','browse','use','cta','returning','ads','partners','sales','us'];
let sequence=0;
byId('file').addEventListener('change',async e=>{
  const file=e.target.files[0], ticket=++sequence, out=byId('review');
  out.textContent='未確認';
  out.dataset.alert='no';
  if (!file) return;
  try {
    if (file.size>262144) throw Error();
    const data=JSON.parse(await file.text());
    if (ticket!==sequence) return;
    if (typeof data.target!=='string' || !Array.isArray(data.checks) || data.checks.length!==5 ||
        !data.checks.every((v,i)=>Array.isArray(v) && v[0]===names[i] &&
          ['合格','未確認','要修正','対象外'].includes(v[1]))) throw Error();
    const checks=data.checks;
    const issues=checks.filter(v=>v[1]==='要修正').length;
    let measured=0;
    if (data.results!==null){
      if (!Array.isArray(data.results) || data.results.length!==9) throw Error();
      data.results.forEach((r,i)=>{
        if(r.key!==keys[i] || !(r.change===null || Number.isFinite(r.change))) throw Error();
        if (r.change!==null) measured++;
      });
    }
    out.dataset.alert=issues?'yes':'no';
    out.textContent=(data.target.trim()||'対象未入力')+'　要修正 '+issues+'件　比較値あり '+measured+'/9'
      +'\\n'+checks.map(v=>v.join('　')).join('\\n');
  } catch {
    if (ticket===sequence) {
      out.dataset.alert='yes';
      out.textContent='未確認。管理画面の監査JSONと容量（256KiB以内）を確認してください。';
    }
  }
});
</script></html>"""


if __name__ == "__main__":
    data = json.loads((OUTPUT / "snapshot.json").read_text(encoding="utf-8"))
    (OUTPUT / "index.html").write_text(render(data), encoding="utf-8")
    print("Private offline dashboard generated")
