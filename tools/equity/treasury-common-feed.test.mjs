import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {fetchCanonicalTreasury,readCanonicalTreasury,expectedRelease} from '../../equity/treasury-common-feed.js';
import {treasuryYieldApi} from '../../equity/treasury-10y-api.js';
import {ownerEarningsCapitalizedByTreasuryYield,earningsYieldVsTreasury} from '../../equity/treasury-10y.js';
// Synthetic fixture. No remote requests; no production database.
const stamp='2026-12-04T23:10:00.000Z', attempt='2026-12-04T23:09:00.000Z', clock=()=>new Date('2026-12-05T00:00:00Z');
const point=(period,value,extra={})=>({period,value,status:value===null?'not_available':'available',retrievedAt:stamp,updatedAt:stamp,sourceUpdatedAt:'2026-12-04 15:16:00-06',...extra});
const sample={id:'FRED-DGS10',unit:'percent',job:'source:FRED-DGS10',lastSuccessAt:stamp,lastAttemptAt:attempt,failures:0,
 points:[point('2026-12-02',4.7),point('2026-12-03',4.8)]};
const r=()=>new Request('https://example.test/api/treasury-10y');
function setup(){
 const sql=new DatabaseSync(':memory:');let fail=false;const DB={prepare(query){const stmt=sql.prepare(query);let params=[];
 return {bind(...p){params=p;return this;},async run(){return /^\s*SELECT\b/i.test(query)?{success:true,results:stmt.all(...params),meta:{changes:0}}:{meta:stmt.run(...params)};},async first(){return stmt.get(...params);}};
 },async batch(stmts){sql.exec('BEGIN');try{const result=[];for(let i=0;i<stmts.length;i++){if(i===1&&fail)throw Error('simulated failure');result.push(await stmts[i].run());}sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const send=async(data=sample,now=clock)=> (await treasuryYieldApi(r(),{DB,TREASURY_DGS10_CANONICAL:'economy-v1'},async()=>{
  if(data instanceof Error)throw data;if(data instanceof Response)return data;return Response.json(data);
 },now)).json();
 return {sql,send,fail:()=>{fail=true;},recover:()=>{fail=false;}};
}
test('canonical metadata, unit, previous date and weekend release-age gate',()=>{
 const d=readCanonicalTreasury(sample,clock());assert.equal(d.status,'current');assert.equal(d.annualDecimal,.048);assert.equal(d.previous.annualPercent,4.7);
 assert.equal(d.fetchedAt,stamp);assert.equal(d.sourceUpdatedAt,'2026-12-04T21:16:00.000Z');
 assert.equal(readCanonicalTreasury(sample,new Date('2026-12-06T23:00:00Z')).status,'current');
 assert.equal(readCanonicalTreasury(sample,new Date('2026-12-09T00:00:00Z')).status,'freshness_unverified');
});
test('collector failure and explicit non-publication are not network errors',()=>{
 assert.equal(readCanonicalTreasury({...sample,failures:1,lastAttemptAt:'2026-12-05T00:00:00.000Z'},clock()).status,'collector_failed');
 assert.equal(readCanonicalTreasury({...sample,points:[...sample.points,point('2026-12-04',null)]},clock()).status,'nonpublication_unverified');
});
test('schema, unit, invalid date and conflict rejection',()=>{
 for(const d of [{...sample,unit:'ratio'},{...sample,id:'UST10Y'},{...sample,points:[point('2026-11-31',4)]},
 {...sample,points:[point('2026-12-06',4)]},{...sample,points:[point('2026-12-03','4.8')]},{...sample,points:[point('2026-12-03',4.8),point('2026-12-03',4.9)]},
 {...sample,points:[point('2026-12-03',4.9,{sourceUpdatedAt:'unparseable'})]}])
 assert.throws(()=>readCanonicalTreasury(d,clock()),/canonical_invalid/);
});
test('shared endpoint obtains source once, keeps dates, and fails closed during network and stale responses',async()=>{
 const t=setup();try{
 let d=await t.send();assert.equal(d.status,'current');assert.equal(d.valuationEligible,true);assert.equal(d.percent,4.8);assert.equal(d.previous.percent,4.7);
 assert.equal(t.sql.prepare('SELECT annual_percent FROM treasury_dgs10_state').get().annual_percent,4.8);
 for(const [data,now,reason] of [[Error('offline'),clock,'canonical_transport'],[new Response('bad',{status:429}),clock,'canonical_http_429'],
 [sample,()=>new Date('2026-12-09T00:00:00Z'),'freshness_unverified'],[new Response('{',{status:200}),clock,'canonical_invalid']]){
   d=await t.send(data,now);assert.equal(d.status,'stale');assert.equal(d.percent,null);assert.equal(d.valuationEligible,false);
   assert.equal(d.lastKnown.percent,4.8);assert.equal(d.failureCode,reason);
 }
 assert.equal(t.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_history').get().n,1);
 }finally{t.sql.close();}
});
test('atomic storage failure preserves prior rate and recovery succeeds',async()=>{
 const t=setup();try{await t.send();t.fail();const updated={...sample,points:[point('2026-12-04',4.9)]};
 const d=await t.send(updated);assert.equal(d.failureCode,'storage_unavailable');assert.equal(d.percent,null);
 assert.equal(t.sql.prepare('SELECT annual_percent FROM treasury_dgs10_state').get().annual_percent,4.8);
 assert.equal(t.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_history').get().n,1);
 t.recover();const recovered=await t.send(updated);assert.equal(recovered.percent,4.9);
 }finally{t.sql.close();}
});
test('same timestamp conflicting correction rejected and no conflicting history committed',async()=>{
 const t=setup();try{await t.send();let d=await t.send({...sample,points:[point('2026-12-03',4.9)]});
 assert.equal(d.failureCode,'source_conflict');assert.equal(d.lastKnown.percent,4.8);assert.equal(d.percent,null);
 assert.equal(t.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_history').get().n,1);
 const stamp2='2026-12-05T00:02:00.000Z',now=()=>new Date('2026-12-05T00:03:00Z');
 d=await t.send({...sample,lastSuccessAt:stamp2,lastAttemptAt:stamp2,points:[point('2026-12-03',4.9,{retrievedAt:stamp2,updatedAt:stamp2,sourceUpdatedAt:'2026-12-04 15:20:00-06'})]},now);
 assert.equal(d.percent,4.9);assert.equal(t.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_history').get().n,2);
 }finally{t.sql.close();}
});
test('late out-of-order response preserves latest state',async()=>{
 const t=setup();try{
 await t.send({...sample,points:[point('2026-12-04',4.9)]});
 const old=await t.send(sample);assert.equal(old.percent,null);assert.equal(old.lastKnown.percent,4.9);
 assert.equal(t.sql.prepare('SELECT observation_date FROM treasury_dgs10_state').get().observation_date,'2026-12-04');
 }finally{t.sql.close();}
});
test('independent arithmetic, no formula changes',()=>{
 const x=readCanonicalTreasury(sample,clock());const owner=1200000;
 assert.equal(ownerEarningsCapitalizedByTreasuryYield(owner,x.annualDecimal),25000000);
 const result=earningsYieldVsTreasury(5,100,x.annualPercent);
 assert.ok(Math.abs(result.spreadPercentagePoints-0.2)<1e-10);assert.equal(result.passes,true);
});

test('prior release is valid before scheduled cutoff, never beyond it',()=>{
 assert.equal(readCanonicalTreasury(sample,new Date('2026-12-07T07:00:00Z')).status,'current');
 assert.equal(readCanonicalTreasury(sample,new Date('2026-12-07T21:15:00Z')).status,'freshness_unverified');
});
test('independent audit: conflicting previous publishedAt or future local observation fails closed',()=>{
 assert.throws(()=>readCanonicalTreasury({...sample,points:[point('2026-12-02',4.7,{sourceUpdatedAt:'2026-12-06 15:16:00-06'}),sample.points[1]]},clock()),/canonical_invalid/);
 const late='2026-12-05T00:40:00.000Z';
 const fake={...sample,lastSuccessAt:late,lastAttemptAt:late,points:[point('2026-12-05',4.7,{retrievedAt:late,updatedAt:late,sourceUpdatedAt:'2026-12-04 18:30:00-06'})]};
 assert.throws(()=>readCanonicalTreasury(fake,new Date('2026-12-05T01:00:00Z')),/canonical_invalid/);
});

test('official Board holidays, announced closure, DST and unknown calendar year',()=>{
 const checks=[
 ['2026-12-24T22:00:00Z','2026-12-23'],['2026-12-25T22:00:00Z','2026-12-23'],
 ['2026-12-28T21:14:00Z','2026-12-23'],['2026-12-28T21:15:00Z','2026-12-28'],
 ['2027-07-05T21:00:00Z','2027-07-02'],['2027-07-06T20:14:00Z','2027-07-02'],
 ['2027-07-06T20:15:00Z','2027-07-06'],['2028-01-03T22:00:00Z',null]];
 for(const [ts,date] of checks)assert.equal(expectedRelease(new Date(ts)),date,ts);
});
test('fresh provider metadata cannot mask lagging observations',()=>{
 assert.equal(readCanonicalTreasury({...sample,points:[point('2026-12-02',4.7)]},clock()).status,'freshness_unverified');
});

// Captured public observations and timestamps from the economy series on 2026-12-18.
// Replay only; the collector state below is a local fixture.
test('replay of the latest saved observations preserves the observed dates and rate',async()=>{
 const retrieved='2026-12-18T12:18:04.584Z', published='2026-12-17 15:16:41-06';
 const captured={id:'FRED-DGS10',unit:'percent',job:'source:FRED-DGS10',
  lastSuccessAt:retrieved,lastAttemptAt:'2026-12-18T12:18:03.333Z',failures:0,
  points:[
   {period:'2026-12-15',value:4.84,status:'available',retrievedAt:retrieved,
    updatedAt:'2026-12-17T11:20:03.194Z',sourceUpdatedAt:published},
   {period:'2026-12-16',value:4.90,status:'available',retrievedAt:retrieved,
    updatedAt:retrieved,sourceUpdatedAt:published}
  ]};
 const now=()=>new Date('2026-12-18T13:00:00Z');
 const rate=readCanonicalTreasury(captured,now());
 assert.equal(rate.status,'current');
 assert.equal(rate.observationDate,'2026-12-16');
 assert.equal(rate.annualDecimal,0.049);
 assert.equal(rate.previous.observationDate,'2026-12-15');
 assert.equal(rate.sourceUpdatedAt,'2026-12-17T21:16:41.000Z');
 const t=setup();try{
  const response=await t.send(captured,now);
  assert.equal(response.percent,4.90);
  assert.equal(response.valuationEligible,true);
  assert.equal(t.sql.prepare('SELECT observation_date FROM treasury_dgs10_state').get().observation_date,'2026-12-16');
 }finally{t.sql.close();}
 assert.equal(readCanonicalTreasury(captured,new Date('2026-12-19T00:00:00Z')).status,'freshness_unverified');
});

test('Workers accepts manual mode and a redirect never reaches the parser',async()=>{
 let calls=0;
 await assert.rejects(fetchCanonicalTreasury(async (url,options)=>{
   calls++;
   assert.equal(options.redirect,'manual');
   return new Response(JSON.stringify(sample),{status:302,headers:{Location:'/elsewhere'}});
 },clock),e=>e.code==='canonical_http_302');
 assert.equal(calls,1);
});
