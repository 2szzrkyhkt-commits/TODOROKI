import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTreasury10YYield as parse, fetchTreasury10YYield } from '../../equity/treasury-10y.js';
import { treasuryYieldApi } from '../../equity/treasury-10y-api.js';

// Synthetic observations only. No network or access to a live database.
const now = () => new Date('2026-11-22T00:00:00.000Z');
const series = rows => ['observation_date,DGS10', ...rows, ''].join('\n');
const latest = '2026-11-19,5.04';
const prior = '2026-11-18,4.99';
const missing = '2026-11-20,.';
const future = '2099-01-03,5.06';
function* permutations(rows) {
  if (!rows.length) yield [];
  for (const [i, row] of rows.entries()) {
    for (const rest of permutations(rows.filter((_, j) => i !== j))) yield [row, ...rest];
  }
}

test('latest and previous use distinct calendar dates across all 120 permutations', () => {
  let checked = 0;
  for (const rows of permutations([prior, missing, latest, prior, future])) {
    const result = parse(series(rows), now());
    assert.equal(result.observationDate, '2026-11-19');
    assert.equal(result.annualPercent, 5.04);
    assert.deepEqual(result.previous, {
      observationDate: '2026-11-18', annualPercent: 4.99, annualDecimal: 4.99 / 100
    });
    checked++;
  }
  assert.equal(checked, 120);
});

test('invalid days, numbers, extra columns and out-of-range yields cannot become the latest', () => {
  const rows = ['2026-09-31,4', '2026-02-29,6', '0000-01-01,2', '2026-11-23,5.01'];
  for (const rate of ['0', '-1', '100', '0x05', '2e0', 'Infinity', 'NaN', '', '.', '2,9']) {
    rows.push('2026-11-21,' + rate);
  }
  assert.equal(parse(series(rows), now()), null);
  const one = parse('DATE,DGS10\r\n2024-02-29,3.57\r\n2024-02-29,3.570\r\n', now());
  assert.equal(one.observationDate, '2024-02-29');
  assert.equal(one.previous, null);
  assert.equal(parse(series(['1900-02-29,4', '2025-00-01,2', '2025-13-01,5']), now()), null);
  assert.equal(parse(series(['2000-02-29,4']), now()).observationDate, '2000-02-29');
});

test('a conflict on either selected day fails closed, an older conflict has no effect', () => {
  for (const date of ['2026-11-18','2026-11-19']) {
    for (const rows of permutations([prior, latest, date + ',4.44'])) {
      assert.equal(parse(series(rows), now()), null);
    }
  }
  const earlier = ['2025-02-28,4', '2025-02-28,8'];
  for (const rows of permutations([prior, latest, ...earlier])) {
    assert.deepEqual(parse(series(rows), now()), parse(series([latest, prior]), now()));
  }
});

test('the supplied UTC fetch clock controls the cutoff, including midnight', async () => {
  const csv = series([prior,latest]);
  const fetchLocal = async () => new Response(csv);
  const before = await fetchTreasury10YYield(fetchLocal, () => new Date('2026-11-18T23:59:59.999Z'));
  assert.equal(before.observationDate, '2026-11-18');
  assert.equal(before.previous, null);
  const after = await fetchTreasury10YYield(fetchLocal, () => new Date('2026-11-19T00:00:00Z'));
  assert.equal(after.observationDate, '2026-11-19');
  assert.equal(after.previous.observationDate, '2026-11-18');
});

function database(stored) {
  const writes = [];
  return { writes, prepare(sql) {
    return { bind() { return this; }, async first() { return stored; },
      async run() { writes.push(sql); return {}; } };
  } };
}
const fallback = { observation_date: '2026-11-18', annual_percent: 4.99,
  last_successful_fetch_at: '2026-11-19T02:00:00.000Z' };
const request = { method: 'GET', headers: new Headers() };

