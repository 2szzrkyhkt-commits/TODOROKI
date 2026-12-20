import assert from 'node:assert/strict';
import test from 'node:test';
import {TaxRunGate,dispatchTaxTick} from './coordinator.mjs';
import {guardedNtaTick,ntaTick,NTA_SEEDS} from './nta.mjs';
import taxWorker from './worker.mjs';

const HALF=1800000,DAY=86400000,START=DAY*20000;
const text=new TextEncoder(),decode=new TextDecoder(),D='a'.repeat(64);
const a=NTA_SEEDS[0],b=NTA_SEEDS[1],doc=a.replace('index.htm','1000.htm');
const html=t=>'<html><h1>'+t+'</h1></html>';
const ok=t=>new Response(html(t),{headers:{'content-type':'text/html;charset=utf-8'}});
class KV {
 map=new Map();writes=[];fault=()=>false;
 async put(k,v){if(this.fault(k))throw Error('mock KV failure');this.writes.push(k);this.map.set(k,typeof v==='string'?text.encode(v):new Uint8Array(v));}
 async get(k,t){let v=this.map.get(k);if(!v)return null;if(t==='arrayBuffer')return v.slice().buffer;if(t==='json')return JSON.parse(decode.decode(v));return decode.decode(v);}
}
class Storage {
 data=new Map(); tail=Promise.resolve(); fault=()=>false; syncFault=false; commits=0;
 async get(k){return structuredClone(this.data.get(k));}
 transaction(fn){
  const run=this.tail.then(async()=>{
   const stage=structuredClone(this.data);
   const res=await fn({get:async k=>structuredClone(stage.get(k)),put:async(k,v)=>{
    if(this.fault(k,v))throw Error('mock durable write failure');stage.set(k,structuredClone(v));
   }});
   this.data=stage;this.commits++;return res;
  });
  this.tail=run.catch(()=>{});
  return run;
 }
 async sync(){if(this.syncFault)throw Error('mock durability failure');}
}
const record='tax-run-v1';
const proof=({recordDigest})=>{recordDigest(D);return {ok:true};};
const client=(fn=()=>ok('架空'))=>{
 let calls=[];return {calls,fetch:async u=>{calls.push(u);return u.endsWith('/robots.txt')?new Response('User-agent: *\nAllow: /'):fn(u);}};
};
async function seed(kv,known=[doc],override={}){
 await kv.put('nta:state',JSON.stringify({schema:1,known,queue:known.map(url=>({url,due:0,attempts:0})),saved:0,bytes:0,scans:0,...override}));kv.writes.length=0;
}
const makeGate=(store,kv,c,clock)=>new TaxRunGate(store,p=>guardedNtaTick({TAX:kv},{...p,requireExistingState:true,priorityRefresh:true,fetcher:c.fetch,now:clock()}),clock);

