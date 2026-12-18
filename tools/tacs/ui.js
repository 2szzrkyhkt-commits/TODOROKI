'use strict';

// Read-only projections. Only the six explicit control commands reach the server.
const $ = s => document.querySelector(s);
const content = $('#content');
const modal = $('dialog');
let state, pending, busy = false, page = 'home', period = 'month', meeting = 'day';
const unknown = '未確認';
const periods = {day: '日次', week: '週次', month: '月次'};
const channels = {
  adsense: 'AdSense', a8: 'A8', tg: 'TG', amazon: 'Amazon', ofuse: 'OFUSE',
  kindle: 'Kindle', booth: 'BOOTH', digital: 'デジタル商品', other: 'その他の収益',
  infra: 'インフラ', api: 'API', ai: 'AI利用料', expense: 'その他の経費',
};
const measures = {sales: '売上', confirmed: '確定収益', pending: '未確定収益', deposit: '入金額', cost: '経費'};
const actionNames = {stop: '停止', resume: '再開', accept: '検証配属を承認', reject: '差し戻し'};
const runStatus = {completed:'実行完了', in_progress:'実行中', failed:'失敗', no_update:'更新なし', unknown:'未確認'};
const display = x => {
  if (x == null || x === '') return unknown;
  if (typeof x === 'boolean') return x ? 'はい' : 'いいえ';
  if (Array.isArray(x)) return x.length ? x.map(display).join(' ／ ') : 'なし';
  if (typeof x === 'object') return Object.entries(x).map(([key, val]) => key + ' ' + display(val)).join(' ／ ');
  // Research addresses must stay in the private evidence register.
  return String(x).replace(/(?:https?:\/\/|www\.)[^\s]+/giu, '［非表示］');
};
const yen = n => Number.isFinite(n) ? n.toLocaleString('ja-JP') + '円' : unknown;
const pct = n => Number.isFinite(n) ? n.toLocaleString('ja-JP', {maximumFractionDigits: 4}) + '%' : unknown;
const jst = value => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString('ja-JP', {timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short'}) : unknown;
const channel = s => channels[s] || display(s);
const deptStopped = p => state.stops.some(k => ['ALL', p.dept, p.id].includes(k));
const isWaiting = c => c.status === '承認待ち';
const active = () => state.staff.filter(p => p.status === '稼働中' && !deptStopped(p));
const openJobs = () => state.jobs.filter(j => j.status !== '完了').sort((a, b) => a.priority.localeCompare(b.priority));
const label = n => n === 'ALL' ? 'TACS全体' : n;

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const item of children) {
    if (item == null) continue;
    if (item instanceof Node) node.append(item);
    else node.append(document.createTextNode(display(item)));
  }
  return node;
}
const div = (cls, ...children) => el('div', cls, ...children);
const row = (...items) => div('row', ...items);
const hint = text => el('p', 'hint', text);
const heading = (title, sub, ...items) => div('row heading', div('', el('h1', '', title), hint(sub)), ...items);
const panel = (title, ...items) => el('section', '', el('h2', '', title), ...items);
const fold = (title, ...items) => el('details', '', el('summary', '', title), ...items);
function btn(text, fn, style) {
  const b = el('button', style, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
function pairs(fields, cls = 'list') {
  const group = el('dl', cls);
  for (const [k,v] of Object.entries(fields)) {
    const dt = el('dt', '', k), dd = el('dd', '', display(v));
    if (cls === 'stats') group.append(div('', dt, dd));
    else group.append(dt, dd);
  }
  return group;
}
function progress(value, max, name) {
  if (!Number.isFinite(value) || !max) return null;
  const bar = el('progress');
  bar.max = max;
  bar.value = Math.min(Math.max(value, 0), max);
  bar.setAttribute('aria-label', name);
  return bar;
}
function choices(labels, selected, change) {
  const box = div('switch');
  for (const [key, name] of Object.entries(labels)) {
    const b = btn(name, () => change(key));
    b.setAttribute('aria-pressed', key === selected);
    box.append(b);
  }
  return box;
}
function control(target) {
  if (state.protected) return hint("署名決裁は専用端末で実施");
  const paused = state.stops.includes(target);
  const name = label(target);
  return btn(name + (paused ? 'を再開' : 'を停止'), () => ask(paused ? 'resume' : 'stop', target), paused ? '' : 'warn');
}
function home() {
  const f = state.finance, m = f.month, jobs = openJobs(), done = state.jobs.length - jobs.length;
  const waiting = state.candidates.filter(isWaiting).length;
  const failures = state.events.filter(e => e.result === '失敗').length;
  const stopped = state.stops.includes('ALL');
  const revenue = el('section', 'highlight',
    row(el('h2', '', m.start.slice(0, 7) + '　月間利益'), btn('財務の内訳', () => show('money'))),
    el('strong', 'large', yen(m.profit)),
    row('目標 500,000円', el('b', 'badge', '達成率　' + pct(m.progress))),
    progress(m.progress, 100, '月間利益の達成率'),
    hint(m.missing.length ? '集計に必要な収益・経費のうち' + m.missing.length + '項目が未確定です。' : '全収益源と経費を照合済みです。'),
    pairs({'売上': yen(m.sales), '前月との利益差': yen(m.delta), '連続達成': f.streak == null ? unknown : f.streak + 'か月 / 3か月'}, 'stats'));
  const ops = panel('業務と組織',
    row('業務台帳', el('b', '', '完了 ' + done + ' ／ 未完了 ' + jobs.length)),
    progress(done, state.jobs.length, '業務台帳の完了数'),
    pairs({'稼働中の役割': active().length + ' / ' + state.staff.length, '配属承認待ち': waiting + '件',
      '失敗記録': failures + '件', '警告': state.alerts.length + '件'}, 'stats'),
    hint('本番の独立エージェントは0件です。検証中の役割は稼働数に含めません。'));
  const top = panel('優先業務',
    ...jobs.slice(0,3).map(j => div('line', row(el('span', 'kicker', j.priority + '　' + j.id), el('span','tag', j.owner)),
      el('h3', '', j.title), hint('次の作業　' + display(j.next)))),
    btn('業務台帳を開く', () => show('jobs')));
  const checks = panel('確認が必要な項目',
    ...state.alerts.slice(0,3).map(a => div('line warn', a)),
    row('検証配属の判断　' + waiting + '件', btn('組織を見る', () => show('org'))),
    row('停止範囲　' + state.stops.length + '件', btn('監査を見る', () => show('audit'))));
  function meetingNotes() {
    const next = panel('経営会議', choices(periods, meeting, key => {
      meeting = key;
      next.replaceWith(meetingNotes());
    }), el('ul', '', ...state.meetings[meeting].map(note => el('li', '', note))));
    if (meeting === 'week') next.append(learning());
    return next;
  }
  content.append(heading('経営概況', stopped ? '全体停止中' : state.stops.length ? '一部停止中' : 'ローカル検証環境', control('ALL')),
    div('split', revenue, ops), div('split', top, checks), meetingNotes());
}
function learning() {
  const c = state.continuity, w = c.week;
  const value = (v, suffix) => v == null ? '未計測' : v.toLocaleString('ja-JP') + suffix;
  return div('',
    el('h2', '', '組織の振り返り'),
    hint(w.start + ' ～ ' + w.end + ' とその前週。基準日までに完了した週の確認標本のみ。'),
    hint('最終取込 ' + jst(c.observed) + ' ／ 検証記録 ' + c.reviewed + '件。本人性・根拠は別途照合。採点や承認には使いません。'),
    fold('担当・部門の指標', hint('対象週の未計測項目　' + display(w.unmeasured)),
      hint('同じ業務・職務の標本構成が揃った場合だけ差を表示。実施条件は別途確認。'),
      paged(w.metrics, r => fold(r.group + '　' + r.metric + '　' + value(r.after, r.unit),
        pairs({'前週':value(r.before,r.unit), '対象週':value(r.after,r.unit),
          '差':value(r.delta,r.unit ? 'ポイント' : ''), '標本数（前週／対象週）':r.counts})))),
    fold('再発防止・改善の記録　' + c.lessons.length + '件',
      paged(c.lessons, r => fold(r.date + '　' + r.job + '　' + r.lesson.topic,
        pairs({'原因':r.lesson.cause, '影響':r.lesson.impact, '対処':r.lesson.fix,
          '予防・再利用':r.lesson.prevention, '検証結果':r.lesson.test,
          '担当と照合役': [r.by,r.check], '資料と検証記録':[r.ref,r.proof]})))));
}
function paged(records, render) {
  if (!records.length) return hint('該当する記録はありません。');
  const box = div('');
  let i = 0;
  const more = btn('続きを表示', append);
  function append() {
    more.remove();
    box.append(...records.slice(i, i + 20).map(render));
    i += 20;
    if (i < records.length) box.append(more);
  }
  append();
  return box;
}
function eventList(records) {
  return paged(records, e => fold(
    row(div('', el('small','',jst(e.time) + '　' + e.actor), e.action + '　' + e.target),
      el('span', e.result === '失敗' ? 'warn' : 'tag', e.result)),
    pairs({'記録':e.detail, '実行ID':e.run})));
}
function person(p) {
  const stateTag = deptStopped(p) ? '停止中' : p.status;
  return fold(row(p.name, el('span', 'tag', stateTag)),
    pairs({'職務ID':p.id, '役職':p.title, '上司':p.boss,'担当業務':p.duty,'目標':p.goal,'KPI':p.kpi,'実行予定':p.schedule,'連携枠':p.slot,
      '手段':p.tools,'参照範囲':p.data,'権限':p.permissions,'禁止事項':p.forbidden,'承認事項':p.approvals,
      '成果物':p.product,'完了条件':p.acceptance,'引き継ぎ':p.transfer,
      'プロンプト版':p.version,'指示':p.prompt,'実行回数':p.runs,'失敗':p.failures,'費用':yen(p.cost),
      '評価':p.score == null ? '評価保留' : p.grade + '　' + p.score + '点'}),
    p.reason ? hint(p.reason) : null,
    control(p.id),
    fold('業務・教育履歴', eventList(state.events.filter(e => e.actor === p.id || e.target === p.id))));
}
let organizationPage = 'roles';
function organizationHeader(title) {
  const o = state.organization;
  content.append(heading(title, '候補判定は参照専用です。配属・職位・操作権限は変わりません。'),
    div('notice', state.mode + (state.mode === '模擬' ? ' ｜ 架空の判定。実績には算入しません。' : ' ｜ 本人性と原本は別途照合。'),
      o.current ? '　資料日 ' + o.day : '　人事資料は未確認。過去の記録は参考表示です。'));
}
function business() {
  const o = state.organization;
  organizationHeader('6事業部の状況');
  const lines = panel('全社組織図', el('b','kicker','CEO　人間・最終決裁'),
    div('tree', row('独立AI監査室', el('span','tag','CEO直轄')),
      hint('AUDIT・CHECK・CONTROL ／ 投資独立検証 AUDITOR は AUDIT に報告'),
      el('h3','','経営統括 COO'),
      hint('技術 CTO　財務 CFO　集客 CMO　投資 CIO（LEADER）　人事 CHRO　戦略 CSO'),
      hint('機能別部門が6事業部を横断支援。職務の指揮系統は「職務」で確認できます。')));
  const summary = panel('事業部別の比較', hint('直近の完了月と完了週を同じ期間の前回と比較します。'));
  const label = o.cards[0].finance;
  summary.append(hint('月間 ' + label.month.start + ' ～ ' + label.month.end +
    '　週間 ' + label.week.start + ' ～ ' + label.week.end));
  const ledger = el('table','division-table',
    el('thead','',el('tr','', ...['事業部','月間の確定利益','前月差','前週差','完了率','人材需要'].map(x => el('th','',x)))));
  const body = el('tbody');
  const cards = div('department-cards');
  const moneyDetails = f => pairs({'売上':yen(f.sales), '確定収益':yen(f.confirmed), '未確定収益':yen(f.pending),
    '経費':yen(f.cost), '確定利益':yen(f.profit), '利益率':pct(f.margin), '前期との差':yen(f.delta)});
  const demand = d => div('line', row(el('b','',d.role), el('span','tag',d.kind)),
    pairs({'業務':d.task, '収益改善見込':yen(d.gain), '品質':d.quality, '費用削減見込':yen(d.saving), '現職への影響':d.impact}));
  for (const c of o.cards) {
    const f = c.finance, p = c.plan, q = p.quality;
    const gaps = p.needs ? p.needs.length + '件' : unknown;
    body.append(el('tr','', el('th','',c.id + '　' + c.name),
      ...[yen(f.month.profit), yen(f.month.delta), yen(f.week.delta), pct(c.completion),gaps].map(v => el('td','',v))));
    const members = o.people.filter(x => c.members.includes(x.uid)).map(x => x.uid + ' ' + x.role +
      (x.division === c.id ? '' : ' 兼務') + ' ／ ' + (x.latest.score == null ? '評価保留' : x.latest.grade));
    cards.append(panel(row(c.name, el('span','tag','第' + c.id.slice(1) + '事業部')), hint(c.purpose),
      pairs({'確定利益（月）':yen(f.month.profit),'人材需要':gaps,'完了率':pct(c.completion),'改善採用':c.improved},'stats'),
      fold('担当と人材需要', pairs({'担当':c.duty,'所属・兼務':o.current ? members : null,
        '責任者候補':o.current ? c.leaders : null, '課題':p.issue, '開発・準備':p.progress,
        [c.kpi]:q ? q[0] + ' / ' + q[1] : null, '次の計画':p.plan}), ...(p.needs || []).map(demand)),
      fold('月次・週次の内訳', el('h3','','月間'), moneyDetails(f.month), el('h3','','週間'), moneyDetails(f.week))));
  }
  ledger.append(body);
  summary.append(ledger, hint('完了率は所属時点の確認標本、改善採用は同じ台帳の累計です。未計測の事業は進捗と課題を確認します。'));
  content.append(summary,cards,panel('共通・未配賦',
    hint('全社明細を一度だけ使います。配賦が未確定なら、該当する事業部の金額を保留します。'),
    ...Object.entries(o.other).map(([k,f]) => fold(k === 'HQ' ? '全社共通' : k,
      el('h3','','月間'), moneyDetails(f.month), el('h3','','週間'), moneyDetails(f.week)))), lines);
}
// Single-account view. Never infer restricted scores from present or missing fields.
function fivePanel(model) {
  const weights = div('five-weights');
  for (const [key, weight] of Object.entries(model.weights)) {
    weights.append(div('', el('small', '', key), el('b', '', weight + '点')));
  }
  const columns = ['担当・所属', '業務評価', '推薦昇進', '社内スカウト', '次の確認'];
  const body = el('tbody');
  const cards = div('five-cards');
  const unit = key => state.organization.cards.find(c => c.id === key)?.name || key;
  for (const item of model.cards) {
    const cells = [
      item.uid + '　' + item.role + ' ／ ' + unit(item.division),
      item.work == null ? '保留' : item.work + '点',
      (item.recommended ? '推薦あり' : '通常審査') + ' ／ ' +
        (item.promotion ? item.promotion + '候補' : '候補なし'),
      item.moves.length ? item.moves.map(unit).join(' ／ ') : '候補なし',
      item.hold ? '保留・要確認' : item.moves.length > 1 ? 'COOが受入先を比較' :
        item.moves.length ? '引き継ぎと工数' : item.promotion ? '上位職務の検査' : '実績と根拠'
    ];
    const tone = item.hold ? 'warn' : 'badge';
    body.append(el('tr', '', ...cells.map((v,i) => el('td', i === 4 ? tone : '', v))));
    cards.append(div('five-card', el('b', '', cells[0]),
      pairs(Object.fromEntries(columns.slice(1).map((title,i) => [title,cells[i+1]])))));
  }
  const table = el('table', 'five-table', el('thead', '',
    el('tr', '', ...columns.map(title => el('th', '', title)))), body);
  const chair = model.committees.map(c => row(el('b', '', c.role),
    el('span', c.decision === '保留' ? 'warn' : 'badge', c.decision),
    hint(c.targets.length ? c.targets.map(unit).join(' ／ ') : '配属先は未決定')));
  return div('five',
    panel('360度評価と逆評価', row(el('span','kicker','参考点の配分'), hint(model.version + '　' + model.day)),
      weights, hint(model.privacy), hint('逆評価は5点枠にのみ反映。業務評価と職位は変わりません。')),
    panel('推薦昇進と社内スカウト', hint('推薦は審査のきっかけです。件数による加点はありません。'),
      ...(model.cards.length ? [table, cards] : [hint('今回の対象はありません。')])),
    panel('採用委員会', hint('必須4席（技術委員は必要時に追加）。4席の場合は全員、5席の場合は4席以上かつ受入先・独立監査の賛成が必要です。最終決裁はCEOが行います。'),
      ...(chair.length ? chair : [hint('審査中の新職務はありません。')])));
}

function talent() {
  const o = state.organization;
  organizationHeader('人事候補と個体別評価');
  if (o.five) content.append(fivePanel(o.five));
  const tally = p => p.score == null ? '保留' : p.grade + '　' + p.score + '点';
  const wait = panel('審査とCEO判断',hint('異動案はCHRO審査、COO調整、独立監査を経てCEOが決裁します。昇進の決裁もCEOが行います。'));
  const matters = [];
  for (const p of o.people) {
    if (p.support.length) matters.push(div('line warn',p.uid + '　' + display(p.support)));
    if (p.promotion) matters.push(div('line', p.uid + '　昇進候補　' + p.level + ' → ' + p.promotion + '（' + p.track + '）'));
    for (const d of p.moves) matters.push(div('line', p.uid + '　' + d.kind + '候補　' + p.division + ' → ' + d.target +
      '　適性差 +' + d.difference + '点', hint(d.task + ' ／ ' + d.impact),
      pairs({'収益改善見込':yen(d.gain), '品質':d.quality, '費用削減見込':yen(d.saving)})));
  }
  wait.append(...(matters.length ? matters : [hint(o.current ? '既存個体の該当候補なし' : '資料不足のため未確認')]),
    hint('制度の正式採用とSLOTの追加範囲はCEO確認事項です。'));
  const people = panel('AI社員一覧　' + (o.day ? o.people.length + '個体' : unknown),
    hint('36職務は論理上の役割です。個体の記録は常時稼働を意味しません。業務評価は直近の完了4週間、適性は別の模擬試験です。'));
  const record = r => fold(r.date + '　' + r.job + '　' + r.division,
    pairs({'個体版':r.seat, '対象版':r.version, '実行':r.run, '証拠':r.ref, '監査証拠':r.proof,
      '評価・監査':[r.evaluator,r.auditor], '重大違反':r.serious, '指標':r.metrics,
      '採点内訳':r.points ? Object.fromEntries(o.axes.map((a,i) => [a,r.points[i]])) : '保留',
      '難度':r.context.difficulty, '規模':r.context.scale, '観測期間':r.context.window,
      '担当範囲':r.context.scope, '外部要因':r.context.external, '原因':r.lesson?.cause, '影響':r.lesson?.impact,
      '対処':r.lesson?.fix,'予防':r.lesson?.prevention,'再検査':r.lesson?.test}));
  people.append(paged(o.people,p => {
    const chart = div('aptitude', hint('模擬適性　0 ～ 100点 ／ 合否は規則・異常・引き継ぎも確認'));
    for (const d of o.cards) {
      const t = p.tests[d.id], name = d.id + '　' + d.name;
      chart.append(row(name, el('b',t?.passed ? 'ok' : 'tag',t ? t.score + '点　' + (t.passed ? '合格' : '不合格') : unknown)));
      if (t) chart.append(progress(t.score,100,name),hint('専門・遂行・正確性・改善・遵守　' + t.parts.join(' / ')));
    }
    return fold(row(div('',el('small','',p.division + '　' + p.level + '　' + p.track), p.uid + '　' + p.role),
      el('b','badge', (state.mode === '模擬' ? '模擬業務 ' : '実業務 ') + tally(p.latest))),
      pairs({'職位':o.levels[p.level], '兼務':p.joint, '専門能力':p.skills, '構成版':p.seat,
        '独立監査':p.audit ? (p.audit.clear ? '重大指摘なし' : '要確認') + ' ／ ' + p.audit.auditor + ' ／ ' + p.audit.proof : null,
        '次の判断':p.gate, '引継確認待ち':p.pending, '適性検査日':p.exam_date}), chart,
      fold('所属・職位と構成の履歴',...p.history.map(x => div('line',x.since + '　' + x.seat,
        pairs({'職務':x.role, '所属':x.division, '兼務':x.joint, '職位':[x.level,x.track],
          'モデル':x.model,'環境':x.environment,'指示版':x.prompt,
          ...(x.previous_audit ? {'当時の監査':x.previous_audit, '旧評価':x.archived.map(b => b.end + ' ' + tally(b))} : {})})))),
      fold('4週間ごとの評価',paged(p.blocks,b => div('line',b.start + ' ～ ' + b.end,
        pairs({'対象件数':b.count,'判定':tally(b),'項目平均':b.averages,'所見':b.reason})))),
      fold('業務・改善・監査履歴',paged(p.work,record)),
      fold('教育履歴',paged(p.training,t => div('line',t.date + '　' + t.ref,
        pairs({'条件':t.condition,'教育前':t.before,'教育後':t.after,'効果確認':t.effective})))));
  }));
  for (const t of o.trials) {
    wait.append(fold('新規職務の検証　' + t.uid + ' ／ ' + t.role,
      pairs({'既存職務の不足':t.gap, '模擬適性':Object.entries(t.tests).map(([k,v]) => k + ' ' + v.score + '点'),
        '監査証拠':t.proof, '配属案':t.targets.length ? t.targets : '保留', '決裁':'CEO承認が必要'})));
  }
  content.append(wait, people, panel('他の事業部で試せる教育候補',paged(o.lessons,t => fold(t.date + '　' + t.lesson.topic,
    pairs({'原因':t.lesson.cause,'予防':t.lesson.prevention,'条件':t.condition,'改善前':t.before,
      '改善後':t.after,'検証':t.lesson.test,'証拠':t.proof})))),
    panel('評価基準　' + o.policy, hint('各項目は配点 × 適合数 ÷ 確認母数の整数部分。未計測、独立確認3件未満は保留。'),
      fold('36職務の採点表',paged(o.rubric,r => fold(r.role + '　' + r.title,
        pairs({'成果物':r.product,'完了条件':r.acceptance,'指標':r.kpi}),
        pairs(Object.fromEntries(o.axes.map((k,i) => [k + ' ' + o.weights[i],r.checks[k]])))))),
      fold('6事業部の模擬課題',...o.cards.map(c => fold(c.name,
        pairs(Object.fromEntries(o.types.map((k,i) => [k,o.tasks[c.id][i]]))))))));
}
function org() {
  content.append(choices({roles:'職務', business:'事業部', talent:'人事'}, organizationPage, key => {
    organizationPage = key;
    show('org');
  }));
  if (organizationPage === 'business') return business();
  if (organizationPage === 'talent') return talent();
  const proposals = panel('配属と教育', hint('配属先は検証環境に限ります。本番権限は付与されません。'));
  if (!state.candidates.length) proposals.append(hint('候補はありません。'));
  for (const c of state.candidates) {
    const training = c.training || c.simulation;
    proposals.append(div('line', row(el('h3', '', c.name), el('span', 'badge', c.status)),
      pairs({'社員ID':c.id,'担当案':c.duty,'版':c.version,'模擬試験': training
        ? display(training.total) + '件中、教育前 ' + display(training.before) + '件 → 教育後 ' + display(training.after) + '件合格' : unknown}),
      training?.cause ? hint('改善前の問題　' + training.cause) : null,
      isWaiting(c) ? (state.protected ? hint(c.accept_ready ? '審査済み・署名決裁待ち' : '審査・復旧再照合待ち') : div('actions', c.accept_ready ? btn(actionNames.accept, () => ask('accept', c.id), 'primary') : hint('採用委員会の審査・対象版の確認待ち'),
        btn(actionNames.reject, () => ask('reject', c.id)))) : null,
      fold('履歴', eventList(state.events.filter(e => e.target === c.id)))));
  }
  const groups = new Map();
  for (const p of state.staff) {
    if (!groups.has(p.dept)) groups.set(p.dept, []);
    groups.get(p.dept).push(p);
  }
  const tree = div('tree');
  for (const [dept, members] of groups) {
    const heads = members.filter(p => !members.some(q => q.id === p.boss));
    tree.append(fold(row(div('', el('small', '', '報告先　' + display([...new Set(heads.map(h => h.boss))])), dept),
      el('span', 'tag', members.length + '役割' + (state.stops.includes(dept) ? '・停止中' : ''))),
      control(dept), div('tree', ...members.map(person))));
  }
  content.append(heading('AI組織', state.staff.length + 'の論理的役割 ／ 部門と社員ごとに停止できます。'),
    proposals, panel('組織図・社員台帳', el('b','kicker','CEO　人間'), tree));
}
function jobs() {
  const search = el('input'), filter = el('select'), count = hint(''), list = div('');
  search.type = 'search';
  search.placeholder = '業務ID・件名・担当を検索';
  search.setAttribute('aria-label', search.placeholder);
  filter.setAttribute('aria-label', '業務状態');
  for (const key of ['全件', '未完了', '完了']) filter.add(new Option(key, key));
  const items = [...openJobs(), ...state.jobs.filter(j => j.status === '完了')];
  function render() {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const j of items) {
      if (filter.value !== '全件' && (filter.value === '完了') !== (j.status === '完了')) continue;
      if (![j.id,j.owner,j.title].join(' ').toLowerCase().includes(query)) continue;
      list.append(fold(row(div('', el('small', '', j.priority + '　' + j.id + '　担当 ' + j.owner), j.title),
        el('span', j.priority === 'P0' ? 'tag high' : 'tag', j.status)),
        pairs({'次の作業':j.next, '期限':j.due, '進捗':j.stage,'完了条件':j.criterion,'司令塔の参考順位':j.triage,'先行業務':j.dependencies, '証拠・成果物':j.evidence, '台帳':j.source, '連携枠':j.slot}),
        j.status === '完了' ? null : div('', el('h3', '', '引き継ぎ'),
          pairs({'次担当候補':j.recipient, '制約':j.gate}),
          j.handover ? pairs({'確認済み':j.handover.done, '残件':j.handover.remaining,
            '関連記録':j.handover.ref, '課題':j.handover.issue, '承認待ち':j.handover.pending}) : null),
        eventList(state.events.filter(e => e.target === j.id))));
    }
    count.textContent = list.childElementCount + '件を表示 ／ 業務台帳 ' + items.length + '件';
  }
  search.oninput = filter.onchange = render;
  count.setAttribute('role', 'status');
  render();
  const todo = state.todo;
  content.append(heading('業務台帳', '検証の完了と元の業務の完了は別に判定します。',
    state.protected ? hint('保護台帳は参照専用。照合は専用端末で実施') : btn('手動で再照合', () => send('run', 'ALL', '手動再照合'), 'primary')),
    panel('正本TODO', pairs({'対象':todo.total, '完了':todo.done,
      '未完了': todo.total == null || todo.done == null ? null : todo.total - todo.done}, 'stats'),
    hint('正本と業務台帳には同じ案件が含まれるため、合算しません。')),
    panel('優先順位と工程',
      hint('引き継ぎ補足なし　' + display(state.continuity.missing) + '。記録は参照用です。実行前に承認範囲を照合してください。'),
      div('filters', search, filter), count, list));
}
function money() {
  const f = state.finance, p = f[period];
  const sales = Object.fromEntries(Object.entries(measures).map(([key, name]) => [name, yen(p[key])]));
  const totals = {...sales, '利益':yen(p.profit), '利益率':pct(p.margin), '前期の利益':yen(p.previous_profit), '利益の増減':yen(p.delta)};
  if (period === 'month') totals['目標達成率'] = pct(p.progress);
  const sources = p.sources.map(source => {
    const cost = ['infra','api','ai','expense'].includes(source.source);
    const fields = cost ? {'経費':yen(source.cost)} : {
      '売上':yen(source.sales), '確定収益':yen(source.confirmed), '未確定収益':yen(source.pending),
      '入金額':yen(source.deposit), '収益構成比':pct(source.share)};
    return fold(row(channel(source.source), el('span', 'badge', yen(cost ? source.cost : source.confirmed))), pairs(fields));
  });
  const evidence = paged([...f.observations].sort((a,b) => b.end.localeCompare(a.end)), o => {
    const scope = {life:'LIFE限定・集計外',partial:'途中経過・集計外'}[o.scope] || '全体';
    return div('line', row(el('b','',channel(o.source) + '　' + measures[o.kind]), yen(o.amount)),
      hint(o.start + ' 〜 ' + o.end + '　' + scope + '　' + o.id));
  });
  content.append(heading('財務', '事業のみを集計。投資口座は含みません。'),
    choices(periods, period, key => {period = key; show('money');}),
    panel(p.start === p.end ? p.start : p.start + ' 〜 ' + p.end,
      pairs(totals, 'stats'),
      hint('利益は確定収益から経費を差し引きます。未確認を0円に置き換えません。'),
      p.missing.length ? hint('利益の確定に必要な項目　' + p.missing.map(channel).join('、')) : null),
    div('split', panel('収益源別の確定額と経費', ...sources),
      panel('確認資料・全期間', evidence)),
    panel('月間利益の推移', hint('目標　月50万円以上を3か月連続'),
      div('history', ...f.history.map(m => div('', el('small','',m.start.slice(0,7)),
        el('b', '', yen(m.profit)), m.progress == null ? null : hint('達成率 ' + pct(m.progress)),
        progress(m.progress, 100, m.start.slice(0,7) + ' 達成率'))))));
}
function audit() {
  const stopped = state.stops.filter(target => target !== 'ALL');
  const audits = state.events.filter(e => e.action === '監査' || e.result === '失敗');
  const history = state.history;
  const precise = value => value.replace('T', ' ').replace(/[+]09:00$/, '');
  const windowNote = history
    ? precise(history.since) + ' 〜 ' + precise(history.observed_at) + '（日本時間）。記録のない予約は未確認です。'
    : '予約ごとの履歴は未取得です。';
  const slots = state.slots.map(s => {
    const c = history?.counts.find(x => x.slot === s.slot);
    const title = c ? c.expected ? '記録 ' + (c.expected - c.missing) + ' / ' + c.expected
      : '期間内の予約なし' : '履歴未取得';
    return fold(row(s.slot + '　' + s.name, el('span','tag',
      (s.enabled ? '有効' : '無効') + '・' + title)),
      pairs({'予定':s.schedule, '取得時の直近予約':jst(s.last),
        '記録上の状態':(runStatus[s.status] || unknown) + (c && s.last && !c.last ? '（期間外・集計対象外）' : '')}),
      c?.expected ? pairs({'期間内の予約':c.expected,'実行完了':c.completed,'更新なし':c.no_update,
        '実行中':c.in_progress,'失敗':c.failed,'未確認':c.unknown}) : null,
      c?.early ? hint('15分を超える早発 ' + c.early + '件。失敗以外は未確認として集計しました。') : null,
      c?.recent.length ? hint('失敗・実行中・未確認の予約（直近5件まで）') : null,
      ...(c?.recent || []).map(r => div('line', jst(r.time) + '　' + runStatus[r.status])));
  });
  content.append(heading('監査と安全管理', '停止・再開の対象はローカル検証のみです。', control('ALL')),
    panel('停止状況', hint('対象　' + display(state.stops.map(label))),
      div('actions', ...stopped.map(control))),
    panel('警告と未解決の問題', ...(state.alerts.length
      ? state.alerts.map(a => div('line warn', a)) : [hint('警告の記録はありません。')])),
    panel('既存の定期タスク', hint(windowNote),
      hint('予約の実行完了と、業務の成果や公開状況は別に確認します。'), ...slots),
    panel('監査と失敗の記録', eventList(audits)),
    panel('操作履歴', eventList(state.events)));
}
function show(next = page) {
  if (!state || busy || state.protected) return;
  page = next;
  for (const tab of document.querySelectorAll('nav button')) {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  content.replaceChildren();
  ({home, org, jobs, money, audit})[page]();
  if (state.recovery_pending) content.prepend(div('notice', '復元後の人事候補は保留中'));
  if (state.stops.length) content.prepend(div('notice', '停止中　' + state.stops.map(label).join(' ／ ')));
  if (!document.activeElement?.closest('nav')) content.focus({preventScroll: true});
  window.scrollTo(0, 0);
}

function ask(action, target) {
  if (!state || busy || state.protected) return;
  pending = {action, target};
  $('#dialog-name').textContent = actionNames[action] + '　' + label(target);
  $('#scope').textContent = ['accept','reject'].includes(action)
    ? '検証環境でのみ配属を判断します。本番の権限、契約、公開設定は変わりません。'
    : '対象はローカルの検証業務です。既存サービスと定期タスクは変わりません。' +
      (action === 'resume' ? ' 原因と復旧状況を確認し、CEOの判断で再開してください。' : '');
  $('#reason').value = $('#error').textContent = '';
  $('#confirm').textContent = actionNames[action];
  $('#confirm').className = action === 'stop' ? 'warn' : 'primary';
  modal.showModal();
}
function lock(active) {
  busy = active;
  document.querySelectorAll('button').forEach(b => b.disabled = active);
  $('#logout').disabled = active || !state;
}
async function refresh(message = '') {
  if (busy) return;
  lock(true);
  $('#notice').textContent = '確認中…';
  try {
    const response = await fetch('/state', {cache:'no-store'});
    if ([401,403].includes(response.status)) return location.replace('/');
    if (!response.ok) throw Error();
    state = await response.json();
    $('#stamp').replaceChildren(el('b','kicker',state.mode), ' ｜ 基準日 ' + state.as_of + ' ｜ 更新 ' + jst(state.updated) + ' JST');
    lock(false);
    show();
    $('#notice').textContent = message ? display(message) : '';
  } catch {
    state = null;
    content.replaceChildren();
    $('#stamp').textContent = '更新状況は未確認';
    $('#notice').textContent = '記録を取得できません。接続を確認し「最新を取得」を押してください。';
    lock(false);
  }
}
async function send(action, target, reason) {
  if (busy || !state || (state.protected && action !== "logout")) return;
  lock(true);
  try {
    const response = await fetch('/command', {
      method:'POST', headers:{'Content-Type':'application/json', 'X-CSRF':state.csrf},
      body: JSON.stringify({action, target, reason, revision:state.revision}),
    });
    if (response.status === 401 || (response.ok && action === 'logout')) return location.replace('/');
    if (!response.ok) {
      const error = await response.json();
      if (modal.open) modal.close();
      lock(false);
      return refresh('処理を確認できません。' + display(error.error));
    }
    if (modal.open) modal.close();
    lock(false);
    return refresh((actionNames[action] || '再照合') + 'の結果を取得しました。');
  } catch {
    if (modal.open) modal.close();
    lock(false);
    return refresh('操作結果は未確認です。重複操作の前に監査履歴を確認してください。');
  }
}
$('#decision').onsubmit = e => {
  e.preventDefault();
  const reason = $('#reason').value.trim();
  if (!reason) {
    $('#error').textContent = '理由を記入してください。';
    return;
  }
  send(pending.action, pending.target, reason);
};
$('#cancel').onclick = () => modal.close();
$('#logout').onclick = () => send('logout', 'ALL', 'ログアウト');
$('#refresh').onclick = () => refresh();
document.querySelectorAll('nav button').forEach(tab => tab.onclick = () => show(tab.dataset.page));
// Revalidate the session and revision before a restored tab can act on an old decision.
window.addEventListener('pagehide', () => {
  modal.close();
  pending = state = null;
  content.replaceChildren();
  $('#stamp').textContent = $('#notice').textContent = $('#reason').value = '';
});
window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
refresh();
