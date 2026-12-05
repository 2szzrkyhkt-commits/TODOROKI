import assert from 'node:assert/strict';
import test from 'node:test';
import {compareTraffic} from './traffic-comparison.mjs';

const shift = (date, n) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
function fixture(source = 'ga4') {
  const rows = Array.from({length: 57}, (_, i) => ({date: shift('2026-12-05', i - 28),
    ...(source === 'ga4' ? {pageViews: i < 28 ? 10 : 20, sessionStarts: 5, googleOrganicSessionStarts: 2} :
      {clicks: 1, impressions: 10, position: 10})}));
  return {deploymentAt: '2026-12-05T12:00:00Z', series: [{source, property: 'fixture-property',
    timezone: 'UTC', filters: {}, scope: 'site', aggregation: 'date', finalThrough: '2027-01-02', rows}]};
}
const windows = input => compareTraffic(input).series[0].before_after.windows;

test('unpublished input never computes an intervention window or effect', () => {
  const input = fixture(); input.deploymentAt = null;
  assert.deepEqual(compareTraffic(input).series[0].before_after,
    {status: 'awaiting_deployment', deploymentDate: null, windows: []});
});

test('7, 14 and 28 complete days exclude the deployment day from both windows', () => {
  const input = fixture();
  input.series[0].rows.find(row => row.date === '2026-12-05').pageViews = 999999;
  const result = windows(input);
  for (const [index, days] of [7, 14, 28].entries()) {
    assert.equal(result[index].days, days);
    assert.equal(result[index].before.start, shift('2026-12-05', -days));
    assert.equal(result[index].before.end, '2026-12-04');
    assert.equal(result[index].after.start, '2026-12-06');
    assert.equal(result[index].after.end, shift('2026-12-05', days));
    assert.equal(result[index].before.metrics.pageViews, days * 10);
    assert.equal(result[index].after.metrics.pageViews, days * 20);
    assert.equal(result[index].changes.pageViews.percentChange, 100);
  }
});

test('deployment date uses each source timezone, not the machine timezone', () => {
  const input = fixture(); input.deploymentAt = '2026-12-05T00:30:00Z';
  input.series[0].timezone = 'America/Los_Angeles';
  input.series.push({...input.series[0], timezone: 'Asia/Tokyo'});
  const result = compareTraffic(input);
  assert.equal(result.series[0].before_after.deploymentDate, '2026-12-04');
  assert.equal(result.series[1].before_after.deploymentDate, '2026-12-05');
});

test('pending final data is distinct from a missing recorded day', () => {
  const input = fixture(); input.series[0].finalThrough = '2026-12-11';
  input.series[0].rows = input.series[0].rows.filter(row => row.date !== '2026-12-02');
  const window = windows(input)[0];
  assert.equal(window.before.status, 'missing_data');
  assert.deepEqual(window.before.missingDates, ['2026-12-02']);
  assert.equal(window.before.metrics, null);
  assert.equal(window.after.status, 'awaiting_final_data');
  assert.equal(window.after.finalized, false);
  assert.equal(window.changes, null);
});

test('a finalized 7-day window does not imply finalized 14 and 28-day windows', () => {
  const input = fixture(); input.series[0].finalThrough = '2026-12-12';
  assert.deepEqual(windows(input).map(window => window.status), ['ready', 'pending_data', 'pending_data']);
  input.series[0].finalThrough = null;
  assert.ok(windows(input).every(window => window.before.status === 'awaiting_final_data'));
});

test('null and absent metrics remain missing, never become zero', () => {
  for (const replacement of [null, undefined]) {
    const input = fixture(); input.series[0].rows.find(row => row.date === '2026-12-01').sessionStarts = replacement;
    const window = windows(input)[0];
    assert.deepEqual(window.before.missingMetrics, [{date: '2026-12-01', metric: 'sessionStarts'}]);
    assert.equal(window.before.metrics, null);
    assert.equal(window.changes, null);
  }
});

test('a zero baseline has a numeric absolute difference but no fabricated percent', () => {
  const input = fixture();
  for (const row of input.series[0].rows) if (row.date < '2026-12-05') row.pageViews = 0;
  assert.deepEqual(windows(input)[0].changes.pageViews, {absoluteChange: 140, percentChange: null, status: 'zero_baseline'});
});