test('an ambiguous upstream result leaves the saved rate intact and only serves a valid fallback', async () => {
  const db = database(fallback);
  const response = await treasuryYieldApi(request, { DB: db },
    async () => new Response(series([latest,'2026-11-19,5.12'])), now);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.status, 'stale');
  assert.equal(data.date, fallback.observation_date);
  assert.equal(data.previous, null);
  assert.equal(data.percent, fallback.annual_percent);
  assert.ok(db.writes.every(sql => !/INSERT.*treasury_dgs10_(history|state)/i.test(sql)));
});

test('unavailable if saved observation is invalid, future at retrieval, or future at original save', async () => {
  for (const changes of [{observation_date: '2026-11-20'}, {observation_date: '2026-02-30'},
    {observation_date: '2099-01-01'}, {annual_percent: 100}, {annual_percent: 0},
    {last_successful_fetch_at:'wrong'}, {last_successful_fetch_at:'2026-11-18'},
    {last_successful_fetch_at:'2026-02-30T00:00:00.000Z'}, {last_successful_fetch_at:'2026-11-18 (memo)'}, {last_successful_fetch_at:'2026-11-23T05:00:00.000Z'}]) {
    const db = database({...fallback,...changes});
    const response = await treasuryYieldApi(request, { DB: db }, async () => new Response(series([future])), now);
    const data = await response.json();
    assert.equal(response.status, 503);
    assert.equal(data.status, 'unavailable');
    assert.equal(data.percent, null);
    assert.equal(data.date, null);
    assert.equal(data.historySaved, false);
    assert.equal('source' in data, false);
  }
});

test('SQLite keeps a newer saved date through an older feed and a subsequent outage', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try {
    const DB = { prepare(sql) {
      const statement = db.prepare(sql);
      let params = [];
      return {
        bind(...args) { params = args; return this; },
        async first() { return statement.get(...params); },
        async run() { return { meta: statement.run(...params) }; }
      };
    } };
    const get = async rows => (await treasuryYieldApi(request, { DB },
      async () => new Response(series(rows)), now)).json();
    const first = await get([prior, latest]);
    assert.equal(first.historySaved, true);
    assert.equal(first.status, 'current');
    for (const rows of [[prior, future], [missing], [future]]) {
      const result = await get(rows);
      assert.equal(result.status, 'stale');
      assert.equal(result.date, '2026-11-19');
      assert.equal(result.percent, 5.04);
      assert.equal(result.previous, null);
    }
    assert.equal(db.prepare('SELECT error_code FROM treasury_dgs10_fetch_failures').get().error_code,
      'older_observation');
    const conflict = await get(['2026-11-19,5.01']);
    assert.equal(conflict.status, 'stale');
    assert.equal(conflict.percent, 5.04);
    const replacement = await (await treasuryYieldApi(request, {DB},
      async()=>new Response(series(['2026-11-19,5.01'])),()=>new Date('2026-11-22T00:01:00.000Z'))).json();
    assert.equal(replacement.percent, 5.01);
    assert.equal(replacement.status, 'current');
    db.prepare('UPDATE treasury_dgs10_state SET last_successful_fetch_at=?,last_attempt_at=?')
      .run(now().toISOString(),now().toISOString());
    const futureStamp = '9999-01-01T02:00:00.000Z';
    for (const invalid of ['9999-01-01', '2026-11-19']) {
      db.prepare('UPDATE treasury_dgs10_state SET observation_date=?,last_successful_fetch_at=?')
        .run(invalid, futureStamp);
      assert.equal((await get([latest])).historySaved, true);
      assert.equal((await get([missing])).date, '2026-11-19');
    }
    // Previously accepted bad data must not keep a valid observation out.
    for (const invalid of ['2099-03-01', '2026-02-30', 'invalid']) {
      db.prepare('UPDATE treasury_dgs10_state SET observation_date=?').run(invalid);
      assert.equal((await get([missing])).status, 'unavailable');
      assert.equal((await get([latest])).status, 'current');
      assert.equal((await get([missing])).date, '2026-11-19');
    }
  } finally {
    db.close();
  }
});
