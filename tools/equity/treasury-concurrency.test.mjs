/*
 * Independent isolated QA. No network requests, no real D1/R2 access.
 * Two SQLite connections to the same disposable WAL database model D1's
 * primary/transactional batch; asynchronous fetch gates force completion
 * reordering. Temporary DB and WAL files are removed after each test.
 */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {treasuryYieldApi} from '../../equity/treasury-10y-api.js';
import {readCanonicalTreasury} from '../../equity/treasury-common-feed.js';

const clock = time => () => new Date(time);
const req = () => new Request('https://example.test/api/treasury-10y');
const point = (period,value,ts,source='2026-12-04 15:16:00-06')=>({
 period,value,status:value===null?'not_available':'available',retrievedAt:ts,updatedAt:ts,sourceUpdatedAt:source
});
function packet(period,value,ts,source){
 return {id:'FRED-DGS10',unit:'percent',job:'source:FRED-DGS10',lastSuccessAt:ts,lastAttemptAt:ts,failures:0,
 points:[point(period,value,ts,source)]};
}
const S1='2026-12-04T21:17:00.000Z',S2='2026-12-04T21:22:00.000Z',S3='2026-12-04T21:30:00.000Z';
const A1='2026-12-04T22:00:00.000Z',A2='2026-12-04T22:01:00.000Z',A3='2026-12-04T22:02:00.000Z';
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'dgs10-audit-'));
 const path=join(dir,'db.sqlite');
 const connections=[new DatabaseSync(path),new DatabaseSync(path)];
 connections[0].exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=1000;');
 connections[1].exec('PRAGMA busy_timeout=1000;');
 t.after(()=>{for(const x of connections)x.close();rmSync(dir,{recursive:true,force:true});});
 const config={failBatch:false};
 function dbwrap(sql){
  return {prepare(query){
   let params=[];
   // D1 prepare does not execute SQL; actual SQLite prepare happens at run.
   const runSync=()=> {
    const st=sql.prepare(query);
    return /^\s*SELECT\b/i.test(query) ? {success:true,results:st.all(...params),meta:{changes:0}} :
      {success:true,meta:st.run(...params)};
   };
   return {bind(...p){params=p;return this;},runSync,
    async run(){return runSync();},async first(){return sql.prepare(query).get(...params)??null;}};
  },async batch(statements){
   sql.exec('BEGIN IMMEDIATE');
   try{
    const result=[];
    for(let i=0;i<statements.length;i++){if(i===1&&config.failBatch){config.failBatch=false;throw Error('audit injection: batch write failed')};result.push(statements[i].runSync());}
    sql.exec('COMMIT');return result;
   }catch(e){sql.exec('ROLLBACK');throw e;}
  }};
 }
 const bindings=connections.map(dbwrap);
 const api=async(index,src,time,gate)=>{
  const response=await treasuryYieldApi(req(),{DB:bindings[index],TREASURY_DGS10_CANONICAL:'economy-v1'},async()=>{
   if(gate)await gate.promise;
   if(src instanceof Error)throw src;
   return Response.json(src);
  },typeof time==='function'?time:clock(time));
  return response.json();
 };
 const state=()=>connections[0].prepare('SELECT * FROM treasury_dgs10_state').get();
 const history=()=>connections[0].prepare('SELECT * FROM treasury_dgs10_canonical_versions ORDER BY source_updated_at,observation_date').all();
 const failures=()=>connections[0].prepare('SELECT * FROM treasury_dgs10_failure_events').all();
 return {api,state,history,failures,config,sql:connections[0]};
}

test('parallel network completion: older observation completes after latest; only latest state/history survive',async t=>{
 const f=fixture(t),gate=deferred();
 const old=f.api(0,packet('2026-12-03',4.7,S1),A1,gate);
 const recent=await f.api(1,packet('2026-12-04',4.8,S2),A2);
 assert.equal(recent.valuationEligible,true);
 gate.resolve();const rejected=await old;
 assert.equal(rejected.valuationEligible,false);
 assert.equal(rejected.percent,null);
 assert.equal(f.state().observation_date,'2026-12-04');
 assert.equal(f.state().annual_percent,4.8);
 assert.equal(f.state().status,'current');
 assert.equal(f.history().length,1);
});

