import { fetchTreasury10YYield, validObservationDate } from './treasury-10y.js';

import { fetchCanonicalTreasury, TreasuryFeedError } from './treasury-common-feed.js';

const allowedOrigins = new Set([
  'https://todoroki-equity-lab.easysquid66.chatgpt.site',
  'https://todoroki-us-equity-lab.easysquid66.chatgpt.site'
]);
const schema = `CREATE TABLE IF NOT EXISTS treasury_dgs10_history (
  observation_date TEXT NOT NULL,
  annual_percent REAL NOT NULL CHECK (annual_percent > 0 AND annual_percent < 100),
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (observation_date, annual_percent)
);
CREATE TABLE IF NOT EXISTS treasury_dgs10_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  observation_date TEXT NOT NULL,
  annual_percent REAL NOT NULL CHECK (annual_percent > 0 AND annual_percent < 100),
  last_successful_fetch_at TEXT NOT NULL,
  last_attempt_at TEXT NOT NULL,
  status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS treasury_dgs10_fetch_failures (
  attempted_at TEXT PRIMARY KEY,
  error_code TEXT NOT NULL
)`;
const ready = new WeakMap();

function responseHeaders(origin) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff'
  });
  if (origin && allowedOrigins.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    headers.set('Access-Control-Max-Age', '600');
  }
  return headers;
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: responseHeaders(origin) });
}

async function ensureHistory(db) {
  if (!db) return;
  let pending = ready.get(db);
  if (!pending) {
    pending = Promise.all(schema.split(';').filter(x=>x.trim()).map(sql=>db.prepare(sql).run()))
      .catch(error => { ready.delete(db); throw error; });
    ready.set(db, pending);
  }
  await pending;
}

async function saveObservation(db, current, canonical = false, attemptedAt = current.fetchedAt) {
  if (!db) return false;
  await ensureHistory(db);
  const history = db.prepare(`INSERT OR IGNORE INTO treasury_dgs10_history
    (observation_date, annual_percent, fetched_at) VALUES (?, ?, ?)`)
    .bind(current.observationDate, current.annualPercent, current.fetchedAt);
  if (!canonical) await history.run();
  // Use one conditional state write. A late response must not roll back a newer
  // observation. A persisted future/invalid observation must not block recovery.
  const state = db.prepare(`INSERT INTO treasury_dgs10_state
    (id, observation_date, annual_percent, last_successful_fetch_at, last_attempt_at, status)
    VALUES (1, ?, ?, ?, ?, 'current')
    ON CONFLICT(id) DO UPDATE SET observation_date=excluded.observation_date,
      annual_percent=excluded.annual_percent, last_successful_fetch_at=excluded.last_successful_fetch_at,
      last_attempt_at=MAX(treasury_dgs10_state.last_attempt_at,excluded.last_attempt_at), status='current'
    WHERE excluded.observation_date > treasury_dgs10_state.observation_date
       OR (excluded.observation_date = treasury_dgs10_state.observation_date
           AND (excluded.last_successful_fetch_at > treasury_dgs10_state.last_successful_fetch_at
             OR (excluded.last_successful_fetch_at = treasury_dgs10_state.last_successful_fetch_at
                 AND excluded.annual_percent = treasury_dgs10_state.annual_percent)))
       OR treasury_dgs10_state.observation_date > substr(treasury_dgs10_state.last_successful_fetch_at,1,10)
       OR substr(treasury_dgs10_state.last_successful_fetch_at,1,10) > date('now')
       OR date(treasury_dgs10_state.observation_date,'+0 days') IS NOT treasury_dgs10_state.observation_date
       OR strftime('%Y-%m-%dT%H:%M:%fZ',treasury_dgs10_state.last_successful_fetch_at,'+0 days')
          IS NOT treasury_dgs10_state.last_successful_fetch_at`)
    .bind(current.observationDate, current.annualPercent, current.fetchedAt, attemptedAt);
  // D1 batch is transactional. Gate the history insert on the accepted state;
  // never archive rejected competing values as an accepted history row.
  let result;
  if (canonical) {
    const acceptedHistory = db.prepare(`INSERT OR IGNORE INTO treasury_dgs10_history
      (observation_date, annual_percent, fetched_at)
      SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM treasury_dgs10_state WHERE id=1
        AND observation_date=? AND annual_percent=? AND last_successful_fetch_at=?)`)
      .bind(current.observationDate,current.annualPercent,current.fetchedAt,
        current.observationDate,current.annualPercent,current.fetchedAt);
    [result] = await db.batch([state,acceptedHistory]);
  } else result = await state.run();
  if (result?.meta?.changes === 0) return 'older';
  if (canonical && !(result?.meta?.changes > 0)) return false;
  return true;
}

async function latestStored(db) {
  if (!db) return null;
  await ensureHistory(db);
  return db.prepare(`SELECT observation_date, annual_percent, last_successful_fetch_at
    FROM treasury_dgs10_state WHERE id = 1`).first();
}