test('GSC CTR is recomputed from sums and position is weighted by impressions', () => {
  const input = fixture('gsc');
  Object.assign(input.series[0].rows.find(row => row.date === '2026-11-28'), {clicks: 10, impressions: 100, position: 30});
  const before = windows(input)[0].before.metrics;
  assert.equal(before.clicks, 16);
  assert.equal(before.impressions, 160);
  assert.equal(before.ctr, 0.1);
  assert.equal(before.position, 22.5);
});

test('explicit GSC zero-impression days do not require or fabricate a rank', () => {
  const input = fixture('gsc');
  input.series[0].rows.forEach(row => Object.assign(row, {clicks: 0, impressions: 0, position: null}));
  const window = windows(input)[0];
  assert.equal(window.status, 'ready');
  assert.deepEqual(window.before.metrics, {clicks: 0, impressions: 0, ctr: null, position: null});
  assert.equal(window.changes.position.status, 'undefined_metric');
});

test('duplicate days, invalid dates and nonfinite/negative metrics are rejected', () => {
  const duplicate = fixture(); duplicate.series[0].rows.push({...duplicate.series[0].rows[0]});
  assert.throws(() => compareTraffic(duplicate), /duplicate date/);
  for (const bad of [null, '2026-02-30', '2026-12-01T12:00:00Z']) {
    const input = fixture(); input.series[0].rows[0].date = bad;
    assert.throws(() => compareTraffic(input), /real YYYY-MM-DD/);
  }
  for (const bad of [NaN, Infinity, -1, '2']) {
    const input = fixture(); input.series[0].rows[0].pageViews = bad;
    assert.throws(() => compareTraffic(input), /finite nonnegative number/);
  }
});

test('metric constraints and summation overflow are rejected', () => {
  const ga4 = fixture(); ga4.series[0].rows[0].googleOrganicSessionStarts = 6;
  assert.throws(() => compareTraffic(ga4), /organic session starts exceed/);
  const gsc = fixture('gsc'); gsc.series[0].rows[0].clicks = 11;
  assert.throws(() => compareTraffic(gsc), /clicks exceed/);
  const overflow = fixture(); overflow.series[0].rows.forEach(row => { row.pageViews = 1e308; });
  assert.throws(() => compareTraffic(overflow), /finite numeric range/);
});

test('sessions, users and extra dimensions cannot be passed off as additive date metrics', () => {
  for (const key of ['sessions', 'googleOrganicSessions', 'activeUsers', 'totalUsers', 'page', 'query', 'hostname']) {
    const input = fixture(); input.series[0].rows[0][key] = 1;
    assert.throws(() => compareTraffic(input), /unique users and extra dimensions/);
  }
  const input = fixture(); input.series[0].aggregation = 'date,page';
  assert.throws(() => compareTraffic(input), /date only/);
});

test('page reports require a single page and are never combined into site totals', () => {
  const input = fixture(); input.series[0].scope = 'page';
  assert.throws(() => compareTraffic(input), /one fixed page/);
  input.series[0].page = '/example';
  input.series.push({...input.series[0], page: '/another'});
  const result = compareTraffic(input);
  assert.equal(result.series.length, 2);
  assert.equal(result.series[0].page, '/example');
  assert.equal(result.series[1].page, '/another');
  assert.equal(result.series[0].before_after.windows[0].before.metrics.sessionStarts, 35);
  assert.equal(result.totals, undefined);
});

test('properties and filters remain separate; definitions and annotations accompany changes', () => {
  const input = fixture();
  input.annotations = [{date: '2026-12-05', kind: 'metric_definition_change', note: 'Synthetic metric definition changed.'}];
  input.series.push({...input.series[0], property: 'other-property', filters: {country: 'jpn'}});
  const result = compareTraffic(input);
  assert.equal(result.series.length, 2);
  assert.deepEqual(result.series[1].filters, {country: 'jpn'});
  const window = result.series[0].before_after.windows[0];
  assert.equal(window.comparability, 'metric_definition_changed');
  assert.deepEqual(window.annotations, input.annotations);
  assert.equal(window.causalAttribution, 'not_established');
  assert.equal(result.metricDefinitions.ga4.pageViews, 'screen_page_views');
});

test('publication timestamps and source metadata must be explicit and valid', () => {
  for (const bad of [undefined, '2026-12-05', '2026-12-05T12:00:00', '2026-02-30T12:00:00Z']) {
    const input = fixture(); input.deploymentAt = bad;
    assert.throws(() => compareTraffic(input));
  }
  const input = fixture(); input.deploymentAt = null; input.series[0].timezone = 'Not/AZone';
  assert.throws(() => compareTraffic(input), /time zone/i);
});