test('parallel same observation revision: later retrieval wins and late earlier retrieval is not archived',async t=>{
 const f=fixture(t),gate=deferred();
 const old=f.api(0,packet('2026-12-03',4.7,S1),A1,gate);
 const recent=await f.api(1,packet('2026-12-03',4.8,S2,'2026-12-04 15:20:00-06'),A2);
 assert.equal(recent.valuationEligible,true);
 gate.resolve();const rejected=await old;
 assert.equal(rejected.valuationEligible,false);
 assert.equal(f.state().annual_percent,4.8);
 assert.equal(f.history().length,1);
});

test('transactional rollback across D1-like batch: state and history unchanged when second write fails',async t=>{
 const f=fixture(t);
 assert.equal((await f.api(0,packet('2026-12-03',4.7,S1),A1)).valuationEligible,true);
 f.config.failBatch=true;
 const failed=await f.api(1,packet('2026-12-04',4.8,S2),A2);
 assert.equal(failed.valuationEligible,false);
 assert.equal(f.state().annual_percent,4.7);
 assert.equal(f.history().length,1);
 f.config.failBatch=false;
 assert.equal((await f.api(0,packet('2026-12-04',4.8,S2),A3)).valuationEligible,true);
 assert.equal(f.history().length,2);
});

test('correction roundtrip A→B→A must preserve all three accepted change events',async t=>{
 const f=fixture(t);
 for(const [v,ts,at,pub] of [[4.7,S1,A1,'2026-12-04 15:16:00-06'],[4.8,S2,A2,'2026-12-04 15:20:00-06'],[4.7,S3,A3,'2026-12-04 15:25:00-06']]){
  assert.equal((await f.api(0,packet('2026-12-03',v,ts,pub),at)).valuationEligible,true);
 }
 assert.equal(f.state().annual_percent,4.7);
 assert.deepEqual(f.history().map(x=>x.annual_percent),[4.7,4.8,4.7]);
 assert.deepEqual(f.history().map(x=>x.prior_annual_percent),[null,4.7,4.8]);
 assert.deepEqual(f.history().map(x=>x.reason),['initial_canonical_acceptance','source_metadata_advanced_value_changed','source_metadata_advanced_value_changed']);
 assert.equal(f.history()[2].source_updated_at,'2026-12-04T21:25:00.000Z');
 assert.equal(f.history()[2].collector_fetched_at,S3);
 assert.equal(f.history()[2].accepted_at,A3);
 assert.ok(Number.isFinite(Date.parse(f.history()[2].saved_at)));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_history').get().n,2);
});

test('two independent failures recorded even if wall clock timestamps coincide',async t=>{
 const f=fixture(t);
 await Promise.all([f.api(0,Error('first'),A1),f.api(1,Error('second'),A1)]);
 assert.equal(f.failures().length,2);
 assert.equal(new Set(f.failures().map(x=>x.attempt_id)).size,2);
});

test('an earlier request success completing after a newer failed attempt must not falsely mark latest status current',async t=>{
 const f=fixture(t),gate=deferred();
 await f.api(0,packet('2026-12-03',4.7,S1),A1);
 const old=f.api(0,packet('2026-12-04',4.8,S2),A2,gate);
 await f.api(1,Error('newer failed'),A3);
 gate.resolve();const oldResult=await old;
 assert.equal(oldResult.valuationEligible,false);
 assert.equal(oldResult.failureCode,'superseded_attempt');
 assert.equal(f.state().last_attempt_at,A3);
 assert.equal(f.state().status,'stale');
});

test('same observation conflicting rates without provider publication change should not be accepted as official revision',async t=>{
 const f=fixture(t);
 await f.api(0,packet('2026-12-03',4.7,S1),A1);
 const conflicting=await f.api(1,packet('2026-12-03',4.8,S2),A2);
 assert.equal(conflicting.valuationEligible,false);
 assert.equal(conflicting.failureCode,'source_conflict');
 assert.equal(f.state().annual_percent,4.7);
});