test('independent callers target one fixed object; transaction admits at most one even if two gates share storage',async()=>{
 const store=new Storage();let entered,release,steps=0;
 const ready=new Promise(r=>entered=r),latch=new Promise(r=>release=r);
 const execute=async p=>{steps++;entered();await latch;return proof(p);};
 const g1=new TaxRunGate(store,execute,()=>START),g2=new TaxRunGate(store,execute,()=>START);
 const names=[];
 const caller=g=>({TAX_RUN_COORDINATOR:{getByName:name=>{names.push(name);return {run:()=>g.run()};}}});
 const first=dispatchTaxTick(caller(g1));await ready;
 const second=await dispatchTaxTick(caller(g2));
 assert.equal(second.nta.state,'blocked');assert.equal(steps,1);assert.equal((await store.get(record)).phase,'running');
 release();await first;assert.deepEqual(names,['todoroki-tax-cron-single-writer-v1','todoroki-tax-cron-single-writer-v1']);
 assert.equal((await store.get(record)).phase,'idle');
});
test('two independent gates enter at the same instant, atomic storage admits one',async()=>{
 const store=new Storage();let steps=0;
 const execute=async p=>{steps++;return proof(p);};const now=()=>START;
 const results=await Promise.all([new TaxRunGate(store,execute,now).run(),new TaxRunGate(store,execute,now).run()]);
 assert.equal(steps,1);assert.ok(results.some(x=>x.nta?.state==='blocked'||x.nta?.state==='waiting'));
});
test('same object request while awaiting external I/O returns busy',async()=>{
 const store=new Storage();let entered,release;
 const ready=new Promise(r=>entered=r),latch=new Promise(r=>release=r);
 const gate=new TaxRunGate(store,async p=>{entered();await latch;return proof(p);},()=>START);
 const first=gate.run();await ready;assert.equal((await gate.run()).nta.state,'busy');release();await first;
});
test('duplicate or delayed delivery in same slot and near adjacent slot excluded; next normal slot allowed',async()=>{
 const store=new Storage();let now=START+HALF-1000,steps=0;
 const gate=new TaxRunGate(store,async p=>{steps++;return proof(p);},()=>now);
 await gate.run();now+=500;assert.equal((await gate.run()).nta.state,'waiting');now+=1000;assert.equal((await gate.run()).nta.state,'waiting');
 now=START+2*HALF;await gate.run();assert.equal(steps,2);
});
test('persisted running record blocks indefinitely after object restart; no lease expiry',async()=>{
 const store=new Storage();store.data.set(record,{schema:1,phase:'running',started:START,digest:null});
 let steps=0;const gate=new TaxRunGate(store,async p=>{steps++;return proof(p);},()=>START+100*DAY);
 assert.equal((await gate.run()).nta.code,'COORDINATOR_CHECKPOINT_REVIEW');assert.equal(steps,0);
});
test('durable admission write/sync failure prevents external execution',async()=>{
 for(const kind of ['tx','sync']){
  const store=new Storage();if(kind==='tx')store.fault=()=>true;else store.syncFault=true;
  let steps=0;const gate=new TaxRunGate(store,async p=>{steps++;return proof(p);},()=>START);
  await assert.rejects(gate.run());assert.equal(steps,0);
 }
});
test('incomplete proof blocks subsequent cycles; verified state with later status failure can return next cycle',async()=>{
 let now=START;let store=new Storage();
 const uncertain=new TaxRunGate(store,async()=>{throw Error('interrupted');},()=>now);
 await assert.rejects(uncertain.run());assert.equal((await store.get(record)).phase,'review');
 now+=HALF;assert.equal((await uncertain.run()).nta.state,'blocked');
 store=new Storage();const safe=new TaxRunGate(store,async p=>{proof(p);throw Error('status failure');},()=>now);
 await assert.rejects(safe.run());assert.equal((await store.get(record)).phase,'idle');
 now+=HALF;await assert.rejects(safe.run(),/status failure/);
});
test('stale state after prior committed cycle fails closed before upstream requests',async()=>{
 const store=new Storage(),kv=new KV();await seed(kv,[doc,a]);const old=await kv.get('nta:state');let now=START;
 const c=client(),gate=makeGate(store,kv,c,()=>now);await gate.run();
 const before=c.calls.length;await kv.put('nta:state',old);now+=HALF;
 const r=await gate.run();assert.equal(r.blocked,'COORDINATOR_STATE_REVIEW');assert.equal(c.calls.length,before);
 assert.equal((await store.get(record)).phase,'review');
});
test('missing existing NTA state never initializes an empty database in production',async()=>{
 const store=new Storage(),kv=new KV(),c=client();const r=await makeGate(store,kv,c,()=>START).run();
 assert.equal(r.blocked,'COORDINATOR_STATE_REVIEW');assert.equal(c.calls.length,0);assert.equal(kv.writes.length,0);
});
test('state digest current but stale cached metadata is detected before raw/page write',async()=>{
 const kv=new KV(),store=new Storage();await seed(kv,[doc]);let now=START,title='A';const c=client(()=>ok(title)),gate=makeGate(store,kv,c,()=>now);
 await gate.run();const page=[...kv.map.keys()].find(k=>k.startsWith('nta:page:')),old=await kv.get(page);
 now+=DAY;title='B';await gate.run();assert.notEqual(await kv.get(page),old);
 await kv.put(page,old);const rawBefore=kv.writes.filter(k=>k.startsWith('nta:raw:')).length;
 now+=DAY;title='C';const r=await gate.run();assert.equal(r.blocked,'COORDINATOR_PAGE_REVIEW');
 assert.equal(kv.writes.filter(k=>k.startsWith('nta:raw:')).length,rawBefore);
 assert.equal(await kv.get(page),old);
});
test('actual guarded production priority path revisits both indexes even with permanent redirect, within two requests per cycle',async()=>{
 const store=new Storage(),kv=new KV();await seed(kv,[a,b,doc]);let now=START;const count=new Map();
 const c=client(u=>{count.set(u,(count.get(u)||0)+1);return u===doc?new Response('',{status:302,headers:{location:b}}):ok('index '+count.get(u));});
 const gate=makeGate(store,kv,c,()=>now);
 for(const t of [START,START+HALF,START+DAY,START+DAY+HALF,START+2*DAY,START+2*DAY+HALF]){
  now=t;const before=c.calls.filter(x=>!x.endsWith('/robots.txt')).length;
  const r=await gate.run();assert.ok(c.calls.filter(x=>!x.endsWith('/robots.txt')).length-before<=2);assert.equal(r.completed_scans,0);
 }
 assert.ok(count.get(a)>=2);assert.ok(count.get(b)>=2);
 const s=await kv.get('nta:state','json');assert.ok(s.queue.some(q=>q.url===doc));assert.equal(new Set(s.queue.map(q=>q.url)).size,s.queue.length);
});
test('ordinary pass A→B→A reuses verified content without duplicate raw writes or budget reservation',async()=>{
 const kv=new KV();await seed(kv);let title='A';const c=client(()=>ok(title));
 const run=now=>ntaTick({TAX:kv},{now,fetcher:c.fetch});
 const x=await run(START);title='B';const y=await run(START+DAY);title='A';const z=await run(START+2*DAY);
 assert.equal(y.stored_version_bytes,2*x.stored_version_bytes);assert.equal(z.stored_version_bytes,y.stored_version_bytes);assert.equal(z.raw_saved,0);assert.equal(z.reused_versions,1);
 assert.equal(kv.writes.filter(k=>k.startsWith('nta:raw:')).length,2);
 const p=await kv.get([...kv.map.keys()].find(k=>k.startsWith('nta:page:')),'json');assert.equal(p.versions.length,2);
});
test('historical raw without confirmed ledger is not rewritten and is conservatively accounted',async()=>{
 const kv=new KV();await seed(kv);let title='A';const c=client(()=>ok(title)),run=now=>ntaTick({TAX:kv},{now,fetcher:c.fetch});
 await run(START);title='B';await run(START+DAY);const k=[...kv.map.keys()].find(k=>k.startsWith('nta:page:')),p=await kv.get(k,'json');delete p.versions;await kv.put(k,JSON.stringify(p));
 title='A';const z=await run(START+2*DAY);assert.equal(z.legacy_version_reconciliations,1);assert.equal(z.raw_saved,0);assert.equal(kv.writes.filter(k=>k.startsWith('nta:raw:')).length,2);
});
test('scheduled and authenticated setup route both route to fixed coordinator and missing binding fails closed',async()=>{
 let called=0;const env={SETUP_TOKEN:'fictional',TAX_RUN_COORDINATOR:{getByName(key){assert.equal(key,'todoroki-tax-cron-single-writer-v1');return {async run(){called++;return {ok:true};}};}}};
 let task;await taxWorker.scheduled({},env,{waitUntil(p){task=p;}});await task;
 const req=()=>new Request('https://internal.invalid/setup-run',{method:'POST',headers:{Authorization:'Bearer fictional'}});
 assert.equal((await taxWorker.fetch(req(),env)).status,200);
 assert.equal((await taxWorker.fetch(req(),{SETUP_TOKEN:'fictional'})).status,502);
 assert.equal((await taxWorker.fetch(new Request('https://internal.invalid/setup-run',{method:'POST'}),env)).status,404);
 assert.equal(called,2);
});
