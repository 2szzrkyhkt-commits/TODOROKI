import {KINDS, STATES, SUBJECTS} from './tax-public-labels.mjs';
export {KINDS, STATES, SUBJECTS};
export const MAX_ROWS = 8000;
export const MAX_BYTES = 4 * 1024 * 1024;

function date(value, timestamp = false) {
  const pattern = timestamp ? /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/ : /^\d{4}-\d{2}-\d{2}$/;
  return typeof value === 'string' && pattern.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value.slice(0, 10) ? value : null;
}

export function publicRow(row) {
  if (!row || !Object.hasOwn(KINDS, row.kind) || typeof row.title !== 'string' ||
      !row.title.trim() || row.title.length > 300 || /[\p{Cc}<>]|(?:https?:|www\.)/iu.test(row.title) ||
      !Array.isArray(row.subjects) || !row.subjects.length || row.subjects.some(s => !SUBJECTS.includes(s))) return null;
  const checked = date(row.checked, true);
  if (!checked) return null;
  const result = {kind: row.kind, title: row.title.trim(), subjects: [...new Set(row.subjects)], checked};
  if (row.kind === 'law') {
    if (typeof row.number !== 'string' || !/^[A-Za-z0-9_]{15,80}$/.test(row.number) || !STATES.includes(row.state)) return null;
    Object.assign(result, {number: row.number, state: row.state, promulgated: date(row.promulgated), effective: date(row.effective)});
  }
  return result;
}

export function publicMetadata(value) {
  if (!value || !Array.isArray(value.rows) || value.rows.length > MAX_ROWS || !date(value.updated, true)) throw Error('invalid_catalog');
  const rows = value.rows.map(publicRow);
  if (rows.some(row => !row)) throw Error('invalid_catalog');
  // Several archived editions can each have been current when first collected.
  // An ambiguous group cannot establish a unique current edition today.
  const groups = new Map();
  const asOf = new Date(Date.parse(value.updated) + 9 * 3600000).toISOString().slice(0, 10);
  for (const row of rows) {
    if (row.kind !== 'law') continue;
    const law = row.number.split('_')[0];
    if (!groups.has(law)) groups.set(law, []);
    groups.get(law).push(row);
  }
  const current = '現行版（公式区分）';
  for (const [law, group] of groups) {
    const claimed = group.filter(r => r.state === current);
    const inconsistent = !/^[A-Z0-9]{15}$/.test(law) || group.some(r =>
      !r.effective || r.number.split('_')[1] !== r.effective.replaceAll('-', ''));
    for (const row of claimed) {
      if (inconsistent || row.effective > asOf) row.state = '施行日未確認';
      else if (claimed.length > 1 || group.some(r =>
        r !== row && r.effective >= row.effective && r.effective <= asOf)) {
        row.state = '施行日到来・現行性未確認';
      }
    }
  }
  return {updated: value.updated, rows};
}
