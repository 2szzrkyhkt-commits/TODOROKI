// Canonical DGS10 read adapter. The US economy collector remains the sole upstream writer.
// Its compact snapshot is a read-only projection of the existing R2 series and collector state.
import { parseTreasury10YYield, validObservationDate } from './treasury-10y.js';
const endpoint = 'https://todoroki-us-economy-data.easysquid66.chatgpt.site/api/macro/dgs10-snapshot';
export class TreasuryFeedError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const reject = code => { throw new TreasuryFeedError(code); };
function iso(value, now) {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms <= now.getTime() && new Date(ms).toISOString() === value ? ms : null;
}
function providerTime(value, now) {
  // FRED metadata last_updated format: yyyy-mm-dd hh:mm:ss±hh.
  const m = typeof value === 'string' && value.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})([+-]\d{2})(?::?(\d{2}))?$/);
  if (!m || !validObservationDate(m[1], now.toISOString().slice(0, 10))) return null;
  const ms = Date.parse(m[1]+'T'+m[2]+m[3]+':'+(m[4]||'00'));
  return Number.isFinite(ms) && ms <= now.getTime() ? ms : null;
}
// Weekends don't advance the release-age clock. Holidays are not guessed: if
// the provider explicitly reports non-availability, distinguish it from I/O,
// but hold valuation until the release is verified. This is a conservative
// freshness gate, not a promise of a particular official publication schedule.
function chicagoDate(date) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(date).map(p=>[p.type,p.value]));
  return values.year+'-'+values.month+'-'+values.day;
}
function latestWeekday(date) {
  const d=new Date(chicagoDate(date)+'T00:00:00Z');
  while([0,6].includes(d.getUTCDay()))d.setUTCDate(d.getUTCDate()-1);
  return d.toISOString().slice(0,10);
}
function businessHours(from, to) {
  let ms=0;
  for (let t=from; t<to;) {
    const d=new Date(t), next=Math.min(to, Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+1));
    if (![0,6].includes(d.getUTCDay())) ms+=next-t;
    t=next;
  }
  return ms/3600000;
}
export function readCanonicalTreasury(data, now = new Date()) {
  if (data?.id !== 'FRED-DGS10' || data?.unit !== 'percent' || data?.job !== 'source:FRED-DGS10' ||
      !Array.isArray(data.points) || data.points.length===0 || data.points.length>64) reject('canonical_invalid');
  const last = iso(data.lastSuccessAt, now);
  const checked = iso(data.lastAttemptAt, now);
  if (last===null || checked===null || !Number.isInteger(data.failures) || data.failures<0 || (data.failures>0 && checked<last)) reject('canonical_invalid');
  const csv=['observation_date,DGS10'];
  let latestMissing=null;
  const byDate=new Map();
  for (const p of data.points) {
    if (!validObservationDate(p?.period, data.lastSuccessAt.slice(0,10))) reject('canonical_invalid');
    if (p.status==='not_available' || p.status==='missing') {
      if (p.value!==null || byDate.has(p.period)) reject('canonical_invalid');
      byDate.set(p.period,p);
      if (!latestMissing || p.period>latestMissing) latestMissing=p.period;
      csv.push(p.period+',.');
      continue;
    }
    if (p.status!=='available' || typeof p.value!=='number' || !(p.value>0 && p.value<100) ||
        iso(p.retrievedAt,now)!==last || iso(p.updatedAt,now)===null ||
        iso(p.updatedAt,now)>last || byDate.has(p.period)) reject('canonical_invalid');
    byDate.set(p.period,p);
    csv.push(p.period+','+p.value);
  }
  const result=parseTreasury10YYield(csv.join('\n'),now);
  if (!result) reject('canonical_invalid');
  const row=byDate.get(result.observationDate);
  const publication=providerTime(row.sourceUpdatedAt,now);
  for (const selected of [result,result.previous].filter(Boolean)) {
    const p=byDate.get(selected.observationDate), published=providerTime(p.sourceUpdatedAt,now);
    if (published===null || published>last || published!==publication ||
      selected.observationDate>chicagoDate(new Date(published)) || p.sourceUpdatedAt.slice(0,10)!==chicagoDate(new Date(published))) reject('canonical_invalid');
  }
  // Bound age before iterating; old data is automatically unverified.
  // Conservative pre-release hold: on a US weekday require source metadata
  // for that local date, even before the next publication is expected. Until
  // an authoritative calendar/verification is connected, do not assert latest.
  const fresh = chicagoDate(new Date(publication))>=latestWeekday(now) && (now-last)<7*86400000 && (now-publication)<7*86400000 &&
     businessHours(last,now)<30 && businessHours(publication,now)<30 &&
     businessHours(Date.parse(result.observationDate+'T00:00:00Z'),now)<72;
  const status=data.failures>0?'collector_failed':latestMissing>result.observationDate?'nonpublication_unverified':fresh?'current':'freshness_unverified';
  return {...result, fetchedAt:data.lastSuccessAt, sourceUpdatedAt:new Date(publication).toISOString(),
    sourceCheckedAt:data.lastAttemptAt, sourceFailures:data.failures, rateUpdatedAt:row.updatedAt, status};
}
export async function fetchCanonicalTreasury(fetchImpl=fetch, now=()=>new Date()) {
  let response;
  try { response=await fetchImpl(endpoint,{signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store'}); }
  catch { reject('canonical_transport'); }
  if (!response.ok) reject('canonical_http_'+response.status);
  try {
    const raw=await response.text();
    if (raw.length>64000) reject('canonical_invalid');
    return readCanonicalTreasury(JSON.parse(raw),now());
  } catch (e) { if(e instanceof TreasuryFeedError) throw e; reject('canonical_invalid'); }
}
