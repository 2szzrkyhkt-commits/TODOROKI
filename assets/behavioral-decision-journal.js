(() => {
  'use strict';

  const root = document.querySelector('[data-decision-journal]');
  if (!root) return;

  const storageKey = 'todoroki.behavioral-decision-journal.v1';
  const form = root.querySelector('[data-journal-form]');
  const list = root.querySelector('[data-journal-list]');
  const status = root.querySelector('[data-journal-status]');
  const exportButton = root.querySelector('[data-journal-export]');
  const clearButton = root.querySelector('[data-journal-clear]');
  const dateInput = form.querySelector('[name="date"]');
  let records = [];
  let storageAvailable = true;

  function localDate() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function text(value, limit = 1000) {
    return typeof value === 'string' ? value.slice(0, limit) : '';
  }

  function load() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      records = parsed.slice(0, 50).filter(item => item && typeof item === 'object').map(item => ({
        id: text(item.id, 80),
        date: text(item.date, 10),
        topic: text(item.topic, 120),
        choice: text(item.choice, 40),
        emotion: text(item.emotion, 40),
        cues: Array.isArray(item.cues) ? item.cues.map(value => text(value, 40)).slice(0, 5) : [],
        supporting: text(item.supporting),
        opposing: text(item.opposing),
        reconsider: text(item.reconsider),
        reviewDate: text(item.reviewDate, 10),
        reviewNote: text(item.reviewNote),
        reviewedAt: text(item.reviewedAt, 10)
      })).filter(item => item.id);
    } catch {
      storageAvailable = false;
    }
  }

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(records.slice(0, 50)));
      storageAvailable = true;
      return true;
    } catch {
      storageAvailable = false;
      return false;
    }
  }

  function appendText(parent, tag, value, className) {
    if (!value) return;
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = value;
    parent.append(element);
  }

  function sendMetric(event, name) {
    if (!event.isTrusted || navigator.globalPrivacyControl === true || typeof window.gtag !== 'function') return;
    window.gtag('event', name);
  }

  function render() {
    list.replaceChildren();
    exportButton.disabled = records.length === 0;
    clearButton.disabled = records.length === 0;

    for (const record of records) {
      const item = document.createElement('li');
      item.className = 'journal-record';
      const heading = document.createElement('h3');
      heading.textContent = `${record.date || '日付未設定'}｜${record.topic || '判断メモ'}｜${record.choice || '選択未設定'}`;
      item.append(heading);
      appendText(item, 'p', record.emotion ? `その時の気持ち：${record.emotion}` : '');
      appendText(item, 'p', record.cues.length ? `点検した視点：${record.cues.join('、')}` : '');
      appendText(item, 'p', record.supporting ? `判断を支える材料：${record.supporting}` : '');
      appendText(item, 'p', record.opposing ? `反対材料：${record.opposing}` : '');
      appendText(item, 'p', record.reconsider ? `考えを見直す条件：${record.reconsider}` : '');
      appendText(item, 'p', record.reviewDate ? `振り返り予定：${record.reviewDate}` : '');

      const reviewLabel = document.createElement('label');
      reviewLabel.textContent = '結果・気づき（後日追記）';
      const reviewInput = document.createElement('textarea');
      reviewInput.rows = 3;
      reviewInput.maxLength = 1000;
      reviewInput.value = record.reviewNote;
      reviewInput.setAttribute('aria-label', `${record.topic || '判断メモ'}の結果・気づき`);
      reviewLabel.append(reviewInput);
      item.append(reviewLabel);

      const actions = document.createElement('div');
      actions.className = 'journal-actions';
      const saveReview = document.createElement('button');
      saveReview.type = 'button';
      saveReview.textContent = '振り返りを保存';
      saveReview.addEventListener('click', event => {
        record.reviewNote = reviewInput.value.trim();
        record.reviewedAt = localDate();
        persist();
        status.textContent = storageAvailable ? '振り返りをこの端末に保存しました。' : '端末には保存できませんでした。書き出しで記録を残してください。';
        sendMetric(event, 'be_decision_journal_review');
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'journal-secondary';
      remove.textContent = 'この記録を削除';
      remove.addEventListener('click', () => {
        records = records.filter(candidate => candidate.id !== record.id);
        persist();
        render();
        status.textContent = storageAvailable ? '記録を削除しました。' : 'この画面から記録を削除しました。';
      });
      actions.append(saveReview, remove);
      item.append(actions);
      if (record.reviewedAt) appendText(item, 'p', `最終振り返り：${record.reviewedAt}`, 'journal-meta');
      list.append(item);
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (records.length >= 50) {
      status.textContent = '保存できる記録は50件までです。不要な記録を書き出すか削除してください。';
      return;
    }
    const data = new FormData(form);
    const record = {
      id: typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      date: text(data.get('date'), 10),
      topic: text(data.get('topic'), 120).trim(),
      choice: text(data.get('choice'), 40),
      emotion: text(data.get('emotion'), 40),
      cues: data.getAll('cue').map(value => text(value, 40)).slice(0, 5),
      supporting: text(data.get('supporting')).trim(),
      opposing: text(data.get('opposing')).trim(),
      reconsider: text(data.get('reconsider')).trim(),
      reviewDate: text(data.get('reviewDate'), 10),
      reviewNote: '',
      reviewedAt: ''
    };
    records.unshift(record);
    persist();
    render();
    form.reset();
    dateInput.value = localDate();
    status.textContent = storageAvailable ? '記録をこの端末に保存しました。入力内容は送信されません。' : 'この画面に記録を表示しましたが、端末には保存できませんでした。書き出しで記録を残してください。';
    sendMetric(event, 'be_decision_journal_save');
    list.scrollIntoView({block:'nearest'});
  });

  exportButton.addEventListener('click', () => {
    if (!records.length) return;
    const blob = new Blob([JSON.stringify({format:'todoroki-decision-journal-v1', exportedAt:new Date().toISOString(), records}, null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'todoroki-decision-journal.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  clearButton.addEventListener('click', () => {
    if (!records.length || !window.confirm('この端末に保存した判断記録をすべて削除しますか？')) return;
    records = [];
    try { localStorage.removeItem(storageKey); storageAvailable = true; }
    catch { storageAvailable = false; }
    render();
    status.textContent = storageAvailable ? 'この端末の判断記録を削除しました。' : '表示中の記録を消去しました。端末の保存領域から削除できたか確認できません。';
  });

  dateInput.value = localDate();
  load();
  render();
  if (!storageAvailable) status.textContent = 'このブラウザでは保存領域を利用できません。入力内容を書き出して保管できます。';
})();
