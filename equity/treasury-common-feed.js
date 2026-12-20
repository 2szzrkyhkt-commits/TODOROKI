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
  if(!Number.isFinite(ms)||ms>now.getTime())return null;
  const local=chicagoParts(new Date(ms));
  return local.year+'-'+local.month+'-'+local.day===m[1]&&local.hour+':'+local.minute+':'+local.second===m[2]?ms:null;
}
// H.15 Board observed holidays (K.8, July 8 2026) plus the December
// 24 2026 closure announced on the Board calendar. FRED calendar times
// are US Central. Scheduled dates are not proof of actual publication.
// Calendar deliberately bounded; unavailable years fail closed for review.
const closed=new Set([
  '2026-01-01','2026-01-19','2026-02-16','2026-05-25','2026-06-19','2026-07-03',
  '2026-09-07','2026-10-12','2026-11-11','2026-11-26','2026-12-24','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-05-31','2027-06-18','2027-07-05',
  '2027-09-06','2027-10-11','2027-11-11','2027-11-25','2027-12-24','2027-12-31'
]);
const chicagoParts=date=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{
 timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
}).formatToParts(date).map(p=>[p.type,p.value]));
const chicagoDate=date=>{const p=chicagoParts(date);return p.year+'-'+p.month+'-'+p.day;};
const priorDay=day=>new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
const knownDay=day=>day>='2026-01-01'&&day<='2027-12-31';
function isReleaseDay(day) {
 return knownDay(day)&&![0,6].includes(new Date(day+'T00:00:00Z').getUTCDay())&&!closed.has(day);
}
function onOrBefore(day) {
 for(let i=0;i<8&&knownDay(day);i++,day=priorDay(day))if(isReleaseDay(day))return day;
 return null;
}
export function expectedRelease(now) {
 const p=chicagoParts(now), today=chicagoDate(now);
 if(!knownDay(today))return null;
 // H.15 expected 15:15 Central. At the cutoff hold until actual
 // provider publication metadata for that date exists, rather than guessing.
 return onOrBefore(Number(p.hour)*60+Number(p.minute)>=915?today:priorDay(today));
}
function scheduledCutoff(day){
 if(!day)return null;
 for(const hour of [20,21]){
  const ms=Date.parse(day+'T'+hour+':15:00Z'),p=chicagoParts(new Date(ms));
  if(p.year+'-'+p.month+'-'+p.day===day&&p.hour==='15'&&p.minute==='15')return ms;
 }
 return null;
}
function nextReleaseCutoff(now) {
 const today=chicagoDate(now);
 for(let i=0;i<8;i++){
  const day=new Date(Date.parse(today+'T00:00:00Z')+i*86400000).toISOString().slice(0,10);
  if(!knownDay(day))return Date.parse(day+'T06:00:00Z'); // calendar expiry (winter year-end)
  if(!isReleaseDay(day))continue;
  for(const hour of [20,21]){
   const ms=Date.parse(day+'T'+hour+':15:00Z'),p=chicagoParts(new Date(ms));
   if(p.year+'-'+p.month+'-'+p.day===day&&p.hour==='15'&&p.minute==='15'&&ms>now.getTime())return ms;
  }
 }
 return now.getTime(); // unknown schedule: fail closed
}
export function readCanonicalTreasury(data, now = new Date()) {
  if (data?.id !== 'FRED-DGS10' || data?.unit !== 'percent' || data?.job !== 'source:FRED-DGS10' ||
      !Array.isArray(data.points) || data.points.length===0 || data.points.length>64) reject('canonical_invalid');
  const last = iso(data.lastSuccessAt, now);
  const checked = iso(data.lastAttemptAt, now);
  if (last===null || checked===null || !Number.isInteger(data.failures) || data.failures<0 || (data.failures>0 && checked<last)) reject('canonical_invalid');
  const csv=['observation_date,DGS10'];
  const byDate=new Map();
  for (const p of data.points) {
    if (!validObservationDate(p?.period, chicagoDate(new Date(last)))) reject('canonical_invalid');
    if (p.status==='not_available' || p.status==='missing') {
      if (p.value!==null || byDate.has(p.period)) reject('canonical_invalid');
      byDate.set(p.period,p);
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
  const expected=expectedRelease(now), expectedObservation=expected&&onOrBefore(priorDay(expected));
  // A valid new publication should include at least the preceding known
  // Board business day's observation. Explicit missing open days are not
  // treated as normal closures. Exceptional closures need calendar review.
  const unknownMissing=[...byDate.values()].some(p=>p.value===null&&p.period>result.observationDate&&
    (!knownDay(p.period)||isReleaseDay(p.period)));
  const validUntil=Math.min(nextReleaseCutoff(now),last+96*3600000,publication+7*86400000);
  const fresh=Boolean(validUntil>now.getTime()&&expected&&expectedObservation&&
    scheduledCutoff(expected)!==null&&publication>=scheduledCutoff(expected)&&result.observationDate>=expectedObservation&&
    now-last<96*3600000&&now-publication<7*86400000);
  const status=data.failures>0?'collector_failed':unknownMissing?'nonpublication_unverified':fresh?'current':'freshness_unverified';
  return {...result, fetchedAt:data.lastSuccessAt, sourceUpdatedAt:new Date(publication).toISOString(),
    sourceCheckedAt:data.lastAttemptAt, sourceFailures:data.failures, rateUpdatedAt:row.updatedAt, validUntil:new Date(validUntil).toISOString(), status};
}
export async function fetchCanonicalTreasury(fetchImpl=fetch, now=()=>new Date()) {
  let response;
  try { response=await fetchImpl(endpoint,{signal:AbortSignal.timeout(8000),redirect:'manual',cache:'no-store'}); }
  catch { reject('canonical_transport'); }
  if (!response.ok) reject('canonical_http_'+response.status);
  try {
    const raw=await response.text();
    if (raw.length>64000) reject('canonical_invalid');
    return readCanonicalTreasury(JSON.parse(raw),now());
  } catch (e) { if(e instanceof TreasuryFeedError) throw e; reject('canonical_invalid'); }
}
