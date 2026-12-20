import assert from 'node:assert/strict';
import test from 'node:test';
import {guardedNtaTick,NTA_SEEDS} from './nta.mjs';
const text=new TextEncoder(),decode=new TextDecoder();
const a=NTA_SEEDS[0],b=NTA_SEEDS[1];
const html=(title,links='')=>'<html><h1>'+title+'</h1>'+links+'</html>';
const ok=body=>new Response(body,{headers:{'content-type':'text/html;charset=utf-8'}});
const robots='User-agent: *\nDisallow: /private/\n';
class KV {
  map=new Map(); writes=[]; fault=()=>false;
  async put(k,v){if(this.fault(k))throw Error('fixture storage failure');this.writes.push(k);this.map.set(k,typeof v==='string'?text.encode(v):new Uint8Array(v));}
  async get(k,t){const v=this.map.get(k);if(!v)return null;if(t==='arrayBuffer')return v.slice().buffer;if(t==='json')return JSON.parse(decode.decode(v));return decode.decode(v);}
}
function client(handler=()=>ok(html('架空'))){
 let calls=[];return {calls, fetcher:async(u)=>{calls.push(u);if(u.endsWith('/robots.txt'))return new Response(robots);return handler(u);}};
}
async function seed(kv,override={}){
 await kv.put('nta:state',JSON.stringify({schema:1,known:[a,b],queue:[a,b].map(url=>({url,due:0,attempts:0})),saved:0,bytes:0,scans:0,...override}));
 kv.writes.length=0;
}
function run(kv,c,now){return guardedNtaTick({TAX:kv},{fetcher:c.fetcher,now});}
test('capped production path moves backlog over two cycles, preserves caps and earlier raw',async()=>{
 let kv=new KV(),known=[a,b,...Array.from({length:4997},(_,i)=>a.replace('index.htm',i+'.htm'))];
 await seed(kv,{known,queue:known.slice(0,3083).map(url=>({url,due:0,attempts:0})),saved:1916,bytes:29781298,blocked:'URL_BUDGET'});
 const c=client(()=>ok(html('架空','<a href="99999.htm">new</a><a href="99998.htm">overflow</a>')));
 const t=await run(kv,c,100000);
 assert.equal(t.pages_saved,1918);assert.equal(t.known,5000);assert.equal(t.queue_remaining,3082);assert.equal(t.checked,2);assert.equal(t.attempted,2);assert.equal(t.discovery_limit,'URL_BUDGET');
 assert.equal(kv.writes.length,7);assert.equal(c.calls.length,3);assert.equal(t.last_verified_at,t.at);
 const key=[...kv.map.keys()].find(k=>k.startsWith('nta:raw:'));const raw=await kv.get(key);
 const u=await run(kv,c,1900000);
 assert.equal(u.pages_saved,1920);assert.equal(u.known,5000);assert.equal(u.checked,2);assert.equal(u.queue_remaining,3080);assert.equal(await kv.get(key),raw);
});
test('same isolate overlap returns busy before second invocation accesses upstream',async()=>{
 let kv=new KV();await seed(kv);
 let unblock,entered;const latch=new Promise(r=>unblock=r),ready=new Promise(r=>entered=r);
 const c=client(async()=>{entered();await latch;return ok(html('架空'));});
 const first=run(kv,c,100000);await ready;
 const second=await run(kv,c,100001);
 assert.equal(second.state,'busy');assert.equal(second.checked,0);assert.equal(c.calls.length,2);
 unblock();await first;assert.equal(c.calls.length,3);
});
test('raw/page/state compound failure prevents further network and preserves evidence',async()=>{
 const kv=new KV();await seed(kv);
 kv.fault=k=>k.startsWith('nta:page:')||k==='nta:state';
 const c=client(()=>ok(html('A')));await assert.rejects(run(kv,c,100000));
 const rawKeys=[...kv.map.keys()].filter(k=>k.startsWith('nta:raw:'));assert.ok(rawKeys.length);
 kv.fault=()=>false;
 const second=client(()=>ok(html('B'))),r=await run(kv,second,1900000);
 assert.equal(r.blocked,'CHECKPOINT_REVIEW');assert.equal(second.calls.length,0);
 assert.deepEqual([...kv.map.keys()].filter(k=>k.startsWith('nta:raw:')),rawKeys);
});
test('lost 429 state write stops next normal cycle, not a premature retry',async()=>{
 const kv=new KV();await seed(kv);kv.fault=k=>k==='nta:state';
 const c=client(()=>new Response('',{status:429,headers:{'retry-after':'172800'}}));await assert.rejects(run(kv,c,100000));
 kv.fault=()=>false;const r=await run(kv,c,1900000);
 assert.equal(r.blocked,'CHECKPOINT_REVIEW');assert.equal(c.calls.length,2);
});
test('status-only save failure leaves committed state and permits next normal cycle',async()=>{
 const kv=new KV();await seed(kv,{known:[a,b,a.replace('index.htm','x.htm')],queue:[a,b,a.replace('index.htm','x.htm')].map(url=>({url,due:0,attempts:0}))});
 kv.fault=k=>k==='nta:status';const c=client();
 await assert.rejects(run(kv,c,100000));assert.equal((await kv.get('nta:state','json')).saved,2);
 kv.fault=()=>false;const r=await run(kv,c,1900000);assert.equal(r.pages_saved,3);assert.equal(r.completed_scans,1);
});
test('marker write failure sends zero upstream requests',async()=>{
 const kv=new KV();await seed(kv);kv.fault=k=>k==='nta:checkpoint';const c=client();
 await assert.rejects(run(kv,c,100000));assert.equal(c.calls.length,0);
});
test('transport error retains queue and records genuine document attempts',async()=>{
 const kv=new KV();await seed(kv);const c=client(()=>{throw Error('timeout')});
 const r=await run(kv,c,100000);assert.equal(r.attempted,2);assert.equal(r.checked,0);assert.equal(r.failed.length,2);assert.equal(r.queue_remaining,2);assert.equal(r.pages_saved,0);
});
test('protected old blocks do not read or write checkpoint',async()=>{
 const kv=new KV();await seed(kv,{blocked:'STORAGE_BUDGET',bytes:64*1024*1024});const c=client();
 const r=await run(kv,c,100000);assert.equal(r.blocked,'STORAGE_BUDGET');assert.equal(c.calls.length,0);assert.equal(kv.writes.length,0);
});