export async function treasuryYieldApi(request, env, fetchImpl = fetch, now = () => new Date()) {
  const origin = request.headers.get('Origin');
  if (origin && !allowedOrigins.has(origin)) return json({ error: 'Origin not allowed' }, 403, null);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: responseHeaders(origin) });
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, origin);

  const fetchedAt = now().toISOString();
  const canonical = env.TREASURY_DGS10_CANONICAL === 'economy-v1';
  let failureCode = 'upstream_unavailable';
  let candidate = null;
  try {
    const current = canonical ? await fetchCanonicalTreasury(fetchImpl, now) : await fetchTreasury10YYield(fetchImpl, now);
    if (canonical) {
      candidate = current;
      if (current.status !== 'current') {
        failureCode = current.status;
        throw new Error('Source freshness not verified');
      }
    }
    let historySaved = false;
    try { historySaved = await saveObservation(env.DB, current, canonical, fetchedAt); } catch { /* canonical mode requires confirmed persistence */ }
    if (historySaved === 'older') {
      failureCode = 'older_observation';
      throw new Error('DGS10 response predates last observation');
    }
    if (canonical && historySaved !== true) {
      failureCode = 'storage_unavailable';
      throw new Error('Canonical rate has not been persisted');
    }
    const previous = current.previous ? {
      date: current.previous.observationDate,
      percent: current.previous.annualPercent
    } : null;
    return json({
      date: current.observationDate,
      percent: current.annualPercent,
      annualDecimal: current.annualDecimal,
      fetchedAt: current.fetchedAt,
      previous,
      status: 'current',
      fallback: false,
      historySaved,
      sourceName: 'FRED DGS10',
      ...(canonical ? {seriesId:'DGS10',unit:'percent',sourceCheckedAt:current.sourceCheckedAt,
        sourceUpdatedAt:current.sourceUpdatedAt,sourceFailures:current.sourceFailures,
        lastSuccessfulFetchAt:current.fetchedAt,valuationEligible:true} : {})
    }, 200, origin);
  } catch (error) {
    if (error instanceof TreasuryFeedError) failureCode=error.code;
    try {
      if (env.DB) {
        await ensureHistory(env.DB);
        await env.DB.prepare(`INSERT OR IGNORE INTO treasury_dgs10_fetch_failures (attempted_at, error_code)
          VALUES (?, ?)`).bind(fetchedAt, failureCode).run();
        await env.DB.prepare(`UPDATE treasury_dgs10_state SET last_attempt_at=?, status='stale'
          WHERE id=1 AND last_attempt_at <= ?`)
          .bind(fetchedAt, fetchedAt).run();
      }
    } catch { /* keep serving a saved observation if status logging is unavailable */ }
    try {
      const stored = await latestStored(env.DB);
      // Only reuse a value that could have been observed on its original fetch date.
      const savedAt = Date.parse(stored?.last_successful_fetch_at);
      if (Number.isFinite(savedAt) && new Date(savedAt).toISOString() === stored.last_successful_fetch_at &&
          savedAt <= Date.parse(fetchedAt) &&
          validObservationDate(stored.observation_date, new Date(savedAt).toISOString().slice(0, 10)) &&
          Number.isFinite(stored.annual_percent) && stored.annual_percent > 0 && stored.annual_percent < 100) {
        return json({
          date: stored.observation_date,
          percent: canonical ? null : stored.annual_percent,
          annualDecimal: canonical ? null : stored.annual_percent / 100,
          ...(canonical ? {seriesId:'DGS10', unit:'percent',valuationEligible:false,failureCode,
            lastKnown:{date:stored.observation_date,percent:stored.annual_percent},
            candidate:candidate?{date:candidate.observationDate,percent:candidate.annualPercent,
              sourceUpdatedAt:candidate.sourceUpdatedAt,sourceCheckedAt:candidate.sourceCheckedAt}:null} : {}),
          fetchedAt,
          lastSuccessfulFetchAt: stored.last_successful_fetch_at,
          previous: null,
          status: 'stale',
          fallback: true,
          historySaved: true,
          sourceName: 'FRED DGS10'
        }, 200, origin);
      }
    } catch { /* no persisted observation is available */ }
    return json({
      date: null,
      percent: null,
      annualDecimal: null,
      fetchedAt,
      previous: null,
      status: 'unavailable',
      fallback: false,
      historySaved: false,
      sourceName: 'FRED DGS10',
      ...(canonical ? {seriesId:'DGS10',unit:'percent',valuationEligible:false,failureCode,
        candidate:candidate?{date:candidate.observationDate,percent:candidate.annualPercent,
          sourceUpdatedAt:candidate.sourceUpdatedAt,sourceCheckedAt:candidate.sourceCheckedAt}:null}: {})
    }, 503, origin);
  }
}
