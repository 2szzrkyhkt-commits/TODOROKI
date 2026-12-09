import assert from 'node:assert/strict';
import {
  earningsYieldVsTreasury,
  fetchTreasury10YYield,
  ownerEarningsCapitalizedByTreasuryYield,
  parseTreasury10YYield
} from './treasury-10y.js';
import { treasuryYieldApi } from './treasury-10y-api.js';

const csv = `observation_date,DGS10\n2026-12-04,5.01\n2026-12-07,5.01\n2026-12-08,.\n`;
const parsed = parseTreasury10YYield(csv);
assert.equal(parsed.observationDate, '2026-12-07');
assert.equal(parsed.annualPercent, 5.01);
assert.equal(parsed.annualDecimal, 0.0501);
assert.deepEqual(parsed.previous, { observationDate: '2026-12-04', annualPercent: 5.01, annualDecimal: 0.0501 });
assert.equal(parseTreasury10YYield('not-DGS10\n2026-12-07,5.01'), null);
assert.equal(parseTreasury10YYield('observation_date,DGS10\n2026-12-08,.\n'), null);

for (const [percent, expected] of [[4,25],[4.5,100/4.5],[5.01,100/5.01],[5.5,100/5.5],[6,100/6]]) {
  assert.ok(Math.abs(ownerEarningsCapitalizedByTreasuryYield(1,percent/100)-expected)<1e-12);
}
assert.equal(ownerEarningsCapitalizedByTreasuryYield(-1,0.05), -20);
assert.equal(ownerEarningsCapitalizedByTreasuryYield(1,0), null);
assert.equal(ownerEarningsCapitalizedByTreasuryYield(1,NaN), null);

assert.equal(earningsYieldVsTreasury(4,100,4).passes, false, 'equal yield fails');
assert.equal(earningsYieldVsTreasury(4.01,100,4).passes, true);
assert.equal(earningsYieldVsTreasury(-1,100,4).passes, false, 'negative EPS fails');
for (const [eps,price,rate] of [[4,0,4],[4,NaN,4],[4,100,0],[4,100,NaN]])
  assert.equal(earningsYieldVsTreasury(eps,price,rate), null);

const retrieved = await fetchTreasury10YYield(async () => ({ok:true,text:async()=>csv}), () => new Date('2026-12-09T00:00:00.000Z'));
assert.equal(retrieved.fetchedAt,'2026-12-09T00:00:00.000Z');
assert.equal(retrieved.observationDate,'2026-12-07');
await assert.rejects(fetchTreasury10YYield(async () => ({ok:false}), () => new Date()), /Unable to retrieve DGS10/);

const origin='https://todoroki-equity-lab.easysquid66.chatgpt.site';
const api = await treasuryYieldApi(new Request('https://todoroki-gold.com/api/treasury-10y',{headers:{Origin:origin}}),{},async()=>({ok:true,text:async()=>csv}),()=>new Date('2026-12-09T00:00:00.000Z'));
assert.equal(api.status,200);
assert.equal(api.headers.get('Access-Control-Allow-Origin'),origin);
const body=await api.json();
assert.equal(body.status,'current');
assert.equal(body.date,'2026-12-07');
assert.equal(body.percent,5.01);
assert.equal(body.fetchedAt,'2026-12-09T00:00:00.000Z');
assert.equal(body.previous.date,'2026-12-04');
assert.equal(body.sourceName,'FRED DGS10');
assert.equal('source' in body,false,'source URL stays out of the API response');

const history=[];
let state=null;
const failures=[];
const db={prepare(sql){
  const values=[];
  const statement={bind(...args){values.push(...args);return statement;},async run(){
    if(sql.includes('INSERT OR IGNORE INTO treasury_dgs10_history')) history.push({date:values[0],percent:values[1],fetchedAt:values[2]});
    if(sql.includes('INSERT INTO treasury_dgs10_state')) state={observation_date:values[0],annual_percent:values[1],last_successful_fetch_at:values[2],last_attempt_at:values[3],status:'current'};
    if(sql.includes('INSERT OR IGNORE INTO treasury_dgs10_fetch_failures')) failures.push({attemptedAt:values[0],code:'upstream_unavailable'});
    if(sql.includes('UPDATE treasury_dgs10_state')) state={...state,last_attempt_at:values[0],status:'stale'};
    return {};
  },async first(){return sql.includes('SELECT observation_date')?state:null;}};
  return statement;
}};
const persistedApi=await treasuryYieldApi(new Request('https://todoroki-gold.com/api/treasury-10y',{headers:{Origin:origin}}),{DB:db},async()=>({ok:true,text:async()=>csv}),()=>new Date('2026-12-09T00:00:00.000Z'));
assert.equal((await persistedApi.json()).historySaved,true);
assert.equal(history.length,1);
const failedApi=await treasuryYieldApi(new Request('https://todoroki-gold.com/api/treasury-10y',{headers:{Origin:origin}}),{DB:db},async()=>{throw Error('offline')},()=>new Date('2026-12-09T00:10:00.000Z'));
assert.equal(failedApi.status,200);
const failedBody=await failedApi.json();
assert.equal(failedBody.status,'stale');
assert.equal(failedBody.percent,5.01);
assert.equal(failedBody.lastSuccessfulFetchAt,'2026-12-09T00:00:00.000Z');
assert.equal(failures.length,1);

const staleApi=await treasuryYieldApi(new Request('https://todoroki-gold.com/api/treasury-10y',{headers:{Origin:'https://attacker.invalid'}}),{},async()=>{throw Error('blocked')});
assert.equal(staleApi.status,403);
console.log('PASS DGS10 parsing, unit conversion, valuation, strict safety yield, persistence, stale fallback, metadata and CORS');