test('duplicate accepted version is idempotent despite repeated GET requests', async t=>{
 const f=fixture(t);
 for(const at of [A1,A2,A3]) assert.equal((await f.api(0,packet('2026-12-03',4.7,S1),at)).valuationEligible,true);
 assert.equal(f.history().length,1);
 assert.equal(f.history()[0].reason,'initial_canonical_acceptance');
});
test('source metadata cannot regress even on a newer observation date', async t=>{
 const f=fixture(t);
 const initial=await f.api(0,packet('2026-12-03',4.8,S2,'2026-12-04 15:20:00-06'),A1);
 assert.equal(initial.valuationEligible,true);
 const rejected=await f.api(1,packet('2026-12-04',4.9,S3,'2026-12-04 15:16:00-06'),A2);
 assert.equal(rejected.valuationEligible,false);
 assert.equal(rejected.failureCode,'older_observation');
 assert.equal(f.state().annual_percent,4.8);
 assert.equal(f.history().length,1);
});
test('existing legacy tables and records survive canonical lazy migration',async t=>{
 const f=fixture(t);
 f.sql.exec(`CREATE TABLE treasury_dgs10_history (observation_date TEXT NOT NULL, annual_percent REAL NOT NULL CHECK (annual_percent > 0 AND annual_percent < 100),fetched_at TEXT NOT NULL,PRIMARY KEY(observation_date,annual_percent));
 CREATE TABLE treasury_dgs10_state (id INTEGER PRIMARY KEY CHECK(id=1),observation_date TEXT NOT NULL,annual_percent REAL NOT NULL CHECK(annual_percent>0 AND annual_percent<100),last_successful_fetch_at TEXT NOT NULL,last_attempt_at TEXT NOT NULL,status TEXT NOT NULL);
 CREATE TABLE treasury_dgs10_fetch_failures (attempted_at TEXT PRIMARY KEY,error_code TEXT NOT NULL);
 INSERT INTO treasury_dgs10_history VALUES('2026-12-02',4.6,'2026-12-03T23:00:00.000Z');
 INSERT INTO treasury_dgs10_state VALUES(1,'2026-12-02',4.6,'2026-12-03T23:00:00.000Z','2026-12-03T23:00:00.000Z','stale');
 INSERT INTO treasury_dgs10_fetch_failures VALUES('2026-12-03T23:00:00.000Z','legacy_failure')`);
 assert.equal((await f.api(0,packet('2026-12-03',4.7,S1),A1)).valuationEligible,true);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_history').get().n,2);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_fetch_failures WHERE error_code=?').get('legacy_failure').n,1);
 assert.equal(f.history().length,1);
});

test('actual parallel worker threads contend on one SQLite WAL DB; one same-release value wins, the conflicting one is quarantined',async t=>{
 const {Worker}=await import('node:worker_threads');
 const dir=mkdtempSync(join(tmpdir(),'dgs10-audit-workers-'));
 const path=join(dir,'db.sqlite');
 const sql=new DatabaseSync(path);
 sql.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
 t.after(()=>{sql.close();rmSync(dir,{recursive:true,force:true});});
 const gate=new SharedArrayBuffer(4);
 const workers=[packet('2026-12-03',4.7,S1),packet('2026-12-03',4.8,S2)].map(data=>new Worker(new URL('./d1-worker-fixture.mjs',import.meta.url),{workerData:{path,data,at:A1,gate}}));
 const run=w=>new Promise((resolve,reject)=>{w.once('message',resolve);w.once('error',reject);w.once('exit',code=>{if(code)reject(Error('worker exit '+code));});});
 try{
  const results=await Promise.all(workers.map(run));
  const winner=results.filter(x=>x.valuationEligible===true),loser=results.filter(x=>x.valuationEligible===false);
  assert.equal(winner.length,1);assert.equal(loser.length,1);
  assert.equal(loser[0].failureCode,'source_conflict');
  assert.equal(sql.prepare('SELECT annual_percent FROM treasury_dgs10_state').get().annual_percent,winner[0].percent);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_canonical_versions').get().n,1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM treasury_dgs10_failure_events').get().n,1);
 }finally{await Promise.all(workers.map(w=>w.terminate()));}
});

test('expiry crossing while D1 persistence runs must fail closed even if fetched before cutoff',async t=>{
 const f=fixture(t);
 const times=['2026-12-07T21:14:59.990Z','2026-12-07T21:14:59.999Z','2026-12-07T21:15:00.001Z'];
 let call=0;
 const now=()=>new Date(times[Math.min(call++,times.length-1)]);
 const result=await f.api(0,packet('2026-12-03',4.7,S1),now);
 assert.equal(result.valuationEligible,false);
 assert.equal(result.percent,null);
 assert.notEqual(result.status,'current');
});
