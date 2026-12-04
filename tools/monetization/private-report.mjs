// Read-only report. Supply owner-only JSON via stdin; never commit operational inputs/output.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const monetary = ['ads','affiliateConfirmed','affiliatePending','sales','other','cost','cashReceived'];
const counts = ['views','adImpressions','adClicks','affiliateClicks','conversions','reviewedConversions','approvedConversions'];
const observed = [...monetary, ...counts];
const goals = [1000,10000,30000,50000,100000,200000,300000,500000,1000000];
const validDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
const pct = (a,b,k=100) => a === null || b === null || b <= 0 ? null : a / b * k;
function sum(values) {
  if (values.some(v=>v === null)) return null;
  const n = values.reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(n)) throw new RangeError('Total exceeds safe integer range');
  return n;
}
function metrics(row, isMonth) {
  const revenue = sum([row.ads,row.affiliateConfirmed,row.sales,row.other]);
  const profit = revenue === null || row.cost === null ? null : revenue - row.cost;
  if (profit !== null && !Number.isSafeInteger(profit)) throw new RangeError('Profit exceeds safe integer range');
  return {...row,revenue,profit, profitMarginPct:pct(profit,revenue), adPageRpm:pct(row.ads,row.views,1000),
    adCtrPct:pct(row.adClicks,row.adImpressions), conversionPct:pct(row.conversions,row.affiliateClicks),
    approvalPct:pct(row.approvedConversions,row.reviewedConversions),
    monthlyGoal500kPct:isMonth ? pct(profit,500000) : null};
}
export function report(input) {
  const { period, expectedMedia, rows } = input;
  if (!period || !validDay(period.start) || !validDay(period.end) || period.start > period.end ||
      typeof period.boundary !== 'string' || !period.boundary.trim())
    throw new TypeError('A valid comparison window and boundary are required');
  if (!Array.isArray(expectedMedia) || !expectedMedia.length ||
      !expectedMedia.every(m=>typeof m==='string' && m.trim()) || new Set(expectedMedia).size!==expectedMedia.length)
    throw new TypeError('Expected media must be unique');
  if (!Array.isArray(rows)) throw new TypeError('Rows must be an array');
  const keyed = new Map();
  for (const r of rows) {
    if (!r || !expectedMedia.includes(r.medium) || keyed.has(r.medium) || r.start!==period.start ||
        r.end!==period.end || r.boundary!==period.boundary || r.currency!=='JPY' ||
        typeof r.source!=='string' || !r.source.trim()) throw new TypeError('Invalid, duplicated or out-of-period evidence');
    for (const k of observed) if (r[k]!=null && (!Number.isSafeInteger(r[k]) || (counts.includes(k) && r[k]<0)))
      throw new TypeError('Invalid measurement: '+k);
    keyed.set(r.medium,r);
  }
  const firstNext = new Date(period.end+'T00:00:00Z');
  firstNext.setUTCDate(firstNext.getUTCDate()+1);
  const isMonth=period.start===period.end.slice(0,7)+'-01' && firstNext.getUTCDate()===1;
  const byMedium = expectedMedia.map(medium=>{
    const r=keyed.get(medium);
    return metrics({medium,source:r?.source??null,...Object.fromEntries(observed.map(k=>[k,r?.[k]??null]))},isMonth);
  });
  const total=metrics(Object.fromEntries(observed.map(k=>[k,sum(byMedium.map(r=>r[k]))])),isMonth);
  return {period, byMedium, total, nextMonthlyGoal: !isMonth || total.profit===null ? null : goals.find(g=>g>total.profit)??null};
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.stdout.write(JSON.stringify(report(JSON.parse(readFileSync(0,'utf8'))),null,2)+'\n');
}
