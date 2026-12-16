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
    return next;
  }
  content.append(heading('経営概況', stopped ? '全体停止中' : state.stops.length ? '一部停止中' : 'ローカル検証環境', control('ALL')),
    div('split', revenue, ops), div('split', top, checks), meetingNotes());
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
    pairs({'社員ID':p.id, '役職':p.title, '上司':p.boss,'担当業務':p.duty,'目標':p.goal,'KPI':p.kpi,'実行予定':p.schedule,'連携枠':p.slot,
      '手段':p.tools,'参照範囲':p.data,'権限':p.permissions,'禁止事項':p.forbidden,'承認事項':p.approvals,
      'プロンプト版':p.version,'指示':p.prompt,'実行回数':p.runs,'失敗':p.failures,'費用':yen(p.cost),
      '評価':p.score == null ? '評価保留' : p.grade + '　' + p.score + '点'}),
    p.reason ? hint(p.reason) : null,
    control(p.id),
    fold('業務・教育履歴', eventList(state.events.filter(e => e.actor === p.id || e.target === p.id))));
}
function org() {
  const proposals = panel('配属と教育', hint('配属先は検証環境に限ります。本番権限は付与されません。'));
  if (!state.candidates.length) proposals.append(hint('候補はありません。'));
  for (const c of state.candidates) {
    const training = c.training || c.simulation;
    proposals.append(div('line', row(el('h3', '', c.name), el('span', 'badge', c.status)),
      pairs({'社員ID':c.id,'担当案':c.duty,'版':c.version,'模擬試験': training
        ? display(training.total) + '件中、教育前 ' + display(training.before) + '件 → 教育後 ' + display(training.after) + '件合格' : unknown}),
      training?.cause ? hint('改善前の問題　' + training.cause) : null,
      isWaiting(c) ? div('actions', btn(actionNames.accept, () => ask('accept', c.id), 'primary'),
        btn(actionNames.reject, () => ask('reject', c.id))) : null,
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
    proposals, panel('組織図・社員台帳', el('b','kicker','CEO　人間'), tree,
      btn('税法部門の兼務を確認', () => show('tax'))));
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
        eventList(state.events.filter(e => e.target === j.id))));
    }
    count.textContent = list.childElementCount + '件を表示 ／ 業務台帳 ' + items.length + '件';
  }
  search.oninput = filter.onchange = render;
  count.setAttribute('role', 'status');
  render();
  const todo = state.todo;
  content.append(heading('業務台帳', '検証の完了と元の業務の完了は別に判定します。',
    btn('手動で再照合', () => send('run', 'ALL', '手動再照合'), 'primary')),
    panel('正本TODO', pairs({'対象':todo.total, '完了':todo.done,
      '未完了': todo.total == null || todo.done == null ? null : todo.total - todo.done}, 'stats'),
    hint('正本と業務台帳には同じ案件が含まれるため、合算しません。')),
    panel('優先順位と工程', div('filters', search, filter), count, list));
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
function tax() {
  const report = state.tax;
  const names = {
    taxes: '税目収録率', laws: '法令収録率', articles: '条文収録率', circulars: '通達収録率',
    ordinances: '自治体条例収録率', past_laws: '過去法令収録率', calculations: '計算機能実装率',
    reliefs: '控除・特例対応率', tests: 'テスト合格率', audits: '独立監査合格率',
    defects: '未解決不具合', missing: '未取得資料',
  };
  const number = v => Number.isSafeInteger(v) ? v.toLocaleString('ja-JP') : unknown;
  const delta = v => v == null ? '比較なし' : (v > 0 ? '+' : '') + number(v) + '件';
  const observed = report?.observations || [];
  const signals = report?.signals || [];
  const updated = report ? '集計の最終更新　' + jst(report.as_of) + ' JST' : '集計は未取得です。';
  content.append(heading('税法部門 ｜ 日本版', updated, el('span', 'tag high', '海外展開は保留')),
    hint('全国の母数が未確定の項目は率を保留します。保存した版数・資料数は網羅率の分子に含めません。'));
  if (signals.length) content.append(panel('変動・要確認事項', paged(signals, s => div('line warn', s))));
  if (observed.length) content.append(panel('原資料の観測値', div('tax-grid', ...observed.map(r =>
    div('line', el('h3', '', r.label), row(el('b', '', number(r.count)), hint('前回比　' + delta(r.delta))))))));
  const metrics = new Map((report?.metrics || []).map(m => [m.id, m]));
  content.append(panel('収録範囲と品質', div('tax-grid', ...Object.entries(names).map(([id, name]) => {
    const m = metrics.get(id);
    const countOnly = ['defects','missing'].includes(id);
    const value = countOnly ? number(m?.count) : pct(m?.percent);
    const passed = ['tests','audits'].includes(id);
    const format = countOnly ? null : row(hint((passed ? '合格' : '対応済み') + ' ／ 対象総数'),
      el('b', '', number(m?.count) + ' ／ ' + number(m?.total)));
    return div('line', row(el('h3', '', name), el('b', 'badge', value)), format,
      m && m.label !== name && !name.startsWith(m.label) ? hint('対象　' + m.label) : null,
      hint('前回比　' + delta(m?.delta)), hint(m?.state || '資料未取得'));
  }))), panel('税法部門の担当', hint('既存の担当者が12職務を兼務します。独立品質監査はCEO直属です。'),
    ...state.tax_roles.map(r => fold(row(r.title, el('span', 'tag', r.status)),
      pairs({'担当': r.owner, '本務の報告先': r.boss, '連携枠': r.slot, '役割': r.duty}))),
    btn('組織と停止状態を確認', () => show('org'))));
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
  if (!state || busy) return;
  page = next;
  for (const tab of document.querySelectorAll('nav button')) {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  content.replaceChildren();
  ({home, org, jobs, money, tax, audit})[page]();
  if (state.stops.length) content.prepend(div('notice', '停止中　' + state.stops.map(label).join(' ／ ')));
  if (!document.activeElement?.closest('nav')) content.focus({preventScroll: true});
  window.scrollTo(0, 0);
}

function ask(action, target) {
  if (!state || busy) return;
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
  if (busy || !state) return;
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
